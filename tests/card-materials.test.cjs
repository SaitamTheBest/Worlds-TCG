const test = require('node:test');
const assert = require('node:assert');
const materials = require('../web-tcg/wwwroot/js/card-materials.js');

test('chaque variante et rareté reçoit son matériau', () => {
    const of = (type, art, rarity, back = false) => materials.materialFor({ back, type, art, rarity });
    assert.equal(of('other', 'normal', ''), 'gloss');
    assert.equal(of('other', 'normal', 'rare'), 'reverse');
    assert.equal(of('other', 'normal', 'sr'), 'holo');
    assert.equal(of('other', 'normal', 'ur'), 'prism');
    assert.equal(of('leader', 'normal', ''), 'leader');
    assert.equal(of('other', 'altart', 'rare'), 'alt');
    assert.equal(of('other', 'fullart', 'ur'), 'fullart');
    assert.equal(of('secret', 'fullart', 'ur'), 'gold');
    assert.equal(of('other', 'normal', '', true), 'back');
});

test('la configuration reste cohérente avec le shader et le laboratoire', () => {
    for (const id of Object.keys(materials.MATERIALS)) {
        const config = materials.resolve(id);
        assert.ok(materials.PATTERNS.includes(config.pattern), id);
        for (const [key, , min, max] of materials.PARAMS) assert.ok(config[key] >= min && config[key] <= max, `${id}.${key}`);
    }
    assert.equal(materials.resolve('inconnu').id, 'gloss');
});

test('un réglage de carte prime sur celui de son extension', () => {
    materials.SET_OVERRIDES.T01 = { params: { foilIntensity: 1.8, metallic: .1 } };
    materials.CARD_OVERRIDES['T01-2'] = { params: { foilIntensity: .2 }, masks: { holo: '/m.png' } };
    const config = materials.resolve('holo', { setCode: 'T01', cardCode: 'T01-2' });
    assert.deepEqual([config.foilIntensity, config.metallic, config.masks.holo], [.2, .1, '/m.png']);
    delete materials.SET_OVERRIDES.T01;
    delete materials.CARD_OVERRIDES['T01-2'];
});

test('le contexte d’affichage décide du niveau de rendu', () => {
    const inside = selector => ({ closest: list => list.includes(selector) ? {} : null });
    assert.equal(materials.modeOf(inside('.bo-card')), 'cinematic');
    assert.equal(materials.modeOf(inside('[data-fx-auto]')), 'inspection');
    assert.equal(materials.modeOf(inside('[data-card-mode="gameplay"]')), 'gameplay');
    assert.equal(materials.modeOf({ closest: () => null }), 'rest');
});
