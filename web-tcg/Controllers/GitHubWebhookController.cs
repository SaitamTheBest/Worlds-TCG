using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Services;

namespace web_tcg.Controllers;

[ApiController]
[Route("api/webhooks/github")]
public sealed class GitHubWebhookController(ApplicationDbContext db, IOptions<SupportGitHubOptions> options) : ControllerBase
{
    private static readonly HashSet<string> Events = ["issues", "issue_comment", "projects_v2_item", "ping"];

    [HttpPost]
    // Pas de CSRF possible : aucun cookie n'authentifie cet appel, seule la signature HMAC du corps le fait.
    [IgnoreAntiforgeryToken]
    [RequestSizeLimit(SupportRules.MaxWebhookBytes)]
    public async Task<IActionResult> Receive(CancellationToken ct)
    {
        var o = options.Value;
        if (string.IsNullOrEmpty(o.WebhookSecret)) return StatusCode(503);
        if (Request.ContentLength is null or > SupportRules.MaxWebhookBytes) return StatusCode(StatusCodes.Status413PayloadTooLarge);

        // La signature porte sur les octets exacts reçus : lire le corps brut, jamais un JSON re-sérialisé.
        using var buffer = new MemoryStream();
        await Request.Body.CopyToAsync(buffer, ct);
        var body = buffer.ToArray();
        if (!SupportRules.VerifySignature(body, Request.Headers["X-Hub-Signature-256"], o.WebhookSecret)) return Unauthorized();

        var delivery = Request.Headers["X-GitHub-Delivery"].ToString();
        var type = Request.Headers["X-GitHub-Event"].ToString();
        if (delivery.Length is 0 or > 64 || !Events.Contains(type)) return Queued();
        if (await db.GitHubWebhookEvents.AnyAsync(e => e.DeliveryId == delivery, ct)) return Ok(new { duplicate = true });

        db.GitHubWebhookEvents.Add(new GitHubWebhookEvent { DeliveryId = delivery, EventType = type, Payload = System.Text.Encoding.UTF8.GetString(body) });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { return Ok(new { duplicate = true }); } // livraison simultanée du même identifiant
        return Queued();
    }

    private IActionResult Queued() => StatusCode(StatusCodes.Status202Accepted);
}
