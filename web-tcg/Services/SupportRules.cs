using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using web_tcg.Data.Entities;

namespace web_tcg.Services;

/// <summary>Règles pures du support (aucune I/O) : tout ce qui décide de ce qui sort du site ou de ce que voit le joueur.</summary>
public static partial class SupportRules
{
    public const int MaxAttempts = 8;
    public const int MaxWebhookBytes = 256 * 1024;

    public sealed record CategoryInfo(string Label, string Tag, string TypeLabel, bool SyncsToGitHub, string DefaultModule);

    public static readonly IReadOnlyDictionary<SupportCategory, CategoryInfo> Categories = new Dictionary<SupportCategory, CategoryInfo>
    {
        [SupportCategory.Bug] = new("Signaler un bug", "BUG", "type:bug", true, "other"),
        [SupportCategory.Feature] = new("Proposer une fonctionnalité", "IDÉE", "type:feature", true, "other"),
        [SupportCategory.Pvp] = new("Problème PvP", "PVP", "type:bug", true, "pvp"),
        [SupportCategory.Boosters] = new("Problème de boosters", "BOOSTER", "type:bug", true, "boosters"),
        [SupportCategory.Market] = new("Marché ou enchères", "MARCHÉ", "type:bug", true, "market"),
        [SupportCategory.Performance] = new("Performances", "PERF", "type:performance", true, "infrastructure"),
        [SupportCategory.Gameplay] = new("Avis sur le gameplay", "GAMEPLAY", "type:gameplay", true, "pvp"),
        // Données de compte, contact et sécurité : jamais envoyés à GitHub (dépôt public).
        [SupportCategory.Account] = new("Problème de compte", "COMPTE", "type:support", false, "authentication"),
        [SupportCategory.Contact] = new("Contacter le support", "SUPPORT", "type:support", false, "other"),
        [SupportCategory.Security] = new("Signaler une vulnérabilité (privé)", "SÉCURITÉ", "type:security", false, "other"),
    };

    public static readonly IReadOnlyDictionary<string, (string Label, string? Gh)> Modules = new Dictionary<string, (string, string?)>
    {
        ["pvp"] = ("PvP", "module:pvp"), ["boosters"] = ("Boosters", "module:boosters"), ["cards"] = ("Cartes", "module:cards"),
        ["deck-builder"] = ("Deck Builder", "module:deck-builder"), ["inventory"] = ("Inventaire", "module:inventory"),
        ["market"] = ("Marché", "module:market"), ["auctions"] = ("Enchères", "module:auctions"),
        ["friends"] = ("Amis", "module:friends"), ["profile"] = ("Profil", "module:profile"),
        ["authentication"] = ("Authentification", "module:authentication"),
        ["notifications"] = ("Notifications", "module:notifications"),
        ["infrastructure"] = ("Infrastructure", "module:infrastructure"), ["other"] = ("Autre", null),
    };

    /// <summary>Champs facultatifs acceptés par catégorie ; tout le reste est ignoré côté serveur.</summary>
    public static readonly IReadOnlyDictionary<string, string> DetailLabels = new Dictionary<string, string>
    {
        ["steps"] = "Étapes de reproduction", ["observed"] = "Comportement observé", ["expected"] = "Comportement attendu",
        ["frequency"] = "Fréquence", ["browser"] = "Navigateur", ["goal"] = "Objectif", ["usecase"] = "Cas d'utilisation",
        ["benefit"] = "Bénéfice attendu", ["problem"] = "Type de problème", ["match"] = "Partie", ["auction"] = "Enchère",
    };

    public static readonly string[] OwnedReferences = ["match", "auction"];

    // ---------- Statuts ----------

    public static string Normalize(string? value) =>
        new string((value ?? "").Normalize(NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray())
            .Trim().ToLowerInvariant();

    /// <summary>
    /// Convertit l'état GitHub en statut joueur. Une issue fermée n'est "résolue" que si l'équipe l'a confirmé
    /// (Project "Terminé" ou label status:deployed) : un merge ou une fermeture ne prouvent pas un déploiement.
    /// Retourne null quand GitHub n'apporte aucune information : le statut actuel est conservé.
    /// </summary>
    public static (SupportPublicStatus Status, SupportCloseReason Reason)? MapIssue(string state, string? stateReason, string? projectStatus, string? labels)
    {
        var label = (labels ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var project = Normalize(projectStatus);
        var closed = state == "closed";
        if (closed)
        {
            if (label.Contains("duplicate")) return (SupportPublicStatus.Closed, SupportCloseReason.Duplicate);
            if (project == "rejete" || stateReason == "not_planned") return (SupportPublicStatus.Closed, SupportCloseReason.Rejected);
            return project == "termine" || label.Contains("status:deployed")
                ? (SupportPublicStatus.Resolved, SupportCloseReason.None)
                : (SupportPublicStatus.AwaitingDeploy, SupportCloseReason.None);
        }
        return project switch
        {
            "nouveau" => (SupportPublicStatus.Received, SupportCloseReason.None),
            "a qualifier" => (SupportPublicStatus.Analyzing, SupportCloseReason.None),
            "en attente d'informations" => (SupportPublicStatus.InfoRequested, SupportCloseReason.None),
            "backlog" => (SupportPublicStatus.Acknowledged, SupportCloseReason.None),
            "planifie" => (SupportPublicStatus.Planned, SupportCloseReason.None),
            "a faire" => (SupportPublicStatus.Queued, SupportCloseReason.None),
            "en cours" => (SupportPublicStatus.InProgress, SupportCloseReason.None),
            "code review" or "en test" => (SupportPublicStatus.Validating, SupportCloseReason.None),
            "pret pour deploiement" => (SupportPublicStatus.AwaitingDeploy, SupportCloseReason.None),
            "termine" => (SupportPublicStatus.Resolved, SupportCloseReason.None),
            "rejete" => (SupportPublicStatus.Closed, SupportCloseReason.Rejected),
            _ when label.Contains("needs-information") => (SupportPublicStatus.InfoRequested, SupportCloseReason.None),
            _ when label.Contains("confirmed") => (SupportPublicStatus.Acknowledged, SupportCloseReason.None),
            _ when label.Contains("needs-triage") => (SupportPublicStatus.Received, SupportCloseReason.None),
            _ => null
        };
    }

    public static string StatusLabel(SupportPublicStatus s, SupportCloseReason r = SupportCloseReason.None) => s switch
    {
        SupportPublicStatus.Received => "Ticket reçu",
        SupportPublicStatus.Analyzing => "En cours d'analyse",
        SupportPublicStatus.InfoRequested => "Réponse attendue",
        SupportPublicStatus.Acknowledged => "Signalement pris en compte",
        SupportPublicStatus.Planned => "Correction planifiée",
        SupportPublicStatus.Queued => "En attente de traitement",
        SupportPublicStatus.InProgress => "En cours de traitement",
        SupportPublicStatus.Validating => "En cours de validation",
        SupportPublicStatus.AwaitingDeploy => "Correction en attente de déploiement",
        SupportPublicStatus.Resolved => "Résolu",
        _ => r switch { SupportCloseReason.Duplicate => "Fermé : déjà signalé", SupportCloseReason.Rejected => "Fermé : non retenu", SupportCloseReason.Cancelled => "Fermé : demande annulée", _ => "Fermé" }
    };

    /// <summary>Filtre de la page « Mes tickets ».</summary>
    public static string Group(SupportPublicStatus s) => s switch
    {
        SupportPublicStatus.Resolved => "resolved",
        SupportPublicStatus.Closed => "closed",
        SupportPublicStatus.InfoRequested => "waiting",
        SupportPublicStatus.Received or SupportPublicStatus.Analyzing => "open",
        _ => "progress"
    };

    /// <summary>Seuls les jalons utiles au joueur le notifient (pas les mouvements internes du Kanban).</summary>
    public static (string Title, string Message)? Notice(SupportPublicStatus s, SupportCloseReason r) => s switch
    {
        SupportPublicStatus.InfoRequested => ("Informations demandées", "Le support a besoin de précisions sur votre ticket."),
        SupportPublicStatus.Acknowledged => ("Problème pris en compte", "Votre signalement a été confirmé par l'équipe."),
        SupportPublicStatus.Planned => ("Correction planifiée", "Une correction est planifiée pour votre ticket."),
        SupportPublicStatus.AwaitingDeploy => ("Correction prête", "Une correction est prête et attend son déploiement."),
        SupportPublicStatus.Resolved => ("Ticket résolu", "Votre ticket est résolu."),
        SupportPublicStatus.Closed => ("Ticket fermé", StatusLabel(s, r) + "."),
        _ => null
    };

    // ---------- Contenu envoyé à GitHub ----------

    [GeneratedRegex(@"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")] private static partial Regex Email();
    [GeneratedRegex(@"\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{1,4}\b")] private static partial Regex Ip();
    [GeneratedRegex(@"eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-\.]+|\b(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_]{10,}|(?i:bearer)\s+\S+|\b[A-Za-z0-9_\-]{32,}\b")] private static partial Regex Secret();
    [GeneratedRegex(@"(?<![\w`])@(?=\w)")] private static partial Regex Mention();
    [GeneratedRegex(@"#(?=\d)")] private static partial Regex IssueRef();

    /// <summary>Retire adresses, secrets et mentions, et neutralise les liens #123 / @pseudo / commandes avant publication.</summary>
    public static string Redact(string? text, int max = 1000)
    {
        var t = (text ?? "").Replace("\r", "").Replace("<!--", "< !--");
        t = Email().Replace(t, "[email masqué]");
        t = Ip().Replace(t, "[ip masquée]");
        t = Secret().Replace(t, "[secret masqué]");
        t = Mention().Replace(t, "@​");
        t = IssueRef().Replace(t, "#​");
        t = t.Replace("](", "]​(").Replace("/support-", "/​support-");
        return t.Length > max ? t[..max] : t;
    }

    private static string Quote(string text) => string.Join("\n", text.Split('\n').Select(l => "> " + l));

    public static Dictionary<string, string> ParseDetails(string? json)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, string>>(json ?? "{}") ?? []; }
        catch (JsonException) { return []; }
    }

    public static string IssueTitle(SupportTicket t, bool includeDetails)
    {
        var c = Categories[t.Category];
        var head = includeDetails ? Redact(t.Subject, 100) : $"{c.Label} · {Modules.GetValueOrDefault(t.Module).Label ?? "Autre"}";
        return $"[{c.Tag}] {head} ({t.Reference})";
    }

    /// <summary>
    /// Corps de l'issue. Le dépôt étant public, seul le résumé public écrit par le joueur (et le diagnostic accepté)
    /// part sur GitHub, sauf si Support:GitHub:IncludeDetails est activé pour un dépôt privé.
    /// </summary>
    public static string IssueBody(SupportTicket t, string version, bool includeDetails)
    {
        var c = Categories[t.Category];
        var d = ParseDetails(t.Details);
        var sb = new StringBuilder();
        sb.AppendLine("## Informations générales\n");
        sb.AppendLine($"- Référence support : {t.Reference}");
        sb.AppendLine("- Origine : Centre de support");
        sb.AppendLine($"- Catégorie : {c.Label}");
        sb.AppendLine($"- Module : {Modules.GetValueOrDefault(t.Module).Label ?? "Autre"}");
        sb.AppendLine($"- Version : {version}");
        sb.AppendLine($"- Date : {t.CreatedAt:yyyy-MM-dd HH:mm} UTC\n");
        sb.AppendLine("## Description\n");
        if (includeDetails) sb.AppendLine(Quote(Redact(t.Description, 4000)));
        else if (!string.IsNullOrWhiteSpace(t.PublicSummary)) sb.AppendLine(Quote(Redact(t.PublicSummary)));
        else sb.AppendLine("_Aucun résumé public. Le détail est dans la conversation privée du centre de support._");
        if (includeDetails)
            foreach (var key in new[] { "steps", "observed", "expected", "frequency", "goal", "usecase", "benefit" })
                if (d.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v))
                    sb.AppendLine($"\n## {DetailLabels[key]}\n\n{Quote(Redact(v))}");
        if (!string.IsNullOrWhiteSpace(t.Diagnostics)) sb.AppendLine($"\n## Environnement\n\n{Quote(Redact(t.Diagnostics, 500))}");
        sb.AppendLine($"\n<!-- tcg-support:{t.Reference} -->");
        sb.AppendLine("_Créé automatiquement depuis le site. Les commentaires GitHub restent internes sauf `/support-reply`._");
        return sb.ToString();
    }

    public static IReadOnlyList<string> IssueLabels(SupportTicket t)
    {
        var c = Categories[t.Category];
        var labels = new List<string> { "source:player", "needs-triage", c.TypeLabel };
        if (Modules.GetValueOrDefault(t.Module).Gh is { } m) labels.Add(m);
        return labels;
    }

    public static string CommentMarker(int messageId) => $"<!-- tcg-support-msg:{messageId} -->";

    // ---------- Webhook ----------

    public static bool VerifySignature(ReadOnlySpan<byte> body, string? header, string secret)
    {
        if (string.IsNullOrEmpty(secret) || header is null || !header.StartsWith("sha256=", StringComparison.Ordinal)) return false;
        try
        {
            var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body);
            return CryptographicOperations.FixedTimeEquals(expected, Convert.FromHexString(header.AsSpan(7)));
        }
        catch (FormatException) { return false; }
    }

    /// <summary>Extrait le texte d'une commande `/support-reply` placée en début de ligne ; sinon null (commentaire interne).</summary>
    public static string? ParseReply(string? body)
    {
        var text = (body ?? "").Replace("\r", "");
        var m = ReplyCommand().Match(text);
        if (!m.Success) return null;
        var reply = text[(m.Index + m.Length)..].Trim();
        return reply.Length == 0 ? null : (reply.Length > 2000 ? reply[..2000] : reply);
    }

    [GeneratedRegex(@"^/support-reply[ \t]+", RegexOptions.Multiline)] private static partial Regex ReplyCommand();

    /// <summary>Seuls les maîtres du dépôt peuvent parler au joueur ; le texte du commentaire ne donne jamais ce droit.</summary>
    public static bool IsMaintainer(string? login, string? type, string? association, IEnumerable<string> allowed) =>
        type == "User" && login is { Length: > 0 }
        && association is "OWNER" or "MEMBER" or "COLLABORATOR"
        && allowed.Contains(login, StringComparer.OrdinalIgnoreCase);

    public static TimeSpan Backoff(int attempt, Random? rng = null)
    {
        var baseDelay = Math.Min(30 * Math.Pow(2, Math.Max(0, attempt - 1)), 3600);
        return TimeSpan.FromSeconds(baseDelay * (0.5 + (rng ?? Random.Shared).NextDouble() * 0.5));
    }

    public static string Truncate(string? s, int max) => string.IsNullOrEmpty(s) || s.Length <= max ? s ?? "" : s[..max];
}
