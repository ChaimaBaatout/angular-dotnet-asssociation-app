using System.Net;
using System.Net.Http.Json;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;

namespace UserAdmin.Tests;

[Collection("api")]
public class LanguageTests(ApiFixture api)
{
    private const string Password = "a-language-password";

    private static string UniqueEmail() => $"{Guid.NewGuid():N}@test.local";

    private static HttpClient InFrench(HttpClient client)
    {
        client.DefaultRequestHeaders.AcceptLanguage.ParseAdd("fr-FR");
        return client;
    }

    /// <summary>Signs up in the given language and sets a password, returning a client signed in to the account.</summary>
    private async Task<(HttpClient Client, string Email, SessionResponse Session)> SignUpAsync(string? acceptLanguage)
    {
        var client = api.NewClient();
        if (acceptLanguage is not null) client.DefaultRequestHeaders.AcceptLanguage.ParseAdd(acceptLanguage);
        var email = UniqueEmail();
        (await client.PostAsJsonAsync("/api/auth/register", new RegisterRequest(email, "Lang", "User"))).EnsureSuccessStatusCode();
        var token = CapturingEmailSender.TokenIn(await api.Emails.WaitForAsync(email));
        (await client.PostAsJsonAsync("/api/auth/reset-password", new ResetPasswordRequest(token, Password))).EnsureSuccessStatusCode();
        var session = await client.LoginAsync(email, Password);
        client.UseToken(session.AccessToken);
        return (client, email, session);
    }

    [Fact]
    public async Task Sign_up_keeps_the_language_it_was_made_in_and_emails_in_it()
    {
        var french = await SignUpAsync("fr-FR,fr;q=0.9,en;q=0.8");
        var english = await SignUpAsync("en-GB");

        Assert.Equal("fr", french.Session.User.Language);
        Assert.Equal("en", english.Session.User.Language);
        Assert.StartsWith("Terminez", api.Emails.To(french.Email)[0].Subject);
        Assert.StartsWith("Finish", api.Emails.To(english.Email)[0].Subject);
    }

    [Fact]
    public async Task Users_created_by_an_administrator_start_in_french()
    {
        var admin = await api.AdminClientAsync();
        var profileId = (await (await admin.GetAsync("/api/profiles/options")).ReadAsync<List<ProfileOptionDto>>())[0].Id;
        var email = UniqueEmail();
        var created = await (await admin.PostAsJsonAsync("/api/users",
            new SaveUserRequest(email, "Admin", "Made", null, profileId))).ReadAsync<CreatedUserResponse>();

        var session = await api.NewClient().LoginAsync(email, created.TemporaryPassword);

        Assert.Equal("fr", session.User.Language);
    }

    [Fact]
    public async Task Each_user_can_change_their_language()
    {
        var (client, email, _) = await SignUpAsync(null);

        var changed = await (await client.PutAsJsonAsync("/api/me/language", new SetLanguageRequest("fr"))).ReadAsync<CurrentUserDto>();
        var later = await api.NewClient().LoginAsync(email, Password);

        Assert.Equal("fr", changed.Language);
        Assert.Equal("fr", later.User.Language);
    }

    [Fact]
    public async Task Only_supported_languages_can_be_chosen()
    {
        var (client, _, _) = await SignUpAsync(null);

        var refused = await client.PutAsJsonAsync("/api/me/language", new SetLanguageRequest("de"));

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
    }

    [Fact]
    public async Task Password_reset_emails_use_the_account_language()
    {
        var (client, email, _) = await SignUpAsync(null);
        (await client.PutAsJsonAsync("/api/me/language", new SetLanguageRequest("fr"))).EnsureSuccessStatusCode();
        await api.SkipEmailCooldownAsync(email);

        // Asked for from an English browser, but sent in the language the account chose.
        (await api.NewClient().PostAsJsonAsync("/api/auth/forgot-password", new ForgotPasswordRequest(email))).EnsureSuccessStatusCode();

        var reset = await api.Emails.WaitForAsync(email, count: 2);
        Assert.StartsWith("Réinitialisez", reset.Subject);
        Assert.Contains("Choisissez un nouveau mot de passe", reset.Body);
    }

    [Fact]
    public async Task Messages_follow_the_request_language()
    {
        var request = new LoginRequest(UniqueEmail(), "wrong-password");

        var french = await InFrench(api.NewClient()).PostAsJsonAsync("/api/auth/login", request);
        var english = await api.NewClient().PostAsJsonAsync("/api/auth/login", request);

        Assert.Contains("mot de passe incorrect", await french.Content.ReadAsStringAsync());
        Assert.Contains("Invalid email or password", await english.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Validation_messages_and_permission_names_are_translated()
    {
        var admin = InFrench(await api.AdminClientAsync());

        var permissions = await (await admin.GetAsync("/api/profiles/permissions")).ReadAsync<List<PermissionInfo>>();
        var badPhone = await admin.PutAsJsonAsync("/api/me", new UpdateMeRequest("System", "Administrator", "not a phone"));

        Assert.Contains(permissions, p => p.Code == Permissions.OrdersRead && p.Group == "Commandes");
        Assert.Contains("numéro de téléphone valide", await badPhone.Content.ReadAsStringAsync());
    }
}
