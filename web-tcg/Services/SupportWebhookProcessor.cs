using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using web_tcg.Data;
using web_tcg.Data.Entities;

namespace web_tcg.Services;

/// <summary>Traite un webhook déjà authentifié et stocké. Rejouable : chaque effet est idempotent.</summary>
public sealed class SupportWebhookProcessor(ApplicationDbContext db, SupportService support, IOptions<SupportGitHubOptions> options, ILogger<SupportWebhookProcessor> logger)
{
    private readonly SupportGitHubOptions o = options.Value;

    public async Task<WebhookProcessingStatus> ProcessAsync(GitHubWebhookEvent ev, CancellationToken ct)
    {
        using var doc = JsonDocument.Parse(ev.Payload ?? "{}");
        var root = doc.RootElement;
        if (!root.TryGetProperty("repository", out var repo)
            || !string.Equals(repo.GetProperty("full_name").GetString(), $"{o.Owner}/{o.Repository}", StringComparison.OrdinalIgnoreCase))
            return WebhookProcessingStatus.Ignored;
        if (root.TryGetProperty("installation", out var inst) && o.InstallationId is { Length: > 0 } id && inst.GetProperty("id").GetInt64().ToString() != id)
            return WebhookProcessingStatus.Ignored;
        var repoId = repo.GetProperty("id").GetInt64();

        return ev.EventType switch
        {
            "issues" => await IssueAsync(root, repoId, ct),
            "issue_comment" => await CommentAsync(root, repoId, ct),
            "projects_v2_item" => await ProjectItemAsync(root, ct),
            _ => WebhookProcessingStatus.Ignored
        };
    }

    private Task<GitHubIssueLink?> LinkAsync(long repoId, string nodeId, CancellationToken ct) =>
        db.GitHubIssueLinks.FirstOrDefaultAsync(l => l.RepositoryId == repoId && l.IssueNodeId == nodeId, ct);

    private async Task<WebhookProcessingStatus> IssueAsync(JsonElement root, long repoId, CancellationToken ct)
    {
        var action = root.GetProperty("action").GetString();
        if (action is not ("closed" or "reopened" or "labeled" or "unlabeled")) return WebhookProcessingStatus.Ignored;
        var issue = root.GetProperty("issue");
        var link = await LinkAsync(repoId, issue.GetProperty("node_id").GetString()!, ct);
        if (link == null) return WebhookProcessingStatus.Ignored; // issue de développement, pas un ticket joueur
        var updated = issue.GetProperty("updated_at").GetDateTime().ToUniversalTime();
        if (link.LastEventAt > updated) return WebhookProcessingStatus.Ignored; // livraison reçue dans le désordre
        link.IssueState = issue.GetProperty("state").GetString()!;
        link.IssueStateReason = issue.TryGetProperty("state_reason", out var r) && r.ValueKind == JsonValueKind.String ? r.GetString() : null;
        link.Labels = string.Join(',', issue.GetProperty("labels").EnumerateArray().Select(l => l.GetProperty("name").GetString()));
        link.LastEventAt = updated;
        link.LastSyncAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await support.ApplyIssueStateAsync(link, ct);
        return WebhookProcessingStatus.Processed;
    }

    private async Task<WebhookProcessingStatus> CommentAsync(JsonElement root, long repoId, CancellationToken ct)
    {
        if (root.GetProperty("action").GetString() != "created") return WebhookProcessingStatus.Ignored;
        var comment = root.GetProperty("comment");
        var body = comment.GetProperty("body").GetString();
        // Nos propres commentaires portent un marqueur : ne jamais les reboucler vers le site.
        if (body?.Contains("tcg-support-msg:", StringComparison.Ordinal) == true) return WebhookProcessingStatus.Ignored;
        var reply = SupportRules.ParseReply(body);
        if (reply == null) return WebhookProcessingStatus.Ignored; // commentaire ordinaire = interne
        var sender = root.GetProperty("sender");
        // L'identité vient de la charge utile authentifiée par signature, jamais du texte du commentaire.
        if (!SupportRules.IsMaintainer(sender.GetProperty("login").GetString(), sender.GetProperty("type").GetString(),
                comment.GetProperty("author_association").GetString(), o.Maintainers))
        {
            logger.LogWarning("Commande /support-reply refusée pour {Login}.", sender.GetProperty("login").GetString());
            return WebhookProcessingStatus.Ignored;
        }
        var link = await LinkAsync(repoId, root.GetProperty("issue").GetProperty("node_id").GetString()!, ct);
        if (link == null) return WebhookProcessingStatus.Ignored;
        var commentId = comment.GetProperty("id").GetInt64();
        foreach (var ticket in await db.SupportTickets.Where(t => t.IssueLinkId == link.Id).ToListAsync(ct))
            await support.SupportReplyAsync(ticket, reply, null, commentId, ct);
        return WebhookProcessingStatus.Processed;
    }

    private async Task<WebhookProcessingStatus> ProjectItemAsync(JsonElement root, CancellationToken ct)
    {
        if (root.GetProperty("action").GetString() != "edited" || !root.TryGetProperty("changes", out var ch)
            || !ch.TryGetProperty("field_value", out var fv) || fv.GetProperty("field_name").GetString() != "Status"
            || !fv.TryGetProperty("to", out var to) || to.ValueKind != JsonValueKind.Object) return WebhookProcessingStatus.Ignored;
        var item = root.GetProperty("projects_v2_item");
        var node = item.GetProperty("content_node_id").GetString();
        var link = await db.GitHubIssueLinks.FirstOrDefaultAsync(l => l.IssueNodeId == node, ct);
        if (link == null) return WebhookProcessingStatus.Ignored;
        link.ProjectStatus = to.GetProperty("name").GetString();
        link.ProjectItemId ??= item.GetProperty("node_id").GetString();
        link.LastSyncAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await support.ApplyIssueStateAsync(link, ct);
        return WebhookProcessingStatus.Processed;
    }
}
