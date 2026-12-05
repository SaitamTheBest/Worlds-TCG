/* Configuration centrale des matériaux de carte. Aucune règle de jeu ici : seulement de l'apparence,
   choisie à partir du type, de la variante et de la rareté déjà portés par la carte. */
(function (root) {
    'use strict';

    // L'ordre fait foi : il donne l'index du motif dans le shader.
    const PATTERNS = ['aucun', 'reverse', 'cosmos', 'prismes', 'gravure', 'soie', 'or', 'guilloche',
        'mosaique', 'brosse', 'cristaux', 'trame', 'ondes'];

    // Réglages exposés au laboratoire : [nom, libellé, min, max].
    const PARAMS = [
        ['foilIntensity', 'Intensité holographique', 0, 2],
        ['specularIntensity', 'Intensité des reflets', 0, 2],
        ['reflectionSharpness', 'Netteté des reflets', 0, 1],
        ['metallic', 'Métal', 0, 1],
        ['roughness', 'Rugosité', 0, 1],
        ['iridescenceIntensity', 'Irisation', 0, 1],
        ['chromaticShift', 'Dispersion chromatique', 0, 2],
        ['textureIntensity', 'Microtexture', 0, 2],
        ['embossDepth', 'Profondeur du relief', 0, 2],
        ['contour', 'Reflets sur les contours', 0, 2],
        ['patternScale', 'Taille du motif', .4, 2.5],
        ['tiltIntensity', 'Inclinaison (degrés)', 0, 24],
        ['animationSpeed', 'Vitesse de la lumière', 0, 2]
    ];

    const BASE = {
        pattern: 'aucun', foilIntensity: .5, specularIntensity: .5, reflectionSharpness: .5, metallic: .2,
        roughness: .5, iridescenceIntensity: 0, chromaticShift: .2, textureIntensity: .3, embossDepth: .2,
        contour: 0, patternScale: 1, tiltIntensity: 12, animationSpeed: 1, lightDirection: [.7, .7],
        tint: '#dfe8f2',
        // Part du foil par zone : illustration, bordure, fond, textes.
        zones: { art: .5, frame: .6, body: .5, text: .2 }
    };

    const MATERIALS = {
        // Vernis seul : la carte attrape la lumière sans aucune couleur ajoutée.
        gloss: {
            label: 'Vernis', foilIntensity: .22, specularIntensity: .55, reflectionSharpness: .35, roughness: .55,
            textureIntensity: .15, embossDepth: .1, tiltIntensity: 9, zones: { art: 1, frame: 1, body: .7, text: .3 }
        },
        // Finition Reverse : tout est métallisé et gravé de symboles, sauf la fenêtre d'illustration.
        reverse: {
            label: 'Reverse Holo', pattern: 'reverse', foilIntensity: 1.35, specularIntensity: 1, reflectionSharpness: .55,
            metallic: .85, roughness: .38, iridescenceIntensity: .75, chromaticShift: .7, textureIntensity: .8,
            embossDepth: .7, tint: '#cfdcee', zones: { art: .04, frame: 1, body: 1, text: .22 }
        },
        // Holo rare : l'inverse, seule l'illustration est holographique.
        holo: {
            label: 'Holo Rare', pattern: 'cosmos', foilIntensity: 1.25, specularIntensity: .9, reflectionSharpness: .55,
            metallic: .55, roughness: .35, iridescenceIntensity: .7, chromaticShift: .6, textureIntensity: .75,
            embossDepth: .25, zones: { art: .65, frame: .7, body: .08, text: .12 }
        },
        prism: {
            label: 'Prismatique', pattern: 'prismes', foilIntensity: 1.25, specularIntensity: 1.1, reflectionSharpness: .7,
            metallic: .75, roughness: .28, iridescenceIntensity: .85, chromaticShift: 1, textureIntensity: 1,
            embossDepth: .55, contour: .4, tint: '#ffe7a8', tiltIntensity: 14, zones: { art: .45, frame: 1, body: .6, text: .18 }
        },
        leader: {
            label: 'Leader métal', pattern: 'brosse', foilIntensity: .9, specularIntensity: 1.1, reflectionSharpness: .6,
            metallic: 1, roughness: .4, iridescenceIntensity: .12, chromaticShift: .25, textureIntensity: .6,
            embossDepth: .6, contour: .5, tint: '#ffd36a', zones: { art: .35, frame: 1, body: .75, text: .18 }
        },
        // Art alternatif : métal gravé de lignes fines qui épousent les contours de l'illustration.
        alt: {
            label: 'Parallel gravée', pattern: 'gravure', foilIntensity: 1.3, specularIntensity: 1.1, reflectionSharpness: .75,
            metallic: .95, roughness: .22, iridescenceIntensity: .42, chromaticShift: .55, textureIntensity: .85,
            embossDepth: .95, contour: 1.5, tiltIntensity: 15, tint: '#e8f1ff', zones: { art: .35, frame: 1, body: 1, text: .2 }
        },
        // Full art : voile irisé à trame soyeuse qui traverse toute l'illustration.
        fullart: {
            label: 'Illustration irisée', pattern: 'soie', foilIntensity: 1.2, specularIntensity: .95, reflectionSharpness: .35,
            metallic: .3, roughness: .45, iridescenceIntensity: .65, chromaticShift: .7, textureIntensity: .9,
            embossDepth: .55, contour: .9, tiltIntensity: 16, animationSpeed: .8, tint: '#ffe3f4',
            zones: { art: .5, frame: 1, body: 1, text: .18 }
        },
        // Secrète : or massif gravé, presque sans autre couleur.
        gold: {
            label: 'Or gravé', pattern: 'or', foilIntensity: 1.1, specularIntensity: 1.05, reflectionSharpness: .72,
            metallic: 1, roughness: .24, iridescenceIntensity: .16, chromaticShift: .3, textureIntensity: 1.1,
            embossDepth: 1.5, contour: 1.1, tiltIntensity: 15, tint: '#ffc94d', zones: { art: .45, frame: 1, body: 1, text: .22 }
        },
        // Dos des cartes : mat, seule une lumière douce passe dessus.
        back: {
            label: 'Dos satiné', blend: 'screen', foilIntensity: .12, specularIntensity: .3, reflectionSharpness: .2,
            metallic: 0, roughness: .8, iridescenceIntensity: 0, chromaticShift: 0, textureIntensity: 0,
            embossDepth: 0, tiltIntensity: 10, tint: '#ffffff', zones: { art: 1, frame: 1, body: 1, text: .3 }
        }
    };

    // Adoucissement général : mêmes finitions, en plus fin et plus discret sur une carte.
    const SOFT = {
        foilIntensity: .65, specularIntensity: .65, iridescenceIntensity: .8, textureIntensity: .6,
        embossDepth: .6, contour: .6, patternScale: .65, tiltIntensity: .7
    };
    for (const material of Object.values(MATERIALS)) {
        for (const [key, factor] of Object.entries(SOFT)) material[key] = (material[key] ?? BASE[key]) * factor;
    }

    // Ajustements propres à une extension (« P01 ») ou à une carte (« P01-12 »). Exemple :
    // 'P01-12': { params: { foilIntensity: 1.6 }, masks: { holo: '/uploads/masks/p01-12-holo.png' } }
    // Masques en niveaux de gris : holo, metal, gloss, texture, relief, border.
    const SET_OVERRIDES = {};
    const CARD_OVERRIDES = {};

    function materialFor({ back, type, art, rarity }) {
        if (back) return 'back';
        if (type === 'secret') return 'gold';
        if (art === 'fullart') return 'fullart';
        if (art === 'altart') return 'alt';
        if (rarity === 'ur') return 'prism';
        if (rarity === 'sr') return 'holo';
        if (type === 'leader') return 'leader';
        if (rarity === 'rare') return 'reverse';
        return 'gloss';
    }

    // Contexte d'affichage : le moteur n'allume le rendu avancé que là où il a un sens.
    //   rest      : aucun canevas au repos (film CSS), WebGL seulement au survol
    //   gameplay  : jamais de WebGL, le plateau reste lisible
    //   inspection: carte présentée en continu
    //   cinematic : révélation ; la carte reste dessinée entre deux animations
    const CONTEXTS = [
        ['cinematic', '[data-card-mode="cinematic"], .bo-card'],
        ['inspection', '[data-card-mode="inspection"], [data-fx-auto], .card-detail-component'],
        ['gameplay', '[data-card-mode="gameplay"]']
    ];
    // Part des effets selon le contexte : au survol l'illustration reste devant.
    const GAIN = { rest: .65, inspection: .85, cinematic: 1 };
    const modeOf = element => CONTEXTS.find(([, selector]) => element.closest(selector))?.[0] || 'rest';

    function resolve(name, { setCode, cardCode } = {}) {
        const id = MATERIALS[name] ? name : 'gloss';
        const set = SET_OVERRIDES[setCode] || {}, card = CARD_OVERRIDES[cardCode] || {};
        return {
            ...BASE, ...MATERIALS[id], ...set.params, ...card.params, id,
            masks: { ...set.masks, ...card.masks }
        };
    }

    // Carte rendue par le composant Card (recto ou dos) vers sa description.
    function describe(element) {
        const has = name => element.classList.contains(name);
        const back = has('tcg-card-back');
        const cardCode = element.querySelector('.tcg-card-number')?.textContent.trim() || '';
        return {
            back,
            type: has('tcg-card-secret') ? 'secret' : has('tcg-card-leader') ? 'leader' : 'other',
            art: has('tcg-card-fullart') ? 'fullart' : has('tcg-card-altart') ? 'altart' : 'normal',
            rarity: has('tcg-card-ur') ? 'ur' : has('tcg-card-sr') ? 'sr' : has('tcg-card-rare') ? 'rare' : '',
            cardCode,
            setCode: cardCode.includes('-') ? cardCode.split('-')[0] : ''
        };
    }

    const api = { PATTERNS, PARAMS, MATERIALS, BASE, SET_OVERRIDES, CARD_OVERRIDES, CONTEXTS, GAIN, modeOf, materialFor, resolve, describe };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.worldsCardMaterials = api;
})(typeof window !== 'undefined' ? window : globalThis);
