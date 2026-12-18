// Sample data so an empty site doesn't look dead while you build it.
// Every row is marked demo=1: shown with a "Namuna" / "sample" tag, ranked only among samples,
// and removed in one go.
//   npm run demo:add      add ~140 sample people
//   npm run demo:remove   delete every sample row (real users are never touched)
import fs from 'node:fs';
import crypto from 'node:crypto';

// load .env (DATABASE_URL) the same way the server does
try {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const { db } = await import('../server/db.js');
const bye = async (code) => { await db.end?.(); process.exit(code); };

const cmd = process.argv[2];

if (cmd === 'remove') {
  const p = Number((await db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 1')).n);
  await db.run('DELETE FROM profiles WHERE demo = 1');
  console.log(`Removed ${p} sample people. Refresh the browser.`);
  await bye(0);
}
if (cmd !== 'add') { console.log('Usage: npm run demo:add | npm run demo:remove'); await bye(1); }
if (Number((await db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 1')).n)) {
  console.log('Sample data is already there. Run "npm run demo:remove" first to start over.'); await bye(0);
}

// deterministic randomness so every run looks the same
let seed = 20261218;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const weighted = (pairs) => { let t = pairs.reduce((s, [, w]) => s + w, 0) * rnd(); for (const [v, w] of pairs) if ((t -= w) < 0) return v; return pairs[0][0]; };
const id = () => crypto.randomBytes(9).toString('base64url');
const half = (x) => Math.round(x * 2) / 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const FIRST = ['Dilnoza','Aziz','Kamola','Jasur','Madina','Sardor','Malika','Bekzod','Shahzoda','Otabek','Nilufar','Javohir','Zarina','Sherzod','Gulnora','Islom','Sevara','Doston',
  'Mohinur','Abdulloh','Laylo','Asadbek','Charos','Firdavs','Munisa','Jahongir','Rayhona','Umid','Dildora','Behruz','Shahnoza','Ulugʻbek','Feruza','Temur','Sabina','Diyorbek',
  'Komila','Akmal','Nodira','Saidakbar','Gulasal','Bobur','Mubina','Elyor','Zilola','Sanjar','Oysha','Muhammadali','Durdona','Ravshan','Nigina','Xurshid','Shaxlo','Anvar'];
const INITIALS = 'ABDEFGHIJKMNOQRSTUXYZ'.split('');
const REGION_WEIGHT = { 'toshkent-sh': 26, fargona: 12, samarqand: 11, andijon: 9, namangan: 9, toshkent: 8, qashqadaryo: 6, surxondaryo: 5, buxoro: 5, xorazm: 5, qoraqalpogiston: 4, jizzax: 3, navoiy: 3, sirdaryo: 2 };
const areas = JSON.parse(fs.readFileSync('public/data/areas.json', 'utf8'));
const byRegion = {};
for (const d of areas.districts) (byRegion[d.r] ||= []).push(d);

function ielts() {
  const o = weighted([[5.5, 10], [6, 18], [6.5, 24], [7, 20], [7.5, 13], [8, 8], [8.5, 3]]);
  const s = (bias) => clamp(half(o + bias + (rnd() - 0.5) * 1.2), 4, 9);
  return { kind: 'IELTS', overall: o, l: s(0.3), r: s(0.2), w: s(-0.5), s: s(-0.1), level: null };
}
function cefr() {
  const level = weighted([['B1', 25], ['B2', 45], ['C1', 27], ['C2', 3]]);
  const [lo, hi] = { B1: [38, 49], B2: [50, 64], C1: [65, 73], C2: [74, 75] }[level];
  return { kind: 'CEFR', overall: lo + Math.floor(rnd() * (hi - lo + 1)), level };
}
const toeic = () => ({ kind: 'TOEIC', overall: 5 * Math.round((600 + rnd() * 350) / 5), level: null });
const topik = () => ({ kind: 'TOPIK', overall: null, level: String(weighted([[2, 15], [3, 30], [4, 30], [5, 18], [6, 7]])) });

const now = Date.now(), DAY = 86_400_000;
const insP = 'INSERT INTO profiles (id,name,nickname,platform,region_id,district_id,show_full,edit_hash,created_at,updated_at,demo) VALUES (?,?,?,?,?,?,?,?,?,?,1)';
const insC = 'INSERT INTO certificates (id,profile_id,kind,overall,listening,reading,writing,speaking,level,test_date,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
const N = 140;
await db.tx(async (q) => {
  for (let i = 0; i < N; i++) {
    const region = weighted(Object.entries(REGION_WEIGHT));
    const ds = byRegion[region];
    const d = weighted(ds.map((x) => [x, /shahri$/.test(x.name) ? 3 : 1]));
    const pid = id(), t = now - Math.floor(rnd() * 45 * DAY);
    await q.run(insP, pid, `${pick(FIRST)} ${pick(INITIALS)}.`, '', '', region, d.id, rnd() < 0.8 ? 1 : 0, 'demo', t, t);
    const certs = [];
    if (rnd() < 0.72) certs.push(ielts());
    if (rnd() < 0.35 || !certs.length) certs.push(cefr());
    if (rnd() < 0.08) certs.push(toeic());
    if (rnd() < 0.06) certs.push(topik());
    for (const c of certs) {
      const date = new Date(t - Math.floor(rnd() * 600 * DAY)).toISOString().slice(0, 10);
      await q.run(insC, id(), pid, c.kind, c.overall, c.l ?? null, c.r ?? null, c.w ?? null, c.s ?? null, c.level, date, 'manual', t);
    }
  }
});

console.log(`Added ${N} sample people. They show a "Namuna" tag. Refresh the browser.`);
await bye(0);
