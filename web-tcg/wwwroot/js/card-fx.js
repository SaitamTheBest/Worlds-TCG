/* Moteur des matériaux : un seul contexte WebGL partagé, recopié dans deux calques 2D par carte.
   Au repos une carte n'a aucun calque (film CSS) : ils naissent au survol, à l'inspection ou à la
   révélation puis sont retirés. L'éclairage vient de l'orientation réelle de la carte (transformations GSAP des ancêtres comprises). */
(function () {
    'use strict';
    if (window.worldsCardFx) return;

    const materials = window.worldsCardMaterials, shader = window.worldsCardShader;
    if (!materials || !shader) return;

    const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        || document.documentElement.dataset.fxReduced === 'true';
    const gsap = () => window.gsap;
    const ASPECT = 88 / 63, MIN_WIDTH = 84, REST = [-.09, .07];
    const states = new WeakMap(), active = new Set(), engaged = new Set(), queue = new Set();
    const images = new Map();
    // Appareil modeste ou économie de données : pas de WebGL au survol.
    const lite = () => window.navigator?.connection?.saveData === true
        || (window.navigator?.deviceMemory || 8) <= 2 || (window.navigator?.hardwareConcurrency || 8) <= 2;
    let gl = null, glCanvas = null, program = null, uniforms = {}, textures = new Map(), scheduled = false, running = false;
    let quality = 1, slow = 0, lastFrame = 0;

    /* ---------- WebGL ---------- */

    function init() {
        if (gl) return true;
        if (gl === false) return false;
        glCanvas = document.createElement('canvas');
        gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
        if (!gl || !compile()) { gl = false; return false; }
        glCanvas.addEventListener('webglcontextlost', event => { event.preventDefault(); textures = new Map(); program = null; });
        glCanvas.addEventListener('webglcontextrestored', () => { if (compile()) engaged.forEach(invalidate); });
        return true;
    }

    function compile() {
        gl.getExtension('OES_standard_derivatives');
        const build = (type, source) => {
            const item = gl.createShader(type);
            gl.shaderSource(item, source);
            gl.compileShader(item);
            if (gl.getShaderParameter(item, gl.COMPILE_STATUS)) return item;
            console.warn('card-fx', gl.getShaderInfoLog(item));
            return null;
        };
        const vs = build(gl.VERTEX_SHADER, shader.vertex), fs = build(gl.FRAGMENT_SHADER, shader.fragment);
        if (!vs || !fs) return false;
        program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('card-fx', gl.getProgramInfoLog(program)); return false; }
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const at = gl.getAttribLocation(program, 'a');
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
        uniforms = new Proxy({}, { get: (cache, name) => cache[name] ??= gl.getUniformLocation(program, name) });
        ['uArt', 'uZones', 'uMaskA', 'uMaskB'].forEach((name, unit) => gl.uniform1i(uniforms[name], unit));
        return true;
    }

    // Textures partagées entre cartes (même illustration, même masque), bornées en nombre.
    function texture(key, source) {
        let item = textures.get(key);
        if (item) { textures.delete(key); textures.set(key, item); return item; }
        item = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, item);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        try {
            if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
            else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
        } catch { gl.deleteTexture(item); return null; }       // image d'une autre origine
        textures.set(key, item);
        if (textures.size > 40) {
            const [oldest, old] = textures.entries().next().value;
            gl.deleteTexture(old);
            textures.delete(oldest);
        }
        return item;
    }

    function image(url, done) {
        let entry = images.get(url);
        if (!entry) {
            entry = { img: new window.Image(), waiting: new Set() };
            entry.img.onload = () => { entry.waiting.forEach(callback => callback()); entry.waiting.clear(); };
            entry.img.src = url;
            images.set(url, entry);
        }
        if (entry.img.complete && entry.img.naturalWidth) return entry.img;
        entry.waiting.add(done);
        return null;
    }

    // Illustration réduite à une taille raisonnable pour la carte graphique.
    function artSource(img) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas;
    }

    /* ---------- Géométrie de la carte ---------- */

    // Position d'un élément dans la carte, indépendante des transformations 3D en cours.
    function box(element, card) {
        let x = 0, y = 0;
        for (let node = element; node && node !== card; node = node.offsetParent) {
            const transform = window.getComputedStyle(node).transform;
            const matrix = transform === 'none' ? null : new window.DOMMatrixReadOnly(transform);
            x += node.offsetLeft + (matrix?.m41 || 0);
            y += node.offsetTop + (matrix?.m42 || 0);
        }
        return { x, y, w: element.offsetWidth, h: element.offsetHeight };
    }

    const TEXT = '.tcg-card-type-banner, .tcg-card-stat, .tcg-card-ability, .tcg-card-name, .tcg-card-region, .tcg-card-bottom-meta, .tcg-card-back__brand, .tcg-card-back__logo';

    // Masque de zones déduit de la mise en page : rouge = fenêtre d'illustration, vert = textes.
    function zones(state) {
        const card = state.element, width = card.offsetWidth, height = card.offsetHeight;
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = Math.round(160 * ASPECT);
        const pen = canvas.getContext('2d');
        pen.fillStyle = '#000';
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.globalCompositeOperation = 'lighter';
        const k = canvas.width / width;
        const paint = (element, colour) => {
            const r = box(element, card);
            pen.fillStyle = colour;
            pen.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
        };
        const art = card.querySelector('.tcg-card-art');
        let rect = [0, 0, 1, 1];
        if (art) {
            const r = box(art, card);
            rect = [r.x / width, r.y / height, r.w / width, r.h / height];
            paint(art, '#f00');
        }
        card.querySelectorAll(TEXT).forEach(element => paint(element, '#0f0'));
        state.zones = canvas;
        state.artRect = rect;
        state.zonesKey = `zones:${state.id}:${++state.version}`;
    }

    function maskChannels(state, key, names) {
        const masks = state.config.masks;
        const urls = names.map(name => masks[name]);
        if (!urls.some(Boolean)) return { texture: texture('blank'), has: [0, 0, 0] };
        const loaded = urls.map(url => url ? image(url, () => invalidate(state)) : null);
        const id = `${key}:${urls.map((url, i) => url && loaded[i] ? url : '').join('|')}`;
        let canvas = null;
        if (!textures.has(id)) {
            canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = Math.round(512 * ASPECT);
            const pen = canvas.getContext('2d'), layer = document.createElement('canvas').getContext('2d');
            layer.canvas.width = canvas.width;
            layer.canvas.height = canvas.height;
            pen.fillStyle = '#000';
            pen.fillRect(0, 0, canvas.width, canvas.height);
            pen.globalCompositeOperation = 'lighter';
            loaded.forEach((img, i) => {
                if (!img) return;
                layer.globalCompositeOperation = 'source-over';
                layer.drawImage(img, 0, 0, canvas.width, canvas.height);
                layer.globalCompositeOperation = 'multiply';
                layer.fillStyle = ['#f00', '#0f0', '#00f'][i];
                layer.fillRect(0, 0, canvas.width, canvas.height);
                pen.drawImage(layer.canvas, 0, 0);
            });
        }
        return { texture: texture(id, canvas), has: loaded.map(img => img ? 1 : 0) };
    }

    /* ---------- Rendu ---------- */

    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

    // Orientation réelle : produit des transformations de la carte et de ses ancêtres.
    function orientation(element) {
        let matrix = new window.DOMMatrix();
        for (let node = element, depth = 0; node && depth < 7; node = node.parentElement, depth++) {
            const transform = window.getComputedStyle(node).transform;
            if (transform && transform !== 'none') matrix = new window.DOMMatrix(transform).multiply(matrix);
        }
        // Normale de la face : troisième colonne de la matrice.
        const length = Math.hypot(matrix.m31, matrix.m32, matrix.m33) || 1;
        const clamp = value => Math.max(-.75, Math.min(.75, value));
        return [clamp(matrix.m31 / length), clamp(matrix.m32 / length)];
    }

    function render(state, time) {
        const card = state.element;
        const cssWidth = card.offsetWidth;
        if (!state.layers || !card.isConnected || cssWidth < MIN_WIDTH || !init() || !program) return;
        if (state.width !== cssWidth) { state.width = cssWidth; state.zones = null; }
        if (!state.zones) zones(state);

        const high = active.has(state);
        const ratio = high ? Math.min(window.devicePixelRatio || 1, 2) * quality : 2; // vignettes suréchantillonnées : sinon les gravures moirent
        const width = Math.round(Math.min(high ? 760 : 380, cssWidth * ratio));
        const height = Math.round(width * ASPECT);
        if (glCanvas.width < width || glCanvas.height < height) {
            glCanvas.width = Math.max(glCanvas.width, width);
            glCanvas.height = Math.max(glCanvas.height, height);
        }

        const art = card.querySelector('.tcg-card-art img');
        let artTexture = texture('blank'), hasArt = 0, fit = [0, 0, 1, 1];
        if (art) {
            const url = art.currentSrc || art.src;
            const img = url ? image(url, () => invalidate(state)) : null;
            if (img) {
                const key = `art:${url}`;
                const loaded = texture(key, textures.has(key) ? null : artSource(img));
                if (loaded) {
                    artTexture = loaded;
                    hasArt = 1;
                    // Reproduit object-fit: cover pour lire l'image au bon endroit.
                    const boxRatio = state.artRect[2] / (state.artRect[3] * ASPECT), imageRatio = img.naturalWidth / img.naturalHeight;
                    const sx = Math.min(1, boxRatio / imageRatio), sy = Math.min(1, imageRatio / boxRatio);
                    fit = [(1 - sx) / 2, (1 - sy) / 2, sx, sy];
                }
            }
        }
        const maskA = maskChannels(state, 'a', ['holo', 'metal', 'gloss']);
        const maskB = maskChannels(state, 'b', ['texture', 'relief', 'border']);
        const bind = (unit, item) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, item); };
        const zoneTexture = texture(state.zonesKey, state.zones);
        bind(0, artTexture);
        bind(1, zoneTexture);
        bind(2, maskA.texture);
        bind(3, maskB.texture);

        // Lumière : orientation de la carte, pointeur, puis lente ronde quand la carte est présentée.
        const config = state.config;
        const turned = state.forcedTilt || orientation(card);
        const speed = config.animationSpeed;
        const orbit = state.autoWeight || 0;
        const rest = high ? 0 : 1;
        const tilt = [
            turned[0] * 1.15 + state.pointer[0] + REST[0] * rest + Math.sin(time * .85 * speed + state.phase) * .3 * orbit,
            turned[1] * 1.15 + state.pointer[1] + REST[1] * rest + Math.cos(time * .6 * speed + state.phase) * .17 * orbit
        ];

        const u = uniforms;
        gl.uniform4fv(u.uArtRect, state.artRect);
        gl.uniform4fv(u.uArtFit, fit);
        const z = config.zones;
        gl.uniform4f(u.uZoneWeight, z.art, z.frame, z.body, z.text);
        gl.uniform3fv(u.uTint, rgb(config.tint));
        gl.uniform3fv(u.uHasMaskA, maskA.has);
        gl.uniform3fv(u.uHasMaskB, maskB.has);
        gl.uniform2f(u.uTilt, tilt[0], tilt[1]);
        gl.uniform2fv(u.uLight, config.lightDirection);
        gl.uniform1f(u.uHasArt, hasArt);
        gl.uniform1f(u.uPattern, materials.PATTERNS.indexOf(config.pattern));
        gl.uniform1f(u.uPx, 1 / width);
        gl.uniform1f(u.uBoost, state.boost);
        gl.uniform1f(u.uReveal, state.reveal);
        gl.uniform1f(u.uSeed, state.seed);
        const gain = state.pinned ? 1 : materials.GAIN[state.mode] ?? materials.GAIN.rest;
        gl.uniform1f(u.uFoil, config.foilIntensity * gain);
        gl.uniform1f(u.uSpec, config.specularIntensity * gain);
        gl.uniform1f(u.uSharp, config.reflectionSharpness);
        gl.uniform1f(u.uMetal, config.metallic);
        gl.uniform1f(u.uRough, config.roughness);
        gl.uniform1f(u.uIrid, config.iridescenceIntensity);
        gl.uniform1f(u.uChroma, config.chromaticShift);
        gl.uniform1f(u.uTexture, config.textureIntensity);
        gl.uniform1f(u.uEmboss, config.embossDepth);
        gl.uniform1f(u.uContour, config.contour);
        gl.uniform1f(u.uScale, config.patternScale);

        gl.viewport(0, 0, width, height);
        state.layers.forEach((layer, pass) => {
            if (layer.canvas.width !== width) { layer.canvas.width = width; layer.canvas.height = height; }
            gl.uniform1f(u.uPass, pass);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            layer.pen.drawImage(glCanvas, 0, glCanvas.height - height, width, height, 0, 0, width, height);
        });
        // Le cadre irisé des cartes suit la même lumière.
        card.style.setProperty('--tcg-holo-angle', `${Math.round((tilt[0] + tilt[1]) * 220)}deg`);
    }

    function invalidate(state) {
        if (!state || !engaged.has(state) || active.has(state)) return;
        queue.add(state);
        schedule();
    }

    // Les cartes au repos se dessinent par petits lots pour ne pas figer le défilement.
    function schedule() {
        if (scheduled || !queue.size) return;
        scheduled = true;
        window.requestAnimationFrame(() => {
            scheduled = false;
            let budget = 4;
            for (const state of queue) {
                queue.delete(state);
                if (state.visible) render(state, 0);
                if (!--budget) break;
            }
            schedule();
        });
    }

    function frame() {
        if (!active.size || document.hidden) { running = false; return; }
        const now = window.performance.now();
        // Appareil à la peine : la définition baisse, jamais l'inverse en cours de route.
        slow = lastFrame && now - lastFrame > 26 ? slow + 1 : Math.max(0, slow - 1);
        if (slow > 40 && quality > .65) { quality -= .2; slow = 0; }
        lastFrame = now;
        active.forEach(state => {
            if (!state.element.isConnected) { release(state); return; }
            if (state.visible) render(state, now / 1000);
        });
        window.requestAnimationFrame(frame);
    }

    // Calques et observateurs n'existent que le temps où la carte en a besoin.
    function engage(state) {
        if (state.layers || !init()) return;
        const element = state.element;
        state.layers = ['tcg-fx tcg-fx--foil', 'tcg-fx tcg-fx--light'].map(className => {
            const canvas = document.createElement('canvas');
            canvas.className = className;
            canvas.setAttribute('aria-hidden', 'true');
            canvas.width = canvas.height = 0;
            element.appendChild(canvas);
            return { canvas, pen: canvas.getContext('2d') };
        });
        if (state.config.blend) state.layers[0].canvas.style.mixBlendMode = state.config.blend;
        element.dataset.fx = 'gl';
        state.visible = true;
        state.zones = null;
        engaged.add(state);
        observer?.observe(element);
        resize?.observe(element);
    }

    function release(state) {
        active.delete(state);
        queue.delete(state);
        engaged.delete(state);
        observer?.unobserve(state.element);
        resize?.unobserve(state.element);
        state.layers?.forEach(layer => { layer.canvas.width = layer.canvas.height = 0; layer.canvas.remove(); });
        state.layers = null;
        state.zones = null;
        delete state.element.dataset.fx;
        state.element.style.removeProperty('--tcg-holo-angle');
    }

    // Les cartes présentées ou réglées à la main restent dessinées au repos.
    const keeps = state => state.pinned || state.mode === 'cinematic' || state.mode === 'inspection';

    function activate(state) {
        engage(state);
        if (!state.layers) return;
        active.add(state);
        queue.delete(state);
        if (running) return;
        running = true;
        lastFrame = 0;
        window.requestAnimationFrame(frame);
    }

    function settle(state) {
        if (state.live || state.hover) return;
        active.delete(state);
        if (keeps(state) && state.element.isConnected) invalidate(state);
        else release(state);
    }

    /* ---------- Cartes ---------- */

    let counter = 0;
    const observer = 'IntersectionObserver' in window ? new window.IntersectionObserver(entries => entries.forEach(entry => {
        const state = states.get(entry.target);
        if (!state) return;
        state.visible = entry.isIntersecting;
        if (entry.isIntersecting) {
            if (active.has(state)) activate(state); else invalidate(state);
        } else {
            queue.delete(state);
            // Hors écran : la mémoire des calques est rendue.
            state.layers?.forEach(layer => { layer.canvas.width = layer.canvas.height = 0; });
        }
    }), { rootMargin: '200px' }) : null;

    const resize = 'ResizeObserver' in window ? new window.ResizeObserver(entries => entries.forEach(entry => {
        const state = states.get(entry.target);
        if (state) { state.zones = null; invalidate(state); }
    })) : null;

    function attach(element) {
        if (states.has(element)) return states.get(element);
        if (element.closest('[data-fx-skip], template')) return null;
        // Un clone emporte des calques vides : on repart de zéro.
        element.querySelectorAll(':scope > .tcg-fx').forEach(node => node.remove());
        const description = materials.describe(element);
        const config = materials.resolve(materials.materialFor(description), description);
        element.dataset.material = config.id;
        if (!init()) { element.dataset.fx = 'css'; return null; }

        const seed = [...(description.setCode || '')].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 17 / 37;
        const state = {
            element, description, config, layers: null, mode: materials.modeOf(element), pinned: false, visible: true, seed, id: ++counter, version: 0, width: 0, zones: null,
            artRect: [0, 0, 1, 1], pointer: [0, 0], boost: 0, reveal: 1, autoWeight: 0, forcedTilt: null,
            phase: (counter % 7) * .9, live: false, hover: false
        };
        states.set(element, state);
        bindPointer(state);
        // Vue détaillée : la carte est mise en valeur sans qu'on y touche.
        if (state.mode === 'inspection') live(element, true);
        else if (state.mode === 'cinematic') { engage(state); invalidate(state); }
        return state;
    }

    // Survol et toucher : inclinaison amortie (GSAP quickTo) et lumière liée à l'angle.
    function bindPointer(state) {
        const element = state.element;
        const host = element.closest('.bo-card');         // l'ouverture de booster pilote déjà l'inclinaison
        let tilting = null;

        function start() {
            if (reduced() || state.mode === 'gameplay' || (state.mode === 'rest' && lite())) return;
            state.hover = true;
            activate(state);
            const g = gsap();
            if (!g || host || element.closest('[data-fx-no-tilt]')) return;
            const own = window.getComputedStyle(element).transform;
            // Une carte déjà transformée par sa page n'est pas déplacée : seule la lumière réagit.
            if (!element.dataset.fxTilting && own !== 'none' && !new window.DOMMatrixReadOnly(own).isIdentity) return;
            element.dataset.fxTilting = 'true';
            g.killTweensOf(element);
            g.set(element, { transformPerspective: 900 });
            tilting = {
                x: g.quickTo(element, 'rotationX', { duration: .45, ease: 'power3.out' }),
                y: g.quickTo(element, 'rotationY', { duration: .45, ease: 'power3.out' })
            };
            g.to(element, { scale: 1.035, duration: .45, ease: 'power3.out' });
        }

        state.start = start;
        function move(event) {
            if (reduced()) return;
            if (!state.hover) start();
            if (!state.hover) return;
            const r = element.getBoundingClientRect();
            const x = Math.max(-.5, Math.min(.5, (event.clientX - r.left) / r.width - .5));
            const y = Math.max(-.5, Math.min(.5, (event.clientY - r.top) / r.height - .5));
            const amount = state.config.tiltIntensity;
            if (tilting) {
                tilting.y(x * amount * 2);
                tilting.x(-y * amount * 1.6);
                state.pointer = [x * .22, y * .18];
            } else {
                state.pointer = [x * .75, y * .6];
            }
        }

        function end() {
            if (!state.hover) return;
            const g = gsap();
            const finish = () => { state.hover = false; settle(state); };
            if (!g) { state.pointer = [0, 0]; finish(); return; }
            const from = { x: state.pointer[0], y: state.pointer[1] };
            g.to(from, { x: 0, y: 0, duration: .7, ease: 'power3.out', onUpdate: () => { state.pointer = [from.x, from.y]; } });
            if (!tilting) { g.delayedCall(.75, finish); return; }
            tilting = null;
            g.to(element, {
                rotationX: 0, rotationY: 0, scale: 1, duration: .8, ease: 'elastic.out(1, .7)', overwrite: true,
                onComplete: () => { g.set(element, { clearProps: 'transform' }); delete element.dataset.fxTilting; finish(); }
            });
        }

        element.addEventListener('pointerenter', start);
        element.addEventListener('pointermove', move, { passive: true });
        element.addEventListener('pointerleave', end);
        element.addEventListener('pointercancel', end);
        element.addEventListener('pointerup', event => { if (event.pointerType === 'touch') end(); });
    }

    /* ---------- API ---------- */

    const find = element => element?.matches?.('.tcg-card, .tcg-card-back') ? element : element?.querySelector?.('.tcg-card, .tcg-card-back');
    const stateOf = element => { const card = find(element); return card ? attach(card) : null; };

    // Présentation : rendu continu et ronde lumineuse.
    function live(element, on, { auto = true } = {}) {
        const state = stateOf(element);
        if (!state) return;
        state.live = on && !reduced();
        const g = gsap();
        const target = state.live && auto ? 1 : 0;
        if (state.live) activate(state);
        if (g) g.to(state, { autoWeight: target, duration: 1.1, ease: 'sine.inOut', overwrite: 'auto' });
        else state.autoWeight = target;
        if (!state.live) { state.autoWeight = 0; settle(state); }
    }

    // Révélation : le motif apparaît en balayage et le métal s'embrase brièvement.
    function reveal(element, { strength = 1, duration = 1.1 } = {}) {
        const state = stateOf(element);
        const g = gsap();
        if (!state || !g || reduced()) return;
        live(element, true);
        g.fromTo(state, { reveal: 0 }, { reveal: 1, duration, ease: 'power2.out' });
        g.fromTo(state, { boost: strength }, { boost: 0, duration: duration * 1.6, ease: 'power2.in' });
    }

    // Laboratoire : remplace des réglages, impose une orientation.
    function configure(element, changes, { replace } = {}) {
        const state = stateOf(element);
        if (!state) return null;
        if (replace) state.config = materials.resolve(replace, state.description);
        Object.assign(state.config, changes);
        state.element.dataset.material = state.config.id;
        state.pinned = true;
        engage(state);
        if (state.layers) state.layers[0].canvas.style.mixBlendMode = state.config.blend || '';
        invalidate(state);
        return state.config;
    }

    function orient(element, tilt) {
        const state = stateOf(element);
        if (!state) return;
        state.forcedTilt = tilt;
        state.pinned = true;
        engage(state);
        invalidate(state);
    }

    // Seules les cartes présentées sont préparées d'office ; les autres le sont à leur premier survol.
    function scan(root) {
        const cards = root.querySelectorAll ? [...root.querySelectorAll('.tcg-card, .tcg-card-back')] : [];
        if (root.matches?.('.tcg-card, .tcg-card-back')) cards.push(root);
        cards.forEach(card => {
            const mode = materials.modeOf(card);
            if (mode === 'inspection' || mode === 'cinematic') attach(card);
        });
    }

    function start() {
        scan(document);
        new window.MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
            if (node.nodeType === 1 && !node.classList.contains('tcg-fx')) scan(node);
        }))).observe(document.body, { childList: true, subtree: true });
        document.addEventListener('pointerover', event => {
            const card = event.target.closest?.('.tcg-card, .tcg-card-back');
            if (!card || states.has(card)) return;
            attach(card)?.start?.();
        }, { passive: true });
        document.fonts?.ready.then(() => engaged.forEach(state => { state.zones = null; invalidate(state); }));
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && active.size && !running) { running = true; lastFrame = 0; window.requestAnimationFrame(frame); }
        });
    }

    window.worldsCardFx = {
        attach: stateOf, live, reveal, configure, orient,
        stats: () => ({ animated: active.size, engaged: engaged.size, visible: [...engaged].filter(state => state.visible).length, textures:textures.size, quality, webgl: !!gl })
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();
