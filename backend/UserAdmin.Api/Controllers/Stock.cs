using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Data;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

/// <summary>
/// Moves sold quantities out of and back into stock. Each article is one conditional update, so two sales made at the
/// same time cannot both take the last units. Callers run these inside a transaction, so a refusal rolls back
/// whatever was moved before it.
/// </summary>
internal static class Stock
{
    /// <summary>Takes the quantities out of stock. Returns the message to show when an article is short, or null.</summary>
    public static async Task<string?> TakeAsync(AppDbContext db, IEnumerable<(int ArticleId, int Quantity)> lines)
    {
        foreach (var taken in lines.GroupBy(l => l.ArticleId))
        {
            var quantity = taken.Sum(l => l.Quantity);
            var updated = await db.Articles.Where(a => a.Id == taken.Key && a.Quantity >= quantity)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity - quantity));
            if (updated > 0) continue;

            var article = await db.Articles.Where(a => a.Id == taken.Key)
                .Select(a => new { a.Reference, a.Quantity }).SingleAsync();
            return article.Quantity switch
            {
                0 => T("{0} is out of stock.", article.Reference),
                1 => T("Only 1 of {0} is in stock.", article.Reference),
                _ => T("Only {0} of {1} are in stock.", article.Quantity, article.Reference),
            };
        }
        return null;
    }

    public static async Task ReturnAsync(AppDbContext db, IEnumerable<(int ArticleId, int Quantity)> lines)
    {
        foreach (var returned in lines.GroupBy(l => l.ArticleId))
        {
            var quantity = returned.Sum(l => l.Quantity);
            await db.Articles.Where(a => a.Id == returned.Key)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity + quantity));
        }
    }
}
