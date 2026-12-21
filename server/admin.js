// Admin panel API (/admin page). Every route needs  Authorization: Bearer ADMIN_TOKEN.
import fs from 'node:fs';
import { db } from './db.js';
import { HttpError, json, readJson, text, isAdmin, allow, ipOf, newId, sha } from './lib.js';
import { onlineCount, broadcast } from './live.js';
import { aiEnabled } from './scan.js';
import { DISTRICT, REGION, certText } from './scores.js';
import { settings, saveSettings } from './settings.js';
import { post, tg, onUpdate, telegramEnabled, CHAT, HOOK_SECRET, KINDS, SITE } from './telegram.js';
import { addDemo, removeDemo } from './demo.js';

const DAY = 86_400_000;
const VERSION = (() => { try { return fs.readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim(); } catch { return ''; } })();
const n = (row, k = 'n') => Number(row?.[k] || 0);
function guard(req) {
  if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
}

export function mountAdmin(route) {
  route('GET', /^\/api\/admin\/overview$/, async (req, res) => {
    guard(req);
    const t = Date.now();
    const [real, demo, goalOnly, certs, files, today, week, claps, wait, cPend, cOk, posts7, postsFail] = await Promise.all([
      db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 0'),
      db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 1'),
      db.get('SELECT COUNT(*) AS n FROM profiles p WHERE demo = 0 AND NOT EXISTS (SELECT 1 FROM certificates c WHERE c.profile_id = p.id AND c.goal = 0)'),
      db.get('SELECT COUNT(*) AS n FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE p.demo = 0 AND c.goal = 0'),
      db.get('SELECT COUNT(*) AS n FROM uploads WHERE profile_id IS NOT NULL'),
      db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 0 AND created_at >= ?', t - DAY),
      db.get('SELECT COUNT(*) AS n FROM profiles WHERE demo = 0 AND created_at >= ?', t - 7 * DAY),
      db.get('SELECT COUNT(*) AS n FROM claps'),
      db.get('SELECT COUNT(*) AS n FROM waitlist'),
      db.get(`SELECT COUNT(*) AS n FROM centres WHERE status = 'pending'`),
      db.get(`SELECT COUNT(*) AS n FROM centres WHERE status = 'approved'`),
      db.get('SELECT COUNT(*) AS n FROM channel_posts WHERE ok = 1 AND created_at >= ?', t - 7 * DAY),
      db.get('SELECT COUNT(*) AS n FROM channel_posts WHERE ok = 0 AND created_at >= ?', t - 7 * DAY),
    ]);
    // new real profiles per day, last 14 days (Tashkent days)
    const since = t - 14 * DAY;
    const rows = await db.all('SELECT created_at FROM profiles WHERE demo = 0 AND created_at >= ?', since);
    const days = [];
    for (let i = 13; i >= 0; i--) days.push({ day: new Date(t - i * DAY + 5 * 3600_000).toISOString().slice(0, 10), n: 0 });
    for (const r of rows) { const d = new Date(Number(r.created_at) + 5 * 3600_000).toISOString().slice(0, 10); const x = days.find((y) => y.day === d); if (x) x.n++; }
    const regions = (await db.all('SELECT region_id, COUNT(*) AS n FROM profiles WHERE demo = 0 GROUP BY region_id ORDER BY n DESC'))
      .map((r) => ({ region: r.region_id, name: REGION.get(r.region_id)?.name || r.region_id, n: Number(r.n) }));
    json(res, 200, {
      version: VERSION, online: onlineCount(), ai: aiEnabled(), telegram: telegramEnabled(), channel: CHAT,
      counts: { real: n(real), demo: n(demo), goalOnly: n(goalOnly), certificates: n(certs), files: n(files), today: n(today), week: n(week), claps: n(claps), waitlist: n(wait), centresPending: n(cPend), centresApproved: n(cOk), posts7: n(posts7), postsFailed7: n(postsFail) },
      days, regions,
    });
  });

  // Profiles table with search and filters, 50 per page.
  route('GET', /^\/api\/admin\/profiles$/, async (req, res, m, url) => {
    guard(req);
    const q = text(url.searchParams.get('q'), 60).toLowerCase();
    const region = REGION.has(url.searchParams.get('region')) ? url.searchParams.get('region') : '';
    const type = url.searchParams.get('type') || 'real';
    const page = Math.max(1, Math.min(1000, Number(url.searchParams.get('page')) || 1));
    const where = [], args = [];
    if (type === 'real') where.push('p.demo = 0');
    else if (type === 'demo') where.push('p.demo = 1');
    else if (type === 'goal') where.push('p.demo = 0 AND NOT EXISTS (SELECT 1 FROM certificates c WHERE c.profile_id = p.id AND c.goal = 0)');
    else if (type === 'files') where.push('EXISTS (SELECT 1 FROM uploads u WHERE u.profile_id = p.id)');
    if (region) { where.push('p.region_id = ?'); args.push(region); }
    if (q) { where.push(`(LOWER(p.name) LIKE ? OR LOWER(p.nickname) LIKE ? OR p.id = ?)`); args.push(`%${q}%`, `%${q}%`, q); }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = n(await db.get(`SELECT COUNT(*) AS n FROM profiles p ${W}`, ...args));
    const rows = await db.all(`SELECT p.id, p.name, p.nickname, p.region_id, p.district_id, p.demo, p.created_at, ce.name AS centre,
        (SELECT COUNT(*) FROM uploads u WHERE u.profile_id = p.id) AS files,
        (SELECT COUNT(*) FROM claps k WHERE k.profile_id = p.id) AS claps
      FROM profiles p LEFT JOIN centres ce ON ce.id = p.centre_id ${W} ORDER BY p.created_at DESC LIMIT 50 OFFSET ?`, ...args, (page - 1) * 50);
    const ids = rows.map((r) => r.id);
    const certs = ids.length ? await db.all(`SELECT profile_id, kind, overall, level, goal FROM certificates WHERE profile_id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
    json(res, 200, {
      total, page, pages: Math.max(1, Math.ceil(total / 50)),
      rows: rows.map((r) => ({
        id: r.id, name: r.name, nickname: r.nickname, region: r.region_id, district: r.district_id, place: DISTRICT.get(r.district_id)?.name || '',
        demo: !!r.demo, t: Number(r.created_at), centre: r.centre, files: Number(r.files), claps: Number(r.claps),
        certs: certs.filter((c) => c.profile_id === r.id).map((c) => (c.goal ? 'Maqsad: ' : '') + certText(c)),
      })),
    });
  });

  // One profile with everything, including the name read from the certificate (private).
  route('GET', /^\/api\/admin\/profiles\/([\w-]{6,40})$/, async (req, res, [id]) => {
    guard(req);
    const p = await db.get('SELECT id, name, nickname, platform, region_id, district_id, show_full, demo, created_at, updated_at, centre_id FROM profiles WHERE id = ?', id);
    if (!p) throw new HttpError(404, 'not_found');
    const certs = await db.all('SELECT kind, overall, listening, reading, writing, speaking, level, test_date, upload_id, private_name, source, goal, created_at FROM certificates WHERE profile_id = ? ORDER BY goal, created_at', id);
    const uploads = await db.all('SELECT id, mime, size, fields, created_at FROM uploads WHERE profile_id = ?', id);
    const centre = p.centre_id ? await db.get('SELECT id, name, region_id, status FROM centres WHERE id = ?', p.centre_id) : null;
    const claps = n(await db.get('SELECT COUNT(*) AS n FROM claps WHERE profile_id = ?', id));
    json(res, 200, {
      profile: { ...p, place: DISTRICT.get(p.district_id)?.name, regionName: REGION.get(p.region_id)?.name, demo: !!p.demo, claps, centre },
      certs: certs.map((c) => ({ ...c, goal: !!c.goal, text: certText(c) })),
      uploads: uploads.map((u) => ({ id: u.id, mime: u.mime, size: u.size, read: u.fields ? JSON.parse(u.fields) : null, t: Number(u.created_at) })),
    });
  });

  // New private edit link for a profile (owner lost the old one). Replaces the stored hash, so the old link stops working.
  route('POST', /^\/api\/admin\/profiles\/([\w-]{6,40})\/edit-link$/, async (req, res, [id]) => {
    guard(req);
    const p = await db.get('SELECT id FROM profiles WHERE id = ?', id);
    if (!p) throw new HttpError(404, 'not_found');
    const token = newId(24);
    await db.run('UPDATE profiles SET edit_hash = ?, updated_at = ? WHERE id = ?', sha('edit:' + token), Date.now(), id);
    json(res, 200, { link: `${SITE}/#edit=${id}.${token}` });
  });

  // Channel: status, settings, history; send news; connect the bot (webhook).
  route('GET', /^\/api\/admin\/channel$/, async (req, res) => {
    guard(req);
    const [me, chat, members, hook] = telegramEnabled()
      ? await Promise.all([tg('getMe'), tg('getChat', { chat_id: CHAT }), tg('getChatMemberCount', { chat_id: CHAT }), tg('getWebhookInfo')])
      : [{}, {}, {}, {}];
    const posts = await db.all('SELECT id, kind, text, ok, error, message_id, created_at FROM channel_posts ORDER BY created_at DESC LIMIT 100');
    json(res, 200, {
      enabled: telegramEnabled(), channel: CHAT, kinds: KINDS, settings: settings(),
      bot: me.ok ? { username: me.result.username, name: me.result.first_name } : null, botError: me.ok ? null : me.description || null,
      chat: chat.ok ? { title: chat.result.title, username: chat.result.username, members: members.ok ? members.result : null } : null, chatError: chat.ok ? null : chat.description || null,
      webhook: hook.ok ? { url: hook.result.url || '', pending: hook.result.pending_update_count || 0, lastError: hook.result.last_error_message || null } : null,
      posts: posts.map((p) => ({ ...p, ok: !!p.ok, created_at: Number(p.created_at), message_id: p.message_id ? Number(p.message_id) : null })),
    });
  });
  route('POST', /^\/api\/admin\/channel\/send$/, async (req, res) => {
    guard(req);
    if (!telegramEnabled()) throw new HttpError(400, 'telegram_off');
    const t = String((await readJson(req)).text || '').trim().slice(0, 4000);
    if (t.length < 2) throw new HttpError(400, 'empty');
    const r = await post(t, 'news');
    json(res, r.ok ? 200 : 502, r);
  });
  route('POST', /^\/api\/admin\/settings$/, async (req, res) => {
    guard(req);
    json(res, 200, { settings: await saveSettings(await readJson(req)) });
  });
  route('POST', /^\/api\/admin\/channel\/webhook$/, async (req, res) => {
    guard(req);
    if (!telegramEnabled()) throw new HttpError(400, 'telegram_off');
    const on = (await readJson(req)).on !== false;
    // The bot is reached at the address the admin is using right now (https on Render).
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const r = on
      ? await tg('setWebhook', { url: `https://${host}/api/telegram/hook`, secret_token: HOOK_SECRET, allowed_updates: ['message', 'edited_message'], drop_pending_updates: true })
      : await tg('deleteWebhook', { drop_pending_updates: true });
    json(res, r.ok ? 200 : 502, { ok: !!r.ok, error: r.ok ? null : r.description });
  });

  // Telegram calls this for every message to the bot. Checked with the secret set in setWebhook.
  route('POST', /^\/api\/telegram\/hook$/, async (req, res) => {
    if (!HOOK_SECRET || req.headers['x-telegram-bot-api-secret-token'] !== HOOK_SECRET) throw new HttpError(403, 'forbidden');
    const update = await readJson(req);
    json(res, 200, { ok: true });
    onUpdate(update).catch((e) => console.warn('bot:', e.message));
  });

  // Sample people.
  route('POST', /^\/api\/admin\/demo$/, async (req, res) => {
    guard(req);
    const action = (await readJson(req)).action;
    if (action === 'add') json(res, 200, { added: await addDemo(db) });
    else if (action === 'remove') json(res, 200, { removed: await removeDemo(db) });
    else throw new HttpError(400, 'bad_action');
    broadcast('reload', {});
  });

  // Waitlist with ids (for removing a row).
  route('DELETE', /^\/api\/admin\/waitlist\/([\w-]{6,20})$/, async (req, res, [id]) => {
    guard(req);
    await db.run('DELETE FROM waitlist WHERE id = ?', id);
    json(res, 200, { ok: true });
  });
}

// Slow down token guessing: 20 wrong admin attempts per IP per hour, then 429.
export function adminGate(req, path) {
  if (!path.startsWith('/api/admin/')) return;
  if (isAdmin(req)) return;
  if (!allow('adminfail:' + ipOf(req), 20, 3600_000)) throw new HttpError(429, 'slow_down');
}
