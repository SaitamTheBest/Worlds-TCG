# Dépannage

| Symptôme | Cause probable |
|---|---|
| Ticket `Pending` indéfiniment | Variables App absentes, ou `Dead` dans l'admin (lire `LastError`) |
| 401 sur le webhook | Secret différent entre l'App et `WebhookSecret` |
| 403/404 sur l'issue | App non installée sur le dépôt, permission *Issues* manquante |
| Issue créée mais hors Project | `ProjectToken`/`ProjectId` absents ou expirés ; réconciliation réessaie |
| Statut joueur inchangé | Project sans `Status` lisible (compte personnel sans jeton) : utiliser les labels |
| `/support-reply` sans effet | Login absent de `Maintainers`, ou commande pas en début de ligne |
| Webhook `Failed` | Voir `GitHubWebhookEvent.Error` ; 8 essais puis arrêt |
