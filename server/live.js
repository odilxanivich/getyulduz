// Live updates over Server-Sent Events: who is online, new stars, new reviews.
import { ipOf } from './lib.js';

const clients = new Set();
const perIp = new Map();
const devices = new Map(); // browser id -> open tabs. "Online" counts browsers, not tabs.
const MAX_PER_IP = 12;

export function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
export const onlineCount = () => devices.size;

export function stream(req, res, url) {
  const ip = ipOf(req);
  const d = url?.searchParams.get('d') || '';
  const dev = /^[\w-]{8,40}$/.test(d) ? d : 'ip:' + ip; // per-browser id from localStorage
  const before = devices.size;
  const n = perIp.get(ip) || 0;
  if (n >= MAX_PER_IP) { res.writeHead(429); return res.end(); }
  perIp.set(ip, n + 1);
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 5000\n\n');
  clients.add(res);
  devices.set(dev, (devices.get(dev) || 0) + 1);
  if (devices.size !== before) broadcast('online', { n: devices.size }); else res.write(`event: online\ndata: ${JSON.stringify({ n: devices.size })}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
    const left = (perIp.get(ip) || 1) - 1;
    left ? perIp.set(ip, left) : perIp.delete(ip);
    const tabs = (devices.get(dev) || 1) - 1;
    if (tabs) devices.set(dev, tabs); else { devices.delete(dev); broadcast('online', { n: devices.size }); }
  });
}
