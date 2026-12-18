// Posts to the Telegram channel (default @getyulduz). The bot must be an admin of the channel.
// TELEGRAM_BOT_TOKEN empty -> nothing is sent (the app works the same).
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT = process.env.TELEGRAM_CHAT_ID || '@getyulduz';
export const SITE = (process.env.PUBLIC_URL || 'https://getyulduz.uz').replace(/\/+$/, '');

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
// "2027-03-15" -> "15-mart 2027"
export function uzDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}

const queue = [];
let busy = false, sentThisHour = 0, hourStart = Date.now();
const MAX_PER_HOUR = 80; // protects the channel if something floods

export const telegramEnabled = () => !!TOKEN;

export function post(text) {
  if (!TOKEN || !text) return;
  if (queue.length > 200) return;
  queue.push(String(text).slice(0, 4000));
  pump();
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      if (Date.now() - hourStart > 3600_000) { hourStart = Date.now(); sentThisHour = 0; }
      if (sentThisHour >= MAX_PER_HOUR) { queue.length = 0; break; }
      const text = queue[0];
      let wait = 1500;
      try {
        const r = await fetch(`${process.env.TELEGRAM_API || 'https://api.telegram.org'}/bot${TOKEN}/sendMessage`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: CHAT, text, disable_web_page_preview: true }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.status === 429) wait = ((j.parameters && j.parameters.retry_after) || 5) * 1000;
        else {
          queue.shift(); sentThisHour++;
          if (!j.ok) console.warn('telegram:', r.status, j.description || '');
        }
      } catch (e) { console.warn('telegram:', e.message); queue.shift(); }
      await new Promise((ok) => setTimeout(ok, wait));
    }
  } finally { busy = false; }
}
