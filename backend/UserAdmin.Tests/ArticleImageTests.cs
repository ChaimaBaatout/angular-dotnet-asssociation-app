using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;

namespace UserAdmin.Tests;

[Collection("api")]
public class ArticleImageTests(ApiFixture api)
{
    private static string Unique(string prefix) => $"{prefix} {Guid.NewGuid():N}";

    private static async Task<ArticleDto> CreateArticleAsync(HttpClient admin) =>
        await (await admin.PostAsJsonAsync("/api/articles", new SaveArticleRequest(
            Unique("REF"), "Brake disc", "Brembo", "Brakes", null, null, null, null, 50m, 90m, 3, 0)))
            .ReadAsync<ArticleDto>();

    /// <summary>Bytes that start like a JPEG (or PNG), followed by a marker so each upload can be told apart.</summary>
    private static byte[] Jpeg(byte marker, int size = 64)
    {
        var bytes = new byte[size];
        bytes[0] = 0xFF; bytes[1] = 0xD8; bytes[2] = 0xFF; bytes[3] = 0xE0;
        bytes[^1] = marker;
        return bytes;
    }

    private static byte[] Png() => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 1];

    private static MultipartFormDataContent Upload(byte[] image, byte[] thumbnail, string claimedType = "image/jpeg")
    {
        var form = new MultipartFormDataContent();
        var main = new ByteArrayContent(image);
        main.Headers.ContentType = new MediaTypeHeaderValue(claimedType);
        form.Add(main, "image", "photo.jpg");
        var small = new ByteArrayContent(thumbnail);
        small.Headers.ContentType = new MediaTypeHeaderValue(claimedType);
        form.Add(small, "thumbnail", "photo-small.jpg");
        return form;
    }

    [Fact]
    public async Task Photos_are_added_served_reordered_and_removed()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin);
        Assert.Empty(article.ImageIds);

        var first = await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(Jpeg(1), Jpeg(11, 16)));
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var second = await (await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(Png(), Png()))).ReadAsync<ArticleDto>();
        Assert.Equal(2, second.ImageIds.Count);
        var (one, two) = (second.ImageIds[0], second.ImageIds[1]);

        // The full photo and the small copy, with their real type and a long cache.
        var full = await admin.GetAsync($"/api/articles/images/{one}");
        Assert.Equal("image/jpeg", full.Content.Headers.ContentType!.MediaType);
        Assert.Equal(1, (await full.Content.ReadAsByteArrayAsync())[^1]);
        Assert.Contains("immutable", full.Headers.CacheControl!.ToString());
        var small = await admin.GetByteArrayAsync($"/api/articles/images/{one}?thumbnail=true");
        Assert.Equal(11, small[^1]);
        var png = await admin.GetAsync($"/api/articles/images/{two}");
        Assert.Equal("image/png", png.Content.Headers.ContentType!.MediaType);

        // The list shows the main photo first.
        var listed = await admin.GetFromJsonAsync<ArticleDto>($"/api/articles/{article.Id}");
        Assert.Equal([one, two], listed!.ImageIds);
        var main = await (await admin.PutAsync($"/api/articles/{article.Id}/images/{two}/main", null)).ReadAsync<ArticleDto>();
        Assert.Equal([two, one], main.ImageIds);

        var removed = await (await admin.DeleteAsync($"/api/articles/{article.Id}/images/{two}")).ReadAsync<ArticleDto>();
        Assert.Equal([one], removed.ImageIds);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/articles/images/{two}")).StatusCode);

        // Deleting the article takes its photos with it.
        (await admin.DeleteAsync($"/api/articles/{article.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/articles/images/{one}")).StatusCode);
    }

    [Fact]
    public async Task Only_pictures_are_taken_and_at_most_six()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin);

        // A text file claiming to be a JPEG is recognised by its content and refused.
        var fake = "not a picture, just text"u8.ToArray();
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(fake, fake))).StatusCode);
        var missing = new MultipartFormDataContent { { new ByteArrayContent(Jpeg(1)), "image", "photo.jpg" } };
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/articles/{article.Id}/images", missing)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/articles/{article.Id}/images",
            Upload(Jpeg(1, 4 * 1024 * 1024 - 100_000), Jpeg(2)))).StatusCode);

        for (byte i = 0; i < 6; i++)
            (await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(Jpeg(i), Jpeg(i)))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict,
            (await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(Jpeg(7), Jpeg(7)))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await admin.PostAsync("/api/articles/999999/images", Upload(Jpeg(1), Jpeg(1)))).StatusCode);
    }

    [Fact]
    public async Task Viewing_photos_needs_the_articles_permission_and_changing_them_needs_write()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin);
        var withPhoto = await (await admin.PostAsync($"/api/articles/{article.Id}/images", Upload(Jpeg(1), Jpeg(1))))
            .ReadAsync<ArticleDto>();
        var imageId = withPhoto.ImageIds.Single();

        var readerProfile = await AuthTests.CreateProfileAsync(admin, Permissions.ArticlesRead);
        var (reader, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, readerProfile);
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync($"/api/articles/images/{imageId}?thumbnail=true")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await reader.PostAsync($"/api/articles/{article.Id}/images", Upload(Jpeg(2), Jpeg(2)))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.DeleteAsync($"/api/articles/{article.Id}/images/{imageId}")).StatusCode);

        var outsiderProfile = await AuthTests.CreateProfileAsync(admin);
        var (outsider, _, _) = await AuthTests.CreateSignedInUserAsync(api, admin, outsiderProfile);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"/api/articles/images/{imageId}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.NewClient().GetAsync($"/api/articles/images/{imageId}")).StatusCode);
    }
}
