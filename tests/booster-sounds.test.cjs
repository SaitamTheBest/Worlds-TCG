const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = (...parts) => path.join(__dirname, '../web-tcg/wwwroot', ...parts);
const logic = require(web('js', 'booster-logic.js'));

test('raretés : les huit raretés du serveur sont reconnues, la variante prime, Leader n’est pas commune', () => {
    const names = ['Common', 'Rare', 'Leader', 'SuperRare', 'UltraRare', 'AlternateArt', 'FullArt', 'Secret'];
    assert.equal(new Set(names.map(name => logic.rarityKey(name, 'Normal'))).size, 8);
    assert.equal(logic.rarityKey('Leader', 'Normal'), 'LEADER');
    assert.equal(logic.rarityKey('Rare', 'FullArt'), 'FULL_ART');
    assert.equal(logic.rarityKey('SuperRare', 'AlternateArt'), 'ALTERNATE_ART');
    assert.equal(logic.rarityKey('Secret', 'FullArt'), 'SECRET');
    assert.equal(logic.rarityKey('inconnue', ''), 'COMMON');
});

test('mise en scène : l’invocation suit la meilleure carte présente, sans faux indice', () => {
    assert.deepEqual(['COMMON', 'ULTRA_RARE', 'ALTERNATE_ART', 'FULL_ART', 'SECRET'].map(logic.sequenceFor),
        ['standard', 'intermediate', 'alt', 'fullart', 'secret']);
    assert.equal(logic.summonFor(['COMMON', 'COMMON']).tier, 'standard');
    assert.equal(logic.summonFor(['COMMON', 'ALTERNATE_ART', 'RARE']).tier, 'alt');
    assert.equal(logic.summonFor(['ALTERNATE_ART', 'FULL_ART']).tier, 'fullart');
    assert.deepEqual(logic.summonFor(['SECRET', 'FULL_ART']).colors, logic.SUMMONS.secret);
});

test('déchirure : résiste, cède, suit le geste, ne se recolle jamais', () => {
    assert.deepEqual(logic.tearStep(0, 0, .04).progress, 0);
    assert.ok(logic.tearStep(0, 0, .04).tension > 0);
    const broke = logic.tearStep(0, 0, .12);
    assert.equal(broke.broke, true);
    assert.equal(broke.progress, .12);
    assert.equal(logic.tearStep(.5, .5, -.4).progress, .5, 'revenir en arrière ne referme pas');
    assert.equal(logic.tearStep(.5, .5, .2).progress, .7, 'reprise depuis le point atteint');
    assert.equal(logic.tearStep(.5, .5, .4).complete, true);
});

test('déroulement : double ouverture ignorée, une carte à la fois, passer une seule fois', () => {
    const flow = logic.createFlow(3);
    assert.equal(flow.reveal(), null);
    assert.equal(flow.open(), true);
    assert.equal(flow.open(), false);
    assert.equal(flow.ready(), true);
    assert.deepEqual([flow.reveal(), flow.reveal(), flow.reveal(), flow.reveal()], [0, 1, 2, null]);
    assert.equal(flow.finish(), true);
    assert.equal(flow.finish(), false);
    const skipped = logic.createFlow(5);
    assert.equal(skipped.finish(), true);
    assert.equal(skipped.open(), false);
    assert.equal(skipped.revealed, 5);
});

function setup({ stored = {}, unsupported = false } = {}) {
    const started = [], contexts = [], saved = { ...stored };
    const param = () => ({ value: 0, setTargetAtTime(value) { this.value = value; } });
    const node = () => ({ connect() { }, gain: param(), pan: param() });
    class Context {
        constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = node(); contexts.push(this); }
        async resume() { this.state = 'running'; }
        async suspend() { this.state = 'suspended'; }
        async close() { this.state = 'closed'; }
        async decodeAudioData() { return { duration: 1 }; }
        createGain() { return node(); }
        createStereoPanner() { return node(); }
        createDynamicsCompressor() { return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }; }
        createBufferSource() {
            const source = { ...node(), playbackRate: param(), start() { started.push(source); }, stop() { source.stopped = true; } };
            return source;
        }
    }
    const window = {
        localStorage: { getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; } },
        fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })
    };
    if (!unsupported) window.AudioContext = Context;
    vm.runInNewContext(fs.readFileSync(web('js', 'booster-audio.js'), 'utf8'), { window });
    return { audio: window.worldsBoosterAudio.create(), started, saved, contexts };
}

test('audio : chaque son déclaré existe sur le disque, au format WAV', () => {
    const { audio } = setup();
    for (const name of [...audio.files, 'ambience']) {
        const header = fs.readFileSync(web('sons', 'booster', `${name}.wav`)).subarray(0, 12).toString('latin1');
        assert.match(header, /^RIFF....WAVE$/s, name);
    }
    for (const profile of Object.values(logic.RARITIES)) assert.ok(audio.files.includes(profile.sound), profile.sound);
});

test('audio : préchargement, superposition limitée, arrêt général', async () => {
    const app = setup();
    await app.audio.preload();
    app.audio.unlock();
    for (let i = 0; i < 6; i++) { app.contexts[0].currentTime = i; app.audio.play('reveal-rare'); }
    assert.equal(app.started.length, 6);
    assert.equal(app.started.filter(source => !source.stopped).length, 3, 'trois voix au plus par son');
    app.audio.stopAll();
    assert.ok(app.started.every(source => source.stopped));
    app.audio.dispose();
    assert.equal(app.contexts[0].state, 'closed');
});

test('audio : ancienne préférence muette conservée, effets désactivables, volume borné et mémorisé', async () => {
    const app = setup({ stored: { 'worlds-booster-muted': 'true' } });
    await app.audio.preload();
    assert.equal(app.audio.play('ui-click'), null);
    app.audio.set('muted', false);
    app.audio.play('ui-click');
    assert.equal(app.started.length, 1);
    app.audio.set('sfx', false);
    assert.ok(app.started[0].stopped);
    assert.equal(app.audio.play('ui-click'), null);
    app.audio.set('volume', 4);
    assert.equal(app.audio.settings.volume, 1);
    assert.equal(JSON.parse(app.saved['worlds-booster-audio']).sfx, false);
});

test('audio : sans Web Audio tout reste silencieux sans erreur', async () => {
    const app = setup({ unsupported: true });
    await app.audio.preload();
    assert.doesNotThrow(() => { app.audio.unlock(); app.audio.play('tear-start'); app.audio.loop('tear-loop').set(1); app.audio.stopAll(); app.audio.dispose(); });
});
