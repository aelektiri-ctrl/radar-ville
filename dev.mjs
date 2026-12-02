// Serveur local : node dev.mjs  →  http://localhost:3000  (MOCK=1 pour simuler les APIs publiques hors connexion)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

if (process.env.MOCK) await import('./tests/mock-upstream.mjs');
const data = (await import('./api/data/[op].js')).default;
const act = (await import('./api/act/[op].js')).default;
const ai = (await import('./api/ai.js')).default;
const PUB = path.resolve('public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.query = Object.fromEntries(u.searchParams);
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  const m = u.pathname.match(/^\/api\/(data|act)\/([\w-]+)$/);
  try {
    if (m) { req.query.op = m[2]; return await (m[1] === 'data' ? data : act)(req, res); }
    if (u.pathname === '/api/ai') return await ai(req, res);
    const ic = u.pathname.match(/^\/icons\/(icon|maskable)-(\d+)\.png$/);
    if (ic) { req.query = { op: 'icon', s: ic[2], m: ic[1] === 'maskable' ? '1' : '0' }; return await data(req, res); }
    const f = path.resolve(PUB, u.pathname === '/' ? 'index.html' : u.pathname.slice(1));
    if (!f.startsWith(PUB)) return res.status(403).end();
    const b = await readFile(f); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(b);
  } catch (e) { res.statusCode = e.code === 'ENOENT' ? 404 : 500; res.end(e.message); }
}).listen(process.env.PORT || 3000, () => console.log(`Market Radar → http://localhost:${process.env.PORT || 3000}${process.env.MOCK ? ' (APIs simulées)' : ''}`));
