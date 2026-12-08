(() => {
    'use strict';
    const grid = document.querySelector('.market-selection');
    const form = document.querySelector('[data-market-sale]');
    if (!grid) return;
    const stylesheet = [...document.querySelectorAll('link[rel="stylesheet"]')]
        .find(link => new URL(link.href, document.baseURI).pathname.endsWith('/css/card.css'));
    if (stylesheet && stylesheet.parentElement !== document.head) document.head.appendChild(stylesheet);
    // Les ressources du composant sont chargées une fois dans le document,
    // sans insérer ses liens CSS et scripts au milieu du formulaire.
    window.worldsCardComponents?.hydrate(grid);
    if (!form) return;

    const preview = form.querySelector('[data-sale-preview]');
    const select = () => {
        const radio = grid.querySelector('input:checked');
        form.querySelector('[data-sale-none]').hidden = !!radio;
        form.querySelector('[data-sale-card]').hidden = !radio;
        if (!radio) return;
        const mount = document.createElement('span');
        mount.className = 'mk-card-mount';
        mount.dataset.cardComponent = radio.value;
        preview.replaceChildren(mount);
        window.worldsCardComponents?.hydrate(preview);
        form.querySelector('[data-sale-name]').textContent = radio.dataset.name;
        const owned = Number(radio.dataset.owned);
        form.querySelector('[data-sale-owned]').textContent = `${owned} exemplaire${owned > 1 ? 's' : ''} possédé${owned > 1 ? 's' : ''}, 1 mis en vente`;
    };
    grid.addEventListener('change', () => {
        select();
        // Bordereau sous la collection sur petit écran : on l'amène à l'écran après un choix.
        if (window.matchMedia('(max-width: 980px)').matches) form.scrollIntoView({ block: 'start' });
    });
    select();

    // Récapitulatif avant publication ; le bouton reste verrouillé jusqu'au changement de page (pas de double envoi).
    let confirmed = false;
    form.addEventListener('submit', async event => {
        const button = form.querySelector('button[type=submit]');
        if (confirmed) { button.disabled = true; return; }
        event.preventDefault();
        const radio = grid.querySelector('input:checked');
        if (!radio) { grid.querySelector('input')?.reportValidity(); return; }
        const duration = form.querySelector('input[name="Input.DurationMinutes"]:checked');
        const price = Number(form.querySelector('input[name="Input.StartingPrice"]').value);
        const ok = await window.worldsConfirmation.ask(
            `${radio.dataset.name} (${radio.dataset.code}), 1 exemplaire\nPrix de départ : ${price.toLocaleString('fr-FR')} ¤\nDurée : ${duration.dataset.label}\nFrais : aucuns`,
            { title: 'Mettre aux enchères ?', confirmText: 'Publier la vente', cancelText: 'Modifier' });
        if (!ok) return;
        confirmed = true;
        form.requestSubmit();
    });
    window.addEventListener('pageshow', event => {
        if (event.persisted) { confirmed = false; form.querySelector('button[type=submit]').disabled = false; }
    });
})();
