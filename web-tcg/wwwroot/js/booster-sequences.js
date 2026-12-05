/* Mises en scène : chaque fonction rend une timeline GSAP complète (images et sons au même endroit).
   Aucune ne connaît le tirage ni n'appelle le serveur : elle reçoit la carte déjà obtenue. */
(function () {
    'use strict';

    const ARTS = {
        alt: { title: 'Art alternatif', colors: ['#2fe6c8', '#8f7bff'] },
        fullart: { title: 'Full art', colors: ['#ff6fb5', '#79e8ff'] },
        secret: { title: 'Secrète', colors: ['#ffb82e', '#fff0b8'] }
    };
    const NEUTRAL = ['#7da6ff', '#e4f1ff'];

    const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16) / 255;
    // Couleurs du shader, sous forme de variables animables.
    const tint = ([a, b]) => ({ ar: channel(a, 1), ag: channel(a, 3), ab: channel(a, 5), br: channel(b, 1), bg: channel(b, 3), bb: channel(b, 5) });
    const random = (a, b) => a + Math.random() * (b - a);

    function create(ctx) {
        const { gsap, root, stage, rig, deck, front, back, cards, vfx, fx, sfx } = ctx;
        const s = vfx.state;
        const one = selector => root.querySelector(selector);
        const flash = one('.bo-flash'), ambient = one('.bo-ambient'), backdrop = one('.bo-artdrop');
        const rings = [...root.querySelectorAll('.bo-rings')], banner = one('.bo-banner');
        const idle = [];
        let temporary = [];

        const plugins = [window.CustomEase, window.MotionPathPlugin].filter(Boolean);
        if (plugins.length) gsap.registerPlugin(...plugins);
        // Montée : départ retenu, palier, puis accélération. Atterrissage : dépassement court puis calage.
        const rise = window.CustomEase ? window.CustomEase.create('boRise', 'M0,0 C0.35,0 0.3,0.42 0.55,0.5 0.78,0.57 0.82,1 1,1') : 'power2.inOut';
        const land = window.CustomEase ? window.CustomEase.create('boLand', 'M0,0 C0.14,0.74 0.28,1.12 0.5,1.06 0.7,1.0 0.8,1 1,1') : 'back.out(1.5)';
        const path = (points, vars) => window.MotionPathPlugin
            ? { ...vars, motionPath: { path: points, curviness: 1.4 } }
            : { ...vars, x: points[points.length - 1].x, y: points[points.length - 1].y };

        /* ---------- Géométrie ---------- */

        const center = () => ({ x: stage.clientWidth / 2, y: stage.clientHeight / 2 });
        const zoomed = () => Number(gsap.getProperty(deck, 'scaleX')) || 1;

        // Taille et position de la carte mise en scène, avec la place du titre en dessous.
        function frame(card) {
            const zoom = zoomed();
            const scale = Math.max(.82, Math.min(1.16, (stage.clientHeight - 150) / (card.offsetHeight * zoom)));
            const y = -Math.min(34, stage.clientHeight * .05) / zoom;
            return { scale, y, width: card.offsetWidth, height: card.offsetHeight, zoom };
        }

        // Le shader (filaments, noyau) se cale sur l'endroit où la carte se tiendra.
        function aim(at) {
            const c = center();
            s.x = c.x;
            s.y = c.y + at.y * at.zoom;
            s.hw = at.width * at.zoom * at.scale / 2;
            s.hh = at.height * at.zoom * at.scale / 2;
            rings.forEach(ring => gsap.set(ring, { left: s.x, top: s.y, xPercent: -50, yPercent: -50, width: s.hw * 4.2, height: s.hw * 4.2 }));
            return { x: s.x, y: s.y };
        }

        /* ---------- Gestes communs ---------- */

        function strike(tl, at, strength = 1) {
            tl.fromTo(flash, { opacity: 0 }, { opacity: .5 * strength, duration: .08, ease: 'power2.out', immediateRender: false }, at)
                .to(flash, { opacity: 0, duration: .65, ease: 'power2.out' }, '>');
            // Secousse brève et amortie.
            tl.to([rig, ...rings], {
                keyframes: { x: [0, -9, 7, -5, 3, -1, 0].map(v => v * strength), y: [0, 6, -5, 3, -2, 1, 0].map(v => v * strength) },
                duration: .46, ease: 'none'
            }, at);
        }

        function shockwave(tl, at, duration = .9, strength = 1) {
            tl.fromTo(s, { shock: 0 }, { shock: 1, duration, ease: 'power2.out', immediateRender: false }, at)
                .fromTo(s, { shockA: strength }, { shockA: 0, duration, ease: 'power1.in', immediateRender: false }, at);
        }

        function emit(tl, at, type, options) {
            tl.call(() => fx.emit(type, typeof options === 'function' ? options() : options), null, at);
        }

        // La carte quitte le paquet par le haut, puis vient au premier plan.
        function draw(tl, card, at, lift) {
            const rest = cards.filter(other => other !== card && other.parentElement === deck && !other.classList.contains('is-current'));
            tl.to(rest, { y: at.height * .1, scale: .9, filter: 'brightness(.42)', duration: .3, ease: 'power2.out' }, 0)
                .to(card, { y: -at.height * lift, rotation: -3, scale: 1.02, filter: 'brightness(1)', duration: .16, ease: 'power2.in' }, 0)
                .to(card, { y: at.y, rotation: 0, scale: at.scale, duration: .19, ease: 'power3.out' }, .16);
            return rest;
        }

        function flip(tl, card, at, { quarter = .12, back: settle = .34, ease = land, extra } = {}) {
            const flipper = card.querySelector('.bo-flip');
            tl.to(flipper, { rotationY: 90, duration: quarter, ease: 'power2.in' }, at)
                .call(() => { ctx.reveal(card); extra?.(); }, null, `>`)
                .set(flipper, { rotationY: -90 })
                .to(flipper, { rotationY: 0, duration: settle, ease });
        }

        // Titre composé lettre à lettre sous la carte.
        function title(tl, at, kind, isNew) {
            const heading = banner.querySelector('strong');
            tl.call(() => {
                banner.dataset.kind = kind;
                heading.setAttribute('aria-label', ARTS[kind].title);
                heading.replaceChildren(...[...ARTS[kind].title].map(letter => {
                    const span = document.createElement('span');
                    span.setAttribute('aria-hidden', 'true');
                    span.textContent = letter === ' ' ? ' ' : letter;
                    return span;
                }));
                banner.querySelector('.bo-banner-note').textContent = isNew ? 'Nouvelle carte' : 'Déjà dans votre collection';
                banner.hidden = false;
                const letters = heading.children;
                if (kind === 'alt') gsap.fromTo(letters, { yPercent: 110, rotationX: -80, opacity: 0 }, { yPercent: 0, rotationX: 0, opacity: 1, duration: .55, stagger: .028, ease: 'back.out(2)' });
                else gsap.fromTo(letters, { x: index => (index - letters.length / 2) * 20, scale: 1.8, opacity: 0, filter: 'blur(8px)' }, { x: 0, scale: 1, opacity: 1, filter: 'blur(0px)', duration: .8, stagger: { each: .035, from: 'center' }, ease: 'expo.out' });
                gsap.fromTo(banner.querySelectorAll('i, .bo-banner-note'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: .6, delay: .25, ease: 'expo.out' });
            }, null, at);
        }

        // Contemplation : reflets et parallaxe tournent seuls jusqu'à ce que le joueur continue.
        function present(card, kind) {
            const tilted = card.querySelector('.bo-tilt');
            const sway = gsap.timeline({ repeat: -1, yoyo: true })
                .fromTo(tilted, { rotationY: -6, rotationX: 3 }, { rotationY: 7, rotationX: -3, duration: 2.8, ease: 'sine.inOut', immediateRender: false }, 0)
                .fromTo(card, { '--mx': '18%', '--my': '22%' }, { '--mx': '82%', '--my': '72%', duration: 2.8, ease: 'sine.inOut', immediateRender: false }, 0);
            gsap.from(sway, { timeScale: 0, duration: 1 });
            const motes = gsap.timeline({ repeat: -1, repeatDelay: .75 }).call(() => {
                const c = { x: s.x, y: s.y };
                fx.emit('orbit', { ...c, count: 3, color: ARTS[kind].colors[1], spreadX: s.hw * 1.55, spreadY: s.hh * .8 });
                fx.emit(kind === 'secret' ? 'flake' : kind === 'fullart' ? 'prism' : 'mote', { ...c, count: 4, color: ARTS[kind].colors[0], spreadX: s.hw * 1.6, spreadY: s.hh });
            }, null, .01);
            idle.push(sway, motes);
            card.onpointerenter = () => sway.pause();
            card.onpointerleave = () => sway.resume();
        }

        /* ---------- Invocation : introduction, montée, point culminant, résolution ---------- */

        function summon(tl, { tier, colors }, direction) {
            const c = center();
            const packRect = ctx.pointOf(front);
            const mouth = packRect.y - packRect.height * .37;
            const high = tier === 'alt' || tier === 'fullart' || tier === 'secret';
            const orb = { x: c.x, y: mouth };
            const zoom = ctx.zoom();
            const width = cards[0].offsetWidth, height = cards[0].offsetHeight;

            tl.addLabel('intro', 'rupture+=.18')
                .call(() => {
                    root.classList.add('is-cinematic');
                    sfx('summon-open');
                    Object.assign(s, tint(NEUTRAL), { x: c.x, y: mouth, beamY: mouth, hw: width / 2, hh: height / 2 });
                }, null, 'intro')
                .set(cards, { opacity: 0 }, 'intro')
                .to(stage, { '--dim': .92, duration: .6, ease: 'power2.out' }, 'intro')
                .to(rig, { scale: 1.08, rotationX: 7, duration: 1, ease: 'power2.inOut' }, 'intro')
                .fromTo(s, { beam: 0 }, { beam: 1, duration: .42, ease: 'power3.out', immediateRender: false }, 'intro')
                .to([front, back], { keyframes: { x: [0, -3, 3, -4, 4, -3, 2, 0] }, duration: .8, ease: 'none' }, 'intro');
            [0, .18, .36, .54].forEach((delay, i) => emit(tl, `intro+=${delay}`, 'ember', { x: c.x, y: mouth, count: 9 + i * 5, color: colors[1], spreadX: packRect.width * .36 }));

            // Montée : l'énergie quitte le paquet, décrit une courbe et se concentre au centre.
            tl.addLabel('rise', 'intro+=.5')
                .call(() => sfx('summon-riser'), null, 'rise')
                .to(orb, path([{ x: c.x - packRect.width * .34, y: c.y - 30 }, { x: c.x + packRect.width * .22, y: c.y - 92 }, { x: c.x, y: c.y }],
                    { duration: 1.15, ease: rise, onUpdate: () => { s.x = orb.x; s.y = orb.y; } }), 'rise')
                .fromTo(s, { core: 0, coreR: .1 }, { core: .95, coreR: .46, duration: 1.05, ease: 'power1.in', immediateRender: false }, 'rise')
                .to([front, back], { y: stage.clientHeight, rotation: -direction * 15, duration: .8, ease: 'power2.in' }, 'rise+=.12')
                .to(s, { beam: 0, duration: .45 }, 'rise+=.4')
                .to(s, { vortex: 1, rays: .42, duration: .95, ease: 'power1.in' }, 'rise+=.15')
                .fromTo(ambient, { scale: 1 }, { scale: 1.22, duration: 1.25, ease: 'power2.in', immediateRender: false }, 'rise');
            [.18, .36, .54, .72, .9].forEach((delay, i) => emit(tl, `rise+=${delay}`, 'converge', () => ({ x: orb.x, y: orb.y, count: 8 + i * 4, color: colors[i % 2], spreadX: Math.min(430, stage.clientWidth * .42) })));

            // Retenue d'un souffle, puis libération : la couleur révèle la meilleure carte présente.
            tl.addLabel('inhale', 'rise+=1.15')
                .to(s, { coreR: .13, core: 1, vortex: .3, rays: .08, duration: .2, ease: 'power2.in' }, 'inhale')
                .addLabel('climax', 'inhale+=.22')
                .call(() => {
                    sfx('summon-impact', high ? {} : { gain: .75 });
                    fx.emit('burst', { x: c.x, y: c.y, count: high ? 90 : 46, color: colors[0] });
                    fx.emit('burst', { x: c.x, y: c.y, count: high ? 40 : 16, color: colors[1] });
                    if (high) fx.emit('prism', { x: c.x, y: c.y, count: 34, color: colors[0], spreadX: width, spreadY: height * .5 });
                }, null, 'climax')
                .to(s, { ...tint(colors), duration: .12 }, 'climax')
                .to(s, { core: 1, coreR: .85, rays: high ? 1 : .6, vortex: 0, prism: high ? .85 : 0, duration: .14, ease: 'power4.out' }, 'climax')
                .set([front, back], { display: 'none' }, 'climax');
            shockwave(tl, 'climax', .85);
            strike(tl, 'climax', high ? 1 : .6);

            // Résolution : les cinq cartes se condensent depuis l'énergie, puis se stabilisent.
            tl.addLabel('form', 'climax+=.2')
                .set(deck, { y: 0, scale: zoom }, 'form')
                .call(() => sfx('summon-form'), null, 'form')
                .to(rig, { scale: 1, rotationX: 0, duration: .9, ease: 'power3.out' }, 'form')
                .to(ambient, { scale: 1, duration: .9, ease: 'power2.out' }, 'form');
            cards.forEach((card, i) => {
                const angle = -Math.PI / 2 + i * Math.PI * 2 / cards.length;
                const from = { x: Math.cos(angle) * width * 1.45, y: Math.sin(angle) * height * .85 };
                const at = `form+=${(cards.length - 1 - i) * .075}`;
                tl.set(card, { x: from.x, y: from.y, scale: .3, rotation: angle * 57 + 90, rotationX: 58 }, 'form')
                    .to(card, { opacity: 1, duration: .16 }, at)
                    .to(card, path([{ x: from.x * .45 - from.y * .5, y: from.y * .45 + from.x * .3 }, { x: 0, y: 0 }], { duration: .62, ease: 'power3.inOut' }), at)
                    .to(card, { scale: 1, rotation: 0, rotationX: 0, duration: .66, ease: 'back.out(1.25)' }, at);
            });
            tl.addLabel('settle', 'form+=.86')
                .call(() => {
                    sfx('card-place');
                    fx.emit('mote', { x: c.x, y: c.y, count: 18, color: colors[1], spreadX: width * zoom * .7, spreadY: height * zoom * .55 });
                }, null, 'settle')
                .to(s, { core: 0, rays: .16, prism: 0, duration: .55 }, 'settle-=.2')
                .to(stage, { '--dim': .35, duration: .5 }, 'settle')
                .to(deck, { keyframes: { rotation: [0, -1.4, .7, 0] }, duration: .45, ease: 'none' }, 'settle')
                .call(() => root.classList.remove('is-cinematic'), null, 'settle+=.2');
            return tl;
        }

        /* ---------- Révélations ---------- */

        // Classique : rapide et physique.
        function standard(tl, card) {
            const at = frame(card);
            aim(at);
            draw(tl, card, at, .42);
            tl.call(() => sfx('card-slide'), null, 0)
                .to(card.querySelector('.bo-tilt'), { rotationX: 10, rotationZ: -2, duration: .16 }, .12)
                .call(() => sfx('card-flip'), null, .3);
            flip(tl, card, .3, { extra: () => { sfx(ctx.info(card).profile.sound); ctx.sweep(card); } });
            tl.to(card.querySelector('.bo-tilt'), { rotationX: 0, rotationZ: 0, duration: .5, ease: 'elastic.out(1, .55)' }, '<')
                .to(stage, { '--dim': .35, duration: .3 }, 0)
                .to(s, { rays: ctx.info(card).profile.rank > 1 ? .16 : 0, ...tint(NEUTRAL), duration: .3 }, 0);
            return tl;
        }

        // Rares intermédiaires : une courte charge à leur couleur, proportionnée au rang.
        function intermediate(tl, card) {
            const { profile } = ctx.info(card);
            const at = frame(card), c = aim(at);
            const tilted = card.querySelector('.bo-tilt');
            const strong = profile.rank >= 5;
            const hold = .42 + profile.hold * .8;
            draw(tl, card, at, .5);
            tl.call(() => { sfx('card-slide'); sfx('charge-short', { delay: .2, rate: strong ? .88 : 1 }); }, null, 0)
                .to(s, { ...tint([profile.color, '#ffffff']), duration: .2 }, 0)
                .to(stage, { '--dim': .85, duration: .35 }, 0)
                .fromTo(s, { core: 0, coreR: .35 }, { core: .6, coreR: .66, duration: hold, ease: 'power2.in', immediateRender: false }, .3)
                .to(s, { rays: strong ? .75 : .45, fil: .55, duration: hold, ease: 'power1.in' }, .3)
                .to(tilted, { y: -10, scale: 1.05, rotationX: 7, duration: hold, ease: 'sine.in' }, .3);
            emit(tl, .35, 'converge', { x: c.x, y: c.y, count: strong ? 34 : 18, color: profile.color, spreadX: s.hw * 2.6 });
            const release = .3 + hold;
            tl.call(() => sfx('card-flip'), null, release);
            flip(tl, card, release, {
                extra: () => {
                    sfx(profile.sound);
                    ctx.sweep(card);
                    fx.emit('burst', { x: c.x, y: c.y, count: strong ? 44 : 22, color: profile.color });
                }
            });
            shockwave(tl, release + .1, .65, strong ? .8 : .5);
            if (strong) strike(tl, release + .1, .55);
            tl.to(tilted, { y: 0, scale: 1, rotationX: 0, duration: .55, ease: 'power3.out' }, release + .12)
                .to(s, { core: .16, rays: .24, fil: 0, duration: .8 }, release + .35)
                .to(stage, { '--dim': .55, duration: .6 }, release + .35);
            return tl;
        }

        // ALT : un coffre qui se charge. Isolation, accumulation, libération, contemplation.
        function alt(tl, card) {
            const { isNew } = ctx.info(card);
            const colors = ARTS.alt.colors;
            const at = frame(card), c = aim(at);
            const tilted = card.querySelector('.bo-tilt');
            const others = cards.filter(other => other !== card && other.parentElement === deck);
            const shake = { amount: 0 };

            // A. Isolation.
            tl.call(() => { root.classList.add('is-cinematic'); sfx('card-slide', { rate: .75 }); }, null, 0)
                .set(s, { ...tint(colors), coreR: .4 }, 0)
                .to(others, { y: at.height * .55, scale: .72, opacity: 0, duration: .8, ease: 'power2.inOut', stagger: .03 }, .1)
                .to(stage, { '--dim': .97, duration: .9 }, 0)
                .to(s, { rays: 0, core: 0, vortex: 0, duration: .3 }, 0)
                .to(card, { y: -at.height * .38, rotation: -5, duration: .55, ease: 'power2.inOut' }, 0)
                .to(card, { y: at.y, rotation: 0, scale: at.scale, duration: .65, ease: 'power3.inOut' }, .5)
                .fromTo(tilted, { rotationY: 0 }, { rotationY: -17, duration: .6, ease: 'sine.inOut', immediateRender: false }, .1)
                .to(tilted, { rotationY: 11, duration: .75, ease: 'sine.inOut' }, '>')
                .to(tilted, { rotationY: 0, duration: .7, ease: 'sine.inOut' }, '>')
                .fromTo(ambient, { scale: 1 }, { scale: 1.3, duration: 2.9, ease: 'sine.inOut', immediateRender: false }, 0);

            // B. Chargement : lumière, filaments, convergence, pulsations, vibration.
            tl.addLabel('charge', .65)
                .call(() => sfx('alt-charge'), null, 'charge')
                .to(s, { core: .9, coreR: .78, duration: 2.3, ease: 'power2.in' }, 'charge')
                .to(s, { rays: .8, duration: 2.1, ease: 'power1.in' }, 'charge+=.2')
                .to(s, { fil: 1, duration: 1.6, ease: 'power1.in' }, 'charge+=.35')
                .fromTo(card, { '--rim': 0 }, { '--rim': 1, duration: 2.2, ease: 'power1.in', immediateRender: false }, 'charge')
                .fromTo(shake, { amount: 0 }, {
                    amount: 3.4, duration: 1.7, ease: 'power2.in', immediateRender: false,
                    onUpdate() {
                        const t = this.time();
                        gsap.set(tilted, { x: Math.sin(t * 61) * shake.amount, rotationZ: Math.sin(t * 47) * shake.amount * .3 });
                    }
                }, 'charge+=.65');
            [.15, .5, .8, 1.1, 1.35, 1.6, 1.8, 2].forEach((delay, i) => emit(tl, `charge+=${delay}`, 'converge', { x: c.x, y: c.y, count: 7 + i * 3, color: colors[i % 2], spreadX: Math.min(400, stage.clientWidth * .45) }));
            // Pulsations qui se referment sur la carte, de plus en plus rapprochées.
            [.55, 1.35, 1.9].forEach(delay => {
                tl.fromTo(s, { shock: .62 }, { shock: .14, duration: .48, ease: 'power2.in', immediateRender: false }, `charge+=${delay}`)
                    .fromTo(s, { shockA: 0 }, { shockA: .42, duration: .24, yoyo: true, repeat: 1, immediateRender: false }, `charge+=${delay}`);
            });

            tl.addLabel('inhale', 'charge+=2.4')
                .set(shake, { amount: 0 }, 'inhale')
                .set(tilted, { x: 0, rotationZ: 0 }, 'inhale')
                .to(s, { coreR: .2, rays: .06, duration: .24, ease: 'power3.in' }, 'inhale')
                .to(card, { scale: at.scale * .93, duration: .24, ease: 'power2.in' }, 'inhale');

            // C. Révélation.
            tl.addLabel('release', 'inhale+=.27')
                .call(() => {
                    sfx('alt-impact');
                    sfx('alt-signature', { delay: .22 });
                    fx.emit('burst', { x: c.x, y: c.y, count: 80, color: colors[0] });
                    fx.emit('prism', { x: c.x, y: c.y, count: 30, color: colors[1], spreadX: s.hw, spreadY: s.hh * .6 });
                }, null, 'release')
                .to(s, { core: 1, coreR: 1.15, rays: 1, duration: .12, ease: 'power4.out' }, 'release')
                .to(card, { scale: at.scale * 1.13, duration: .24, ease: 'power3.out' }, 'release')
                .fromTo(tilted, { rotationZ: 0 }, { rotationZ: 7, duration: .18, ease: 'power2.out', immediateRender: false }, 'release')
                .to(tilted, { rotationZ: 0, duration: .75, ease: 'elastic.out(1, .5)' }, 'release+=.18')
                .to(card, { scale: at.scale, duration: .7, ease: 'power3.inOut' }, 'release+=.4');
            shockwave(tl, 'release', 1);
            strike(tl, 'release', 1);
            flip(tl, card, 'release', { quarter: .15, back: .72, extra: () => ctx.sweep(card, 1.2) });
            title(tl, 'release+=.5', 'alt', isNew);

            // D. Présentation.
            tl.to(s, { core: .3, coreR: .86, rays: .24, fil: .3, duration: 1 }, 'release+=.45')
                .to(stage, { '--dim': .9, duration: .8 }, 'release+=.45')
                .to(ambient, { scale: 1, duration: 1 }, 'release+=.4')
                .call(() => present(card, 'alt'), null, 'release+=1.05');
            return tl;
        }

        /* ---------- Full art (et Secrète, même partition en or) ---------- */

        // Lézardes lumineuses sur le dos : l'illustration semble enfermée dans la carte.
        function cracks(card) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('class', 'bo-cracks');
            svg.setAttribute('viewBox', '0 0 100 140');
            svg.setAttribute('preserveAspectRatio', 'none');
            const groups = [0, 1, 2].map(wave => {
                const lines = [0, 1].map(side => {
                    let angle = wave * 2.1 + side * Math.PI + random(-.4, .4), x = 50, y = 66;
                    const points = [`${x},${y}`];
                    for (let k = 0; k < 7; k++) {
                        angle += random(-.55, .55);
                        x += Math.cos(angle) * random(7, 13);
                        y += Math.sin(angle) * random(8, 15);
                        points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
                    }
                    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
                    line.setAttribute('points', points.join(' '));
                    line.setAttribute('pathLength', '1');
                    svg.appendChild(line);
                    return line;
                });
                return lines;
            });
            card.querySelector('.bo-face-back').appendChild(svg);
            temporary.push(svg);
            return groups;
        }

        // Le dos vole en éclats : triangles découpés dans de vraies copies du dos.
        function shards(card) {
            const COLS = 3, ROWS = 4, source = card.querySelector('.bo-face-back');
            const grid = Array.from({ length: ROWS + 1 }, (_, r) => Array.from({ length: COLS + 1 }, (_, c) => [
                c / COLS * 100 + (c > 0 && c < COLS ? random(-9, 9) : 0),
                r / ROWS * 100 + (r > 0 && r < ROWS ? random(-7, 7) : 0)
            ]));
            const pieces = [];
            for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
                const [a, b, d, e] = [grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]];
                [[a, b, d], [a, d, e]].forEach(triangle => {
                    const piece = document.createElement('div');
                    piece.className = 'bo-shard';
                    piece.setAttribute('aria-hidden', 'true');
                    piece.innerHTML = source.innerHTML;
                    piece.querySelector('.bo-cracks')?.remove();
                    // Les éclats gardent l'aspect du dos au moment de la rupture, sans matériau propre.
                    piece.dataset.fxSkip = 'true';
                    const painted = source.querySelectorAll('.tcg-fx');
                    piece.querySelectorAll('.tcg-fx').forEach((canvas, n) => {
                        const from = painted[n];
                        if (!from?.width) return;
                        canvas.width = from.width;
                        canvas.height = from.height;
                        canvas.getContext('2d').drawImage(from, 0, 0);
                    });
                    piece.style.clipPath = `polygon(${triangle.map(([x, y]) => `${x}% ${y}%`).join(',')})`;
                    const mx = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3, my = (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3;
                    piece.style.transformOrigin = `${mx}% ${my}%`;
                    piece.dataset.dx = (mx - 50) / 50;
                    piece.dataset.dy = (my - 48) / 50;
                    card.appendChild(piece);
                    pieces.push(piece);
                });
            }
            temporary.push(...pieces);
            return pieces;
        }

        function fullArt(tl, card, kind = 'fullart') {
            const { isNew, profile } = ctx.info(card);
            const colors = ARTS[kind].colors;
            const at = frame(card), c = aim(at);
            const tilted = card.querySelector('.bo-tilt'), flipper = card.querySelector('.bo-flip');
            const others = cards.filter(other => other !== card && other.parentElement === deck);
            const art = card.querySelector('.bo-face-front .tcg-card-art img');
            const crackGroups = cracks(card);

            // Isolation : la carte décrit un arc en montrant son épaisseur.
            tl.call(() => { root.classList.add('is-cinematic'); sfx('card-slide', { rate: .7 }); if (art) backdrop.querySelector('img').src = art.currentSrc || art.src; }, null, 0)
                .set(s, { ...tint(colors), coreR: .3 }, 0)
                .to(others, { x: index => (index % 2 ? 1 : -1) * at.width * 1.1, opacity: 0, rotation: index => (index % 2 ? 14 : -14), duration: .75, ease: 'power3.in', stagger: .04 }, 0)
                .to(stage, { '--dim': 1, duration: .8 }, 0)
                .to(s, { rays: 0, core: 0, vortex: 0, duration: .3 }, 0)
                .to(card, path([{ x: -at.width * .5, y: -at.height * .42 }, { x: at.width * .26, y: -at.height * .2 }, { x: 0, y: at.y }], { duration: 1.15, ease: 'power2.inOut' }), 0)
                .to(card, { scale: at.scale * .94, duration: 1.15, ease: 'power2.inOut' }, 0)
                .fromTo(tilted, { rotationY: -42, rotationZ: -9 }, { rotationY: 0, rotationZ: 0, duration: 1.4, ease: 'power3.out', immediateRender: false }, .05);

            // Transformation du décor : une porte prismatique s'ouvre derrière la carte.
            tl.addLabel('gate', .7)
                .call(() => sfx('fa-charge'), null, 'gate')
                .fromTo(s, { portal: 0 }, { portal: 1, duration: 1.7, ease: 'power2.inOut', immediateRender: false }, 'gate')
                .to(s, { aurora: .9, duration: 1.9, ease: 'power1.in' }, 'gate+=.2')
                .to(s, { core: .5, coreR: .55, duration: 2.2, ease: 'power1.in' }, 'gate')
                .fromTo(rings, { opacity: 0, scale: .45, rotation: -35 }, { opacity: 1, scale: 1, rotation: 0, duration: 1.2, ease: 'power3.out', immediateRender: false }, 'gate+=.25')
                .call(() => idle.push(gsap.to(rings.map(ring => ring.querySelector('g')), { strokeDashoffset: -360, duration: 9, repeat: -1, ease: 'none' })), null, 'gate+=.25')
                .fromTo(card, { '--rim': 0 }, { '--rim': 1, duration: 2.2, ease: 'power1.in', immediateRender: false }, 'gate');
            [.2, .7, 1.2, 1.7].forEach((delay, i) => emit(tl, `gate+=${delay}`, 'orbit', { x: c.x, y: c.y, count: 9 + i * 3, color: colors[i % 2], spreadX: s.hw * 1.65, spreadY: s.hh * .75 }));

            // La carte se fend en trois temps, chaque fois plus fort.
            tl.addLabel('crack', 'gate+=1.25');
            crackGroups.forEach((lines, i) => {
                const when = `crack+=${[0, .46, .82][i]}`;
                tl.call(() => { sfx('fa-crack', { rate: 1 + i * .09, gain: .7 + i * .15 }); fx.emit('burst', { x: c.x, y: c.y, count: 8 + i * 6, color: colors[1] }); }, null, when)
                    .fromTo(lines, { strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, duration: .24, ease: 'power3.out', immediateRender: false }, when)
                    .to(tilted, { keyframes: { x: [0, -5, 4, -2, 0].map(v => v * (1 + i * .5)), rotationZ: [0, -1.5, 1, 0, 0].map(v => v * (1 + i * .5)) }, duration: .28, ease: 'none' }, when)
                    .to(s, { fil: .35 + i * .3, core: .55 + i * .18, rays: .15 + i * .2, duration: .2 }, when);
            });

            tl.addLabel('inhale', 'crack+=1.1')
                .to(rings, { scale: .74, duration: .26, ease: 'power3.in' }, 'inhale')
                .to(s, { portal: .5, aurora: .35, coreR: .16, rays: .05, duration: .26, ease: 'power3.in' }, 'inhale')
                .to(card, { scale: at.scale * .9, duration: .26, ease: 'power2.in' }, 'inhale');

            // Éclatement : le dos se brise, l'illustration sort de la carte et gagne le décor.
            tl.addLabel('shatter', 'inhale+=.3')
                .call(() => {
                    sfx('fa-shatter');
                    sfx('fa-bloom', { delay: .12 });
                    if (kind === 'secret') { sfx(profile.sound, { delay: .35 }); fx.emit('flake', { x: stage.clientWidth / 2, y: 0, count: 110, color: colors[0], spreadX: stage.clientWidth * .45 }); }
                    const pieces = shards(card);
                    ctx.reveal(card);
                    gsap.to(pieces, {
                        x: i => Number(pieces[i].dataset.dx) * at.width * random(.9, 1.9),
                        y: i => Number(pieces[i].dataset.dy) * at.height * random(.55, 1.2) + random(-30, 50),
                        rotationX: () => random(-170, 170), rotationY: () => random(-170, 170), rotation: () => random(-90, 90),
                        scale: () => random(.45, 1.15), duration: 1.15, ease: 'power3.out'
                    });
                    gsap.to(pieces, { opacity: 0, duration: .45, delay: .55, stagger: .008 });
                    if (art) {
                        const echo = art.cloneNode();
                        echo.className = 'bo-echo';
                        echo.alt = '';
                        stage.appendChild(echo);
                        temporary.push(echo);
                        gsap.fromTo(echo, { left: c.x, top: c.y, width: s.hw * 2, xPercent: -50, yPercent: -50, scale: .9, opacity: .6 },
                            { scale: 2.6, opacity: 0, duration: 1.3, ease: 'power2.out' });
                    }
                    fx.emit('burst', { x: c.x, y: c.y, count: 100, color: colors[0] });
                    fx.emit('prism', { x: c.x, y: c.y, count: 46, color: colors[1], spreadX: s.hw * 1.3, spreadY: s.hh * .7 });
                    ctx.sweep(card, 1.4);
                }, null, 'shatter')
                .fromTo(flipper, { scale: 1.2, filter: 'brightness(2.4) saturate(1.5)' }, { scale: 1, filter: 'brightness(1) saturate(1)', duration: .95, ease: 'power3.out', immediateRender: false, clearProps: 'filter' }, 'shatter')
                .fromTo(card.querySelector('.bo-face-front'), { clipPath: 'circle(6% at 50% 46%)' }, { clipPath: 'circle(95% at 50% 46%)', duration: .6, ease: 'power2.out', immediateRender: false, clearProps: 'clipPath' }, 'shatter')
                .to(card, { scale: at.scale * 1.12, duration: .3, ease: 'power4.out' }, 'shatter')
                .to(card, { scale: at.scale, duration: .85, ease: 'power3.inOut' }, 'shatter+=.4')
                .to(rings, { scale: 1.7, opacity: 0, duration: .7, ease: 'power3.out' }, 'shatter')
                .to(s, { core: 1, coreR: 1.2, rays: 1, prism: 1, portal: 1, aurora: 1, fil: 0, duration: .14, ease: 'power4.out' }, 'shatter')
                .fromTo(backdrop, { opacity: 0, scale: 1.45 }, { opacity: .55, scale: 1.12, duration: 1.8, ease: 'power3.out', immediateRender: false }, 'shatter+=.05');
            shockwave(tl, 'shatter', .95);
            shockwave(tl, 'shatter+=.5', 1.1, .55);
            strike(tl, 'shatter', 1.15);
            title(tl, 'shatter+=.65', kind, isNew);

            // Contemplation : le décor reste transformé, plus calme.
            tl.to(s, { core: .18, coreR: .9, rays: .2, prism: .22, portal: .34, aurora: .42, duration: 1.3 }, 'shatter+=.55')
                .to(rings, { scale: 1.08, opacity: .6, duration: 1.1, ease: 'power2.out' }, 'shatter+=.9')
                .call(() => present(card, kind), null, 'shatter+=1.35');
            return tl;
        }

        // Retour au calme avant la carte suivante ou le récapitulatif.
        function reset() {
            idle.splice(0).forEach(animation => animation.kill());
            temporary.forEach(node => node.remove());
            temporary = [];
            cards.forEach(card => {
                card.onpointerenter = card.onpointerleave = null;
                card.style.removeProperty('--rim');
            });
            root.classList.remove('is-cinematic');
            banner.hidden = true;
            gsap.set(flash, { opacity: 0 });
            gsap.set([ambient, ...rings, rig], { clearProps: 'transform' });
            gsap.to([backdrop, ...rings], { opacity: 0, duration: .3, overwrite: 'auto' });
            vfx.calm();
        }

        return { summon, standard, intermediate, alt, fullart: fullArt, secret: (tl, card) => fullArt(tl, card, 'secret'), reset };
    }

    window.worldsBoosterSequences = { create };
})();
