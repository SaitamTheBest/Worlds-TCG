# Protections implémentées

## HTTPS, WSS et proxy (`deploy/Caddyfile`)
- Certificats ACME délivrés et renouvelés par Caddy (volume `caddy_data`) ; HTTP redirigé vers HTTPS.
- TLS 1.2 et 1.3 uniquement (défauts de Caddy). WebSocket relayé par `reverse_proxy`.
- HTTP/1.1 et HTTP/2 uniquement (UDP 443 non publié).
- `Strict-Transport-Security: max-age=$HSTS_MAX_AGE` (86400 par défaut, sans `includeSubDomains` ni `preload`).
- Corps limité à 11 Mo, en-têtes à 32 Ko, délais de lecture ; pas de délai d'écriture (WebSockets).
- Journaux JSON avec `token`, `userId` et `access_token` masqués.

## En-têtes applicatifs (`Infrastructure/SecurityHeaders.cs`)
CSP (`script-src 'self' 'nonce-…'`, `object-src`/`frame-ancestors 'none'`), `X-Frame-Options`, `nosniff`,
`Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `no-store` sur les pages authentifiées.
Le nonce est posé par `ScriptNonceTagHelper` : **aucun gestionnaire `onclick=` inline**, et dans une URL
de script écrivez `@` et non `@@`. Tout script CDN garde `integrity` et `crossorigin`.
Aucune politique CORS n'est déclarée : les autres origines ne lisent rien, et les hubs refusent une autre `Origin`.

## Authentification
| Sujet | Réglage |
| --- | --- |
| Mot de passe | 10 caractères minimum, liste de refus, haché par Identity |
| Verrouillage | 5 échecs |
| Limites par IP | connexion 20 / 5 min, inscription 10 / h, récupération 5 / 15 min |
| Cookies | `HttpOnly`, `SameSite=Lax`, `__Host-` et `Secure` en production, 60 jours glissants |
| Réinitialisation | lien à usage unique, 30 minutes, réponse identique si le compte n'existe pas |
| Révocation | changement de mot de passe : autres sessions fermées en 5 minutes au plus |

Les seuils se règlent par `RateLimiting:LoginPer5Minutes`, `RegisterPerHour`, `WritesPerMinute`.

## API et données
- Écritures : jeton antiforgery, 120 / min par joueur ou IP, corps limité à 10 Mio.
- Chaque ressource (deck, carte, vente, échange, duel, partie, notification) est vérifiée contre son propriétaire.
- `/Admin/**` : rôle `Admin`. Envois d'images : signature binaire, taille limitée.
- Requêtes paramétrées par EF Core. Journal « Security » : 403, 429, écritures d'administration.

## Économie du jeu
Prix, tirages, soldes et récompenses sont décidés par le serveur. Boosters : verrou par joueur et
identifiant de requête (un double envoi rend la même ouverture). Contraintes de non-négativité, table
`BalanceAudit` alimentée par un déclencheur, aléa cryptographique (`SecureRandom`).

## PvP
Moteur de jeu côté serveur, participation vérifiée à chaque appel, main et pioche adverses jamais envoyées,
80 appels / 10 s (chat 8 / 10 s), aucune récompense pour un abandon ou un délai dépassé avant le tour 6,
`CreateTestMatch` absent hors développement.

## Conteneurs
`no-new-privileges` partout ; application et Caddy en `cap_drop: ALL` et système de fichiers en lecture
seule ; PostgreSQL sur un réseau `internal` ; journaux Docker avec rotation.
