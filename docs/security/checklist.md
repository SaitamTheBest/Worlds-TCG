# Checklist avant mise en production

« CI » : vérifié automatiquement. « Manuel » : à contrôler sur le site réel.

## Automatique (le workflow doit être vert)
- [ ] CI : recherche de secrets, audit npm/NuGet, SBOM
- [ ] CI : tests de non-régression (JavaScript et backend)
- [ ] CI : sécurité (CSP, CSRF, autorisations, limites, boosters, économie, PvP, outils de dev absents)
- [ ] CI : configuration Compose, réseaux (base privée), supervision

## Manuel
- [ ] HTTPS obligatoire : `curl -sI http://DOMAINE` répond 308
- [ ] Certificat valide et date d'expiration éloignée
- [ ] HSTS présent avec la durée prévue
- [ ] WSS : les connexions `/hubs/*` sont en `wss://` (onglet Réseau)
- [ ] Aucun contenu mixte ni violation CSP dans la console (accueil, booster, partie, marché, administration)
- [ ] Reverse proxy sain : `/health` répond 200
- [ ] Ports publics : 80, 443 et SSH uniquement (scan autorisé depuis l'extérieur)
- [ ] Secrets en place, aucun partagé avec le développement
- [ ] Comptes `Admin` connus, mots de passe uniques
- [ ] Dependabot et alertes de sécurité GitHub examinés
- [ ] Sauvegarde du jour, copiée hors serveur
- [ ] Restauration testée depuis moins d'un mois
- [ ] Supervision et destinataires des alertes opérationnels
- [ ] Retour arrière : commit précédent identifié, migration compatible
