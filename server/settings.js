// Settings changed from the admin panel, stored in the meta table and cached in memory.
import { db } from './db.js';

const DEFAULTS = {
  // which automatic channel posts are on
  auto: { star: true, goal: true, lit: true, better: true, weekly: true },
  // Telegram user ids allowed to send "news <text>" to the bot
  tgAdmins: [],
};
let current = structuredClone(DEFAULTS);

export async function loadSettings() {
  const row = await db.get(`SELECT value FROM meta WHERE key = 'settings'`);
  if (row) try {
    const s = JSON.parse(row.value);
    current = { ...structuredClone(DEFAULTS), ...s, auto: { ...DEFAULTS.auto, ...(s.auto || {}) } };
  } catch {}
  return current;
}
export const settings = () => current;
export async function saveSettings(patch) {
  const next = { ...current };
  if (patch.auto && typeof patch.auto === 'object') for (const k of Object.keys(DEFAULTS.auto)) if (typeof patch.auto[k] === 'boolean') next.auto = { ...next.auto, [k]: patch.auto[k] };
  if (Array.isArray(patch.tgAdmins)) next.tgAdmins = [...new Set(patch.tgAdmins.map(String).filter((x) => /^\d{3,15}$/.test(x)))].slice(0, 20);
  await db.run(`INSERT INTO meta (key, value) VALUES ('settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, JSON.stringify(next));
  current = next;
  return current;
}
await loadSettings();
