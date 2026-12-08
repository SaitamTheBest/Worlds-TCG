# « Ce site ne prend pas en charge les connexions sécurisées »

Diagnostic du 8 décembre 2026 sur `worlds-tcg.com`.

## Conclusion
**La cause n'est pas confirmée.** Depuis le poste de développement, le serveur public répond correctement
en HTTPS et aucun défaut du projet ne produit cet avertissement. Il n'a pas été possible de tester le
réseau où il apparaît.

Chrome affiche ce message quand sa tentative **HTTPS échoue** (ou aboutit à du HTTP) et propose alors le
HTTP. Sur le réseau fautif, la connexion au port 443 est donc bloquée, interrompue ou remplacée.

Hypothèse principale, **à vérifier** : le domaine a été enregistré le 3 octobre 2026. Beaucoup de filtres
d'entreprise bloquent les domaines récents ou non catégorisés. Autres pistes : filtrage DNS, inspection
TLS dont le magasin de certificats ne reconnaît pas la chaîne Let's Encrypt actuelle
(`YE2 → Root YE → ISRG Root X2 → ISRG Root X1`), délai de connexion.

## Trancher : à faire sur le réseau fautif
Copiez `scripts/check-https.ps1` sur le poste (si la politique de l'organisation l'autorise) :
```powershell
powershell -ExecutionPolicy Bypass -File check-https.ps1 -Domain worlds-tcg.com
```
Lancez-le aussi sur un réseau qui fonctionne et comparez les deux fichiers produits. Notez en plus le code
d'erreur affiché par le navigateur en ouvrant directement `https://worlds-tcg.com`
(`ERR_CERT_…`, `ERR_CONNECTION_RESET`, `ERR_CONNECTION_TIMED_OUT`, `ERR_NAME_NOT_RESOLVED`) et
l'éventuelle page de blocage, qui nomme souvent le produit de filtrage.

| Conclusion du script | Action |
| --- | --- |
| DNS | Demande à l'administrateur du réseau ; ne changez pas le DNS du poste |
| CERTIFICAT | Le réseau intercepte : transmettre le rapport à l'administrateur |
| TCP ou TLS | Demande d'autorisation du domaine |
| FILTRAGE | Demande de catégorisation auprès de l'éditeur nommé sur la page |
| HTTPS fonctionne | Chercher côté navigateur (proxy, extension, politique) |

Ne contournez pas le filtrage et n'acceptez pas l'avertissement pour vous connecter.

### Demande type à l'administrateur
> Merci d'examiner l'accès à `https://worlds-tcg.com` (141.94.221.78, TCP 443, certificat Let's Encrypt).
> Il s'agit d'un jeu de cartes à collectionner en ligne, avec monnaie virtuelle sans achat ni gain d'argent
> réel. Le navigateur signale que HTTPS échoue depuis votre réseau. Le rapport de diagnostic est joint.

Vérifiez l'affirmation sur la monnaie avant envoi. Catégorisation consultable chez les éditeurs
(Fortinet FortiGuard, Cisco Talos, Palo Alto URL Filtering, Zscaler, Sophos…) : n'en demandez la révision
qu'auprès de celui réellement utilisé.

## Infrastructure observée
```mermaid
flowchart LR
  N[Navigateur] --> F{{Réseau du joueur : DNS, pare-feu, proxy}}
  F -- "TCP 443, TLS 1.2/1.3, HTTP/2" --> C[Caddy 141.94.221.78, VPS OVH]
  F -. "TCP 80 : redirection 308" .-> C
  C -- "HTTP, réseau Docker privé" --> W[application]
  W --> P[(PostgreSQL, réseau interne)]
```
DNS chez OVH (`dns111`/`ns111`), DNSSEC actif. Aucun CDN, Cloudflare ni tunnel. Le segment Caddy →
application n'est pas chiffré et ne quitte pas le serveur.

## Vérifications
| Vérification | Statut |
| --- | --- |
| A `141.94.221.78`, même réponse sur Google et Cloudflare | Conforme et vérifié |
| AAAA | Non applicable (aucune IPv6 publiée) |
| CAA | Absent ; facultatif : `0 issue "letsencrypt.org"` |
| `www.worlds-tcg.com` | Échec : aucun enregistrement (erreur DNS, pas cet avertissement) |
| Certificat Let's Encrypt, nom et chaîne, expiration 2 mars 2027 | Conforme et vérifié |
| TLS 1.2 et 1.3 acceptés, 1.0 et 1.1 refusés ; HTTP/2 | Conforme et vérifié |
| HTTP → HTTPS (308), redirections applicatives en `https://` | Conforme et vérifié (pages anonymes) |
| Ports publics : 22, 80, 443 ; base et application fermées | Conforme et vérifié (ports courants) |
| HSTS (1 jour), CSP, cookies `__Host-` `Secure` | Conforme et vérifié |
| Contenu mixte sur la page de connexion | Conforme et vérifié |
| HTTP/3 annoncé alors qu'UDP 443 n'est pas publié | Corrigé, vérifié sur la configuration ; **à déployer** |
| WebSocket `wss://` authentifié en production | Configuré mais non vérifié (testé en local) |
| Parcours connecté en production | Non vérifié (aucun compte utilisé) |
| Google Safe Browsing | Aucune donnée (pas de signalement affiché) |
| Renouvellement ACME | Configuré mais non vérifié (certificat récent) |
| SSL Labs, testssl.sh, Observatory | Non réalisé |
| Navigateurs : Firefox, Safari, mode « HTTPS uniquement » | Non vérifié |
| Réseau protégé | Intervention externe nécessaire |

## Surveillance et renouvellement
- Caddy renouvelle seul et recharge le certificat sans redémarrage.
- `.github/workflows/https-monitor.yml` : contrôle quotidien depuis l'extérieur, échec à moins de 14 jours.
- Après chaque déploiement, le workflow relance `scripts/check-https.sh`.
- Avec la supervision active : alertes à 14 et 7 jours. Pas d'alerte à 30 jours : c'est le délai normal de
  renouvellement.

## Actions facultatives hors du code
1. Pour `www` : enregistrement DNS A vers le VPS, puis ajouter dans le Caddyfile un site
   `www.{$APP_DOMAIN} { redir https://{$APP_DOMAIN}{uri} permanent }`. Dans cet ordre.
2. Les scripts viennent de `unpkg.com` et `cdn.jsdelivr.net`, les polices de Google : un réseau qui les
   bloque dégrade le jeu (sans provoquer cet avertissement). Les héberger sur le site supprimerait ce risque.
3. HTTP/3 : seulement en publiant `443:443/udp` **et** en retirant `protocols h1 h2`.
