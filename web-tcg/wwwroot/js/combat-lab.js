/* Combat Lab (développement) : rejoue le vrai moteur de mise en scène avec des événements fabriqués ici. Aucun appel serveur de jeu. */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const page = $('gamePage');
    const panel = $('labPanel');
    const lib = window.worldsBattle;
    const battle = lib.create({ page, board: page.querySelector('.lab-board'), anchors: { player: id => $(id === 'foe' ? 'labFoe' : 'labSelf') } });

    if ($('labTargetCard').options.length > 1) $('labTargetCard').selectedIndex = 1;

    function card(selectId, instanceId, health) {
        const option = $(selectId).selectedOptions[0];
        const max = Number(option?.dataset.health) || 300;
        const hp = health ?? max;
        const node = document.createElement('div');
        node.className = 'game-card';
        node.dataset.instanceId = instanceId;
        node.dataset.health = hp;
        node.dataset.maxHealth = max;
        node.dataset.cost = option?.dataset.cost || 0;
        const visual = document.createElement('div');
        visual.className = 'game-card-visual';
        visual.dataset.cardComponent = option?.value;
        const label = document.createElement('span');
        label.className = 'game-card-hp is-healthy';
        label.textContent = `${hp}/${max}`;
        node.append(visual, label);
        window.worldsCardComponents.hydrate(node);
        return node;
    }

    function reset() {
        battle.flush();
        $('labSources').replaceChildren(card('labSourceCard', 'source'));
        $('labTargets').replaceChildren(card('labTargetCard', 'target-1'), card('labTargetCard', 'target-2'), card('labTargetCard', 'target-3'));
        $('labHand').replaceChildren();
    }

    function snapshotPositions() {
        return new Map([...page.querySelectorAll('.game-card')].map(node => [node.dataset.instanceId, {
            node, rect: node.getBoundingClientRect(), onBoard: !node.closest('.game-hand'), self: !!node.closest('.game-self-zone'),
            hp: node.dataset.health, leader: node.dataset.leader === 'true'
        }]));
    }

    function event(type, targetId, extra = {}) {
        return { type, trigger: 2, sourceId: 'source', sourceCardId: Number($('labSourceCard').value), sourceName: $('labSourceCard').selectedOptions[0].textContent, targetId, playerId: 'foe', amount: Number($('labAmount').value) || 0, absorbed: false, ...extra };
    }

    // Même chemin que la partie : on relève les positions, on modifie le plateau, puis on présente.
    function run(change, events = []) {
        const positions = snapshotPositions();
        change?.();
        return battle.present({ events, positions, decks: () => $('labDeck'), graveyards: () => $('labGrave'), handOf: () => $('labHand') }).done;
    }

    function wound(id, amount, lethal) {
        const node = page.querySelector(`[data-instance-id="${id}"]`);
        const hp = lethal ? 0 : Math.max(1, Number(node.dataset.health) - amount);
        node.dataset.health = hp;
        node.querySelector('.game-card-hp').textContent = `${hp}/${node.dataset.maxHealth}`;
        if (lethal) node.remove();
    }

    function play() {
        battle.unlock();
        reset();
        const kind = $('labScenario').value, amount = Number($('labAmount').value) || 0;
        const effect = Number(kind);
        if (effect) {
            const target = effect === 2 || (effect >= 20 && effect <= 22) || (effect >= 30 && effect <= 40) ? 'source' : 'target-1';
            const player = lib.EFFECTS[effect].style === 'player';
            return run(null, [event(effect, player ? null : target)]);
        }
        if (kind === 'turn' || kind === 'foeTurn') return battle.turn(kind === 'turn');
        if (kind === 'victory' || kind === 'defeat') return battle.finale(kind === 'victory');
        if (kind === 'summon') {
            $('labSources').replaceChildren();
            const handCard = card('labSourceCard', 'source');
            $('labHand').replaceChildren(handCard);
            return run(() => $('labSources').appendChild(handCard.cloneNode(true)) && handCard.remove());
        }
        if (kind === 'draw') return run(() => $('labHand').replaceChildren(card('labSourceCard', 'drawn-1'), card('labTargetCard', 'drawn-2')));
        if (kind === 'decision') return run(() => $('labSources').replaceChildren(), [event(1, 'target-1', { trigger: 1 })]);
        if (kind === 'destroy') return run(() => $('labTargets').firstElementChild.remove());
        if (kind === 'area') {
            const ids = ['target-1', 'target-2', 'target-3'];
            return run(() => ids.forEach(id => wound(id, amount)), ids.map(id => event(1, id)));
        }
        if (kind === 'absorbed') return run(null, [event(1, 'target-1', { amount: 0, absorbed: true })]);
        if (kind === 'leader') {
            const leader = $('labTargets').firstElementChild;
            leader.dataset.leader = 'true';
            leader.classList.add('is-leader-ghost');
        }
        const lethal = kind === 'lethal' || kind === 'leader';
        return run(() => wound('target-1', amount, lethal), [event(1, 'target-1')]);
    }

    Object.entries(lib.EFFECTS).filter(([type]) => type !== '1').forEach(([type, spec]) => $('labScenario').add(new Option(`Effet : ${spec.name}`, type)));
    lib.SOUNDS.forEach(name => $('labSound').add(new Option(name, name)));
    $('labSound').addEventListener('change', e => { battle.unlock(); if (e.target.value) battle.sound(e.target.value); });
    $('labPlay').addEventListener('click', play);
    ['labSourceCard', 'labTargetCard'].forEach(id => $(id).addEventListener('change', reset));

    // Boucle : on relance dès que la scène est vide.
    let calm = 0;
    setInterval(() => {
        const stats = battle.stats();
        calm = !stats.queued && !stats.timelines && !stats.particles ? calm + 1 : 0;
        if ($('labLoop').checked && !paused && calm >= 3) { calm = 0; play(); }
    }, 250);

    let paused = false;
    function pause(value) {
        paused = value;
        battle.settings.freeze = value;
        window.gsap?.globalTimeline.paused(value);
        $('labPause').setAttribute('aria-pressed', String(value));
    }
    $('labPause').addEventListener('click', () => pause(!paused));
    $('labStep').addEventListener('click', () => {
        if (!paused) pause(true);
        const timeline = window.gsap?.globalTimeline;
        if (timeline) timeline.time(timeline.time() + 1 / 60);
        battle.settings.step = 1 / 60;
    });

    panel.querySelectorAll('[data-lab]').forEach(input => {
        const name = input.dataset.lab;
        if (input.type === 'checkbox') input.checked = !!battle.settings[name]; else input.value = battle.settings[name];
        input.addEventListener('change', () => battle.set(name, input.type === 'checkbox' ? input.checked : name === 'quality' ? input.value : Number(input.value)));
    });
    battle.audio?.bindControls(panel);

    // Réglages du moteur, modifiés en direct.
    function field(host, object, key) {
        const label = document.createElement('label');
        label.textContent = key;
        const input = document.createElement('input');
        input.type = typeof object[key] === 'number' ? 'number' : 'text';
        input.step = '0.01';
        input.value = object[key];
        input.addEventListener('change', () => { object[key] = input.type === 'number' ? Number(input.value) : input.value; });
        label.appendChild(input);
        host.appendChild(label);
    }
    function fields() {
        const tier = lib.TUNING[$('labTier').value];
        $('labTierFields').replaceChildren();
        $('labCommonFields').replaceChildren();
        ['windup', 'dash', 'hold', 'back', 'sparks', 'shake', 'size'].forEach(key => field($('labTierFields'), tier, key));
        ['projectile', 'effect', 'play', 'destroy', 'draw', 'showcase', 'ease', 'arc'].forEach(key => field($('labCommonFields'), lib.TUNING, key));
    }
    $('labTier').addEventListener('change', fields);
    fields();

    // Avant / après : « avant » est une copie mémorisée, échangée avec les réglages courants.
    let before = null, after = null;
    const copy = () => JSON.parse(JSON.stringify(lib.TUNING));
    const load = values => { Object.entries(values).forEach(([key, value]) => { if (typeof value === 'object') Object.assign(lib.TUNING[key], value); else lib.TUNING[key] = value; }); fields(); };
    $('labSnapshot').addEventListener('click', () => { before = copy(); after = null; $('labCompare').disabled = false; $('labCompare').setAttribute('aria-pressed', 'false'); });
    $('labCompare').addEventListener('click', () => {
        if (after) { load(after); after = null; }
        else { after = copy(); load(before); }
        $('labCompare').setAttribute('aria-pressed', String(!!after));
        play();
    });
    $('labExport').addEventListener('click', () => {
        $('labOutput').value = JSON.stringify(lib.TUNING, null, 2);
        navigator.clipboard?.writeText($('labOutput').value).catch(() => {});
    });
    panel.addEventListener('submit', e => e.preventDefault());

    // Mesures : images par seconde, pire image de la seconde, charge de la scène.
    let frames = 0, worst = 0, last = performance.now(), since = last;
    requestAnimationFrame(function measure(now) {
        frames++;
        worst = Math.max(worst, now - last);
        last = now;
        if (now - since >= 1000) {
            const stats = battle.stats();
            $('labMeter').textContent = `${Math.round(frames * 1000 / (now - since))} i/s, pire image ${Math.round(worst)} ms, ${stats.particles} particules, ${stats.timelines} séquences, qualité ${stats.quality}`;
            frames = 0; worst = 0; since = now;
        }
        requestAnimationFrame(measure);
    });

    reset();
})();
