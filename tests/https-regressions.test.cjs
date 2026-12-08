const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync, readdirSync} = require('node:fs');
const {join} = require('node:path');

const root = join(__dirname, '..');
const read = file => readFileSync(join(root, file), 'utf8');
const sources = ['web-tcg/Views', 'web-tcg/wwwroot/js', 'web-tcg/wwwroot/css'].flatMap(directory =>
  readdirSync(join(root, directory), {recursive: true}).filter(f => /\.(cshtml|js|css)$/.test(f) && !f.endsWith('.min.js')).map(f => `${directory}/${f}`));

test('aucune ressource publique en http:// ou ws://', () => {
  const insecure = /(?:\b(?:src|action)=|<link[^>]+href=|url\(|fetch\(|withUrl\(|new WebSocket\()\s*["'`]?(?:http|ws):\/\//i;
  assert.deepEqual(sources.filter(file => insecure.test(read(file))), []);
});

test('aucune validation TLS désactivée ni certificat de développement en production', () => {
  assert.doesNotMatch(read('deploy/Caddyfile'), /tls\s+internal|tls_insecure_skip_verify|auto_https\s+(off|disable)/);
  for (const file of ['web-tcg/Program.cs', 'deploy/docker-compose.prod.yml'])
    assert.doesNotMatch(read(file), /ServerCertificate\w*ValidationCallback|DangerousAcceptAny|NODE_TLS_REJECT_UNAUTHORIZED/, file);
});

test('HTTP/3 n’est annoncé que si UDP 443 est publié', () => {
  const udp = /443:443\/udp/.test(read('deploy/docker-compose.prod.yml'));
  const protocols = read('deploy/Caddyfile').match(/^\s*protocols\s+(.+)$/m)?.[1] ?? 'h1 h2 h3';
  assert.equal(/\bh3\b/.test(protocols), udp);
});
