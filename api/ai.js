// Proxy IA en streaming (BYOK). La clé vient de l'en-tête x-ai-key (ta clé, jamais stockée côté serveur)
// ou, pour le rôle master, des variables d'environnement. Sortie : texte brut diffusé au fil de l'eau.
import { cors, readBody, isMaster } from './_util.js';

const PROVIDERS = {
  anthropic: { env: 'ANTHROPIC_API_KEY', model: 'claude-sonnet-5-5' },
  openai: { env: 'OPENAI_API_KEY', model: 'gpt-4o-mini', url: 'https://api.openai.com/v1/chat/completions' },
  mistral: { env: 'MISTRAL_API_KEY', model: 'mistral-small-latest', url: 'https://api.mistral.ai/v1/chat/completions' },
};

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST attendu' });
  const body = await readBody(req);
  const provider = PROVIDERS[req.headers['x-ai-provider']] ? req.headers['x-ai-provider'] : 'anthropic';
  const P = PROVIDERS[provider];
  let key = req.headers['x-ai-key'];
  if (!key && isMaster(req)) key = process.env[P.env];
  if (!key) return res.status(412).json({ ok: false, error: 'Aucune clé IA : ajoute ta clé dans Réglages → Coffre.' });
  const model = req.headers['x-ai-model'] || P.model;
  const system = String(body.system || 'Tu es un expert du commerce de proximité et de la création d\'entreprise en France. Réponds en français, concret et actionnable.');
  const prompt = String(body.prompt || '').slice(0, 20000);
  const maxTokens = Math.min(Number(body.maxTokens) || 1500, 4000);

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55000);
  req.on('close', () => ctrl.abort());
  try {
    const up = provider === 'anthropic'
      ? await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, stream: true, messages: [{ role: 'user', content: prompt }] }),
      })
      : await fetch(P.url, {
        method: 'POST', signal: ctrl.signal,
        headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
      });
    if (!up.ok) {
      const txt = (await up.text()).slice(0, 400);
      clearTimeout(t);
      return res.status(up.status === 401 ? 401 : 502).json({ ok: false, error: `${provider} : HTTP ${up.status} ${txt}` });
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.status(200);
    const reader = up.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (!d || d === '[DONE]') continue;
        try {
          const j = JSON.parse(d);
          const piece = provider === 'anthropic' ? (j.type === 'content_block_delta' ? j.delta?.text : '') : j.choices?.[0]?.delta?.content;
          if (piece) res.write(piece);
        } catch { /* ligne SSE partielle : ignorée */ }
      }
    }
    clearTimeout(t);
    res.end();
  } catch (e) {
    clearTimeout(t);
    if (!res.headersSent) res.status(504).json({ ok: false, error: `IA : ${e.name === 'AbortError' ? 'délai dépassé' : e.message}` });
    else res.end('\n[interrompu]');
  }
}
