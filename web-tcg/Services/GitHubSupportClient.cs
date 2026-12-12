using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace web_tcg.Services;

public sealed class SupportGitHubOptions
{
    public string ApiBase { get; set; } = "https://api.github.com";
    public string? AppId { get; set; }
    public string? InstallationId { get; set; }
    /// <summary>Clé PEM de la GitHub App ; les "\n" littéraux sont acceptés (variables d'environnement).</summary>
    public string? PrivateKey { get; set; }
    public string? WebhookSecret { get; set; }
    public string? Owner { get; set; }
    public string? Repository { get; set; }
    /// <summary>Id GraphQL du Project (PVT_…). Optionnel : sans lui, l'ajout se fait via le workflow natif du Project.</summary>
    public string? ProjectId { get; set; }
    /// <summary>
    /// Jeton limité au Project. Indispensable si le Project appartient à un compte personnel : les jetons
    /// d'installation d'une GitHub App ne peuvent pas accéder aux Projects V2 d'un utilisateur.
    /// </summary>
    public string? ProjectToken { get; set; }
    /// <summary>Logins GitHub autorisés à utiliser /support-reply.</summary>
    public string[] Maintainers { get; set; } = [];
    /// <summary>Vrai uniquement si le dépôt est privé : sinon seul le résumé public du joueur est publié.</summary>
    public bool IncludeDetails { get; set; }
    public int ReconcileMinutes { get; set; } = 15;
    public bool Configured => !string.IsNullOrWhiteSpace(AppId) && !string.IsNullOrWhiteSpace(InstallationId)
        && !string.IsNullOrWhiteSpace(PrivateKey) && !string.IsNullOrWhiteSpace(Owner) && !string.IsNullOrWhiteSpace(Repository);
}

/// <summary>Erreur à réessayer plus tard (réseau, 5xx, rate limit, jeton expiré).</summary>
public sealed class GitHubTransientException(string message, TimeSpan? retryAfter = null) : Exception(message) { public TimeSpan? RetryAfter { get; } = retryAfter; }

/// <summary>Erreur définitive (403/404/422…) : inutile de réessayer sans intervention humaine.</summary>
public sealed class GitHubPermanentException(string message) : Exception(message);

public sealed record GitHubIssue(int Number, string NodeId, long RepositoryId, string State, string? StateReason, string[] Labels);

public interface IGitHubSupportClient
{
    bool Configured { get; }
    Task<GitHubIssue> CreateIssueAsync(string title, string body, IEnumerable<string> labels, CancellationToken ct);
    Task<GitHubIssue?> FindIssueByReferenceAsync(string reference, CancellationToken ct);
    Task<GitHubIssue> GetIssueAsync(int number, CancellationToken ct);
    Task<long> AddCommentAsync(int issueNumber, string body, string marker, CancellationToken ct);
    /// <summary>Ajoute l'issue au Project et retourne (itemId, statut) ; null si aucun jeton Project n'est configuré.</summary>
    Task<(string ItemId, string? Status)?> AddToProjectAsync(string issueNodeId, CancellationToken ct);
    Task<string?> GetProjectStatusAsync(string issueNodeId, CancellationToken ct);
}

public sealed class GitHubSupportClient(IHttpClientFactory http, IOptions<SupportGitHubOptions> options, TimeProvider clock) : IGitHubSupportClient
{
    public const string ClientName = "github-support";
    private readonly SupportGitHubOptions o = options.Value;
    private readonly SemaphoreSlim tokenLock = new(1, 1);
    private (string Token, DateTimeOffset Expires)? token;
    private long repositoryId;

    public bool Configured => o.Configured;
    private string Repo => $"repos/{o.Owner}/{o.Repository}";

    private string Jwt()
    {
        using var rsa = RSA.Create();
        rsa.ImportFromPem(o.PrivateKey!.Replace("\\n", "\n"));
        static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var now = clock.GetUtcNow().ToUnixTimeSeconds();
        var head = B64(Encoding.UTF8.GetBytes("""{"alg":"RS256","typ":"JWT"}"""));
        var claims = B64(Encoding.UTF8.GetBytes($$"""{"iat":{{now - 60}},"exp":{{now + 540}},"iss":"{{o.AppId}}"}"""));
        return $"{head}.{claims}.{B64(rsa.SignData(Encoding.ASCII.GetBytes($"{head}.{claims}"), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))}";
    }

    private async Task<string> InstallationTokenAsync(CancellationToken ct)
    {
        if (token is { } t && t.Expires - clock.GetUtcNow() > TimeSpan.FromMinutes(5)) return t.Token;
        await tokenLock.WaitAsync(ct);
        try
        {
            if (token is { } t2 && t2.Expires - clock.GetUtcNow() > TimeSpan.FromMinutes(5)) return t2.Token;
            using var doc = await SendAsync(HttpMethod.Post, $"app/installations/{o.InstallationId}/access_tokens", null, Jwt(), ct);
            var root = doc!.RootElement;
            token = (root.GetProperty("token").GetString()!, root.GetProperty("expires_at").GetDateTimeOffset());
            return token.Value.Token;
        }
        finally { tokenLock.Release(); }
    }

    private async Task<JsonDocument?> SendAsync(HttpMethod method, string path, object? body, string bearer, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, $"{o.ApiBase.TrimEnd('/')}/{path}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        if (body != null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        HttpResponseMessage response;
        try { response = await http.CreateClient(ClientName).SendAsync(request, ct); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        { throw new GitHubTransientException("GitHub injoignable : " + e.Message); }
        using (response)
        {
            if (response.IsSuccessStatusCode)
                return response.StatusCode == HttpStatusCode.NoContent ? null : await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var limited = response.Headers.TryGetValues("x-ratelimit-remaining", out var rem) && rem.First() == "0";
            var retry = response.Headers.RetryAfter?.Delta;
            if (response.StatusCode == HttpStatusCode.Unauthorized) token = null;
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500
                || (response.StatusCode == HttpStatusCode.Forbidden && (limited || retry != null)))
                throw new GitHubTransientException($"GitHub {(int)response.StatusCode}", retry);
            throw new GitHubPermanentException($"GitHub {(int)response.StatusCode} sur {method} {path.Split('?')[0]}");
        }
    }

    private async Task<JsonDocument> AppAsync(HttpMethod m, string path, object? body, CancellationToken ct) =>
        (await SendAsync(m, path, body, await InstallationTokenAsync(ct), ct))!;

    private async Task<long> RepositoryIdAsync(CancellationToken ct)
    {
        if (repositoryId != 0) return repositoryId;
        using var doc = await AppAsync(HttpMethod.Get, Repo, null, ct);
        return repositoryId = doc.RootElement.GetProperty("id").GetInt64();
    }

    private async Task<GitHubIssue> ToIssueAsync(JsonElement e, CancellationToken ct) => new(
        e.GetProperty("number").GetInt32(), e.GetProperty("node_id").GetString()!, await RepositoryIdAsync(ct), e.GetProperty("state").GetString()!,
        e.TryGetProperty("state_reason", out var r) && r.ValueKind == JsonValueKind.String ? r.GetString() : null,
        e.GetProperty("labels").EnumerateArray().Select(l => l.GetProperty("name").GetString()!).ToArray());

    public async Task<GitHubIssue> CreateIssueAsync(string title, string body, IEnumerable<string> labels, CancellationToken ct)
    {
        using var doc = await AppAsync(HttpMethod.Post, $"{Repo}/issues", new { title, body, labels }, ct);
        return await ToIssueAsync(doc.RootElement, ct);
    }

    public async Task<GitHubIssue?> FindIssueByReferenceAsync(string reference, CancellationToken ct)
    {
        var q = Uri.EscapeDataString($"repo:{o.Owner}/{o.Repository} is:issue \"{reference}\" in:title");
        using var doc = await AppAsync(HttpMethod.Get, $"search/issues?q={q}&per_page=1", null, ct);
        var first = doc.RootElement.GetProperty("items").EnumerateArray().FirstOrDefault();
        return first.ValueKind == JsonValueKind.Object ? await ToIssueAsync(first, ct) : null;
    }

    public async Task<GitHubIssue> GetIssueAsync(int number, CancellationToken ct)
    {
        using var doc = await AppAsync(HttpMethod.Get, $"{Repo}/issues/{number}", null, ct);
        return await ToIssueAsync(doc.RootElement, ct);
    }

    public async Task<long> AddCommentAsync(int issueNumber, string body, string marker, CancellationToken ct)
    {
        // Une réponse réseau perdue peut cacher un commentaire déjà publié : on le retrouve par son marqueur.
        using (var list = await AppAsync(HttpMethod.Get, $"{Repo}/issues/{issueNumber}/comments?per_page=100&sort=created&direction=desc", null, ct))
            foreach (var c in list.RootElement.EnumerateArray())
                if (c.GetProperty("body").GetString()?.Contains(marker, StringComparison.Ordinal) == true) return c.GetProperty("id").GetInt64();
        using var doc = await AppAsync(HttpMethod.Post, $"{Repo}/issues/{issueNumber}/comments", new { body }, ct);
        return doc.RootElement.GetProperty("id").GetInt64();
    }

    private async Task<JsonDocument> GraphQlAsync(string query, object variables, CancellationToken ct)
    {
        var doc = (await SendAsync(HttpMethod.Post, "graphql", new { query, variables }, o.ProjectToken!, ct))!;
        if (doc.RootElement.TryGetProperty("errors", out var errors))
        {
            var text = errors.ToString();
            doc.Dispose();
            throw text.Contains("RATE_LIMITED") ? new GitHubTransientException("GraphQL rate limit") : new GitHubPermanentException("GraphQL : " + Truncate(text));
        }
        return doc;
    }

    private static string Truncate(string s) => s.Length > 200 ? s[..200] : s;

    public async Task<(string ItemId, string? Status)?> AddToProjectAsync(string issueNodeId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(o.ProjectToken) || string.IsNullOrWhiteSpace(o.ProjectId)) return null;
        using var doc = await GraphQlAsync("mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}",
            new { p = o.ProjectId, c = issueNodeId }, ct);
        var item = doc.RootElement.GetProperty("data").GetProperty("addProjectV2ItemById").GetProperty("item");
        var itemId = item.GetProperty("id").GetString()!;
        // Un item déjà avancé (reprise après échec, workflow natif) garde son statut.
        if (item.TryGetProperty("fieldValueByName", out var v) && v.ValueKind == JsonValueKind.Object)
            return (itemId, v.GetProperty("name").GetString());
        return (itemId, await SetNewStatusAsync(itemId, ct));
    }

    private async Task<string?> SetNewStatusAsync(string itemId, CancellationToken ct)
    {
        using var doc = await GraphQlAsync("query($p:ID!){node(id:$p){... on ProjectV2{field(name:\"Status\"){... on ProjectV2SingleSelectField{id options{id name}}}}}}",
            new { p = o.ProjectId }, ct);
        var field = doc.RootElement.GetProperty("data").GetProperty("node").GetProperty("field");
        foreach (var option in field.GetProperty("options").EnumerateArray())
        {
            var name = option.GetProperty("name").GetString();
            if (SupportRules.Normalize(name) != "nouveau") continue;
            using var _ = await GraphQlAsync("mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}",
                new { p = o.ProjectId, i = itemId, f = field.GetProperty("id").GetString(), o = option.GetProperty("id").GetString() }, ct);
            return name;
        }
        return null; // option « Nouveau » renommée : l'item reste sans statut
    }

    public async Task<string?> GetProjectStatusAsync(string issueNodeId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(o.ProjectToken) || string.IsNullOrWhiteSpace(o.ProjectId)) return null;
        using var doc = await GraphQlAsync("query($i:ID!){node(id:$i){... on Issue{projectItems(first:10){nodes{project{id} fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}",
            new { i = issueNodeId }, ct);
        foreach (var item in doc.RootElement.GetProperty("data").GetProperty("node").GetProperty("projectItems").GetProperty("nodes").EnumerateArray())
            if (item.GetProperty("project").GetProperty("id").GetString() == o.ProjectId
                && item.TryGetProperty("fieldValueByName", out var v) && v.ValueKind == JsonValueKind.Object)
                return v.GetProperty("name").GetString();
        return null;
    }
}
