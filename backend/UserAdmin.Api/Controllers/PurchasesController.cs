using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Data;
using UserAdmin.Api.Domain;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

/// <summary>
/// Goods bought from suppliers. A purchase adds its quantities to stock, and the latest purchase of an article sets
/// the article's purchase price.
/// </summary>
[ApiController]
[Route("api/purchases")]
public class PurchasesController(AppDbContext db) : ControllerBase
{
    public const string NumberPrefix = "ACH-";

    [HttpGet]
    [Authorize(Permissions.PurchasesRead)]
    public async Task<PagedResult<PurchaseSummaryDto>> List(
        string? search, PaymentStatus? paymentStatus, int? supplierId, int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.Purchases.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            // Matches the supplier's name or invoice number, or the purchase number with or without its prefix and zeros.
            var term = search.Trim();
            var digits = term.StartsWith(NumberPrefix, StringComparison.OrdinalIgnoreCase) ? term[NumberPrefix.Length..] : term;
            query = int.TryParse(digits, out var id)
                ? query.Where(p => p.Id == id || p.Supplier.Name.Contains(term) || p.SupplierReference!.Contains(term))
                : query.Where(p => p.Supplier.Name.Contains(term) || p.SupplierReference!.Contains(term));
        }
        if (paymentStatus is not null) query = query.Where(p => p.PaymentStatus == paymentStatus);
        if (supplierId is not null) query = query.Where(p => p.SupplierId == supplierId);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(p => p.PurchaseDate).ThenByDescending(p => p.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(p => new PurchaseSummaryDto(
                p.Id, p.PurchaseDate, p.SupplierId, p.Supplier.Name, p.SupplierReference, p.Lines.Count,
                p.Total, p.PaymentStatus, p.AmountPaid, p.Total - p.AmountPaid, p.CreatedAt))
            .ToListAsync();
        return new PagedResult<PurchaseSummaryDto>(items, total, page, pageSize);
    }

    [HttpGet("stats")]
    [Authorize(Permissions.PurchasesRead)]
    public async Task<PurchaseStatsDto> Stats()
    {
        var outstanding = db.Purchases.AsNoTracking().Where(p => p.PaymentStatus != PaymentStatus.Paid);
        return new PurchaseStatsDto(await outstanding.CountAsync(), await outstanding.SumAsync(p => p.Total - p.AmountPaid));
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.PurchasesRead)]
    public async Task<ActionResult<PurchaseDto>> Get(int id)
    {
        var purchase = await LoadDtoAsync(id);
        return purchase is null ? NotFound() : purchase;
    }

    [HttpPost]
    [Authorize(Permissions.PurchasesWrite)]
    public async Task<ActionResult<PurchaseDto>> Create(SavePurchaseRequest request)
    {
        var purchase = new Purchase { VatRate = Payments.VatRate };
        if (await SaveAsync(purchase, request, []) is { } failed) return failed;
        return CreatedAtAction(nameof(Get), new { id = purchase.Id }, await LoadDtoAsync(purchase.Id));
    }

    [HttpPut("{id:int}")]
    [Authorize(Permissions.PurchasesWrite)]
    public async Task<ActionResult<PurchaseDto>> Update(int id, SavePurchaseRequest request)
    {
        var purchase = await db.Purchases.Include(p => p.Lines).SingleOrDefaultAsync(p => p.Id == id);
        if (purchase is null) return NotFound();

        if (await SaveAsync(purchase, request, purchase.Lines.ToList()) is { } failed) return failed;
        return (await LoadDtoAsync(id))!;
    }

    [HttpPut("{id:int}/payment")]
    [Authorize(Permissions.PurchasesWrite)]
    public async Task<ActionResult<PurchaseDto>> UpdatePayment(int id, SavePaymentRequest request)
    {
        var purchase = await db.Purchases.SingleOrDefaultAsync(p => p.Id == id);
        if (purchase is null) return NotFound();

        if (ApplyPayment(purchase, request.PaymentStatus, request.AmountPaid) is { } invalid) return invalid;
        purchase.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        return (await LoadDtoAsync(id))!;
    }

    /// <summary>Deletes the purchase and takes its quantities back out of stock, which fails if they have been sold.</summary>
    [HttpDelete("{id:int}")]
    [Authorize(Permissions.PurchasesWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var purchase = await db.Purchases.Include(p => p.Lines).SingleOrDefaultAsync(p => p.Id == id);
        if (purchase is null) return NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync();
        if (await MoveStockAsync(purchase.Lines, []) is { } conflict) return conflict;
        db.Purchases.Remove(purchase);
        await db.SaveChangesAsync();
        await RefreshPurchasePricesAsync(purchase.Lines.Select(l => l.ArticleId));
        await transaction.CommitAsync();
        return NoContent();
    }

    private async Task<ActionResult?> SaveAsync(Purchase purchase, SavePurchaseRequest request, IReadOnlyList<PurchaseLine> oldLines)
    {
        if (request.PurchaseDate.Year < 2000)
            ModelState.AddModelError(nameof(request.PurchaseDate), T("Enter the purchase date."));
        if (request.SupplierId > 0 && !await db.Suppliers.AnyAsync(s => s.Id == request.SupplierId))
            ModelState.AddModelError(nameof(request.SupplierId), T("This supplier does not exist."));

        var articleIds = request.Lines.Select(l => l.ArticleId).Distinct().ToList();
        var articles = await db.Articles.AsNoTracking().Where(a => articleIds.Contains(a.Id))
            .Select(a => new { a.Id, a.Reference, a.Name, a.IsActive })
            .ToDictionaryAsync(a => a.Id);
        var alreadyOnPurchase = oldLines.Select(l => l.ArticleId).ToHashSet();
        foreach (var articleId in articleIds)
        {
            if (!articles.TryGetValue(articleId, out var article))
                ModelState.AddModelError(nameof(request.Lines), T("An article on this purchase no longer exists."));
            else if (!article.IsActive && !alreadyOnPurchase.Contains(articleId))
                ModelState.AddModelError(nameof(request.Lines), T("{0} is inactive, so it cannot be added.", article.Reference));
        }
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        var newLines = request.Lines.Select(l => new PurchaseLine
        {
            ArticleId = l.ArticleId,
            Reference = articles[l.ArticleId].Reference,
            Name = articles[l.ArticleId].Name,
            Quantity = l.Quantity,
            UnitPrice = Payments.RoundMoney(l.UnitPrice),
        }).ToList();

        await using var transaction = await db.Database.BeginTransactionAsync();
        if (await MoveStockAsync(oldLines, newLines) is { } conflict) return conflict;

        purchase.PurchaseDate = request.PurchaseDate;
        purchase.SupplierId = request.SupplierId;
        purchase.SupplierReference = Input.Optional(request.SupplierReference);
        purchase.Notes = Input.Optional(request.Notes);
        purchase.Lines.Clear();
        purchase.Lines.AddRange(newLines);
        purchase.Subtotal = newLines.Sum(l => l.Quantity * l.UnitPrice);
        purchase.VatAmount = Payments.RoundMoney(purchase.Subtotal * purchase.VatRate);
        purchase.Total = purchase.Subtotal + purchase.VatAmount;
        if (ApplyPayment(purchase, request.PaymentStatus, request.AmountPaid) is { } invalid) return invalid;
        purchase.UpdatedAt = DateTimeOffset.UtcNow;

        if (purchase.Id == 0) db.Purchases.Add(purchase);
        await db.SaveChangesAsync();
        await RefreshPurchasePricesAsync(oldLines.Concat(newLines).Select(l => l.ArticleId));
        await transaction.CommitAsync();
        return null;
    }

    /// <summary>
    /// Changes stock by the difference between the old and new lines of each article. Units taken back out need to
    /// still be in stock: each is a single conditional update, so a sale at the same moment cannot drive stock below
    /// zero. On a conflict the caller's transaction is rolled back when disposed.
    /// </summary>
    private async Task<ActionResult?> MoveStockAsync(IEnumerable<PurchaseLine> oldLines, IEnumerable<PurchaseLine> newLines)
    {
        var change = newLines.GroupBy(l => l.ArticleId).ToDictionary(g => g.Key, g => g.Sum(l => l.Quantity));
        foreach (var old in oldLines.GroupBy(l => l.ArticleId))
            change[old.Key] = change.GetValueOrDefault(old.Key) - old.Sum(l => l.Quantity);

        foreach (var (articleId, delta) in change.Where(c => c.Value < 0))
        {
            var removed = -delta;
            var updated = await db.Articles.Where(a => a.Id == articleId && a.Quantity >= removed)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity - removed));
            if (updated == 0)
            {
                var article = await db.Articles.Where(a => a.Id == articleId)
                    .Select(a => new { a.Reference, a.Quantity }).SingleAsync();
                return Conflict(new ProblemDetails
                {
                    Status = StatusCodes.Status409Conflict,
                    Title = "Not enough stock",
                    Detail = T("Only {0} of {1} are left in stock, so {2} cannot be taken back out. Some have probably been sold.",
                        article.Quantity, article.Reference, removed),
                });
            }
        }
        foreach (var (articleId, added) in change.Where(c => c.Value > 0))
        {
            await db.Articles.Where(a => a.Id == articleId)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity + added));
        }
        return null;
    }

    /// <summary>Sets each article's purchase price to its cost on its latest purchase. Articles never bought keep theirs.</summary>
    private async Task RefreshPurchasePricesAsync(IEnumerable<int> articleIds)
    {
        foreach (var articleId in articleIds.Distinct())
        {
            var latest = await db.PurchaseLines.Where(l => l.ArticleId == articleId)
                .OrderByDescending(l => l.Purchase.PurchaseDate).ThenByDescending(l => l.PurchaseId).ThenByDescending(l => l.Id)
                .Select(l => (decimal?)l.UnitPrice).FirstOrDefaultAsync();
            if (latest is not { } cost) continue;
            var now = DateTimeOffset.UtcNow;
            await db.Articles.Where(a => a.Id == articleId && a.PurchasePrice != cost)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.PurchasePrice, cost).SetProperty(a => a.UpdatedAt, now));
        }
    }

    private ActionResult? ApplyPayment(Purchase purchase, PaymentStatus status, decimal amountPaid)
    {
        if (Payments.Apply(purchase, status, amountPaid) is not { } error) return null;
        ModelState.AddModelError(nameof(SavePaymentRequest.AmountPaid), error);
        return ValidationProblem(ModelState);
    }

    private async Task<PurchaseDto?> LoadDtoAsync(int id) =>
        await db.Purchases.AsNoTracking().Where(p => p.Id == id)
            .Select(p => new PurchaseDto(
                p.Id,
                p.PurchaseDate,
                new PurchaseSupplierDto(p.Supplier.Id, p.Supplier.Name, p.Supplier.City, p.Supplier.Phone, p.Supplier.TaxNumber),
                p.SupplierReference,
                p.Notes,
                p.Lines.OrderBy(l => l.Id).Select(l => new OrderLineDto(
                    l.Id, l.ArticleId, l.Reference, l.Name, l.Quantity, l.UnitPrice, l.Quantity * l.UnitPrice)).ToList(),
                p.VatRate, p.Subtotal, p.VatAmount, p.Total, p.PaymentStatus, p.AmountPaid, p.Total - p.AmountPaid,
                p.CreatedAt, p.UpdatedAt))
            .SingleOrDefaultAsync();
}
