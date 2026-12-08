(() => {
    'use strict';
    const root = document.querySelector('[data-market-list], [data-market-auction]');
    if (!root) return;
    const $ = selector => root.querySelector(selector);
    const list = root.hasAttribute('data-market-list');
    const feedback = $('[data-market-feedback]');
    const connectionLabel = $('[data-market-connection]');
    const motion = () => window.gsap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const money = value => `${Number(value).toLocaleString('fr-FR')} ¤`;
    let clockOffset = 0, debounce, searchDelay, request, busy = false, stopped = false;

    const notify = (message, error = false) => {
        feedback.hidden = false;
        feedback.className = `wt-note${error ? ' wt-note--error' : ''}`;
        feedback.textContent = message;
        feedback.setAttribute('role', error ? 'alert' : 'status');
    };

    /* ---------- Horloge partagée, calée sur le serveur ---------- */

    // Jours et heures tant que c'est loin, les secondes seulement sous cinq minutes.
    const remaining = seconds => {
        const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600), minutes = Math.floor(seconds % 3600 / 60);
        if (days) return `${days} j ${hours} h`;
        if (hours) return `${hours} h ${String(minutes).padStart(2, '0')}`;
        if (seconds >= 300) return `${minutes} min`;
        return minutes ? `${minutes} min ${String(seconds % 60).padStart(2, '0')} s` : `${seconds} s`;
    };
    const tick = () => {
        const now = Date.now() + clockOffset;
        root.querySelectorAll('[data-market-end]').forEach(element => {
            const seconds = Math.max(0, Math.ceil((Date.parse(element.dataset.marketEnd) - now) / 1000));
            const text = seconds ? remaining(seconds) : 'Clôture en cours';
            if (element.textContent !== text) element.textContent = text;
            element.dataset.urgency = seconds < 300 ? 'soon' : '';
            if (!seconds && !list) $('[data-market-bid] button[type=submit]')?.setAttribute('disabled', '');
        });
    };
    const formats = {
        short: { day: '2-digit', month: '2-digit' },
        seconds: { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' },
        full: { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    };
    // Applique à un fragment fraîchement reçu : heure serveur, dates locales, horloge, icônes.
    const hydrate = () => {
        const stamp = $('[data-server-utc]');
        if (stamp && !stamp.dataset.read) { stamp.dataset.read = '1'; clockOffset = Date.parse(stamp.dataset.serverUtc) - Date.now(); }
        root.querySelectorAll('[data-market-date]').forEach(element => {
            element.textContent = new Date(element.getAttribute('datetime')).toLocaleString('fr-FR', formats[element.dataset.marketDate] || formats.full);
        });
        tick();
        window.lucide?.createIcons();
        if (!list) syncBid();
    };

    const fragment = async (url, signal) => {
        const response = await fetch(url, { signal });
        if (!response.ok || response.redirected) throw new Error('Actualisation impossible');
        const template = document.createElement('template');
        template.innerHTML = await response.text();
        return template.content;
    };

    /* ---------- Listes ---------- */

    const listUrl = () => {
        const url = new URL(root.dataset.listUrl, location.origin);
        new URLSearchParams(location.search).forEach((value, key) => url.searchParams.set(key, value));
        url.searchParams.set('mode', root.dataset.mode);
        return url;
    };
    // Remplace seulement les cartouches modifiés ; les cartes déjà affichées ne sont pas reconstruites.
    const refreshList = async (replace = false) => {
        request?.abort();
        const current = request = new AbortController();
        const target = $('[data-market-listings]');
        target.setAttribute('aria-busy', 'true');
        try {
            const fresh = await fragment(listUrl(), current.signal);
            const ids = scope => [...scope.querySelectorAll('[data-lot]')].map(lot => lot.dataset.lot).join();
            if (!replace && ids(fresh) && ids(fresh) === ids(target)) {
                fresh.querySelectorAll('[data-lot]').forEach(lot => {
                    const old = target.querySelector(`[data-lot="${lot.dataset.lot}"]`);
                    const price = element => element.querySelector('.mk-price strong').textContent;
                    const changed = price(old) !== price(lot);
                    old.dataset.tone = lot.dataset.tone;
                    old.querySelector('.mk-plate').replaceWith(lot.querySelector('.mk-plate'));
                    if (changed && motion()) window.gsap.from(old.querySelector('.mk-price strong'), { y: 8, opacity: 0, duration: .35, ease: 'power3.out' });
                });
                target.querySelector('[data-server-utc]').replaceWith(fresh.querySelector('[data-server-utc]'));
            } else target.replaceChildren(fresh);
            $('[data-market-fresh]').hidden = true;
            feedback.hidden = true;
            hydrate();
        } catch (error) {
            if (error.name !== 'AbortError') notify('Le marché ne peut pas être actualisé. Vérifiez votre connexion puis réessayez.', true);
        } finally {
            if (request === current) target.removeAttribute('aria-busy');
        }
    };

    if (list) {
        const form = $('[data-market-filters]');
        const apply = (delay) => {
            clearTimeout(searchDelay);
            searchDelay = setTimeout(() => {
                const query = new URLSearchParams([...new FormData(form)].filter(([, value]) => value !== '')).toString();
                if (query === location.search.slice(1)) return;
                history.replaceState(null, '', query ? `?${query}` : location.pathname);
                refreshList(true);
            }, delay);
        };
        form.querySelector('input[name=search]').addEventListener('input', () => apply(350));
        form.querySelector('select[name=sort]')?.addEventListener('change', () => apply(0));
        // Les filtres avancés rechargent la page : pastilles et compteurs restent exacts.

        const view = mode => {
            root.dataset.view = mode;
            form.querySelectorAll('[data-market-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.marketView === mode)));
        };
        let saved = null;
        try { saved = localStorage.getItem('worlds:market-view'); } catch { }
        view(saved === 'list' ? 'list' : 'gallery');
        form.querySelectorAll('[data-market-view]').forEach(button => button.addEventListener('click', () => {
            view(button.dataset.marketView);
            try { localStorage.setItem('worlds:market-view', button.dataset.marketView); } catch { }
        }));
        $('[data-market-fresh]').addEventListener('click', () => refreshList(true));
        form.addEventListener('keydown', event => { if (event.key === 'Escape') form.querySelector('.mk-filters')?.removeAttribute('open'); });
    }

    /* ---------- Salle d'enchère ---------- */

    const state = () => $('.mk-state');
    const bidForm = $('[data-market-bid]');
    const cancelForm = $('[data-market-cancel]');
    const amountInput = bidForm?.querySelector('input[name=amount]');

    // Ce que le joueur engage : la mise entière, ou la seule différence s'il est déjà en tête.
    const commitment = amount => {
        const data = state().dataset;
        const debit = data.leading === 'true' ? amount - Number(data.price) : amount;
        return { debit, after: Number(data.balance) - debit };
    };
    function syncBid() {
        const data = state().dataset, open = data.active === 'true';
        if (cancelForm) {
            cancelForm.hidden = !open;
            cancelForm.querySelector('button').disabled = busy || data.canCancel !== 'true';
        }
        if (!bidForm) return;
        bidForm.hidden = !open;
        amountInput.min = data.minimum;
        amountInput.placeholder = `${Number(data.minimum).toLocaleString('fr-FR')} minimum`;
        const amount = Number(amountInput.value);
        const recap = bidForm.querySelector('[data-market-recap]');
        let problem = '', text = 'Saisissez un montant pour voir ce qui sera réservé.';
        if (amountInput.value) {
            const { debit, after } = commitment(amount);
            if (!Number.isInteger(amount) || amount < Number(data.minimum)) problem = `Il faut au moins ${money(data.minimum)}.`;
            else if (after < 0) problem = `Solde insuffisant : il manque ${money(-after)}.`;
            text = problem || `Réservé maintenant : ${money(debit)}. Solde disponible ensuite : ${money(after)}.`;
        }
        if (recap.textContent !== text) recap.textContent = text;
        recap.dataset.invalid = String(!!problem);
        bidForm.querySelector('button[type=submit]').disabled = busy || !open || !!problem;
    }

    // Une seule fois par vente, et seulement quand le serveur l'a conclue.
    const celebrate = () => {
        const key = `worlds:won:${root.dataset.marketAuction}`;
        try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }
        notify(`Carte remportée pour ${money(state().dataset.price)} et ajoutée à votre collection.`);
        if (!motion()) return;
        const card = $('.mk-stage .tcg-card');
        window.gsap.fromTo(card, { scale: .86, rotationY: -35, transformPerspective: 900 },
            { scale: 1, rotationY: 0, duration: 1.1, ease: 'expo.out', clearProps: 'transform' });
        window.worldsCardFx?.reveal(card, { strength: .8 });
    };

    const refreshState = async () => {
        request?.abort();
        const current = request = new AbortController();
        try {
            const fresh = await fragment(new URL(root.dataset.stateUrl, location.origin), current.signal);
            const previous = { price: state().dataset.price, tone: state().dataset.tone };
            const open = $('.mk-history').open;
            $('[data-market-state]').replaceChildren(fresh);
            $('.mk-history').open = open;
            hydrate();
            // « Votre enchère est enregistrée » devient faux dès qu'on n'est plus en tête.
            if (previous.tone === 'win' && state().dataset.tone !== 'win') feedback.hidden = true;
            if (motion() && state().dataset.price !== previous.price) window.gsap.from($('[data-market-current]'), { y: 14, opacity: 0, duration: .45, ease: 'power3.out' });
            if (motion() && state().dataset.tone !== previous.tone) window.gsap.from($('.mk-state > .mk-flag'), { scale: .9, opacity: 0, duration: .35, ease: 'power3.out' });
            if (state().dataset.won === 'true') celebrate();
        } catch (error) {
            if (error.name !== 'AbortError') notify('L’enchère ne peut pas être actualisée. Vérifiez votre connexion.', true);
        }
    };
    const refresh = () => list ? refreshList() : refreshState();

    const send = async (form, body) => {
        busy = true; syncBid();
        try {
            const response = await fetch(form.action, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', RequestVerificationToken: form.querySelector('input[name=__RequestVerificationToken]').value },
                body
            });
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) throw new Error('Trop de demandes à la suite. Patientez un instant.');
            if (!response.ok || response.redirected) throw new Error(data.message || 'L’action a échoué. Rechargez la page puis réessayez.');
            notify(data.message);
            if (amountInput) amountInput.value = '';
        } catch (error) {
            // Réseau coupé : le serveur a pu enregistrer l'action, l'état rechargé fait foi.
            notify(error instanceof TypeError ? 'Connexion perdue. Vérifiez l’état de l’enchère avant de réessayer.' : error.message, true);
        } finally {
            busy = false;
            await refreshState();
            syncBid();
        }
    };

    if (!list) {
        amountInput?.addEventListener('input', syncBid);
        root.querySelectorAll('[data-market-step]').forEach(button => button.addEventListener('click', () => {
            const minimum = Number(state().dataset.minimum), step = Number(button.dataset.marketStep);
            amountInput.value = step ? Math.max(Number(amountInput.value) || minimum, minimum) + step : minimum;
            syncBid();
        }));
        bidForm?.addEventListener('submit', async event => {
            event.preventDefault();
            if (busy) return;
            const amount = Number(amountInput.value);
            if (!amountInput.value || !amountInput.checkValidity()) { amountInput.reportValidity(); return; }
            const { debit, after } = commitment(amount);
            busy = true; syncBid();
            const ok = await window.worldsConfirmation.ask(
                `Votre enchère : ${money(amount)}\nRéservé maintenant : ${money(debit)}\nSolde disponible ensuite : ${money(after)}\nFrais : aucuns\n\nUne enchère ne se retire pas. Le montant vous est rendu si vous êtes dépassé.`,
                { title: 'Confirmer l’enchère', confirmText: `Miser ${money(amount)}`, cancelText: 'Revenir' });
            busy = false; syncBid();
            if (ok) await send(bidForm, JSON.stringify({ amount }));
        });
        cancelForm?.addEventListener('submit', async event => {
            event.preventDefault();
            if (busy) return;
            if (!await window.worldsConfirmation.ask('Annuler cette vente et récupérer la carte ?', { title: 'Annuler la vente', confirmText: 'Annuler la vente', cancelText: 'Garder la vente' })) return;
            await send(cancelForm);
        });

        // Le retour ramène à la liste telle qu'elle était (recherche, filtres, page).
        try {
            const from = new URL(document.referrer);
            if (from.origin === location.origin && /^\/Market(\/(MyBids|MySales|History))?$/.test(from.pathname))
                $('[data-market-back]').href = from.pathname + from.search;
        } catch { }

        const dialog = $('[data-market-zoom-dialog]');
        $('[data-market-zoom]').addEventListener('click', () => {
            const copy = $('.mk-stage .mk-card-mount').cloneNode(true);
            copy.querySelectorAll('.tcg-fx').forEach(node => node.remove());
            dialog.querySelector('[data-market-zoom-slot]').replaceChildren(copy);
            dialog.showModal();
            if (motion()) window.gsap.from(copy, { scale: .92, opacity: 0, duration: .3, ease: 'power3.out' });
        });
        dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        dialog.addEventListener('close', () => dialog.querySelector('[data-market-zoom-slot]').replaceChildren());
    }

    /* ---------- Temps réel : une connexion, une horloge, tout s'arrête en quittant la page ---------- */

    hydrate();
    if (!list && state().dataset.won === 'true') celebrate();
    const clock = setInterval(tick, 1000);
    // Rattrape les messages manqués sans interroger le serveur quand l'onglet est caché.
    const reconcile = setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    const schedule = () => { clearTimeout(debounce); debounce = setTimeout(onVisible, 400); };
    let connection;
    window.addEventListener('pagehide', () => {
        stopped = true;
        clearInterval(clock); clearInterval(reconcile); clearTimeout(debounce); clearTimeout(searchDelay);
        request?.abort();
        connection?.stop();
    });
    // Page restaurée par le bouton Retour : on repart d'un état frais.
    window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

    if (!window.signalR) { connectionLabel.textContent = 'Actualisation chaque minute'; return; }
    connection = new window.signalR.HubConnectionBuilder().withUrl('/hubs/market').withAutomaticReconnect().build();
    const label = (text, live = false) => { connectionLabel.textContent = text; connectionLabel.classList.toggle('connected', live); };
    connection.on('MarketChanged', event => {
        if (!list) { if (event.auctionId === root.dataset.marketAuction) schedule(); return; }
        if (root.querySelector(`[data-lot="${event.auctionId}"]`)) schedule();
        // Une vente hors de la page affichée : on le signale sans déplacer les cartes sous le curseur.
        else if (root.dataset.mode !== 'history') $('[data-market-fresh]').hidden = false;
    });
    connection.onreconnecting(() => label('Reconnexion…'));
    connection.onreconnected(() => { label('En direct', true); refresh(); });
    const start = async () => {
        if (stopped) return;
        try { await connection.start(); label('En direct', true); }
        catch { label('Hors ligne, nouvelle tentative…'); setTimeout(start, 5000); }
    };
    connection.onclose(() => { if (!stopped) { label('Connexion interrompue'); setTimeout(start, 5000); } });
    start();
})();
