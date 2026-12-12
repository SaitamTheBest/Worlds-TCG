# Architecture du support

```mermaid
flowchart LR
  P[Joueur] --> S[Centre de support /Support]
  S --> DB[(PostgreSQL : tickets, messages, outbox)]
  DB --> W[SupportSyncWorker]
  W -->|REST, jeton d'installation| GH[GitHub Issues]
  W -.->|GraphQL, jeton Project| PR[GitHub Project V2]
  GH -->|webhook signé| WH[POST /api/webhooks/github]
  WH --> DB
  W --> N[NotificationService + SignalR]
  N --> P
```

**Qui fait référence ?** GitHub pour le développement (statut du Project, issues). La base locale pour les droits d'accès, les conversations privées et les données personnelles. Un ticket joueur n'est jamais copié intégralement sur GitHub.

| Élément | Fichier |
|---|---|
| Entités | `web-tcg/Data/Entities/Support.cs` |
| Règles pures (mapping, anonymisation, signature, `/support-reply`) | `web-tcg/Services/SupportRules.cs` |
| Client GitHub (JWT App, jeton d'installation, REST, GraphQL) | `web-tcg/Services/GitHubSupportClient.cs` |
| Création, réponses, application de l'état GitHub | `web-tcg/Services/SupportService.cs` |
| Outbox, webhooks reçus, réconciliation | `web-tcg/Services/SupportSyncWorker.cs` |
| Traitement des événements GitHub | `web-tcg/Services/SupportWebhookProcessor.cs` |
| Endpoint webhook | `web-tcg/Controllers/GitHubWebhookController.cs` |
| Pages joueur / admin | `SupportController.cs`, `SupportAdminController.cs`, `Views/Support`, `Views/Admin/Support` |

La référence `TCG-000125` est dérivée de l'identifiant du ticket (aucune colonne, aucune course). Plusieurs tickets peuvent pointer vers la même issue (`GitHubIssueLink`) ; chaque conversation reste privée.
