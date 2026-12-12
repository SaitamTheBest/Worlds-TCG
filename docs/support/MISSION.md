# Suivi de la mission : support + GitHub (branche `dev`)

## Fait
- [x] Audit : dépôt public, propriétaire compte personnel, `gh` absent du poste, aucun Project existant vérifié (pas d'accès authentifié).
- [x] Modèle + migration `AddSupportCenter` · service GitHub (App JWT) · outbox/worker/réconciliation · webhook sécurisé · mapping des statuts · notifications
- [x] Pages : accueil, création, mes tickets, détail + timeline, problèmes connus, roadmap, notes de version, admin (stats, échecs, roadmap)
- [x] Issue Forms, `labels.json`, script `setup-support-project.ps1`, docs
- [x] Vérifications Support dans `tests/RegressionChecks/SupportChecks.cs` (passent)

## Reste (hors de portée de la session)
- [x] Script exécuté le 2026-12-12 : 35 labels, Project https://github.com/users/SaitamTheBest/projects/3 (privé, rattaché au dépôt, id `PVT_kwHOBIO04M4Bvklt`), champs et options Status vérifiés par GraphQL\n- [ ] Créer la GitHub App + secrets, les 9 vues et les workflows natifs (manuel)
- [ ] Tester de bout en bout sur un dépôt de test (aucun appel GitHub réel effectué)
- [ ] Captures d'écran desktop/mobile, test sur PostgreSQL réel
- [ ] Pièces jointes ; `setup-support-project.sh`
