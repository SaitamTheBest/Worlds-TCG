(function () {
    'use strict';
    // Tout est lisible sans ce script : il ne fait qu'animer un état déjà visible.
    const root = document.querySelector('.home');
    const gsap = window.gsap, ScrollTrigger = window.ScrollTrigger;
    if (!root || !gsap || !ScrollTrigger) return;
    gsap.registerPlugin(ScrollTrigger);

    const q = selector => Array.from(root.querySelectorAll(selector));
    const one = selector => root.querySelector(selector);

    gsap.matchMedia().add({
        motion: '(prefers-reduced-motion: no-preference)',
        wide: '(min-width: 901px) and (min-height: 600px)'
    }, context => {
        const { motion, wide } = context.conditions;
        if (!motion) return;
        root.classList.add('is-animated');

        // La carte extérieure doit rester dans la scène, sinon elle mord sur le titre.
        const spread = () => Math.min((one('.h-stage').clientWidth - one('.h-dealt').offsetWidth * 1.6) / 4, 150);

        // Entrée : la main se pose, puis le booster.
        gsap.from(q('.h-dealt-face'), { yPercent: 40, opacity: 0, duration: 1, stagger: .07, ease: 'expo.out' });
        gsap.from(one('.h-pack img'), { yPercent: -12, rotation: -8, opacity: 0, duration: 1.1, delay: .2, ease: 'expo.out' });
        gsap.from(one('#homeTitle'), { clipPath: 'inset(0 100% 0 0)', duration: 1.1, ease: 'expo.out', clearProps: 'clipPath' });

        // Défilement : le booster descend et les cinq cartes s'ouvrent en éventail.
        gsap.timeline({
            scrollTrigger: {
                trigger: one('.h-open'), start: 'top top+=60', end: wide ? 'bottom bottom' : 'bottom 40%',
                scrub: .6, invalidateOnRefresh: true
            }
        })
            .to(one('.h-pack'), { yPercent: 58, scale: .7, ease: 'none' }, 0)
            .fromTo(q('.h-dealt'),
                { x: i => (i - 2) * 30, xPercent: 0, y: i => Math.pow(i - 2, 2) * 9, rotation: i => (i - 2) * 6 },
                { x: i => (i - 2) * spread(), y: i => Math.pow(i - 2, 2) * 18 - 50, rotation: i => (i - 2) * 10, ease: 'none' }, 0);

        // L'hémicycle s'allume siège par siège, une fois : arrêté en cours de route,
        // un défilement lié afficherait un pourcentage faux.
        const assembly = { trigger: one('.h-hemicycle'), start: 'top 75%', once: true };
        gsap.from(q('.h-hemicycle circle'), {
            scale: 0, transformOrigin: '50% 50%', duration: .5, ease: 'back.out(2)', stagger: { amount: 1 }, scrollTrigger: assembly
        });
        const counter = one('[data-count]');
        const target = Number(counter?.dataset.count) || 0, written = counter?.textContent;
        if (target) {
            const value = { n: 0 };
            gsap.to(value, {
                n: target, duration: 1.5, ease: 'power2.out', scrollTrigger: { ...assembly },
                onUpdate: () => { counter.textContent = value.n.toLocaleString('fr-FR', { maximumFractionDigits: 1 }); }
            });
        }

        // Vitrine : sur grand écran, le défilement vertical fait glisser la rangée.
        const showcase = one('.h-showcase'), rail = one('.h-rail'), track = one('.h-track');
        const overflow = () => Math.max(0, track.scrollWidth - rail.clientWidth);
        const reserve = () => showcase.style.setProperty('--slide', overflow() + 'px');
        if (wide && overflow() > 40) {
            showcase.classList.add('is-sliding');
            rail.scrollLeft = 0;
            reserve();
            gsap.to(track, {
                x: () => -overflow(), ease: 'none',
                scrollTrigger: {
                    trigger: showcase, start: 'top top+=60', end: 'bottom bottom', scrub: .4,
                    invalidateOnRefresh: true, onRefreshInit: reserve
                }
            });
        }

        // L'arène se déroule comme une affiche.
        gsap.fromTo(one('.h-arena'), { clipPath: 'inset(0% 6% 0% 6%)' }, {
            clipPath: 'inset(0% 0% 0% 0%)', ease: 'none',
            scrollTrigger: { trigger: one('.h-arena'), start: 'top bottom', end: 'top 45%', scrub: true }
        });

        // Les annonces se tirent comme des bulletins, une seule fois.
        const titles = q('.h-entry h3');
        titles.forEach(title => gsap.from(title, {
            xPercent: 4, opacity: 0, duration: .8, ease: 'expo.out',
            scrollTrigger: { trigger: title, start: 'top 90%', once: true }
        }));

        return () => {
            root.classList.remove('is-animated');
            showcase.classList.remove('is-sliding');
            if (counter) counter.textContent = written;
        };
    });

    // Les polices et les cartes changent les hauteurs ; un filtre d'annonces aussi.
    const refresh = () => ScrollTrigger.refresh();
    window.addEventListener('load', refresh, { once: true });
    document.fonts?.ready.then(refresh);
    root.querySelector('.h-filters')?.addEventListener('change', refresh);
})();
