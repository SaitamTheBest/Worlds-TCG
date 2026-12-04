/* Énergie de la scène : un seul fragment shader plein écran, derrière le paquet et les cartes.
   GSAP anime les nombres de `state` ; le shader ne décide de rien. Sans WebGL, create() rend un objet inerte. */
(function () {
    'use strict';

    const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

    const FRAGMENT = `
precision mediump float;
uniform vec2 uRes, uCenter, uHalf;
uniform float uTime, uCore, uCoreR, uRays, uVortex, uShock, uShockA, uFil, uPrism, uPortal, uBeam, uBeamY, uAurora;
uniform vec3 uColA, uColB;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
float fbm(vec2 p){ float v = 0., a = .5; for(int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= .5; } return v; }
vec3 spectrum(float t){ return .55 + .45 * cos(6.2831 * (t + vec3(0., .33, .67))); }

void main(){
    vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    float unit = max(uHalf.y, 1.);
    vec2 d = (px - uCenter) / unit;
    float r = length(d) + 1e-4;
    float a = atan(d.y, d.x);
    vec2 dir = d / r;
    vec3 col = vec3(0.);

    // Noyau : cœur dense, corona turbulente (bloom simulé).
    if(uCore > .001){
        float size = max(uCoreR, .02);
        float turb = fbm(dir * 2.6 + vec2(uTime * .7, r * 3. - uTime * 1.3));
        float corona = exp(-r / (size * (.65 + turb * .7)));
        float heart = exp(-r * r / (size * size * .12));
        col += uCore * (mix(uColB, uColA, clamp(r / size, 0., 1.)) * corona * 1.1 + vec3(1.) * heart * .75);
    }

    // Rayons volumétriques : bruit angulaire continu (pas de couture à ±pi).
    if(uRays > .001){
        float beams = noise(dir * 5.5 + vec2(uTime * .22, -uTime * .17));
        beams += .7 * noise(dir * 13. - vec2(uTime * .35, uTime * .21));
        beams = pow(clamp(beams / 1.7, 0., 1.), 3.2);
        col += uRays * mix(uColA, uColB, noise(dir * 3. + 7.)) * beams * exp(-r * .62) * smoothstep(.1, .7, r) * 2.6;
    }

    // Vortex : traînées spiralées aspirées vers le centre (flou radial simulé).
    if(uVortex > .001){
        float swirl = a + 1.9 * log(r) + uTime * 1.5;
        vec2 q = vec2(cos(swirl), sin(swirl));
        float streak = noise(q * 9. + vec2(r * 1.7 + uTime * 3.4, 0.));
        streak = pow(streak, 5.);
        float lines = pow(noise(dir * 38. + vec2(0., r * .9 + uTime * 5.)), 9.);
        col += uVortex * (mix(uColA, uColB, streak) * streak * 2.2 + uColB * lines * 3.) * smoothstep(.12, .8, r) * exp(-r * .34);
    }

    // Onde de choc, avec une légère aberration chromatique.
    if(uShockA > .001){
        float edge = uShock * 5.2;
        vec3 ring;
        float w = .035 + uShock * .16;
        ring.r = exp(-pow((r - edge * 1.025) / w, 2.));
        ring.g = exp(-pow((r - edge) / w, 2.));
        ring.b = exp(-pow((r - edge * .975) / w, 2.));
        float grain = .75 + .5 * noise(dir * 14. + uTime);
        col += uShockA * ring * mix(vec3(1.), uColA, .45) * grain;
    }

    // Filaments le long du contour de la carte : l'énergie qui s'accumule.
    if(uFil > .001){
        vec2 half_ = uHalf / unit;
        vec2 wob = vec2(fbm(d * 4.5 + uTime * 1.6), fbm(d * 4.5 - uTime * 1.9 + 9.)) - .5;
        vec2 q = abs(d + wob * .16 * uFil) - half_ + .045;
        float box = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .045;
        float thread = .006 / (abs(box - .018) + .006);
        float flow = pow(noise(dir * 6. + vec2(uTime * 2.4, -uTime * 1.7)), 2.5) * 2.6;
        float aura = exp(-max(box, 0.) * 7.) * step(-.02, box);
        col += uFil * (mix(uColA, vec3(1.), .55) * thread * flow + uColA * aura * .65);
    }

    // Portail : une fente de lumière qui s'ouvre derrière la carte, bords réfractant le spectre.
    if(uPortal > .001){
        float open = uPortal;
        float warp = (fbm(vec2(d.y * 3.2, uTime * .9)) - .5) * .22;
        float w = .04 + open * .82, h = .35 + open * 1.35;
        float e = length(vec2((d.x + warp) / w, d.y / h));
        float inside = smoothstep(1., .25, e);
        float rim = exp(-pow((e - 1.) * 7., 2.));
        float depth = fbm(vec2(a * 2. + uTime * .3, 1.6 / (e + .18) + uTime * 1.2));
        col += open * (spectrum(depth * .9 + uTime * .05) * inside * depth * .85 + uColA * inside * .3);
        col += open * spectrum(a / 6.2831 * 2. + uTime * .12) * rim * 1.15;
    }

    // Aurore prismatique : le décor se transforme.
    if(uAurora > .001){
        vec2 s = px / uRes.y;
        float band = fbm(vec2(s.x * 2.2 - s.y * 1.3 + uTime * .08, s.y * .9 - uTime * .05));
        float caustic = pow(1. - abs(noise(vec2(s.x * 7. + band * 3., s.y * 7. - uTime * .35)) * 2. - 1.), 7.);
        col += uAurora * spectrum(band * 1.4 + .1) * (smoothstep(.42, .85, band) * .32 + caustic * .14) * smoothstep(.35, 1.5, r);
    }

    // Colonne de lumière qui jaillit de l'ouverture du paquet.
    if(uBeam > .001){
        float up = (uBeamY - px.y) / unit;
        float side = abs(px.x - uCenter.x) / unit;
        float spread = .34 + max(up, 0.) * .42;
        float cone = exp(-pow(side / spread, 4.)) * smoothstep(-.06, .04, up) * exp(-max(up, 0.) * .8);
        float smoke = .45 + .9 * fbm(vec2((px.x - uCenter.x) / unit * 5. / (1. + max(up, 0.)), up * 2.2 - uTime * 2.6));
        float lip = exp(-pow(up * 11., 2.)) * exp(-pow(side / .62, 4.));
        col += uBeam * (uColA * cone * smoke + vec3(1.) * lip * .8 + uColB * cone * cone * .5);
    }

    if(uPrism > .001){
        float facet = noise(dir * 7. + vec2(floor(r * 3.), uTime * .12));
        col += uPrism * spectrum(a / 6.2831 + r * .35 - uTime * .1) * pow(facet, 4.) * exp(-r * .7) * 1.5;
    }

    col = col / (1. + col * .32); // compression douce : jamais d'aplat blanc
    col += (hash(px + uTime) - .5) / 160. * step(.004, max(col.r, max(col.g, col.b))); // pas de bandes
    float alpha = clamp(max(col.r, max(col.g, col.b)), 0., 1.);
    gl_FragColor = vec4(min(col, vec3(alpha)), alpha);
}`;

    // Intensités : à zéro partout, rien n'est dessiné.
    const LEVELS = ['core', 'rays', 'vortex', 'shockA', 'fil', 'prism', 'portal', 'beam', 'aurora'];

    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

    function inert() {
        const state = {};
        return { state, supported: false, palette() { }, calm() { }, reset() { }, dispose() { } };
    }

    function create(canvas, gsap) {
        const gl = canvas?.getContext?.('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
        if (!gl || !gsap) return inert();

        const compile = (type, source) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { console.warn('booster-vfx', gl.getShaderInfoLog(shader)); return null; }
            return shader;
        };
        const vs = compile(gl.VERTEX_SHADER, VERTEX), fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
        if (!vs || !fs) return inert();
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return inert();
        gl.useProgram(program);

        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, 'p');
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

        const uniform = Object.fromEntries(['uRes', 'uCenter', 'uHalf', 'uTime', 'uCore', 'uCoreR', 'uRays', 'uVortex', 'uShock',
            'uShockA', 'uFil', 'uPrism', 'uPortal', 'uBeam', 'uBeamY', 'uAurora', 'uColA', 'uColB']
            .map(name => [name, gl.getUniformLocation(program, name)]));

        const state = {
            core: 0, coreR: .6, rays: 0, vortex: 0, shock: 0, shockA: 0, fil: 0, prism: 0, portal: 0, beam: 0, aurora: 0,
            x: 0, y: 0, hw: 100, hh: 140, beamY: 0,
            ar: .6, ag: .75, ab: 1, br: 1, bg: 1, bb: 1
        };

        // Demi-résolution : la lumière est floue par nature. Elle baisse encore si l'appareil peine.
        let scale = window.innerWidth < 700 ? .5 : .62, slow = 0, last = 0, dirty = false, lost = false, time = 0;

        function render() {
            if (lost) return;
            const active = LEVELS.some(key => state[key] > .002);
            if (!active) {
                if (dirty) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); dirty = false; }
                last = 0;
                return;
            }
            const now = window.performance.now();
            if (last) {
                time += Math.min(.1, (now - last) / 1000);
                slow = now - last > 26 ? slow + 1 : Math.max(0, slow - 2);
                if (slow > 45 && scale > .32) { scale *= .78; slow = 0; }
            }
            last = now;

            const width = Math.max(1, Math.round(canvas.clientWidth * scale));
            const height = Math.max(1, Math.round(canvas.clientHeight * scale));
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            gl.viewport(0, 0, width, height);
            const k = width / Math.max(1, canvas.clientWidth);
            gl.uniform2f(uniform.uRes, width, height);
            gl.uniform2f(uniform.uCenter, state.x * k, state.y * k);
            gl.uniform2f(uniform.uHalf, state.hw * k, state.hh * k);
            gl.uniform1f(uniform.uTime, time);
            gl.uniform1f(uniform.uBeamY, state.beamY * k);
            for (const key of ['core', 'coreR', 'rays', 'vortex', 'shock', 'shockA', 'fil', 'prism', 'portal', 'beam', 'aurora'])
                gl.uniform1f(uniform[`u${key[0].toUpperCase()}${key.slice(1)}`], state[key]);
            gl.uniform3f(uniform.uColA, state.ar, state.ag, state.ab);
            gl.uniform3f(uniform.uColB, state.br, state.bg, state.bb);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            dirty = true;
        }

        const onLost = event => { event.preventDefault(); lost = true; canvas.hidden = true; };
        canvas.addEventListener('webglcontextlost', onLost);
        gsap.ticker.add(render);

        // Couleurs de la scène, en fondu.
        function palette(a, b, duration = .4) {
            const [ar, ag, ab] = rgb(a), [br, bg, bb] = rgb(b);
            return gsap.to(state, { ar, ag, ab, br, bg, bb, duration, overwrite: 'auto' });
        }

        const zero = Object.fromEntries(LEVELS.map(key => [key, 0]));
        const calm = (duration = .35) => gsap.to(state, { ...zero, duration, overwrite: 'auto' });

        function reset() {
            gsap.killTweensOf(state);
            Object.assign(state, zero, { shock: 0 });
        }

        function dispose() {
            reset();
            gsap.ticker.remove(render);
            canvas.removeEventListener('webglcontextlost', onLost);
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        }

        return { state, supported: true, palette, calm, reset, dispose };
    }

    window.worldsBoosterVfx = { create };
})();
