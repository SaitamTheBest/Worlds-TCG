(function () {
    'use strict';
    const page = document.getElementById('gamePage');
    const popup = document.getElementById('gameCardFocus');
    const visual = document.getElementById('gameCardFocusVisual');
    const status = document.getElementById('gameCardFocusStatus');
    if (!page || !popup || !visual) return;
    let source = null, timer;
    function hide() {
        window.clearTimeout(timer);
        source = null;
        popup.hidden = true;
    }
    function show(card) {
        if (!card.isConnected || document.querySelector('dialog[open]')) return hide();
        const id = card.querySelector('[data-card-component]')?.dataset.cardComponent;
        if (!id) return hide();
        const mount = document.createElement('div');
        mount.dataset.cardMode = 'inspection';
        mount.className = 'game-card-focus-mount';
        mount.dataset.cardComponent = id;
        visual.replaceChildren(mount);
        window.worldsCardComponents?.hydrate(visual);
        status.textContent = [card.querySelector('.game-card-hp')?.textContent,
            card.querySelector('.game-card-states')?.getAttribute('aria-label')].filter(Boolean).join(' · ');
        status.hidden = !status.textContent;
        describe(card.dataset.instanceId);
        popup.hidden = false;
        const rect = card.getBoundingClientRect();
        const width = popup.offsetWidth, height = popup.offsetHeight;
        // Du côté opposé à la carte quand la place le permet : elle ne masque pas ce qu'on regarde.
        const left = rect.left + (rect.width || 0) / 2 > window.innerWidth / 2 ? rect.left - width - 16 : rect.right + 16;
        popup.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
        popup.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))}px`;
    }
    function describe(id) {
        const list = document.getElementById('gameCardFocusAbilities');
        if (!list) return;
        const state = window.worldsGame?.card(id);
        list.replaceChildren();
        const add = (title, text) => {
            const term = document.createElement('dt'), value = document.createElement('dd');
            term.textContent = title; value.textContent = text;
            list.appendChild(term); list.appendChild(value);
        };
        for (const effect of state ? window.worldsGame.effects(state) : []) add(effect.label, effect.description);
        for (const ability of state?.abilities || []) {
            const kind = ability.type === 1 ? 'Compétence' : ability.type === 2 ? 'Talent' : 'Effet';
            const limits = [ability.usageCost > 0 && `${ability.usageCost} énergie`, ability.cooldown > 0 && `recharge ${ability.cooldown} tour(s)`,
                ability.unavailableReason].filter(Boolean).join(' · ');
            add(`${kind} · ${ability.name}${limits ? ` · ${limits}` : ''}`, ability.description);
        }
    }
    function inspect(event) {
        if (event.pointerType === 'touch' || event.buttons > 0) return;
        if (event.target.closest('.game-effect-icon')) return hide();
        const card = event.target.closest('.game-card[data-instance-id]');
        if (!card || card === source) return;
        hide();
        source = card;
        timer = window.setTimeout(() => { if (source === card) show(card); }, event.type === 'focusin' ? 0 : 180);
    }
    function leave(event) {
        if (source && !source.contains(event.relatedTarget)) hide();
    }
    page.addEventListener('pointerover', inspect);
    page.addEventListener('pointerout', leave);
    page.addEventListener('focusin', inspect);
    page.addEventListener('focusout', leave);
    // The preview never captures input or changes the selected card/target.
    page.addEventListener('pointerdown', hide, true);
    page.addEventListener('click', hide, true);
    page.addEventListener('dragstart', hide, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') hide(); });
    window.addEventListener('resize', hide);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    new MutationObserver(() => { if (source && !source.isConnected) hide(); })
        .observe(page, { childList: true, subtree: true });
})();
