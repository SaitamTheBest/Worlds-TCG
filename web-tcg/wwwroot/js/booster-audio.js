/* Gestionnaire audio des boosters : préchargement, bus effets / ambiance, volume, silence,
   variations, limite de voix, fondus. Les fichiers viennent de tools/sounds. */
(function () {
    'use strict';

    // Sons répétés : plusieurs prises, choisies au hasard avec une légère variation de hauteur.
    const VARIANTS = { crinkle: 3, 'tear-tick': 3, 'card-slide': 3, 'card-flip': 3 };
    const SINGLES = ['ui-hover', 'ui-click', 'pack-select', 'transition', 'tear-start', 'tear-loop', 'tear-final',
        'strip-fly', 'pack-drop', 'cards-extract', 'card-place', 'summary',
        'reveal-common', 'reveal-rare', 'reveal-leader', 'reveal-super-rare', 'reveal-ultra-rare',
        'reveal-alternate-art', 'reveal-full-art', 'reveal-secret',
        'summon-open', 'summon-riser', 'summon-impact', 'summon-form', 'charge-short',
        'alt-charge', 'alt-impact', 'alt-signature', 'fa-charge', 'fa-crack', 'fa-shatter', 'fa-bloom'];
    const FILES = SINGLES.concat(...Object.entries(VARIANTS)
        .map(([name, count]) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`)));
    const MAX_PER_SOUND = 3, MAX_VOICES = 20, MIN_GAP = .035;
    const KEY = 'worlds-booster-audio', LEGACY_MUTE = 'worlds-booster-muted';

    // Réutilisé par le combat PvP : autre dossier, autre liste, mêmes préférences du joueur.
    function create({ baseUrl = '/sons/booster/', files = FILES } = {}) {
        const settings = { muted: false, volume: .8, sfx: true, music: false };
        try {
            settings.muted = window.localStorage.getItem(LEGACY_MUTE) === 'true';
            Object.assign(settings, JSON.parse(window.localStorage.getItem(KEY) || '{}'));
        } catch { /* Préférences facultatives */ }

        const AudioContext = window.AudioContext || window.webkitAudioContext;
        const buffers = new Map(), pending = new Map(), voices = new Set(), lastPlayed = new Map();
        let ctx = null, master = null, sfxBus = null, musicBus = null, musicSource = null;

        const save = () => {
            try {
                window.localStorage.setItem(KEY, JSON.stringify(settings));
                window.localStorage.setItem(LEGACY_MUTE, String(settings.muted));
            } catch { /* ignore */ }
        };

        // Le décodage hors ligne n'a pas besoin d'un geste : les sons sont prêts au premier clic.
        function load(name) {
            if (!AudioContext) return Promise.resolve(null);
            if (!pending.has(name)) {
                pending.set(name, window.fetch(`${baseUrl}${name}.wav`)
                    .then(response => { if (!response.ok) throw new Error(response.status); return response.arrayBuffer(); })
                    .then(data => {
                        const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
                        const decoder = Offline ? new Offline(1, 1, 44100) : ensure();
                        return decoder ? decoder.decodeAudioData(data) : null;
                    })
                    .then(buffer => { if (buffer) buffers.set(name, buffer); return buffer; })
                    .catch(() => { pending.delete(name); return null; }));
            }
            return pending.get(name);
        }

        const preload = (names = files) => Promise.all(names.map(load));

        function ensure() {
            if (!AudioContext) return null;
            if (!ctx || ctx.state === 'closed') {
                ctx = new AudioContext();
                // Limiteur doux : plusieurs couches simultanées ne saturent pas.
                const limiter = ctx.createDynamicsCompressor();
                limiter.threshold.value = -8;
                limiter.knee.value = 8;
                limiter.ratio.value = 8;
                limiter.attack.value = .003;
                limiter.release.value = .2;
                limiter.connect(ctx.destination);
                master = ctx.createGain();
                master.connect(limiter);
                sfxBus = ctx.createGain();
                sfxBus.connect(master);
                musicBus = ctx.createGain();
                musicBus.connect(master);
                musicSource = null;
                applyGains(0);
            }
            return ctx;
        }

        function applyGains(fade = .08) {
            if (!ctx) return;
            const t = ctx.currentTime;
            master.gain.setTargetAtTime(settings.muted ? 0 : settings.volume, t, fade / 3 + .001);
            sfxBus.gain.setTargetAtTime(settings.sfx ? 1 : 0, t, fade / 3 + .001);
            musicBus.gain.setTargetAtTime(settings.music ? .55 : 0, t, .4);
        }

        // À appeler depuis un geste de l'utilisateur (règle de lecture automatique des navigateurs).
        function unlock() {
            const context = ensure();
            if (!context) return;
            if (context.state !== 'running') context.resume().catch(() => { });
            syncMusic();
        }

        function connect(buffer, bus, { gain = 1, rate = 1, pan = 0, loop = false } = {}) {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = loop;
            source.playbackRate.value = rate;
            const level = ctx.createGain();
            level.gain.value = gain;
            const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
            source.connect(level);
            if (panner) {
                panner.pan.value = Math.max(-1, Math.min(1, pan));
                level.connect(panner);
                panner.connect(bus);
            } else level.connect(bus);
            return { source, level };
        }

        function stopVoice(voice, fade = .05) {
            if (!voices.delete(voice)) return;
            const t = ctx.currentTime;
            voice.level.gain.setTargetAtTime(0, t, fade / 3 + .001);
            try { voice.source.stop(t + fade + .02); } catch { /* Déjà terminé */ }
        }

        function play(name, options = {}) {
            if (settings.muted || !settings.sfx) return null;
            const context = ensure();
            if (!context || context.state === 'closed') return null;
            const count = VARIANTS[name];
            const file = count ? `${name}-${1 + Math.floor(Math.random() * count)}` : name;
            const buffer = buffers.get(file);
            if (!buffer) { load(file); return null; }

            const at = context.currentTime;
            if (at - (lastPlayed.get(name) ?? -1) < MIN_GAP) return null;
            lastPlayed.set(name, at);
            const same = [...voices].filter(voice => voice.name === name);
            if (same.length >= MAX_PER_SOUND) stopVoice(same[0]);
            if (voices.size >= MAX_VOICES) stopVoice(voices.values().next().value);

            const rate = (options.rate || 1) * (count ? .96 + Math.random() * .08 : 1);
            const voice = { name, ...connect(buffer, sfxBus, { ...options, rate }) };
            voices.add(voice);
            voice.source.onended = () => voices.delete(voice);
            voice.source.start(at + (options.delay || 0));
            return { stop: fade => stopVoice(voice, fade) };
        }

        // Boucle pilotée en continu (déchirure) : set(volume, vitesse), puis stop(fondu).
        function loop(name) {
            const silent = { set() { }, stop() { } };
            if (settings.muted || !settings.sfx) return silent;
            const context = ensure(), buffer = buffers.get(name);
            if (!context || !buffer) { load(name); return silent; }
            const voice = { name, ...connect(buffer, sfxBus, { gain: 0, loop: true }) };
            voices.add(voice);
            voice.source.start();
            return {
                set(gain, rate = 1) {
                    if (!voices.has(voice)) return;
                    voice.level.gain.setTargetAtTime(gain, context.currentTime, .025);
                    voice.source.playbackRate.setTargetAtTime(rate, context.currentTime, .05);
                },
                stop: fade => stopVoice(voice, fade)
            };
        }

        function syncMusic() {
            if (!ctx) return;
            if (settings.music && !settings.muted && !musicSource) {
                load('ambience').then(buffer => {
                    if (!buffer || musicSource || !settings.music || settings.muted || !ctx) return;
                    musicSource = connect(buffer, musicBus, { loop: true });
                    musicSource.source.start();
                });
            } else if ((!settings.music || settings.muted) && musicSource) {
                musicSource.source.stop(ctx.currentTime + .6);
                musicSource = null;
            }
            applyGains();
        }

        function set(name, value) {
            settings[name] = name === 'volume' ? Math.max(0, Math.min(1, Number(value) || 0)) : !!value;
            save();
            if (settings.muted || !settings.sfx) stopAll(.05);
            applyGains();
            if (!settings.muted && (name === 'muted' || name === 'music')) unlock(); else syncMusic();
        }

        function stopAll(fade = .08) {
            [...voices].forEach(voice => stopVoice(voice, fade));
        }

        function suspend() {
            stopAll(0);
            ctx?.suspend?.().catch(() => { });
        }

        function dispose() {
            stopAll(0);
            musicSource = null;
            if (ctx && ctx.state !== 'closed') ctx.close().catch(() => { });
            ctx = null;
            lastPlayed.clear();
        }

        // Panneau _SoundControls.cshtml
        function bindControls(panel) {
            if (!panel) return;
            const refresh = () => {
                panel.querySelectorAll('[data-audio]').forEach(input => {
                    const name = input.dataset.audio;
                    if (input.type === 'range') input.value = Math.round(settings.volume * 100);
                    else input.checked = name === 'muted' ? !settings.muted : settings[name];
                });
                panel.classList.toggle('is-muted', settings.muted);
            };
            panel.addEventListener('input', event => {
                const name = event.target.dataset.audio;
                if (!name) return;
                if (name === 'volume') set('volume', event.target.value / 100);
                else set(name, name === 'muted' ? !event.target.checked : event.target.checked);
                refresh();
                if (name !== 'volume') play('ui-click');
            });
            refresh();
        }

        return { settings, preload, unlock, play, loop, set, stopAll, suspend, dispose, bindControls, files };
    }

    window.worldsBoosterAudio = { create };
})();
