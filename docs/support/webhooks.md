# Webhooks GitHub

`POST /api/webhooks/github` (public côté cookie, authentifié par signature). Événements acceptés : `issues`, `issue_comment`, `projects_v2_item` (organisation), `ping`.

1. Refus si secret absent (503), taille > 256 Ko (413), signature `X-Hub-Signature-256` invalide (401, comparaison à temps constant sur le corps brut).
2. `X-GitHub-Delivery` unique : une livraison rejouée est acquittée sans effet.
3. Stockage durable dans `GitHubWebhookEvent` puis `202`. Aucun traitement dans la requête.
4. Le worker traite (20 par cycle de 10 s), retries avec backoff exponentiel + jitter, 8 tentatives, journalisation de l'erreur.
5. Le processeur vérifie dépôt (`owner/repo`) et installation, ignore les issues sans ticket, ignore les événements plus anciens que `LastEventAt` (désordre), ignore les commentaires portant `tcg-support-msg:` (anti-boucle).

`/support-reply <texte>` : traité seulement si l'auteur est `User`, `author_association` ∈ OWNER/MEMBER/COLLABORATOR **et** login dans `Maintainers`. Idempotent par `(TicketId, GithubCommentId)`. ⚠️ Dépôt public : ce commentaire est lisible par tous sur GitHub ; n'y écrivez que ce que le joueur peut voir.
