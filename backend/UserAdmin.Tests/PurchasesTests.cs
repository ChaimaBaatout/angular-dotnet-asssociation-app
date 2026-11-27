using System.Net;
using System.Net.Http.Json;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Domain;

namespace UserAdmin.Tests;

[Collection("api")]
public class PurchasesTests(ApiFixture api)
{
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.Today);

    private static string Unique(string prefix) => $"{prefix} {Guid.NewGuid():N}";

    private static async Task<ArticleDto> CreateArticleAsync(HttpClient admin, int quantity, decimal purchasePrice = 20m) =>
        await (await admin.PostAsJsonAsync("/api/articles", new SaveArticleRequest(
            Unique("REF"), "Brake pads", "Bosch", "Brakes", null, null, null, null, purchasePrice, 100m, quantity, 0)))
            .ReadAsync<ArticleDto>();

    private static async Task<int> CreateSupplierAsync(HttpClient admin) =>
        (await (await admin.PostAsJsonAsync("/api/suppliers", new SaveContactRequest(
            Unique("Supplier"), null, null, null, null, "Sfax", "1234567A/B/C/000", null)))
            .ReadAsync<ContactDto>()).Id;

    private static OrderLineRequest Line(int articleId, int quantity, decimal unitPrice) => new(articleId, quantity, unitPrice);

    private static SavePurchaseRequest Purchase(int supplierId, params OrderLineRequest[] lines) =>
        new(Today, supplierId, null, null, lines, PaymentStatus.NotPaid, 0);

    private static async Task<ArticleDto> ArticleAsync(HttpClient admin, int articleId) =>
        (await admin.GetFromJsonAsync<ArticleDto>($"/api/articles/{articleId}"))!;

    [Fact]
    public async Task A_purchase_adds_stock_adds_vat_and_sets_the_purchase_price()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 2, purchasePrice: 20m);
        var supplierId = await CreateSupplierAsync(admin);

        var created = await admin.PostAsJsonAsync("/api/purchases",
            Purchase(supplierId, Line(article.Id, 10, 18.5004m)) with { SupplierReference = " FA-2026-118 " });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var purchase = await created.ReadAsync<PurchaseDto>();

        Assert.Equal(18.5m, purchase.Lines.Single().UnitPrice);
        Assert.Equal(185m, purchase.Subtotal);
        Assert.Equal(35.15m, purchase.VatAmount);
        Assert.Equal(220.15m, purchase.Total);
        Assert.Equal("FA-2026-118", purchase.SupplierReference);
        Assert.Equal("Sfax", purchase.Supplier.City);

        var after = await ArticleAsync(admin, article.Id);
        Assert.Equal(12, after.Quantity);
        Assert.Equal(18.5m, after.PurchasePrice);
    }

    [Fact]
    public async Task The_latest_purchase_sets_the_purchase_price()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 0, purchasePrice: 20m);
        var supplierId = await CreateSupplierAsync(admin);

        var recent = await (await admin.PostAsJsonAsync("/api/purchases", Purchase(supplierId, Line(article.Id, 1, 25m))))
            .ReadAsync<PurchaseDto>();
        // Recorded afterwards, but dated earlier: it does not replace the newer cost.
        var older = await (await admin.PostAsJsonAsync("/api/purchases",
            Purchase(supplierId, Line(article.Id, 1, 15m)) with { PurchaseDate = Today.AddDays(-30) })).ReadAsync<PurchaseDto>();
        Assert.Equal(25m, (await ArticleAsync(admin, article.Id)).PurchasePrice);

        // Deleting the latest purchase falls back to the one before it.
        (await admin.DeleteAsync($"/api/purchases/{recent.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(15m, (await ArticleAsync(admin, article.Id)).PurchasePrice);
        Assert.Equal(1, (await ArticleAsync(admin, article.Id)).Quantity);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/purchases/{older.Id}")).StatusCode);
    }

    [Fact]
    public async Task Editing_a_purchase_moves_only_the_difference()
    {
        var admin = await api.AdminClientAsync();
        var first = await CreateArticleAsync(admin, quantity: 0);
        var second = await CreateArticleAsync(admin, quantity: 0);
        var supplierId = await CreateSupplierAsync(admin);
        var purchase = await (await admin.PostAsJsonAsync("/api/purchases", Purchase(supplierId, Line(first.Id, 10, 5m))))
            .ReadAsync<PurchaseDto>();

        // 8 of the 10 are sold.
        var sold = await (await admin.PostAsJsonAsync("/api/orders", new SaveOrderRequest(Today, null, null,
            [Line(first.Id, 8, 9m)], PaymentStatus.Paid, 0))).ReadAsync<OrderDto>();
        (await admin.PostAsJsonAsync("/api/delivery-notes", new SaveDeliveryNoteRequest(sold.Id, Today, null, null)))
            .EnsureSuccessStatusCode();
        Assert.Equal(2, (await ArticleAsync(admin, first.Id)).Quantity);

        // Changing other details still works, because the 10 units stay as they were.
        var edited = await admin.PutAsJsonAsync($"/api/purchases/{purchase.Id}",
            Purchase(supplierId, Line(first.Id, 10, 5m), Line(second.Id, 3, 7m)) with { Notes = "Delivered late" });
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        Assert.Equal(2, (await ArticleAsync(admin, first.Id)).Quantity);
        Assert.Equal(3, (await ArticleAsync(admin, second.Id)).Quantity);

        // Lowering to 7 would take 3 back out of the 2 left.
        var refused = await admin.PutAsJsonAsync($"/api/purchases/{purchase.Id}",
            Purchase(supplierId, Line(first.Id, 7, 5m), Line(second.Id, 1, 7m)));
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Contains($"Only 2 of {first.Reference} are left in stock", await refused.Content.ReadAsStringAsync());
        Assert.Equal(2, (await ArticleAsync(admin, first.Id)).Quantity);
        Assert.Equal(3, (await ArticleAsync(admin, second.Id)).Quantity);
        Assert.Equal(2, (await admin.GetFromJsonAsync<PurchaseDto>($"/api/purchases/{purchase.Id}"))!.Lines.Count);

        // Deleting it would take all 10 back out, so it is refused too.
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/purchases/{purchase.Id}")).StatusCode);

        var lowered = await admin.PutAsJsonAsync($"/api/purchases/{purchase.Id}",
            Purchase(supplierId, Line(first.Id, 8, 5m), Line(second.Id, 3, 7m)));
        Assert.Equal(HttpStatusCode.OK, lowered.StatusCode);
        Assert.Equal(0, (await ArticleAsync(admin, first.Id)).Quantity);
    }

    [Fact]
    public async Task Purchases_are_validated()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 0);
        var supplierId = await CreateSupplierAsync(admin);

        async Task<HttpResponseMessage> Post(SavePurchaseRequest request) => await admin.PostAsJsonAsync("/api/purchases", request);

        Assert.Equal(HttpStatusCode.BadRequest, (await Post(Purchase(supplierId))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(Purchase(supplierId, Line(article.Id, 0, 10m)))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(Purchase(supplierId, Line(int.MaxValue, 1, 10m)))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(Purchase(int.MaxValue, Line(article.Id, 1, 10m)))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await Post(Purchase(supplierId, Line(article.Id, 1, 10m)) with { PurchaseDate = default })).StatusCode);

        var noSupplier = await Post(Purchase(0, Line(article.Id, 1, 10m)));
        Assert.Equal(HttpStatusCode.BadRequest, noSupplier.StatusCode);
        Assert.Contains("Choose a supplier.", await noSupplier.Content.ReadAsStringAsync());

        var partial = await Post(Purchase(supplierId, Line(article.Id, 1, 100m)) with
        {
            PaymentStatus = PaymentStatus.PartiallyPaid,
            AmountPaid = 119m,
        });
        Assert.Equal(HttpStatusCode.BadRequest, partial.StatusCode);
        Assert.Equal(0, (await ArticleAsync(admin, article.Id)).Quantity);
    }

    [Fact]
    public async Task Purchases_can_be_listed_filtered_and_paid()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 0);
        var supplierId = await CreateSupplierAsync(admin);
        var invoice = Unique("FA");
        var paid = await (await admin.PostAsJsonAsync("/api/purchases",
            Purchase(supplierId, Line(article.Id, 1, 100m)) with { PaymentStatus = PaymentStatus.Paid })).ReadAsync<PurchaseDto>();
        var unpaid = await (await admin.PostAsJsonAsync("/api/purchases",
            Purchase(supplierId, Line(article.Id, 2, 100m)) with { SupplierReference = invoice })).ReadAsync<PurchaseDto>();
        Assert.Equal(119m, paid.AmountPaid);

        var forSupplier = await admin.GetFromJsonAsync<PagedResult<PurchaseSummaryDto>>($"/api/purchases?supplierId={supplierId}");
        Assert.Equal([unpaid.Id, paid.Id], forSupplier!.Items.Select(p => p.Id));
        Assert.Equal(238m, forSupplier.Items[0].AmountDue);

        var notPaid = await admin.GetFromJsonAsync<PagedResult<PurchaseSummaryDto>>(
            $"/api/purchases?supplierId={supplierId}&paymentStatus=NotPaid");
        Assert.Equal(unpaid.Id, Assert.Single(notPaid!.Items).Id);

        var byNumber = await admin.GetFromJsonAsync<PagedResult<PurchaseSummaryDto>>($"/api/purchases?search=ACH-{paid.Id:D5}");
        Assert.Contains(byNumber!.Items, p => p.Id == paid.Id);
        var byInvoice = await admin.GetFromJsonAsync<PagedResult<PurchaseSummaryDto>>($"/api/purchases?search={invoice}");
        Assert.Equal(unpaid.Id, Assert.Single(byInvoice!.Items).Id);

        var partial = await (await admin.PutAsJsonAsync($"/api/purchases/{unpaid.Id}/payment",
            new SavePaymentRequest(PaymentStatus.PartiallyPaid, 38m))).ReadAsync<PurchaseDto>();
        Assert.Equal(200m, partial.AmountDue);

        var stats = await admin.GetFromJsonAsync<PurchaseStatsDto>("/api/purchases/stats");
        Assert.True(stats!.Outstanding >= 1);
        Assert.True(stats.AmountDue >= 200m);
    }

    [Fact]
    public async Task Articles_and_suppliers_on_purchases_cannot_be_deleted()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 0);
        var supplierId = await CreateSupplierAsync(admin);
        var purchase = await (await admin.PostAsJsonAsync("/api/purchases", Purchase(supplierId, Line(article.Id, 1, 10m))))
            .ReadAsync<PurchaseDto>();

        var articleRefused = await admin.DeleteAsync($"/api/articles/{article.Id}");
        Assert.Equal(HttpStatusCode.Conflict, articleRefused.StatusCode);
        Assert.Contains("1 purchase", await articleRefused.Content.ReadAsStringAsync());
        var supplierRefused = await admin.DeleteAsync($"/api/suppliers/{supplierId}");
        Assert.Equal(HttpStatusCode.Conflict, supplierRefused.StatusCode);
        Assert.Contains("1 purchase", await supplierRefused.Content.ReadAsStringAsync());

        (await admin.DeleteAsync($"/api/purchases/{purchase.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/articles/{article.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/suppliers/{supplierId}")).StatusCode);
    }

    [Fact]
    public async Task Purchases_need_their_own_permissions()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 0, purchasePrice: 31m);
        var supplierId = await CreateSupplierAsync(admin);

        var writerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.PurchasesRead, Permissions.PurchasesWrite);
        var (writer, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, writerProfile);
        var options = await writer.GetFromJsonAsync<List<ArticleOptionDto>>($"/api/articles/options?search={article.Reference}");
        Assert.Equal(31m, Assert.Single(options!).PurchasePrice);
        Assert.Equal(HttpStatusCode.OK, (await writer.GetAsync("/api/suppliers/options")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await writer.GetAsync("/api/suppliers")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await writer.GetAsync("/api/orders")).StatusCode);
        var created = await writer.PostAsJsonAsync("/api/purchases", Purchase(supplierId, Line(article.Id, 1, 10m)));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var purchaseId = (await created.ReadAsync<PurchaseDto>()).Id;

        // People who sell see articles to pick, but not what they cost.
        var sellerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.OrdersRead, Permissions.OrdersWrite);
        var (seller, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, sellerProfile);
        var sellerOptions = await seller.GetFromJsonAsync<List<ArticleOptionDto>>($"/api/articles/options?search={article.Reference}");
        Assert.Null(Assert.Single(sellerOptions!).PurchasePrice);
        Assert.Equal(HttpStatusCode.Forbidden, (await seller.GetAsync("/api/purchases")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await seller.GetAsync("/api/suppliers/options")).StatusCode);

        var readerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.PurchasesRead);
        var (reader, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, readerProfile);
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync($"/api/purchases/{purchaseId}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync("/api/suppliers/options")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.GetAsync("/api/articles/options")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PutAsJsonAsync($"/api/purchases/{purchaseId}/payment",
            new SavePaymentRequest(PaymentStatus.Paid, 0))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.DeleteAsync($"/api/purchases/{purchaseId}")).StatusCode);
    }
}
