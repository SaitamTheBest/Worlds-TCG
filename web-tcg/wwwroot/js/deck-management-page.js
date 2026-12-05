/**
 * Gestion des decks - Page dédiée
 * Inclut la sélection des variantes de cartes (Normal, Full Art, Alternate Art)
 */

(function () {
    'use strict';

    // Éléments DOM
    const DOM = {
        deckEmptyState: null,
        deckListContainer: null,
        deckList: null,

        deckModal: null,
        deckModalBackdrop: null,
        deckModalTitle: null,
        deckModalClose: null,

        deckId: null,
        deckName: null,
        deckLeaderSelect: null,
        deckCardGrid: null,
        deckCountLabel: null,
        deckError: null,

        deckSaveButton: null,
        deckDeleteButton: null,

        createButtonHeader: null,
        createButtonEmpty: null
    };

    // État de l'application
    const state = {
        leaders: [],
        cardsGrouped: new Map(), // gameplayCardId -> { name, type, variants: [{ cardId, artType, ... }] }
        selectedCards: new Map(), // cardId (variant spécifique) -> quantity
        isEditing: false,
        currentEditingDeckId: null
    };
    const CARDS_PER_PAGE = 50;
    state.cardPage = 1;

    /**
     * Initialisation au chargement du DOM
     */
    function initDOM() {

        DOM.deckEmptyState = document.getElementById('worldsDeckEmptyState');
        DOM.deckListContainer = document.querySelector('.worlds-deck-list-container');
        DOM.deckList = document.getElementById('worldsDeckList');

        DOM.deckModal = document.getElementById('worldsDeckModal');
        DOM.deckModalBackdrop = document.getElementById('worldsDeckModalBackdrop');
        DOM.deckModalTitle = document.getElementById('worldsDeckModalTitle');
        DOM.deckModalClose = document.getElementById('worldsDeckModalClose');

        DOM.deckId = document.getElementById('worldsDeckId');
        DOM.deckName = document.getElementById('worldsDeckName');
        DOM.deckLeaderSelect = document.getElementById('worldsDeckLeaderSelect');
        DOM.deckCardGrid = document.getElementById('worldsDeckCardGrid');
        DOM.deckCountLabel = document.getElementById('worldsDeckCountLabel');
        DOM.deckError = document.getElementById('worldsDeckError');

        DOM.deckSaveButton = document.getElementById('worldsDeckSaveButton');
        DOM.deckDeleteButton = document.getElementById('worldsDeckDeleteButton');

        DOM.createButtonHeader = document.getElementById('worldsDeckCreateButton') || document.getElementById('worldsCreateDeckButton');
        DOM.createButtonEmpty = document.getElementById('worldsDeckCreateButtonEmpty');
    }

    /**
     * Initialisation complète
     */
    async function init() {
        try {
            initDOM();

            attachEventListeners();
            await loadDecks();
            const edit = new URLSearchParams(globalThis.location?.search || '').get('edit');
            if (edit) await editDeck(edit);

            if (typeof lucide !== 'undefined') {
                lucide.createIcons();
            }

        } catch (error) {
            console.error('Erreur lors de l\'initialisation:', error);
            setError('Erreur lors du chargement de la page');
        }
    }

    /**
     * Charger les leaders et les cartes groupées par gameplay card
     */
    async function loadBuilderData() {
        try {

            const response = await fetch('/Deck/BuilderData');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const data = await response.json();

            state.leaders = data.leaders || [];
            const playableCards = data.playableCards || [];

            // Grouper les cartes par gameplayCardId (pour gérer les variantes)
            state.cardsGrouped.clear();
            state.cardPage = 1;
            playableCards.forEach(card => {
                if (!state.cardsGrouped.has(card.gameplayCardId)) {
                    state.cardsGrouped.set(card.gameplayCardId, {
                        name: card.name,
                        type: card.type,
                        variants: []
                    });
                }
                state.cardsGrouped.get(card.gameplayCardId).variants.push(card);
            });

            populateLeaderSelect();
            populateFilters(data);
        } catch (error) {
            console.error('Erreur loadBuilderData:', error);
            throw error;
        }
    }

    /**
     * Remplir le select des leaders
     */
    function populateLeaderSelect() {
        renderLeaderPreview();
    }

    function normalizeSearch(text) {
        return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    }

    function matchesFilter(card, kind) {
        const query = normalizeSearch(document.getElementById(`worldsDeck${kind}Search`)?.value);
        const extension = document.getElementById(`worldsDeck${kind}Extension`)?.value;
        const number = card.cardNumber || '';
        return (!extension || String(card.cardSetId) === extension) &&
            (!query || normalizeSearch(card.name).includes(query) || normalizeSearch(number).includes(query));
    }

    function populateFilters(data) {
        for (const kind of ['Leader', 'Card']) {
            const select = document.getElementById(`worldsDeck${kind}Extension`);
            const cards = kind === 'Leader' ? data.leaders : data.playableCards;
            const sets = new Map((cards || []).map(card => [card.cardSetId, `${card.cardSetCode} — ${card.cardSetName}`]));
            const previous = select.value; // le contexte de recherche survit à la fermeture du constructeur
            select.replaceChildren(new Option('Toutes les extensions', ''));
            [...sets].sort((a, b) => a[1].localeCompare(b[1], 'fr')).forEach(([id, name]) => select.add(new Option(name, id)));
            if ([...sets.keys()].some(id => String(id) === previous)) select.value = previous;
        }
    }

    /**
     * Charger la liste des decks existants
     */
    async function loadDecks() {
        try {

            const response = await fetch('/Deck/MyDecks');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const decks = await response.json();

            if (decks.length === 0) {
                showEmptyState();
            } else {
                renderDecksList(decks);
            }
        } catch (error) {
            console.error('Erreur loadDecks:', error);
            setError('Erreur lors du chargement des decks');
        }
    }

    /**
     * Afficher l'état vide
     */
    function showEmptyState() {
        if (DOM.deckEmptyState) DOM.deckEmptyState.style.display = '';
        if (DOM.deckListContainer) DOM.deckListContainer.style.display = 'none';
        if (DOM.deckList) DOM.deckList.innerHTML = '';
    }

    function renderDecksList(decks) {
        if (!DOM.deckList) return;
        state.decks = decks;
        if (DOM.deckEmptyState) DOM.deckEmptyState.style.display = 'none';
        if (DOM.deckListContainer) DOM.deckListContainer.style.display = '';

        const query = normalizeSearch(document.getElementById('worldsDeckListSearch')?.value);
        const sort = document.getElementById('worldsDeckListSort')?.value || 'recent';
        const shown = decks
            .filter(deck => !query || normalizeSearch(`${deck.name} ${deck.leaderName}`).includes(query))
            .sort((a, b) => sort === 'name' ? cardCollator.compare(a.name, b.name)
                : sort === 'incomplete' ? Number(a.isComplete) - Number(b.isComplete)
                : String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        const art = (url, extra = '') => url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async"${extra}>` : '<span></span>';
        const color = value => /^#[0-9a-f]{3,8}$/i.test(value || '') ? value : '#f4c430';

        DOM.deckList.innerHTML = shown.map(deck => `
            <article class="dk-cover" data-deck-id="${deck.id}" style="--region:${color(deck.regionColor)}">
                <button type="button" class="dk-cover-art" data-action="edit" aria-label="Modifier ${escapeHtml(deck.name)}">
                    ${art(deck.leaderImageUrl, ' class="dk-cover-leader"')}
                    <span class="dk-cover-keys" data-fx-skip aria-hidden="true">${(deck.keyCardIds || []).map(id => `<span class="dk-cover-key" data-card-component="${Number(id)}"></span>`).join('')}</span>
                </button>
                <div class="dk-cover-body">
                    <h2>${escapeHtml(deck.name)}</h2>
                    <p class="wt-muted">${escapeHtml(deck.leaderName || 'Pas de leader')}</p>
                    <p class="dk-cover-state ${deck.isComplete ? 'is-ready' : 'is-incomplete'}">
                        ${deck.isComplete ? '✓ Prêt à jouer' : '! Incomplet'} · ${deck.totalCards} / 40
                    </p>
                    <span class="dk-meter" aria-hidden="true"><i style="width:${Math.min(100, deck.totalCards * 2.5)}%"></i></span>
                    <div class="dk-cover-actions">
                        <button type="button" class="wt-btn wt-btn--gold" data-action="edit">Modifier</button>
                        <a class="wt-btn" href="/Deck/View/${deck.id}">Voir</a>
                        <button type="button" class="wt-btn wt-btn--danger wt-btn--icon" data-action="delete" aria-label="Supprimer ${escapeHtml(deck.name)}"><i data-lucide="trash-2"></i></button>
                    </div>
                </div>
            </article>
        `).join('') || '<p class="wt-empty">Aucun deck ne correspond à votre recherche.</p>';

        window.worldsCardComponents?.hydrate(DOM.deckList);

        DOM.deckList.querySelectorAll('.dk-cover').forEach(cover => {
            const deckId = cover.dataset.deckId;
            cover.querySelectorAll('[data-action="edit"]').forEach(button => button.addEventListener('click', () => editDeck(deckId)));
            cover.querySelector('[data-action="delete"]').addEventListener('click', () => deleteDeckConfirm(deckId));
        });
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    /**
     * Ouvrir la modale de création
     */
    async function openCreateModal() {
        try { await loadBuilderData(); } catch (error) { setError('Impossible de charger la collection.'); return; }
        state.isEditing = false;
        state.currentEditingDeckId = null;
        state.selectedCards.clear();

        DOM.deckId.value = '';
        DOM.deckName.value = '';
        DOM.deckLeaderSelect.value = '';
        DOM.deckError.textContent = '';
        DOM.deckModalTitle.textContent = 'Nouveau deck';
        if (DOM.deckDeleteButton) DOM.deckDeleteButton.hidden = true;

        renderCardGrid();
        showModal();
    }

    /**
     * Éditer un deck existant
     */
    async function editDeck(deckId) {
        try {
            await loadBuilderData();

            const response = await fetch(`/Deck/${deckId}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const deck = await response.json();

            state.isEditing = true;
            state.currentEditingDeckId = deckId;
            state.selectedCards.clear();

            // Charger les cartes du deck
            if (deck.cards && Array.isArray(deck.cards)) {
                deck.cards.forEach(card => {
                    state.selectedCards.set(card.cardId, card.quantity);
                    if (!Array.from(state.cardsGrouped.values()).some(group => group.variants.some(variant => variant.cardId === card.cardId))) {
                        state.cardsGrouped.set(`missing-${card.cardId}`, { name: 'Carte indisponible', variants: [{ cardId: card.cardId, ownedQuantity: 0 }] });
                    }
                });
            }

            DOM.deckId.value = deck.id;
            DOM.deckName.value = deck.name;
            DOM.deckLeaderSelect.value = deck.leaderCardId;
            DOM.deckError.textContent = '';
            DOM.deckModalTitle.textContent = `Éditer: ${deck.name}`;
            if (DOM.deckDeleteButton) DOM.deckDeleteButton.hidden = false;

            renderCardGrid();
            showModal();
        } catch (error) {
            console.error('Erreur editDeck:', error);
            setError('Erreur lors du chargement du deck');
        }
    }

    /**
     * Rendre la grille de sélection des cartes
     */
    function renderCardGrid() {
        if (!DOM.deckCardGrid) return;


        // Le rendu remplace les boutons : on garde le défilement et le focus clavier.
        const scroll = DOM.deckCardGrid.scrollTop, active = document.activeElement?.dataset;
        const keep = active?.action && active.variantId ? `[data-action="${active.action}"][data-variant-id="${active.variantId}"]` : null;
        const available = filteredCards();
        const pages = Math.max(1, Math.ceil(available.length / CARDS_PER_PAGE));
        state.cardPage = Math.max(1, Math.min(state.cardPage, pages));
        DOM.deckCardGrid.innerHTML = available.slice((state.cardPage - 1) * CARDS_PER_PAGE, state.cardPage * CARDS_PER_PAGE)
            .map(({ gameplayId, card, variant }) => renderCardGroup(gameplayId, card, [variant]))
            .join('') || '<p class="wt-empty">Aucune carte ne correspond à ces filtres.</p>';
        const label = document.getElementById('worldsDeckPageLabel');
        if (label) label.textContent = `${state.cardPage} / ${pages} · ${available.length} cartes · 50 par page`;
        const previous = document.getElementById('worldsDeckPreviousPage'), next = document.getElementById('worldsDeckNextPage');
        if (previous) previous.disabled = state.cardPage <= 1;
        if (next) next.disabled = state.cardPage >= pages;

        // Attacher les événements
        DOM.deckCardGrid.querySelectorAll('button[data-variant-id]').forEach(btn => {
            const variantId = btn.dataset.variantId;
            const action = btn.dataset.action;

            if (action === 'increase') {
                btn.addEventListener('click', () => increaseVariant(parseInt(variantId)));
            } else if (action === 'decrease') {
                btn.addEventListener('click', () => decreaseVariant(parseInt(variantId)));
            }
        });

        updateCardCount();
        window.worldsCardComponents?.hydrate(DOM.deckCardGrid);
        DOM.deckCardGrid.scrollTop = scroll;
        if (keep) DOM.deckCardGrid.querySelector?.(keep)?.focus();
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }
    }

    const cardCollator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
    function compareCards(a, b) {
        const mode = document.getElementById('worldsDeckCardSort')?.value || 'name';
        const byName = () => cardCollator.compare(a.name || '', b.name || '');
        const byNumber = () => cardCollator.compare(a.cardNumber || '', b.cardNumber || '');
        if (mode === 'cost') return (a.usageCost || 0) - (b.usageCost || 0) || byName();
        if (mode === 'number') return byNumber() || byName();
        if (mode === 'party') {
            const missing = Number(!a.politicalPartyName) - Number(!b.politicalPartyName);
            return missing || cardCollator.compare(a.politicalPartyName || '', b.politicalPartyName || '') || byName() || byNumber();
        }
        if (mode === 'orientation') return (a.politicalOrientation ?? 99) - (b.politicalOrientation ?? 99) ||
            cardCollator.compare(a.politicalPartyName || '', b.politicalPartyName || '') || byName() || byNumber();
        return byName() || byNumber();
    }
    function visibleVariants(card) {
        return card.variants.filter(variant => matchesFilter(variant, 'Card')).sort(compareCards);
    }
    function filteredCards() {
        const type = document.getElementById('worldsDeckCardType')?.value;
        const onlySelected = document.getElementById('worldsDeckOnlySelected')?.checked;
        return Array.from(state.cardsGrouped.entries()).flatMap(([gameplayId, card]) =>
            visibleVariants(card).map(variant => ({ gameplayId, card, variant })))
            .filter(({ card, variant }) => (!type || String(card.type) === type) && (!onlySelected || state.selectedCards.get(variant.cardId) > 0))
            .sort((a, b) => compareCards(a.variant, b.variant));
    }
    function changeCardPage(delta) {
        state.cardPage += delta;
        renderCardGrid();
        DOM.deckCardGrid.scrollTop = 0;
    }
    function resetCardPage() { state.cardPage = 1; renderCardGrid(); }

    /**
     * Rendre un groupe de variantes pour une carte
     */
    function renderCardGroup(gameplayId, card, variants = visibleVariants(card)) {
        const totalQty = card.variants.reduce((sum, v) => sum + (state.selectedCards.get(v.cardId) || 0), 0);
        const isMaxed = totalQty >= 4;

        return `
            <div class="worlds-card-group${totalQty ? ' is-in-deck' : ''}" data-gameplay-id="${gameplayId}">
                <div class="worlds-card-group-header">
                    <h3 title="${escapeHtml(card.name)}">${escapeHtml(card.name)}</h3>
                    <span class="worlds-card-group-total" title="Exemplaires dans le deck, variantes comprises">${totalQty}/4</span>
                </div>
                ${variants.map(variant => {
                    const qty = state.selectedCards.get(variant.cardId) || 0;
                    const total = Array.from(state.selectedCards.values()).reduce((sum, value) => sum + value, 0);
                    const refusal = isMaxed ? '4 exemplaires maximum, variantes comprises'
                        : qty >= variant.ownedQuantity ? `Vous n’en possédez que ${variant.ownedQuantity}`
                        : total >= 40 ? 'Le deck contient déjà 40 cartes' : '';
                    return `
                        <div class="worlds-variant-item" data-variant-id="${variant.cardId}" draggable="${!refusal}">
                            <button type="button" class="worlds-variant-preview" data-focus-card="${variant.cardId}" aria-label="Voir ${escapeHtml(card.name)} en grand">
                                <div class="worlds-deck-card-mount" data-card-component="${variant.cardId}"></div>
                            </button>
                            <div class="worlds-variant-controls">
                                <button type="button" class="worlds-qty-btn" data-action="decrease" data-variant-id="${variant.cardId}" aria-label="Retirer ${escapeHtml(card.name)}" ${qty ? '' : 'disabled'}>−</button>
                                <span class="worlds-qty-value">${qty}</span>
                                <button type="button" class="worlds-qty-btn" data-action="increase" data-variant-id="${variant.cardId}" aria-label="Ajouter ${escapeHtml(card.name)}" title="${refusal}" ${refusal ? 'disabled' : ''}>+</button>
                            </div>
                            <small class="worlds-variant-owned">${escapeHtml(variant.cardNumber || '')} · ${getArtTypeBadge(variant.artType)} · Possédée: ${variant.ownedQuantity}</small>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    /**
     * Obtenir le badge du type d'art
     */
    function getArtTypeBadge(artType) {
        return { 1: 'Normal', 2: 'Full Art', 3: 'Alternate Art' }[artType] || 'Variante';
    }

    /**
     * Augmenter la quantité d'une variante
     */
    function increaseVariant(cardId) {
        const current = state.selectedCards.get(cardId) || 0;
        const group = Array.from(state.cardsGrouped.values()).find(card => card.variants.some(variant => variant.cardId === cardId));
        const variant = group?.variants.find(variant => variant.cardId === cardId);
        const groupTotal = group?.variants.reduce((sum, item) => sum + (state.selectedCards.get(item.cardId) || 0), 0);
        if (!variant || current >= variant.ownedQuantity || groupTotal >= 4) return;
        if (current < 4) {
            const total = Array.from(state.selectedCards.values()).reduce((a, b) => a + b, 0);
            if (total < 40) {
                state.selectedCards.set(cardId, current + 1);
                renderCardGrid();
            } else {
                setError('Le deck ne peut pas dépasser 40 cartes');
            }
        }
    }

    /**
     * Réduire la quantité d'une variante
     */
    function decreaseVariant(cardId) {
        const current = state.selectedCards.get(cardId) || 0;
        if (current > 0) {
            state.selectedCards.set(cardId, current - 1);
            if (current === 1) {
                state.selectedCards.delete(cardId);
            }
            renderCardGrid();
        }
    }

    /**
     * Mettre à jour le compteur de cartes
     */
    function updateCardCount() {
        const total = Array.from(state.selectedCards.values()).reduce((a, b) => a + b, 0);
        if (DOM.deckCountLabel) {
            DOM.deckCountLabel.textContent = `${total} / 40 cartes`;
        }

        const canSave = total <= 40 && DOM.deckLeaderSelect.value && DOM.deckName.value.trim() && !state.saving;
        if (DOM.deckSaveButton) {
            DOM.deckSaveButton.disabled = !canSave;
        }
        renderDeckPreview();
        updateFocusControls();
    }

    function findBuilderCard(id) {
        return state.leaders.find(card => card.cardId === id) ||
            Array.from(state.cardsGrouped.values()).flatMap(group => group.variants.map(card => ({ ...card, name: card.name || group.name }))).find(card => card.cardId === id);
    }

    function focusCard(id) {
        const card = findBuilderCard(id);
        const mount = document.getElementById('worldsDeckFocusCard');
        if (!card || !mount) return;
        state.focusCardId = id;
        if (mount.dataset.cardId !== String(id)) {
            mount.dataset.cardId = String(id);
            mount.innerHTML = `<div class="worlds-deck-card-mount" data-card-component="${id}"></div>`;
            window.worldsCardComponents?.hydrate(mount);
        }
        document.getElementById('worldsDeckFocusName').textContent = card.name;
        document.getElementById('worldsDeckFocusInfo').textContent = `${card.cardNumber || ''} · ${getArtTypeBadge(card.artType)} · ${card.ownedQuantity ?? 1} possédée(s)`;
        updateFocusControls();
    }

    function updateFocusControls() {
        const add = document.getElementById('worldsDeckFocusAdd');
        const remove = document.getElementById('worldsDeckFocusRemove');
        if (!add || !remove) return;
        const id = state.focusCardId;
        const group = Array.from(state.cardsGrouped.values()).find(group => group.variants.some(card => card.cardId === id));
        const card = group?.variants.find(card => card.cardId === id);
        const qty = state.selectedCards.get(id) || 0;
        const groupQty = group?.variants.reduce((sum, card) => sum + (state.selectedCards.get(card.cardId) || 0), 0) || 0;
        const total = Array.from(state.selectedCards.values()).reduce((sum, qty) => sum + qty, 0);
        add.disabled = state.saving || !card || qty >= card.ownedQuantity || groupQty >= 4 || total >= 40;
        remove.disabled = state.saving || !card || qty === 0;
        document.getElementById('worldsDeckFocusQuantity').textContent = card ? `${qty} dans le deck` : 'Leader';
    }

    function renderDeckPreview() {
        const preview = document.getElementById('worldsDeckPreviewCards');
        if (!preview) return;
        const total = Array.from(state.selectedCards.values()).reduce((sum, qty) => sum + qty, 0);
        document.getElementById('worldsDeckPreviewName').textContent = DOM.deckName.value.trim() || 'Nouveau deck';
        document.getElementById('worldsDeckPreviewCount').textContent = `${total} / 40 cartes`;
        renderDeckSummary(total);
        const leader = state.leaders.find(item => String(item.cardId) === DOM.deckLeaderSelect.value);
        const leaderPreview = document.getElementById('worldsDeckPreviewLeader');
        const leaderKey = String(leader?.cardId || '');
        if (leaderPreview.dataset.leaderId !== leaderKey) {
            leaderPreview.dataset.leaderId = leaderKey;
            leaderPreview.innerHTML = leader ? `<button type="button" class="worlds-deck-preview-leader-slot" data-focus-card="${leader.cardId}" aria-label="Voir le leader en grand"><div class="worlds-deck-card-mount" data-card-component="${leader.cardId}"></div></button><strong>${escapeHtml(leader.name)}</strong>`
                : '<p class="worlds-deck-subtitle">Choisissez un Leader.</p>';
            window.worldsCardComponents?.hydrate(leaderPreview);
        }
        const variants = Array.from(state.cardsGrouped.values()).flatMap(group => group.variants.map(card => ({ ...card, name: card.name || group.name })));
        const selected = variants.filter(card => (state.selectedCards.get(card.cardId) || 0) > 0)
            .sort((a, b) => (a.usageCost || 0) - (b.usageCost || 0) || cardCollator.compare(a.name || '', b.name || ''));
        const key = selected.map(card => `${card.cardId}:${state.selectedCards.get(card.cardId)}`).join('|');
        if (preview.dataset.selection !== key) {
            preview.dataset.selection = key;
            preview.innerHTML = selected.map(card => `<article class="worlds-deck-preview-card" draggable="true" data-preview-card="${card.cardId}"><button type="button" class="worlds-deck-preview-card-slot" data-card-mode="gameplay" data-focus-card="${card.cardId}" aria-label="Voir ${escapeHtml(card.name)} en grand"><div class="worlds-deck-card-mount" data-card-component="${card.cardId}"></div></button><div><strong title="${escapeHtml(card.name)}">${escapeHtml(card.name)}</strong><small>Coût ${card.usageCost ?? 0} · ${escapeHtml(card.cardNumber || '')}</small></div><span>×${state.selectedCards.get(card.cardId)}</span><button type="button" class="worlds-deck-preview-remove" data-remove-card="${card.cardId}" aria-label="Retirer un exemplaire de ${escapeHtml(card.name)}">−</button></article>`).join('')
                || '<p class="wt-empty">Ajoutez des cartes avec + ou glissez-les ici.</p>';
            window.worldsCardComponents?.hydrate(preview);
        }
    }

    function renderDeckSummary(total) {
        const checklist = document.getElementById('worldsDeckChecklist');
        const stats = document.getElementById('worldsDeckStats');
        const line = (ok, text) => `<li class="${ok ? 'is-ok' : ''}">${ok ? '✓' : '✗'} ${text}</li>`;
        if (checklist) checklist.innerHTML =
            line(!!DOM.deckName.value.trim(), 'Un nom (obligatoire pour enregistrer)') +
            line(!!DOM.deckLeaderSelect.value, 'Un Leader (obligatoire pour enregistrer)') +
            line(total === 40, total === 40 ? '40 cartes' : `${40 - total} carte(s) à ajouter avant de pouvoir jouer`);
        if (!stats) return;
        const buckets = [['0–25', 25], ['26–50', 50], ['51–100', 100], ['101+', Infinity]].map(([label, max]) => ({ label, max, count: 0 }));
        const types = { 2: 0, 3: 0, 4: 0 };
        for (const group of state.cardsGrouped.values()) for (const card of group.variants) {
            const quantity = state.selectedCards.get(card.cardId) || 0;
            if (!quantity) continue;
            buckets.find(bucket => (card.usageCost || 0) <= bucket.max).count += quantity;
            if (card.type in types) types[card.type] += quantity;
        }
        const highest = Math.max(1, ...buckets.map(bucket => bucket.count));
        stats.innerHTML = `<p>${types[2]} personnages · ${types[3]} décisions · ${types[4]} lieux</p><ul aria-label="Répartition par coût en énergie">${buckets
            .map(bucket => `<li><b>${bucket.count}</b><i style="height:${Math.round(bucket.count / highest * 100)}%"></i><span>${bucket.label}</span></li>`).join('')}</ul>`;
    }

    function snapshot() {
        return JSON.stringify([DOM.deckName.value.trim(), String(DOM.deckLeaderSelect.value), [...state.selectedCards].sort((a, b) => a[0] - b[0])]);
    }

    function isDirty() {
        return !!DOM.deckModal && !DOM.deckModal.hidden && state.snapshot !== undefined && snapshot() !== state.snapshot;
    }

    function setView(view) {
        if (DOM.deckModal?.dataset) DOM.deckModal.dataset.view = view;
        DOM.deckModal?.querySelectorAll('[data-view-button]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.viewButton === view)));
    }

    /**
     * Enregistrer le deck
     */
    async function saveDeck() {
        if (state.saving || DOM.deckSaveButton.disabled) return;
        state.saving = true;
        updateCardCount();
        try {
            const token = document.querySelector('input[name="__RequestVerificationToken"]')?.value;
            if (!token) throw new Error('Token CSRF manquant');

            const cards = Array.from(state.selectedCards.entries()).map(([cardId, quantity]) => ({
                cardId: cardId,
                quantity: quantity
            }));

            const request = {
                id: DOM.deckId.value || undefined,
                name: DOM.deckName.value.trim(),
                leaderCardId: parseInt(DOM.deckLeaderSelect.value),
                cards: cards
            };


            const response = await fetch('/Deck/Save', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'RequestVerificationToken': token
                },
                body: JSON.stringify(request)
            });

            if (!response.ok) {
                throw new Error(await response.text() || 'Erreur lors de l\'enregistrement');
            }

            state.saving = false;
            closeModal(true);
            await loadDecks();
            document.dispatchEvent(new CustomEvent('worlds:decks-updated'));
        } catch (error) {
            console.error('Erreur saveDeck:', error);
            setError(error.message);
        } finally {
            state.saving = false;
            updateCardCount();
        }
    }

    /**
     * Supprimer un deck (avec confirmation)
     */
    async function deleteDeckConfirm(deckId) {
        if (!await window.worldsConfirmation.ask('Êtes-vous sûr de vouloir supprimer ce deck ?', { title: 'Supprimer le deck', confirmText: 'Supprimer' })) return;
        return deleteDeck(deckId);
    }

    /**
     * Supprimer un deck
     */
    async function deleteDeck(deckId) {
        if (state.saving) return;
        state.saving = true;
        updateCardCount();
        try {
            const token = document.querySelector('input[name="__RequestVerificationToken"]')?.value;
            if (!token) throw new Error('Token CSRF manquant');

            const response = await fetch(`/Deck/${deckId}/Delete`, {
                method: 'POST',
                headers: { 'RequestVerificationToken': token }
            });

            if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);

            state.saving = false;
            closeModal(true);
            await loadDecks();
            document.dispatchEvent(new CustomEvent('worlds:decks-updated'));
        } catch (error) {
            console.error('Erreur deleteDeck:', error);
            setError(error.message);
        } finally {
            state.saving = false;
            updateCardCount();
        }
    }

    /**
     * Afficher la modale
     */
    function showModal() {
        renderLeaderPreview();
        updateCardCount();
        state.snapshot = snapshot();
        setView(DOM.deckLeaderSelect.value ? 'cards' : 'leader');
        state.focusCardId = null;
        const initial = Number(DOM.deckLeaderSelect.value) || state.leaders[0]?.cardId;
        if (initial) focusCard(initial);
        if (DOM.deckModal) {
            DOM.deckModal.removeAttribute('hidden');
            state.previousFocus = document.activeElement;
            state.previousOverflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            DOM.deckName.focus();
        }
    }

    /**
     * Fermer la modale
     */
    function closeModal(force) {
        if (state.saving) return;
        if (force !== true && isDirty()) {
            window.worldsConfirmation.ask('Vos modifications ne sont pas enregistrées.', { title: 'Quitter sans enregistrer ?', confirmText: 'Quitter' })
                .then(leave => { if (leave) closeModal(true); });
            return;
        }
        if (DOM.deckModal) {
            DOM.deckModal.setAttribute('hidden', '');
            document.body.style.overflow = state.previousOverflow || '';
            state.previousFocus?.focus();
        }
        state.selectedCards.clear();
    }

    /**
     * Afficher une erreur
     */
    function setError(message) {
        if (DOM.deckModal?.hidden && DOM.deckList) {
            let alert = document.getElementById('worldsDeckPageError');
            if (!alert) {
                alert = document.createElement('p');
                alert.id = 'worldsDeckPageError';
                alert.className = 'worlds-deck-error';
                alert.setAttribute('role', 'alert');
                DOM.deckList.before(alert);
            }
            alert.textContent = message;
        } else if (DOM.deckError) {
            DOM.deckError.textContent = message;
        }
    }

    /**
     * Échapper le HTML
     */
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /**
     * Attacher tous les événements
     */
    function attachEventListeners() {

        DOM.createButtonHeader?.addEventListener('click', openCreateModal);
        DOM.createButtonEmpty?.addEventListener('click', openCreateModal);
        DOM.deckModalClose?.addEventListener('click', () => closeModal());
        DOM.deckModalBackdrop?.addEventListener('click', () => closeModal());
        DOM.deckSaveButton?.addEventListener('click', saveDeck);
        DOM.deckLeaderSelect?.addEventListener('change', updateCardCount);
        DOM.deckLeaderSelect?.addEventListener('change', renderLeaderPreview);
        DOM.deckName?.addEventListener('input', updateCardCount);
        for (const eventName of ['mouseover', 'focusin', 'click']) {
            DOM.deckModal?.addEventListener(eventName, event => {
                const item = event.target.closest('[data-focus-card]');
                if (item) focusCard(Number(item.dataset.focusCard));
                if (eventName === 'click') {
                    const remove = event.target.closest('[data-remove-card]');
                    if (remove && !state.saving) decreaseVariant(Number(remove.dataset.removeCard));
                }
            });
        }
        document.getElementById('worldsDeckFocusAdd')?.addEventListener('click', () => { if (!state.saving) increaseVariant(state.focusCardId); });
        document.getElementById('worldsDeckFocusRemove')?.addEventListener('click', () => { if (!state.saving) decreaseVariant(state.focusCardId); });
        document.getElementById('worldsDeckCardSort')?.addEventListener('change', resetCardPage);
        for (const id of ['worldsDeckCardType', 'worldsDeckOnlySelected']) document.getElementById(id)?.addEventListener('change', resetCardPage);
        const renderList = () => { if (state.decks?.length) renderDecksList(state.decks); };
        document.getElementById('worldsDeckListSearch')?.addEventListener('input', renderList);
        document.getElementById('worldsDeckListSort')?.addEventListener('change', renderList);
        DOM.deckModal?.querySelectorAll('[data-view-button]').forEach(button => button.addEventListener('click', () => setView(button.dataset.viewButton)));
        attachDragAndDrop();
        globalThis.addEventListener?.('beforeunload', event => { if (isDirty()) { event.preventDefault(); event.returnValue = ''; } });
        document.getElementById('worldsDeckPreviousPage')?.addEventListener('click', () => changeCardPage(-1));
        document.getElementById('worldsDeckNextPage')?.addEventListener('click', () => changeCardPage(1));
        for (const kind of ['Leader', 'Card']) {
            const render = kind === 'Leader' ? renderLeaderPreview : resetCardPage;
            let pending;
            document.getElementById(`worldsDeck${kind}Search`)?.addEventListener('input', () => { clearTimeout(pending); pending = setTimeout(render, 160); });
            document.getElementById(`worldsDeck${kind}Extension`)?.addEventListener('change', render);
        }
        document.addEventListener('keydown', event => {
            if (DOM.deckModal.hidden || window.worldsConfirmation?.isOpen) return;
            if (event.key === 'Escape' && !DOM.deckModal.hidden) closeModal();
            if (event.key === 'Tab') {
                const elements = Array.from(DOM.deckModal.querySelectorAll('button:not(:disabled), input:not([type="hidden"]), select')).filter(element => !element.hidden && element.getClientRects().length);
                const first = elements[0], last = elements[elements.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        });

        DOM.deckDeleteButton?.addEventListener('click', () => {
            const deckId = DOM.deckId.value;
            if (deckId) deleteDeckConfirm(deckId);
        });
    }

    // Glisser une carte de la collection vers le deck l'ajoute ; l'inverse la retire. Les boutons + et − restent l'équivalent clavier.
    function attachDragAndDrop() {
        let dragged = null;
        const target = event => dragged && event.target.closest(dragged.add ? '.dk-deck' : '.dk-collection');
        const clear = () => DOM.deckModal.querySelectorAll('.is-drop').forEach(node => node.classList.remove('is-drop'));
        DOM.deckModal?.addEventListener('dragstart', event => {
            const added = event.target.closest?.('.worlds-variant-item'), removed = event.target.closest?.('[data-preview-card]');
            if (!added && !removed) return;
            dragged = added ? { add: true, id: Number(added.dataset.variantId) } : { add: false, id: Number(removed.dataset.previewCard) };
            event.dataTransfer.setData('text/plain', String(dragged.id));
        });
        DOM.deckModal?.addEventListener('dragover', event => {
            const zone = target(event);
            if (!zone) return;
            event.preventDefault();
            zone.classList.add('is-drop');
        });
        DOM.deckModal?.addEventListener('dragleave', event => { if (!event.currentTarget.contains(event.relatedTarget)) clear(); });
        DOM.deckModal?.addEventListener('drop', event => {
            if (target(event)) { event.preventDefault(); if (!state.saving) (dragged.add ? increaseVariant : decreaseVariant)(dragged.id); }
        });
        DOM.deckModal?.addEventListener('dragend', () => { dragged = null; clear(); });
    }

    function renderLeaderPreview() {
        const grid = document.getElementById('worldsDeckLeaderGrid');
        if (!grid) return;
        const selected = state.leaders.find(leader => String(leader.cardId) === DOM.deckLeaderSelect.value);
        document.getElementById('worldsDeckSelectedLeader').textContent = selected
            ? `Leader choisi : ${selected.name} · ${selected.cardNumber || ''}`
            : 'Choisissez un leader pour ce deck.';
        grid.innerHTML = state.leaders.filter(leader => matchesFilter(leader, 'Leader')).map(leader => `
            <button type="button" class="worlds-deck-leader-choice" data-leader-id="${leader.cardId}" data-focus-card="${leader.cardId}"
                aria-pressed="${String(leader.cardId) === DOM.deckLeaderSelect.value}">
                <span class="worlds-deck-card-mount" data-card-component="${leader.cardId}"></span>
                <strong>${escapeHtml(leader.name)}</strong><small>${escapeHtml(leader.cardNumber || '')} · ${getArtTypeBadge(leader.artType)}</small>
            </button>`).join('') || '<p class="worlds-deck-subtitle">Aucun leader ne correspond à votre recherche.</p>';
        grid.querySelectorAll('[data-leader-id]').forEach(button => button.addEventListener('click', () => {
            DOM.deckLeaderSelect.value = button.dataset.leaderId;
            renderLeaderPreview();
            updateCardCount();
            setView('cards');
        }));
        window.worldsCardComponents?.hydrate(grid);
    }

    // Initialiser au chargement du DOM
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
