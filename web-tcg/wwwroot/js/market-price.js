(() => {
    'use strict';
    let request;
    // Recharge le panneau de prix réels (autre carte ou autre période) en abandonnant la demande précédente.
    async function load(target, cardId, days = 90) {
        request?.abort();
        const current = new AbortController(); request = current;
        try {
            const response = await fetch(`/Market/PriceHistory/${Number(cardId)}?days=${Number(days)}`, { signal: current.signal });
            if (!response.ok || response.redirected) throw new Error('Prix indisponible');
            const html = await response.text();
            if (request !== current) return;
            target.innerHTML = html;
            window.lucide?.createIcons();
        } catch (error) {
            if (!current.signal.aborted) target.textContent = 'Le prix du marché est momentanément indisponible.';
        }
    }
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-price-days]');
        if (!button) return;
        const panel = button.closest('[data-price-panel]');
        let host = panel.parentElement.matches('[data-price-host]') ? panel.parentElement : null;
        if (!host) {
            host = document.createElement('div'); host.dataset.priceHost = '';
            panel.replaceWith(host); host.append(panel);
        }
        load(host, panel.dataset.pricePanel, button.dataset.priceDays);
    });
    const target = document.querySelector('[data-market-price-target]');
    if (!target) return;
    target.dataset.priceHost = '';
    const radios = document.querySelectorAll('input[name="Input.CardId"]');
    const update = () => {
        const selected = [...radios].find(radio => radio.checked);
        if (selected) load(target, selected.value);
    };
    radios.forEach(radio => radio.addEventListener('change', update));
    update();
})();
