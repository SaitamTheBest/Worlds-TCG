# Suivi de la mission sécurité

Branche `security/audit-durcissement` (depuis `origin/master` eebab71). Rien n'est fusionné ni déployé.
Détail des constats et des tests : [rapport.md](rapport.md).

## Fait
- [x] 1-4 Analyse, vulnérabilités, menaces, mesures initiales
- [x] 5-13 Failles hautes, réseau, proxy, TLS/WSS, authentification, API, données, économie, PvP
- [x] 14-16 Conteneurs, dépendances, CI
- [x] 17-20 Tests, non-régression, documentation, rapport

## Reste, par le propriétaire
- [ ] Changer le mot de passe PostgreSQL
- [ ] Confirmer la règle « aucun gain avant le tour 6 »
- [ ] Relire, valider, fusionner (la fusion déploie) ; vérifier que le workflow passe sur GitHub
- [ ] `APP_DB_*`, cron de sauvegarde et copie hors site, pare-feu/SSH ([deployment.md](deployment.md))
- [ ] Alerte Dependabot n° 6, secret scanning et protection de branche

## Pistes ultérieures
MFA administrateur, révocation des sessions à la déconnexion, retrait des CDN, alerte d'échec de sauvegarde.
