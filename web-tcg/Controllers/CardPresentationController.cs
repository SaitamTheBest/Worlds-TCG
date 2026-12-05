using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Services;

namespace web_tcg.Controllers;

[Authorize]
[Route("Card/Render")]
public sealed class CardPresentationController(CardPresentationService presentation) : Controller
{
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Render(int id)
    {
        var card = (await presentation.GetAsync(new[] { id })).FirstOrDefault();
        return card == null ? NotFound() : ViewComponent("Card", new { model = card });
    }

    /// <summary>
    /// Laboratoire de matériaux, réservé au développement : lecture seule, aucune donnée modifiée.
    /// </summary>
    [HttpGet("/Card/MaterialLab")]
    public async Task<IActionResult> MaterialLab(
        [FromServices] IWebHostEnvironment environment, [FromServices] ApplicationDbContext context, int? id)
    {
        if (!environment.IsDevelopment()) return NotFound();

        var choices = await context.Cards.AsNoTracking()
            .Where(c => c.IsActive)
            .OrderBy(c => c.CardSetId).ThenBy(c => c.CollectionNumber)
            .Select(c => new { c.Id, c.Name, c.CollectionNumber })
            .ToListAsync();
        if (choices.Count == 0) return Content("Aucune carte active : créez-en une pour ouvrir le laboratoire.");

        var selected = id != null && choices.Any(c => c.Id == id) ? id.Value : choices[0].Id;
        var card = (await presentation.GetAsync(new[] { selected })).First();
        ViewData["Cards"] = choices.Select(c => (c.Id, Label: $"{c.CollectionNumber} · {c.Name}")).ToList();
        return View(card);
    }
}
