# Architecture de sécurité

## Après durcissement (production)
```mermaid
flowchart LR
  U[Navigateur] -- "HTTPS / WSS, TLS 1.2-1.3" --> C
  A[Administrateur VPS] -- SSH par clé --> H[Hôte Debian]
  subgraph H2[VPS]
    subgraph proxy[réseau proxy]
      C[Caddy : TLS, HSTS, limite 11 Mo, journaux filtrés]
    end
    W[web-tcg ASP.NET : CSP, CSRF, limites, autorisations, moteur de jeu]
    subgraph data[réseau data, interne, sans Internet]
      P[(PostgreSQL : contraintes, journal des soldes)]
    end
    M[smtp Postfix]
    S[Supervision, facultative]
  end
  C -- HTTP interne --> W
  W --> P
  W --> M
  M -- STARTTLS --> B[Brevo]
  S -. lecture .-> P
  S -. métriques port 9091 .-> W
```

Seul Caddy publie des ports (80 redirige vers 443, 443). PostgreSQL, l'application, SMTP et la
supervision n'en publient aucun.

## Avant
Même enchaînement Caddy → application → PostgreSQL, mais : PostgreSQL partageait le réseau des autres
services, aucun en-tête CSP/HSTS, conteneurs avec leurs privilèges par défaut, journaux du proxy absents,
port local publié sur toutes les interfaces.

## Frontières de confiance
| Frontière | Hypothèse | Contrôle |
| --- | --- | --- |
| Navigateur → Caddy | Tout est hostile : corps, en-têtes, ordre et rythme des requêtes | TLS, limites de taille et de délai |
| Caddy → application | Seule l'adresse du proxy peut fixer `X-Forwarded-*` | `ReverseProxy:KnownProxy`, `AllowedHosts` |
| Joueur → action de jeu | Le client ne fait que demander | Propriété, règles et soldes vérifiés par le serveur |
| Application → PostgreSQL | Réseau Docker isolé, trafic non chiffré | Réseau `internal`, compte sans superdroits (à activer) |
| Administration | Compte à haut privilège | Rôle `Admin`, jeton CSRF, journal « Security » (pas de MFA) |
| CI → VPS | Qui écrit sur `master` déploie en production | Environnement `production`, clé d'hôte vérifiée |

## Actifs et menaces principales
| Actif | Menace | Réponse |
| --- | --- | --- |
| Comptes | Force brute, mots de passe faibles, vol de session | Verrouillage, limite par IP, 10 caractères, cookies `__Host-` |
| Monnaies et cartes | Rejeu, course, solde négatif, transfert abusif | Verrous, transactions, idempotence, contraintes, journal |
| Tirages | Prédiction de l'aléa, manipulation des raretés | Générateur cryptographique côté serveur |
| Parties PvP | Triche, lecture de la main adverse, rafales, gains répétés | Moteur serveur, état filtré, limite du hub, pas de gain avant le tour 6 |
| Navigateur du joueur | XSS, détournement de clic, script CDN modifié | Encodage Razor, CSP à nonce, SRI, `X-Frame-Options` |
| Base et sauvegardes | Exposition réseau, fuite d'archive, perte | Réseau isolé, chiffrement AES-256, test de restauration |
| Chaîne de livraison | Secret commité, dépendance vulnérable | Recherche de secrets, audit et SBOM en CI, Dependabot |
