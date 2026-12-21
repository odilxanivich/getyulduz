// Profiles (stars on the map), their certificates and goals, badges, claps, and the certificate upload/scan step.
import { db } from './db.js';
import { files } from './files.js';
import { HttpError, json, newId, sha, now, readBody, readJson, text, num, allow, ipOf, isAdmin } from './lib.js';
import { readCertificate, sniff, aiEnabled } from './scan.js';
import { broadcast } from './live.js';
import { post, SITE, uzDate, botUsername } from './telegram.js';
import { DISTRICT, REGION, metric, certText, bestByKind, bestOverall, placeText } from './scores.js';
import { resolveCentre } from './centres.js';

const KINDS = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK', 'OTHER'];
const SCORE_RANGE = { IELTS: [0, 9], CEFR: [0, 100], TOEIC: [0, 990], TOPIK: [0, 300], OTHER: [0, 1000] };
const MAX_UPLOAD = 10 * 1024 * 1024;

const SQL = {
  all: 'SELECT id, name, nickname, platform, region_id, district_id, show_full, created_at, demo FROM profiles ORDER BY created_at DESC LIMIT 5000',
  one: 'SELECT * FROM profiles WHERE id = ?',
  certsOf: 'SELECT * FROM certificates WHERE profile_id = ? ORDER BY goal, created_at',
  certsAll: 'SELECT c.profile_id, c.kind, c.overall, c.level, p.region_id, p.district_id FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE p.demo = ? AND c.goal = 0',
  allCertSummary: 'SELECT profile_id, kind, overall, level, goal FROM certificates',
  insProfile: 'INSERT INTO profiles (id,name,nickname,platform,region_id,district_id,show_full,edit_hash,created_at,updated_at,centre_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  updProfile: 'UPDATE profiles SET name=?, nickname=?, platform=?, region_id=?, district_id=?, show_full=?, updated_at=?, centre_id=? WHERE id=?',
  delProfile: 'DELETE FROM profiles WHERE id = ?',
  delCerts: 'DELETE FROM certificates WHERE profile_id = ?',
  insCert: 'INSERT INTO certificates (id,profile_id,kind,overall,listening,reading,writing,speaking,level,test_date,upload_id,private_name,source,created_at,goal) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  upload: 'SELECT * FROM uploads WHERE id = ?',
  insUpload: 'INSERT INTO uploads (id,file,mime,size,fields,created_at) VALUES (?,?,?,?,?,?)',
  claimUpload: 'UPDATE uploads SET profile_id = ? WHERE id = ? AND (profile_id IS NULL OR profile_id = ?)',
  uploadsOf: 'SELECT * FROM uploads WHERE profile_id = ?',
  staleUploads: 'SELECT * FROM uploads WHERE profile_id IS NULL AND created_at < ?',
  delUpload: 'DELETE FROM uploads WHERE id = ?',
  firstIn: 'SELECT id FROM profiles WHERE district_id = ? AND demo = ? ORDER BY created_at, id LIMIT 1',
  claps: 'SELECT COUNT(*) AS n FROM claps WHERE profile_id = ?',
  insApproved: 'INSERT INTO certificates (id,profile_id,kind,overall,listening,reading,writing,speaking,level,test_date,upload_id,private_name,source,created_at,goal,verified,source_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,1,?)',
  insSub: "INSERT INTO cert_submissions (id,profile_id,upload_id,kind,fields,source_note,status,created_at) VALUES (?,?,?,?,?,?,'pending',?)",
  subOne: 'SELECT * FROM cert_submissions WHERE id = ?',
  pendingOf: "SELECT kind, created_at FROM cert_submissions WHERE profile_id = ? AND status = 'pending' ORDER BY created_at",
  uploadUsed: 'SELECT 1 AS x FROM certificates WHERE upload_id = ? UNION ALL SELECT 1 FROM cert_submissions WHERE upload_id = ?',
  delGoals: 'DELETE FROM certificates WHERE profile_id = ? AND goal = 1',
};

function publicCert(c) {
  return { id: c.id, kind: c.kind, overall: c.overall, l: c.listening, r: c.reading, w: c.writing, s: c.speaking, level: c.level, date: c.test_date, file: !!c.upload_id, ai: c.source === 'ai', goal: !!c.goal, verified: !!c.verified };
}
function publicProfile(p, certs, extra = {}) {
  return { id: p.id, name: p.name, nickname: p.nickname, platform: p.platform, region: p.region_id, district: p.district_id, full: !!p.show_full, t: p.created_at, demo: !!p.demo, certs: certs.map(publicCert), ...extra };
}
const summary = (certs) => certs.map((c) => ({ kind: c.kind, overall: c.overall, level: c.level, goal: !!c.goal }));

// Place of this person's best result per test: in the district, the region and the country.
async function rankings(p, certs) {
  const mine = bestByKind(certs);
  if (!mine.size) return [];
  const all = await db.all(SQL.certsAll, p.demo ? 1 : 0); // sample people are ranked only among samples
  const out = [];
  for (const [kind, c] of mine) {
    const best = new Map(); // profile -> [metric, region, district]
    for (const r of all) if (r.kind === kind) {
      const m = metric(r); if (m == null) continue;
      const cur = best.get(r.profile_id);
      if (!cur || m > cur[0]) best.set(r.profile_id, [m, r.region_id, r.district_id]);
    }
    const vals = [...best.values()];
    const place = (list) => ({ rank: 1 + list.filter((v) => v[0] > c.m).length, of: list.length });
    out.push({
      kind,
      district: place(vals.filter((v) => v[2] === p.district_id)),
      region: place(vals.filter((v) => v[1] === p.region_id)),
      country: place(vals),
    });
  }
  return out;
}

// first: first star of the district · top10: top 10 in the region for some test · club8: IELTS 8.0+
async function badgesOf(p, certs, stats) {
  const out = [];
  const first = await db.get(SQL.firstIn, p.district_id, p.demo ? 1 : 0);
  if (first && first.id === p.id) out.push('first');
  if (stats.some((s) => s.region.rank <= 10)) out.push('top10');
  if (certs.some((c) => !c.goal && c.kind === 'IELTS' && c.overall >= 8)) out.push('club8');
  if (certs.some((c) => c.verified && c.upload_id)) out.push('verified');
  return out;
}

function parseProfile(b) {
  const name = text(b.name, 40);
  const nickname = text(b.nickname, 32).replace(/^@+/, '');
  const platform = ['instagram', 'telegram', 'other'].includes(b.platform) ? b.platform : (nickname ? 'other' : '');
  const d = DISTRICT.get(String(b.district || ''));
  if (name.length < 2) throw new HttpError(400, 'name_required');
  if (nickname && !/^[A-Za-z0-9_.]{2,32}$/.test(nickname)) throw new HttpError(400, 'bad_nickname');
  if (!d) throw new HttpError(400, 'district_required');
  const goalKinds = new Set();
  // Sample scores are never typed in: a real result comes only from an uploaded file that an admin approves.
  // Goals (targets) are plain text and never count in rankings.
  const certs = (Array.isArray(b.certificates) ? b.certificates : []).slice(0, 8).map((c) => {
    const kind = KINDS.includes(c?.kind) ? c.kind : 'OTHER';
    if (c.goal !== true) return { kind, goal: false, upload: typeof c.upload === 'string' ? c.upload.slice(0, 40) : null, source_note: text(c.source_note || '', 60) || null };
    const [lo, hi] = SCORE_RANGE[kind];
    const level = text(c.level, 4).toUpperCase();
    return {
      kind, goal: true, overall: num(c.overall, lo, hi), level: /^(A1|A2|B1|B2|C1|C2|[1-6])$/.test(level) ? level : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(c.date || '') ? c.date : null, upload: null, source_note: null,
    };
  }).filter((c) => (c.goal ? (c.overall != null || c.level) && !goalKinds.has(c.kind) && goalKinds.add(c.kind) : !!c.upload));
  const centre = b.centre && typeof b.centre === 'object' ? b.centre : null;
  return { name, nickname, platform, region: d.r, district: d.id, full: b.full === false ? 0 : 1, certs, centre };
}

async function saveCerts(t, profileId, certs) {
  // Approved certificates are never changed by an edit. Goals are replaced; new uploads go to the review queue.
  await t.run(SQL.delGoals, profileId);
  for (const c of certs) {
    if (c.goal) { await t.run(SQL.insCert, newId(9), profileId, c.kind, c.overall, null, null, null, null, c.level, c.date, null, null, 'manual', now(), 1); continue; }
    const u = await t.get(SQL.upload, c.upload);
    if (!u || (u.profile_id && u.profile_id !== profileId)) continue;
    if (await t.get(SQL.uploadUsed, u.id, u.id)) continue; // this file is already submitted or approved
    await t.run(SQL.claimUpload, profileId, u.id, profileId);
    const f = u.fields ? JSON.parse(u.fields) : null;
    const kind = f && KINDS.includes(f.kind) ? f.kind : c.kind;
    await t.run(SQL.insSub, newId(9), profileId, u.id, kind, u.fields, c.source_note, now());
  }
}

async function removeFiles(rows) {
  for (const u of rows) { await files.remove(u.file); await db.run(SQL.delUpload, u.id); }
}

const ownerOk = (req, p) => {
  const tok = String(req.headers['x-edit-token'] || '');
  return !!tok && sha('edit:' + tok) === p.edit_hash;
};
function authorize(req, p) {
  if (!isAdmin(req) && !ownerOk(req, p)) throw new HttpError(403, 'not_yours');
}

/* ---------- Telegram channel posts ---------- */
const link = (id) => `${SITE}/#p/${id}`;
const goalText = (g) => `${certText(g)}${g.test_date ? ` · imtihon ${uzDate(g.test_date)}` : ''}`;
async function postNew(p, certs) {
  const best = bestOverall(certs);
  const goals = certs.filter((c) => c.goal);
  const first = (await db.get(SQL.firstIn, p.district_id, 0))?.id === p.id;
  const lines = best
    ? ['Yangi yulduz!', `${p.name} — ${certText(best)}`, `${placeText(p.district_id)}`]
    : goals.length ? ['Yangi maqsad', `${p.name} — ${goals.map(goalText).join(', ')}`, `${placeText(p.district_id)}`]
      : ['Yangi yulduz!', p.name, `${placeText(p.district_id)}`];
  if (first) lines.push(`Birinchi: ${DISTRICT.get(p.district_id).name}dagi birinchi yulduz!`);
  lines.push('', link(p.id));
  post(lines.join('\n'), best || !goals.length ? 'star' : 'goal');
}
function postChanges(p, before, after) {
  const was = bestByKind(before), now_ = bestByKind(after);
  const lines = [];
  let kind = 'better';
  if (!was.size && now_.size) {
    kind = 'lit';
    lines.push('Yulduz yondi!', `${p.name} natijasini qoʻshdi:`);
    for (const c of now_.values()) {
      const g = before.find((x) => x.goal && x.kind === c.kind);
      const hit = g && metric(c) >= metric(g);
      lines.push(`• ${certText(c)}${g ? ` (maqsad: ${certText(g).replace(c.kind + ' ', '')}${hit ? ' (bajarildi)' : ''})` : ''}`);
    }
  } else {
    const better = [...now_.values()].filter((c) => !was.has(c.kind) || c.m > was.get(c.kind).m);
    if (better.length) {
      lines.push('Yangi natija', `${p.name}:`);
      for (const c of better) lines.push(`• ${was.has(c.kind) ? `${certText(was.get(c.kind))} → ` : ''}${certText(c)}`);
    }
  }
  const oldGoals = new Set(before.filter((c) => c.goal).map((c) => c.kind + certText(c)));
  const newGoals = after.filter((c) => c.goal && !oldGoals.has(c.kind + certText(c)) && !now_.has(c.kind));
  if (!lines.length && newGoals.length) { kind = 'goal'; lines.push('Yangi maqsad', `${p.name} — ${newGoals.map(goalText).join(', ')}`); }
  if (!lines.length) return false;
  lines.push(`${placeText(p.district_id)}`, '', link(p.id));
  post(lines.join('\n'), kind);
  return !was.size && now_.size > 0;
}

async function fullProfile(req, p, device) {
  const certs = await db.all(SQL.certsOf, p.id);
  const stats = await rankings(p, certs);
  const badges = await badgesOf(p, certs, stats);
  const claps = Number((await db.get(SQL.claps, p.id)).n);
  const clapped = device ? !!(await db.get('SELECT 1 AS x FROM claps WHERE profile_id = ? AND device = ?', p.id, device)) : false;
  let centre = null;
  if (p.centre_id) {
    const c = await db.get('SELECT id, name, region_id, status FROM centres WHERE id = ?', p.centre_id);
    if (c && (c.status === 'approved' || ownerOk(req, p) || isAdmin(req))) centre = { id: c.id, name: c.name, region: c.region_id, pending: c.status !== 'approved' };
  }
  const pending = (await db.all(SQL.pendingOf, p.id)).map((r) => ({ kind: r.kind, t: Number(r.created_at) }));
  return { profile: publicProfile(p, certs, { claps, clapped, badges, centre, pending }), stats };
}

const deviceOf = (v) => (typeof v === 'string' && /^[\w-]{8,40}$/.test(v) ? v : '');

export function mountProfiles(route) {
  // Every star on the map, with a short certificate summary.
  route('GET', /^\/api\/profiles$/, async (req, res) => {
    const certs = new Map();
    for (const c of await db.all(SQL.allCertSummary)) {
      if (!certs.has(c.profile_id)) certs.set(c.profile_id, []);
      certs.get(c.profile_id).push({ kind: c.kind, overall: c.overall, level: c.level, goal: !!c.goal });
    }
    json(res, 200, { ai: aiEnabled(), profiles: (await db.all(SQL.all)).map((p) => ({
      id: p.id, name: p.name, nickname: p.nickname, district: p.district_id, region: p.region_id, t: p.created_at, demo: !!p.demo, certs: certs.get(p.id) || [],
    })) });
  });

  route('GET', /^\/api\/stats$/, async (req, res) => {
    const s = await db.get('SELECT COUNT(*) AS stars, COUNT(DISTINCT region_id) AS regions FROM profiles WHERE demo = 0');
    const c = await db.get('SELECT COUNT(*) AS n FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE p.demo = 0 AND c.goal = 0');
    json(res, 200, { stars: Number(s.stars), certificates: Number(c.n), regionsWithStars: Number(s.regions), regions: 14, districts: DISTRICT.size });
  });

  route('GET', /^\/api\/profiles\/([\w-]{6,40})$/, async (req, res, [id], url) => {
    const p = await db.get(SQL.one, id);
    if (!p) throw new HttpError(404, 'not_found');
    json(res, 200, await fullProfile(req, p, deviceOf(url.searchParams.get('d'))));
  });

  route('POST', /^\/api\/profiles$/, async (req, res) => {
    if (!allow('create:' + ipOf(req), 6, 3600_000)) throw new HttpError(429, 'slow_down');
    const b = parseProfile(await readJson(req));
    const id = newId(9), token = newId(24), t = now();
    await db.tx(async (q) => {
      const centre = await resolveCentre(q, b.centre, b.region);
      await q.run(SQL.insProfile, id, b.name, b.nickname, b.platform, b.region, b.district, b.full, sha('edit:' + token), t, t, centre);
      await saveCerts(q, id, b.certs);
    });
    const p = await db.get(SQL.one, id);
    const certs = await db.all(SQL.certsOf, id);
    broadcast('star', { id, name: p.name, nickname: p.nickname, district: p.district_id, region: p.region_id, t, certs: summary(certs) });
    postNew(p, certs).catch((e) => console.warn('post:', e.message));
    json(res, 201, { id, token, profile: publicProfile(p, certs) });
  });

  route('PUT', /^\/api\/profiles\/([\w-]{6,40})$/, async (req, res, [id]) => {
    const p = await db.get(SQL.one, id);
    if (!p) throw new HttpError(404, 'not_found');
    authorize(req, p);
    const b = parseProfile(await readJson(req));
    const before = await db.all(SQL.certsOf, id);
    await db.tx(async (q) => {
      const centre = b.centre ? await resolveCentre(q, b.centre, b.region) : null;
      await q.run(SQL.updProfile, b.name, b.nickname, b.platform, b.region, b.district, b.full, now(), centre, id);
      await saveCerts(q, id, b.certs);
    });
    const np = await db.get(SQL.one, id);
    const after = await db.all(SQL.certsOf, id);
    const lit = p.demo ? false : postChanges(np, before, after);
    broadcast('star-update', { id, name: np.name, nickname: np.nickname, district: np.district_id, region: np.region_id, certs: summary(after), lit });
    json(res, 200, { profile: publicProfile(np, after) });
  });

  route('DELETE', /^\/api\/profiles\/([\w-]{6,40})$/, async (req, res, [id]) => {
    const p = await db.get(SQL.one, id);
    if (!p) throw new HttpError(404, 'not_found');
    authorize(req, p);
    const owned = await db.all(SQL.uploadsOf, id);
    await db.run(SQL.delProfile, id);
    await removeFiles(owned);
    broadcast('star-gone', { id });
    json(res, 200, { ok: true });
  });

  // One clap per browser per profile.
  // Owner asks for a one-time link to connect this profile to their Telegram account.
  route('POST', /^\/api\/profiles\/([\w-]{6,40})\/tg-link$/, async (req, res, [id]) => {
    if (!allow('tglink:' + ipOf(req), 20, 3600_000)) throw new HttpError(429, 'slow_down');
    const p = await db.get('SELECT id, edit_hash FROM profiles WHERE id = ?', id);
    if (!p) throw new HttpError(404, 'not_found');
    if (!ownerOk(req, p)) throw new HttpError(403, 'forbidden');
    const bot = await botUsername();
    if (!bot) throw new HttpError(503, 'telegram_off');
    const code = newId(12);
    await db.run('DELETE FROM tg_links WHERE profile_id = ?', id);
    await db.run('INSERT INTO tg_links (code_hash, profile_id, created_at) VALUES (?,?,?)', sha('tglink:' + code), id, now());
    json(res, 200, { url: `https://t.me/${bot}?start=l_${code}` });
  });

  route('POST', /^\/api\/profiles\/([\w-]{6,40})\/clap$/, async (req, res, [id]) => {
    if (!allow('clap:' + ipOf(req), 200, 3600_000)) throw new HttpError(429, 'slow_down');
    const device = deviceOf((await readJson(req)).d);
    if (!device) throw new HttpError(400, 'bad_device');
    if (!(await db.get('SELECT 1 AS x FROM profiles WHERE id = ?', id))) throw new HttpError(404, 'not_found');
    await db.run('INSERT INTO claps (profile_id, device, created_at) VALUES (?,?,?) ON CONFLICT (profile_id, device) DO NOTHING', id, device, now());
    const n = Number((await db.get(SQL.claps, id)).n);
    broadcast('clap', { id, n });
    json(res, 200, { n, clapped: true });
  });

  // Upload a certificate file; the AI (if configured) reads it. Body is the raw file.
  route('POST', /^\/api\/scan$/, async (req, res) => {
    if (!allow('scan:' + ipOf(req), 12, 3600_000)) throw new HttpError(429, 'slow_down');
    const buf = await readBody(req, MAX_UPLOAD);
    const kind = sniff(buf);
    if (!kind) throw new HttpError(415, 'unsupported_file');
    const [mime, ext] = kind;
    const id = newId(18);
    const file = `${id}.${ext}`;
    await files.put(file, buf, mime);
    const fields = await readCertificate(buf, mime);
    await db.run(SQL.insUpload, id, file, mime, buf.length, fields ? JSON.stringify(fields) : null, now());
    json(res, 201, { upload: id, ai: aiEnabled(), fields: fields && fields.kind !== 'NOT_A_CERTIFICATE' ? { ...fields, candidate_name: undefined } : null, notCertificate: fields?.kind === 'NOT_A_CERTIFICATE' });
  });

  // Review queue: uploaded certificates waiting for an admin decision. The file opens via /api/admin/uploads/:id.
  route('GET', /^\/api\/admin\/submissions$/, async (req, res) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    const rows = await db.all(`SELECT s.id, s.kind, s.fields, s.source_note, s.upload_id, s.created_at, p.id AS pid, p.name, p.nickname, p.district_id, p.region_id
      FROM cert_submissions s JOIN profiles p ON p.id = s.profile_id WHERE s.status = 'pending' ORDER BY s.created_at LIMIT 200`);
    json(res, 200, { items: rows.map((r) => ({
      id: r.id, kind: r.kind, fields: r.fields ? JSON.parse(r.fields) : null, source: r.source_note, upload: r.upload_id, t: Number(r.created_at),
      profile: { id: r.pid, name: r.name, nickname: r.nickname, place: DISTRICT.get(r.district_id)?.name || '', region: REGION.get(r.region_id)?.name || '' },
    })) });
  });

  // Approve: the admin can correct any value. Scores are saved as verified and the profile's star lights up.
  route('POST', /^\/api\/admin\/submissions\/([\w-]{6,40})\/approve$/, async (req, res, [id]) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    const s = await db.get(SQL.subOne, id);
    if (!s || s.status !== 'pending') throw new HttpError(404, 'not_found');
    const u = await db.get(SQL.upload, s.upload_id);
    if (!u) throw new HttpError(400, 'file_required');
    const fields = u.fields ? JSON.parse(u.fields) : null;
    const b = await readJson(req);
    const kind = KINDS.includes(b.kind) ? b.kind : s.kind;
    const [lo, hi] = SCORE_RANGE[kind];
    const pick = (bodyKey, fieldKey) => (b[bodyKey] !== undefined && b[bodyKey] !== '' ? b[bodyKey] : fields?.[fieldKey]);
    const overall = num(pick('overall', 'overall'), lo, hi);
    const L = num(pick('l', 'listening'), lo, hi), R = num(pick('r', 'reading'), lo, hi), W = num(pick('w', 'writing'), lo, hi), S = num(pick('s', 'speaking'), lo, hi);
    const lvl = String(pick('level', 'level') ?? '').trim().toUpperCase();
    const level = /^(A1|A2|B1|B2|C1|C2|[1-6])$/.test(lvl) ? lvl : null;
    const dt = String(pick('date', 'test_date') ?? '');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
    if (overall == null && !level) throw new HttpError(400, 'score_required');
    const source = fields && !b.edited ? 'ai' : 'admin';
    await db.tx(async (q) => {
      await q.run(SQL.insApproved, newId(9), s.profile_id, kind, overall, L, R, W, S, level, date, u.id, fields?.candidate_name || null, source, now(), s.source_note);
      await q.run("UPDATE cert_submissions SET status = 'approved', decided_at = ? WHERE id = ?", now(), id);
    });
    json(res, 200, { ok: true });
  });

  route('POST', /^\/api\/admin\/submissions\/([\w-]{6,40})\/reject$/, async (req, res, [id]) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    const b = await readJson(req);
    const r = await db.get("UPDATE cert_submissions SET status = 'rejected', reason = ?, decided_at = ? WHERE id = ? AND status = 'pending' RETURNING id", text(b.reason || '', 200) || null, now(), id);
    if (!r) throw new HttpError(404, 'not_found');
    json(res, 200, { ok: true });
  });

  // Admin only: list a profile's private certificate files, and open one.
  route('GET', /^\/api\/admin\/profiles\/([\w-]{6,40})\/files$/, async (req, res, [id]) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    json(res, 200, { files: (await db.all(SQL.uploadsOf, id)).map((u) => ({ id: u.id, mime: u.mime, size: u.size, read: u.fields ? JSON.parse(u.fields) : null })) });
  });
  route('GET', /^\/api\/admin\/uploads\/([\w-]{20,40})$/, async (req, res, [id]) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    const u = await db.get(SQL.upload, id);
    const buf = u && (await files.get(u.file));
    if (!buf) throw new HttpError(404, 'not_found');
    res.writeHead(200, { 'content-type': u.mime, 'content-length': buf.length, 'cache-control': 'no-store', 'content-disposition': 'inline' });
    res.end(buf);
  });

  // Files uploaded but never attached to a profile are removed after a day.
  setInterval(async () => { try { await removeFiles(await db.all(SQL.staleUploads, now() - 86_400_000)); } catch (e) { console.warn('cleanup', e.message); } }, 3600_000).unref();
}

