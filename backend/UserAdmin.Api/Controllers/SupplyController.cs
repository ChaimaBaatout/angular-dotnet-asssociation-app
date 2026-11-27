using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Data;
using UserAdmin.Api.Domain;

namespace UserAdmin.Api.Controllers;

/// <summary>Figures for deciding what to buy: spending and sales over a year, and stock as it is now.</summary>
[ApiController]
[Route("api/supply")]
public class SupplyController(AppDbContext db) : ControllerBase
{
    /// <summary>Recent sales set the suggested quantities: this many days, counted as months of 30 days.</summary>
    public const int SalesWindowDays = 90;

    /// <summary>Suggested orders cover the minimum stock plus this many months of sales.</summary>
    public const int MonthsToCover = 2;

    /// <summary>Articles in stock with no sale for this long tie up money.</summary>
    public const int DormantDays = 180;

    private const int TopCount = 8;
    private const int ListCount = 50;

    [HttpGet("dashboard")]
    [Authorize(Permissions.SupplyDashboard)]
    /// <param name="year">The year for spending and sales; this year by default.</param>
    /// <param name="supplierId">Limits the reorder list to one supplier's articles, to prepare an order to them.</param>
    public async Task<SupplyDashboardDto> Dashboard(int? year, int? supplierId)
    {
        var today = DateOnly.FromDateTime(DateTime.Today);
        var selected = year is >= 2000 and <= 2100 ? year.Value : today.Year;

        var purchaseYears = await db.Purchases.Select(p => p.PurchaseDate.Year).Distinct().ToListAsync();
        var sales = db.Orders.Where(o => o.Kind == SaleKind.Order);
        var orderYears = await sales.Select(o => o.OrderDate.Year).Distinct().ToListAsync();
        var years = purchaseYears.Concat(orderYears).Append(today.Year).Append(selected)
            .Distinct().OrderDescending().ToList();

        // Spending and sales by month, before tax.
        var purchasesByMonth = await db.Purchases.Where(p => p.PurchaseDate.Year == selected)
            .GroupBy(p => p.PurchaseDate.Month)
            .Select(g => new { Month = g.Key, Amount = g.Sum(p => p.Subtotal) })
            .ToDictionaryAsync(g => g.Month, g => g.Amount);
        var salesByMonth = await sales.Where(o => o.OrderDate.Year == selected)
            .GroupBy(o => o.OrderDate.Month)
            .Select(g => new { Month = g.Key, Amount = g.Sum(o => o.Subtotal) })
            .ToDictionaryAsync(g => g.Month, g => g.Amount);
        var months = Enumerable.Range(1, 12)
            .Select(m => new MonthAmountsDto(m, purchasesByMonth.GetValueOrDefault(m), salesByMonth.GetValueOrDefault(m)))
            .ToList();

        var bySupplier = await db.Purchases.Where(p => p.PurchaseDate.Year == selected)
            .GroupBy(p => p.Supplier.Name)
            .Select(g => new NamedAmountDto(g.Key, g.Sum(p => p.Subtotal)))
            .ToListAsync();

        var articles = await db.Articles.AsNoTracking().Where(a => a.IsActive)
            .Select(a => new
            {
                a.Id, a.Reference, a.Name, a.Category, a.Quantity, a.MinimumStock, a.PurchasePrice, a.CreatedAt, a.SupplierId,
                SupplierName = a.Supplier != null ? a.Supplier.Name : null,
            })
            .ToListAsync();
        var byCategory = articles.Where(a => a.Quantity > 0)
            .GroupBy(a => a.Category)
            .Select(g => new NamedAmountDto(g.Key ?? "", g.Sum(a => a.Quantity * a.PurchasePrice)))
            .ToList();

        // Reorder suggestions from recent sales.
        var salesFrom = today.AddDays(-SalesWindowDays);
        var recentSales = await sales.Where(o => o.OrderDate > salesFrom && o.OrderDate <= today)
            .SelectMany(o => o.Lines)
            .GroupBy(l => l.ArticleId)
            .Select(g => new { ArticleId = g.Key, Quantity = g.Sum(l => l.Quantity) })
            .ToDictionaryAsync(g => g.ArticleId, g => g.Quantity);
        var toReorder = articles.Where(a => a.Quantity <= a.MinimumStock).ToList();
        var reorder = toReorder.Where(a => supplierId is null || a.SupplierId == supplierId)
            .Select(a =>
            {
                var monthly = Math.Round(recentSales.GetValueOrDefault(a.Id) * 30m / SalesWindowDays, 1);
                var suggested = Math.Max(1, a.MinimumStock + (int)Math.Ceiling(monthly * MonthsToCover) - a.Quantity);
                return new ReorderItemDto(a.Id, a.Reference, a.Name, a.SupplierName, a.Quantity, a.MinimumStock,
                    monthly, suggested, suggested * a.PurchasePrice);
            })
            .OrderBy(r => r.Quantity > 0).ThenByDescending(r => r.MonthlySales).ThenBy(r => r.Reference)
            .Take(ListCount)
            .ToList();

        // Stock that has not sold for a long time.
        var lastSold = await sales.SelectMany(o => o.Lines.Select(l => new { l.ArticleId, o.OrderDate }))
            .GroupBy(l => l.ArticleId)
            .Select(g => new { ArticleId = g.Key, Last = g.Max(l => l.OrderDate) })
            .ToDictionaryAsync(g => g.ArticleId, g => g.Last);
        var dormantBefore = today.AddDays(-DormantDays);
        var createdBefore = new DateTimeOffset(dormantBefore.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var dormant = articles
            .Where(a => a.Quantity > 0 && a.CreatedAt < createdBefore)
            .Select(a => new { Article = a, Last = lastSold.TryGetValue(a.Id, out var last) ? last : (DateOnly?)null })
            .Where(d => d.Last is null || d.Last < dormantBefore)
            .Select(d => new DormantItemDto(d.Article.Id, d.Article.Reference, d.Article.Name, d.Article.Quantity,
                d.Article.Quantity * d.Article.PurchasePrice, d.Last))
            .OrderByDescending(d => d.Value)
            .ToList();

        return new SupplyDashboardDto(
            selected,
            years,
            articles.Sum(a => a.Quantity * a.PurchasePrice),
            articles.Count,
            toReorder.Count,
            articles.Count(a => a.Quantity == 0),
            months.Sum(m => m.Purchases),
            months.Sum(m => m.Sales),
            await db.Purchases.Where(p => p.PaymentStatus != PaymentStatus.Paid).SumAsync(p => p.Total - p.AmountPaid),
            months,
            Top(bySupplier),
            Top(byCategory),
            reorder,
            dormant.Take(ListCount).ToList(),
            dormant.Sum(d => d.Value));
    }

    /// <summary>The largest amounts, with the rest folded into one entry with an empty name.</summary>
    private static List<NamedAmountDto> Top(IEnumerable<NamedAmountDto> amounts)
    {
        var sorted = amounts.Where(a => a.Amount > 0).OrderByDescending(a => a.Amount).ToList();
        // An uncategorised group shows as "No category" on the page, not as part of everything else.
        var named = sorted.Select(a => a with { Name = a.Name ?? "" }).ToList();
        if (named.Count <= TopCount) return named;
        var rest = named.Skip(TopCount - 1).Sum(a => a.Amount);
        return [.. named.Take(TopCount - 1), new NamedAmountDto(null, rest)];
    }
}
