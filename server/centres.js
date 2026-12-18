// Learning centres ("Qayerda tayyorlangansiz?").
// One shared list. People pick an approved centre, or type a new name, which waits as 'pending'
// until an admin approves, renames, merges or deletes it.
import { db } from './db.js';
import { HttpError, json, newId, now, readJson, text, isAdmin, allow, ipOf } from './lib.js';
import { REGION } from './scores.js';

// Filler words that don't tell centres apart: "Registan LC" = "Registan oʻquv markazi" = "REGISTAN".
const FILLER = new Set(['lc', 'l c', 'learning', 'centre', 'center', 'centr', 'oquv', 'markazi', 'markaz', 'academy', 'akademiya',
  'akademiyasi', 'education', 'educational', 'edu', 'school', 'maktabi', 'maktab', 'llc', 'mchj', 'ooo', 'school', 'the', 'uchebnyy', 'tsentr',
  'учебный', 'центр', 'академия', 'школа']);
export function centreKey(name) {
  const words = String(name || '').toLowerCase()
    .replace(/[ʻʼ'`‘’]/g, '').replace(/\bl\.c\.?/g, 'lc')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w));
  return (kept.length ? kept : words).join(' ');
}
export const cleanName = (s) => text(s, 60).replace(/\s+/g, ' ');

// Body value from the add form -> centre id (or null). Runs inside the profile's transaction.
export async function resolveCentre(q, value, regionId) {
  if (!value) return null;
  if (typeof value.id === 'string') {
    const c = await q.get('SELECT id FROM centres WHERE id = ?', value.id.slice(0, 20));
    return c ? c.id : null;
  }
  const name = cleanName(value.name);
  if (name.length < 2) return null;
  const key = centreKey(name);
  if (!key) return null;
  const found = await q.get('SELECT id FROM centres WHERE key = ? AND region_id = ?', key, regionId);
  if (found) return found.id;
  const id = newId(9);
  await q.run('INSERT INTO centres (id, name, key, region_id, status, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT (key, region_id) DO NOTHING', id, name, key, regionId, 'pending', now());
  return (await q.get('SELECT id FROM centres WHERE key = ? AND region_id = ?', key, regionId)).id;
}

export function mountCentres(route) {
  // Approved centres matching a search (for the add form).
  route('GET', /^\/api\/centres$/, async (req, res, m, url) => {
    const q = centreKey(url.searchParams.get('q') || '');
    const rows = await db.all(`SELECT c.id, c.name, c.key, c.region_id, COUNT(p.id) AS n FROM centres c LEFT JOIN profiles p ON p.centre_id = c.id AND p.demo = 0
      WHERE c.status = 'approved' GROUP BY c.id ORDER BY n DESC, c.name LIMIT 500`);
    const out = rows.filter((c) => !q || c.key.includes(q) || q.split(' ').every((w) => c.key.includes(w)))
      .slice(0, 20).map((c) => ({ id: c.id, name: c.name, region: c.region_id, students: Number(c.n) }));
    // Tell the form if the typed name already exists (approved or pending) in some region.
    json(res, 200, { centres: out, key: q });
  });

  // Admin: every centre with its student count; pending first.
  route('GET', /^\/api\/admin\/centres$/, async (req, res) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    const rows = await db.all(`SELECT c.id, c.name, c.region_id, c.status, c.created_at, COUNT(p.id) AS n FROM centres c
      LEFT JOIN profiles p ON p.centre_id = c.id GROUP BY c.id ORDER BY (c.status = 'pending') DESC, n DESC, c.name`);
    json(res, 200, { centres: rows.map((c) => ({ id: c.id, name: c.name, region: c.region_id, status: c.status, students: Number(c.n), t: c.created_at })) });
  });

  // Admin actions: approve | rename {name} | merge {into} | region {region} | delete
  route('POST', /^\/api\/admin\/centres\/([\w-]{6,20})$/, async (req, res, [id]) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    if (!allow('admin:' + ipOf(req), 300, 3600_000)) throw new HttpError(429, 'slow_down');
    const b = await readJson(req);
    const c = await db.get('SELECT * FROM centres WHERE id = ?', id);
    if (!c) throw new HttpError(404, 'not_found');
    if (b.action === 'approve') await db.run(`UPDATE centres SET status = 'approved' WHERE id = ?`, id);
    else if (b.action === 'rename' || b.action === 'region') {
      const name = b.action === 'rename' ? cleanName(b.name) : c.name;
      const region = b.action === 'region' ? String(b.region || '') : c.region_id;
      if (name.length < 2 || !REGION.has(region)) throw new HttpError(400, 'bad_name');
      const key = centreKey(name);
      const clash = await db.get('SELECT id FROM centres WHERE key = ? AND region_id = ? AND id <> ?', key, region, id);
      if (clash) throw new HttpError(409, 'centre_exists'); // use merge instead
      await db.run('UPDATE centres SET name = ?, key = ?, region_id = ? WHERE id = ?', name, key, region, id);
    } else if (b.action === 'merge') {
      const into = await db.get('SELECT id FROM centres WHERE id = ?', String(b.into || ''));
      if (!into || into.id === id) throw new HttpError(400, 'bad_target');
      await db.tx(async (q) => {
        await q.run('UPDATE profiles SET centre_id = ? WHERE centre_id = ?', into.id, id);
        await q.run('DELETE FROM centres WHERE id = ?', id);
      });
    } else if (b.action === 'delete') {
      await db.run('DELETE FROM centres WHERE id = ?', id); // profiles keep working, just without a centre
    } else throw new HttpError(400, 'bad_action');
    json(res, 200, { ok: true });
  });
}
