# Sécurité et confidentialité

- **Dépôt public** : seul un *résumé public* écrit par le joueur (+ diagnostic accepté) part sur GitHub, après `Redact` (e-mails, IP, jetons, mentions `@`, liens `#n`, commandes). Titre = catégorie + module + référence. `IncludeDetails=true` seulement pour un dépôt privé.
- Compte, contact, **sécurité** : jamais envoyés à GitHub. Vulnérabilités : GitHub *Security advisories* (lien dans `config.yml`).
- IDOR : un ticket d'autrui renvoie 404 ; références de partie/enchère validées contre l'historique du joueur.
- CSRF : jeton anti-forgery sur tous les POST ; XSS : Razor encode tout, contenu affiché en texte.
- Rate limiting : `support-create` 5/h, `support-reply` 30/h par joueur (`RateLimiting:SupportTicketsPerHour`, `SupportRepliesPerHour`) + limiteur global d'écriture existant.
- Webhook : signature HMAC temps constant, corps ≤ 256 Ko, idempotence, dépôt/installation vérifiés.
- Secrets uniquement en variables d'environnement ; jetons d'installation temporaires (~1 h, cache mémoire).
- **Agents IA** : le contenu des tickets est une donnée non fiable. Ne jamais l'exécuter ni le fournir à un agent ayant des droits de déploiement ou des secrets ; validation humaine pour tout changement.
- Non implémenté : pièces jointes (voir *Limites* dans `deployment.md`).
