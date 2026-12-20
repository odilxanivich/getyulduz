// Sample people so an empty site doesn't look dead. Every row is demo=1: shown with a "Namuna" tag,
// ranked only among samples, never posted to Telegram, and removed in one go. Used by the admin panel and tools/demo.js.
import fs from 'node:fs';
import crypto from 'node:crypto';

// deterministic randomness so every run looks the same
let seed;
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
const areas = JSON.parse(fs.readFileSync(new URL('../public/data/areas.json', import.meta.url), 'utf8'));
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

const DAY = 86_400_000;
const insP = 'INSERT INTO profiles (id,name,nickname,platform,region_id,district_id,show_full,edit_hash,created_at,updated_at,demo) VALUES (?,?,?,?,?,?,?,?,?,?,1)';
const insC = 'INSERT INTO certificates (id,profile_id,kind,overall,listening,reading,writing,speaking,level,test_date,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
export async function addDemo(db) {
  if (Number((await db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 1')).n)) return 0;
  seed = 20261218;
  const now = Date.now(), N = 140;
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
  return N;
}

export async function removeDemo(db) {
  const n = Number((await db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 1')).n);
  await db.run('DELETE FROM profiles WHERE demo = 1');
  return n;
}
