// Entry point: HTTP server (Node 22+). Serves the PWA and the JSON API.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { provider } from './scan.js';

// Minimal .env loader (KEY=value lines), so no dotenv package is needed.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}

const { db } = await import('./db.js');
const { HttpError, json, isAdmin } = await import('./lib.js');
const { stream, broadcast, onlineCount } = await import('./live.js');
const { mountProfiles } = await import('./profiles.js');
const { mountWaitlist } = await import('./waitlist.js');
const { mountCentres } = await import('./centres.js');
const { mountRating } = await import('./rating.js');
const { telegramEnabled } = await import('./telegram.js');
const { mountAdmin, adminGate } = await import('./admin.js');

const routes = [];
const route = (method, re, fn) => routes.push({ method, re, fn });

mountProfiles(route);
mountWaitlist(route);
mountCentres(route);
mountRating(route);
mountAdmin(route);
route('GET', /^\/api\/live$/, (req, res, m, url) => stream(req, res, url));
await import('./files.js'); // checks the Supabase Storage settings at start
route('GET', /^\/api\/health$/, async (req, res) => {
  let database = 'ok';
  try { await db.get('SELECT 1'); } catch { database = 'down'; }
  json(res, database === 'ok' ? 200 : 503, { ok: database === 'ok', database, online: onlineCount() });
});
route('GET', /^\/api\/admin\/check$/, (req, res) => json(res, 200, { admin: isAdmin(req) }));

const PUBLIC = path.join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(PUBLIC, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC)) return false;
  let stat; try { stat = fs.statSync(file); } catch { return false; }
  if (!stat.isFile()) return false;
  const ext = path.extname(file);
  const immutable = rel.startsWith('/data/') || rel.startsWith('/icons/') || rel.startsWith('/fonts/');
  res.writeHead(200, { ...SECURITY, ...(rel.startsWith('/admin') ? { 'x-robots-tag': 'noindex, nofollow' } : {}), 'content-type': TYPES[ext] || 'application/octet-stream', 'content-length': stat.size,
    'cache-control': ext === '.html' || rel === '/sw.js' ? 'no-cache' : immutable ? 'public, max-age=604800' : 'public, max-age=3600' });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(file).pipe(res);
  return true;
}

// PUBLIC_URL=https://getyulduz.uz -> visits on any other host (e.g. getyulduz.onrender.com) are sent there.
const SITE = (() => { try { return process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL) : null; } catch { return null; } })();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const host = String(req.headers.host || '').toLowerCase();
  if (SITE && host && host !== SITE.host && !host.startsWith('localhost') && !host.startsWith('127.') && url.pathname !== '/api/health' && url.pathname !== '/api/telegram/hook') {
    res.writeHead(301, { location: SITE.origin + req.url, 'cache-control': 'no-store' });
    return res.end();
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      adminGate(req, url.pathname);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (m) return await r.fn(req, res, m.slice(1), url);
      }
      throw new HttpError(404, 'not_found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method');
    if (serveStatic(req, res, url.pathname)) return;
    if (!path.extname(url.pathname) && serveStatic(req, res, url.pathname.replace(/\/$/, '') + '.html')) return; // /about -> about.html
    if (!path.extname(url.pathname)) return serveStatic(req, res, '/index.html'); // app routes
    res.writeHead(404, SECURITY); res.end('Not found');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { error: e.code || 'server_error' }, SECURITY); else res.end();
  }
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => console.log(`Running on http://localhost:${PORT}  (AI reading: ${provider() || 'off'}, admin: ${process.env.ADMIN_TOKEN ? 'on' : 'off'}, telegram: ${telegramEnabled() ? 'on' : 'off'}, data: Supabase)`));
