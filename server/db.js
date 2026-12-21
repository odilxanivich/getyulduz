// Database: Supabase Postgres (DATABASE_URL = the Session pooler connection string).
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, nickname TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '',
    region_id TEXT NOT NULL, district_id TEXT NOT NULL, show_full INTEGER NOT NULL DEFAULT 1, edit_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, demo INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS profiles_district ON profiles(district_id)`,
  `CREATE INDEX IF NOT EXISTS profiles_region ON profiles(region_id)`,
  // Uploaded certificate files (the bytes live in the private Storage bucket). Never public.
  `CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY, file TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, fields TEXT,
    profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL, created_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS certificates (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, kind TEXT NOT NULL,
    overall DOUBLE PRECISION, listening DOUBLE PRECISION, reading DOUBLE PRECISION, writing DOUBLE PRECISION, speaking DOUBLE PRECISION,
    level TEXT, test_date TEXT, upload_id TEXT REFERENCES uploads(id) ON DELETE SET NULL, private_name TEXT,
    source TEXT NOT NULL DEFAULT 'manual', created_at BIGINT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS certs_profile ON certificates(profile_id)`,
  `CREATE INDEX IF NOT EXISTS certs_kind ON certificates(kind)`,
  `CREATE TABLE IF NOT EXISTS waitlist (
    id TEXT PRIMARY KEY, product TEXT NOT NULL, name TEXT NOT NULL, contact TEXT NOT NULL,
    size TEXT, created_at BIGINT NOT NULL, UNIQUE (product, contact))`,
  `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS demo INTEGER NOT NULL DEFAULT 0`,
  // Learning centres: a shared list. New names wait as 'pending' until an admin approves or merges them.
  // `key` is the name with filler words removed ("Registan LC" = "Registan oʻquv markazi" = "registan");
  // the same key in another region is a different branch.
  `CREATE TABLE IF NOT EXISTS centres (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL, region_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', created_at BIGINT NOT NULL, UNIQUE (key, region_id))`,
  `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS centre_id TEXT REFERENCES centres(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS profiles_centre ON profiles(centre_id)`,
  // goal = 1: a target the person is preparing for (dim star), not a result.
  `ALTER TABLE certificates ADD COLUMN IF NOT EXISTS goal INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS certs_created ON certificates(created_at)`,
  // One clap per browser per profile.
  `CREATE TABLE IF NOT EXISTS claps (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, device TEXT NOT NULL,
    created_at BIGINT NOT NULL, PRIMARY KEY (profile_id, device))`,
  // Telegram account that owns a profile (set by the one-time link from the site). Used for /tahrir recovery.
  `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS owner_tg TEXT`,
  // One-time codes that link a profile to a Telegram account. Only hashes are stored; codes expire after 30 minutes.
  `CREATE TABLE IF NOT EXISTS tg_links (
    code_hash TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, created_at BIGINT NOT NULL)`,
  // Certificate columns: approved (verified) rows come only from an admin decision on an uploaded file.
  `ALTER TABLE certificates ADD COLUMN IF NOT EXISTS verified INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE certificates ADD COLUMN IF NOT EXISTS source_note TEXT`,
  // Uploaded certificates waiting for an admin decision. Nothing here is public until approved.
  `CREATE TABLE IF NOT EXISTS cert_submissions (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, upload_id TEXT NOT NULL,
    kind TEXT NOT NULL, fields TEXT, source_note TEXT, status TEXT NOT NULL DEFAULT 'pending', reason TEXT,
    created_at BIGINT NOT NULL, decided_at BIGINT)`,
  `CREATE INDEX IF NOT EXISTS subs_status ON cert_submissions(status, created_at)`,
  // Migration (runs safely on every start): unverified real certificates go back to the review queue.
  // Ones without a file are kept as 'legacy' (not shown). Sample profiles are left alone.
  `INSERT INTO cert_submissions (id, profile_id, upload_id, kind, fields, source_note, status, created_at)
    SELECT c.id, c.profile_id, COALESCE(c.upload_id, ''), c.kind, NULL, NULL, CASE WHEN c.upload_id IS NULL THEN 'legacy' ELSE 'pending' END, c.created_at
    FROM certificates c JOIN profiles p ON p.id = c.profile_id WHERE c.goal = 0 AND c.verified = 0 AND p.demo = 0
    ON CONFLICT (id) DO NOTHING`,
  `DELETE FROM certificates WHERE goal = 0 AND verified = 0 AND profile_id IN (SELECT id FROM profiles WHERE demo = 0)
    AND id IN (SELECT id FROM cert_submissions)`,
  // Small key/value store (e.g. which week's "Hafta yulduzlari" was already posted).
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  // Everything sent to the Telegram channel (automatic posts and news from the admin), newest first in the panel.
  `CREATE TABLE IF NOT EXISTS channel_posts (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0,
    error TEXT, message_id BIGINT, created_at BIGINT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS channel_posts_created ON channel_posts(created_at)`,
  // Supabase also exposes tables through its public Data API. Row-level security with no policies closes that;
  // this server connects as the table owner, which is not affected.
  ...['profiles', 'uploads', 'certificates', 'waitlist', 'centres', 'claps', 'meta', 'channel_posts', 'tg_links', 'cert_submissions'].map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`),
];

const URL_ = process.env.DATABASE_URL;
if (!URL_) {
  console.error('\nDATABASE_URL is not set. Put your Supabase Session pooler connection string in .env (see README).\n');
  process.exit(1);
}

const { default: pg } = await import('pg');
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // BIGINT/COUNT -> number
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(URL_); // only for local tests
const pool = new pg.Pool({ connectionString: URL_, max: Number(process.env.DB_POOL_MAX) || 5, ssl: local ? false : { rejectUnauthorized: false } });
pool.on('error', (e) => console.warn('db:', e.message));

const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => '$' + ++i); };
const wrap = (c) => ({
  all: async (sql, ...p) => (await c.query(toPg(sql), p)).rows,
  get: async (sql, ...p) => (await c.query(toPg(sql), p)).rows[0],
  run: async (sql, ...p) => { await c.query(toPg(sql), p); },
});

export const db = {
  ...wrap(pool),
  async tx(fn) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const r = await fn(wrap(c)); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  },
  end: () => pool.end(),
};

try {
  for (const s of SCHEMA) await pool.query(s);
} catch (e) {
  console.error('\nCould not reach the database: ' + e.message + '\nCheck DATABASE_URL (Session pooler string, password filled in).\n');
  process.exit(1);
}
