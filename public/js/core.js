// Noyau client : DOM, formatage, stockage local, appels API robustes (timeout, retry, cache, repli hors ligne), coffre chiffré.

// ───── DOM & format ─────
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const eur = (n) => (n == null || isNaN(n) ? '—' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n));
export const num = (n, d = 0) => (n == null || isNaN(n) ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d }).format(n));
export const pct = (n, d = 0) => (n == null || isNaN(n) ? '—' : `${num(n * 100, d)} %`);

export function toast(msg, type = 'info', ms = 3500) {
  const t = document.createElement('div');
  t.className = `toast ${type}`; t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 400);
}

export function download(name, content, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([type.startsWith('text/csv') ? '﻿' + content : content], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function toCSV(rows, cols) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.map((c) => q(c[0])).join(';'), ...rows.map((r) => cols.map((c) => q(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(';'))].join('\n');
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copié ✓', 'ok', 1500); } catch { toast('Copie impossible', 'err'); }
}

export const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ───── Stockage local résilient ─────
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(`mr:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem(`mr:${k}`, JSON.stringify(v)); return true; } catch {
      // quota plein : on purge le cache API puis on retente
      Object.keys(localStorage).filter((x) => x.startsWith('mr:c:')).forEach((x) => localStorage.removeItem(x));
      try { localStorage.setItem(`mr:${k}`, JSON.stringify(v)); return true; } catch { return false; }
    }
  },
  del(k) { try { localStorage.removeItem(`mr:${k}`); } catch {} },
};

// ───── Coffre chiffré (AES-GCM 256, clé dérivée PBKDF2 du code secret) ─────
const enc = new TextEncoder(); const dec = new TextDecoder();
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(pass, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
let KEYS = null; // clés déchiffrées, en mémoire uniquement

export const vault = {
  exists: () => !!store.get('vault'),
  unlocked: () => !!KEYS,
  get: (k) => KEYS?.[k] || '',
  all: () => ({ ...(KEYS || {}) }),
  async create(pass, data = {}) { KEYS = data; await vault.save(pass); },
  async save(pass = sessionStorage.getItem('mr:vp')) {
    if (!pass) throw new Error('Coffre verrouillé');
    const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(pass, salt), enc.encode(JSON.stringify(KEYS || {})));
    store.set('vault', { s: b64(salt), i: b64(iv), c: b64(ct), v: 1 });
    sessionStorage.setItem('mr:vp', pass);
  },
  async unlock(pass) {
    const v = store.get('vault'); if (!v) throw new Error('Aucun coffre');
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(v.i) }, await derive(pass, ub64(v.s)), ub64(v.c));
      KEYS = JSON.parse(dec.decode(pt)); sessionStorage.setItem('mr:vp', pass); return true;
    } catch { throw new Error('Code secret incorrect'); }
  },
  async set(k, val) { KEYS = { ...(KEYS || {}), [k]: val }; await vault.save(); },
  lock() { KEYS = null; sessionStorage.removeItem('mr:vp'); },
  async autoUnlock() { const p = sessionStorage.getItem('mr:vp'); if (p && vault.exists()) { try { await vault.unlock(p); } catch {} } },
  exportCipher: () => store.get('vault'),
};

export function keyHeaders() {
  const h = {}; const k = vault.all();
  const map = { ai_key: 'x-ai-key', ai_provider: 'x-ai-provider', ai_model: 'x-ai-model', gh_token: 'x-gh-token', gh_repo: 'x-gh-repo', ft_id: 'x-ft-id', ft_secret: 'x-ft-secret', firecrawl: 'x-firecrawl-key', stripe: 'x-stripe-key', master: 'x-master' };
  for (const [a, b] of Object.entries(map)) if (k[a]) h[b] = k[a];
  return h;
}

// ───── Appels API ─────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, { method = 'GET', body, timeout = 25000, retries = 2, ttl = 0, keys = false } = {}) {
  const ck = `c:${path}`;
  if (method === 'GET' && ttl) {
    const c = store.get(ck);
    if (c && Date.now() - c.t < ttl * 1000) return c.d;
  }
  let last;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(path, {
        method, signal: ctrl.signal,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(keys ? keyHeaders() : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      clearTimeout(t);
      const j = await r.json().catch(() => ({ ok: false, error: `Réponse illisible (HTTP ${r.status})` }));
      if (!r.ok || j.ok === false) {
        const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status;
        if ([429, 502, 503, 504].includes(r.status) && i < retries) { last = e; await sleep(800 * 2 ** i); continue; }
        throw e;
      }
      if (method === 'GET' && ttl) store.set(ck, { t: Date.now(), d: j.data });
      return j.data;
    } catch (e) {
      clearTimeout(t);
      last = e.name === 'AbortError' ? new Error('Délai dépassé') : e;
      if (e.status && ![429, 502, 503, 504].includes(e.status)) break;
      if (i < retries) await sleep(800 * 2 ** i);
    }
  }
  // Repli : dernière réponse connue, même périmée
  const stale = method === 'GET' ? store.get(ck) : null;
  if (stale) { toast('Réseau instable : données en cache utilisées', 'warn'); return stale.d; }
  throw last;
}

export async function pool(items, limit, fn, onProgress) {
  const out = new Array(items.length); let i = 0; let done = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = { ok: true, v: await fn(items[k], k) }; } catch (e) { out[k] = { ok: false, e }; }
      onProgress?.(++done, items.length);
    }
  }));
  return out;
}

// IA en streaming : onChunk reçoit le texte cumulé à chaque morceau.
export async function aiStream({ prompt, system, maxTokens }, onChunk, signal) {
  const r = await fetch('/api/ai', { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...keyHeaders() }, body: JSON.stringify({ prompt, system, maxTokens }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `IA : HTTP ${r.status}`); }
  const reader = r.body.getReader(); const d = new TextDecoder(); let txt = '';
  for (;;) { const { done, value } = await reader.read(); if (done) break; txt += d.decode(value, { stream: true }); onChunk(txt); }
  return txt;
}

export const hasAI = () => !!vault.get('ai_key') || (window.MR_CONFIG?.ai?.length && vault.get('master'));

// Mini-markdown sûr (titres, gras, listes) pour l'affichage des textes IA
export function md(s) {
  return esc(s).replace(/^### (.*)$/gm, '<h4>$1</h4>').replace(/^## (.*)$/gm, '<h3>$1</h3>').replace(/^# (.*)$/gm, '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•] (.*)$/gm, '<li>$1</li>').replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}
