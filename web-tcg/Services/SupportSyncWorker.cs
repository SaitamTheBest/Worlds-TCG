using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using web_tcg.Data;
using web_tcg.Data.Entities;

namespace web_tcg.Services;

/// <summary>Outbox transactionnelle + webhooks reçus + réconciliation. Un seul worker suffit, sans broker.</summary>
public sealed class SupportSyncRunner(ApplicationDbContext db, IGitHubSupportClient github, SupportWebhookProcessor webhooks, SupportService support,
    IOptions<SupportGitHubOptions> options, TimeProvider clock, ILogger<SupportSyncRunner> logger)
{
    private readonly SupportGitHubOptions o = options.Value;

    public async Task RunOnceAsync(bool reconcile, CancellationToken ct)
    {
        await ProcessWebhooksAsync(ct);
        if (github.Configured) await ProcessOutboxAsync(ct);
        if (reconcile && github.Configured) await ReconcileAsync(ct);
    }

    private static void Fail<T>(T row, Exception e, TimeSpan? retryAfter, Func<T, int> bump, Action<T, DateTime, string?, bool> set)
    {
        var attempt = bump(row);
        var delay = retryAfter is { } r && r > TimeSpan.Zero ? r : SupportRules.Backoff(attempt);
        set(row, DateTime.UtcNow + delay, SupportRules.Truncate(e.Message, 500), e is GitHubPermanentException || attempt >= SupportRules.MaxAttempts);
    }

    public async Task ProcessWebhooksAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var due = await db.GitHubWebhookEvents.Where(e => (e.Status == WebhookProcessingStatus.Received || e.Status == WebhookProcessingStatus.Failed)
            && e.NextAttemptAt <= now && e.RetryCount < SupportRules.MaxAttempts).OrderBy(e => e.ReceivedAt).Take(20).ToListAsync(ct);
        foreach (var ev in due)
        {
            try
            {
                ev.Status = await webhooks.ProcessAsync(ev, ct);
                ev.ProcessedAt = DateTime.UtcNow;
                ev.Payload = null;
                ev.Error = null;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogError(e, "Webhook GitHub {Delivery} en échec.", ev.DeliveryId);
                db.ChangeTracker.Clear();
                ev.RetryCount++;
                ev.Status = WebhookProcessingStatus.Failed;
                ev.Error = SupportRules.Truncate(e.Message, 500);
                ev.NextAttemptAt = DateTime.UtcNow + SupportRules.Backoff(ev.RetryCount);
                db.Update(ev);
            }
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task ProcessOutboxAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var due = await db.SupportSyncOutbox.Where(x => x.Status == OutboxStatus.Pending && x.NextAttemptAt <= now).OrderBy(x => x.Id).Take(20).ToListAsync(ct);
        foreach (var item in due)
        {
            try
            {
                var done = item.Operation == OutboxOperation.CreateIssue ? await CreateIssueAsync(item, ct) : await AddCommentAsync(item, ct);
                if (done) { item.Status = OutboxStatus.Done; item.LastError = null; }
                else item.NextAttemptAt = DateTime.UtcNow.AddSeconds(30); // attend la création de l'issue sans compter d'échec
            }
            catch (Exception e) when (e is GitHubTransientException or GitHubPermanentException)
            {
                logger.LogWarning("Synchronisation {Op} du ticket {Ticket} : {Error}", item.Operation, item.TicketId, e.Message);
                item.RetryCount++;
                item.LastError = SupportRules.Truncate(e.Message, 500);
                item.NextAttemptAt = DateTime.UtcNow + (((e as GitHubTransientException)?.RetryAfter) ?? SupportRules.Backoff(item.RetryCount));
                if (e is GitHubPermanentException || item.RetryCount >= SupportRules.MaxAttempts)
                {
                    item.Status = OutboxStatus.Dead;
                    var ticket = await db.SupportTickets.FindAsync([item.TicketId], ct);
                    if (ticket != null && item.Operation == OutboxOperation.CreateIssue) ticket.SyncStatus = SupportSyncStatus.Failed;
                }
            }
            await db.SaveChangesAsync(ct);
        }
    }

    private async Task<bool> CreateIssueAsync(SupportSyncOutbox item, CancellationToken ct)
    {
        var ticket = await db.SupportTickets.FindAsync([item.TicketId], ct);
        if (ticket == null || ticket.IssueLinkId != null) return true;
        // Après un échec, l'issue a peut-être été créée malgré une réponse perdue : on la retrouve par sa référence.
        var issue = (item.RetryCount > 0 ? await github.FindIssueByReferenceAsync(ticket.Reference, ct) : null)
            ?? await github.CreateIssueAsync(SupportRules.IssueTitle(ticket, o.IncludeDetails),
                SupportRules.IssueBody(ticket, web_tcg.Infrastructure.AppVersion.Current, o.IncludeDetails), SupportRules.IssueLabels(ticket), ct);
        var link = await db.GitHubIssueLinks.FirstOrDefaultAsync(l => l.RepositoryId == issue.RepositoryId && l.IssueNodeId == issue.NodeId, ct)
            ?? db.GitHubIssueLinks.Add(new GitHubIssueLink { RepositoryId = issue.RepositoryId, IssueNodeId = issue.NodeId, IssueNumber = issue.Number,
                IssueState = issue.State, IssueStateReason = issue.StateReason, Labels = string.Join(',', issue.Labels) }).Entity;
        ticket.IssueLink = link;
        ticket.SyncStatus = SupportSyncStatus.Synced;
        await db.SaveChangesAsync(ct);
        try { await AddToProjectAsync(link, ct); }
        catch (GitHubTransientException) { /* la réconciliation réessaie ; l'issue existe déjà */ }
        return true;
    }

    private async Task AddToProjectAsync(GitHubIssueLink link, CancellationToken ct)
    {
        if (link.ProjectItemId != null) return;
        if (await github.AddToProjectAsync(link.IssueNodeId, ct) is { } added) { link.ProjectItemId = added.ItemId; link.ProjectStatus = added.Status; await db.SaveChangesAsync(ct); }
    }

    private async Task<bool> AddCommentAsync(SupportSyncOutbox item, CancellationToken ct)
    {
        var message = await db.SupportMessages.Include(m => m.Ticket).ThenInclude(t => t.IssueLink).FirstOrDefaultAsync(m => m.Id == item.MessageId, ct);
        if (message == null || message.GithubCommentId != null) return true;
        if (message.Ticket.IssueLink == null) return false;
        var marker = SupportRules.CommentMarker(message.Id);
        var text = o.IncludeDetails ? SupportRules.Redact(message.Content, 4000) : "Le joueur a répondu dans le centre de support.";
        var body = $"{marker}\n**Réponse du joueur** ({message.Ticket.Reference}, via le site)\n\n{text}";
        message.GithubCommentId = await github.AddCommentAsync(message.Ticket.IssueLink.IssueNumber, body, marker, ct);
        return true;
    }

    /// <summary>Filet de sécurité des webhooks manquants : lots paginés, jamais toute la base GitHub.</summary>
    public async Task ReconcileAsync(CancellationToken ct)
    {
        foreach (var link in await db.GitHubIssueLinks.Where(l => l.ProjectItemId == null).OrderBy(l => l.LastSyncAt).Take(20).ToListAsync(ct))
            try { await AddToProjectAsync(link, ct); } catch (Exception e) when (e is GitHubTransientException or GitHubPermanentException) { logger.LogWarning("Ajout au Project impossible : {Error}", e.Message); }

        var cutoff = clock.GetUtcNow().UtcDateTime;
        foreach (var link in await db.GitHubIssueLinks.Where(l => l.IssueState == "open" || l.LastSyncAt > cutoff.AddDays(-2)).OrderBy(l => l.LastSyncAt).Take(30).ToListAsync(ct))
        {
            try
            {
                var issue = await github.GetIssueAsync(link.IssueNumber, ct);
                link.IssueState = issue.State;
                link.IssueStateReason = issue.StateReason;
                link.Labels = string.Join(',', issue.Labels);
                link.ProjectStatus = await github.GetProjectStatusAsync(link.IssueNodeId, ct) ?? link.ProjectStatus;
                link.LastSyncAt = DateTime.UtcNow;
                await db.SaveChangesAsync(ct);
                await support.ApplyIssueStateAsync(link, ct);
            }
            catch (GitHubPermanentException e) { link.SyncStatus = SupportSyncStatus.Failed; logger.LogWarning("Issue #{N} illisible : {Error}", link.IssueNumber, e.Message); await db.SaveChangesAsync(ct); }
            catch (GitHubTransientException) { break; } // on s'arrête au premier rate limit/incident
        }
        await db.GitHubWebhookEvents.Where(e => e.ProcessedAt < cutoff.AddDays(-14)).ExecuteDeleteAsync(ct);
    }
}

public sealed class SupportSyncWorker(IServiceScopeFactory scopes, IOptions<SupportGitHubOptions> options, ILogger<SupportSyncWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var next = DateTime.UtcNow.AddMinutes(1);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(10));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                var reconcile = DateTime.UtcNow >= next;
                if (reconcile) next = DateTime.UtcNow.AddMinutes(Math.Max(1, options.Value.ReconcileMinutes));
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<SupportSyncRunner>().RunOnceAsync(reconcile, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception e) { logger.LogError(e, "Cycle de synchronisation du support en échec."); }
        }
    }
}
