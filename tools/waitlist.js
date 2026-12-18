// Prints the merch waitlist as CSV:   npm run waitlist > waitlist.csv
import fs from 'node:fs';
try {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const { db } = await import('../server/db.js');
const rows = await db.all('SELECT product, name, contact, size, created_at FROM waitlist ORDER BY product, created_at');
const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
console.log('product,name,contact,size,joined');
for (const r of rows) console.log([r.product, r.name, r.contact, r.size, new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ')].map(cell).join(','));
console.error(`${rows.length} people on the waitlist.`);
await db.end?.();
