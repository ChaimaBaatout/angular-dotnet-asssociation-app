using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Domain;

namespace UserAdmin.Tests;

/// <summary>Yearly figures use a year of their own, since other tests share the database.</summary>
[Collection("api")]
public class SupplyTests(ApiFixture api)
{
    private const int Year = 2031;
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.Today);

    private static async Task<ArticleDto> CreateArticleAsync(
        HttpClient admin, int quantity, int minimum = 0, decimal cost = 20m, string? category = null, int? supplierId = null) =>
        await (await admin.PostAsJsonAsync("/api/articles", new SaveArticleRequest(
            $"SUP {Guid.NewGuid():N}", "Air filter", null, category, null, null, null, supplierId, cost, 50m, quantity, minimum)))
            .ReadAsync<ArticleDto>();

    private static async Task<ContactDto> CreateSupplierAsync(HttpClient admin) =>
        await (await admin.PostAsJsonAsync("/api/suppliers", new SaveContactRequest(
            $"Supplier {Guid.NewGuid():N}", null, null, null, null, null, null, null))).ReadAsync<ContactDto>();

    /// <summary>Sells and delivers, so the articles leave stock.</summary>
    private static async Task SellAsync(HttpClient admin, DateOnly date, int articleId, int quantity, decimal price)
    {
        var order = await (await admin.PostAsJsonAsync("/api/orders", new SaveOrderRequest(date, null, null,
            [new OrderLineRequest(articleId, quantity, price)], PaymentStatus.Paid, 0))).ReadAsync<OrderDto>();
        (await admin.PostAsJsonAsync("/api/delivery-notes", new SaveDeliveryNoteRequest(order.Id, date, null, null)))
            .EnsureSuccessStatusCode();
    }

    private static async Task<SupplyDashboardDto> DashboardAsync(HttpClient client, int? year = null) =>
        (await client.GetFromJsonAsync<SupplyDashboardDto>($"/api/supply/dashboard{(year is null ? "" : $"?year={year}")}"))!;

    [Fact]
    public async Task Purchases_and_sales_add_up_by_month_and_supplier()
    {
        var admin = await api.AdminClientAsync();
        var supplier = await CreateSupplierAsync(admin);
        var article = await CreateArticleAsync(admin, quantity: 0);
        (await admin.PostAsJsonAsync("/api/purchases", new SavePurchaseRequest(new DateOnly(Year, 3, 10), supplier.Id, null, null,
            [new OrderLineRequest(article.Id, 10, 50m)], PaymentStatus.PartiallyPaid, 100m))).EnsureSuccessStatusCode();
        await SellAsync(admin, new DateOnly(Year, 3, 15), article.Id, 4, 100m);
        await SellAsync(admin, new DateOnly(Year, 11, 2), article.Id, 1, 90m);

        var dashboard = await DashboardAsync(admin, Year);
        Assert.Equal(Year, dashboard.Year);
        Assert.Contains(Year, dashboard.Years);
        Assert.Contains(Today.Year, dashboard.Years);
        Assert.Equal(12, dashboard.Months.Count);
        Assert.Equal(new MonthAmountsDto(3, 500m, 400m), dashboard.Months[2]);
        Assert.Equal(new MonthAmountsDto(11, 0m, 90m), dashboard.Months[10]);
        Assert.Equal(500m, dashboard.PurchasesTotal);
        Assert.Equal(490m, dashboard.SalesTotal);
        Assert.Equal(new NamedAmountDto(supplier.Name, 500m), Assert.Single(dashboard.TopSuppliers));
        Assert.True(dashboard.OwedToSuppliers >= 495m);

        // Another year has none of it, and the default is this year.
        Assert.Equal(0m, (await DashboardAsync(admin, Year + 1)).PurchasesTotal);
        Assert.Equal(Today.Year, (await DashboardAsync(admin)).Year);
    }

    [Fact]
    public async Task Low_stock_is_suggested_for_two_months_of_recent_sales_above_the_minimum()
    {
        var admin = await api.AdminClientAsync();
        var supplier = await CreateSupplierAsync(admin);
        var selling = await CreateArticleAsync(admin, quantity: 10, minimum: 5, cost: 20m, supplierId: supplier.Id);
        await SellAsync(admin, Today, selling.Id, 9, 50m);
        var idle = await CreateArticleAsync(admin, quantity: 0, minimum: 0, supplierId: supplier.Id);
        var fine = await CreateArticleAsync(admin, quantity: 10, minimum: 2, supplierId: supplier.Id);

        var dashboard = (await admin.GetFromJsonAsync<SupplyDashboardDto>($"/api/supply/dashboard?supplierId={supplier.Id}"))!;
        Assert.Equal([idle.Id, selling.Id], dashboard.Reorder.Select(r => r.ArticleId));
        // 9 sold in 90 days is 3 a month: 5 minimum + 6 for two months - 1 in stock.
        var suggestion = Assert.Single(dashboard.Reorder, r => r.ArticleId == selling.Id);
        Assert.Equal(new ReorderItemDto(selling.Id, selling.Reference, selling.Name, supplier.Name, 1, 5, 3.0m, 10, 200m), suggestion);
        Assert.Equal(1, Assert.Single(dashboard.Reorder, r => r.ArticleId == idle.Id).SuggestedQuantity);
        Assert.DoesNotContain(dashboard.Reorder, r => r.ArticleId == fine.Id);
        Assert.True(dashboard.ToReorder >= 2);
        Assert.True(dashboard.OutOfStock >= 1);
    }

    [Fact]
    public async Task Stock_unsold_for_six_months_is_dormant_and_categories_add_up()
    {
        var admin = await api.AdminClientAsync();
        var category = $"Category {Guid.NewGuid():N}";
        var dormant = await CreateArticleAsync(admin, quantity: 4, cost: 25m, category: category);
        var soldLately = await CreateArticleAsync(admin, quantity: 4, cost: 25m, category: category);
        var recent = await CreateArticleAsync(admin, quantity: 4, cost: 25m, category: category);
        await SellAsync(admin, Today.AddDays(-10), soldLately.Id, 1, 50m);
        await SellAsync(admin, Today.AddDays(-400), dormant.Id, 1, 50m);
        var longAgo = DateTimeOffset.UtcNow.AddYears(-2);
        await api.WithDbAsync(db => db.Articles.Where(a => a.Id == dormant.Id || a.Id == soldLately.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.CreatedAt, longAgo)));

        var dashboard = await DashboardAsync(admin);
        var item = Assert.Single(dashboard.Dormant, d => d.ArticleId == dormant.Id);
        Assert.Equal(new DormantItemDto(dormant.Id, dormant.Reference, dormant.Name, 3, 75m, Today.AddDays(-400)), item);
        Assert.DoesNotContain(dashboard.Dormant, d => d.ArticleId == soldLately.Id);
        Assert.DoesNotContain(dashboard.Dormant, d => d.ArticleId == recent.Id);
        Assert.True(dashboard.DormantValue >= 75m);

        // The category may be folded into the rest when other tests made larger ones, but it is never split.
        var shown = dashboard.StockByCategory.SingleOrDefault(c => c.Name == category);
        if (shown is not null) Assert.Equal(3 * 25m + 3 * 25m + 4 * 25m, shown.Amount);
        Assert.True(dashboard.StockByCategory.Count <= 8);
        Assert.Equal(dashboard.StockValue, dashboard.StockByCategory.Sum(c => c.Amount));
    }

    [Fact]
    public async Task The_dashboard_needs_its_own_permission()
    {
        var admin = await api.AdminClientAsync();
        var allowedProfile = await AuthTests.CreateProfileAsync(admin, Permissions.SupplyDashboard);
        var (allowed, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, allowedProfile);
        Assert.Equal(HttpStatusCode.OK, (await allowed.GetAsync("/api/supply/dashboard")).StatusCode);

        var buyerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.PurchasesRead, Permissions.ArticlesRead);
        var (buyer, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, buyerProfile);
        Assert.Equal(HttpStatusCode.Forbidden, (await buyer.GetAsync("/api/supply/dashboard")).StatusCode);
    }
}
