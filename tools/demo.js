// Sample data so an empty site doesn't look dead while you build it.
// Every row is marked demo=1: shown with a "Namuna" / "sample" tag, ranked only among samples,
// and removed in one go.
//   npm run demo:add      add ~140 sample people
//   npm run demo:remove   delete every sample row (real users are never touched)
import fs from 'node:fs';

// load .env (DATABASE_URL) the same way the server does
try {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const { db } = await import('../server/db.js');
const bye = async (code) => { await db.end?.(); process.exit(code); };

const { addDemo, removeDemo } = await import('../server/demo.js');
const cmd = process.argv[2];
if (cmd === 'remove') console.log(`Removed ${await removeDemo(db)} sample people. Refresh the browser.`);
else if (cmd === 'add') {
  const n = await addDemo(db);
  console.log(n ? `Added ${n} sample people. They show a "Namuna" tag. Refresh the browser.` : 'Sample data is already there. Run "npm run demo:remove" first to start over.');
} else console.log('Usage: npm run demo:add | npm run demo:remove  (or use the admin panel: /admin → Namuna)');
await bye(0);
