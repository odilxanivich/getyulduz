// Merch waitlist: people leave a name + Telegram or phone so they hear when sales open.
// Contacts are private: only the public count per product is ever returned.
import { db } from './db.js';
import { HttpError, json, newId, now, readJson, text, allow, ipOf, isAdmin } from './lib.js';

export const PRODUCTS = { hoodie: ['S', 'M', 'L', 'XL', 'XXL'], cap: [], case: [] };

// "@user", "user", "t.me/user" -> "@user";  "+998 90 123 45 67" -> "+998901234567"
export function cleanContact(v) {
  const s = text(v, 40).replace(/^(https?:\/\/)?(t\.me|telegram\.me)\//i, '').replace(/\s+/g, '');
  if (/^\+?\d{9,15}$/.test(s.replace(/[-()]/g, ''))) return s.replace(/[-()]/g, '');
  const u = s.replace(/^@/, '');
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(u) ? '@' + u : null;
}

export function mountWaitlist(route) {
  route('GET', /^\/api\/waitlist$/, async (req, res) => {
    const counts = Object.fromEntries(Object.keys(PRODUCTS).map((k) => [k, 0]));
    for (const r of await db.all('SELECT product, COUNT(*) AS n FROM waitlist GROUP BY product')) if (r.product in counts) counts[r.product] = Number(r.n);
    json(res, 200, { counts });
  });

  route('POST', /^\/api\/waitlist$/, async (req, res) => {
    if (!allow('wait:' + ipOf(req), 10, 3600_000)) throw new HttpError(429, 'slow_down');
    const b = await readJson(req);
    const product = String(b.product || '');
    if (!(product in PRODUCTS)) throw new HttpError(400, 'bad_product');
    const name = text(b.name, 40);
    if (name.length < 2) throw new HttpError(400, 'name_required');
    const contact = cleanContact(b.contact);
    if (!contact) throw new HttpError(400, 'bad_contact');
    const sizes = PRODUCTS[product];
    const size = sizes.length ? (sizes.includes(b.size) ? b.size : null) : null;
    if (sizes.length && !size) throw new HttpError(400, 'size_required');
    await db.run('INSERT INTO waitlist (id, product, name, contact, size, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT (product, contact) DO UPDATE SET name = excluded.name, size = excluded.size',
      newId(9), product, name, contact, size, now());
    json(res, 201, { ok: true });
  });

  route('GET', /^\/api\/admin\/waitlist$/, async (req, res) => {
    if (!isAdmin(req)) throw new HttpError(403, 'admin_only');
    json(res, 200, { waitlist: await db.all('SELECT id, product, name, contact, size, created_at FROM waitlist ORDER BY created_at DESC') });
  });
}
