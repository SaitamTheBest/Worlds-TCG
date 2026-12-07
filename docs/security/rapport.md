# Audit et rapport (7 décembre 2026)

Branche `security/audit-durcissement`, partie de `origin/master` (eebab71). **Rien n'est fusionné ni déployé.**
Architecture avant et après : [architecture.md](architecture.md). Configuration TLS et réseau :
[protections.md](protections.md). Mise en production : [deployment.md](deployment.md).

Déjà corrects à la lecture et au test : requêtes SQL/ORM, jetons CSRF, contrôles de propriété
(decks, inventaire, marché, échanges, duels, parties), main adverse masquée.

## Vulnérabilités
| Gravité | Fichier | Cause → impact | Correction | Vérification |
| --- | --- | --- | --- | --- |
| Haute | configuration | Mot de passe de base de données à renouveler | **Non corrigée** : rotation par le propriétaire | — |
| Haute | `Program.cs`, vues | Ni CSP, ni HSTS, ni anti-iframe ; CDN sans SRI → XSS, détournement de clic | `SecurityHeaders`, nonce, SRI, HSTS | `security.integration`, navigateur |
| Haute | `AuthController` | Pas de limite par IP → force brute, comptes en masse | limites `login`/`register` | `security.integration` |
| Haute | `GameRewardOptions` | Récompense par abandon immédiat → monnaie illimitée à deux comptes | pas de gain avant le tour 6 hors défaite du leader | `security.integration` |
| Moyenne | tirages, pioche | `Random.Shared` prévisible | `SecureRandom` | tests backend |
| Moyenne | `Program.cs` | Mot de passe 6 caractères ; cookie non forcé `Secure` | 10 caractères et liste de refus ; `__Host-` | `security.integration` |
| Moyenne | hubs SignalR | Ni contrôle d'`Origin` ni limite de débit | 403 inter-origine, `HubRateLimit` | `security.integration` |
| Moyenne | `BoostersController` | Double envoi → double achat | `RequestId` unique | `security.integration` |
| Moyenne | base | Soldes négatifs possibles, aucune trace | contraintes, `BalanceAudit` | `security.integration` |
| Moyenne | base | Application superutilisateur PostgreSQL | script fourni, **à exécuter** | pile locale de type production |
| Moyenne | `deploy/` | Sauvegardes non chiffrées ni testées | `backup.sh`, `restore-check.sh`, **cron à poser** | sauvegarde et restauration locales |
| Moyenne | Compose | Conteneurs non durcis, base sur le réseau commun, `AllowedHosts=*`, port local ouvert à tous | durcissement, réseau `data`, liste d'hôtes, `127.0.0.1` | `proxy-network`, `monitoring`, pile locale |
| Moyenne | administration | Pas de MFA | **non traitée** | — |
| Faible | `NotificationService` | `actionUrl` non validée → redirection externe | chemins locaux seulement | tests backend |
| Faible | `GameController` | `CreateTestMatch` actif en production | 404 hors développement | lecture du code |
| Faible | journaux | E-mail et requêtes SQL journalisés, jeton de réinitialisation possible dans les journaux proxy | retirés / masqués | pile locale |
| Faible | CI | Ni recherche de secrets ni audit | étapes ajoutées | commandes lancées en local |
| Info | `/Card/{id}` | Cartes inactives visibles d'un joueur connecté | non traitée | lecture |

## Ajouts
Aucun nouveau service en production. Ajouts : `Infrastructure/` (en-têtes, nonce, limite du hub, validateur,
aléa), migration `SecurityHardening`, scripts de sauvegarde/restauration/rôle, `docker-compose.tls.yml`,
`tests/security.integration.mjs`, `tests/secret-scan.mjs`, étapes CI, alerte `RejectedRequestsSpike`.
Liste exacte des fichiers : `git diff --stat origin/master`.

## État des protections
**Implémentées et testées en local** : en-têtes et CSP, comptes et limites, autorisations, boosters,
économie, PvP, isolation réseau, durcissement des conteneurs, supervision.

**Testées sur une pile locale de type production** (`APP_DOMAIN=localhost`) : redirection 308, TLS 1.0/1.1
refusés et 1.2/1.3 acceptés avec certificat vérifié, HSTS, cookies `__Host-`, hôte inattendu refusé, jeton
masqué, WSS et origine étrangère refusée, `X-Forwarded-For` falsifié sans effet, sauvegarde chiffrée puis
restauration (21 migrations), application sous le compte sans superdroits.

**Configurées mais non vérifiées** : certificat ACME public, nouvelles étapes du workflow sur GitHub,
envoi réel de l'alerte, cron de sauvegarde, `setup-vps.sh` et pare-feu.

**Action externe requise** : rotation du mot de passe, `APP_DB_*`, cron et copie hors site, pare-feu/SSH,
protection de branche et secret scanning GitHub, alerte Dependabot n° 6 (non consultable depuis la session).

## Tests réellement effectués
| Suite | Résultat |
| --- | --- |
| JavaScript (`node --test`) | 99 / 99 |
| `RegressionChecks` | 348 vérifications ; suites marché, amis, duels, monnaies, inventaire, accueil réussies |
| `security.integration` | 47 / 47 |
| récupération de mot de passe, supervision, réseau proxy, configuration de production | réussis |
| intégrations marché et amis | réussies (avant les derniers changements de vues) |
| Navigateur | connexion, accueil, booster complet, inventaire et filtre, decks, partie contre l'IA, marché, amis, profil, création de carte ; aucune violation CSP |
| Analyses | `npm audit` : 0 ; `dotnet list package --vulnerable` : aucun ; `secret-scan` : rien dans les fichiers suivis |

Aucun test d'intrusion, scanner dynamique ou test de charge ; aucune requête vers la production.

Vu au navigateur et non corrigé (code non modifié par cette mission) : aperçu d'une carte vide en
administration → erreur 500 ; erreur console « Transition was aborted » lors de certaines navigations.

## Performances (200 requêtes, p50/p95 en ms, deux passes)
| Page | Avant | Après |
| --- | --- | --- |
| `/` | 17,1/22,3 · 17,5/24,8 | 16,9/21,0 · 17,7/27,7 |
| `/Inventory` | 12,4/15,6 · 13,7/17,2 | 12,8/16,2 · 13,1/15,0 |
| `/Booster` | 6,8/9,3 · 7,2/9,5 | 7,1/8,9 · 7,0/9,2 |
| `/Market` | 8,0/10,0 · 8,1/10,2 | 7,8/11,5 · 7,9/9,9 |
| `/Friends` | 6,7/8,3 · 6,7/8,3 | 6,8/8,6 · 7,4/11,1 |
| `/health` | 6,6/8,6 · 6,6/8,4 | 6,5/7,8 · 7,5/9,6 |

Mémoire d'environ 153 Mio dans les deux cas. Pas d'écart significatif sur cette mesure locale à faible charge.

## Changement de règle à confirmer
Un abandon ou un délai dépassé avant le tour 6 ne rapporte plus rien (`MinTurnsForForfeitReward`).

## Risques résiduels et limites
- Pas de MFA administrateur ; la déconnexion ne révoque pas un cookie volé (60 jours glissants) ; les
  connexions WebSocket ouvertes ne sont pas revalidées.
- Énumération de comptes possible à l'inscription et par le verrouillage ; pas de contrôle HIBP.
- Multi-comptes pour le solde de départ, seulement freiné par la limite d'inscription ; entente entre
  joueurs toujours possible après le tour 6.
- CSP : `style-src 'unsafe-inline'`, `img-src https:` ; CDN et Google Fonts conservés.
- Métadonnées EXIF des avatars conservées ; clés DataProtection non chiffrées au repos.
- Trafic interne non chiffré ; `cadvisor` de la supervision reste privilégié (préexistant).
- Requête trop grosse : 413 en direct, 502 à travers Caddy (rejetée dans les deux cas).
- Recherche de secrets limitée à quelques formats et aux fichiers courants.
