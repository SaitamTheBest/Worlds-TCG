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
        window.worldsGame?.project?.(null);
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
        outcome(card.dataset.instanceId);
        // La loupe est ancrée dans sa colonne : elle ne suit pas la carte et ne couvre jamais le plateau.
        popup.hidden = false;
    }
    // Avant/après d'une carte de la main : énergie restante, ou raison du refus.
    function outcome(id) {
        const line = document.getElementById('gameCardFocusAction');
        if (!line) return;
        const game = window.worldsGame, card = game?.handCard?.(id);
        line.className = 'game-loupe-action';
        game?.project?.(card ? card.usageCost : null);
        if (!card) { line.textContent = ''; return; }
        const refusal = game.refusal(card);
        line.classList.toggle('is-blocked', !!refusal);
        line.textContent = refusal || (card.type === 2 ? 'Glissez-la sur un emplacement libre, ou cliquez puis choisissez l’emplacement.' : 'Cliquez pour la jouer.');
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
