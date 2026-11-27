using System.Net;
using System.Net.Http.Json;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Domain;

namespace UserAdmin.Tests;

/// <summary>Each test uses its own year, since there is one inventory per year in the shared database.</summary>
[Collection("api")]
public class InventoryTests(ApiFixture api)
{
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.Today);

    private static async Task<ArticleDto> CreateArticleAsync(HttpClient admin, int quantity, decimal cost = 20m) =>
        await (await admin.PostAsJsonAsync("/api/articles", new SaveArticleRequest(
            $"INV {Guid.NewGuid():N}", "Spark plug", "NGK", "Ignition", null, null, "B-2", null, cost, 40m, quantity, 0)))
            .ReadAsync<ArticleDto>();

    private static async Task<StockCountDto> StartAsync(HttpClient admin, int year)
    {
        var created = await admin.PostAsJsonAsync("/api/inventories", new CreateStockCountRequest(year, null));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        return await created.ReadAsync<StockCountDto>();
    }

    private static async Task<StockCountLineDto> LineOfAsync(HttpClient admin, int countId, ArticleDto article) =>
        Assert.Single((await admin.GetFromJsonAsync<PagedResult<StockCountLineDto>>(
            $"/api/inventories/{countId}/lines?search={article.Reference}"))!.Items);

    private static Task<HttpResponseMessage> CountAsync(HttpClient admin, int countId, int lineId, int? quantity) =>
        admin.PutAsJsonAsync($"/api/inventories/{countId}/lines/{lineId}", new CountLineRequest(quantity));

    private static async Task<int> StockOfAsync(HttpClient admin, int articleId) =>
        (await admin.GetFromJsonAsync<ArticleDto>($"/api/articles/{articleId}"))!.Quantity;

    [Fact]
    public async Task Validating_applies_each_difference_and_keeps_later_sales()
    {
        var admin = await api.AdminClientAsync();
        var missing = await CreateArticleAsync(admin, quantity: 10, cost: 20m);
        var extra = await CreateArticleAsync(admin, quantity: 5, cost: 30m);
        var untouched = await CreateArticleAsync(admin, quantity: 3);
        var count = await StartAsync(admin, 2001);
        Assert.Equal(StockCountStatus.InProgress, count.Status);

        var missingLine = await LineOfAsync(admin, count.Id, missing);
        Assert.Equal(10, missingLine.ExpectedQuantity);
        Assert.Equal("B-2", missingLine.Location);
        var counted = await (await CountAsync(admin, count.Id, missingLine.Id, 8)).ReadAsync<StockCountLineDto>();
        Assert.Equal(-2, counted.Difference);
        Assert.Equal(-40m, counted.DifferenceValue);
        Assert.Equal("System Administrator", counted.CountedBy);

        // 3 are sold after counting: they must stay sold.
        var sold = await (await admin.PostAsJsonAsync("/api/orders", new SaveOrderRequest(Today, null, null,
            [new OrderLineRequest(missing.Id, 3, 40m)], PaymentStatus.Paid, 0))).ReadAsync<OrderDto>();
        (await admin.PostAsJsonAsync("/api/delivery-notes", new SaveDeliveryNoteRequest(sold.Id, Today, null, null)))
            .EnsureSuccessStatusCode();

        // 2 more delivered than on record: counted after a sale of 0, so the difference is +2.
        var extraLine = await LineOfAsync(admin, count.Id, extra);
        (await CountAsync(admin, count.Id, extraLine.Id, 7)).EnsureSuccessStatusCode();

        var progress = await admin.GetFromJsonAsync<StockCountDto>($"/api/inventories/{count.Id}");
        Assert.Equal(2, progress!.CountedCount);
        Assert.Equal(2, progress.DifferenceCount);
        Assert.Equal(20m, progress.DifferenceValue);
        Assert.Equal(8 * 20m + 7 * 30m, progress.CountedValue);
        Assert.True(progress.LineCount >= 3);

        var validated = await (await admin.PostAsync($"/api/inventories/{count.Id}/validate", null)).ReadAsync<StockCountDto>();
        Assert.Equal(StockCountStatus.Validated, validated.Status);
        Assert.Equal("System Administrator", validated.ValidatedBy);

        Assert.Equal(5, await StockOfAsync(admin, missing.Id));
        Assert.Equal(7, await StockOfAsync(admin, extra.Id));
        Assert.Equal(3, await StockOfAsync(admin, untouched.Id));

        // Locked from now on, and validating twice does not apply the differences twice.
        Assert.Equal(HttpStatusCode.Conflict, (await CountAsync(admin, count.Id, extraLine.Id, 9)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/inventories/{count.Id}/validate", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/inventories/{count.Id}")).StatusCode);
        Assert.Equal(7, await StockOfAsync(admin, extra.Id));
    }

    [Fact]
    public async Task Inventories_are_one_per_year_and_can_be_filtered_cleared_and_deleted()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 4);
        var other = await CreateArticleAsync(admin, quantity: 4);
        var count = await StartAsync(admin, 2002);

        var again = await admin.PostAsJsonAsync("/api/inventories", new CreateStockCountRequest(2002, null));
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Contains("already an inventory for 2002", await again.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/inventories", new CreateStockCountRequest(1999, null))).StatusCode);

        var empty = await admin.PostAsync($"/api/inventories/{count.Id}/validate", null);
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        Assert.Contains("Count at least one article", await empty.Content.ReadAsStringAsync());

        var line = await LineOfAsync(admin, count.Id, article);
        var otherLine = await LineOfAsync(admin, count.Id, other);
        (await CountAsync(admin, count.Id, line.Id, 1)).EnsureSuccessStatusCode();
        (await CountAsync(admin, count.Id, otherLine.Id, 4)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await CountAsync(admin, count.Id, line.Id, -1)).StatusCode);

        async Task<int[]> Ids(string filter) =>
            (await admin.GetFromJsonAsync<PagedResult<StockCountLineDto>>(
                $"/api/inventories/{count.Id}/lines?filter={filter}&pageSize=200"))!.Items.Select(l => l.Id).ToArray();
        Assert.Contains(line.Id, await Ids("differences"));
        Assert.DoesNotContain(otherLine.Id, await Ids("differences"));
        Assert.Contains(otherLine.Id, await Ids("counted"));
        Assert.DoesNotContain(line.Id, await Ids("uncounted"));

        var cleared = await (await CountAsync(admin, count.Id, line.Id, null)).ReadAsync<StockCountLineDto>();
        Assert.Null(cleared.CountedQuantity);
        Assert.Null(cleared.CountedBy);
        Assert.Contains(line.Id, await Ids("uncounted"));

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/inventories/{count.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/inventories/{count.Id}")).StatusCode);
        Assert.Equal(4, await StockOfAsync(admin, article.Id));
    }

    [Fact]
    public async Task Deleting_an_article_keeps_its_line()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 2);
        var count = await StartAsync(admin, 2003);
        var line = await LineOfAsync(admin, count.Id, article);
        (await CountAsync(admin, count.Id, line.Id, 2)).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/articles/{article.Id}")).StatusCode);
        var kept = await LineOfAsync(admin, count.Id, article);
        Assert.Null(kept.ArticleId);
        Assert.Equal(article.Reference, kept.Reference);
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/inventories/{count.Id}/validate", null)).StatusCode);
    }

    [Fact]
    public async Task Inventories_need_their_own_permissions()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 2);
        var count = await StartAsync(admin, 2004);
        var line = await LineOfAsync(admin, count.Id, article);

        var readerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.InventoryRead);
        var (reader, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, readerProfile);
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync("/api/inventories")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync($"/api/inventories/{count.Id}/lines")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await CountAsync(reader, count.Id, line.Id, 1)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostAsync($"/api/inventories/{count.Id}/validate", null)).StatusCode);

        var counterProfile = await AuthTests.CreateProfileAsync(admin, Permissions.InventoryRead, Permissions.InventoryWrite);
        var (counter, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, counterProfile);
        Assert.Equal(HttpStatusCode.OK, (await CountAsync(counter, count.Id, line.Id, 1)).StatusCode);

        var nothing = await AuthTests.CreateProfileAsync(admin);
        var (outsider, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, nothing);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync("/api/inventories")).StatusCode);
    }
}
