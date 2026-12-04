using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
namespace web_tcg.Controllers;

[Authorize(Roles = "Admin")]
[Route("Admin/Announcements")]
public sealed class AnnouncementsController(ApplicationDbContext db) : Controller
{
    private const string Views = "~/Views/Admin/Announcements/";

    [HttpGet("")]
    public async Task<IActionResult> Index() => View(Views + "Index.cshtml",
        await db.Announcements.AsNoTracking().OrderByDescending(a => a.PublishedAt).ToListAsync());

    [HttpGet("Create")]
    [HttpGet("Edit/{id:int}")]
    public async Task<IActionResult> Create(int? id)
    {
        var announcement = id.HasValue ? await db.Announcements.FindAsync(id.Value) : new Announcement { IsPublished = true };
        return announcement == null ? NotFound() : View(Views + "Create.cshtml", announcement);
    }

    [HttpPost("Create")]
    [HttpPost("Edit/{id:int}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Save(int? id, Announcement input)
    {
        var announcement = id.HasValue ? await db.Announcements.FindAsync(id.Value) : new Announcement();
        if (announcement == null) return NotFound();
        var link = input.LinkUrl?.Trim();
        if (!string.IsNullOrEmpty(link) && !Announcement.IsSafeLink(link))
            ModelState.AddModelError(nameof(input.LinkUrl), "Utilisez un lien interne (/Booster) ou une adresse https://.");
        if (!Enum.IsDefined(input.Type)) ModelState.AddModelError(nameof(input.Type), "Type inconnu.");
        if (!ModelState.IsValid) return View(Views + "Create.cshtml", input);

        // La date affichée est celle de la mise en ligne, pas celle du brouillon.
        if (!id.HasValue || (input.IsPublished && !announcement.IsPublished)) announcement.PublishedAt = DateTime.UtcNow;
        announcement.Type = input.Type;
        announcement.Title = input.Title.Trim();
        announcement.Body = input.Body?.Trim();
        announcement.LinkUrl = link;
        announcement.IsPublished = input.IsPublished;
        announcement.IsPinned = input.IsPinned;
        if (!id.HasValue) db.Announcements.Add(announcement);
        await db.SaveChangesAsync();
        TempData["Success"] = "Annonce enregistrée.";
        return RedirectToAction(nameof(Index));
    }

    [HttpPost("Delete/{id:int}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Delete(int id)
    {
        var announcement = await db.Announcements.FindAsync(id);
        if (announcement == null) return NotFound();
        db.Announcements.Remove(announcement);
        await db.SaveChangesAsync();
        TempData["Success"] = "Annonce supprimée.";
        return RedirectToAction(nameof(Index));
    }
}
