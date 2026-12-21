// Leaderboards: people, districts ("Shahar jangi"), learning centres, and this week's new results.
// Plus the Monday "Hafta yulduzlari" post to the Telegram channel.
import { db } from './db.js';
import { json } from './lib.js';
import { AREAS, DISTRICT, REGION, RANKED, metric, plainScore, certText, placeText } from './scores.js';
import { post, SITE } from './telegram.js';
import { settings } from './settings.js';

const WEEK = 7 * 86_400_000;

function scopeOf(url) {
  const kind = RANKED.includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'IELTS';
  const district = DISTRICT.has(url.searchParams.get('district')) ? url.searchParams.get('district') : null;
  const region = district ? DISTRICT.get(district).r : (REGION.has(url.searchParams.get('region')) ? url.searchParams.get('region') : null);
  const centre = /^[\w-]{6,20}$/.test(url.searchParams.get('centre') || '') ? url.searchParams.get('centre') : null;
  return { kind, district, region, centre };
}

// Real results of one test (best per person). If there are none yet, sample people, flagged.
async function bestPeople({ kind, district, region, centre }, since = 0) {
  const where = [district ? 'AND p.district_id = ?' : region ? 'AND p.region_id = ?' : '', centre ? 'AND p.centre_id = ?' : '', since ? 'AND c.created_at >= ?' : ''].join(' ');
  const args = [...(district ? [district] : region ? [region] : []), ...(centre ? [centre] : []), ...(since ? [since] : [])];
  const load = (demo) => db.all(`SELECT p.id, p.name, p.nickname, p.region_id, p.district_id, p.centre_id, c.overall, c.level, c.listening, c.reading, c.writing, c.speaking, c.created_at
    FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE c.kind = ? AND c.goal = 0 AND p.demo = ? ${where}`, kind, demo, ...args);
  let rows = await load(0), sample = false;
  if (!rows.length && !since) { rows = await load(1); sample = rows.length > 0; }
  const best = new Map();
  for (const r of rows) {
    const v = metric({ kind, overall: r.overall, level: r.level });
    if (v == null) continue;
    const cur = best.get(r.id);
    if (!cur || v > cur.v) best.set(r.id, { ...r, v });
  }
  return { list: [...best.values()].sort((a, b) => b.v - a.v || a.name.localeCompare(b.name)), sample };
}

// Competition ranking: equal values share a place (1, 1, 3).
function ranked(list, value) {
  let rank = 0, prev;
  return list.map((r, i) => { const v = value(r); if (i === 0 || v !== prev) { rank = i + 1; prev = v; } return { ...r, rank }; });
}
const personRow = (r) => ({ rank: r.rank, id: r.id, name: r.name, nickname: r.nickname, region: r.region_id, district: r.district_id, overall: r.overall, level: r.level, l: r.listening, r: r.reading, w: r.writing, s: r.speaking });

// Group people into districts or centres: how many, and the average score.
function groups(list, kind, keyOf, sort) {
  const g = new Map();
  for (const r of list) {
    const k = keyOf(r); if (!k) continue;
    if (!g.has(k)) g.set(k, { key: k, stars: 0, sum: 0, n: 0, region: r.region_id });
    const x = g.get(k); x.stars++;
    const s = plainScore(kind, r);
    if (s != null) { x.sum += s; x.n++; }
  }
  const round = kind === 'TOEIC' ? 0 : kind === 'CEFR' ? 0 : 1;
  const rows = [...g.values()].map((x) => ({ ...x, avg: x.n ? Number((x.sum / x.n).toFixed(round)) : null }));
  const byAvg = (a, b) => (b.avg ?? -1) - (a.avg ?? -1);
  rows.sort(sort === 'avg' ? (a, b) => byAvg(a, b) || b.stars - a.stars : (a, b) => b.stars - a.stars || byAvg(a, b));
  return ranked(rows, (x) => (sort === 'avg' ? `${x.avg}` : `${x.stars}`));
}

// Monday 09:00 Tashkent (UTC+5) that starts the current week, as a timestamp.
function weekStart(t = Date.now()) {
  const tash = new Date(t + 5 * 3600_000);
  const day = (tash.getUTCDay() + 6) % 7; // Monday = 0
  let start = Date.UTC(tash.getUTCFullYear(), tash.getUTCMonth(), tash.getUTCDate() - day, 9) - 5 * 3600_000;
  if (start > t) start -= WEEK;
  return start;
}

export function mountRating(route) {
  route('GET', /^\/api\/rating$/, async (req, res, m, url) => {
    const scope = scopeOf(url);
    const { list, sample } = await bestPeople(scope);
    json(res, 200, { ...scope, sample, total: list.length, rows: ranked(list, (r) => r.v).slice(0, 200).map(personRow) });
  });

  // "Shahar jangi": districts by number of people with this test (or by average score).
  route('GET', /^\/api\/rating\/districts$/, async (req, res, m, url) => {
    const scope = scopeOf(url); scope.district = null; scope.centre = null;
    const sort = url.searchParams.get('sort') === 'avg' ? 'avg' : 'stars';
    const { list, sample } = await bestPeople(scope);
    const rows = groups(list, scope.kind, (r) => r.district_id, sort).slice(0, 200)
      .map((x) => ({ rank: x.rank, district: x.key, region: DISTRICT.get(x.key)?.r, stars: x.stars, avg: x.avg }));
    json(res, 200, { ...scope, sort, sample, total: rows.length, rows });
  });

  // Learning centres by number of students with this test (approved centres only).
  route('GET', /^\/api\/rating\/centres$/, async (req, res, m, url) => {
    const scope = scopeOf(url); scope.district = null; scope.centre = null;
    const sort = url.searchParams.get('sort') === 'avg' ? 'avg' : 'stars';
    const { list } = await bestPeople(scope);
    const real = list.filter((r) => r.centre_id);
    const names = new Map((await db.all(`SELECT id, name, region_id FROM centres WHERE status = 'approved'`)).map((c) => [c.id, c]));
    const rows = groups(real.filter((r) => names.has(r.centre_id)), scope.kind, (r) => r.centre_id, sort).slice(0, 200)
      .map((x) => ({ rank: x.rank, id: x.key, name: names.get(x.key).name, region: names.get(x.key).region_id, stars: x.stars, avg: x.avg }));
    json(res, 200, { ...scope, sort, total: rows.length, rows });
  });

  // New results since Monday 09:00 (Tashkent).
  route('GET', /^\/api\/rating\/week$/, async (req, res, m, url) => {
    const scope = scopeOf(url); scope.district = null; scope.centre = null;
    const since = weekStart();
    const { list } = await bestPeople(scope, since);
    json(res, 200, { ...scope, since, total: list.length, rows: ranked(list, (r) => r.v).slice(0, 100).map(personRow) });
  });

  // Weekly post: checked every 10 minutes and at start (Render free sleeps, so a visit wakes it).
  const tick = () => weekly().catch((e) => console.warn('weekly:', e.message));
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 10 * 60_000).unref();
}

async function weekly() {
  const start = weekStart();              // this Monday 09:00
  const key = new Date(start + 5 * 3600_000).toISOString().slice(0, 10);
  // First run ever: remember this week without posting, so a fresh deploy doesn't post an empty recap.
  const claimed = await db.get(`INSERT INTO meta (key, value) VALUES ('weekly', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value
    WHERE meta.value <> excluded.value RETURNING (xmax = 0) AS fresh`, key);
  if (!claimed || claimed.fresh) return;  // already posted this week, or first run
  const from = start - WEEK;
  const blocks = [];
  for (const kind of RANKED) {
    const { list } = await bestPeople({ kind }, from);
    const top = list.filter((r) => r.created_at < start).slice(0, kind === 'IELTS' ? 5 : 3);
    if (top.length) blocks.push(`${kind}\n` + top.map((r, i) => `${['1.', '2.', '3.'][i] || `${i + 1}.`} ${r.name} — ${certText({ kind, overall: r.overall, level: r.level }).replace(kind + ' ', '')} · ${DISTRICT.get(r.district_id)?.name || ''}`).join('\n'));
  }
  if (!blocks.length) return;
  if (settings().auto.weekly === false) return;
  post(['Hafta yulduzlari', 'Oʻtgan haftadagi eng yaxshi yangi natijalar:', '', blocks.join('\n\n'), '', `Sen ham xaritaga qoʻshil: ${SITE}`].join('\n'), 'weekly');
}

