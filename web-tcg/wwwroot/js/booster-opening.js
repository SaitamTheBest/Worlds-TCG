/* Mise en scène de l'ouverture. Les cartes sont déjà tirées et attribuées par le serveur :
   aucune animation, aucun saut d'animation n'appelle le serveur. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const root = document.querySelector('.booster-opening');
    const gsap = window.gsap;
    if (!root) return;

    const one = selector => root.querySelector(selector);

    function redirectIfOpeningExpired() {
        const openedAt = Date.parse(root.dataset.openedAt || '');
        const seconds = Number(root.dataset.expiresAfterSeconds || '60');
        // 0 : prévisualisation de développement, sans achat à protéger.
        if (!Number.isFinite(openedAt) || !Number.isFinite(seconds) || seconds <= 0) return false;
        if (Date.now() < openedAt + seconds * 1000) return false;
        window.location.replace(root.dataset.expiredUrl || '/Booster');
        return true;
    }

    if (redirectIfOpeningExpired()) return;
    window.addEventListener('pageshow', redirectIfOpeningExpired);

    const stage = one('.bo-stage'), rig = one('.bo-rig'), deck = one('.bo-deck');
    const front = one('.bo-pack-front'), back = one('.bo-pack-back');
    const tray = one('.bo-tray'), summary = one('.bo-summary'), grid = one('.bo-grid');
    const hint = one('.bo-hint'), caption = one('.bo-caption'), progressLabel = one('#revealed-count');
    const primary = one('#bo-primary'), skipButton = one('#skip-opening'), actions = one('.bo-actions');
    const quickToggle = one('#bo-quick'), detail = one('.bo-detail');
    const cards = [...root.querySelectorAll('.bo-card')];

    // Sans GSAP : le tirage est montré tel quel, rien n'est perdu.
    if (!gsap || !window.worldsBooster || !cards.length) {
        root.classList.add('is-static');
        return;
    }

    const { RARITIES, rarityKey, tearStep, createFlow, sequenceFor, summonFor } = window.worldsBooster;
    const packKit = window.worldsBoosterPack;
    const audio = window.worldsBoosterAudio.create({ baseUrl: root.dataset.soundBaseUrl });
    const fx = window.worldsBoosterFx.create(one('.bo-fx'));
    const forced = 'preview' in root.dataset && new window.URLSearchParams(window.location.search).has('reduced');
    if (forced) document.documentElement.dataset.fxReduced = 'true';
    const reduced = forced || (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false);
    const vfx = window.worldsBoosterVfx.create(reduced ? null : one('.bo-gl'), gsap);
    root.classList.toggle('has-gl', vfx.supported);
    const flow = createFlow(cards.length);
    const running = new Set();
    let pack = null, drag = null, tearLoop = null, current = null, step = null, lift = { v: 0 };
    // sequence : la mise en scène longue en cours, que le joueur peut terminer d'un appui.
    let sequence = null, silent = false;

    audio.bindControls(one('.bo-sound'));
    audio.preload();

    let quick = false;
    try { quick = window.localStorage.getItem('worlds-booster-quick') === 'true'; } catch { /* facultatif */ }
    if (quickToggle) {
        quickToggle.checked = quick;
        quickToggle.addEventListener('change', () => {
            quick = quickToggle.checked;
            try { window.localStorage.setItem('worlds-booster-quick', String(quick)); } catch { /* ignore */ }
            audio.unlock();
            audio.play('ui-click');
        });
    }

    /* ---------- Utilitaires ---------- */

    // Les sons sont posés sur les timelines ; une séquence passée ne les rejoue pas.
    const sfx = (name, options) => { if (!silent) audio.play(name, options); };

    function timeline(vars = {}) {
        const done = vars.onComplete;
        const tl = gsap.timeline({ ...vars, onComplete: () => { running.delete(tl); done?.(); } });
        running.add(tl);
        return tl;
    }

    function killTimelines() {
        running.forEach(tl => tl.kill());
        running.clear();
    }

    const info = card => {
        const key = rarityKey(card.dataset.rarity, card.dataset.artType);
        return { key, profile: RARITIES[key], isNew: card.dataset.new === 'true' };
    };

    const say = text => { if (hint) hint.textContent = text; };

    // Le paquet de cartes s'approche autant que la scène le permet (place gardée pour la légende et les cartes rangées).
    function zoom() {
        const value = Math.max(1, Math.min(1.3, (stage.clientHeight - (window.innerWidth < 900 ? 230 : 150)) / cards[0].offsetHeight || 1,
            (stage.clientWidth - 40) / cards[0].offsetWidth || 1));
        stage.style.setProperty('--zoom', value.toFixed(3));
        return value;
    }

    function pointOf(node) {
        const a = node.getBoundingClientRect(), b = stage.getBoundingClientRect();
        return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2, width: a.width, height: a.height };
    }

    function setPrimary(label, disabled = false) {
        if (!primary) return;
        primary.hidden = !label;
        primary.disabled = disabled;
        if (label) primary.textContent = label;
    }

    // Déplace une carte réelle vers un autre emplacement et anime le trajet (aucune apparition sèche).
    function move(card, parent, { duration = .55, delay = 0, instant = false } = {}) {
        const from = card.getBoundingClientRect();
        gsap.set(card, { clearProps: 'all' });
        parent.appendChild(card);
        const to = card.getBoundingClientRect();
        if (instant || reduced || !to.width) return null;
        const tl = timeline({ delay });
        tl.fromTo(card,
            { x: from.left + from.width / 2 - to.left - to.width / 2, y: from.top + from.height / 2 - to.top - to.height / 2, scale: from.width / to.width, zIndex: 30 },
            { x: 0, y: 0, scale: 1, duration, ease: 'expo.out', clearProps: 'transform,zIndex' });
        return tl;
    }

    function showFace(card) {
        card.classList.remove('is-face-down');
    }

    function showCaption(card) {
        if (!caption) return;
        if (!card) { caption.classList.remove('is-visible'); return; }
        const { profile, isNew } = info(card);
        caption.querySelector('strong').textContent = profile.label;
        caption.querySelector('span').textContent = isNew ? 'Nouvelle carte' : 'Déjà dans votre collection';
        caption.style.setProperty('--rarity', profile.color);
        caption.classList.toggle('is-new', isNew);
        caption.classList.add('is-visible');
    }

    function updateProgress() {
        if (progressLabel) progressLabel.textContent = flow.revealed;
    }

    // Matière vivante : seules la carte jouée (ou la prochaine à jouer) sont rendues en continu.
    function material(card, side, on, options) {
        const face = card?.querySelector(side === 'back' ? '.bo-face-back' : '.bo-face-front');
        if (face) window.worldsCardFx?.live(face, on, options);
    }

    /* ---------- Emballage ---------- */

    async function buildPack() {
        const data = await packKit.inspect(root.dataset.image);
        const spec = { ...data, name: root.dataset.name, code: root.dataset.code };
        if (data.accent) root.style.setProperty('--accent', data.accent);
        back.replaceChildren(packKit.face(spec));
        front.replaceChildren();
        pack = packKit.tearable(front, spec);
        root.classList.add('is-ready');
        if (flow.phase === 'summary') return;

        if (!reduced) {
            timeline()
                .from(rig, { y: 36, rotationY: -28, scale: .92, duration: .9, ease: 'expo.out' })
                .from(rig, { opacity: 0, duration: .25 }, 0);
        }
    }

    function setTear(progress) {
        pack.render(progress, lift.v);
    }

    function tension(amount) {
        gsap.set(front, { skewX: pack.direction * amount * 2.4, scaleX: 1 + amount * .018, scaleY: 1 - amount * .008 });
    }

    function relax() {
        gsap.to(front, { skewX: 0, scaleX: 1, scaleY: 1, duration: .5, ease: 'elastic.out(1, .45)' });
    }

    // Le son de déchirure suit la vitesse réelle : immobile, il se tait.
    const quiet = gsap.delayedCall(.1, () => tearLoop?.set(0)).pause();
    let lastProgress = 0, lastTime = 0, nextTick = 0;

    function tearSound(progress) {
        const now = window.performance.now();
        const speed = (progress - lastProgress) / Math.max(.016, (now - lastTime) / 1000);
        lastProgress = progress;
        lastTime = now;
        if (speed <= 0) return;
        tearLoop?.set(Math.min(1, .25 + speed * .9), .88 + Math.min(.35, speed * .18));
        quiet.restart(true);
        if (progress >= nextTick) {
            nextTick = progress + .07;
            audio.play('tear-tick', { pan: (pack.frontPoint().x / front.clientWidth - .5) * .8, gain: .8 });
            const rect = pointOf(front);
            fx.emit('shard', {
                x: rect.x - rect.width / 2 + pack.frontPoint().x, y: rect.y - rect.height / 2 + pack.frontPoint().y,
                count: 3, color: '#e9edf2'
            });
        }
    }

    function breakSeal() {
        if (!flow.open()) return false;
        rig.classList.add('is-torn');
        audio.play('tear-start');
        tearLoop = audio.loop('tear-loop');
        setPrimary('Ouverture…', true);
        say('Continuez jusqu’au bout.');
        gsap.fromTo(back, { y: 0 }, { y: 7, duration: .07, yoyo: true, repeat: 1 });
        return true;
    }

    function endDrag() {
        if (!drag) return;
        drag = null;
        root.classList.remove('is-dragging');
        tearLoop?.set(0);
        if (pack.progress === 0) relax();
        // La déchirure reste ; seul le rabat retombe un peu.
        else {
            gsap.to(lift, { v: 0, duration: .5, ease: 'back.out(2)', onUpdate: () => setTear(pack.progress) });
            // Geste interrompu : il peut reprendre à la main ou être terminé au bouton.
            setPrimary('Terminer l’ouverture');
        }
    }

    front.addEventListener('pointerdown', event => {
        if (!pack || reduced || quick || event.button > 0) return;
        if (flow.phase !== 'sealed' && !(flow.phase === 'opening' && rig.classList.contains('is-torn') && !drag)) return;
        if (running.size && flow.phase === 'opening') return;
        audio.unlock();
        const rect = front.getBoundingClientRect();
        pack.direction = event.clientX - rect.left < rect.width / 2 ? 1 : -1;
        drag = { x: event.clientX, y: event.clientY, base: pack.progress, width: rect.width, moved: false, creased: false };
        front.setPointerCapture?.(event.pointerId);
        root.classList.add('is-dragging');
        gsap.to(rig, { rotationX: 0, rotationY: 0, scale: 1.02, duration: .25 });
        audio.play('crinkle', { gain: .55 });
    });

    front.addEventListener('pointermove', event => {
        if (!drag) { tilt(event); return; }
        const travel = pack.direction * (event.clientX - drag.x) / drag.width;
        if (Math.abs(event.clientX - drag.x) > 6) drag.moved = true;
        lift.v = Math.max(0, Math.min(1, (drag.y - event.clientY) / 130));
        const next = tearStep(pack.progress, drag.base, travel);
        if (next.progress === 0) {
            tension(next.tension);
            if (next.tension > .5 && !drag.creased) { drag.creased = true; audio.play('crinkle'); }
            return;
        }
        if (next.broke) { if (!breakSeal()) return; relax(); lastProgress = 0; lastTime = window.performance.now(); nextTick = .1; }
        setTear(next.progress);
        tearSound(next.progress);
        if (next.complete) { drag = null; root.classList.remove('is-dragging'); finishTear(); }
    });

    front.addEventListener('pointerup', () => {
        if (!drag) return;
        const tapped = !drag.moved && pack.progress === 0;
        endDrag();
        if (tapped) say('Glissez le long de la ligne du haut, ou utilisez « Ouvrir pour moi ».');
    });
    front.addEventListener('pointercancel', endDrag);
    front.addEventListener('lostpointercapture', endDrag);

    function tilt(event) {
        if (!pack || reduced || flow.phase !== 'sealed' || event.pointerType === 'touch' || running.size) return;
        const rect = front.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - .5, y = (event.clientY - rect.top) / rect.height - .5;
        gsap.to(rig, { rotationY: x * 16, rotationX: -y * 10, duration: .4, ease: 'power2.out', overwrite: 'auto' });
        rig.style.setProperty('--gx', `${(x + .5) * 100}%`);
        rig.style.setProperty('--gy', `${(y + .5) * 100}%`);
    }

    front.addEventListener('pointerleave', () => {
        if (flow.phase === 'sealed' && !drag) gsap.to(rig, { rotationX: 0, rotationY: 0, scale: 1, duration: .7, ease: 'power3.out' });
    });

    front.addEventListener('click', () => { if (quick || reduced) open(); });
    front.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
    });

    // Alternative au geste (bouton, clavier, mode rapide) : la même déchirure, jouée seule.
    function open() {
        if (!pack) return;
        audio.unlock();
        if (reduced) { openReduced(); return; }
        if (flow.phase === 'sealed') breakSeal();
        else if (flow.phase !== 'opening' || running.size) return;
        if (flow.phase !== 'opening') return;
        endDrag();
        const proxy = { p: Math.max(pack.progress, .09) };
        lastProgress = proxy.p;
        lastTime = window.performance.now();
        nextTick = proxy.p;
        gsap.to(rig, { rotationX: 0, rotationY: 0, scale: 1.02, duration: .2 });
        timeline({ onComplete: finishTear })
            .to(lift, { v: .5, duration: .2 }, 0)
            .to(proxy, {
                p: .9, duration: quick ? .28 : .85, ease: 'power1.inOut',
                onUpdate: () => { setTear(proxy.p); tearSound(proxy.p); }
            }, .05);
    }

    function finishTear() {
        if (flow.phase !== 'opening') return;
        quiet.pause();
        tearLoop?.stop(.06);
        tearLoop = null;
        const direction = pack.direction, drop = stage.clientHeight;
        const proxy = { p: pack.progress };
        const rect = pointOf(front);

        const tl = timeline({ onComplete: ready });
        tl.to(proxy, { p: 1, duration: .14, ease: 'power2.in', onUpdate: () => setTear(proxy.p) })
            .addLabel('rupture')
            .call(() => {
                sfx('tear-final');
                sfx('strip-fly', { delay: .09, pan: direction * .4 });
                fx.emit('shard', { x: rect.x + direction * rect.width / 2, y: rect.y - rect.height * .37, count: 22, color: '#f1f4f8', spreadY: 10 });
            }, null, 'rupture')
            .set(cards, { opacity: 0 }, 'rupture')
            // Recul du paquet, puis la bande s'envole avec son élan et retombe sous la scène.
            .to([front, back], { y: 16, duration: .07, ease: 'power2.out' }, 'rupture')
            .to([front, back], { y: 0, duration: .3, ease: 'power2.out' }, 'rupture+=.07')
            .to(pack.strip, { x: direction * rect.width * .9, rotation: direction * 46, rotationX: 55, duration: .95, ease: 'power1.out' }, 'rupture')
            .to(pack.strip, { y: -70, duration: .28, ease: 'power2.out' }, 'rupture')
            .to(pack.strip, { y: drop, duration: .67, ease: 'power2.in' }, 'rupture+=.28');

        if (quick) {
            tl.to([front, back], { y: drop, duration: .4, ease: 'power2.in' }, 'rupture+=.1').timeScale(2);
            return;
        }
        sequences.summon(tl, summonFor(cards.map(card => info(card).key)), direction);
        sequence = tl;
        setPrimary('Passer la séquence');
        say('');
    }

    function openReduced() {
        if (!flow.open()) return;
        rig.classList.add('is-torn');
        sfx('tear-final');
        gsap.set([front, back], { display: 'none' });
        gsap.set(deck, { y: 0, scale: zoom() });
        ready();
    }

    // Termine la mise en scène en cours : on arrive au même état final, en silence.
    function fastForward() {
        if (!sequence) return false;
        const tl = sequence;
        sequence = null;
        silent = true;
        audio.stopAll(.12);
        tl.progress(1);
        silent = false;
        fx.clear();
        return true;
    }

    /* ---------- Révélation ---------- */

    function ready() {
        if (!flow.ready()) return;
        sequence = null;
        gsap.set(cards, { opacity: 1 });
        root.classList.add('is-revealing');
        material(cards[0], 'back', true);
        if (quick) { toSummary({ flip: true }); return; }
        setPrimary('Révéler la carte');
        say('Touchez le paquet pour révéler la première carte.');
        primary?.focus({ preventScroll: true });
    }

    // L'embrasement du matériau accompagne le retournement ; la lumière suit ensuite la carte.
    function sweep(card, duration = .9) {
        const face = card.querySelector('.bo-face-front');
        window.worldsCardFx?.reveal(face, { duration: duration + .2, strength: info(card).profile.rank < 3 ? .5 : 1 });
    }

    // La face apparaît : couleurs de sa rareté, et sa légende sauf si un titre composé la remplace.
    function reveal(card) {
        const { key, profile } = info(card);
        showFace(card);
        card.classList.add('is-revealed');
        material(card, 'front', true);
        material(card, 'back', false);
        card.style.setProperty('--rarity', profile.color);
        stage.style.setProperty('--rarity', profile.color);
        stage.dataset.rarity = key;
        if (reduced || !['alt', 'fullart', 'secret'].includes(sequenceFor(key))) showCaption(card);
    }

    const sequences = window.worldsBoosterSequences.create({
        gsap, root, stage, rig, deck, front, back, cards, vfx, fx, sfx, info, reveal, sweep, pointOf, zoom
    });

    function stash() {
        if (!current) return;
        const card = current;
        current = null;
        sfx('card-slide', { pan: -.2 });
        card.classList.add('is-stashed');
        material(card, 'front', false);
        gsap.set(card.querySelectorAll('.bo-tilt, .bo-flip, .bo-face-front'), { clearProps: 'all' });
        move(card, tray, { duration: .5 });
    }

    function advance() {
        if (flow.phase !== 'reveal') return;
        // Un second appui termine l'animation en cours au lieu de l'empiler.
        if (fastForward()) return;
        if (step?.isActive()) { step.progress(1); return; }
        const index = flow.reveal();
        if (index === null) { toSummary({}); return; }

        sequences.reset();
        stash();
        showCaption(null);
        stage.removeAttribute('data-rarity');
        fx.clear();
        const card = cards[index], { key, profile } = info(card);
        current = card;
        card.classList.add('is-current');
        material(card, 'back', true, { auto: false });
        updateProgress();
        const last = index === cards.length - 1;
        const kind = sequenceFor(key);

        const finish = () => {
            sequence = null;
            setPrimary(last ? 'Voir mon tirage' : 'Carte suivante');
            say(last ? 'Dernière carte.' : 'Touchez la carte pour continuer.');
        };

        if (reduced) {
            reveal(card);
            sfx(profile.sound);
            finish();
            return;
        }

        // Les cartes restantes reviennent dans le paquet. Une mise en scène précédente a pu les
        // écarter, les masquer ou les assombrir : celle qui va être jouée doit être rétablie aussi.
        gsap.to(cards.slice(index + 1), { x: 0, y: 0, scale: 1, rotation: 0, duration: .25 });
        gsap.set(card, { x: 0, rotation: 0 });
        gsap.to(cards.slice(index), { opacity: 1, filter: 'brightness(1)', duration: .25 });
        step = timeline({ onComplete: finish });
        sequences[kind](step, card);
        if (['alt', 'fullart', 'secret'].includes(kind)) {
            sequence = step;
            setPrimary('Passer la séquence');
            say('');
        }
    }

    /* ---------- Récapitulatif ---------- */

    function toSummary({ flip = false, instant = false }) {
        if (!flow.finish()) return;
        killTimelines();
        sequence = null;
        sequences.reset();
        gsap.set(cards.flatMap(card => [...card.querySelectorAll('.bo-face-front')]), { clearProps: 'all' });
        cards.forEach(card => { material(card, 'front', false); material(card, 'back', false); });
        quiet.pause();
        tearLoop?.stop(.05);
        tearLoop = null;
        drag = null;
        current = null;
        showCaption(null);
        fx.clear();
        stage.removeAttribute('data-rarity');
        gsap.set(stage, { '--dim': 0, '--glow': 0 });
        if (pack) gsap.set([front, back], { display: 'none' });

        root.classList.add('is-summary');
        root.classList.remove('is-revealing', 'is-dragging');
        summary.hidden = false;
        updateProgress();

        const still = instant || reduced;
        cards.forEach((card, index) => {
            const tl = move(card, grid, { instant: still, delay: flip ? index * .09 : index * .05, duration: .65 });
            const inner = card.querySelectorAll('.bo-tilt, .bo-flip');
            gsap.set(inner, { clearProps: 'all' });
            card.classList.remove('is-current', 'is-stashed');
            const { profile } = info(card);
            card.style.setProperty('--rarity', profile.color);
            const turn = () => { showFace(card); card.classList.add('is-revealed'); };
            if (!card.classList.contains('is-face-down') || still || !tl) { turn(); return; }
            const flipper = card.querySelector('.bo-flip');
            tl.to(flipper, { rotationY: 90, duration: .14, ease: 'power2.in' }, .12)
                .call(() => { turn(); audio.play('card-flip', { gain: .7 }); }, null, .26)
                .fromTo(flipper, { rotationY: -90 }, { rotationY: 0, duration: .34, ease: 'back.out(1.4)', immediateRender: false }, .26);
        });

        if (!instant) {
            // Mode rapide : une seule révélation sonore, celle de la meilleure carte.
            const best = flip ? cards.map(info).sort((a, b) => b.profile.rank - a.profile.rank)[0] : null;
            audio.play(best ? best.profile.sound : 'summary', { delay: best ? .45 : .1 });
        }

        const fresh = cards.filter(card => info(card).isNew).length;
        one('.bo-summary-line').textContent = fresh
            ? `${fresh} ${fresh > 1 ? 'nouvelles cartes' : 'nouvelle carte'} pour votre collection.`
            : 'Aucune nouvelle carte cette fois : ces cartes étaient déjà dans votre collection.';

        setPrimary(null);
        if (skipButton) skipButton.hidden = true;
        actions.hidden = false;
        say('');
        if (!still) gsap.from([...actions.children, ...summary.querySelectorAll('header > *')], { y: 14, opacity: 0, stagger: .05, duration: .45, delay: .3, ease: 'power2.out' });
        window.lucide?.createIcons();
    }

    // Passer : tout est affiché immédiatement, sans son de révélation.
    function skip() {
        if (flow.phase === 'summary') return;
        sequence = null;
        audio.stopAll(.05);
        toSummary({ instant: true });
    }

    /* ---------- Cartes : reflets selon l'angle, détail ---------- */

    function followLight(node, event, strength = 12) {
        const rect = node.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - .5, y = (event.clientY - rect.top) / rect.height - .5;
        node.style.setProperty('--mx', `${(x + .5) * 100}%`);
        node.style.setProperty('--my', `${(y + .5) * 100}%`);
        if (!reduced) gsap.to(node.querySelector('.bo-tilt'), { rotationY: x * strength, rotationX: -y * strength, duration: .3, overwrite: 'auto' });
    }

    function releaseLight(node) {
        if (!reduced) gsap.to(node.querySelector('.bo-tilt'), { rotationY: 0, rotationX: 0, duration: .6, ease: 'power3.out' });
    }

    cards.forEach(card => {
        card.addEventListener('pointermove', event => {
            if (card.classList.contains('is-revealed') && !card.classList.contains('is-stashed') && !step?.isActive() && !card.classList.contains('is-current')) followLight(card, event);
            else if (card === current && !step?.isActive()) followLight(card, event, 18);
        });
        card.addEventListener('pointerleave', () => { if (card.classList.contains('is-revealed')) releaseLight(card); });
        card.addEventListener('click', () => {
            if (flow.phase === 'reveal') advance();
            else if (flow.phase === 'summary') openDetail(card);
        });
    });

    function openDetail(card) {
        if (!detail?.showModal) return;
        audio.unlock();
        audio.play('ui-click');
        const holder = detail.querySelector('.bo-detail-card');
        const copy = card.cloneNode(true);
        copy.removeAttribute('style');
        copy.style.setProperty('--rarity', info(card).profile.color);
        copy.querySelectorAll('[style]').forEach(node => { if (node.matches('.bo-tilt, .bo-flip')) node.removeAttribute('style'); });
        copy.querySelector('.bo-open-detail')?.remove();
        holder.replaceChildren(copy);
        const { profile, isNew } = info(card);
        detail.querySelector('h2').textContent = card.dataset.name;
        detail.querySelector('p').textContent = `${profile.label} · ${isNew ? 'nouvelle carte' : 'déjà dans votre collection'}`;
        copy.addEventListener('pointermove', event => followLight(copy, event, 20));
        copy.addEventListener('pointerleave', () => releaseLight(copy));
        detail.showModal();
    }

    detail?.addEventListener('click', event => {
        if (event.target === detail || event.target.closest('[data-close]')) detail.close();
    });

    /* ---------- Commandes ---------- */

    primary.addEventListener('click', () => {
        audio.unlock();
        if (fastForward()) return;
        if (flow.phase === 'sealed' || flow.phase === 'opening') open();
        else advance();
    });
    skipButton?.addEventListener('click', skip);

    actions.querySelector('form')?.addEventListener('submit', event => {
        const button = event.target.querySelector('button[type="submit"]');
        if (button.disabled) { event.preventDefault(); return; }
        if (window.navigator.onLine === false) {
            event.preventDefault();
            say('Vous êtes hors ligne : le booster n’a pas été acheté. Réessayez une fois la connexion revenue.');
            return;
        }
        button.disabled = true; // un seul achat par appui
    });
    window.addEventListener('pageshow', () => actions.querySelectorAll('button').forEach(button => { button.disabled = false; }));

    const listeners = new window.AbortController();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { endDrag(); audio.stopAll(0); }
        else redirectIfOpeningExpired();
    }, { signal: listeners.signal });
    window.addEventListener('resize', () => {
        fx.resize();
        if (pack && flow.phase === 'opening' && !running.size) setTear(pack.progress);
        if (flow.phase === 'reveal') gsap.set(deck, { scale: zoom() });
    }, { signal: listeners.signal });
    window.addEventListener('pagehide', event => {
        audio.dispose();
        fx.clear();
        if (event.persisted) return;
        vfx.dispose();
        listeners.abort();
        killTimelines();
        quiet.kill();
    });

    /* ---------- Départ ---------- */

    gsap.set(deck, { y: -cards[0].offsetHeight * .115 });
    setPrimary('Ouvrir pour moi');
    say(reduced || quick ? 'Touchez le booster pour l’ouvrir.' : 'Glissez le long de la ligne pour déchirer.');
    updateProgress();
    buildPack();
    window.lucide?.createIcons();
});
