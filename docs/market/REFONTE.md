# Refonte du marché et des enchères

Branche `dev`, base `origin/master` (6daee83). Rien n'est envoyé sur `master`. Aucune migration de base de données.

## Ce que le marché ne fait pas (et n'a pas été inventé)

L'existant ne propose que des enchères : pas de prix fixe ni d'achat immédiat, de quantité, de frais, de favoris ou de suivi, de préférences de notification, ni de variante « Reverse ». Les points du cahier des charges qui en dépendent ne sont pas réalisés ; chacun demanderait une règle économique à décider.

## Pages refondues

- **Salle des ventes** : en-tête avec solde disponible et réservé, galerie ou liste (choix mémorisé), recherche, filtres, tris, puces de filtres actifs.
- **Mes enchères** (nouvelle route) : en tête, dépassées, remportées, perdues.
- **Mes ventes** : en cours, vendues, invendues, annulées.
- **Transactions** : date, carte, opération, contrepartie, montant, référence. L'ancienne page Achats y redirige.
- **Salle d'une enchère** : carte en inspection et zoom, prix, compte à rebours, faits, mise avec récapitulatif et confirmation, historique, prix réels.
- **Mise en vente** : choix depuis l'inventaire, fiche collante avec aperçu et prix réels, durées, récapitulatif, confirmation.
- **Fiche d'inventaire** : les périodes 7, 30 et 90 jours du panneau de prix fonctionnent.

## Composants

- Créés : `Views/Market/_Header.cshtml`, `Services/MarketSearch.cs`.
- Modifiés : vues `Market`, `_MarketPrice`, `MarketController`, `MarketService`, `MarketPriceService`, modèles `Market`, `market.js`, `market-price.js`, `market-card-selection.js`, `market.css`, `market-price.css`, `popup-confirmation.css` (retours à la ligne dans la confirmation).

## Choix graphiques et ergonomie

- Identité noir et or existante (`shell.css`, `arena.css`), sans nouvelle charte.
- Cartes statiques en grille, effets au survol, rendu premium seulement en inspection.
- Statut personnel écrit et accompagné d'une icône, pas seulement coloré.
- Secondes affichées sous 5 minutes seulement ; aucune urgence, popularité ou promotion fictive.
- Mobile : en-tête compact, onglets 2×2, filtres en panneau bas, lots resserrés.

## Technique

- Filtres, tris et pagination côté serveur (24 par page) ; l'URL conserve la recherche.
- Recherche sans accents (`translate` PostgreSQL), par nom, extension, numéro ou code `P01-12-1`.
- Une seule horloge, calée sur l'heure serveur ; mises à jour SignalR ciblées, nettoyées en quittant la page.

## Règles économiques

Inchangées : durées, 10 ventes actives au plus, pas minimal +1, aucun frais, mise débitée immédiatement et remboursée à la surenchère, annulation sans mise seulement.

Ajouts : notification « Vente terminée sans enchère » au vendeur, journalisation des créations, mises, annulations et clôtures.

## Protections vérifiées

Serveur seul décideur. Testés : rejeu, solde insuffisant, montant décimal ou négatif, mise sur sa propre vente, annulation après mise ou par un tiers, CSRF, mise après clôture, 10 mises identiques simultanées (1 acceptée, 9 refusées avec le nouveau minimum).

## Tests

| Contrôle | Résultat |
|---|---|
| Vérifications backend | 348 réussies |
| Vérifications marché sur PostgreSQL | 35 réussies |
| Tests Node (`tests/*.test.cjs`) | 84 / 84 |
| Intégration HTTP et SignalR | réussie |
| Navigateur : mise, surenchère en direct, remboursement, notification, victoire, mise en vente | vérifié |
| Navigateur : réseau coupé pendant une mise (simulé) | message d'erreur, montant conservé |
| Mobile 375 px (marché, salle, transactions, mise en vente) | aucun débordement horizontal |

## Mesures avant / après

Médiane serveur sur poste local, données de test.

| Page | 100 annonces | 500 | 1000 |
|---|---|---|---|
| Marché | 23 → 25 ms | 20 → 24 ms | 17 → 22 ms |
| Recherche | 17 → 20 ms | 15 → 21 ms | 14 → 20 ms |
| Page 3 | 16 → 20 ms | 15 → 20 ms | 13 → 19 ms |
| Mise en vente | 20 → 19 ms | 18 → 19 ms | 15 → 18 ms |
| Transactions | 11 → 22 ms | 11 → 19 ms | 9 → 20 ms |

Le serveur est un peu plus lent : plus de requêtes, 24 annonces au lieu de 20, historique plus riche. La page du marché passe d'environ 97 à 112 Ko.

Navigateur à 1000 annonces (1440×900) : DOM 1347 → 1785 nœuds, chargement 186 → 128 ms, 56 → 54 requêtes, mémoire JS 7 → 5 Mo, aucune tâche longue. La mesure d'images par seconde n'est pas exploitable (volet d'aperçu bridé).

## Captures

Prises avec des comptes et des illustrations de test.

| Avant | Après |
|---|---|
| ![avant](captures/avant-marche.jpg) | ![galerie](captures/galerie.jpg) |

Bureau : [liste](captures/liste.jpg), [filtres](captures/filtres.jpg), [salle](captures/salle.jpg), [confirmation](captures/confirmation.jpg), [mise en vente](captures/mise-en-vente.jpg), [transactions](captures/transactions.jpg).

Mobile : [marché](captures/mobile-marche.jpg), [filtres](captures/mobile-filtres.jpg), [salle](captures/mobile-salle.jpg), [mise en vente](captures/mobile-mise-en-vente.jpg).

## Limites

- Pas de clé d'idempotence côté serveur à la création d'une vente : seul le bouton est verrouillé.
- Suggestions de recherche limitées à 300 noms.
- Pas de test sur un vrai téléphone ni avec un lecteur d'écran.
