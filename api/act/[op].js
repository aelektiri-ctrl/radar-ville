// Actions (jamais mises en cache) : recruteurs France Travail, enrichissement, veille sociale, Stripe Connect,
// déclenchement et suivi des salves GitHub Actions, configuration publique.
import * as E from '../../lib/engine.js';
import { cors, send, fail, readBody, isMaster } from '../_util.js';

const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const ghRepo = (req) => req.headers['x-gh-repo'] || process.env.GITHUB_REPO || 'aelektiri-ctrl/radar-ville';
function ghToken(req) {
  const t = req.headers['x-gh-token'] || (isMaster(req) ? process.env.GITHUB_TOKEN : null);
  if (!t) throw err('Jeton GitHub absent : ajoute-le dans Réglages → Coffre (ou GITHUB_TOKEN côté serveur).', 412);
  return t;
}
const gh = (req, path, opts = {}) => E.fetchRetry(`https://api.github.com/repos/${ghRepo(req)}${path}`, {
  source: 'GitHub', ...opts,
  headers: { Authorization: `Bearer ${ghToken(req)}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
});

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const TEL_RE = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g;
const BAD_MAIL = /(example|sentry|wixpress|domain\.|\.png|\.jpg|\.webp|noreply|no-reply)/i;

const OPS = {
  async config() {
    return {
      supabaseUrl: process.env.SUPABASE_URL || null, supabaseAnon: process.env.SUPABASE_ANON_KEY || null,
      github: !!process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPO || 'aelektiri-ctrl/radar-ville',
      franceTravail: !!(process.env.FT_CLIENT_ID && process.env.FT_CLIENT_SECRET), masterLock: !!process.env.MASTER_PASSPHRASE,
      ai: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'MISTRAL_API_KEY'].filter((k) => process.env[k]).map((k) => k.split('_')[0].toLowerCase()),
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local',
    };
  },

  async recruteurs(req) {
    const q = req.query;
    const id = req.headers['x-ft-id'] || (isMaster(req) ? process.env.FT_CLIENT_ID : null);
    const secret = req.headers['x-ft-secret'] || (isMaster(req) ? process.env.FT_CLIENT_SECRET : null);
    return E.recruteurs({ commune: q.commune, motsCles: q.q, distance: Math.min(Number(q.distance) || 10, 100), id, secret });
  },

  // Recherche du site, des e-mails et téléphones publics d'une entreprise via Firecrawl (clé BYOK).
  async enrich(req) {
    const key = req.headers['x-firecrawl-key'] || (isMaster(req) ? process.env.FIRECRAWL_API_KEY : null);
    if (!key) throw err('Clé Firecrawl absente (Réglages → Coffre).', 412);
    const b = await readBody(req);
    if (!b.nom) throw err('nom requis');
    const r = await E.fetchRetry('https://api.firecrawl.dev/v1/search', {
      method: 'POST', source: 'Firecrawl', timeout: 25000, retries: 1,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `${b.nom} ${b.ville || ''} contact`, limit: 3, lang: 'fr', country: 'fr', scrapeOptions: { formats: ['markdown'], onlyMainContent: false } }),
    });
    if (!r.ok) throw err(`Firecrawl : HTTP ${r.status}`, 502);
    const j = await r.json();
    const emails = new Set(); const tels = new Set(); const sites = [];
    for (const d of j.data || []) {
      sites.push({ url: d.url, titre: d.title });
      const txt = `${d.markdown || ''} ${d.description || ''}`;
      (txt.match(EMAIL_RE) || []).filter((m) => !BAD_MAIL.test(m)).forEach((m) => emails.add(m.toLowerCase()));
      (txt.match(TEL_RE) || []).forEach((t) => tels.add(t.replace(/[\s.-]/g, '')));
    }
    return { emails: [...emails].slice(0, 5), telephones: [...tels].slice(0, 3), sites };
  },

  // Veille sociale multi-sources : Google News, Hacker News, Bluesky, Reddit. Chaque source échoue isolément.
  async veille(req) {
    const q = String(req.query.q || '').trim();
    if (!q) throw err('q requis');
    const enc = encodeURIComponent(q);
    const src = {
      'Google News': async () => {
        const r = await E.fetchRetry(`https://news.google.com/rss/search?q=${enc}&hl=fr&gl=FR&ceid=FR:fr`, { source: 'Google News', retries: 1, headers: { Accept: 'application/rss+xml' } });
        const x = await r.text();
        return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 15).map((m) => {
          const g = (t) => (m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim();
          return { titre: g('title'), url: g('link'), date: g('pubDate'), auteur: g('source') };
        });
      },
      'Hacker News': async () => (await E.getJSON(`https://hn.algolia.com/api/v1/search_by_date?query=${enc}&tags=story&hitsPerPage=10`, { source: 'HN', retries: 1 }))
        .hits.map((h) => ({ titre: h.title, url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, date: h.created_at, auteur: h.author })),
      Bluesky: async () => (await E.getJSON(`https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${enc}&limit=15&sort=latest`, { source: 'Bluesky', retries: 1 }))
        .posts.map((p) => ({ titre: p.record?.text?.slice(0, 200), url: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`, date: p.indexedAt, auteur: p.author.handle })),
      Reddit: async () => (await E.getJSON(`https://www.reddit.com/search.json?q=${enc}&sort=new&limit=10`, { source: 'Reddit', retries: 0 }))
        .data.children.map((c) => ({ titre: c.data.title, url: `https://www.reddit.com${c.data.permalink}`, date: new Date(c.data.created_utc * 1000).toISOString(), auteur: `r/${c.data.subreddit}` })),
    };
    const names = Object.keys(src);
    const r = await Promise.allSettled(names.map((n) => src[n]()));
    return Object.fromEntries(names.map((n, i) => [n, r[i].status === 'fulfilled' ? { ok: true, items: r[i].value } : { ok: false, error: r[i].reason?.message }]));
  },

  // Suivi affiliation / Stripe Connect (clé restreinte en lecture recommandée).
  async stripe(req) {
    const key = req.headers['x-stripe-key'] || (isMaster(req) ? process.env.STRIPE_SECRET_KEY : null);
    if (!key) throw err('Clé Stripe absente (Réglages → Coffre).', 412);
    const s = async (p) => E.getJSON(`https://api.stripe.com/v1/${p}`, { source: 'Stripe', retries: 1, headers: { Authorization: `Bearer ${key}` } });
    const [balance, accounts, transfers, fees] = await Promise.allSettled([s('balance'), s('accounts?limit=50'), s('transfers?limit=30'), s('application_fees?limit=30')]);
    const v = (x) => (x.status === 'fulfilled' ? x.value : { error: x.reason?.message });
    return {
      balance: v(balance),
      comptes: accounts.status === 'fulfilled' ? accounts.value.data.map((a) => ({ id: a.id, nom: a.business_profile?.name || a.email, actif: a.charges_enabled, pays: a.country })) : v(accounts),
      transferts: transfers.status === 'fulfilled' ? transfers.value.data.map((t) => ({ id: t.id, montant: t.amount / 100, devise: t.currency, vers: t.destination, date: t.created })) : v(transfers),
      commissions: fees.status === 'fulfilled' ? fees.value.data.map((f) => ({ id: f.id, montant: f.amount / 100, devise: f.currency, compte: f.account, date: f.created })) : v(fees),
    };
  },

  // Déclenche une salve longue sur GitHub Actions. Renvoie une clé de suivi.
  async dispatch(req) {
    if (req.method !== 'POST') throw err('POST attendu', 405);
    const b = await readBody(req);
    const tasks = ['scan', 'grossistes', 'prospection', 'envoi'];
    if (!tasks.includes(b.task)) throw err(`task doit être : ${tasks.join(', ')}`);
    const payload = JSON.stringify(b.params || {});
    if (payload.length > 60000) throw err('Salve trop volumineuse (60 Ko max) : découpe-la.');
    const key = `${b.task}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const r = await gh(req, '/actions/workflows/salve.yml/dispatches', {
      method: 'POST', retries: 1, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { task: b.task, run_key: key, payload } }),
    });
    if (r.status !== 204) throw err(`GitHub : HTTP ${r.status} ${(await r.text()).slice(0, 200)}`, 502);
    return { key };
  },

  // Suivi en direct d'une salve : statut du run + résultat publié sur la branche « salves ».
  async runs(req) {
    const key = req.query.key;
    const runs = await (await gh(req, '/actions/workflows/salve.yml/runs?per_page=20')).json();
    const list = (runs.workflow_runs || []).map((w) => ({ id: w.id, titre: w.display_title, statut: w.status, conclusion: w.conclusion, date: w.created_at, url: w.html_url }));
    if (!key) return { runs: list };
    const run = list.find((w) => w.titre?.includes(key)) || null;
    let result = null;
    if (run?.conclusion === 'success') {
      const f = await gh(req, `/contents/results/${encodeURIComponent(key)}.json?ref=salves`, { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (f.ok) result = await f.json();
    }
    return { run, result };
  },
};

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const op = OPS[req.query.op];
  if (!op) return send(res, 404, { ok: false, error: `action inconnue : ${req.query.op}` });
  try { send(res, 200, { ok: true, data: await op(req) }); } catch (e) { fail(res, e); }
}
