/* Outils de développement : ralenti, écoute des sons un à un, cadence d'affichage. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const panel = document.querySelector('.bo-preview');
    if (!panel) return;
    const audio = window.worldsBoosterAudio.create({ baseUrl: document.querySelector('.booster-opening').dataset.soundBaseUrl });
    const list = panel.querySelector('[data-sound]');
    audio.files.forEach(name => list.add(new window.Option(name, name)));
    panel.querySelector('[data-play]').addEventListener('click', async () => {
        audio.unlock();
        // Les prises multiples (crinkle-1…) se jouent par leur nom exact.
        await audio.preload([list.value]);
        audio.stopAll(0);
        audio.play(list.value);
    });
    // Le ralenti agit sur les animations, pas sur les sons ni les particules.
    panel.querySelector('[data-speed]').addEventListener('change', event => window.gsap?.globalTimeline.timeScale(Number(event.target.value)));

    let frames = 0, since = window.performance.now();
    const meter = panel.querySelector('[data-fps]');
    window.gsap?.ticker.add(() => {
        frames++;
        const now = window.performance.now();
        if (now - since < 1000) return;
        meter.textContent = `${Math.round(frames * 1000 / (now - since))} i/s`;
        frames = 0;
        since = now;
    });
});
