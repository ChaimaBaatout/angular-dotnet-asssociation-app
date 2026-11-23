using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Data;
using UserAdmin.Api.Domain;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

/// <summary>Yearly stock counts. See <see cref="StockCount"/> for how counts become stock.</summary>
[ApiController]
[Route("api/inventories")]
public class InventoriesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    [Authorize(Permissions.InventoryRead)]
    public async Task<IReadOnlyList<StockCountDto>> List() =>
        await ToDto(db.StockCounts.AsNoTracking().OrderByDescending(c => c.Year)).ToListAsync();

    [HttpGet("{id:int}")]
    [Authorize(Permissions.InventoryRead)]
    public async Task<ActionResult<StockCountDto>> Get(int id)
    {
        var count = await ToDto(db.StockCounts.AsNoTracking().Where(c => c.Id == id)).SingleOrDefaultAsync();
        return count is null ? NotFound() : count;
    }

    /// <summary>Starts the year's inventory with every active article, and inactive ones still holding stock.</summary>
    [HttpPost]
    [Authorize(Permissions.InventoryWrite)]
    public async Task<ActionResult<StockCountDto>> Create(CreateStockCountRequest request)
    {
        if (await db.StockCounts.AnyAsync(c => c.Year == request.Year)) return YearTaken(request.Year);

        var count = new StockCount { Year = request.Year, Notes = Input.Optional(request.Notes) };
        count.Lines.AddRange(await db.Articles.AsNoTracking().Where(a => a.IsActive || a.Quantity > 0)
            .Select(a => new StockCountLine
            {
                ArticleId = a.Id,
                Reference = a.Reference,
                Name = a.Name,
                Category = a.Category,
                Location = a.Location,
                ExpectedQuantity = a.Quantity,
                UnitCost = a.PurchasePrice,
            })
            .ToListAsync());
        db.StockCounts.Add(count);
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Two people started the same year at once; the other one won.
            db.ChangeTracker.Clear();
            if (await db.StockCounts.AnyAsync(c => c.Year == request.Year)) return YearTaken(request.Year);
            throw;
        }
        var created = await ToDto(db.StockCounts.AsNoTracking().Where(c => c.Id == count.Id)).SingleAsync();
        return CreatedAtAction(nameof(Get), new { id = count.Id }, created);
    }

    /// <summary>Lines in shelf order. Filter: uncounted, counted or differences.</summary>
    [HttpGet("{id:int}/lines")]
    [Authorize(Permissions.InventoryRead)]
    public async Task<ActionResult<PagedResult<StockCountLineDto>>> Lines(
        int id, string? search, string? filter, int page = 1, int pageSize = 50)
    {
        if (!await db.StockCounts.AnyAsync(c => c.Id == id)) return NotFound();
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 200);

        var query = db.StockCountLines.AsNoTracking().Where(l => l.StockCountId == id);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(l => l.Reference.Contains(term) || l.Name.Contains(term) || l.Location!.Contains(term));
        }
        query = filter switch
        {
            "uncounted" => query.Where(l => l.CountedQuantity == null),
            "counted" => query.Where(l => l.CountedQuantity != null),
            "differences" => query.Where(l => l.CountedQuantity != null && l.CountedQuantity != l.ExpectedQuantity),
            _ => query,
        };

        var total = await query.CountAsync();
        // Lines without a location come last, so a count can walk the shelves in order.
        var items = await query.OrderBy(l => l.Location == null).ThenBy(l => l.Location).ThenBy(l => l.Reference)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(LineDto)
            .ToListAsync();
        return new PagedResult<StockCountLineDto>(items, total, page, pageSize);
    }

    /// <summary>Records what was counted, along with the stock on record at that moment.</summary>
    [HttpPut("{id:int}/lines/{lineId:int}")]
    [Authorize(Permissions.InventoryWrite)]
    public async Task<ActionResult<StockCountLineDto>> Count(int id, int lineId, CountLineRequest request)
    {
        var line = await db.StockCountLines.SingleOrDefaultAsync(l => l.Id == lineId && l.StockCountId == id);
        if (line is null) return NotFound();
        if (await db.StockCounts.AnyAsync(c => c.Id == id && c.Status == StockCountStatus.Validated)) return Locked();

        if (line.ArticleId is { } articleId)
        {
            line.ExpectedQuantity = await db.Articles.Where(a => a.Id == articleId).Select(a => a.Quantity).SingleAsync();
        }
        line.CountedQuantity = request.CountedQuantity;
        line.CountedAt = request.CountedQuantity is null ? null : DateTimeOffset.UtcNow;
        line.CountedBy = request.CountedQuantity is null ? null : await CurrentUserNameAsync();
        await db.SaveChangesAsync();
        return await db.StockCountLines.AsNoTracking().Where(l => l.Id == lineId).Select(LineDto).SingleAsync();
    }

    /// <summary>Adds each counted line's difference to stock, never going below zero, and locks the inventory.</summary>
    [HttpPost("{id:int}/validate")]
    [Authorize(Permissions.InventoryWrite)]
    public async Task<ActionResult<StockCountDto>> Validate(int id)
    {
        if (!await db.StockCounts.AnyAsync(c => c.Id == id)) return NotFound();
        if (!await db.StockCountLines.AnyAsync(l => l.StockCountId == id && l.CountedQuantity != null))
        {
            ModelState.AddModelError("lines", T("Count at least one article before validating."));
            return ValidationProblem(ModelState);
        }

        await using var transaction = await db.Database.BeginTransactionAsync();
        // Only one request can move the inventory out of progress, so the differences are applied once.
        var now = DateTimeOffset.UtcNow;
        var name = await CurrentUserNameAsync();
        var locked = await db.StockCounts.Where(c => c.Id == id && c.Status == StockCountStatus.InProgress)
            .ExecuteUpdateAsync(s => s
                .SetProperty(c => c.Status, StockCountStatus.Validated)
                .SetProperty(c => c.ValidatedAt, now)
                .SetProperty(c => c.ValidatedBy, name));
        if (locked == 0) return Locked();

        var differences = await db.StockCountLines
            .Where(l => l.StockCountId == id && l.ArticleId != null && l.CountedQuantity != null
                && l.CountedQuantity != l.ExpectedQuantity)
            .Select(l => new { ArticleId = l.ArticleId!.Value, Delta = l.CountedQuantity!.Value - l.ExpectedQuantity })
            .ToListAsync();
        foreach (var article in differences.GroupBy(d => d.ArticleId))
        {
            var delta = article.Sum(d => d.Delta);
            await db.Articles.Where(a => a.Id == article.Key)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(a => a.Quantity, a => a.Quantity + delta < 0 ? 0 : a.Quantity + delta)
                    .SetProperty(a => a.UpdatedAt, now));
        }
        await transaction.CommitAsync();
        return await ToDto(db.StockCounts.AsNoTracking().Where(c => c.Id == id)).SingleAsync();
    }

    [HttpDelete("{id:int}")]
    [Authorize(Permissions.InventoryWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var count = await db.StockCounts.SingleOrDefaultAsync(c => c.Id == id);
        if (count is null) return NotFound();
        if (count.Status == StockCountStatus.Validated)
            return ConflictDetail(T("A validated inventory cannot be deleted, because its counts are already in stock."));

        // Lines go with it through the cascade.
        db.StockCounts.Remove(count);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static IQueryable<StockCountDto> ToDto(IQueryable<StockCount> counts) =>
        counts.Select(c => new StockCountDto(
            c.Id,
            c.Year,
            c.Status,
            c.Notes,
            c.Lines.Count,
            c.Lines.Count(l => l.CountedQuantity != null),
            c.Lines.Count(l => l.CountedQuantity != null && l.CountedQuantity != l.ExpectedQuantity),
            c.Lines.Where(l => l.CountedQuantity != null)
                .Sum(l => (l.CountedQuantity!.Value - l.ExpectedQuantity) * l.UnitCost),
            c.Lines.Where(l => l.CountedQuantity != null).Sum(l => l.CountedQuantity!.Value * l.UnitCost),
            c.CreatedAt,
            c.ValidatedAt,
            c.ValidatedBy));

    private static readonly System.Linq.Expressions.Expression<Func<StockCountLine, StockCountLineDto>> LineDto =
        l => new StockCountLineDto(
            l.Id,
            l.ArticleId,
            l.Reference,
            l.Name,
            l.Category,
            l.Location,
            l.ExpectedQuantity,
            l.CountedQuantity,
            l.CountedQuantity - l.ExpectedQuantity,
            l.UnitCost,
            (l.CountedQuantity - l.ExpectedQuantity) * l.UnitCost,
            l.CountedAt,
            l.CountedBy);

    private async Task<string> CurrentUserNameAsync()
    {
        var userId = User.GetUserId();
        return await db.Users.Where(u => u.Id == userId).Select(u => u.FirstName + " " + u.LastName).SingleAsync();
    }

    private ConflictObjectResult Locked() =>
        ConflictDetail(T("This inventory is validated, so it can no longer change."));

    private ConflictObjectResult YearTaken(int year) => ConflictDetail(T("There is already an inventory for {0}.", year));

    private ConflictObjectResult ConflictDetail(string detail) =>
        Conflict(new ProblemDetails { Status = StatusCodes.Status409Conflict, Title = "Conflict", Detail = detail });
}
