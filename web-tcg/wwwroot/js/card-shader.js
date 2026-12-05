/* Matériau physique des cartes. Les motifs sont fixes dans les coordonnées de la carte : seule la
   lumière change avec l'orientation. Deux passes : 0 = film coloré (color-dodge), 1 = éclat spéculaire
   et relief (hard-light, 0.5 = neutre). */
(function () {
    'use strict';

    const vertex = `
attribute vec2 a;
varying vec2 v;
void main() { v = vec2(a.x * .5 + .5, .5 - a.y * .5); gl_Position = vec4(a, 0.0, 1.0); }`;

    const fragment = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
varying vec2 v;
uniform sampler2D uArt, uZones, uMaskA, uMaskB;
uniform vec4 uArtRect, uArtFit, uZoneWeight;
uniform vec3 uTint, uHasMaskA, uHasMaskB;
uniform vec2 uTilt, uLight;
uniform float uPass, uHasArt, uPattern, uPx, uBoost, uReveal, uSeed;
uniform float uFoil, uSpec, uSharp, uMetal, uRough, uIrid, uChroma, uTexture, uEmboss, uContour, uScale;

#define PI 3.14159265
#define TAU 6.2831853

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 19.19)); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
// Trait antialiasé : net à toute résolution, sans texture à agrandir.
float line(float d, float w) { float a = uPx * 1.5; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
float fill(float d) { float a = uPx * 1.5; return 1.0 - smoothstep(-a, a, d); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * p; }

// Cellules de Voronoï : distance au bord et identifiant de la facette.
vec3 voronoi(vec2 p) {
    vec2 n = floor(p), f = fract(p);
    float d1 = 8.0, d2 = 8.0; vec2 id = n;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(i, j), o = g + hash2(n + g) - f;
        float d = dot(o, o);
        if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) d2 = d;
    }
    return vec3(sqrt(d2) - sqrt(d1), hash2(id + 3.7));
}

float star(vec2 p, float r) {
    p = abs(p);
    return pow(p.x, .6) + pow(p.y, .6) - pow(r, .6);
}

// Rend : couverture du motif, orientation de la facette (0..1), hauteur du relief.
vec3 pattern(vec2 p, float edge) {
    float k = floor(uPattern + .5);
    p /= uScale;
    if (k == 1.0) {                                   // Reverse : réseau décalé de symboles cerclés
        vec2 q = rot(p, .38) * 9.0;
        q.x += step(1.0, mod(q.y, 2.0)) * .5;
        vec2 id = floor(q), c = fract(q) - .5;
        float ring = line(length(c) - .36, .028);
        float mark = fill(star(c, .27));
        float lattice = line(abs(c.x) + abs(c.y) - .66, .018);
        float cov = max(max(mark, ring), lattice * .7);
        return vec3(.3 + cov * .7, fract(hash(id) * .25 + (mark > .5 ? .5 : ring * .22)), cov);
    }
    if (k == 2.0) {                                   // Cosmos : disques et étoiles de tailles variées
        float cov = 0.0, ph = noise(p * 5.0);
        for (int i = 0; i < 3; i++) {
            float s = i == 0 ? 7.0 : i == 1 ? 15.0 : 31.0;
            vec2 q = p * s + float(i) * 7.31, id = floor(q), c = fract(q) - .5 - (hash2(id) - .5) * .5;
            float h = hash(id + 5.0), r = .08 + h * .2;
            float shape = h > .72 ? fill(star(c, r * 1.8)) : fill(length(c) - r) * step(.35, h);
            if (shape > cov) { cov = shape; ph = hash(id + 11.0); }
        }
        return vec3(.22 + cov * .78, ph, cov * .6);
    }
    if (k == 3.0) {                                   // Éclats prismatiques
        vec3 c = voronoi(rot(p, .6) * vec2(11.0, 7.0));
        float rim = line(c.x, .035);
        return vec3(.4 + rim * .45 + step(.7, c.y) * .3, c.y, smoothstep(0.0, .5, c.x));
    }
    if (k == 4.0) {                                   // Gravure : hachures fines orientées par panneaux
        vec3 c = voronoi(p * 3.2);
        float a = c.y * PI + edge * 2.4;
        float t = rot(p, a).x * 135.0;
        float hatch = .5 + .5 * cos(t * TAU * .5);
        float rays = line(fract(atan(p.y - .62, p.x - .5) / TAU * 140.0) - .5, .16);
        float disc = smoothstep(.34, .5, length(p - vec2(.5, .62)));
        float cov = mix(smoothstep(.35, .75, hatch), rays, disc * .55);
        return vec3(.34 + cov * .66, fract(c.y + disc * .3), cov * .8);
    }
    if (k == 5.0) {                                   // Soie : courbes de niveau souples, grain irisé
        vec2 w = p + vec2(noise(p * 3.0), noise(p * 3.0 + 8.0)) * .32;
        float field = noise(w * 2.2) * 1.6 + w.y * .35;
        float ridge = .5 + .5 * cos(field * TAU * 38.0);
        float fine = noise(p * 210.0);
        return vec3(.56 + smoothstep(.55, .95, ridge) * .2 + fine * .24, fract(field * 1.3), ridge * .45 + fine * .35);
    }
    if (k == 6.0) {                                   // Or : soleil gravé et quadrillage croisé
        vec2 c = p - vec2(.5, .6);
        float r = length(c), a = atan(c.y, c.x);
        float rays = line(fract(a / TAU * 72.0) - .5, .2) * smoothstep(.06, .2, r);
        float rings = line(fract(r * 26.0 - noise(c * 9.0) * .4) - .5, .13);
        vec2 q = rot(p, .785) * 70.0;
        float cross = max(line(fract(q.x) - .5, .09), line(fract(q.y) - .5, .09));
        float cov = max(max(rays * smoothstep(.62, .2, r), rings * .7), cross * .55);
        return vec3(.35 + cov * .65, fract(a / TAU * 3.0 + r), cov);
    }
    if (k == 7.0) {                                   // Guilloché : rosaces entrelacées
        vec2 c = p - vec2(.5, .61);
        float r = length(c), a = atan(c.y, c.x);
        float g1 = line(fract((r + .022 * sin(a * 16.0)) * 34.0) - .5, .1);
        float g2 = line(fract((r - .022 * sin(a * 16.0)) * 34.0) - .5, .1);
        float cov = max(g1, g2);
        return vec3(.2 + cov * .8, fract(a / TAU * 4.0 + r * 1.5), cov);
    }
    if (k == 8.0) {                                   // Mosaïque
        vec2 q = rot(p, .1) * 26.0, id = floor(q), c = fract(q) - .5;
        float tile = fill(max(abs(c.x), abs(c.y)) - .43);
        return vec3(.2 + tile * .8, hash(id), tile);
    }
    if (k == 9.0) {                                   // Métal brossé
        vec2 q = rot(p, -.5);
        float g = noise(vec2(q.x * 3.0, q.y * 330.0)) * .65 + noise(vec2(q.x * 9.0, q.y * 150.0)) * .35;
        return vec3(.35 + g * .65, fract(q.y * .8 + g * .2), g);
    }
    if (k == 10.0) {                                  // Cristaux : facettes allongées
        vec3 c = voronoi(rot(p, -.9) * vec2(22.0, 5.5));
        return vec3(.45 + line(c.x, .06) * .55, c.y, smoothstep(0.0, .7, c.x));
    }
    if (k == 11.0) {                                  // Trame : points dont la taille ondule
        vec2 q = rot(p, .26) * 55.0, c = fract(q) - .5;
        float dot_ = fill(length(c) - (.16 + .22 * noise(floor(q) * .13)));
        return vec3(.2 + dot_ * .8, noise(floor(q) * .07), dot_);
    }
    if (k == 12.0) {                                  // Ondes
        float t = p.y * 60.0 + sin(p.x * 18.0) * 1.7 + sin(p.x * 7.0 + p.y * 5.0) * 2.0;
        float w = .5 + .5 * cos(t * TAU * .5);
        return vec3(.25 + smoothstep(.4, .9, w) * .75, fract(p.x * .7 + p.y * .4), w);
    }
    return vec3(1.0, noise(p * 2.0) * .2, 0.0);
}

float luma(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
vec2 artUv(vec2 uv) {
    vec2 q = (uv - uArtRect.xy) / uArtRect.zw;
    return q * uArtFit.zw + uArtFit.xy;
}
float artLuma(vec2 uv) { return luma(texture2D(uArt, artUv(uv)).rgb); }

// Contours lus dans l'illustration elle-même (contraste local), sans prétendre reconnaître des sujets.
float contourAt(vec2 uv) {
    vec2 e = vec2(.006, .0043);
    float gx = artLuma(uv + vec2(e.x, 0)) - artLuma(uv - vec2(e.x, 0));
    float gy = artLuma(uv + vec2(0, e.y)) - artLuma(uv - vec2(0, e.y));
    return smoothstep(.05, .35, length(vec2(gx, gy)));
}

vec3 spectrum(float t) {
    vec3 c = .5 + .5 * cos(TAU * (t + vec3(0.0, .67, .33)));
    return c * c * (3.0 - 2.0 * c);
}

float band(float x, float w) { return exp(-x * x / (w * w)); }

void main() {
    vec2 uv = v, p = vec2(uv.x, uv.y * 1.3968);
    vec4 zone = texture2D(uZones, uv);
    float inArt = zone.r, inText = zone.g;
    float border = 1.0 - smoothstep(.034, .048, min(min(p.x, 1.0 - p.x), min(p.y, 1.3968 - p.y)));
    vec3 maskA = texture2D(uMaskA, uv).rgb, maskB = texture2D(uMaskB, uv).rgb;
    if (uHasMaskB.z > .5) border = maskB.b;

    float weight = mix(uZoneWeight.z, uZoneWeight.x, inArt);
    weight = mix(weight, uZoneWeight.y, border);
    weight *= mix(1.0, uZoneWeight.w, inText);
    float holo = uHasMaskA.x > .5 ? maskA.r : weight;
    float metal = uMetal * (uHasMaskA.y > .5 ? maskA.g : 1.0);
    float gloss = uHasMaskA.z > .5 ? maskA.b : mix(1.0, .45, inText);
    float grain = uTexture * (uHasMaskB.x > .5 ? maskB.r : 1.0);

    float seesArt = uHasArt * step(uArtRect.x, uv.x) * step(uv.x, uArtRect.x + uArtRect.z)
        * step(uArtRect.y, uv.y) * step(uv.y, uArtRect.y + uArtRect.w) * (1.0 - border);
    float lum = seesArt > .5 ? artLuma(uv) : .35;
    float edge = seesArt > .5 && uContour > 0.0 ? contourAt(uv) : 0.0;

    vec3 pat = pattern(p + uSeed, edge);

    // Source de lumière à distance finie : le reflet glisse en bande sur la surface.
    vec2 dir = normalize(uLight + vec2(.0001));
    float s = dot(p - vec2(.5, .698), dir);
    float travel = dot(uTilt, vec2(1.9, 1.5));
    float centre = -travel;
    float w = mix(.5, .1, uSharp) * (1.0 + uRough * .6);
    float wobble = (pat.y - .5) * uRough * .18 + (noise(p * 7.0) - .5) * .07;
    float x = s - centre + wobble;
    float split = uChroma * .075;
    vec3 main_ = vec3(band(x - split, w), band(x, w), band(x + split, w));
    float second = band(x - .78, w * .55) * .6 + band(x + .86, w * 1.25) * .45;
    // Chaque facette s'allume sous son propre angle : le motif « tourne » quand la carte s'incline.
    float facet = pow(.5 + .5 * cos(TAU * (pat.y + dot(uTilt, vec2(1.35, 1.05)) + s * .35)), mix(1.5, 5.0, uSharp));
    float reveal = smoothstep(0.0, .25, uReveal * 1.25 - (uv.y * .6 + uv.x * .4) * .999);
    float boost = 1.0 + uBoost * 1.2;

    // Microtexture : paillettes à normale propre, visibles seulement au bon angle.
    vec2 flakeCell = floor(p * 150.0);
    float flake = step(.9, hash(flakeCell)) * pow(max(0.0, cos(TAU * (hash(flakeCell + 4.2) + dot(uTilt, vec2(2.6, 2.1))))), 24.0)
        * fill((length(fract(p * 150.0) - .5) - .42) / 150.0);

    if (uPass < .5) {
        float hue = s * (.55 + uChroma * .5) + travel * .55 + pat.y * .32 + edge * .18 + dot(uTilt, vec2(-.3, .5));
        vec3 iris = spectrum(hue);
        vec3 silver = uTint * (.55 + .45 * facet);
        vec3 colour = mix(silver, iris * mix(vec3(1.0), uTint, metal * .35), uIrid);
        vec3 lit = .17 + main_ * .95 + second * .5;
        vec3 energy = colour * lit * pat.x * (.35 + facet * .95);
        energy += colour * edge * uContour * (main_ + second * .6 + .08) * .75;
        energy += spectrum(hash(flakeCell) + travel) * flake * grain * 1.3;
        energy *= holo * reveal * uFoil * boost;
        energy *= 1.0 - smoothstep(.5, .9, lum) * .65;      // les clairs de l'illustration restent lisibles
        energy = energy / (1.0 + energy * .75);               // jamais d'aplat blanc
        gl_FragColor = vec4(min(energy, vec3(.74)), 1.0);
        return;
    }

    // Relief : normale tirée du motif (et des contours), éclairée par la même source.
    float eps = max(uPx * 1.6, .0016);
    float hx = pattern(p + uSeed + vec2(eps, 0.0), edge).z, hy = pattern(p + uSeed + vec2(0.0, eps), edge).z;
    float depth = uEmboss * (uHasMaskB.y > .5 ? maskB.g : 1.0) * mix(.04, 1.0, holo) * reveal;
    vec2 slope = vec2(hx - pat.z, hy - pat.z) * depth;
    vec2 toLight = normalize(dir * (centre - s) + dir * .35 + vec2(-uTilt.x, -uTilt.y));
    float relief = clamp(-dot(slope, toLight) * .75, -.28, .28) * (1.0 - smoothstep(.55, .9, lum) * .5);
    float spot = band(x, w * .5) * (.55 + .45 * pat.x) + band(x - .78, w * .22) * .35;
    float specular = spot * uSpec * gloss * (.24 + metal * .3) * (1.0 - uRough * .45) * boost;
    // Rasance : les bords tournés vers la lumière s'éclaircissent, l'opposé s'assombrit.
    float graze = dot(uv - .5, uTilt);
    float shade = band(x + .5, .38) * .1 * metal - graze * .22 - .015 * metal;
    float sparkle = flake * grain * .45 * holo;
    float value = .5 + relief * (.45 + spot * .9) + specular + sparkle - shade;
    value = mix(.5, value, mix(1.0, .45, inText));
    vec3 tone = mix(vec3(1.0), uTint, metal * .75);
    vec3 out_ = .5 + (value - .5) * mix(vec3(1.0), tone, step(.5, value));
    gl_FragColor = vec4(clamp(out_, 0.12, .93), 1.0);
}`;

    window.worldsCardShader = { vertex, fragment };
})();
