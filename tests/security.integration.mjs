import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';

// Contre la pile jetable de tests/password-recovery.compose.yml uniquement, jamais la production :
//   docker compose -p worlds-tcg-security-test -f tests/password-recovery.compose.yml up -d --wait
const base = process.env.SECURITY_TEST_URL || 'http://127.0.0.1:18085';
const project = process.env.SECURITY_TEST_PROJECT || 'worlds-tcg-security-test';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.match(project, /-test$/);
const psql = ['compose', '-p', project, '-f', 'tests/password-recovery.compose.yml', 'exec', '-T', 'postgres', 'psql', '-U', 'recovery', '-d', 'recovery', '-v', 'ON_ERROR_STOP=1', '-tA'];
const sql = text => execFileSync('docker', psql, {input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']}).trim();
const passed = [];
const check = (condition, label) => { assert.ok(condition, label); passed.push(label); console.log('PASS:', label); };

function client() {
  const cookies = new Map();
  const request = async (path, options = {}) => {
    const response = await fetch(base + path, {...options, redirect: 'manual', headers: {Cookie: request.cookie(), ...options.headers}});
    for (const cookie of response.headers.getSetCookie()) {
      const entry = cookie.split(';')[0], i = entry.indexOf('=');
      cookies.set(entry.slice(0, i), entry.slice(i + 1));
    }
    return response;
  };
  request.cookie = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  return request;
}
const token = html => html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1];
const csrf = async (request, path = '/Profile') => token(await (await request(path)).text());
const json = (value, t) => ({method: 'POST', headers: {'Content-Type': 'application/json', RequestVerificationToken: t}, body: JSON.stringify(value)});
const form = (fields, t) => ({method: 'POST', body: new URLSearchParams({...fields, __RequestVerificationToken: t})});

const name = 'sec' + Date.now();
async function register(request, username, password, extra = {}) {
  const t = await csrf(request, '/Auth');
  return request('/Auth/Register', json({Username: username, Email: `${username}@example.test`, Password: password, ConfirmPassword: password, ...extra}, t));
}

// --- Données fictives : une extension couvrant toutes les raretés, puis redémarrage pour le deck du bot ---
if (sql('SELECT COUNT(*) FROM "Cards"') === '0') {
  sql(`INSERT INTO "Regions" ("Name","Color","Code") VALUES ('Test','#FFD700','TST');
INSERT INTO "CardSets" ("Name","Code","ReleaseDate","BoosterImageUrl","BoosterPrice","IsActive") VALUES ('Test','TST',NOW()-INTERVAL '1 day','/worlds-tcg-logo.png',100,TRUE);
INSERT INTO "Cards" ("Name","Type","Rarity","RegionId","CardSetId","CollectionNumber","UsageCost","ArtType","IsActive")
SELECT 'Carte '||n, CASE WHEN n=1 THEN 1 ELSE 2 END, CASE WHEN n=1 THEN 1 ELSE 1+(n%4) END,
  (SELECT MAX("Id") FROM "Regions"), (SELECT MAX("Id") FROM "CardSets"), n, 1, 1, TRUE FROM generate_series(1,16) n;
INSERT INTO "LeaderCards" ("CardId","HealthPoints") SELECT "Id",30 FROM "Cards" WHERE "Type"=1;
INSERT INTO "CharacterCards" ("CardId","HealthPoints") SELECT "Id",5 FROM "Cards" WHERE "Type"=2;
INSERT INTO "Cards" ("Name","Type","Rarity","RegionId","CardSetId","CollectionNumber","UsageCost","ArtType","BaseCardId","VariantNumber","IsActive")
SELECT "Name",2,"Rarity","RegionId","CardSetId","CollectionNumber",1,v,"Id",v-1,TRUE FROM "Cards" CROSS JOIN (VALUES (2),(3)) art(v) WHERE "CollectionNumber"=2;`);
  execFileSync('docker', ['compose', '-p', project, '-f', 'tests/password-recovery.compose.yml', 'restart', 'web-tcg'], {stdio: 'ignore'});
  for (let i = 0; i < 90 && !(await fetch(base + '/health').then(r => r.ok, () => false)); i++) await new Promise(done => setTimeout(done, 1000));
}

// --- En-têtes, CSP, cookies ---
const anonymous = client();
const page = await anonymous('/Auth');
const html = await page.text();
const csp = page.headers.get('content-security-policy');
const nonce = csp.match(/script-src 'self' 'nonce-([^']+)'/)?.[1];
check(nonce && !/script-src[^;]*unsafe/.test(csp) && csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"), 'CSP stricte sur les scripts');
const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(m => m[0]);
check(scripts.length > 0 && scripts.every(s => s.includes(`nonce="${nonce.replace(/\+/g, '&#x2B;')}"`) || s.includes(`nonce="${nonce}"`)), 'chaque balise script porte le nonce de la réponse');
check(!/<[^>]+\son(click|change|submit|load|error)=/i.test(html), 'aucun gestionnaire inline');
check((await anonymous('/Auth')).headers.get('content-security-policy') !== csp, 'nonce différent à chaque réponse');
check(page.headers.get('x-frame-options') === 'DENY' && page.headers.get('x-content-type-options') === 'nosniff' && !page.headers.get('server'), 'anti-iframe, nosniff, pas de bannière serveur');
check(page.headers.getSetCookie().every(c => /httponly/i.test(c) && /samesite=(lax|strict)/i.test(c)), 'cookies HttpOnly et SameSite');

// Les CDN gardent une URL valide et leur empreinte (le TagHelper de nonce a déjà cassé un src contenant @@).
const views = readdirSync('web-tcg/Views', {recursive: true}).filter(f => f.endsWith('.cshtml')).map(f => readFileSync('web-tcg/Views/' + f, 'utf8')).join('');
const cdn = [...views.matchAll(/<script\b[^>]*src="https:[^>]*>/gi)].map(m => m[0]);
check(cdn.length > 0 && cdn.every(s => /integrity="sha\d+-/.test(s) && s.includes('crossorigin="anonymous"') && !s.includes('@@')), 'scripts CDN avec empreinte et URL valide');
const huge = await anonymous('/Auth/Login', {method: 'POST', body: 'x'.repeat(11 * 1024 * 1024)}).then(r => r.status, () => 'coupé');
check(huge === 413 || huge === 'coupé', `requête de 11 Mio refusée (${huge})`);

// --- Comptes ---
for (const weak of ['court123', 'azertyuiop', 'aaaaaaaaaaaa']) {
  check((await register(client(), name + 'w', weak)).status === 400, `mot de passe faible refusé (${weak.length} caractères)`);
}
const alice = client(), bob = client();
check((await register(alice, name + 'a', 'Phrase-de-test-alice', {Balance: 999999999, CardBalance: 999999999, IsBot: true})).status === 200, 'inscription alice');
check((await register(bob, name + 'b', 'Phrase-de-test-bob')).status === 200, 'inscription bob');
const id = user => sql(`SELECT "Id" FROM "AspNetUsers" WHERE "UserName"='${user}'`);
const aliceId = id(name + 'a'), bobId = id(name + 'b');
check(sql(`SELECT "Balance"::int||','||"CardBalance"::int||','||"IsBot" FROM "AspNetUsers" WHERE "Id"='${aliceId}'`) === '5000,0,false', 'mass assignment ignoré (solde, bot)');
const authenticated = await alice('/Inventory');
check(authenticated.status === 200 && authenticated.headers.get('cache-control')?.includes('no-store'), 'page privée non mise en cache');

// --- Accès anonyme, administration, outils de développement ---
for (const path of ['/Inventory', '/Admin/Cards', '/api/notifications', '/Market']) check([302, 401].includes((await client()(path)).status), `anonyme refusé : ${path}`);
for (const path of ['/Admin/Cards', '/Admin/Announcements']) {
  const response = await alice(path);
  check(response.status === 302 && response.headers.get('location').includes('/Auth'), `joueur refusé : ${path}`);
}
for (const path of ['/Booster/Preview', '/Card/MaterialLab']) check((await alice(path)).status === 404, `outil de développement absent : ${path}`);

// --- CSRF ---
check((await alice('/Booster/Open', {method: 'POST', body: new URLSearchParams({id: '1'})})).status === 400, 'ouverture de booster sans jeton refusée');

// --- Boosters : rejeu, double dépense, journal, contraintes ---
const t = await csrf(alice);
const set = sql(`SELECT c."Id"||','||c."BoosterPrice"::int FROM "CardSets" c WHERE EXISTS (SELECT 1 FROM "Cards" WHERE "CardSetId"=c."Id") ORDER BY c."Id" LIMIT 1`);
if (set) {
  const [setId, price] = set.split(',').map(Number);
  sql(`UPDATE "CardSets" SET "BoosterPrice"=100, "ReleaseDate"=NOW()-INTERVAL '1 day' WHERE "Id"=${setId};`);
  const balance = () => Number(sql(`SELECT "Balance"::int FROM "AspNetUsers" WHERE "Id"='${aliceId}'`));
  const openings = () => Number(sql(`SELECT COUNT(*) FROM "BoosterOpenings" WHERE "UserId"='${aliceId}'`));
  const requestId = crypto.randomUUID();
  const replays = await Promise.all(Array.from({length: 6}, () => alice('/Booster/Open', form({id: setId, requestId, price: 0, rarity: 'FullArt'}, t))));
  const probe = replays.map(r => r.status);
  if (openings() > 0) {
    check(openings() === 1 && balance() === 4900, `six envois identiques : une seule ouverture, un seul débit (${probe})`);
    sql(`UPDATE "AspNetUsers" SET "Balance"=100 WHERE "Id"='${aliceId}';`);
    await Promise.all(Array.from({length: 6}, () => alice('/Booster/Open', form({id: setId, requestId: crypto.randomUUID()}, t))));
    check(openings() === 2 && balance() === 0, 'six achats concurrents avec un seul solde : un seul passe');
    check(Number(sql(`SELECT COUNT(*) FROM "BalanceAudit" WHERE "UserId"='${aliceId}' AND "NewBalance" < "OldBalance"`)) >= 2, 'débits tracés dans le journal des soldes');
  } else {
    console.log('IGNORÉ : aucune extension ouvrable dans la base de test', probe);
  }
  sql(`UPDATE "CardSets" SET "BoosterPrice"=${price} WHERE "Id"=${setId};`);
} else console.log('IGNORÉ : aucune extension avec cartes');
assert.throws(() => sql(`UPDATE "AspNetUsers" SET "Balance"=-1 WHERE "Id"='${aliceId}'`), /CK_User_NonNegativeBalances/);
check(true, 'la base refuse un solde négatif');

// --- Deck complet (copie du deck du bot) puis IDOR/BOLA ---
sql(`INSERT INTO "UserCardCollections" ("UserId","CardId","Quantity","AcquiredDate","Condition","IsForSale")
SELECT u, c."CardId", 4, NOW(), 'Mint', FALSE FROM (VALUES ('${aliceId}'),('${bobId}')) users(u)
CROSS JOIN (SELECT "CardId" FROM "DeckCard" dc JOIN "Deck" d ON d."Id"=dc."DeckId" JOIN "AspNetUsers" a ON a."Id"=d."UserId" WHERE a."IsBot"
  UNION SELECT d."LeaderCardId" FROM "Deck" d JOIN "AspNetUsers" a ON a."Id"=d."UserId" WHERE a."IsBot") c
ON CONFLICT ("UserId","CardId") DO UPDATE SET "Quantity"=4;`);
const botDeck = JSON.parse(sql(`SELECT json_build_object('leader', d."LeaderCardId", 'cards', (SELECT json_agg(json_build_object('cardId',"CardId",'quantity',"Quantity")) FROM "DeckCard" WHERE "DeckId"=d."Id"))
FROM "Deck" d JOIN "AspNetUsers" a ON a."Id"=d."UserId" WHERE a."IsBot" LIMIT 1`));
const xss = '<img src=x onerror=alert(1)>';
const saved = await alice('/Deck/Save', json({name: xss, leaderCardId: botDeck.leader, cards: botDeck.cards}, t));
assert.equal(saved.status, 200, await saved.clone().text());
const deckId = (await saved.json()).id;
const bobToken = await csrf(bob);
check((await bob(`/Deck/${deckId}`)).status === 404, "bob ne lit pas le deck d'alice");
check((await bob('/Deck/Save', json({id: deckId, name: 'volé', leaderCardId: botDeck.leader, cards: botDeck.cards}, bobToken))).status === 404, "bob ne modifie pas le deck d'alice");
await bob(`/Deck/${deckId}/Delete`, form({}, bobToken));
check(sql(`SELECT "UserId" FROM "Deck" WHERE "Id"='${deckId}'`) === aliceId, "bob ne supprime pas le deck d'alice");
check(!(await (await alice('/Pvp/Play')).text()).includes(xss), 'nom de deck échappé dans la page');
sql(`INSERT INTO "Notifications" ("UserId","Title","Message","Type","IsRead","CreatedAt") VALUES ('${aliceId}','privé','privé',0,FALSE,NOW());`);
const noteId = sql(`SELECT MAX("Id") FROM "Notifications" WHERE "UserId"='${aliceId}'`);
check((await bob(`/api/notifications/${noteId}/read`, {method: 'POST', headers: {RequestVerificationToken: bobToken}})).status === 404, "bob ne marque pas la notification d'alice");
const entry = sql(`SELECT "Id" FROM "UserCardCollections" WHERE "UserId"='${aliceId}' LIMIT 1`);
check((await bob('/Inventory/DiscardCard', form({id: entry, quantity: 1}, bobToken))).status === 404, "bob ne défausse pas la carte d'alice");
check((await alice('/Inventory/AddCard', form({cardId: 1, quantity: 99}, t))).status === 302, 'un joueur ne peut pas s’ajouter de cartes');

// --- PvP : origine, salon privé, informations cachées, actions invalides, débit, récompense ---
const created = await alice('/Pvp/PlayVsIA', json({deckId}, t));
assert.equal(created.status, 200, await created.clone().text());
const {matchId} = await created.json();

function hub(request, origin) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(base.replace('http', 'ws') + '/hubs/game', {headers: {Cookie: request.cookie(), Origin: origin}});
    const pending = new Map(), events = [];
    let sequence = 0;
    socket.addEventListener('error', () => reject(new Error('connexion refusée')));
    socket.addEventListener('open', () => socket.send('{"protocol":"json","version":1}\u001e'));
    socket.addEventListener('message', message => {
      for (const part of String(message.data).split('\u001e').filter(Boolean)) {
        const data = JSON.parse(part);
        if (!data.type) {
          resolve({
            events, close: () => socket.close(),
            invoke(target, ...args) {
              const invocationId = String(++sequence);
              socket.send(JSON.stringify({type: 1, invocationId, target, arguments: args}) + '\u001e');
              return new Promise(done => pending.set(invocationId, done));
            }
          });
        } else if (data.type === 1) events.push(data);
        else if (data.type === 3) {
          const done = pending.get(data.invocationId);
          if (typeof done === 'function') done(data.error || null);
        }
      }
    });
  });
}
await assert.rejects(hub(alice, 'https://evil.example'), /refus/);
check(true, 'WebSocket depuis une autre origine refusé');
await assert.rejects(hub(client(), base));
check(true, 'WebSocket anonyme refusé');

const intruder = await hub(bob, base);
check(/participez pas/.test(await intruder.invoke('JoinGame', matchId)), "bob ne rejoint pas la partie d'alice");
check(!!await intruder.invoke('EndTurn', matchId), 'bob ne joue pas dans cette partie');
check(intruder.events.every(e => e.target !== 'GameStateUpdated'), 'aucun état de partie envoyé à un intrus');
const player = await hub(alice, base);
check(await player.invoke('JoinGame', matchId) === null, 'alice rejoint sa partie');
const state = player.events.findLast(e => e.target === 'GameStateUpdated').arguments[0];
check(state.opponent.hand.length === 0 && state.opponent.handCount > 0 && !('deck' in state.opponent), 'main et pioche adverses absentes de l’état');
check(!!await player.invoke('PlayCard', matchId, crypto.randomUUID(), 0), 'carte inconnue refusée');
const before = sql(`SELECT "CardBalance"::int||','||"XP" FROM "AspNetUsers" WHERE "Id"='${aliceId}'`);
const flood = await Promise.all(Array.from({length: 120}, () => player.invoke('PreviewAction', matchId, null, null, null, null)));
check(flood.some(error => /Trop d'actions/.test(error || '')), 'rafale d’actions limitée');
player.close(); intruder.close();

// La base reste cohérente : abandon immédiat sans récompense.
sql(`DELETE FROM "GameMatch" WHERE "Id"='${matchId}';`);
const second = await (await bob('/Deck/Save', json({name: 'bob', leaderCardId: botDeck.leader, cards: botDeck.cards}, bobToken))).json();
const quick = await (await bob('/Pvp/PlayVsIA', json({deckId: second.id}, bobToken))).json();
await new Promise(done => setTimeout(done, 11000)); // fenêtre de limitation du hub
const quitter = await hub(bob, base);
assert.equal(await quitter.invoke('JoinGame', quick.matchId), null);
assert.equal(await quitter.invoke('Surrender', quick.matchId), null);
quitter.close();
check(sql(`SELECT SUM("CardBalance")::int FROM "AspNetUsers" WHERE "IsBot"`) === '0', 'abandon immédiat : aucune monnaie créée');
check(sql(`SELECT "CardBalance"::int||','||"XP" FROM "AspNetUsers" WHERE "Id"='${aliceId}'`) === before, 'soldes inchangés');

// --- Force brute (en dernier : bloque cette adresse pour cinq minutes) ---
const attacker = client();
const loginToken = await csrf(attacker, '/Auth');
const statuses = [];
for (let i = 0; i < 25; i++) statuses.push((await attacker('/Auth/Login', json({username: `inconnu${i}`, password: 'x'}, loginToken))).status);
check(statuses.includes(429) && statuses[0] === 401, 'connexions répétées limitées, même en changeant de compte');

console.log(`${passed.length} vérifications de sécurité réussies.`);
