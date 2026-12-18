// Profiles (stars on the map), their certificates, rankings, and the certificate upload/scan step.
import fs from 'node:fs';
import { db } from './db.js';
import { files } from './files.js';
import { HttpError, json, newId, sha, now, readBody, readJson, text, num, allow, ipOf, isAdmin } from './lib.js';
import { readCertificate, sniff, aiEnabled } from './scan.js';
import { broadcast } from './live.js';

const AREAS = JSON.parse(fs.readFileSync(new URL('../public/data/areas.json', import.meta.url), 'utf8'));
const DISTRICT = new Map(AREAS.districts.map((d) => [d.id, d]));
const KINDS = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK', 'OTHER'];
const CEFR_RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
const SCORE_RANGE = { IELTS: [0, 9], CEFR: [0, 100], TOEIC: [0, 990], TOPIK: [0, 300], OTHER: [0, 1000] };
const MAX_UPLOAD = 10 * 1024 * 1024;

// One comparable number per certificate, used for rankings.
function metric(c) {
  if (c.kind === 'CEFR') return CEFR_RANK[c.level] ? CEFR_RANK[c.level] * 1000 + (c.overall || 0) : c.overall;
  if (c.kind === 'TOPIK') return /^[1-6]$/.test(c.level || '') ? Number(c.level) * 1000 + (c.overall || 0) : c.overall;
  return c.overall;
}

const SQL = {
  all: 'SELECT id, name, nickname, platform, region_id, district_id, show_full, created_at, demo FROM profiles ORDER BY created_at DESC LIMIT 5000',
  one: 'SELECT * FROM profiles WHERE id = ?',
  certsOf: 'SELECT * FROM certificates WHERE profile_id = ? ORDER BY created_at',
  certsAll: 'SELECT c.profile_id, c.kind, c.overall, c.level, p.region_id FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE p.demo = ?',
  allCertSummary: 'SELECT profile_id, kind, overall, level FROM certificates',
  insProfile: 'INSERT INTO profiles (id,name,nickname,platform,region_id,district_id,show_full,edit_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
  updProfile: 'UPDATE profiles SET name=?, nickname=?, platform=?, region_id=?, district_id=?, show_full=?, updated_at=? WHERE id=?',
  delProfile: 'DELETE FROM profiles WHERE id = ?',
  delCerts: 'DELETE FROM certificates WHERE profile_id = ?',
  insCert: 'INSERT INTO certificates (id,profile_id,kind,overall,listening,reading,writing,speaking,level,test_date,upload_id,private_name,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  upload: 'SELECT * FROM uploads WHERE id = ?',
  insUpload: 'INSERT INTO uploads (id,file,mime,size,fields,created_at) VALUES (?,?,?,?,?,?)',
  claimUpload: 'UPDATE uploads SET profile_id = ? WHERE id = ? AND (profile_id IS NULL OR profile_id = ?)',
  uploadsOf: 'SELECT * FROM uploads WHERE profile_id = ?',
  staleUploads: 'SELECT * FROM uploads WHERE profile_id IS NULL AND created_at < ?',
  delUpload: 'DELETE FROM uploads WHERE id = ?',
};

function publicCert(c) {
  return { id: c.id, kind: c.kind, overall: c.overall, l: c.listening, r: c.reading, w: c.writing, s: c.speaking, level: c.level, date: c.test_date, file: !!c.upload_id, ai: c.source === 'ai' };
}
function publicProfile(p, certs) {
  return { id: p.id, name: p.name, nickname: p.nickname, platform: p.platform, region: p.region_id, district: p.district_id, full: !!p.show_full, t: p.created_at, demo: !!p.demo, certs: certs.map(publicCert) };
}

// "You are #3 of 20 in your region / #41 of 380 in the country" for each certificate kind.
async function rankings(p, certs) {
  const all = await db.all(SQL.certsAll, p.demo ? 1 : 0); // sample profiles are ranked only among samples
  const out = [];
  for (const kind of [...new Set(certs.map((c) => c.kind))]) {
    const mine = Math.max(...certs.filter((c) => c.kind === kind).map((c) => metric(c) ?? -1));
    if (mine < 0) continue;
    const best = new Map(); // profile -> [metric, region]
    for (const c of all) if (c.kind === kind) {
      const m = metric(c); if (m == null) continue;
      const cur = best.get(c.profile_id);
      if (!cur || m > cur[0]) best.set(c.profile_id, [m, c.region_id]);
    }
    const vals = [...best.values()];
    const inRegion = vals.filter((v) => v[1] === p.region_id);
    out.push({
      kind,
      region: { rank: 1 + inRegion.filter((v) => v[0] > mine).length, of: inRegion.length },
      country: { rank: 1 + vals.filter((v) => v[0] > mine).length, of: vals.length },
    });
  }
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
  const certs = (Array.isArray(b.certificates) ? b.certificates : []).slice(0, 6).map((c) => {
    const kind = KINDS.includes(c?.kind) ? c.kind : 'OTHER';
    const [lo, hi] = SCORE_RANGE[kind];
    const level = text(c.level, 4).toUpperCase();
    return {
      kind,
      overall: num(c.overall, lo, hi), listening: num(c.l, lo, hi), reading: num(c.r, lo, hi), writing: num(c.w, lo, hi), speaking: num(c.s, lo, hi),
      level: /^(A1|A2|B1|B2|C1|C2|[1-6])$/.test(level) ? level : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(c.date || '') ? c.date : null,
      upload: typeof c.upload === 'string' ? c.upload.slice(0, 40) : null,
      keep: typeof c.id === 'string' ? c.id.slice(0, 20) : null,
    };
  }).filter((c) => c.overall != null || c.level);
  return { name, nickname, platform, region: d.r, district: d.id, full: b.full === false ? 0 : 1, certs };
}

async function saveCerts(t, profileId, certs) {
  const old = new Map((await t.all(SQL.certsOf, profileId)).map((c) => [c.id, c]));
  await t.run(SQL.delCerts, profileId);
  for (const c of certs) {
    let upload = null, privateName = null, source = 'manual';
    const prev = c.keep && old.get(c.keep);
    if (prev) { // an existing certificate kept while editing: keep its private file link
      upload = prev.upload_id; privateName = prev.private_name;
      source = prev.source === 'ai' && prev.kind === c.kind && prev.overall === c.overall ? 'ai' : 'manual';
    }
    if (c.upload) {
      const u = await t.get(SQL.upload, c.upload);
      if (u && (!u.profile_id || u.profile_id === profileId)) {
        await t.run(SQL.claimUpload, profileId, u.id, profileId);
        upload = u.id;
        const f = u.fields ? JSON.parse(u.fields) : null;
        if (f) {
          privateName = f.candidate_name || null;
          if (f.kind === c.kind && f.overall === c.overall) source = 'ai';
        }
      }
    }
    await t.run(SQL.insCert, newId(9), profileId, c.kind, c.overall, c.listening, c.reading, c.writing, c.speaking, c.level, c.date, upload, privateName, source, now());
  }
}

async function removeFiles(rows) {
  for (const u of rows) { await files.remove(u.file); await db.run(SQL.delUpload, u.id); }
}

function authorize(req, p) {
  if (isAdmin(req)) return;
  const tok = String(req.headers['x-edit-token'] || '');
  if (!tok || sha('edit:' + tok) !== p.edit_hash) throw new HttpError(403, 'not_yours');
}
const summary = (pub) => pub.certs.map(({ kind, overall, level }) => ({ kind, overall, level }));

export function mountProfiles(route) {
  // Every star on the map, with a short certificate summary.
  route('GET', /^\/api\/profiles$/, async (req, res) => {
    const certs = new Map();
    for (const c of await db.all(SQL.allCertSummary)) {
      if (!certs.has(c.profile_id)) certs.set(c.profile_id, []);
      certs.get(c.profile_id).push({ kind: c.kind, overall: c.overall, level: c.level });
    }
    json(res, 200, { ai: aiEnabled(), profiles: (await db.all(SQL.all)).map((p) => ({
      id: p.id, name: p.name, nickname: p.nickname, district: p.district_id, region: p.region_id, t: p.created_at, demo: !!p.demo, certs: certs.get(p.id) || [],
    })) });
  });

  // Leaderboard: best result per person for one test, in the whole country, a region or a district.
  // Real people only; if there are none yet, sample people are shown and flagged.
  route('GET', /^\/api\/rating$/, async (req, res, m, url) => {
    const kind = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'IELTS';
    const district = DISTRICT.has(url.searchParams.get('district')) ? url.searchParams.get('district') : null;
    const region = district ? DISTRICT.get(district).r : (AREAS.regions.some((r) => r.id === url.searchParams.get('region')) ? url.searchParams.get('region') : null);
    const where = district ? 'AND p.district_id = ?' : region ? 'AND p.region_id = ?' : '';
    const load = (demo) => db.all(`SELECT p.id, p.name, p.nickname, p.region_id, p.district_id, p.demo, c.overall, c.level, c.listening, c.reading, c.writing, c.speaking
      FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE c.kind = ? AND p.demo = ? ${where}`, kind, demo, ...(district ? [district] : region ? [region] : []));
    let rows = await load(0), sample = false;
    if (!rows.length) { rows = await load(1); sample = rows.length > 0; }
    const best = new Map();
    for (const r of rows) {
      const v = metric({ kind, overall: r.overall, level: r.level });
      if (v == null) continue;
      const cur = best.get(r.id);
      if (!cur || v > cur.v) best.set(r.id, { ...r, v });
    }
    const list = [...best.values()].sort((a, b) => b.v - a.v || a.name.localeCompare(b.name));
    let rank = 0, prev = null;
    const out = list.slice(0, 200).map((r, i) => {
      if (r.v !== prev) { rank = i + 1; prev = r.v; } // equal scores share a place
      return { rank, id: r.id, name: r.name, nickname: r.nickname, region: r.region_id, district: r.district_id, overall: r.overall, level: r.level, l: r.listening, r: r.reading, w: r.writing, s: r.speaking };
    });
    json(res, 200, { kind, region, district, sample, total: list.length, rows: out });
  });

  route('GET', /^\/api\/stats$/, async (req, res) => {
    const s = await db.get('SELECT COUNT(*) AS stars, COUNT(DISTINCT region_id) AS regions FROM profiles WHERE demo = 0');
    const c = await db.get('SELECT COUNT(*) AS n FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE p.demo = 0');
    json(res, 200, { stars: Number(s.stars), certificates: Number(c.n), regionsWithStars: Number(s.regions), regions: 14, districts: DISTRICT.size });
  });

  route('GET', /^\/api\/profiles\/([\w-]{6,40})$/, async (req, res, [id]) => {
    const p = await db.get(SQL.one, id);
    if (!p) throw new HttpError(404, 'not_found');
    const certs = await db.all(SQL.certsOf, id);
    json(res, 200, { profile: publicProfile(p, certs), stats: await rankings(p, certs) });
  });

  route('POST', /^\/api\/profiles$/, async (req, res) => {
    if (!allow('create:' + ipOf(req), 6, 3600_000)) throw new HttpError(429, 'slow_down');
    const b = parseProfile(await readJson(req));
    const id = newId(9), token = newId(24), t = now();
    await db.tx(async (q) => {
      await q.run(SQL.insProfile, id, b.name, b.nickname, b.platform, b.region, b.district, b.full, sha('edit:' + token), t, t);
      await saveCerts(q, id, b.certs);
    });
    const pub = publicProfile(await db.get(SQL.one, id), await db.all(SQL.certsOf, id));
    broadcast('star', { id, name: pub.name, nickname: pub.nickname, district: pub.district, region: pub.region, t, certs: summary(pub) });
    json(res, 201, { id, token, profile: pub });
  });

  route('PUT', /^\/api\/profiles\/([\w-]{6,40})$/, async (req, res, [id]) => {
    const p = await db.get(SQL.one, id);
    if (!p) throw new HttpError(404, 'not_found');
    authorize(req, p);
    const b = parseProfile(await readJson(req));
    await db.tx(async (q) => {
      await q.run(SQL.updProfile, b.name, b.nickname, b.platform, b.region, b.district, b.full, now(), id);
      await saveCerts(q, id, b.certs);
    });
    const pub = publicProfile(await db.get(SQL.one, id), await db.all(SQL.certsOf, id));
    broadcast('star-update', { id, name: pub.name, nickname: pub.nickname, district: pub.district, region: pub.region, certs: summary(pub) });
    json(res, 200, { profile: pub });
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
