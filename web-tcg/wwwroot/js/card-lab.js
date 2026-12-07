/* Laboratoire de matériaux : réglages en direct, rien n'est enregistré côté serveur. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const fx = window.worldsCardFx, materials = window.worldsCardMaterials;
    const main = document.querySelector('.lab-main');
    if (!fx || !materials || !main) return;

    const one = selector => document.querySelector(selector);
    const front = main.querySelector('.tcg-card'), back = main.querySelector('.tcg-card-back');
    const flip = main.querySelector('.lab-flip');
    const natural = materials.materialFor(materials.describe(front));
    const description = materials.describe(front);
    let name = natural, config = {}, masks = {};

    function apply() {
        fx.configure(front, { ...config, masks: { ...masks } }, { replace: name });
        one('#lab-export').value = JSON.stringify({ material: name, ...(description.cardCode ? { card: description.cardCode } : {}), params: config, masks }, null, 2);
    }

    function row(container, label, value, min, max, onInput) {
        const line = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span');
        input.type = 'range';
        input.min = min;
        input.max = max;
        input.step = (max - min) / 200;
        input.value = value;
        const show = () => { text.textContent = `${label} (${(+input.value).toFixed(2)})`; };
        input.addEventListener('input', () => { show(); onInput(+input.value); });
        show();
        line.append(text, input);
        container.append(line);
    }

    // Les curseurs repartent des valeurs du matériau choisi.
    function build() {
        config = {};
        const base = materials.resolve(name, description);
        const params = one('#lab-params'), zones = one('#lab-zones');
        params.replaceChildren();
        zones.replaceChildren();
        materials.PARAMS.forEach(([key, label, min, max]) => row(params, label, base[key], min, max, value => { config[key] = value; apply(); }));
        [['art', 'Illustration'], ['frame', 'Bordure'], ['body', 'Fond'], ['text', 'Textes']].forEach(([key, label]) =>
            row(zones, label, base.zones[key], 0, 1, value => { config.zones = { ...base.zones, ...config.zones, [key]: value }; apply(); }));
        one('#lab-pattern').value = base.pattern;
        one('#lab-tint').value = base.tint;
        one('#lab-light').value = (Math.atan2(base.lightDirection[1], base.lightDirection[0]) * 180 / Math.PI + 360) % 360;
        apply();
    }

    Object.entries(materials.MATERIALS).forEach(([id, material]) => one('#lab-material').add(new window.Option(material.label + (id === natural ? ' (d’origine)' : ''), id)));
    materials.PATTERNS.forEach(pattern => one('#lab-pattern').add(new window.Option(pattern, pattern)));
    one('#lab-material').value = name;
    one('#lab-material').addEventListener('change', event => { name = event.target.value; build(); });
    one('#lab-pattern').addEventListener('change', event => { config.pattern = event.target.value; apply(); });
    one('#lab-tint').addEventListener('input', event => { config.tint = event.target.value; apply(); });
    one('#lab-light').addEventListener('input', event => {
        const angle = event.target.value * Math.PI / 180;
        config.lightDirection = [+Math.cos(angle).toFixed(3), +Math.sin(angle).toFixed(3)];
        apply();
    });

    // Inclinaison : la carte tourne réellement, la lumière suit.
    const tilt = () => {
        const x = +one('#lab-tilt-x').value, y = +one('#lab-tilt-y').value;
        window.gsap?.to(flip, { rotationY: x, rotationX: -y, duration: .25, overwrite: 'auto' });
    };
    ['#lab-tilt-x', '#lab-tilt-y'].forEach(id => one(id).addEventListener('input', tilt));
    one('#lab-auto').addEventListener('change', event => fx.live(front, true, { auto: event.target.checked }));

    ['holo', 'metal', 'gloss', 'texture', 'relief', 'border'].forEach(channel => {
        const line = document.createElement('label'), input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        // Fichier lu localement : il n'est envoyé nulle part.
        input.addEventListener('change', () => {
            const file = input.files[0];
            if (file) masks[channel] = window.URL.createObjectURL(file); else delete masks[channel];
            apply();
        });
        line.append(channel, input);
        one('#lab-masks').append(line);
    });

    let turned = false;
    one('#lab-flip').addEventListener('click', () => {
        turned = !turned;
        fx.live(back, turned);
        window.gsap?.to(flip, { rotationY: turned ? 180 : 0, rotationX: 0, duration: .8, ease: 'power3.inOut' });
    });
    one('#lab-reveal').addEventListener('click', () => {
        turned = false;
        fx.live(back, true);
        window.gsap?.fromTo(flip, { rotationY: 180 }, { rotationY: 0, duration: 1.1, ease: 'power3.out', onStart: () => fx.reveal(front, { duration: 1.4 }), onComplete: () => fx.live(back, false) });
    });
    one('#lab-reset').addEventListener('click', () => {
        name = natural;
        masks = {};
        document.querySelectorAll('#lab-masks input').forEach(input => { input.value = ''; });
        one('#lab-material').value = name;
        one('#lab-tilt-x').value = one('#lab-tilt-y').value = 0;
        tilt();
        build();
    });
    one('#lab-copy').addEventListener('click', async () => {
        one('#lab-export').select();
        try { await window.navigator.clipboard.writeText(one('#lab-export').value); one('#lab-copy').textContent = 'Copiée'; }
        catch { one('#lab-copy').textContent = 'Sélectionnée : Ctrl+C'; }
    });

    let frames = 0, since = window.performance.now();
    window.gsap?.ticker.add(() => {
        frames++;
        const now = window.performance.now();
        if (now - since < 1000) return;
        const stats = fx.stats();
        one('#lab-stats').textContent = `${Math.round(frames * 1000 / (now - since))} i/s · ${stats.animated} cartes animées · ${stats.visible} visibles · ${stats.webgl ? 'WebGL' : 'repli CSS'}`;
        frames = 0;
        since = now;
    });

    build();
    fx.live(front, true);
});

document.querySelector("[data-autosubmit]")?.addEventListener("change", event => event.target.form.submit());
document.querySelector("[data-no-submit]")?.addEventListener("submit", event => event.preventDefault());
