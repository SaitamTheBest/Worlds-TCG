/* Règles de présentation de l'ouverture, sans DOM : testables avec node.
   Rien ici ne tire ni ne modifie de carte : le tirage est fait par le serveur avant l'affichage. */
(function (root) {
    'use strict';

    // Les huit raretés de BoosterRarity, de la plus discrète à la plus spectaculaire.
    // hold : attente avant retournement (s). glow : intensité du halo. particles : nombre.
    const RARITIES = {
        COMMON: { label: 'Commune', rank: 1, color: '#d9d5c8', sound: 'reveal-common', hold: 0, glow: 0, particles: 0, effect: null },
        RARE: { label: 'Rare', rank: 2, color: '#6fb6ff', sound: 'reveal-rare', hold: 0, glow: .35, particles: 0, effect: null },
        LEADER: { label: 'Leader', rank: 3, color: '#e8c15a', sound: 'reveal-leader', hold: .2, glow: .5, particles: 14, effect: 'mote' },
        SUPER_RARE: { label: 'Super rare', rank: 4, color: '#b79bff', sound: 'reveal-super-rare', hold: .3, glow: .6, particles: 20, effect: 'mote' },
        ULTRA_RARE: { label: 'Ultra rare', rank: 5, color: '#ffc94a', sound: 'reveal-ultra-rare', hold: .5, glow: .75, particles: 46, effect: 'mote' },
        ALTERNATE_ART: { label: 'Art alternatif', rank: 6, color: '#6ff2e0', sound: 'reveal-alternate-art', hold: .55, glow: .75, particles: 34, effect: 'prism' },
        FULL_ART: { label: 'Full art', rank: 7, color: '#ff9ecb', sound: 'reveal-full-art', hold: .7, glow: .85, particles: 60, effect: 'prism' },
        SECRET: { label: 'Secrète', rank: 8, color: '#ffe08a', sound: 'reveal-secret', hold: .95, glow: 1, particles: 90, effect: 'flake' }
    };

    const compact = value => String(value || '').toUpperCase().replace(/[_\- ]/g, '');
    const BY_NAME = Object.fromEntries(Object.keys(RARITIES).map(key => [compact(key), key]));
    BY_NAME.GOLD = 'SECRET';

    // Une variante d'illustration prime sur la rareté du tirage, sauf pour une secrète.
    function rarityKey(rarity, artType) {
        const base = BY_NAME[compact(rarity)] || 'COMMON';
        if (base === 'SECRET') return base;
        const art = compact(artType);
        if (art === 'FULLART') return 'FULL_ART';
        if (art === 'ALTERNATEART') return 'ALTERNATE_ART';
        return base;
    }

    // Déchirure : l'emballage résiste jusqu'à RESISTANCE, cède, puis suit le doigt. Il ne se recolle jamais.
    const RESISTANCE = .09, COMPLETE_AT = .86;

    function tearStep(progress, base, travel) {
        const raw = Math.max(0, Math.min(1, base + travel));
        if (progress === 0 && raw < RESISTANCE) return { progress: 0, tension: raw / RESISTANCE, broke: false, complete: false };
        const next = Math.max(progress, raw);
        return { progress: next, tension: 0, broke: progress === 0 && next > 0, complete: next >= COMPLETE_AT };
    }

    /* ---------- Mise en scène : toujours déduite des cartes réellement obtenues ---------- */

    // standard < intermediate < alt < fullart < secret : l'ordre des raretés du serveur.
    function sequenceFor(key) {
        if (key === 'SECRET') return 'secret';
        if (key === 'FULL_ART') return 'fullart';
        if (key === 'ALTERNATE_ART') return 'alt';
        return (RARITIES[key]?.rank ?? 1) >= 3 ? 'intermediate' : 'standard';
    }

    // Couleurs de l'invocation, choisies par la meilleure carte présente : jamais un faux indice.
    const SUMMONS = {
        standard: ['#6f9cff', '#d6ecff'],
        intermediate: ['#a56bff', '#ffd27a'],
        alt: ['#2fe6c8', '#8f7bff'],
        fullart: ['#ff6fb5', '#79e8ff'],
        secret: ['#ffb82e', '#fff0b8']
    };

    function bestKey(keys) {
        return keys.reduce((best, key) => (RARITIES[key].rank > RARITIES[best].rank ? key : best), 'COMMON');
    }

    function summonFor(keys) {
        const tier = sequenceFor(bestKey(keys));
        return { tier, colors: SUMMONS[tier] };
    }

    // sealed -> opening -> reveal -> summary. skip() mène à summary depuis n'importe où, une seule fois.
    function createFlow(total) {
        let phase = 'sealed', revealed = 0;
        return {
            total,
            get phase() { return phase; },
            get revealed() { return revealed; },
            open() { if (phase !== 'sealed') return false; phase = 'opening'; return true; },
            ready() { if (phase !== 'opening') return false; phase = 'reveal'; return true; },
            // Rend l'index de la carte à retourner, ou null s'il n'y en a plus.
            reveal() { return phase === 'reveal' && revealed < total ? revealed++ : null; },
            finish() { if (phase === 'summary') return false; phase = 'summary'; revealed = total; return true; }
        };
    }

    const api = { sequenceFor, summonFor, SUMMONS, RARITIES, rarityKey, tearStep, createFlow, RESISTANCE, COMPLETE_AT };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.worldsBooster = api;
})(typeof window !== 'undefined' ? window : globalThis);
