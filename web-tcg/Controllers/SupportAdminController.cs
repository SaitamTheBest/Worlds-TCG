using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Services;

namespace web_tcg.Controllers;

public sealed record SupportStats(int Open, int NewWeek, int Resolved, int NoFirstReply, double? FirstReplyHours, double? MedianResolutionHours,
    int FailedSyncs, IReadOnlyList<(string Label, int Count)> ByCategory, IReadOnlyList<(string Label, int Count)> ByModule);
public sealed record SupportAdminIndex(SupportStats Stats, IReadOnlyList<SupportTicket> Tickets, IReadOnlyList<SupportSyncOutbox> Failed, string Filter);
public sealed record SupportAdminTicket(SupportTicket Ticket, IReadOnlyList<SupportMessage> Messages, IReadOnlyList<SupportSyncOutbox> Outbox, IReadOnlyList<SupportTicket> SameIssue);

[Authorize(Roles = "Admin")]
[Route("Admin/Support")]
public sealed class SupportAdminController(ApplicationDbContext db, SupportService support) : Controller
{
    private const string Views = "~/Views/Admin/Support/";

    private static double? Median(List<double> v) { if (v.Count == 0) return null; v.Sort(); return v.Count % 2 == 1 ? v[v.Count / 2] : (v[v.Count / 2 - 1] + v[v.Count / 2]) / 2; }

    [HttpGet("")]
    public async Task<IActionResult> Index(string filter = "open", CancellationToken ct = default)
    {
        var all = db.SupportTickets.AsNoTracking();
        var closedStates = new[] { SupportPublicStatus.Resolved, SupportPublicStatus.Closed };
        var week = DateTime.UtcNow.AddDays(-7);
        var first = await all.Where(t => t.FirstSupportReplyAt != null).OrderByDescending(t => t.CreatedAt).Take(200)
            .Select(t => new { t.CreatedAt, R = t.FirstSupportReplyAt!.Value }).ToListAsync(ct);
        var resolved = await all.Where(t => t.PublicStatus == SupportPublicStatus.Resolved && t.ClosedAt != null).OrderByDescending(t => t.ClosedAt).Take(200)
            .Select(t => new { t.CreatedAt, C = t.ClosedAt!.Value }).ToListAsync(ct);
        var deadOutbox = db.SupportSyncOutbox.Where(x => x.Status == OutboxStatus.Dead);
        var stats = new SupportStats(
            await all.CountAsync(t => !closedStates.Contains(t.PublicStatus), ct), await all.CountAsync(t => t.CreatedAt >= week, ct),
            await all.CountAsync(t => t.PublicStatus == SupportPublicStatus.Resolved, ct),
            await all.CountAsync(t => !closedStates.Contains(t.PublicStatus) && t.FirstSupportReplyAt == null, ct),
            first.Count == 0 ? null : first.Average(x => (x.R - x.CreatedAt).TotalHours), Median(resolved.Select(x => (x.C - x.CreatedAt).TotalHours).ToList()),
            await deadOutbox.CountAsync(ct),
            (await all.GroupBy(t => t.Category).Select(g => new { g.Key, N = g.Count() }).ToListAsync(ct)).Select(x => (SupportRules.Categories[x.Key].Label, x.N)).ToList(),
            (await all.GroupBy(t => t.Module).Select(g => new { g.Key, N = g.Count() }).ToListAsync(ct)).Select(x => (SupportRules.Modules.GetValueOrDefault(x.Key).Label ?? x.Key, x.N)).ToList());
        var list = filter switch
        {
            "failed" => all.Where(t => t.SyncStatus == SupportSyncStatus.Failed),
            "all" => all,
            "private" => all.Where(t => t.SyncStatus == SupportSyncStatus.NotApplicable && !closedStates.Contains(t.PublicStatus)),
            _ => all.Where(t => !closedStates.Contains(t.PublicStatus))
        };
        return View(Views + "Index.cshtml", new SupportAdminIndex(stats, await list.OrderByDescending(t => t.UpdatedAt).Take(50).ToListAsync(ct),
            await deadOutbox.OrderByDescending(x => x.Id).Take(20).ToListAsync(ct), filter));
    }

    [HttpGet("Ticket/{id:int}")]
    public async Task<IActionResult> Ticket(int id, CancellationToken ct)
    {
        var ticket = await db.SupportTickets.AsNoTracking().Include(t => t.IssueLink).FirstOrDefaultAsync(t => t.Id == id, ct);
        if (ticket == null) return NotFound();
        return View(Views + "Ticket.cshtml", new SupportAdminTicket(ticket,
            await db.SupportMessages.AsNoTracking().Where(m => m.TicketId == id).OrderBy(m => m.CreatedAt).ToListAsync(ct),
            await db.SupportSyncOutbox.AsNoTracking().Where(x => x.TicketId == id).OrderBy(x => x.Id).ToListAsync(ct),
            ticket.IssueLinkId == null ? [] : await db.SupportTickets.AsNoTracking().Where(t => t.IssueLinkId == ticket.IssueLinkId && t.Id != id).ToListAsync(ct)));
    }

    [HttpPost("Ticket/{id:int}/Reply")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Reply(int id, string content, bool isPublic, CancellationToken ct)
    {
        var ticket = await db.SupportTickets.FindAsync([id], ct);
        content = (content ?? "").Trim();
        if (ticket == null) return NotFound();
        if (content.Length is 0 or > 4000) TempData["Error"] = "Message invalide.";
        else if (isPublic) await support.SupportReplyAsync(ticket, content, User.FindFirstValue(ClaimTypes.NameIdentifier), null, ct);
        else { db.SupportMessages.Add(new SupportMessage { TicketId = id, AuthorId = User.FindFirstValue(ClaimTypes.NameIdentifier), AuthorType = SupportAuthorType.Support, Content = content, IsPublic = false }); await db.SaveChangesAsync(ct); }
        return RedirectToAction(nameof(Ticket), new { id });
    }

    /// <summary>Statut manuel uniquement pour les tickets privés (compte, sécurité, contact) : GitHub pilote les autres.</summary>
    [HttpPost("Ticket/{id:int}/Status")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> SetStatus(int id, SupportPublicStatus status, CancellationToken ct)
    {
        var ticket = await db.SupportTickets.FindAsync([id], ct);
        if (ticket == null) return NotFound();
        if (ticket.IssueLinkId != null || !Enum.IsDefined(status)) { TempData["Error"] = "Le statut de ce ticket est piloté par GitHub."; return RedirectToAction(nameof(Ticket), new { id }); }
        db.SupportTicketHistory.Add(new SupportTicketHistory { TicketId = id, EventType = "status", Actor = SupportAuthorType.Support, PreviousStatus = ticket.PublicStatus, NewStatus = status });
        ticket.PublicStatus = status;
        ticket.UpdatedAt = DateTime.UtcNow;
        ticket.ClosedAt = status is SupportPublicStatus.Resolved or SupportPublicStatus.Closed ? DateTime.UtcNow : null;
        await db.SaveChangesAsync(ct);
        return RedirectToAction(nameof(Ticket), new { id });
    }

    [HttpPost("Retry/{id:int}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Retry(int id, CancellationToken ct)
    {
        var item = await db.SupportSyncOutbox.FindAsync([id], ct);
        if (item == null) return NotFound();
        item.Status = OutboxStatus.Pending; item.RetryCount = 0; item.NextAttemptAt = DateTime.UtcNow; item.LastError = null;
        var ticket = await db.SupportTickets.FindAsync([item.TicketId], ct);
        if (ticket != null && item.Operation == OutboxOperation.CreateIssue) ticket.SyncStatus = SupportSyncStatus.Pending;
        await db.SaveChangesAsync(ct);
        TempData["Success"] = "Synchronisation relancée.";
        return RedirectToAction(nameof(Index));
    }

    [HttpGet("Roadmap")]
    public async Task<IActionResult> Roadmap(int? edit, CancellationToken ct) => View(Views + "Roadmap.cshtml",
        (await db.RoadmapItems.AsNoTracking().OrderBy(i => i.Kind).ThenBy(i => i.Stage).ToListAsync(ct), edit.HasValue ? await db.RoadmapItems.FindAsync([edit.Value], ct) : null));

    [HttpPost("Roadmap")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> SaveRoadmap(int? id, RoadmapItem input, CancellationToken ct)
    {
        var item = id.HasValue ? await db.RoadmapItems.FindAsync([id.Value], ct) : new RoadmapItem();
        if (item == null) return NotFound();
        if (string.IsNullOrWhiteSpace(input.Title) || !Enum.IsDefined(input.Kind) || !Enum.IsDefined(input.Stage)) { TempData["Error"] = "Titre, type et étape sont obligatoires."; return RedirectToAction(nameof(Roadmap)); }
        item.Kind = input.Kind; item.Title = input.Title.Trim(); item.Description = input.Description?.Trim(); item.Stage = input.Stage;
        item.Module = SupportRules.Modules.ContainsKey(input.Module ?? "") ? input.Module! : "other";
        item.TargetVersion = input.TargetVersion?.Trim(); item.TargetDate = input.TargetDate; item.DateConfirmed = input.TargetDate != null && input.DateConfirmed;
        item.IsPublished = input.IsPublished; item.UpdatedAt = DateTime.UtcNow;
        if (!id.HasValue) db.RoadmapItems.Add(item);
        await db.SaveChangesAsync(ct);
        return RedirectToAction(nameof(Roadmap));
    }

    [HttpPost("Roadmap/Delete/{id:int}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> DeleteRoadmap(int id, CancellationToken ct)
    {
        await db.RoadmapItems.Where(i => i.Id == id).ExecuteDeleteAsync(ct);
        return RedirectToAction(nameof(Roadmap));
    }
}
