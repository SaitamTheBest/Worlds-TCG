// Refuse les secrets reconnaissables dans les fichiers suivis. N'affiche jamais la valeur trouvée.
// shortcut: motifs à forte certitude et fichiers courants seulement, sans l'historique Git ;
// passer à gitleaks (ou au secret scanning GitHub) si des secrets d'un autre format apparaissent.
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';

const patterns = {
  'clé privée': /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s*\n[A-Za-z0-9+/=]{40}/,
  'jeton GitHub': /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})/,
  'clé AWS': /\bAKIA[0-9A-Z]{16}\b/,
  'clé API': /\b(?:sk-[A-Za-z0-9_-]{32,}|sk_live_[A-Za-z0-9]{24,}|AIza[A-Za-z0-9_-]{35})/,
  'webhook Discord': /discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[A-Za-z0-9_-]{40,}/
};
const forbidden = /(^|\/)(\.env(\.(?!example$)[^/]+)?|id_rsa|id_ed25519|[^/]+\.(pfx|p12|key))$/;

const files = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8', maxBuffer: 64e6}).split('\0').filter(Boolean);
const findings = [];
for (const file of files) {
  if (!existsSync(file)) continue;
  if (forbidden.test(file)) findings.push(`${file} : fichier de secrets suivi par Git`);
  if (file.startsWith('graphify-out/') || /\.(png|jpe?g|webp|gif|ico|mp3|ogg|wav|woff2?)$/i.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const [label, pattern] of Object.entries(patterns)) if (pattern.test(text)) findings.push(`${file} : ${label}`);
}
if (findings.length) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log(`Aucun secret reconnu dans ${files.length} fichiers suivis.`);
