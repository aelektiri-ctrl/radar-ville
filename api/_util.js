// Utilitaires communs aux routes (les fichiers préfixés par _ ne deviennent pas des routes Vercel).
export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-master,x-ai-key,x-ai-provider,x-ai-model,x-gh-token,x-gh-repo,x-ft-id,x-ft-secret,x-firecrawl-key,x-stripe-key');
}

export function send(res, status, data, cacheSeconds = 0) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheSeconds > 0
    ? `public, max-age=300, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 7}, stale-if-error=${cacheSeconds * 30}`
    : 'no-store');
  res.status(status).end(JSON.stringify(data));
}

export function fail(res, e) {
  const status = Number(e?.status) || 500;
  send(res, status >= 400 && status < 600 ? status : 500, { ok: false, error: e?.message || 'Erreur inconnue', source: e?.source || null });
}

// Rôle master : si MASTER_PASSPHRASE est défini côté serveur, les actions sensibles exigent l'en-tête x-master.
export function isMaster(req) {
  const p = process.env.MASTER_PASSPHRASE;
  return !p || req.headers['x-master'] === p;
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return await new Promise((resolve) => {
    let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}

export async function pool(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = { ok: true, v: await fn(items[k], k) }; } catch (e) { out[k] = { ok: false, e: e.message }; } }
  }));
  return out;
}
