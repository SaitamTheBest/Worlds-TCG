using System.ComponentModel.DataAnnotations;

namespace web_tcg.Data.Entities;

public enum AnnouncementType
{
    [Display(Name = "Nouvelle")] News,
    [Display(Name = "Booster")] Booster,
    [Display(Name = "Fonctionnalité")] Feature,
    [Display(Name = "Feuille de route")] Roadmap,
    [Display(Name = "Release")] Release
}

public enum RoadmapState { Planned, InProgress, Done }

public sealed class Announcement
{
    public int Id { get; set; }

    public AnnouncementType Type { get; set; }

    [Required(ErrorMessage = "Le titre est obligatoire."), MaxLength(120)]
    public string Title { get; set; } = string.Empty;

    [MaxLength(4000)]
    public string? Body { get; set; }

    [MaxLength(500)]
    public string? LinkUrl { get; set; }

    public bool IsPublished { get; set; }

    public bool IsPinned { get; set; }

    public DateTime PublishedAt { get; set; }

    /// <summary>Lien interne ("/Booster") ou https ; bloque "javascript:" et les liens "//hôte".</summary>
    public static bool IsSafeLink(string link) =>
        link.StartsWith('/')
            ? !link.StartsWith("//") && !link.Contains('\\')
            : Uri.TryCreate(link, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;

    /// <summary>Une étape par ligne : "[x]" terminée, "[~]" en cours, sinon prévue.</summary>
    public static IReadOnlyList<(RoadmapState State, string Text)> RoadmapSteps(string? body) =>
        (body ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(line =>
                line.StartsWith("[x]", StringComparison.OrdinalIgnoreCase) ? (RoadmapState.Done, line[3..].Trim())
                : line.StartsWith("[~]") ? (RoadmapState.InProgress, line[3..].Trim())
                : line.StartsWith("[ ]") ? (RoadmapState.Planned, line[3..].Trim())
                : (RoadmapState.Planned, line))
            .ToList();
}
