# Sécurité de Worlds TCG

## Signaler une vulnérabilité
Utilisez **Security → Report a vulnerability** sur GitHub (à activer dans les réglages du dépôt).
Ne publiez pas de détail exploitable dans une issue et ne testez jamais la production avec des outils
agressifs ni avec les comptes d'autrui.

## Documentation
| Document | Contenu |
| --- | --- |
| [Architecture](docs/security/architecture.md) | Schéma réseau, frontières de confiance, menaces |
| [Protections](docs/security/protections.md) | HTTPS, proxy, authentification, API, économie, PvP |
| [Déploiement](docs/security/deployment.md) | Mise en production, TLS, secrets, base, Cloudflare, retour arrière |
| [Exploitation](docs/security/operations.md) | Sauvegarde, restauration, supervision, incident |
| [Diagnostic HTTPS](docs/security/https-diagnostic.md) | Avertissement « connexion non sécurisée », réseaux filtrés, surveillance |
| [Checklist](docs/security/checklist.md) | À parcourir avant chaque mise en production |
| [Audit et rapport](docs/security/rapport.md) | Vulnérabilités, tests réels, risques restants |

Aucune application n'est « 100 % sûre » : les limites connues sont listées dans le rapport.
