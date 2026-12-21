/* Mise en scène du combat. Ne décide de rien : elle raconte les événements validés par le serveur,
   par-dessus un plateau déjà à jour, sans jamais bloquer la saisie.
   Parties : réglages, calque de particules (un seul canvas), sons, caméra, visée, file, actions. */
(function () {
    'use strict';

    const KEY = 'worlds-battle-settings';
    // Secondes. Surchargé en direct par le laboratoire.
    const TUNING = {
        light: { windup: .12, dash: .13, hold: .03, back: .22, sparks: 14, shake: 0, size: .8, sound: 'impact-light' },
        normal: { windup: .2, dash: .16, hold: .055, back: .28, sparks: 30, shake: 4, size: 1, sound: 'impact' },
        heavy: { windup: .34, dash: .17, hold: .09, back: .36, sparks: 60, shake: 10, size: 1.35, sound: 'impact-heavy' },
        decisive: { windup: .6, dash: .2, hold: .09, back: .5, sparks: 110, shake: 15, size: 1.8, sound: 'impact-heavy' },
        projectile: .34, effect: .42, play: .46, destroy: .62, draw: .38, showcase: .7, ease: 'power3.in', arc: 1
    };
    const QUALITY = { low: { particles: 60, dpr: 1, glow: false }, medium: { particles: 200, dpr: 1.25, glow: true }, high: { particles: 480, dpr: 1.75, glow: true } };
    const SOUNDS = ['hover', 'select', 'cancel', 'draw', 'grab', 'place', 'summon', 'charge', 'lunge', 'impact-light', 'impact', 'impact-heavy', 'shot', 'wave',
        'heal', 'shield-up', 'shield-hit', 'buff', 'debuff', 'prison', 'destroy', 'energy', 'turn', 'turn-foe', 'victory', 'defeat'];

    // Registre des effets : une famille = une couleur, une forme, un son, un mot. Clés = GameEffectType du serveur.
    const EFFECTS = {
        1: { name: 'Dégâts', color: '#ff7a4a', sound: 'impact', style: 'damage' },
        2: { name: 'Soin', color: '#6ee7a8', sound: 'heal', style: 'converge' },
        3: { name: 'Pioche', color: '#8ecbff', sound: 'draw', style: 'player' },
        10: { name: 'Énergie', color: '#ffd75e', sound: 'energy', style: 'player' },
        11: { name: 'Énergie perdue', color: '#c58a3a', sound: 'debuff', style: 'player' },
        12: { name: 'Énergie volée', color: '#ffb020', sound: 'energy', style: 'player' },
        20: { name: 'Provocation', color: '#6fc2ff', sound: 'shield-up', style: 'ward' },
        21: { name: 'Bouclier', color: '#a5f3fc', sound: 'shield-up', style: 'ward' },
        22: { name: 'Camouflage', color: '#b9c4d6', sound: 'debuff', style: 'smoke' },
        23: { name: 'Prison', color: '#c084fc', sound: 'prison', style: 'bars' },
        30: { name: 'Attaque en plus', color: '#ffd75e', sound: 'buff', style: 'rise' },
        31: { name: 'Dégâts multipliés', color: '#ff9d3c', sound: 'buff', style: 'rise' },
        32: { name: 'PV renforcés', color: '#6ee7a8', sound: 'buff', style: 'rise' },
        33: { name: 'Dégâts renforcés', color: '#ffb457', sound: 'buff', style: 'rise' },
        40: { name: 'Retour à la vie', color: '#fff0b0', sound: 'summon', style: 'pillar' },
        50: { name: 'Défausse', color: '#b58a8a', sound: 'debuff', style: 'player' },
        60: { name: 'Lieu détruit', color: '#ff7a4a', sound: 'destroy', style: 'crush' },
        61: { name: 'KO', color: '#ff5348', sound: 'impact-heavy', style: 'crush' }
    };

    function create({ page, board, anchors = {} } = {}) {
        const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        const settings = { quality: 'auto', speed: 1, shake: true, intensity: 1 };
        try { Object.assign(settings, JSON.parse(window.localStorage.getItem(KEY) || '{}')); } catch { /* facultatif */ }
        const reduced = () => !!reducedQuery?.matches || !window.gsap; // GSAP est chargé en différé : le lire au moment de jouer.
        let autoLevel = (navigator.hardwareConcurrency || 8) <= 4 ? 'medium' : 'high';
        const level = () => QUALITY[settings.quality] || QUALITY[autoLevel];
        const audio = window.worldsBoosterAudio?.create({ baseUrl: '/sons/battle/', files: SOUNDS });
        audio?.preload();
        const sound = (name, options) => audio?.play(name, options);

        // ---------- Calque de particules : une boucle, active seulement s'il reste quelque chose ----------
        const canvas = document.createElement('canvas');
        canvas.className = 'battle-fx';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);
        const ctx = canvas.getContext?.('2d');
        let items = [], frame = 0, last = 0, slowFrames = 0;
        function resize() {
            if (!ctx) return;
            const dpr = Math.min(window.devicePixelRatio || 1, level().dpr);
            canvas.width = Math.round(window.innerWidth * dpr);
            canvas.height = Math.round(window.innerHeight * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        resize();
        window.addEventListener('resize', resize);

        function tick(now) {
            // freeze/step : arrêt sur image du laboratoire.
            const dt = settings.freeze ? settings.step || 0 : Math.min(.05, (now - last) / 1000 || .016) * settings.speed;
            settings.step = 0;
            // En « auto », des images trop longues font baisser d'un cran.
            if (settings.quality === 'auto' && now - last > 34 && ++slowFrames > 20) { autoLevel = autoLevel === 'high' ? 'medium' : 'low'; slowFrames = 0; resize(); }
            last = now;
            ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
            ctx.globalCompositeOperation = 'lighter';
            items = items.filter(item => (item.age += dt) < item.life);
            for (const p of items) {
                const t = Math.max(0, p.age) / p.life, fade = 1 - t;
                ctx.globalAlpha = p.age < 0 ? 0 : Math.min(1, fade * 1.6);
                ctx.strokeStyle = ctx.fillStyle = p.color;
                if (p.kind === 'spark') {
                    p.vx *= .92; p.vy = p.vy * .92 + p.gravity * dt;
                    p.x += p.vx * dt; p.y += p.vy * dt;
                    ctx.lineWidth = p.size * fade; ctx.lineCap = 'round';
                    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .03, p.y - p.vy * .03 - .1); ctx.stroke();
                } else if (p.kind === 'ring') {
                    ctx.lineWidth = p.size * fade * fade + .5;
                    ctx.beginPath(); ctx.ellipse(p.x, p.y, p.radius * (1 - fade ** 3), p.radius * (1 - fade ** 3) * p.flat, 0, 0, 6.283); ctx.stroke();
                } else if (p.kind === 'flash') {
                    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
                    g.addColorStop(0, '#fff'); g.addColorStop(.25, p.color); g.addColorStop(1, 'transparent');
                    ctx.globalAlpha = fade * fade * .85; ctx.fillStyle = g;
                    ctx.fillRect(p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
                } else if (p.kind === 'shard') {
                    p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
                    ctx.globalCompositeOperation = 'source-over';
                    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
                    ctx.beginPath(); ctx.moveTo(-p.size, -p.size * .6); ctx.lineTo(p.size, -p.size * .2); ctx.lineTo(-p.size * .2, p.size); ctx.closePath(); ctx.fill();
                    ctx.restore(); ctx.globalCompositeOperation = 'lighter';
                } else if (p.kind === 'ward') {
                    ctx.lineWidth = 3;
                    const r = p.radius * (.7 + .3 * Math.min(1, t * 4));
                    ctx.beginPath();
                    for (let i = 0; i <= 6; i++) ctx.lineTo(p.x + Math.cos(i * 1.047 - 1.571) * r * .82, p.y + Math.sin(i * 1.047 - 1.571) * r);
                    ctx.stroke(); ctx.globalAlpha *= .18; ctx.fill();
                }
            }
            ctx.globalAlpha = 1;
            frame = items.length ? requestAnimationFrame(tick) : 0;
            if (!frame) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        }
        function spawn(item) {
            if (!ctx || reduced() || document.hidden) return;
            if (items.length >= level().particles) items.shift();
            items.push({ age: 0, ...item });
            if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
        }
        function burst(x, y, color, count, power = 1, gravity = 500) {
            const total = Math.round(count * settings.intensity * (level().glow ? 1 : .35));
            for (let i = 0; i < total; i++) {
                const a = Math.random() * 6.283, v = (150 + Math.random() * 620) * power;
                spawn({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gravity, life: .25 + Math.random() * .45, size: 1.5 + Math.random() * 3 * power, color });
            }
        }
        const ring = (x, y, color, radius, size = 10, life = .45, flat = 1, age = 0) => spawn({ kind: 'ring', x, y, color, radius, size, life, flat, age });
        const flash = (x, y, color, radius) => level().glow && spawn({ kind: 'flash', x, y, color, radius, life: .22 });

        // ---------- Repères ----------
        const rect = node => node.getBoundingClientRect();
        const center = node => { const r = rect(node); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
        const held = new Map();   // cartes parties du plateau, gardées en scène jusqu'à leur disparition animée
        const find = id => held.get(id) || [...page.querySelectorAll('.game-card[data-instance-id]')].find(node => node.dataset.instanceId === id) || null;

        function ghost(node, box = rect(node), name = '') {
            const copy = node.cloneNode(true);
            copy.classList.add('battle-ghost');
            if (name) copy.classList.add(name);
            copy.classList.remove('is-targetable', 'is-action-source', 'is-action-target');
            copy.setAttribute('aria-hidden', 'true');
            copy.removeAttribute('tabindex');
            Object.assign(copy.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', visibility: 'visible', translate: 'none', rotate: 'none', scale: 'none', transform: 'none' });
            (page.parentElement || document.body).appendChild(copy);
            return copy;
        }

        /** Secousse d'impact ; avec un point, le plateau « encaisse » aussi par un léger zoom centré sur le coup. */
        function shake(power, point) {
            if (!board || reduced() || !settings.shake || !power) return;
            const p = power * settings.intensity;
            const punch = point && power >= 6 ? { scale: 1 + Math.min(.022, power * .0017), transformOrigin: `${point.x - board.getBoundingClientRect().left}px ${point.y - board.getBoundingClientRect().top}px` } : {};
            gsap.fromTo(board, { x: p, y: -p * .6, ...punch }, { x: 0, y: 0, scale: 1, duration: .4, ease: 'elastic.out(1.4,.25)', clearProps: 'transform,transformOrigin' });
        }

        function label(point, text, kind = 'info') {
            if (!window.gsap) return;
            const node = document.createElement('div');
            node.className = `battle-label is-${kind}`;
            node.textContent = text;
            Object.assign(node.style, { left: `${point.x}px`, top: `${point.y}px` });
            document.body.appendChild(node);
            gsap.timeline({ onComplete: () => node.remove() })
                .fromTo(node, { xPercent: -50, yPercent: -50, scale: reduced() ? 1 : 2, opacity: 0 }, { scale: 1, opacity: 1, duration: .16, ease: 'back.out(2)' })
                .to(node, { y: reduced() ? 0 : -26, duration: .8, ease: 'power1.out' })
                .to(node, { opacity: 0, duration: .22 }, '-=.22');
        }

        // ---------- File : une action à la fois, accélérée si les événements s'accumulent ----------
        let chain = Promise.resolve(), pending = 0, generation = 0;
        const running = new Set();
        function timeline(options = {}) {
            let done;
            const finished = new Promise(resolve => { done = resolve; });
            const tl = gsap.timeline({ ...options, onComplete: () => { running.delete(tl); done(); } });
            tl.finished = finished;
            tl.settle = () => { running.delete(tl); done(); };
            tl.timeScale(settings.speed * (pending > 3 ? 2.2 : 1));
            running.add(tl);
            return tl;
        }
        function enqueue(step) {
            const mine = generation;
            pending++;
            chain = chain.then(() => mine === generation && !document.hidden ? step() : null)
                .catch(error => console.warn('Animation ignorée', error))
                .then(() => { pending = Math.max(0, pending - 1); });
            return chain;
        }
        /** Termine ou abandonne tout ce qui est en scène : reconnexion, onglet masqué, départ de la page. */
        function flush() {
            generation++; pending = 0; chain = Promise.resolve();
            [...running].forEach(tl => { tl.progress(1); tl.settle(); });
            document.querySelectorAll('.battle-ghost,.battle-label,.battle-showcase').forEach(node => node.remove());
            page.querySelectorAll('.game-card').forEach(node => { node.style.visibility = ''; });
            held.clear(); items = [];
        }
        document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

        // ---------- Actions ----------
        function tier(amount, target, lethal) {
            if (lethal && target?.closest('.game-leader-slot,.is-leader-ghost')) return 'decisive';
            const max = Number(target?.dataset.maxHealth) || 0;
            const share = max ? amount / max : 0;
            return lethal || share >= .45 || amount >= 150 ? 'heavy' : share >= .18 || amount >= 60 ? 'normal' : 'light';
        }

        function wound(target, event, kind, direction = { x: 0, y: 1 }) {
            const spec = TUNING[kind], p = center(target);
            if (event.absorbed) {
                sound('shield-hit');
                spawn({ kind: 'ward', x: p.x, y: p.y, radius: p.h * .62, color: EFFECTS[21].color, life: .4 });
                burst(p.x, p.y, '#d8fbff', 34, 1.1);
                label(p, 'Bloqué', 'ward');
                return;
            }
            sound(spec.sound);
            flash(p.x, p.y, '#ff9a52', p.w * spec.size);
            ring(p.x, p.y, '#ffd9a0', p.w * 1.1 * spec.size, 12 * spec.size);
            if (kind === 'heavy' || kind === 'decisive') ring(p.x, p.y + p.h * .35, '#c99a3c', p.w * 2.2 * spec.size, 16, .6, .38, -.05);
            burst(p.x, p.y, '#ffb35c', spec.sparks, spec.size);
            shake(spec.shake, p);
            target.settleHp?.();
            if (reduced()) return;
            gsap.timeline()
                .fromTo(target, { x: 0, y: 0, rotation: 0 }, { x: direction.x * 18 * spec.size, y: direction.y * 18 * spec.size, rotation: direction.x * 5, duration: .06, ease: 'power4.out' })
                .to(target, { x: 0, y: 0, rotation: 0, duration: .45, ease: 'elastic.out(1,.35)', clearProps: 'transform' });
            gsap.fromTo(target.querySelector('.game-card-visual') || target, { filter: 'brightness(2.4)' }, { filter: 'brightness(1)', duration: .3, clearProps: 'filter' });
        }

        /** Corps à corps : recul, charge, contact, arrêt sur image, retour. */
        function melee(source, target, event, kind) {
            const spec = TUNING[kind], from = center(source), to = center(target);
            const dx = to.x - from.x, dy = to.y - from.y, distance = Math.hypot(dx, dy) || 1;
            const ux = dx / distance, uy = dy / distance, reach = Math.max(0, distance - from.h * .5);
            const flyer = ghost(source, rect(source), 'battle-flyer');
            source.style.visibility = 'hidden';
            const tl = timeline();
            tl.call(() => sound('charge', { rate: kind === 'light' ? 1.35 : kind === 'decisive' ? .75 : 1 }), null, 0)
                .to(flyer, { x: -ux * 34 * spec.size, y: -uy * 34 * spec.size, scale: 1.14, rotation: -ux * 9, rotationX: uy * 14, transformPerspective: 700, duration: spec.windup, ease: 'power2.out' })
                .call(() => sound('lunge'))
                .set(flyer, { filter: 'brightness(1.3) blur(1.6px)' })
                .to(flyer, {
                    x: ux * reach, y: uy * reach, scale: 1.06, rotation: ux * 7, duration: spec.dash, ease: TUNING.ease,
                    onUpdate() { if (level().glow) { const c = center(flyer); burst(c.x, c.y, '#ffd27a', 1, .15, 0); } }
                })
                .set(flyer, { clearProps: 'filter' })
                .call(() => wound(target, event, kind, { x: ux, y: uy }))
                .to(flyer, { scaleX: 1.12, scaleY: .94, duration: .035 })
                .to({}, { duration: spec.hold })
                .to(flyer, { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, duration: spec.back, ease: 'back.out(1.4)' });
            return tl.finished.then(() => { flyer.remove(); if (source.isConnected) source.style.visibility = ''; });
        }

        function projectile(from, to, color, duration) {
            const dot = { t: 0 };
            const lift = Math.min(180, Math.abs(to.x - from.x) * .25 + 60) * TUNING.arc;
            const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - lift };
            const tl = timeline();
            tl.to(dot, {
                t: 1, duration, ease: 'power2.in', onUpdate() {
                    const t = dot.t, u = 1 - t;
                    const x = u * u * from.x + 2 * u * t * mid.x + t * t * to.x, y = u * u * from.y + 2 * u * t * mid.y + t * t * to.y;
                    flash(x, y, color, 24); burst(x, y, color, 3, .12, 120);
                }
            });
            return tl.finished;
        }

        function showcase(event) {
            if (!event.sourceCardId) return Promise.resolve();
            const node = document.createElement('div');
            node.className = 'battle-showcase';
            node.setAttribute('role', 'status');
            const card = document.createElement('div');
            card.dataset.cardComponent = event.sourceCardId;
            const caption = document.createElement('strong');
            caption.textContent = event.sourceName || '';
            node.appendChild(card); node.appendChild(caption);
            document.body.appendChild(node);
            window.worldsCardComponents?.hydrate(node);
            sound('summon');
            const tl = timeline();
            tl.fromTo(node, { xPercent: -50, yPercent: -50, scale: .5, rotationY: -70, opacity: 0, transformPerspective: 900 }, { scale: 1, rotationY: 0, opacity: 1, duration: .32, ease: 'back.out(1.4)' })
                .to({}, { duration: TUNING.showcase })
                .to(node, { scale: .82, opacity: 0, duration: .2, ease: 'power2.in' });
            return tl.finished.then(() => node.remove());
        }

        function playerAnchor(userId) {
            const node = anchors.player?.(userId);
            return node ? center(node) : { x: window.innerWidth / 2, y: window.innerHeight / 2, w: 80, h: 80 };
        }

        /** Un effet non physique sur une carte : forme, couleur et son propres à sa famille. */
        function bless(target, event, spec) {
            const p = center(target);
            sound(spec.sound);
            if (spec.style === 'converge') {
                for (let i = 0; i < 26 * settings.intensity; i++) {
                    const a = Math.random() * 6.283, r = p.h * (.7 + Math.random() * .4);
                    spawn({ kind: 'spark', x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 4, vy: -Math.sin(a) * r * 4, gravity: -60, life: .5, size: 4, color: spec.color });
                }
                ring(p.x, p.y, spec.color, p.w * .8, 8, .55, 1, -.25);
                target.settleHp?.();
            } else if (spec.style === 'ward') {
                spawn({ kind: 'ward', x: p.x, y: p.y, radius: p.h * .62, color: spec.color, life: .7 });
            } else if (spec.style === 'rise' || spec.style === 'pillar') {
                for (let i = 0; i < 24 * settings.intensity; i++)
                    spawn({ kind: 'spark', x: p.x + (Math.random() - .5) * p.w, y: p.y + p.h * .5, vx: 0, vy: -(250 + Math.random() * 500), gravity: -100, life: .35 + Math.random() * .35, size: spec.style === 'pillar' ? 7 : 3.5, color: spec.color });
                ring(p.x, p.y + p.h * .46, spec.color, p.w * .9, 7, .5, .3);
            } else if (spec.style === 'smoke') {
                burst(p.x, p.y, spec.color, 30, .4, -80);
            } else if (spec.style === 'bars') {
                const bars = document.createElement('div');
                bars.className = 'battle-ghost battle-bars';
                const box = rect(target);
                Object.assign(bars.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
                document.body.appendChild(bars);
                timeline().fromTo(bars, { yPercent: -110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .22, ease: 'power4.in' })
                    .call(() => { shake(4); burst(p.x, p.y + p.h / 2, spec.color, 14, .5); })
                    .to(bars, { opacity: 0, duration: .3, delay: .35 }).finished.then(() => bars.remove());
            } else if (spec.style === 'crush') {
                flash(p.x, p.y, spec.color, p.w * 1.4);
                ring(p.x, p.y, spec.color, p.w * 1.5, 18);
                burst(p.x, p.y, spec.color, 50, 1.2);
                shake(9);
            }
            label({ x: p.x, y: p.y - p.h * .18 }, spec.name, spec.style === 'converge' ? 'heal' : 'info');
        }

        /** Regroupe les événements consécutifs d'une même source : une attaque de zone reste un seul geste. */
        function group(events) {
            return events.reduce((groups, event) => {
                const head = groups.at(-1)?.[0];
                if (head && head.sourceId === event.sourceId && head.type === event.type && head.trigger === event.trigger) groups.at(-1).push(event);
                else groups.push([event]);
                return groups;
            }, []);
        }

        function perform(events, lethal) {
            const head = events[0], spec = EFFECTS[head.type];
            if (!spec) return Promise.resolve();
            const source = head.sourceId ? find(head.sourceId) : null;
            // Une carte jouée sans rester sur le terrain est présentée avant son effet.
            const intro = !source && head.sourceId ? showcase(head) : Promise.resolve();
            return intro.then(() => {
                const origin = source?.isConnected ? center(source) : { x: window.innerWidth / 2, y: window.innerHeight / 2, w: 90, h: 120 };
                if (spec.style === 'player') {
                    const p = playerAnchor(events[0].playerId);
                    sound(spec.sound);
                    return projectile(origin, p, spec.color, TUNING.projectile).then(() => {
                        burst(p.x, p.y, spec.color, 22, .55);
                        label(p, `${spec.name}${head.amount ? ` ${head.amount}` : ''}`, 'info');
                    });
                }
                const hits = events.map(event => ({ event, target: event.targetId ? find(event.targetId) : null })).filter(hit => hit.target?.isConnected);
                if (!hits.length) return null;
                if (reduced()) { hits.forEach(hit => { sound(spec.sound); hit.target.settleHp?.(); }); return null; }
                if (head.type === 1) {
                    const kind = hit => tier(hit.event.amount, hit.target, lethal.has(hit.event.targetId));
                    if (hits.length === 1 && head.trigger === 2 && source?.isConnected && source !== hits[0].target)
                        return melee(source, hits[0].target, hits[0].event, kind(hits[0]));
                    // Zone, talent, effet de pose ou riposte : projectiles, aucune carte ne se déplace.
                    sound(hits.length > 1 ? 'wave' : 'shot');
                    if (hits.length > 1) ring(origin.x, origin.y, spec.color, window.innerWidth * .3, 14, .6, .5);
                    return Promise.all(hits.map(hit => projectile(origin, center(hit.target), spec.color, TUNING.projectile).then(() => {
                        const to = center(hit.target), d = Math.hypot(to.x - origin.x, to.y - origin.y) || 1;
                        wound(hit.target, hit.event, kind(hit), { x: (to.x - origin.x) / d, y: (to.y - origin.y) / d });
                    })));
                }
                const far = hits.filter(hit => hit.target !== source);
                return Promise.all(far.map(hit => projectile(origin, center(hit.target), spec.color, TUNING.projectile * .8))).then(() => {
                    hits.forEach(hit => bless(hit.target, hit.event, spec));
                    return timeline().to({}, { duration: TUNING.effect }).finished;
                });
            });
        }

        function destroy(node) {
            const p = center(node);
            sound('destroy');
            const leader = node.classList.contains('is-leader-ghost');
            const grave = node.graveyard ? center(node.graveyard) : p;
            const tl = timeline();
            tl.to(node, { x: -5, rotation: -3, duration: .05, repeat: 3, yoyo: true })
                .call(() => {
                    flash(p.x, p.y, '#ff8a3c', p.w * 1.2);
                    for (let i = 0; i < (leader ? 46 : 22) * settings.intensity; i++)
                        spawn({ kind: 'shard', x: p.x + (Math.random() - .5) * p.w, y: p.y + (Math.random() - .5) * p.h, vx: (Math.random() - .5) * 420, vy: -Math.random() * 380, rot: 0, spin: (Math.random() - .5) * 14, size: 5 + Math.random() * 9, life: .5 + Math.random() * .4, color: i % 3 ? '#4a3418' : '#d9a441' });
                    burst(p.x, p.y, '#ff9a4a', 34, .8);
                    shake(leader ? 12 : 3);
                })
                .to(node, { scale: 1.06, filter: 'brightness(2) saturate(0)', duration: .08 })
                .to(node, { x: grave.x - p.x, y: grave.y - p.y, scale: .12, rotation: -24, opacity: 0, filter: 'brightness(.3) saturate(0)', duration: TUNING.destroy * .7, ease: 'power3.in' });
            return tl.finished.then(() => node.remove());
        }

        function arrive(node, from) {
            const box = rect(node), p = center(node);
            const flyer = ghost(node, box, 'battle-flyer');
            node.style.visibility = 'hidden';
            const cost = Number(node.dataset.cost) || 0, grand = cost >= 40;
            const tl = timeline();
            tl.fromTo(flyer, { x: from.left + from.width / 2 - p.x, y: from.top + from.height / 2 - p.y, scale: from.width / box.width, rotation: -8 },
                { x: 0, y: -46, scale: grand ? 1.28 : 1.14, rotation: 3, duration: TUNING.play * .62, ease: 'power2.out' })
                .to(flyer, { y: 0, scale: 1, rotation: 0, duration: TUNING.play * .28, ease: 'power4.in' })
                .call(() => {
                    sound(grand ? 'summon' : 'place');
                    ring(p.x, p.y + p.h * .4, '#e8c476', p.w * (grand ? 1.9 : 1.2), grand ? 14 : 8, .5, .42);
                    burst(p.x, p.y + p.h * .45, '#c9a86a', grand ? 36 : 16, .55, 260);
                    if (grand) { flash(p.x, p.y, '#ffd98a', p.w * 1.3); shake(7); }
                })
                .to(flyer, { scaleX: 1.07, scaleY: .94, duration: .05 })
                .to(flyer, { scaleX: 1, scaleY: 1, duration: .16, ease: 'back.out(3)' });
            return tl.finished.then(() => {
                flyer.remove(); node.style.visibility = '';
                // L'invocation s'allume au contact et la lampe du socle répond.
                const live = find(node.dataset.instanceId) || node, slot = live.closest('.game-character-slot');
                slot?.classList.remove('is-landing'); void slot?.offsetWidth; slot?.classList.add('is-landing');
                window.setTimeout(() => slot?.classList.remove('is-landing'), 800);
                gsap.fromTo(live.querySelector('.game-card-visual') || live, { filter: 'brightness(2.2) saturate(1.4)' }, { filter: 'brightness(1) saturate(1)', duration: .45, ease: 'power2.out', clearProps: 'filter' });
            });
        }

        function draw(node, from, order) {
            if (reduced()) return;
            const p = center(node);
            gsap.fromTo(node, { x: from.left + from.width / 2 - p.x, y: from.top + from.height / 2 - p.y, scale: .35, rotationY: 90, transformPerspective: 800 },
                { x: 0, y: 0, scale: 1, rotationY: 0, duration: TUNING.draw / settings.speed, delay: order * .09, ease: 'power3.out', clearProps: 'transform', onStart: () => sound('draw') });
        }

        /**
         * Après chaque rendu : poses, puis effets du serveur, puis disparitions.
         * positions : rectangles et nœuds relevés avant le rendu. Renvoie l'instant (ms) où chaque carte est touchée.
         */
        function present({ events = [], positions = new Map(), decks, graveyards, handOf }) {
            const delays = new Map();
            if (document.hidden || !window.gsap) return { delays, done: Promise.resolve() };
            const live = new Map([...page.querySelectorAll('.game-card[data-instance-id]')].map(node => [node.dataset.instanceId, node]));
            const leaving = [], arrivals = [];
            positions.forEach((before, id) => {
                if (live.has(id) || !before.onBoard) return;
                const copy = ghost(before.node, before.rect, before.leader ? 'is-leader-ghost' : '');
                copy.graveyard = graveyards?.(before.self);
                held.set(id, copy);
                leaving.push([id, copy]);
            });
            let drawn = 0;
            live.forEach((node, id) => {
                const before = positions.get(id), onBoard = !node.closest('.game-hand'), source = before?.rect;
                if (before?.hp !== undefined) holdHealth(node, before.hp);
                if (onBoard && !before?.onBoard && !reduced()) {
                    const from = source || handOf?.(!!node.closest('.game-self-zone'))?.getBoundingClientRect();
                    if (from?.width) { node.style.visibility = 'hidden'; arrivals.push({ node, from }); }
                } else if (!before && !onBoard) {
                    const deck = decks?.(true);
                    if (deck) draw(node, deck.getBoundingClientRect(), drawn++);
                } else if (before && !reduced()) {
                    const box = rect(node), dx = source.left - box.left, dy = source.top - box.top;
                    if (Math.abs(dx) + Math.abs(dy) > 3) gsap.fromTo(node, { x: dx, y: dy, rotation: Math.max(-7, Math.min(7, dx * .06)) }, { x: 0, y: 0, rotation: 0, duration: .38 / settings.speed, ease: 'back.out(1.25)', clearProps: 'transform' });
                }
            });

            const lethal = new Set(leaving.map(([id]) => id));
            events.forEach(event => { const node = event.targetId && find(event.targetId); if (node?.dataset.health === '0') lethal.add(event.targetId); });
            let clock = arrivals.length * TUNING.play * 1000;
            arrivals.forEach(({ node, from }) => enqueue(() => arrive(node, from)));
            group(events).forEach(batch => {
                const spec = TUNING.normal;
                clock += batch[0].type === 1 ? (spec.windup + spec.dash) * 1000 : TUNING.projectile * 1000;
                batch.forEach(event => { if (event.targetId && !delays.has(event.targetId)) delays.set(event.targetId, clock / settings.speed); });
                clock += TUNING.effect * 1000;
                enqueue(() => perform(batch, lethal));
            });
            leaving.forEach(([id, copy]) => enqueue(() => destroy(copy).then(() => held.delete(id))));
            // Filet : si un événement manquait sa cible, les PV affichés reviennent à la vérité.
            const done = enqueue(() => { live.forEach(node => node.settleHp?.()); });
            return { delays, done };
        }

        // Le chiffre change au moment du contact, jamais avant.
        function holdHealth(node, old) {
            const hp = node.querySelector('.game-card-hp');
            if (!hp || reduced() || node.dataset.health === String(old)) return;
            const now = hp.textContent;
            hp.textContent = now.replace(/^\d+/, old);
            node.settleHp = () => {
                node.settleHp = null;
                hp.textContent = now;
                gsap.fromTo(hp, { scale: 2.1 }, { scale: 1, duration: .35, ease: 'back.out(2.4)', clearProps: 'transform' });
            };
        }

        // ---------- Visée : une trajectoire courbe de la carte vers le pointeur ----------
        const svg = document.createElementNS?.('http://www.w3.org/2000/svg', 'svg');
        let path, head, glow;
        if (svg) {
            svg.setAttribute('class', 'battle-aim');
            svg.setAttribute('aria-hidden', 'true');
            svg.innerHTML = '<path class="battle-aim-glow"/><path class="battle-aim-core"/><path class="battle-aim-head" d="M0 0L-26 -15L-19 0L-26 15Z"/>';
            document.body.appendChild(svg);
            [glow, path, head] = svg.children;
        }
        function aim(from, to, state = 'seek') {
            if (!path || !from) return aimOff();
            const a = center(from);
            const mid = { x: (a.x + to.x) / 2, y: Math.min(a.y, to.y) - Math.min(140, 40 + Math.abs(a.x - to.x) * .2) };
            const d = `M${a.x} ${a.y}Q${mid.x} ${mid.y} ${to.x} ${to.y}`;
            path.setAttribute('d', d); glow.setAttribute('d', d);
            head.setAttribute('transform', `translate(${to.x} ${to.y}) rotate(${Math.atan2(to.y - mid.y, to.x - mid.x) * 57.296})`);
            svg.setAttribute('data-state', state);
            svg.classList.add('is-on');
        }
        const aimOff = () => svg?.classList.remove('is-on');

        // ---------- Tour et fin de partie ----------
        function turn(mine) {
            sound(mine ? 'turn' : 'turn-foe');
            if (!mine || reduced()) return;
            const y = window.innerHeight / 2;
            ring(window.innerWidth / 2, y, '#f4c430', window.innerWidth * .42, 8, .6, .16);
        }
        function finale(won) {
            sound(won ? 'victory' : 'defeat');
            const x = window.innerWidth / 2, y = window.innerHeight * .34;
            if (won) {
                [0, .25, .5].forEach(age => ring(x, y, '#ffd75e', window.innerWidth * .45, 10, 1.1, .6, -age));
                for (let i = 0; i < 160; i++)
                    spawn({ kind: 'shard', x: Math.random() * window.innerWidth, y: -Math.random() * 300, vx: (Math.random() - .5) * 60, vy: Math.random() * 40, rot: 0, spin: (Math.random() - .5) * 8, size: 4 + Math.random() * 5, life: 1.6 + Math.random(), color: i % 2 ? '#f4c430' : '#fff0b8' });
            } else for (let i = 0; i < 90; i++)
                spawn({ kind: 'spark', x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight * .4, vx: 0, vy: 40 + Math.random() * 70, gravity: 40, life: 1.4 + Math.random(), size: 2.5, color: '#6f7f99' });
        }

        function set(name, value) {
            settings[name] = value;
            try { window.localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* facultatif */ }
            resize();
        }

        return {
            present, enqueue, flush, aim, aimOff, turn, finale, sound, set, settings, audio,
            unlock: () => audio?.unlock(),
            stats: () => ({ particles: items.length, queued: pending, timelines: running.size, quality: settings.quality === 'auto' ? `auto (${autoLevel})` : settings.quality })
        };
    }

    window.worldsBattle = { create, TUNING, EFFECTS, SOUNDS };
})();
