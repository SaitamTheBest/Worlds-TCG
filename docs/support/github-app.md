# GitHub App « TCG Support Integration »

## Contraintes réelles de ce dépôt
- Propriétaire : **compte personnel** `SaitamTheBest` (pas une organisation). Dépôt **public**.
- Les **jetons d'installation d'une GitHub App ne peuvent pas accéder aux Projects V2 d'un compte personnel** (seulement ceux d'une organisation). Le backend utilise donc la App pour les issues et un jeton dédié (`ProjectToken`) uniquement pour le Project. Si le dépôt passe dans une organisation, supprimez `ProjectToken` et donnez la permission *Projects: read & write* à l'App.
- `projects_v2_item` n'est livré que pour les Projects d'organisation : sur compte personnel, le statut du Project est lu par la réconciliation (toutes les `ReconcileMinutes`, 15 par défaut) ou déduit des labels.

## Création (à faire par le propriétaire)
1. GitHub → Settings → Developer settings → GitHub Apps → New. Nom : `TCG Support Integration`.
2. Webhook : URL `https://<votre-domaine>/api/webhooks/github`, secret aléatoire long (`openssl rand -hex 32`).
3. Permissions **Repository** : *Issues* Read & write, *Metadata* Read. Rien d'autre.
4. Événements : *Issues*, *Issue comment*.
5. Générer une clé privée (PEM), installer l'App **sur ce seul dépôt**, noter l'App ID et l'Installation ID (URL de l'installation).
6. `ProjectToken` (compte personnel) : fine-grained PAT, accès limité, permission *Projects: read/write* sur le compte. Expiration courte, à renouveler.

## Variables d'environnement (jamais dans Git)
| Variable | Rôle |
|---|---|
| `Support__GitHub__AppId`, `__InstallationId`, `__PrivateKey` | Authentification App (la clé PEM peut contenir `\n` littéraux) |
| `Support__GitHub__WebhookSecret` | Signature `X-Hub-Signature-256` |
| `Support__GitHub__Owner`, `__Repository` | Dépôt cible |
| `Support__GitHub__ProjectId`, `__ProjectToken` | Project V2 (id `PVT_…`) et jeton |
| `Support__GitHub__Maintainers__0` … | Logins autorisés à utiliser `/support-reply` |
| `Support__GitHub__IncludeDetails` | `true` uniquement si le dépôt est **privé** |

Sans `AppId`/clé, le site fonctionne : les tickets sont enregistrés et restent en attente de synchronisation.
