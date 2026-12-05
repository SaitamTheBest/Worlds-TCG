// Sélecteur de vitrine : trois cartes au maximum, contrôle repris par le serveur.
(() => {
    'use strict';
    const dialog = document.getElementById('profilePicker');
    const grid = document.getElementById('profilePickerGrid');
    if (!dialog || !grid) return;
    const inputs = document.getElementById('profileShowcaseInputs');
    const initial = [...inputs.querySelectorAll('input')].map(input => input.value);
    let selected = [];

    function refresh() {
        grid.querySelectorAll('[data-card-id]').forEach(button =>
            button.setAttribute('aria-pressed', String(selected.includes(button.dataset.cardId))));
        inputs.replaceChildren(...selected.map(id => {
            const input = document.createElement('input');
            input.type = 'hidden'; input.name = 'CardIds'; input.value = id;
            return input;
        }));
        document.getElementById('profileShowcaseCounter').textContent =
            selected.length >= 3 ? '3 / 3 — retirez une carte pour en changer' : `${selected.length} / 3`;
    }

    document.getElementById('profileShowcaseOpen')?.addEventListener('click', () => {
        selected = [...initial];
        refresh();
        dialog.showModal();
    });
    document.getElementById('profilePickerClose').addEventListener('click', () => dialog.close());
    grid.addEventListener('click', event => {
        const button = event.target.closest('[data-card-id]');
        if (!button) return;
        const id = button.dataset.cardId;
        if (selected.includes(id)) selected = selected.filter(value => value !== id);
        else if (selected.length < 3) selected.push(id);
        refresh();
    });
    const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    document.getElementById('profilePickerSearch').addEventListener('input', event => {
        const query = normalize(event.target.value.trim());
        grid.querySelectorAll('[data-card-id]').forEach(button => button.hidden = !normalize(button.dataset.search).includes(query));
    });
})();
