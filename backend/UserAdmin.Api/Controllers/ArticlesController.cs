using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Data;
using UserAdmin.Api.Domain;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

[ApiController]
[Route("api/articles")]
public class ArticlesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    [Authorize(Permissions.ArticlesRead)]
    public async Task<PagedResult<ArticleDto>> List(
        string? search, string? category, int? supplierId, bool? lowStock, bool? isActive,
        int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.Articles.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(a => a.Reference.Contains(term) || a.Name.Contains(term)
                || a.Brand!.Contains(term) || a.Compatibility!.Contains(term));
        }
        if (!string.IsNullOrWhiteSpace(category)) query = query.Where(a => a.Category == category.Trim());
        if (supplierId is not null) query = query.Where(a => a.SupplierId == supplierId);
        if (lowStock is not null) query = query.Where(a => (a.Quantity <= a.MinimumStock) == lowStock);
        if (isActive is not null) query = query.Where(a => a.IsActive == isActive);

        var total = await query.CountAsync();
        var items = await ToDto(query.OrderBy(a => a.Name).ThenBy(a => a.Reference)
            .Skip((page - 1) * pageSize).Take(pageSize)).ToListAsync();
        return new PagedResult<ArticleDto>(items, total, page, pageSize);
    }

    /// <summary>The categories in use, for filtering and for suggestions while typing one.</summary>
    [HttpGet("categories")]
    [Authorize(Permissions.ArticlesRead)]
    public async Task<IReadOnlyList<string>> Categories() =>
        await db.Articles.AsNoTracking().Where(a => a.Category != null)
            .Select(a => a.Category!).Distinct().OrderBy(c => c).ToListAsync();

    /// <summary>Active articles matching a search, for adding to an order or a purchase without needing the articles permission.</summary>
    [HttpGet("options")]
    [Authorize(Permissions.Any.PickArticles)]
    public async Task<IReadOnlyList<ArticleOptionDto>> Options(string? search)
    {
        var showCost = User.GetPermissions().Contains(Permissions.PurchasesWrite);
        var query = db.Articles.AsNoTracking().Where(a => a.IsActive);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(a => a.Reference.Contains(term) || a.Name.Contains(term)
                || a.Brand!.Contains(term) || a.Compatibility!.Contains(term));
        }
        return await query.OrderBy(a => a.Name).ThenBy(a => a.Reference).Take(20)
            .Select(a => new ArticleOptionDto(
                a.Id, a.Reference, a.Name, a.Brand, a.SalePrice, showCost ? a.PurchasePrice : null, a.Quantity))
            .ToListAsync();
    }

    [HttpGet("stats")]
    [Authorize(Permissions.ArticlesRead)]
    public async Task<ArticleStatsDto> Stats()
    {
        var active = db.Articles.AsNoTracking().Where(a => a.IsActive);
        return new ArticleStatsDto(
            await active.CountAsync(),
            await active.CountAsync(a => a.Quantity <= a.MinimumStock),
            await active.CountAsync(a => a.Quantity == 0),
            await active.SumAsync(a => a.Quantity * a.PurchasePrice));
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.ArticlesRead)]
    public async Task<ActionResult<ArticleDto>> Get(int id)
    {
        var article = await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == id)).SingleOrDefaultAsync();
        return article is null ? NotFound() : article;
    }

    [HttpPost]
    [Authorize(Permissions.ArticlesWrite)]
    public async Task<ActionResult<ArticleDto>> Create(SaveArticleRequest request)
    {
        if (await db.Articles.AnyAsync(a => a.Reference == request.Reference.Trim())) return ReferenceTaken();
        if (await CheckSupplierAsync(request.SupplierId) is { } invalid) return invalid;

        var article = new Article { Reference = "", Name = "" };
        Apply(article, request);
        db.Articles.Add(article);
        await db.SaveChangesAsync();

        var dto = await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == article.Id)).SingleAsync();
        return CreatedAtAction(nameof(Get), new { id = article.Id }, dto);
    }

    [HttpPut("{id:int}")]
    [Authorize(Permissions.ArticlesWrite)]
    public async Task<ActionResult<ArticleDto>> Update(int id, SaveArticleRequest request)
    {
        var article = await db.Articles.SingleOrDefaultAsync(a => a.Id == id);
        if (article is null) return NotFound();
        if (await db.Articles.AnyAsync(a => a.Reference == request.Reference.Trim() && a.Id != id)) return ReferenceTaken();
        if (request.SupplierId != article.SupplierId && await CheckSupplierAsync(request.SupplierId) is { } invalid)
            return invalid;

        Apply(article, request);
        await db.SaveChangesAsync();
        return await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == id)).SingleAsync();
    }

    [HttpDelete("{id:int}")]
    [Authorize(Permissions.ArticlesWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var article = await db.Articles.SingleOrDefaultAsync(a => a.Id == id);
        if (article is null) return NotFound();

        var orders = await db.OrderLines.Where(l => l.ArticleId == id).Select(l => l.OrderId).Distinct().CountAsync();
        if (orders > 0)
        {
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Conflict",
                Detail = orders == 1
                    ? T("This article is on 1 order. Deactivate it instead.")
                    : T("This article is on {0} orders. Deactivate it instead.", orders),
            });
        }

        var purchases = await db.PurchaseLines.Where(l => l.ArticleId == id).Select(l => l.PurchaseId).Distinct().CountAsync();
        if (purchases > 0)
        {
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Conflict",
                Detail = purchases == 1
                    ? T("This article is on 1 purchase. Deactivate it instead.")
                    : T("This article is on {0} purchases. Deactivate it instead.", purchases),
            });
        }

        db.Articles.Remove(article);
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>A photo, or its small copy for lists. Each photo id always has the same content, so browsers keep it.</summary>
    [HttpGet("images/{imageId:int}")]
    [Authorize(Permissions.ArticlesRead)]
    public async Task<IActionResult> Image(int imageId, bool thumbnail = false)
    {
        var image = thumbnail
            ? await db.ArticleImages.AsNoTracking().Where(i => i.Id == imageId)
                .Select(i => new { Type = i.ThumbnailContentType, Bytes = i.Thumbnail }).SingleOrDefaultAsync()
            : await db.ArticleImages.AsNoTracking().Where(i => i.Id == imageId)
                .Select(i => new { Type = i.ContentType, Bytes = i.Data }).SingleOrDefaultAsync();
        if (image is null) return NotFound();
        Response.Headers.CacheControl = "private, max-age=31536000, immutable";
        return File(image.Bytes, image.Type);
    }

    /// <summary>
    /// Adds a photo at the end. The browser sends it already resized, with a small copy for lists. Only JPEG, PNG and
    /// WebP are taken, recognised from their content rather than from what the browser claims.
    /// </summary>
    [HttpPost("{id:int}/images")]
    [Authorize(Permissions.ArticlesWrite)]
    [RequestSizeLimit(MaxImageBytes + MaxThumbnailBytes + 64 * 1024)]
    public async Task<ActionResult<ArticleDto>> AddImage(int id, IFormFile? image, IFormFile? thumbnail)
    {
        if (!await db.Articles.AnyAsync(a => a.Id == id)) return NotFound();

        var data = await ReadImageAsync(image, MaxImageBytes, nameof(image));
        var small = await ReadImageAsync(thumbnail, MaxThumbnailBytes, nameof(thumbnail));
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        var count = await db.ArticleImages.CountAsync(i => i.ArticleId == id);
        if (count >= MaxImages)
        {
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Conflict",
                Detail = T("An article can have up to {0} photos. Remove one first.", MaxImages),
            });
        }

        db.ArticleImages.Add(new ArticleImage
        {
            ArticleId = id,
            Position = count,
            ContentType = data!.Value.Type,
            Data = data.Value.Bytes,
            ThumbnailContentType = small!.Value.Type,
            Thumbnail = small.Value.Bytes,
        });
        await db.SaveChangesAsync();
        return await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == id)).SingleAsync();
    }

    /// <summary>Makes the photo the main one, shown in lists. The others keep their order after it.</summary>
    [HttpPut("{id:int}/images/{imageId:int}/main")]
    [Authorize(Permissions.ArticlesWrite)]
    public async Task<ActionResult<ArticleDto>> MakeMainImage(int id, int imageId)
    {
        var images = await db.ArticleImages.Where(i => i.ArticleId == id).OrderBy(i => i.Position).ToListAsync();
        var main = images.SingleOrDefault(i => i.Id == imageId);
        if (main is null) return NotFound();

        images.Remove(main);
        images.Insert(0, main);
        for (var position = 0; position < images.Count; position++) images[position].Position = position;
        await db.SaveChangesAsync();
        return await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == id)).SingleAsync();
    }

    [HttpDelete("{id:int}/images/{imageId:int}")]
    [Authorize(Permissions.ArticlesWrite)]
    public async Task<ActionResult<ArticleDto>> DeleteImage(int id, int imageId)
    {
        var images = await db.ArticleImages.Where(i => i.ArticleId == id).OrderBy(i => i.Position).ToListAsync();
        var removed = images.SingleOrDefault(i => i.Id == imageId);
        if (removed is null) return NotFound();

        db.ArticleImages.Remove(removed);
        images.Remove(removed);
        for (var position = 0; position < images.Count; position++) images[position].Position = position;
        await db.SaveChangesAsync();
        return await ToDto(db.Articles.AsNoTracking().Where(a => a.Id == id)).SingleAsync();
    }

    public const int MaxImages = 6;
    public const int MaxImageBytes = 3 * 1024 * 1024;
    public const int MaxThumbnailBytes = 512 * 1024;

    /// <summary>The file's bytes and real type, or null with a model error when it is missing, too big or not a picture.</summary>
    private async Task<(string Type, byte[] Bytes)?> ReadImageAsync(IFormFile? file, int maxBytes, string field)
    {
        if (file is null || file.Length == 0)
        {
            ModelState.AddModelError(field, T("Choose a photo."));
            return null;
        }
        if (file.Length > maxBytes)
        {
            ModelState.AddModelError(field, T("The photo is too large."));
            return null;
        }
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer);
        var bytes = buffer.ToArray();
        var type = ImageType(bytes);
        if (type is null)
        {
            ModelState.AddModelError(field, T("Use a JPEG, PNG or WebP photo."));
            return null;
        }
        return (type, bytes);
    }

    private static string? ImageType(byte[] b) =>
        b.Length >= 12 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF ? "image/jpeg"
        : b.Length >= 12 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47 ? "image/png"
        : b.Length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
            && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P' ? "image/webp"
        : null;

    private async Task<ActionResult?> CheckSupplierAsync(int? supplierId)
    {
        if (supplierId is null || await db.Suppliers.AnyAsync(s => s.Id == supplierId)) return null;
        ModelState.AddModelError(nameof(SaveArticleRequest.SupplierId), T("This supplier does not exist."));
        return ValidationProblem(ModelState);
    }

    private ConflictObjectResult ReferenceTaken() =>
        Conflict(new ProblemDetails
        {
            Status = StatusCodes.Status409Conflict,
            Title = "Conflict",
            Detail = T("An article with this reference already exists."),
        });

    private static void Apply(Article article, SaveArticleRequest request)
    {
        article.Reference = request.Reference.Trim();
        article.Name = request.Name.Trim();
        article.Brand = Input.Optional(request.Brand);
        article.Category = Input.Optional(request.Category);
        article.Compatibility = Input.Optional(request.Compatibility);
        article.Description = Input.Optional(request.Description);
        article.Location = Input.Optional(request.Location);
        article.SupplierId = request.SupplierId;
        article.PurchasePrice = request.PurchasePrice;
        article.SalePrice = request.SalePrice;
        article.Quantity = request.Quantity;
        article.MinimumStock = request.MinimumStock;
        article.IsActive = request.IsActive;
        article.UpdatedAt = DateTimeOffset.UtcNow;
    }

    private static IQueryable<ArticleDto> ToDto(IQueryable<Article> query) =>
        query.Select(a => new ArticleDto(
            a.Id, a.Reference, a.Name, a.Brand, a.Category, a.Compatibility, a.Description, a.Location,
            a.SupplierId, a.Supplier != null ? a.Supplier.Name : null, a.PurchasePrice, a.SalePrice,
            a.Quantity, a.MinimumStock, a.Quantity <= a.MinimumStock, a.IsActive, a.CreatedAt, a.UpdatedAt,
            a.Images.OrderBy(i => i.Position).Select(i => i.Id).ToList()));
}
