# Synchronisation

```mermaid
sequenceDiagram
  Joueur->>Site: crée un ticket
  Site->>DB: ticket + historique + outbox (même transaction)
  Site-->>Joueur: TCG-000125 enregistré
  Worker->>GitHub: crée l'issue (labels)
  Worker->>DB: GitHubIssueLink + ticket.SyncStatus=Synced
  Worker->>Project: ajoute l'item (si ProjectToken)
  GitHub-->>Site: webhook issues/comment
  Site->>Joueur: notification
```

- **Création locale ≠ synchronisation** : `SyncStatus` Pending → Synced / Failed. GitHub indisponible : le ticket est conservé, l'outbox réessaie (backoff 30 s ×2ⁿ, plafond 1 h, ±jitter, 8 essais, puis `Dead` relançable depuis l'admin).
- **Réponse perdue** : sur un retry, l'issue est recherchée par sa référence dans le titre ; un commentaire par son marqueur `tcg-support-msg:<id>` avant d'être recréé.
- **Issue créée, Project en échec** : l'issue est conservée ; la réconciliation réessaie l'ajout.
- **Réconciliation** (toutes les 15 min) : 30 issues ouvertes les plus anciennement synchronisées, états/labels/statut Project ; purge des webhooks traités depuis 14 jours. Pas de scan complet.
- **Doublons** : plusieurs tickets peuvent partager une `GitHubIssueLink` ; l'état s'applique à tous, les conversations ne sont jamais fusionnées.
- Les messages du joueur sont publiés par l'App (« Réponse du joueur… via le site ») : le joueur n'est pas l'auteur GitHub.
