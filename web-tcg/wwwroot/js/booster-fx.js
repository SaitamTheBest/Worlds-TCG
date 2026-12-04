/* Particules sur un seul canevas ; la boucle s'arrête dès qu'il n'y a plus rien à dessiner. */
(function () {
    'use strict';

    function create(canvas) {
        const context = canvas?.getContext?.('2d');
        const budget = (navigator.hardwareConcurrency || 8) <= 4 ? .5 : 1;
        let particles = [], frame = 0, previous = 0, width = 0, height = 0;

        function resize() {
            if (!context) return;
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            width = canvas.clientWidth;
            height = canvas.clientHeight;
            canvas.width = width * ratio;
            canvas.height = height * ratio;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
        }

        function draw(time) {
            const dt = Math.min((time - previous) / 1000 || .016, .05);
            previous = time;
            context.clearRect(0, 0, width, height);
            particles = particles.filter(p => (p.age += dt) < p.life);
            for (const p of particles) {
                p.vy += p.gravity * dt;
                p.vx *= 1 - p.drag * dt;
                p.vy *= 1 - p.drag * dt;
                p.angle += p.spin * dt;
                const t = p.age / p.life;
                if (p.type === 'converge' || p.type === 'orbit') { trail(p, t); continue; }
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                if (p.type === 'burst') {
                    line(p.x, p.y, p.x - p.vx * .05, p.y - p.vy * .05, p, (1 - t) * p.alpha);
                    continue;
                }
                context.save();
                context.globalAlpha = Math.min(1, t * 6) * (1 - t) * p.alpha;
                context.translate(p.x, p.y);
                context.rotate(p.angle);
                context.fillStyle = p.color;
                if (p.type === 'mote' || p.type === 'ember') {
                    context.beginPath();
                    context.arc(0, 0, p.size / 2, 0, Math.PI * 2);
                    context.fill();
                } else if (p.type === 'prism') {
                    context.beginPath();
                    context.moveTo(0, -p.size);
                    context.lineTo(p.size * .45, 0);
                    context.lineTo(0, p.size);
                    context.lineTo(-p.size * .45, 0);
                    context.fill();
                } else {
                    // Paillettes et éclats de film : la largeur varie, comme une feuille qui tourne.
                    context.fillRect(-p.size / 2, -p.size / 4, p.size * Math.abs(Math.cos(p.angle * 2)) + 1, p.size / 2);
                }
                context.restore();
            }
            frame = particles.length ? window.requestAnimationFrame(draw) : 0;
        }

        function line(x1, y1, x2, y2, p, alpha) {
            context.save();
            context.globalCompositeOperation = 'lighter';
            context.globalAlpha = Math.max(0, Math.min(1, alpha));
            context.strokeStyle = p.color;
            context.lineCap = 'round';
            context.lineWidth = p.size * .55;
            context.beginPath();
            context.moveTo(x1, y1);
            context.lineTo(x2, y2);
            context.stroke();
            context.restore();
        }

        // Trajectoires autour d'un point : aspiration en spirale, ou orbite inclinée.
        function trail(p, t) {
            if (p.age < 0) return;
            const at = time => {
                const k = Math.max(0, time);
                if (p.type === 'converge') {
                    const radius = p.radius * (1 - k * k * k), angle = p.angle0 + k * p.turn;
                    return [p.cx + Math.cos(angle) * radius, p.cy + Math.sin(angle) * radius];
                }
                const angle = p.angle0 + k * p.turn;
                return [p.cx + Math.cos(angle) * p.radius, p.cy + Math.sin(angle) * p.radius * .28 + p.lift];
            };
            const [x, y] = at(t), [px, py] = at(t - .07);
            line(x, y, px, py, p, Math.min(1, t * 4) * (1 - t * t) * p.alpha);
        }

        const between = (a, b) => a + Math.random() * (b - a);

        function emit(type, { x, y, count, color, spreadX = 0, spreadY = 0 }) {
            if (!context || !count) return;
            if (!width) resize();
            const total = Math.min(Math.round(count * budget), 260 - particles.length);
            for (let i = 0; i < total; i++) {
                const p = {
                    type, color: type === 'prism' ? `hsl(${between(0, 360)} 90% 75%)` : color,
                    x: x + between(-spreadX, spreadX), y: y + between(-spreadY, spreadY),
                    vx: between(-30, 30), vy: between(-70, -15), gravity: -8, drag: .4,
                    size: between(2, 5), angle: between(0, 6.28), spin: between(-1, 1),
                    age: -between(0, .45), life: between(1.1, 2.4), alpha: .9
                };
                if (type === 'flake') Object.assign(p, { y: between(-40, height * .2), vy: between(30, 110), gravity: 40, size: between(4, 9), spin: between(-4, 4), life: between(1.6, 3) });
                if (type === 'prism') Object.assign(p, { size: between(4, 9), vy: between(-45, 20) });
                if (type === 'converge') Object.assign(p, { cx: x, cy: y, angle0: between(0, 6.28), radius: between(.6, 1.25) * spreadX, turn: between(1.2, 2.6), age: -between(0, .3), life: between(.55, 1), size: between(2, 5) });
                if (type === 'orbit') Object.assign(p, { cx: x, cy: y, angle0: between(0, 6.28), radius: between(.75, 1.2) * spreadX, lift: between(-spreadY, spreadY), turn: between(2.2, 4.2), age: -between(0, .5), life: between(1.4, 2.4), size: between(2, 4) });
                if (type === 'burst') {
                    const angle = between(0, 6.28), speed = between(180, 760);
                    Object.assign(p, { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, gravity: 120, drag: 2.4, age: 0, life: between(.45, 1.1), size: between(2, 5) });
                }
                if (type === 'ember') Object.assign(p, { vx: between(-55, 55), vy: between(-330, -110), gravity: 60, drag: 1.1, size: between(2, 5), age: -between(0, .3), life: between(.8, 1.6) });
                if (type === 'shard') Object.assign(p, { vx: between(-90, 90), vy: between(-180, -20), gravity: 520, size: between(3, 7), spin: between(-9, 9), age: 0, life: between(.5, .9) });
                particles.push(p);
            }
            if (!frame) { previous = window.performance.now(); frame = window.requestAnimationFrame(draw); }
        }

        function clear() {
            particles = [];
            if (frame) window.cancelAnimationFrame(frame);
            frame = 0;
            context?.clearRect(0, 0, width, height);
        }

        return { emit, clear, resize };
    }

    window.worldsBoosterFx = { create };
})();
