/* Boutique : présentoir en perspective, éclairage propre à chaque extension, départ vers l'ouverture.
   Sans ce script, la liste et les formulaires restent utilisables. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    window.lucide?.createIcons();
    const root = document.querySelector('.shop');
    const gsap = window.gsap, packKit = window.worldsBoosterPack;
    if (!root) return;

    const audio = window.worldsBoosterAudio.create({ baseUrl: root.dataset.soundBaseUrl });
    audio.bindControls(root.querySelector('.bo-sound'));
    audio.preload(['ui-hover', 'ui-click', 'pack-select', 'transition', 'card-slide-1', 'card-slide-2', 'card-slide-3']);

    const quickToggle = root.querySelector('#bo-quick');
    let quick = false;
    try { quick = window.localStorage.getItem('worlds-booster-quick') === 'true'; } catch { /* facultatif */ }
    quickToggle.checked = quick;
    quickToggle.addEventListener('change', () => {
        quick = quickToggle.checked;
        try { window.localStorage.setItem('worlds-booster-quick', String(quick)); } catch { /* ignore */ }
        audio.unlock();
        audio.play('ui-click');
    });

    const stage = root.querySelector('.shop-stage');
    const slides = [...root.querySelectorAll('.shop-slide')];
    const alertBox = root.querySelector('.shop-alert');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    if (!gsap || !packKit || !slides.length) return;

    const prev = root.querySelector('.shop-prev'), next = root.querySelector('.shop-next');
    const index = [...root.querySelectorAll('[data-slide]')];
    const accents = [];
    let active = 0, leaving = false, swipe = null;

    root.classList.add('is-ready');
    const single = slides.length === 1;
    prev.hidden = next.hidden = single;

    // Une seule extension : deux exemplaires du même paquet derrière, comme sur un présentoir.
    const ghosts = [];

    slides.forEach(async (slide, i) => {
        const host = slide.querySelector('.shop-pack');
        const data = await packKit.inspect(slide.dataset.image);
        const spec = { ...data, name: slide.dataset.name, code: slide.dataset.code };
        accents[i] = data.accent;
        host.replaceChildren(packKit.face(spec));
        if (single) {
            [-1, 1].forEach(side => {
                const ghost = packKit.el('shop-pack shop-ghost', slide);
                ghost.setAttribute('aria-hidden', 'true');
                ghost.appendChild(packKit.face(spec));
                slide.insertBefore(ghost, host);
                gsap.set(ghost, { xPercent: side * 46, rotationY: -side * 24, rotation: side * 5, z: -190 });
                ghosts.push(ghost);
            });
            if (!reduced) gsap.from(ghosts, { xPercent: 0, rotationY: 0, rotation: 0, duration: 1, ease: 'expo.out', delay: .15 });
        }
        if (i === active) light();
    });

    function light() {
        root.style.setProperty('--accent', accents[active] || '#f4c430');
    }

    function arrange(instant = false) {
        const step = Math.min(stage.clientWidth * .34, 330);
        slides.forEach((slide, i) => {
            const offset = i - active, distance = Math.abs(offset);
            const current = offset === 0;
            slide.classList.toggle('is-active', current);
            slide.querySelector('.shop-info').inert = !current;
            const host = slide.querySelector('.shop-pack:not(.shop-ghost)');
            gsap.to(host, {
                x: offset * step, z: -distance * 220, rotationY: Math.max(-1, Math.min(1, -offset)) * 38,
                opacity: distance > 2 ? 0 : 1, filter: `brightness(${current ? 1 : Math.max(.22, .5 - distance * .12)})`,
                duration: instant || reduced ? 0 : .75, ease: 'expo.out', overwrite: 'auto'
            });
            host.style.zIndex = String(20 - distance);
        });
        index.forEach((button, i) => button.setAttribute('aria-current', String(i === active)));
        prev.disabled = active === 0;
        next.disabled = active === slides.length - 1;
        light();
    }

    function go(target) {
        const wanted = Math.max(0, Math.min(slides.length - 1, target));
        if (wanted === active || leaving) return;
        const direction = Math.sign(wanted - active);
        active = wanted;
        audio.unlock();
        audio.play('card-slide', { pan: direction * .5 });
        audio.play('pack-select', { delay: .12, gain: .6 });
        arrange();
        const info = slides[active].querySelector('.shop-info');
        if (!reduced) gsap.fromTo(info.children, { x: direction * 28, opacity: 0 }, { x: 0, opacity: 1, duration: .45, stagger: .05, ease: 'expo.out' });
    }

    prev.addEventListener('click', () => go(active - 1));
    next.addEventListener('click', () => go(active + 1));
    index.forEach(button => button.addEventListener('click', () => go(Number(button.dataset.slide))));
    root.addEventListener('keydown', event => {
        if (event.target.matches('input')) return;
        if (event.key === 'ArrowLeft') go(active - 1);
        else if (event.key === 'ArrowRight') go(active + 1);
    });

    slides.forEach((slide, i) => slide.querySelector('.shop-pack').addEventListener('click', () => {
        if (i !== active) go(i);
        else { audio.unlock(); audio.play('pack-select'); nudge(); }
    }));

    function nudge() {
        if (reduced) return;
        const host = slides[active].querySelector('.shop-pack:not(.shop-ghost)');
        gsap.timeline()
            .to(host, { scale: .965, duration: .1, ease: 'power2.out' })
            .to(host, { scale: 1, duration: .6, ease: 'elastic.out(1, .4)' });
    }

    // Balayage tactile ou souris sur le présentoir.
    stage.addEventListener('pointerdown', event => {
        if (!event.target.closest('button, a')) swipe = { x: event.clientX };
    });
    window.addEventListener('pointerup', event => {
        if (!swipe) return;
        const travel = event.clientX - swipe.x;
        swipe = null;
        if (Math.abs(travel) > 50) go(active - Math.sign(travel));
    });

    // Inclinaison et reflet selon le curseur, uniquement sur le paquet au premier plan.
    stage.addEventListener('pointermove', event => {
        if (reduced || leaving || event.pointerType === 'touch') return;
        const host = slides[active].querySelector('.shop-pack:not(.shop-ghost)');
        const rect = stage.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - .5, y = (event.clientY - rect.top) / rect.height - .5;
        gsap.to(host, { rotationY: x * 26, rotationX: -y * 12, duration: .5, ease: 'power2.out', overwrite: 'auto' });
        host.style.setProperty('--gx', `${50 + x * 120}%`);
        host.style.setProperty('--gy', `${40 + y * 90}%`);
    });
    stage.addEventListener('pointerleave', () => {
        if (!leaving) gsap.to(slides[active].querySelector('.shop-pack:not(.shop-ghost)'), { rotationY: 0, rotationX: 0, duration: .8, ease: 'power3.out', overwrite: 'auto' });
    });

    root.querySelectorAll('.shop-btn').forEach(button => button.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') audio.play('ui-hover');
    }));
    root.querySelectorAll('[data-booster-drop-url]').forEach(button => button.addEventListener('click', () => {
        audio.unlock();
        audio.play('ui-click');
    }));

    /* ---------- Départ vers l'ouverture : un seul achat, le paquet rejoint le centre ---------- */

    root.querySelectorAll('.shop-open').forEach(form => form.addEventListener('submit', event => {
        if (leaving) { event.preventDefault(); return; }
        if (window.navigator.onLine === false) {
            event.preventDefault();
            alertBox.hidden = false;
            alertBox.textContent = 'Vous êtes hors ligne : le booster n’a pas été acheté.';
            return;
        }
        leaving = true;
        const buttons = root.querySelectorAll('.shop-open button');
        buttons.forEach(button => { button.disabled = true; });
        audio.unlock();
        audio.play('ui-click');
        if (quick || reduced) return; // envoi immédiat

        event.preventDefault();
        const slide = form.closest('.shop-slide');
        const host = slide.querySelector('.shop-pack:not(.shop-ghost)');
        const from = host.getBoundingClientRect();
        audio.play('transition');
        root.classList.add('is-leaving');
        // Onglet masqué ou animation ralentie : l'envoi ne doit pas attendre la mise en scène.
        let sent = false;
        const send = () => { if (!sent) { sent = true; form.submit(); } };
        window.setTimeout(send, 1500);
        gsap.timeline({ onComplete: send })
            .to([...slide.querySelector('.shop-info').children, ...ghosts], { opacity: 0, y: 20, duration: .22, stagger: .02 }, 0)
            .to(slides.filter(other => other !== slide).map(other => other.querySelector('.shop-pack')), { opacity: 0, z: -600, duration: .35 }, 0)
            .to(host, { scale: .94, duration: .14, ease: 'power2.out' }, 0)
            .to(host, {
                x: 0, y: window.innerHeight / 2 - from.top - from.height / 2, z: 60, rotationY: 0, rotationX: 0,
                scale: 1, duration: .55, ease: 'expo.inOut'
            }, .1);
    }));

    // Retour arrière du navigateur : la page restaurée redevient utilisable.
    window.addEventListener('pageshow', event => {
        if (!event.persisted) return;
        window.location.reload();
    });
    window.addEventListener('pagehide', () => audio.dispose());
    window.addEventListener('resize', () => arrange(true));

    arrange(true);
    if (!reduced) gsap.from(slides[active].querySelector('.shop-pack:not(.shop-ghost)'), { y: 60, rotationY: -40, duration: 1.1, ease: 'expo.out' });
});
