using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Infrastructure;
using web_tcg.Services;

namespace web_tcg.Controllers;

public sealed record SupportHomeModel(IReadOnlyList<SupportTicket> Active);
public sealed record SupportListModel(IReadOnlyList<SupportTicket> Tickets, string Filter, string? Query, string Sort, int Page, bool HasNext, IReadOnlyDictionary<string, int> Counts);
public sealed record SupportTicketModel(SupportTicket Ticket, IReadOnlyList<SupportMessage> Messages, IReadOnlyList<SupportTicketHistory> History);
public sealed record SupportFormModel(SupportCategory Category, string Diagnostics);
public sealed record SupportPublicModel(IReadOnlyList<RoadmapItem> Items, RoadmapKind Kind);

[Authorize]
[Route("Support")]
public sealed class SupportController(ApplicationDbContext db, SupportService support) : Controller
{
    private const int PageSize = 15;
    private string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    private string Diagnostics() =>
        $"Version {AppVersion.Current}; navigateur : {SupportRules.Truncate(Request.Headers.UserAgent.ToString(), 160)}";

    [HttpGet("")]
    public async Task<IActionResult> Index() => View(new SupportHomeModel(await db.SupportTickets.AsNoTracking()
        .Where(t => t.UserId == UserId && t.PublicStatus != SupportPublicStatus.Closed && t.PublicStatus != SupportPublicStatus.Resolved)
        .OrderByDescending(t => t.UpdatedAt).Take(3).ToListAsync()));

    [HttpGet("New/{category}")]
    public IActionResult New(SupportCategory category) => View(new SupportFormModel(category, Diagnostics()));

    [HttpPost("New/{category}")]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("support-create")]
    public async Task<IActionResult> Create(SupportCategory category, string module, string subject, string description, string? publicSummary, bool sendDiagnostics, CancellationToken ct)
    {
        if (!Enum.IsDefined(category)) return NotFound();
        subject = (subject ?? "").Trim();
        description = (description ?? "").Trim();
        if (subject.Length is < 5 or > 120) ModelState.AddModelError("subject", "Le sujet doit contenir entre 5 et 120 caractères.");
        if (description.Length is < 10 or > 4000) ModelState.AddModelError("description", "La description doit contenir entre 10 et 4000 caractères.");
        if (publicSummary?.Length > 1000) ModelState.AddModelError("publicSummary", "Le résumé public est limité à 1000 caractères.");
        var details = SupportRules.DetailLabels.Keys.Where(k => Request.Form.ContainsKey("d_" + k)).ToDictionary(k => k, k => Request.Form["d_" + k].ToString());
        if (await support.ValidateReferencesAsync(UserId, details, ct) is { } error) ModelState.AddModelError("", error);
        if (!ModelState.IsValid) return View("New", new SupportFormModel(category, Diagnostics()));

        var ticket = await support.CreateAsync(UserId, category, module, subject, description, publicSummary, details, sendDiagnostics ? Diagnostics() : null, ct);
        TempData["Created"] = ticket.Reference;
        return RedirectToAction(nameof(Ticket), new { id = ticket.Id });
    }

    [HttpGet("Mine")]
    public async Task<IActionResult> Mine(string filter = "all", string? q = null, string sort = "recent", int page = 1, CancellationToken ct = default)
    {
        var mine = db.SupportTickets.AsNoTracking().Where(t => t.UserId == UserId);
        var counts = (await mine.GroupBy(t => t.PublicStatus).Select(g => new { g.Key, N = g.Count() }).ToListAsync(ct))
            .GroupBy(x => SupportRules.Group(x.Key)).ToDictionary(g => g.Key, g => g.Sum(x => x.N));
        counts["all"] = counts.Values.Sum();
        var query = mine;
        if (filter == "open") query = query.Where(t => t.PublicStatus == SupportPublicStatus.Received || t.PublicStatus == SupportPublicStatus.Analyzing);
        else if (filter == "progress") query = query.Where(t => t.PublicStatus != SupportPublicStatus.Received && t.PublicStatus != SupportPublicStatus.Analyzing
            && t.PublicStatus != SupportPublicStatus.InfoRequested && t.PublicStatus != SupportPublicStatus.Resolved && t.PublicStatus != SupportPublicStatus.Closed);
        else if (filter == "waiting") query = query.Where(t => t.PublicStatus == SupportPublicStatus.InfoRequested);
        else if (filter == "resolved") query = query.Where(t => t.PublicStatus == SupportPublicStatus.Resolved);
        else if (filter == "closed") query = query.Where(t => t.PublicStatus == SupportPublicStatus.Closed);
        else filter = "all";
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            var like = "%" + term.Replace("%", "").Replace("_", "") + "%";
            var number = int.TryParse(term.ToUpperInvariant().Replace("TCG-", ""), out var n) ? n : -1;
            query = query.Where(t => EF.Functions.ILike(t.Subject, like) || t.Id == number);
        }
        query = sort == "oldest" ? query.OrderBy(t => t.CreatedAt) : query.OrderByDescending(t => t.UpdatedAt);
        page = Math.Max(1, page);
        var rows = await query.Skip((page - 1) * PageSize).Take(PageSize + 1).ToListAsync(ct);
        return View(new SupportListModel(rows.Take(PageSize).ToList(), filter, q, sort, page, rows.Count > PageSize, counts));
    }

    [HttpGet("Ticket/{id:int}")]
    public async Task<IActionResult> Ticket(int id, CancellationToken ct)
    {
        // Même réponse 404 pour un ticket inexistant ou appartenant à un autre joueur : pas d'énumération possible.
        var ticket = await db.SupportTickets.FirstOrDefaultAsync(t => t.Id == id && t.UserId == UserId, ct);
        if (ticket == null) return NotFound();
        var messages = await db.SupportMessages.AsNoTracking().Where(m => m.TicketId == id && m.IsPublic).OrderBy(m => m.CreatedAt).Take(200).ToListAsync(ct);
        var history = await db.SupportTicketHistory.AsNoTracking().Where(h => h.TicketId == id).OrderBy(h => h.CreatedAt).ToListAsync(ct);
        if (ticket.HasUnread) { ticket.HasUnread = false; ticket.PlayerLastReadAt = DateTime.UtcNow; await db.SaveChangesAsync(ct); }
        return View(new SupportTicketModel(ticket, messages, history));
    }

    [HttpPost("Ticket/{id:int}/Reply")]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("support-reply")]
    public async Task<IActionResult> Reply(int id, string content, CancellationToken ct)
    {
        var ticket = await db.SupportTickets.FirstOrDefaultAsync(t => t.Id == id && t.UserId == UserId, ct);
        if (ticket == null) return NotFound();
        content = (content ?? "").Trim();
        if (ticket.PublicStatus == SupportPublicStatus.Closed) TempData["Error"] = "Ce ticket est fermé. Ouvrez un nouveau ticket si besoin.";
        else if (content.Length is 0 or > 4000) TempData["Error"] = "La réponse doit contenir entre 1 et 4000 caractères.";
        else if (await db.SupportMessages.AnyAsync(m => m.TicketId == id && m.AuthorType == SupportAuthorType.Player && m.Content == content
                   && m.CreatedAt > DateTime.UtcNow.AddMinutes(-2), ct)) { /* double envoi : ignoré */ }
        else await support.PlayerReplyAsync(ticket, UserId, content, ct);
        return RedirectToAction(nameof(Ticket), new { id });
    }

    [HttpGet("Roadmap")]
    public Task<IActionResult> Roadmap(CancellationToken ct) => Public(RoadmapKind.Roadmap, ct);

    [HttpGet("KnownIssues")]
    public Task<IActionResult> KnownIssues(CancellationToken ct) => Public(RoadmapKind.KnownIssue, ct);

    private async Task<IActionResult> Public(RoadmapKind kind, CancellationToken ct) =>
        View(kind == RoadmapKind.Roadmap ? "Roadmap" : "KnownIssues", new SupportPublicModel(
            await db.RoadmapItems.AsNoTracking().Where(i => i.IsPublished && i.Kind == kind).OrderBy(i => i.Stage).ThenBy(i => i.TargetDate).ToListAsync(ct), kind));

    [HttpGet("Releases")]
    public async Task<IActionResult> Releases(CancellationToken ct) => View(await db.Announcements.AsNoTracking()
        .Where(a => a.IsPublished && a.Type == AnnouncementType.Release).OrderByDescending(a => a.PublishedAt).Take(30).ToListAsync(ct));
}
