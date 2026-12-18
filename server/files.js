// Private certificate files, kept in a private Supabase Storage bucket (created automatically).
const URL_ = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SECRET_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'certificates';

if (!URL_ || !KEY) {
  console.error('\nSUPABASE_URL and SUPABASE_SECRET_KEY must be set (see README).\n');
  process.exit(1);
}

// The same secret goes in both headers; Supabase accepts that for sb_secret_ keys.
const headers = (extra = {}) => ({ apikey: KEY, authorization: `Bearer ${KEY}`, ...extra });
const obj = (name) => `${URL_}/storage/v1/object/${BUCKET}/${encodeURIComponent(name)}`;

let ready = null;
const ensureBucket = () => (ready ||= fetch(`${URL_}/storage/v1/bucket`, {
  method: 'POST', headers: headers({ 'content-type': 'application/json' }),
  body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
}).then(async (r) => {
  if (!r.ok && r.status !== 409 && !/already exists/i.test(await r.text())) { ready = null; throw new Error('Supabase bucket: ' + r.status); }
}));

export const files = {
  async put(name, buf, mime) {
    await ensureBucket();
    const r = await fetch(obj(name), { method: 'POST', headers: headers({ 'content-type': mime, 'x-upsert': 'true' }), body: buf });
    if (!r.ok) throw new Error('Supabase upload: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  },
  async get(name) {
    const r = await fetch(obj(name), { headers: headers() });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  },
  async remove(name) {
    await fetch(obj(name), { method: 'DELETE', headers: headers() }).catch(() => {});
  },
};
