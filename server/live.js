// Live updates over Server-Sent Events: who is online, new stars, new reviews.
import { ipOf } from './lib.js';

const clients = new Set();
const perIp = new Map();
const MAX_PER_IP = 6;

export function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
export const onlineCount = () => clients.size;

export function stream(req, res) {
  const ip = ipOf(req);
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
  broadcast('online', { n: clients.size });
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
    const left = (perIp.get(ip) || 1) - 1;
    left ? perIp.set(ip, left) : perIp.delete(ip);
    broadcast('online', { n: clients.size });
  });
}
