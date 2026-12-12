using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Data.Enums;

namespace web_tcg.Services;

/// <summary>Règles métier du support. La base locale reste la référence des droits et des conversations privées.</summary>
public sealed class SupportService(ApplicationDbContext db, NotificationService notifications)
{
    private readonly List<Notification> pending = [];

    private string Url(SupportTicket t) => $"/Support/Ticket/{t.Id}";

    private void Notify(SupportTicket t, string title, string message) =>
        pending.Add(notifications.AddPending(t.UserId, title, $"{t.Reference} : {message}", NotificationType.Info, Url(t)));

    private async Task SaveAsync(CancellationToken ct)
    {
        await db.SaveChangesAsync(ct);
        foreach (var n in pending)
            try { await notifications.PublishAsync(n, ct); } catch (Exception) { /* la notification reste lisible en base */ }
        pending.Clear();
    }

    private void Log(SupportTicket t, string type, SupportAuthorType actor, SupportPublicStatus? from = null, SupportPublicStatus? to = null) =>
        db.SupportTicketHistory.Add(new SupportTicketHistory { Ticket = t, EventType = type, Actor = actor, PreviousStatus = from, NewStatus = to });

    /// <summary>Références métier (partie, enchère) : acceptées seulement si elles appartiennent au joueur.</summary>
    public async Task<string?> ValidateReferencesAsync(string userId, IDictionary<string, string> details, CancellationToken ct)
    {
        if (details.TryGetValue("match", out var m) && !string.IsNullOrWhiteSpace(m))
        {
            if (!Guid.TryParse(m, out var id) || !await db.Set<GameMatch>().AnyAsync(x => x.Id == id && (x.PlayerOneId == userId || x.PlayerTwoId == userId), ct))
                return "Cette partie est introuvable dans votre historique.";
        }
        if (details.TryGetValue("auction", out var a) && !string.IsNullOrWhiteSpace(a))
        {
            if (!Guid.TryParse(a, out var id) || !await db.MarketAuctions.AnyAsync(x => x.Id == id && (x.SellerId == userId || x.HighestBidderId == userId || x.Bids.Any(b => b.BidderId == userId)), ct))
                return "Cette enchère est introuvable dans votre historique.";
        }
        return null;
    }

    public async Task<SupportTicket> CreateAsync(string userId, SupportCategory category, string module, string subject, string description,
        string? publicSummary, Dictionary<string, string> details, string? diagnostics, CancellationToken ct)
    {
        var info = SupportRules.Categories[category];
        var clean = details.Where(kv => SupportRules.DetailLabels.ContainsKey(kv.Key) && !string.IsNullOrWhiteSpace(kv.Value))
            .ToDictionary(kv => kv.Key, kv => SupportRules.Truncate(kv.Value.Trim(), 600));
        var ticket = new SupportTicket
        {
            UserId = userId, Category = category, Module = SupportRules.Modules.ContainsKey(module) ? module : info.DefaultModule,
            Subject = subject.Trim(), Description = description.Trim(), PublicSummary = string.IsNullOrWhiteSpace(publicSummary) ? null : publicSummary.Trim(),
            Details = clean.Count == 0 ? null : JsonSerializer.Serialize(clean), Diagnostics = string.IsNullOrWhiteSpace(diagnostics) ? null : diagnostics.Trim(),
            SyncStatus = info.SyncsToGitHub ? SupportSyncStatus.Pending : SupportSyncStatus.NotApplicable
        };
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        db.SupportTickets.Add(ticket);
        Log(ticket, "created", SupportAuthorType.Player, null, SupportPublicStatus.Received);
        await db.SaveChangesAsync(ct); // l'Id sert à la référence, au lien de notification et à l'outbox
        Notify(ticket, "Ticket reçu", "nous avons bien reçu votre demande.");
        if (info.SyncsToGitHub) db.SupportSyncOutbox.Add(new SupportSyncOutbox { Operation = OutboxOperation.CreateIssue, TicketId = ticket.Id });
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        return ticket;
    }

    public async Task<SupportMessage> PlayerReplyAsync(SupportTicket ticket, string userId, string content, CancellationToken ct)
    {
        var message = new SupportMessage { TicketId = ticket.Id, AuthorId = userId, AuthorType = SupportAuthorType.Player, Content = content.Trim() };
        db.SupportMessages.Add(message);
        ticket.UpdatedAt = DateTime.UtcNow;
        ticket.PublicReplyCount++;
        if (ticket.PublicStatus == SupportPublicStatus.InfoRequested)
        {
            Log(ticket, "status", SupportAuthorType.Player, ticket.PublicStatus, SupportPublicStatus.Analyzing);
            ticket.PublicStatus = SupportPublicStatus.Analyzing;
        }
        await db.SaveChangesAsync(ct);
        if (SupportRules.Categories[ticket.Category].SyncsToGitHub)
        {
            db.SupportSyncOutbox.Add(new SupportSyncOutbox { Operation = OutboxOperation.AddComment, TicketId = ticket.Id, MessageId = message.Id });
            await db.SaveChangesAsync(ct);
        }
        return message;
    }

    /// <summary>Réponse publique de l'équipe (depuis GitHub ou l'admin). Idempotente par commentaire GitHub.</summary>
    public async Task<bool> SupportReplyAsync(SupportTicket ticket, string content, string? authorId, long? githubCommentId, CancellationToken ct)
    {
        if (githubCommentId != null && await db.SupportMessages.AnyAsync(m => m.TicketId == ticket.Id && m.GithubCommentId == githubCommentId, ct)) return false;
        db.SupportMessages.Add(new SupportMessage { TicketId = ticket.Id, AuthorId = authorId, AuthorType = SupportAuthorType.Support, Content = content, GithubCommentId = githubCommentId });
        ticket.FirstSupportReplyAt ??= DateTime.UtcNow;
        ticket.UpdatedAt = DateTime.UtcNow;
        ticket.PublicReplyCount++;
        ticket.HasUnread = true;
        Notify(ticket, "Nouvelle réponse du support", "l'équipe a répondu à votre ticket.");
        try { await SaveAsync(ct); }
        catch (DbUpdateException) when (githubCommentId != null) { return false; } // course entre deux livraisons du même webhook
        return true;
    }

    /// <summary>Applique l'état d'une issue à tous les tickets qui y sont rattachés.</summary>
    public async Task ApplyIssueStateAsync(GitHubIssueLink link, CancellationToken ct)
    {
        var mapped = SupportRules.MapIssue(link.IssueState, link.IssueStateReason, link.ProjectStatus, link.Labels);
        if (mapped is not { } m) return;
        foreach (var ticket in await db.SupportTickets.Where(t => t.IssueLinkId == link.Id).ToListAsync(ct))
        {
            if (ticket.PublicStatus == m.Status && ticket.CloseReason == m.Reason) continue;
            Log(ticket, "status", SupportAuthorType.Support, ticket.PublicStatus, m.Status);
            var changedKind = ticket.PublicStatus != m.Status;
            ticket.PublicStatus = m.Status;
            ticket.CloseReason = m.Reason;
            ticket.UpdatedAt = DateTime.UtcNow;
            ticket.ClosedAt = m.Status is SupportPublicStatus.Resolved or SupportPublicStatus.Closed ? ticket.ClosedAt ?? DateTime.UtcNow : null;
            if (changedKind && SupportRules.Notice(m.Status, m.Reason) is { } n) Notify(ticket, n.Title, n.Message);
        }
        await SaveAsync(ct);
    }
}
