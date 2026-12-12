using System.ComponentModel.DataAnnotations;

namespace web_tcg.Data.Entities;

public enum SupportCategory { Bug, Feature, Pvp, Boosters, Market, Account, Performance, Gameplay, Contact, Security }

public enum SupportAuthorType { Player, Support, System }

/// <summary>Statuts montrés au joueur. Ne jamais exposer le statut interne du Project.</summary>
public enum SupportPublicStatus
{
    Received, Analyzing, InfoRequested, Acknowledged, Planned, Queued, InProgress,
    Validating, AwaitingDeploy, Resolved, Closed
}

public enum SupportCloseReason { None, Rejected, Duplicate, Cancelled }

public enum SupportSyncStatus { Pending, Synced, Failed, NotApplicable }

public sealed class SupportTicket
{
    public int Id { get; set; }

    /// <summary>Référence lisible dérivée de l'identifiant, donc sans colonne ni course possible.</summary>
    public string Reference => $"TCG-{Id:D6}";

    [Required] public string UserId { get; set; } = string.Empty;
    public SupportCategory Category { get; set; }
    [MaxLength(40)] public string Module { get; set; } = "other";
    [Required, MaxLength(120)] public string Subject { get; set; } = string.Empty;
    [Required, MaxLength(4000)] public string Description { get; set; } = string.Empty;

    /// <summary>JSON des champs propres à la catégorie (étapes, références, fréquence…).</summary>
    [MaxLength(4000)] public string? Details { get; set; }

    /// <summary>Résumé écrit par le joueur pour GitHub (dépôt public). Jamais la description privée.</summary>
    [MaxLength(1000)] public string? PublicSummary { get; set; }

    /// <summary>Diagnostic facultatif que le joueur a vu et accepté d'envoyer.</summary>
    [MaxLength(1000)] public string? Diagnostics { get; set; }

    public SupportPublicStatus PublicStatus { get; set; } = SupportPublicStatus.Received;
    public SupportCloseReason CloseReason { get; set; }
    [MaxLength(40)] public string? TargetVersion { get; set; }
    public SupportSyncStatus SyncStatus { get; set; }
    public int? IssueLinkId { get; set; }
    public GitHubIssueLink? IssueLink { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ClosedAt { get; set; }
    public DateTime? FirstSupportReplyAt { get; set; }
    public DateTime? PlayerLastReadAt { get; set; }
    public int PublicReplyCount { get; set; }
    public bool HasUnread { get; set; }
    public List<SupportMessage> Messages { get; set; } = [];
    public List<SupportTicketHistory> History { get; set; } = [];
}

public sealed class SupportMessage
{
    public int Id { get; set; }
    public int TicketId { get; set; }
    public SupportTicket Ticket { get; set; } = null!;
    public string? AuthorId { get; set; }
    public SupportAuthorType AuthorType { get; set; }
    [Required, MaxLength(4000)] public string Content { get; set; } = string.Empty;
    /// <summary>Faux = note privée de l'équipe, jamais montrée au joueur.</summary>
    public bool IsPublic { get; set; } = true;
    public long? GithubCommentId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class SupportTicketHistory
{
    public int Id { get; set; }
    public int TicketId { get; set; }
    public SupportTicket Ticket { get; set; } = null!;
    [MaxLength(40)] public string EventType { get; set; } = string.Empty;
    public SupportPublicStatus? PreviousStatus { get; set; }
    public SupportPublicStatus? NewStatus { get; set; }
    public SupportAuthorType Actor { get; set; } = SupportAuthorType.System;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Une issue GitHub peut porter plusieurs tickets joueurs (doublons) ; chaque conversation reste privée.</summary>
public sealed class GitHubIssueLink
{
    public int Id { get; set; }
    public long RepositoryId { get; set; }
    public int IssueNumber { get; set; }
    [Required, MaxLength(100)] public string IssueNodeId { get; set; } = string.Empty;
    [MaxLength(100)] public string? ProjectItemId { get; set; }
    /// <summary>"open" ou "closed".</summary>
    [MaxLength(10)] public string IssueState { get; set; } = "open";
    [MaxLength(20)] public string? IssueStateReason { get; set; }
    /// <summary>Statut du champ Status du Project, source de vérité interne.</summary>
    [MaxLength(60)] public string? ProjectStatus { get; set; }
    /// <summary>Libellés séparés par des virgules, pour confirmer "doublon" ou "déployé".</summary>
    [MaxLength(1000)] public string Labels { get; set; } = string.Empty;
    public DateTime? LastEventAt { get; set; }
    public DateTime LastSyncAt { get; set; } = DateTime.UtcNow;
    public SupportSyncStatus SyncStatus { get; set; } = SupportSyncStatus.Synced;
}

public enum WebhookProcessingStatus { Received, Processed, Failed, Ignored }

public sealed class GitHubWebhookEvent
{
    [Key, MaxLength(64)] public string DeliveryId { get; set; } = string.Empty;
    [MaxLength(40)] public string EventType { get; set; } = string.Empty;
    /// <summary>Corps brut déjà authentifié (signature vérifiée) ; purgé après traitement.</summary>
    public string? Payload { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ProcessedAt { get; set; }
    public WebhookProcessingStatus Status { get; set; }
    public int RetryCount { get; set; }
    public DateTime NextAttemptAt { get; set; } = DateTime.UtcNow;
    [MaxLength(500)] public string? Error { get; set; }
}

public enum OutboxOperation { CreateIssue, AddComment }
public enum OutboxStatus { Pending, Done, Dead }

public sealed class SupportSyncOutbox
{
    public int Id { get; set; }
    public OutboxOperation Operation { get; set; }
    public int TicketId { get; set; }
    /// <summary>Message à publier pour AddComment (0 sinon) ; fait partie de la clé d'unicité.</summary>
    public int MessageId { get; set; }
    public OutboxStatus Status { get; set; }
    public int RetryCount { get; set; }
    public DateTime NextAttemptAt { get; set; } = DateTime.UtcNow;
    [MaxLength(500)] public string? LastError { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public enum RoadmapKind { Roadmap, KnownIssue }
public enum RoadmapStage { Considered, Planned, InProgress, Validating, Released }

/// <summary>Contenu publié volontairement par un admin : jamais une copie automatique du Project interne.</summary>
public sealed class RoadmapItem
{
    public int Id { get; set; }
    public RoadmapKind Kind { get; set; }
    [Required, MaxLength(120)] public string Title { get; set; } = string.Empty;
    [MaxLength(1000)] public string? Description { get; set; }
    [MaxLength(40)] public string Module { get; set; } = "other";
    public RoadmapStage Stage { get; set; }
    [MaxLength(40)] public string? TargetVersion { get; set; }
    public DateOnly? TargetDate { get; set; }
    /// <summary>Vrai seulement si l'équipe s'engage sur la date ; sinon elle est affichée comme prévisionnelle.</summary>
    public bool DateConfirmed { get; set; }
    public bool IsPublished { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
