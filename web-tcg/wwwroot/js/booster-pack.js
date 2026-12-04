/* L'emballage : rendu commun à la boutique et à l'ouverture, et géométrie de la déchirure.
   La bande supérieure est découpée en lamelles articulées : elle se courbe au lieu de glisser. */
(function () {
    'use strict';

    const SLICES = 22, TEAR_Y = .125, MAX_CURL = 1.95; // radians

    function el(className, parent) {
        const node = document.createElement('div');
        node.className = className;
        parent?.appendChild(node);
        return node;
    }

    function face({ image, name, code, cutout }) {
        const node = el('pk-face' + (cutout ? ' is-cutout' : '') + (image ? '' : ' is-blank'));
        if (cutout) node.style.setProperty('--pk-mask', `url(${JSON.stringify(image)})`);
        if (image) {
            const img = document.createElement('img');
            img.className = 'pk-art';
            img.alt = '';
            img.draggable = false;
            img.src = image;
            node.appendChild(img);
        }
        if (!cutout) {
            const label = el('pk-label', node);
            el('pk-name', label).textContent = name || 'Worlds TCG';
            el('pk-code', label).textContent = code ? `${code} · 5 cartes` : '5 cartes';
            el('pk-crimp pk-crimp-top', node);
            el('pk-crimp pk-crimp-bottom', node);
        }
        el('pk-folds', node);
        el('pk-glare', node);
        return node;
    }

    // Une image à coins transparents est déjà un paquet détouré : on ne l'emballe pas une seconde fois.
    function inspect(image) {
        return new Promise(resolve => {
            const result = { image: '', cutout: false, accent: null };
            if (!image) return resolve(result);
            const probe = new Image();
            probe.onerror = () => resolve(result);
            probe.onload = () => {
                result.image = image;
                try {
                    const size = 32, canvas = document.createElement('canvas');
                    canvas.width = canvas.height = size;
                    const context = canvas.getContext('2d', { willReadFrequently: true });
                    context.drawImage(probe, 0, 0, size, size);
                    const data = context.getImageData(0, 0, size, size).data;
                    const alpha = (x, y) => data[(y * size + x) * 4 + 3];
                    result.cutout = [[0, 0], [31, 0], [0, 31], [31, 31]].filter(([x, y]) => alpha(x, y) < 40).length >= 3
                        && probe.naturalHeight >= probe.naturalWidth * 1.35; // un logo détouré n'est pas un paquet
                    result.accent = dominant(data);
                } catch { /* Image d'un autre domaine : couleur par défaut */ }
                resolve(result);
            };
            probe.src = image;
        });
    }

    // Couleur dominante parmi les pixels saturés : elle éclaire la scène de chaque extension.
    function dominant(data) {
        const bins = new Array(12).fill(null).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
        for (let i = 0; i < data.length; i += 4) {
            const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
            const max = Math.max(r, g, b), min = Math.min(r, g, b), spread = max - min;
            if (a < 200 || spread < 40 || max < 60) continue;
            const hue = max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
            const bin = bins[Math.floor(hue * 2) % 12], w = spread / 255;
            bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
        }
        const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
        return best.w > 3 ? `rgb(${[best.r, best.g, best.b].map(v => Math.round(v / best.w)).join(' ')})` : null;
    }

    /* Ligne de déchirure irrégulière, la même pour la bande et le corps. */
    function tearLine() {
        const points = [];
        let drift = 0;
        for (let i = 0; i <= SLICES * 3; i++) {
            drift = drift * .7 + (Math.random() - .5) * .006;
            points.push(TEAR_Y + drift + (i % 2 ? .0028 : -.0028) + (Math.random() - .5) * .003);
        }
        return points;
    }

    const percent = v => `${(v * 100).toFixed(3)}%`;

    function tearable(front, info) {
        const line = tearLine(), last = line.length - 1;
        const x = i => i / last;

        const body = el('pk-body', front);
        body.appendChild(face(info));
        body.style.clipPath = `polygon(${line.map((y, i) => `${percent(x(i))} ${percent(y)}`).join(',')},100% 100%,0% 100%)`;

        // Tranche argentée mise à nu par la déchirure.
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'pk-edge');
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.setAttribute('preserveAspectRatio', 'none');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        svg.appendChild(path);
        front.appendChild(svg);

        const strip = el('pk-strip', front);
        const slices = Array.from({ length: SLICES }, (_, s) => {
            const slice = el('pk-slice', strip);
            slice.appendChild(face(info));
            const left = s / SLICES, right = (s + 1) / SLICES;
            const bottom = [3, 2, 1, 0].map(k => `${percent(x(s * 3 + k) + (k === 3 ? .004 : 0))} ${percent(line[s * 3 + k])}`);
            slice.style.clipPath = `polygon(${percent(left)} 0%,${percent(right + .004)} 0%,${bottom.join(',')})`;
            el('pk-shade', slice);
            return { node: slice, left, right, y: line[(s + 1) * 3] };
        });

        let direction = 1, progress = 0;

        /* p : avancement (0..1) ; lift : traction verticale du doigt (0..1). */
        function render(p, lift = 0) {
            progress = p;
            const width = front.clientWidth, height = front.clientHeight, w = width / SLICES;
            const ordered = direction > 0 ? slices : [...slices].reverse();
            const tornCount = Math.round(p * SLICES);
            const curl = Math.min(MAX_CURL, .25 + p * 1.5 + lift * .6);
            let px = 0, py = 0, angle = 0;

            // De la pointe de la déchirure vers l'extrémité libre : chaque lamelle prolonge la précédente.
            for (let i = ordered.length - 1; i >= 0; i--) {
                const slice = ordered[i];
                if (i >= tornCount) {
                    slice.node.style.transform = '';
                    slice.node.style.setProperty('--shade', 0);
                    continue;
                }
                const hinge = direction > 0 ? slice.right : slice.left;
                const hx = hinge * width, hy = slice.y * height;
                if (i === tornCount - 1) { px = hx; py = hy; }
                angle += curl / Math.max(tornCount, 6);
                slice.node.style.transformOrigin = `${hx}px ${hy}px`;
                slice.node.style.transform = `translate(${px - hx}px, ${py - hy}px) rotate(${direction * angle}rad)`;
                slice.node.style.setProperty('--shade', Math.min(1, angle / MAX_CURL).toFixed(3));
                px -= direction * Math.cos(angle) * w;
                py -= Math.sin(angle) * w;
            }

            const shown = line.map((y, i) => [x(i), y]).filter(([at]) => (direction > 0 ? at <= p : at >= 1 - p));
            path.setAttribute('points', shown.map(([at, y]) => `${at * 100},${y * 100}`).join(' '));
        }

        return {
            strip, body, render,
            get progress() { return progress; },
            get direction() { return direction; },
            set direction(value) { if (progress === 0) direction = value < 0 ? -1 : 1; },
            frontPoint: () => ({
                x: (direction > 0 ? progress : 1 - progress) * front.clientWidth,
                y: TEAR_Y * front.clientHeight
            })
        };
    }

    window.worldsBoosterPack = { el, face, inspect, tearable, TEAR_Y };
})();
