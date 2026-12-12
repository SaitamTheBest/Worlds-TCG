# Déploiement

1. Migration : `AddSupportCenter` (additive, 7 tables) s'applique au démarrage comme les précédentes.
2. Créer la GitHub App (`github-app.md`), puis dans GitHub → Settings → Environments → `production` : variables `SUPPORT_GITHUB_APP_ID`, `SUPPORT_GITHUB_INSTALLATION_ID`, `SUPPORT_GITHUB_PROJECT_ID` ; secrets `SUPPORT_GITHUB_PRIVATE_KEY` (contenu du `.pem` tel quel), `SUPPORT_GITHUB_WEBHOOK_SECRET`, `SUPPORT_GITHUB_PROJECT_TOKEN`. Le déploiement génère le `.env` du serveur, rien à éditer sur le VPS. Vérifier que le reverse proxy transmet `/api/webhooks/github` en HTTPS sans modifier le corps.
3. Lancer `scripts/github/setup-support-project.ps1`, créer les vues à la main (`github-project.md`), mettre `ProjectId` (`gh api graphql` : `projectV2 { id }`).
4. Dans l'App, vérifier une livraison *ping* (Advanced → Recent deliveries) : doit être `202`.
5. Créer un ticket de test **sur un dépôt de test** avant la production.

**Reprise** : Administration → Support → « Synchros en échec » → *Relancer*. Livraisons webhook en échec : redélivrer depuis GitHub (Recent deliveries).

## Limites connues
Pièces jointes non implémentées (envoi de fichiers privés non traité) ; pas de rafraîchissement temps réel de la page ticket (la notification SignalR existante suffit) ; vues et workflows natifs du Project manuels ; Project d'un compte personnel via jeton dédié.
