/* Menu principal, menu du joueur et variations réelles des soldes. */
(function () {
    'use strict';

    const root = document.documentElement;
    const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const format = value => Math.round(value).toLocaleString('fr-FR');

    function remember(key, value) {
        try { window.sessionStorage.setItem(key, value); } catch { /* stockage refusé : pas d'animation entre pages */ }
    }

    function show(element, from, to) {
        const plate = element.closest('.tcg-balance-widget') || element.parentElement;
        const delta = Math.round(to - from);
        if (!delta) { element.textContent = format(to); return; }

        plate.querySelector('.hud-delta')?.remove();
        const chip = document.createElement('span');
        chip.className = 'hud-delta';
        chip.dataset.sign = delta > 0 ? '+' : '-';
        chip.setAttribute('role', 'status');
        chip.textContent = `${delta > 0 ? '+' : '−'}${format(Math.abs(delta))}`;
        plate.append(chip);
        plate.classList.remove('is-gain', 'is-loss', 'is-changed');
        void plate.offsetWidth;
        plate.classList.add(delta > 0 ? 'is-gain' : 'is-loss', 'is-changed');
        window.clearTimeout(element.hudTimer);
        element.hudTimer = window.setTimeout(() => {
            chip.remove();
            plate.classList.remove('is-gain', 'is-loss', 'is-changed');
        }, 2400);

        element.hudTween?.kill();
        if (!window.gsap || reduced()) { element.textContent = format(to); return; }
        const counter = { value: from };
        element.hudTween = window.gsap.to(counter, {
            value: to, duration: .9, ease: 'power2.out',
            onUpdate: () => { element.textContent = format(counter.value); }
        });
    }

    // Le montant affiché suit toujours la valeur reçue ; l'animation n'est que la transition.
    function amount(element, value) {
        const to = Number(value);
        if (!element || value === null || !Number.isFinite(to)) return;
        const from = Number(element.dataset.value);
        element.dataset.value = String(to);
        const key = element.dataset.hudKey;
        if (key) remember(key, String(to));
        if (Number.isFinite(from) && from !== to) show(element, from, to);
        else element.textContent = format(to);
    }

    window.worldsHud = { amount };

    function amountsAcrossPages() {
        // Sur les écrans immersifs la barre est masquée : la variation se montrera au retour.
        if (document.querySelector('.booster-opening, #gamePage')) return;
        const user = document.querySelector('.tcg-user-info strong')?.textContent.trim() || '';
        [['solde', '[data-current-balance]'], ['jetons', '#userCardBalance']].forEach(([name, selector]) => {
            const element = document.querySelector(`.tcg-topbar ${selector}`);
            if (!element) return;
            element.dataset.hudKey = `worlds:${name}:${user}`;
            let before = null;
            try { before = window.sessionStorage.getItem(element.dataset.hudKey); } catch { /* idem */ }
            const now = Number(element.dataset.value);
            remember(element.dataset.hudKey, String(now));
            if (before !== null && Number(before) !== now) window.setTimeout(() => show(element, Number(before), now), 450);
        });
    }

    function navigation() {
        const side = document.getElementById('hudNav');
        if (!side) return;
        const collapse = document.getElementById('hudCollapse');
        const menu = document.getElementById('hudMenu');
        const backdrop = document.querySelector('.nav-backdrop');
        const phone = window.matchMedia('(max-width: 640px)');
        const collapsed = () => !phone.matches && (root.classList.contains('nav-collapsed') || !!document.getElementById('gamePage'));

        const label = () => {
            const closed = root.classList.contains('nav-collapsed');
            collapse.setAttribute('aria-expanded', String(!closed));
            collapse.dataset.tip = 'Déplier le menu';
            collapse.setAttribute('aria-label', closed ? 'Déplier le menu' : 'Réduire le menu');
        };
        label();
        collapse.addEventListener('click', () => {
            const closed = root.classList.toggle('nav-collapsed');
            try { window.localStorage.setItem('worlds:nav', closed ? 'collapsed' : 'open'); } catch { /* préférence non mémorisée */ }
            label();
            hideTip();
            // Les mises en page mesurées (accueil, cartes) se recalent une fois la largeur stable.
            window.setTimeout(() => window.dispatchEvent(new window.Event('resize')), 360);
        });

        const tip = document.createElement('div');
        tip.className = 'hud-tip';
        tip.setAttribute('aria-hidden', 'true');
        tip.hidden = true;
        document.body.append(tip);
        function hideTip() { tip.hidden = true; }
        function showTip(event) {
            const item = event.target.closest('[data-tip]');
            if (!item || !collapsed()) { hideTip(); return; }
            const box = item.getBoundingClientRect();
            tip.textContent = item.dataset.tip;
            tip.style.left = `${side.getBoundingClientRect().right + 10}px`;
            tip.style.top = `${box.top + box.height / 2}px`;
            tip.hidden = false;
        }
        side.addEventListener('pointerover', showTip);
        side.addEventListener('focusin', showTip);
        side.addEventListener('pointerleave', hideTip);
        side.addEventListener('focusout', hideTip);
        side.querySelector('.nav-scroll').addEventListener('scroll', hideTip, { passive: true });

        function drawer(open, restore = true) {
            document.body.classList.toggle('nav-open', open);
            backdrop.hidden = !open;
            menu.setAttribute('aria-expanded', String(open));
            document.querySelector('.main-with-sidebar').inert = open;
            if (open) {
                window.requestAnimationFrame(() => side.querySelector('a')?.focus());
                if (window.gsap && !reduced()) window.gsap.from(side.querySelectorAll('.nav-group'), { x: -18, opacity: 0, duration: .3, stagger: .04, ease: 'power3.out', clearProps: 'all' });
            } else if (restore) menu.focus();
        }
        menu?.addEventListener('click', () => drawer(!document.body.classList.contains('nav-open')));
        backdrop.addEventListener('click', () => drawer(false));
        phone.addEventListener('change', () => drawer(false, false));
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            hideTip();
            if (document.body.classList.contains('nav-open')) drawer(false);
            const wallet = document.activeElement?.closest?.('.hud-wallet');
            if (wallet) document.activeElement.blur();
        });
    }

    function userMenu() {
        const menu = document.getElementById('tcgUserMenu');
        const trigger = document.getElementById('tcgUserMenuTrigger');
        const panel = document.getElementById('tcgUserDropdown');
        if (!menu || !trigger || !panel) return;
        const isOpen = () => menu.classList.contains('is-open');
        function set(open) {
            if (open === isOpen()) return;
            menu.classList.toggle('is-open', open);
            trigger.setAttribute('aria-expanded', String(open));
            if (open && window.gsap && !reduced()) {
                window.gsap.fromTo(panel, { clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)', duration: .3, ease: 'power3.out', clearProps: 'clipPath' });
                window.gsap.from(panel.querySelectorAll('.tcg-user-dropdown-item'), { x: 14, opacity: 0, duration: .25, stagger: .03, ease: 'power2.out', clearProps: 'all' });
            }
        }
        trigger.addEventListener('click', () => set(!isOpen()));
        document.addEventListener('click', event => { if (!menu.contains(event.target)) set(false); });
        menu.addEventListener('focusout', event => { if (event.relatedTarget && !menu.contains(event.relatedTarget)) set(false); });
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !isOpen()) return;
            set(false);
            trigger.focus();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        navigation();
        userMenu();
        amountsAcrossPages();
    });
})();
