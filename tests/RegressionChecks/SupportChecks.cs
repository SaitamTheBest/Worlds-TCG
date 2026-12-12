using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using web_tcg.Data.Entities;
using web_tcg.Services;

public static class SupportChecks
{
    sealed class Handler : HttpMessageHandler
    {
        public int TokenCalls, IssueCalls, StatusWrites; public HttpStatusCode IssueStatus = HttpStatusCode.Created;
        public string ItemStatus = "null";
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            var path = r.RequestUri!.AbsolutePath;
            string json; var status = HttpStatusCode.OK;
            if (path.EndsWith("/graphql"))
            {
                var query = r.Content!.ReadAsStringAsync(ct).Result;
                if (query.Contains("addProjectV2ItemById")) json = """{"data":{"addProjectV2ItemById":{"item":{"id":"IT","fieldValueByName":""" + ItemStatus + "}}}}";
                else if (query.Contains("updateProjectV2ItemFieldValue")) { StatusWrites++; json = """{"data":{}}"""; }
                else json = """{"data":{"node":{"field":{"id":"F","options":[{"id":"a","name":"Nouveau"}]}}}}""";
            }
            else if (path.EndsWith("/access_tokens")) { TokenCalls++; status = HttpStatusCode.Created; json = """{"token":"inst-token","expires_at":"2099-01-01T00:00:00Z"}"""; }
            else if (path.EndsWith("/issues")) { IssueCalls++; status = IssueStatus; json = """{"number":7,"node_id":"I_x","state":"open","labels":[{"name":"needs-triage"}]}"""; }
            else json = """{"id":99}""";
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") });
        }
    }
    sealed class Factory(HttpClient c) : IHttpClientFactory { public HttpClient CreateClient(string n) => c; }

    public static async Task RunAsync(Action<bool, string> check)
    {
        // Signature : corps exact, secret exact, comparaison tolérante aux entrées invalides.
        var body = Encoding.UTF8.GetBytes("""{"a":1}""");
        var sig = "sha256=" + Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes("s3cret"), body)).ToLowerInvariant();
        check(SupportRules.VerifySignature(body, sig, "s3cret"), "Support : signature valide acceptée");
        check(!SupportRules.VerifySignature(body, sig, "autre"), "Support : mauvais secret refusé");
        check(!SupportRules.VerifySignature(Encoding.UTF8.GetBytes("""{"a":2}"""), sig, "s3cret"), "Support : corps modifié refusé");
        check(!SupportRules.VerifySignature(body, "sha256=zz", "s3cret") && !SupportRules.VerifySignature(body, null, "s3cret") && !SupportRules.VerifySignature(body, sig, ""), "Support : signature absente, illisible ou secret vide refusés");

        // /support-reply : seule une vraie ligne de commande compte ; l'identité ne vient jamais du texte.
        check(SupportRules.ParseReply("/support-reply Bonjour joueur") == "Bonjour joueur", "Support : commande /support-reply lue");
        check(SupportRules.ParseReply("note interne\n/support-reply suite\nligne 2") == "suite\nligne 2", "Support : commande en milieu de commentaire");
        check(SupportRules.ParseReply("on pourrait utiliser /support-reply ici") == null, "Support : commande hors début de ligne ignorée");
        check(SupportRules.ParseReply("> /support-reply cité") == null && SupportRules.ParseReply("/support-reply") == null && SupportRules.ParseReply("simple commentaire") == null, "Support : commentaire ordinaire reste interne");
        string[] team = ["Maintainer"];
        check(SupportRules.IsMaintainer("maintainer", "User", "OWNER", team), "Support : mainteneur autorisé");
        check(!SupportRules.IsMaintainer("maintainer", "Bot", "OWNER", team) && !SupportRules.IsMaintainer("maintainer", "User", "NONE", team)
            && !SupportRules.IsMaintainer("intrus", "User", "OWNER", team), "Support : bot, non-membre ou login hors liste refusés");

        // Statuts : fermeture ≠ résolution ; doublon et refus distincts.
        check(SupportRules.MapIssue("closed", "completed", null, "")?.Status == SupportPublicStatus.AwaitingDeploy, "Support : issue fermée sans confirmation n'est pas « résolue »");
        check(SupportRules.MapIssue("closed", "completed", "Terminé", "")?.Status == SupportPublicStatus.Resolved, "Support : Terminé + fermée = résolue");
        check(SupportRules.MapIssue("closed", "completed", null, "status:deployed")?.Status == SupportPublicStatus.Resolved, "Support : label status:deployed = résolue");
        check(SupportRules.MapIssue("closed", "not_planned", null, "") is (SupportPublicStatus.Closed, SupportCloseReason.Rejected), "Support : not_planned = fermé non retenu");
        check(SupportRules.MapIssue("closed", "completed", null, "duplicate") is (SupportPublicStatus.Closed, SupportCloseReason.Duplicate), "Support : doublon distinct");
        check(SupportRules.MapIssue("open", null, "Prêt pour déploiement", "")?.Status == SupportPublicStatus.AwaitingDeploy, "Support : accents du Project normalisés");
        check(SupportRules.MapIssue("open", null, "En test", "")?.Status == SupportPublicStatus.Validating && SupportRules.MapIssue("open", null, null, "") == null, "Support : test = validation ; sans info on conserve");

        // Confidentialité : le dépôt est public.
        var t = new SupportTicket { Id = 125, Category = SupportCategory.Bug, Module = "pvp", Subject = "Perte jean@x.fr", Description = "SECRET-PRIVÉ ip 10.0.0.1", PublicSummary = "Crash @admin voir #12 mail a@b.co" };
        var pub = SupportRules.IssueBody(t, "v1.2", false);
        check(t.Reference == "TCG-000125" && SupportRules.IssueTitle(t, false).Contains("TCG-000125") && !SupportRules.IssueTitle(t, false).Contains("jean"), "Support : référence lisible, sujet absent du titre public");
        check(!pub.Contains("SECRET-PRIVÉ") && !pub.Contains("a@b.co") && !pub.Contains("@admin") && !pub.Contains("#12"), "Support : description privée, e-mails, mentions et liens #n absents de l'issue publique");
        check(!SupportRules.Redact("token ghp_abcdefghijklmnop et 192.168.0.1 /support-reply x").Contains("ghp_abcdefghijklmnop") && !SupportRules.Redact("192.168.0.1").Contains("192"), "Support : secrets et IP masqués");
        check(!SupportRules.Categories[SupportCategory.Security].SyncsToGitHub && !SupportRules.Categories[SupportCategory.Account].SyncsToGitHub, "Support : sécurité et compte jamais envoyés à GitHub");
        check(SupportRules.Backoff(1, new Random(1)) < SupportRules.Backoff(6, new Random(1)) && SupportRules.Backoff(30) <= TimeSpan.FromHours(1), "Support : backoff croissant et borné");

        // Client GitHub : jeton d'installation réutilisé, erreurs classées.
        using var rsa = RSA.Create(2048);
        var handler = new Handler();
        using var http = new HttpClient(handler);
        var opts = Options.Create(new SupportGitHubOptions { AppId = "1", InstallationId = "2", Owner = "o", Repository = "r", PrivateKey = rsa.ExportRSAPrivateKeyPem() });
        var client = new GitHubSupportClient(new Factory(http), opts, TimeProvider.System);
        var issue = await client.CreateIssueAsync("t", "b", ["x"], default);
        await client.CreateIssueAsync("t", "b", ["x"], default);
        check(issue.Number == 7 && handler.TokenCalls == 1 && handler.IssueCalls == 2, "Support : jeton d'installation mis en cache entre deux appels");
        handler.IssueStatus = HttpStatusCode.BadGateway;
        var transient = false; try { await client.CreateIssueAsync("t", "b", [], default); } catch (GitHubTransientException) { transient = true; }
        handler.IssueStatus = HttpStatusCode.UnprocessableEntity;
        var permanent = false; try { await client.CreateIssueAsync("t", "b", [], default); } catch (GitHubPermanentException) { permanent = true; }
        check(transient && permanent, "Support : 5xx réessayable, 422 définitif");

        opts.Value.ProjectId = "P"; opts.Value.ProjectToken = "t";
        var added = await client.AddToProjectAsync("I_x", default);
        check(added?.Status == "Nouveau" && handler.StatusWrites == 1, "Support : nouvel item du Project mis à « Nouveau »");
        handler.ItemStatus = """{"name":"En cours"}""";
        added = await client.AddToProjectAsync("I_x", default);
        check(added?.Status == "En cours" && handler.StatusWrites == 1, "Support : statut existant jamais écrasé");
    }
}
