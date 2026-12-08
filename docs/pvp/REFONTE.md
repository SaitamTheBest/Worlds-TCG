# Refonte du plateau PvP — « L'Hémicycle »

## Direction artistique

Le jeu est politique : l'arène est un hémicycle vu de dessus. Pierre sombre, marqueterie de laiton, gradins carmin côté adverse et ocre côté joueur, tribune centrale pour le tour et l'action. La partie occupe tout l'écran (menus du site masqués) ; quitter, réglages et journal restent en haut à droite, l'abandon dans le journal. Le décor est une image fixe : seules les actions bougent.

## Architecture

| Élément | Rôle |
|---|---|
| `Game/Effect/GameEffectEngine.cs`, `Models/Game/GameDtos.cs` (`GameCombatEvent`) | Le serveur publie ce qu'il vient de résoudre : type, déclencheur, source, cible, montant, absorbé. Non sauvegardé : une reconnexion ne rejoue rien. Jamais d'identifiant de carte en main ou en pioche. |
| `Services/GameStateProjector.cs`, `Services/GameService.cs` | Transmission avec l'état ; liste vidée entre deux actions du bot. |
| `wwwroot/js/battle.js` | Mise en scène seule : file ordonnée, un canvas de particules, caméra (secousse), visée, sons. Ne décide d'aucune règle et ne bloque pas la saisie. |
| `wwwroot/js/game.js` | Relève les positions, rend l'état, confie les événements à `battle.js`. Une version d'état n'est jouée qu'une fois. |
| `wwwroot/css/game.css`, `css/arena-floor.svg` | Arène, cartes compactes, états, main, adaptations d'écran. |
| `Views/Game/Play.cshtml`, `js/game-card-focus.js` | Outils de partie, dos de la main adverse, inspection avec capacités et états. |
| `js/booster-audio.js` | Réutilisé avec un autre dossier de sons ; les réglages audio restent communs. |
| `Views/Game/Lab.cshtml`, `js/combat-lab.js`, `css/combat-lab.css` | Laboratoire de développement. |

Sécurité : aucune route, autorisation, validation, limite de débit ni configuration HTTPS/proxy modifiée. Seule nouveauté réseau : le champ `events`.

## Catalogue des animations

Pose (levée, chute, impact au sol, plus ample à partir d'un coût de 40) · pioche (retournement depuis la pioche) · attaque au contact (recul, charge, arrêt sur image, retour) en quatre intensités : légère, normale, lourde (≥ 45 % des PV, ≥ 150 dégâts ou mortelle), décisive (leader abattu) · projectile courbe (talents, effets, zone, avec onde) · bouclier qui bloque · destruction (tremblement, éclats, départ vers le cimetière) · carte d'effet présentée au centre avant son action · changement de tour · victoire et défaite. Les PV affichés changent au moment du contact.

## Registre des effets (`EFFECTS` dans `battle.js`)

| Effet | Forme |
|---|---|
| Dégâts | contact ou projectile, étincelles, onde |
| Soin | particules convergentes, chiffre vert |
| Bouclier, Provocation | écu hexagonal |
| Camouflage | fumée |
| Prison | barreaux qui tombent |
| Attaque en plus, multiplicateur, PV et dégâts renforcés | colonne montante |
| Retour à la vie | pilier de lumière |
| KO, lieu détruit | écrasement et secousse |
| Pioche, énergie gagnée/perdue/volée, défausse | trait vers le compteur du joueur |

Les effets passifs ne déclenchent pas d'animation : leurs états restent visibles sur la carte.

## Ressources nouvelles

- `wwwroot/css/arena-floor.svg`, généré pour ce projet.
- 26 sons originaux synthétisés dans `wwwroot/sons/battle/` (1,96 Mo), régénérables avec `python tools/sounds/generate_battle_sounds.py`.

## Combat Lab

En développement : se connecter puis ouvrir `/Game/Lab`. Hors développement la route répond 404 (vérifié par test). Choisir source, cible, événement et montant, puis « Jouer ». « En boucle », « Pause », « Image suivante », vitesse 0,1× pour détailler. Les champs règlent durées, intensité, courbe (`ease`), arc, secousse et particules. « Mémoriser avant » puis « Voir avant » compare deux réglages. « Exporter » donne le JSON à reporter dans `TUNING`. En haut : images/s, pire image, particules, séquences.

## Performances

Un seul canvas, boucle active seulement s'il reste des particules ; plafond 60 / 200 / 480 selon la qualité (Faible, Moyenne, Élevée, Automatique) ; animations abandonnées quand l'onglet est masqué.

| Partie contre le bot, 1440×900 | Avant | Après |
|---|---|---|
| Nœuds DOM | 875 | 913 |
| Ressources chargées | 54 | 84 (dont 26 sons) |
| Mémoire JS | 7 Mo | 12–13 Mo |
| Animations en cours au repos | 0 | 0 après l'entrée (4 relevées pendant) |

Le temps de chargement n'est pas comparable (1,2 s à froid avant, 4,1 s au premier relevé après redémarrage, 0,1 s avec cache). Les images par seconde n'ont pas pu être mesurées : le navigateur de test suspend l'affichage.

## Tests réellement effectués

- `node --test tests/*.test.cjs` : 83 réussis.
- `tests/RegressionChecks` : 352 vérifications backend et 35 marché réussies.
- Navigateur, contre le bot : pose, carte d'effet, zone, attaque ciblée avec provocation et bonus, bouclier, destruction, tours.
- Deux comptes en parallèle : file d'attente, poses, attaque de zone visible des deux côtés, rechargement en cours de partie, abandon, victoire et défaite. Aucune carte de la main adverse dans le DOM.
- Combat Lab : les 30 scénarios joués sans erreur.
- Écrans : 375×812, 768×1024, 1366×768, 1440×900, 1920×1080, 2560×1080.

Défauts trouvés en testant et corrigés : GSAP lu avant son chargement (aucune animation ne jouait), marge du menu latéral, bandeau sombre sur les cartes du terrain, emplacements minuscules sous 1100 px.

## Captures (`captures/`)

`avant-1440.jpg` montre l'ancien plateau ; les autres montrent plateau, inspection, ciblage, effets, destruction, fin de partie, Lab et formats d'écran. Certaines captures d'effets datent d'avant les derniers ajustements de mise en page.

## Limites

- Cartes d'essai aux illustrations factices : le catalogue réel (conteneur `web-tcg-postgres`) n'a pas été touché.
- Rythme, fluidité et mixage sonore non jugés à l'œil et à l'oreille : à essayer sur une vraie fenêtre.
- Non vérifiés en navigateur : mouvements réduits (couvert par le code et un test), 2560×1440, paysage mobile, tactile réel, glisser-déposer, plateau entièrement rempli, déploiement HTTPS/WSS.
- Les 26 sons sont préchargés à l'ouverture de la partie ; à différer si le réseau mobile pose problème.
- Pas de niveau « Ultra » ; le niveau Automatique ne fait que descendre pendant une partie.
