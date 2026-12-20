// Telegram: posts to the channel (default @getyulduz) and the bot's own commands.
// The bot must be an admin of the channel with "Post messages".
// TELEGRAM_BOT_TOKEN empty -> nothing is sent (the app works the same).
import crypto from 'node:crypto';
import { db } from './db.js';
import { newId, now, sha } from './lib.js';
import { settings } from './settings.js';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
export const CHAT = process.env.TELEGRAM_CHAT_ID || '@getyulduz';
const API = (process.env.TELEGRAM_API || 'https://api.telegram.org').replace(/\/+$/, '');
export const SITE = (process.env.PUBLIC_URL || 'https://getyulduz.uz').replace(/\/+$/, '');
// Secret Telegram sends back with every webhook call, so nobody else can post to /api/telegram/hook.
export const HOOK_SECRET = TOKEN ? crypto.createHash('sha256').update('hook:' + TOKEN).digest('hex').slice(0, 40) : '';
export const KINDS = { star: 'Yangi yulduz', goal: 'Yangi maqsad', lit: 'Yulduz yondi', better: 'Yangi natija', weekly: 'Hafta yulduzlari', news: 'Yangilik' };

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
// "2027-03-15" -> "15-mart 2027"
export function uzDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}

export const telegramEnabled = () => !!TOKEN;

// Raw Bot API call. Returns Telegram's JSON ({ ok, result | description }).
export async function tg(method, body = {}) {
  if (!TOKEN) return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not set' };
  try {
    const r = await fetch(`${API}/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ ok: false, description: 'HTTP ' + r.status }));
    if (r.status === 429) j.retry = ((j.parameters && j.parameters.retry_after) || 5) * 1000;
    return j;
  } catch (e) { return { ok: false, description: e.message }; }
}

const queue = [];
let busy = false, sentThisHour = 0, hourStart = Date.now();
const MAX_PER_HOUR = 80; // protects the channel if something floods (news from the admin is not limited)

// Queue a channel post. kind: star | goal | lit | better | weekly | news.
// Automatic kinds respect the on/off switches in the admin panel. Resolves with { ok, message_id, error }.
export function post(text, kind = 'news') {
  if (!TOKEN || !text) return Promise.resolve({ ok: false, error: 'telegram_off' });
  if (kind !== 'news' && settings().auto[kind] === false) return Promise.resolve({ ok: false, error: 'switched_off' });
  if (queue.length > 200) return Promise.resolve({ ok: false, error: 'queue_full' });
  return new Promise((done) => { queue.push({ text: String(text).slice(0, 4000), kind, done }); pump(); });
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      if (Date.now() - hourStart > 3600_000) { hourStart = Date.now(); sentThisHour = 0; }
      const job = queue[0];
      if (job.kind !== 'news' && sentThisHour >= MAX_PER_HOUR) { queue.shift(); await log(job, { ok: false, error: 'hourly_limit' }); continue; }
      const j = await tg('sendMessage', { chat_id: CHAT, text: job.text, disable_web_page_preview: true });
      if (j.retry) { await sleep(j.retry); continue; } // try the same post again
      queue.shift(); sentThisHour++;
      const res = j.ok ? { ok: true, message_id: j.result.message_id } : { ok: false, error: j.description || 'error' };
      if (!j.ok) console.warn('telegram:', res.error);
      await log(job, res);
      await sleep(1200);
    }
  } finally { busy = false; }
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function log(job, res) {
  try {
    await db.run('INSERT INTO channel_posts (id, kind, text, ok, error, message_id, created_at) VALUES (?,?,?,?,?,?,?)',
      newId(9), job.kind, job.text, res.ok ? 1 : 0, res.error || null, res.message_id || null, now());
  } catch (e) { console.warn('channel log:', e.message); }
  job.done(res);
}

// Messages the bot receives (via webhook). Admins listed in the panel can send "news <text>".
let botName = '';
// The bot's @username, used to build the t.me link. Cached after the first call.
export async function botUsername() {
  if (!botName) { const r = await tg('getMe'); if (r.ok) botName = r.result.username || ''; }
  return botName;
}

// Turn a one-time code from the site into an owner link: /start l_<code>
async function linkProfile(from, code, say) {
  const h = sha('tglink:' + code);
  const row = await db.get('SELECT l.profile_id, l.created_at, p.name FROM tg_links l JOIN profiles p ON p.id = l.profile_id WHERE l.code_hash = ?', h);
  await db.run('DELETE FROM tg_links WHERE code_hash = ?', h);
  if (!row || now() - Number(row.created_at) > 30 * 60_000) return say('Havola eskirgan yoki notoʻgʻri. Saytda profilingizdan yangi havola oling.');
  await db.run('UPDATE profiles SET owner_tg = ? WHERE id = ?', from, row.profile_id);
  return say(`✅ “${row.name}” profili shu Telegram hisobingizga bogʻlandi.\n\nSaytga kira olmasangiz, shu botga /tahrir deb yozing — yangi tahrir havolasi yuboriladi.`);
}

// /tahrir: send a fresh edit link for the profiles this Telegram account owns. Old links stop working.
async function recoverLinks(from, say) {
  const rows = await db.all('SELECT id, name FROM profiles WHERE owner_tg = ? LIMIT 5', from);
  if (!rows.length) return say('Bu Telegram hisobiga bogʻlangan profil topilmadi. Avval saytda profilingizdan “Telegramga bogʻlash” tugmasini bosing.');
  const last = await db.get("SELECT value FROM meta WHERE key = ?", 'tahrir:' + from);
  if (last && now() - Number(last.value) < 10 * 60_000) return say('Bir oz kutib, qayta urinib koʻring (10 daqiqada bir marta).');
  await db.run(`INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, 'tahrir:' + from, String(now()));
  for (const r of rows) {
    const token = newId(24);
    await db.run('UPDATE profiles SET edit_hash = ?, updated_at = ? WHERE id = ?', sha('edit:' + token), now(), r.id);
    await say(`“${r.name}” — yangi tahrir havolasi:\n${SITE}/#edit=${r.id}.${token}\n\nBu havolani hech kimga bermang. Eski havola endi ishlamaydi.`);
  }
}

export async function onUpdate(update) {
  const m = update.message || update.edited_message;
  if (!m || !m.text || !m.from) return;
  const chat = m.chat.id, from = String(m.from.id), text = m.text.trim();
  const isAdmin = settings().tgAdmins.includes(from);
  const say = (t) => tg('sendMessage', { chat_id: chat, text: t, disable_web_page_preview: true });
  if (m.chat.type === 'private') {
    const link = text.match(/^\/start\s+l_([\w-]{8,64})$/);
    if (link) return linkProfile(from, link[1], say);
    if (/^\/tahrir\b/i.test(text)) return recoverLinks(from, say);
  }
  if (/^\/(start|id|help)\b/i.test(text)) {
    return say(isAdmin
      ? `Salom! Siz getYulduz adminisiz.\n\nKanalga yangilik yuborish:\nnews Matn…\n\n(yoki /news Matn…) — ${CHAT} kanaliga darhol joylanadi.`
      : `Salom! Bu getYulduz boti.\nSaytga oʻting: ${SITE}\nProfilingizga kira olmasangiz: /tahrir\n\nSizning Telegram ID: ${from}\n(Admin boʻlish uchun bu raqamni admin paneldagi “Kanal” boʻlimiga qoʻshing.)`);
  }
  const news = text.match(/^\/?news(?:@\w+)?\s+([\s\S]+)$/i);
  if (news) {
    if (!isAdmin) return say(`Ruxsat yoʻq. Sizning ID: ${from} — uni admin panelga qoʻshing.`);
    const r = await post(news[1].trim(), 'news');
    return say(r.ok ? `✅ ${CHAT} kanaliga yuborildi.` : `❌ Yuborilmadi: ${r.error}`);
  }
  if (isAdmin) return say('Kanalga yuborish uchun: news Matn…');
}
