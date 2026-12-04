# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Amateurs de jeux de cartes à collectionner, habitués aux decks, aux raretés et à la compétition. Ils collectionnent des cartes autour de la politique, construisent des decks et affrontent d'autres joueurs ou l'IA.

## Product Purpose

Worlds TCG est un jeu de cartes à collectionner en ligne autour de la politique (worlds-tcg.com). La raison principale de revenir est de **collectionner** : ouvrir des boosters, compléter sa collection, obtenir des variantes rares. Les parties et les échanges viennent ensuite.

## Positioning

Un TCG dont les cartes portent sur la politique : personnages, lieux et décisions politiques, rattachés à des régions, pays, partis et orientations qui comptent dans les règles de jeu.

## Operating Context

- Ouverture de boosters de cinq cartes, avec animation, sons selon la rareté, indicateur « New » et probabilités consultables.
- Inventaire paginé avec recherche, tri, fiche détaillée et défausse.
- Decks : 1 Leader et 40 cartes principales, 4 exemplaires maximum par carte de gameplay.
- Parties au tour par tour (PvP, IA, duels entre amis), en temps réel.
- Marché (enchères, ventes, historique, prix) ; amis (messagerie, échanges, duels) ; profil avec vitrine de cartes.
- Administration des cartes, extensions, géographie, partis et capacités.

## Capabilities and Constraints

- ASP.NET Core MVC (.NET 10), vues Razor, SignalR ; JavaScript, CSS, Tailwind, GSAP, Lucide ; Web Audio.
- Deux monnaies à montants entiers : `Balance` (boosters, recharge de 100 toutes les 10 minutes jusqu'à 1 500) et `CardBalance` (marché et échanges).
- Termes à conserver : booster, deck, Leader, Personnage, Lieu, Décision politique, Compétence, Talent, Effet, énergie.
- Les extensions non publiées restent masquées aux joueurs.
- Interface en français.

## Brand Commitments

- Nom : Worlds TCG.
- Identité noire et dorée à préserver.
- Neutralité politique : le design ne favorise aucun parti ni orientation.

## Evidence on Hand

- Cartes et variantes visuelles gérées dans l'application ; sons dans `web-tcg/wwwroot/sons/`.
- Aucun témoignage, chiffre d'audience ou article de presse connu : ne pas en inventer.

## Product Principles

1. La collection passe d'abord : en cas d'arbitrage, servir le plaisir d'ouvrir, de voir et de compléter.
2. La carte est l'objet central : elle doit rester lisible et agrandissable partout.
3. Respecter les attentes d'un joueur de TCG : raretés, règles et probabilités claires.
4. Neutralité : aucune orientation politique n'est mise en avant ou dévalorisée.
5. Le mobile compte autant que l'ordinateur, parties comprises.

## Accessibility & Inclusion

- Cible WCAG AA : contrastes, navigation au clavier, respect du mouvement réduit.
- Toutes les pages, parties comprises, doivent fonctionner sur téléphone.
