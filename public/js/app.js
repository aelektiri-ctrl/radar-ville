// Coquille de l'application : navigation, état partagé, réglages, coffre, salves, synchro Supabase, installation.
import { $, $$, esc, num, toast, api, store, vault, download } from './core.js';
import { mountScanner } from './scanner.js';
import { mountForecast } from './forecast.js';
import { mountProspect } from './prospect.js';
import { mountPromote } from './promote.js';
import { GROS_LABELS } from './catalog.js';

export const state = { scan: store.get('scans', [])[0] || null, busy: false, tab: 'scanner' };

const TABS = {
  scanner: ['🛰️', 'Scanner', mountScanner], forecast: ['📊', 'Prévisionnel', mountForecast],
  prospect: ['🎯', 'Prospection', mountProspect], promote: ['📣', 'Promouvoir', mountPromote], settings: ['⚙️', 'Réglages', mountSettings],
};

export function go(tab, payload) {
  state.tab = tab;
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
  const main = $('#main'); main.innerHTML = '';
  $('#title').textContent = TABS[tab][1];
  TABS[tab][2](main, payload);
  window.scrollTo({ top: 0 });
  history.replaceState(null, '', `#${tab}`);
}

export function entityCard(x, showFamille = false, compact = false) {
  const d = x.dirigeants?.[0];
  return `<div class="ent${compact ? ' compact' : ''}">
    <div class="between"><b>${esc(x.enseigne || x.nom)}</b><a class="xs" href="${esc(x.fiche || '#')}" target="_blank" rel="noopener">fiche ↗</a></div>
    ${x.enseigne && x.enseigne !== x.nom ? `<div class="mut xs">${esc(x.nom)}</div>` : ''}
    <div class="mut xs">${esc(x.adresse || x.ville || '')}</div>
    <div class="xs">${d ? `👤 <b>${esc(d.nom)}</b> <span class="mut">${esc(d.qualite)}</span> · ` : ''}${esc(x.effectif || '')}${x.creation ? ` · créée ${esc(x.creation.slice(0, 4))}` : ''}${showFamille && x.famille ? ` · <span class="accent">${esc(GROS_LABELS[x.famille] || x.famille)}</span> (${esc(x.portee)})` : ''}</div>
  </div>`;
}

// ───── Salves GitHub Actions : suivi en direct ─────
const salves = store.get('salves', []);
export function trackSalve(key, label) {
  salves.unshift({ key, label, date: Date.now(), statut: 'queued' }); store.set('salves', salves.slice(0, 30));
  toast(`Salve lancée : ${label}`, 'ok'); pollSalves();
}
let polling = false;
async function pollSalves() {
  if (polling) return; polling = true;
  try {
    for (let i = 0; i < 120; i++) {
      const open = salves.filter((s) => !['completed', 'error'].includes(s.statut) && Date.now() - s.date < 3 * 3600e3);
      updateSalveBadge(open.length);
      if (!open.length) break;
      for (const s of open) {
        try {
          const r = await api(`/api/act/runs?key=${encodeURIComponent(s.key)}`, { keys: true, retries: 0 });
          if (r.run) { s.statut = r.run.statut; s.conclusion = r.run.conclusion; s.url = r.run.url; }
          if (r.result) { s.result = r.result; store.set(`salve:${s.key}`, r.result); }
          if (s.statut === 'completed') toast(`Salve terminée : ${s.label} (${s.conclusion})`, s.conclusion === 'success' ? 'ok' : 'err', 6000);
        } catch (e) { if (e.status === 412) { s.statut = 'error'; s.error = e.message; } }
      }
      store.set('salves', salves.map(({ result, ...x }) => x));
      if ($('#salves-box')) renderSalves();
      await new Promise((r) => setTimeout(r, 8000));
    }
  } finally { polling = false; }
}
function updateSalveBadge(n) { const b = $('#nav [data-t="settings"] .badge'); if (b) { b.textContent = n || ''; b.hidden = !n; } }

// ───── Synchronisation Supabase (optionnelle) ─────
let sb = null;
async function initSync(cfg) {
  if (!cfg?.supabaseUrl || !cfg?.supabaseAnon) return;
  try {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.49.1');
    sb = createClient(cfg.supabaseUrl, cfg.supabaseAnon, { auth: { persistSession: true, detectSessionInUrl: true } });
  } catch { sb = null; }
}
export async function syncSave(kind, data) {
  if (!sb) return;
  try {
    const { data: { user } } = await sb.auth.getUser(); if (!user) return;
    if (kind === 'scan') {
      const { data: row } = await sb.from('city_audits').insert({
        user_id: user.id, city_name: data.target.nom, code_commune: data.target.code, departement: data.target.dep, population: data.target.population,
        mirrors: data.mirrors, dvf: data.dvf, opportunities: data.rows.slice(0, 40),
        bodacc_risk_ratio: data.rows.find((r) => r.v.tauxDefaillance != null)?.v.tauxDefaillance ?? null,
      }).select('id').single();
      if (row) data.auditId = row.id;
    }
    if (kind === 'entities') {
      await sb.from('extracted_entities').insert(data.list.slice(0, 100).map((x) => ({
        user_id: user.id, audit_id: state.scan?.auditId || null, entity_type: data.type, siren: x.siren || '', company_name: x.nom,
        naf_code: x.naf, address: x.adresse, director_name: x.dirigeants?.[0]?.nom || null, email: x.email || null,
      })));
    }
    if (kind === 'vault') await sb.from('api_keys_vault').upsert({ user_id: user.id, provider: 'vault', encrypted_key: JSON.stringify(vault.exportCipher()), updated_at: new Date().toISOString() }, { onConflict: 'user_id,provider' });
  } catch { /* la synchro ne bloque jamais l'appli */ }
}

// ───── Réglages ─────
const KEYS = [
  ['ai_provider', 'Fournisseur IA', 'select:anthropic,openai,mistral'], ['ai_key', 'Clé API IA', 'password'], ['ai_model', 'Modèle (optionnel)', 'text'],
  ['firecrawl', 'Clé Firecrawl (e-mails & sites)', 'password'], ['ft_id', 'France Travail — client_id', 'text'], ['ft_secret', 'France Travail — client_secret', 'password'],
  ['stripe', 'Stripe — clé restreinte lecture (rk_…)', 'password'], ['gh_token', 'GitHub — jeton (actions:write, contents:read)', 'password'],
  ['gh_repo', 'GitHub — dépôt (propriétaire/nom)', 'text'], ['sender', 'Expéditeur des salves (e-mail validé Brevo)', 'email'], ['master', 'Phrase master (si verrou serveur)', 'password'],
];

function mountSettings(el) {
  const cfg = window.MR_CONFIG || {};
  el.innerHTML = `
    <section class="card" id="vault-box"></section>
    <section class="card"><div class="between"><h3>Salves en cours</h3><button class="btn ghost sm" id="st-runs">Historique GitHub</button></div><div id="salves-box"></div></section>
    <section class="card"><div class="between"><h3>Santé des sources</h3><button class="btn ghost sm" id="st-health">Tester</button></div><div id="health-box" class="mut sm">Teste en direct SIRENE, API Géo, BODACC et DVF.</div></section>
    <section class="card"><h3>Installer l'appli</h3>
      <button class="btn" id="st-install" ${window.__installPrompt ? '' : 'hidden'}>📲 Installer sur cet appareil</button>
      <p class="sm"><b>Android (Chrome)</b> : menu ⋮ → « Installer l'application ».<br><b>iPhone (Safari)</b> : bouton Partager → « Sur l'écran d'accueil ».<br><b>Ordinateur</b> : icône d'installation dans la barre d'adresse.<br>
      <b>APK Android / Windows / macOS / Linux</b> : onglet <i>Actions</i> du dépôt GitHub → workflows « Android APK » et « Desktop » → artefacts.</p></section>
    <section class="card" id="sync-box"><h3>Compte & synchronisation</h3><div id="sync-in" class="sm mut">${cfg.supabaseUrl ? 'Chargement…' : 'Supabase non configuré : tout est enregistré sur cet appareil (SUPABASE_URL + SUPABASE_ANON_KEY côté Vercel pour activer la synchro multi-appareils).'}</div></section>
    <section class="card"><h3>Données</h3><div class="row wrap"><button class="btn ghost sm" id="st-export">Exporter tout (JSON)</button><button class="btn ghost sm" id="st-cache">Vider le cache</button></div>
      <p class="mut xs">Version ${esc(cfg.version || '—')} · dépôt ${esc(cfg.repo || '—')}</p></section>`;
  renderVault(); renderSalves(); renderSync();
  $('#st-health', el).onclick = async () => {
    $('#health-box').innerHTML = '<span class="pulse">Test en cours…</span>';
    try { const r = await api('/api/data/health', { retries: 0, timeout: 40000 }); $('#health-box').innerHTML = r.map((s) => `<div class="between"><span>${s.ok ? '🟢' : '🔴'} ${esc(s.name)}</span><span class="mut">${s.ok ? `${s.ms} ms` : esc(s.error)}</span></div>`).join(''); } catch (e) { $('#health-box').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
  $('#st-runs', el).onclick = async () => {
    try { const r = await api('/api/act/runs', { keys: true, retries: 0 }); $('#salves-box').innerHTML = r.runs.map((w) => `<a class="vitem" href="${esc(w.url)}" target="_blank" rel="noopener">${w.conclusion === 'success' ? '🟢' : w.conclusion ? '🔴' : '🟡'} ${esc(w.titre)}<div class="mut xs">${new Date(w.date).toLocaleString('fr-FR')} · ${esc(w.statut)}</div></a>`).join('') || '<div class="mut sm">Aucune salve.</div>'; } catch (e) { toast(e.message, 'err', 6000); }
  };
  $('#st-install', el).onclick = async () => { const p = window.__installPrompt; if (!p) return; p.prompt(); await p.userChoice; window.__installPrompt = null; $('#st-install').hidden = true; };
  $('#st-export', el).onclick = () => { const d = {}; Object.keys(localStorage).filter((k) => k.startsWith('mr:') && !k.startsWith('mr:c:')).forEach((k) => (d[k] = localStorage.getItem(k))); download(`market-radar-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 1), 'application/json'); };
  $('#st-cache', el).onclick = async () => { Object.keys(localStorage).filter((k) => k.startsWith('mr:c:')).forEach((k) => localStorage.removeItem(k)); if (window.caches) for (const k of await caches.keys()) await caches.delete(k); toast('Cache vidé', 'ok'); };
}

function renderVault() {
  const box = $('#vault-box'); if (!box) return;
  if (!vault.exists()) {
    box.innerHTML = `<h3>🔐 Coffre des clés API</h3><p class="sm">Tes clés (IA, Firecrawl, France Travail, Stripe, GitHub) sont chiffrées en AES-256 sur ton téléphone avec un code secret que seul toi connais. Elles ne sont jamais stockées sur le serveur.</p>
      <div class="row"><input id="v-new" type="password" placeholder="Choisis un code secret (6+ caractères)" autocomplete="new-password"><button class="btn" id="v-create">Créer</button></div>`;
    $('#v-create').onclick = async () => { const p = $('#v-new').value; if (p.length < 6) return toast('6 caractères minimum', 'warn'); await vault.create(p, { ai_provider: 'anthropic' }); renderVault(); syncSave('vault'); };
    return;
  }
  if (!vault.unlocked()) {
    box.innerHTML = `<h3>🔐 Coffre verrouillé</h3><div class="row"><input id="v-pass" type="password" placeholder="Code secret" autocomplete="current-password"><button class="btn" id="v-open">Ouvrir</button></div>`;
    const open = async () => { try { await vault.unlock($('#v-pass').value); renderVault(); toast('Coffre ouvert', 'ok'); } catch (e) { toast(e.message, 'err'); } };
    $('#v-open').onclick = open; $('#v-pass').onkeydown = (e) => e.key === 'Enter' && open();
    return;
  }
  const k = vault.all();
  box.innerHTML = `<div class="between"><h3>🔓 Coffre des clés API</h3><button class="btn ghost xs" id="v-lock">Verrouiller</button></div>
    ${KEYS.map(([id, l, t]) => t.startsWith('select:')
      ? `<label class="fld"><span>${esc(l)}</span><select data-k="${id}">${t.slice(7).split(',').map((o) => `<option ${k[id] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`
      : `<label class="fld"><span>${esc(l)} ${k[id] ? '✅' : ''}</span><input data-k="${id}" type="${t}" value="${esc(k[id] || '')}" autocomplete="off"></label>`).join('')}
    <p class="mut xs">France Travail : identifiants gratuits sur francetravail.io (API « Offres d'emploi v2 »). GitHub : jeton « fine-grained » limité au dépôt, droits Actions (écriture) et Contents (lecture).</p>`;
  $$('[data-k]', box).forEach((i) => (i.onchange = async () => { await vault.set(i.dataset.k, i.value.trim()); toast('Enregistré (chiffré)', 'ok', 1200); syncSave('vault'); renderVault(); }));
  $('#v-lock').onclick = () => { vault.lock(); renderVault(); };
}

function renderSalves() {
  const box = $('#salves-box'); if (!box) return;
  const l = store.get('salves', []);
  box.innerHTML = l.length ? l.slice(0, 10).map((s) => {
    const res = store.get(`salve:${s.key}`);
    return `<div class="vitem"><div class="between"><span>${s.statut === 'completed' ? (s.conclusion === 'success' ? '🟢' : '🔴') : s.statut === 'error' ? '⚠️' : '🟡'} ${esc(s.label)}</span>${s.url ? `<a class="xs" href="${esc(s.url)}" target="_blank" rel="noopener">run ↗</a>` : ''}</div>
      <div class="mut xs">${new Date(s.date).toLocaleString('fr-FR')} · ${esc(s.error || s.conclusion || s.statut)}${res?.summary ? ` · ${esc(res.summary)}` : ''}</div>
      ${res?.items ? `<button class="btn ghost xs mt4" data-dl="${esc(s.key)}">Télécharger le résultat (${res.items.length})</button>` : ''}</div>`;
  }).join('') : '<div class="mut sm">Aucune salve lancée.</div>';
  $$('[data-dl]', box).forEach((b) => (b.onclick = () => download(`${b.dataset.dl}.json`, JSON.stringify(store.get(`salve:${b.dataset.dl}`), null, 1), 'application/json')));
}

async function renderSync() {
  const box = $('#sync-in'); if (!box || !sb) return;
  const { data: { user } } = await sb.auth.getUser();
  if (user) {
    const { data: prof } = await sb.from('profiles').select('role,plan').eq('id', user.id).maybeSingle();
    box.innerHTML = `Connecté : <b>${esc(user.email)}</b> · rôle <b>${esc(prof?.role || 'public')}</b> · scans, prospects et coffre chiffré synchronisés. <button class="btn ghost xs" id="sb-out">Déconnexion</button>
      ${vault.exists() ? '' : '<button class="btn ghost xs" id="sb-pull">Récupérer mon coffre</button>'}`;
    $('#sb-out').onclick = async () => { await sb.auth.signOut(); renderSync(); };
    const pull = $('#sb-pull'); if (pull) pull.onclick = async () => { const { data } = await sb.from('api_keys_vault').select('encrypted_key').eq('provider', 'vault').maybeSingle(); if (data) { store.set('vault', JSON.parse(data.encrypted_key)); renderVault(); toast('Coffre récupéré : ouvre-le avec ton code', 'ok'); } };
  } else {
    box.innerHTML = `<div class="row"><input id="sb-mail" type="email" placeholder="ton@email.fr"><button class="btn" id="sb-in">Lien de connexion</button></div>`;
    $('#sb-in').onclick = async () => { const { error } = await sb.auth.signInWithOtp({ email: $('#sb-mail').value.trim(), options: { emailRedirectTo: location.origin } }); toast(error ? error.message : 'Lien envoyé : ouvre-le sur ce téléphone', error ? 'err' : 'ok', 6000); };
  }
}

// ───── Démarrage ─────
async function boot() {
  $('#nav').innerHTML = Object.entries(TABS).map(([k, [i, l]]) => `<button data-t="${k}"><span>${i}</span>${l}${k === 'settings' ? '<em class="badge" hidden></em>' : ''}</button>`).join('');
  $('#nav').onclick = (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.t); };
  const net = () => $('#offline').hidden = navigator.onLine; window.addEventListener('online', net); window.addEventListener('offline', net); net();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e; const b = $('#st-install'); if (b) b.hidden = false; });
  await vault.autoUnlock();
  const start = location.hash.slice(1);
  go(TABS[start] ? start : 'scanner');
  api('/api/act/config', { ttl: 3600, retries: 1 }).then(async (cfg) => { window.MR_CONFIG = cfg; await initSync(cfg); if (state.tab === 'settings') renderSync(); }).catch(() => {});
  if (store.get('salves', []).some((s) => !['completed', 'error'].includes(s.statut))) pollSalves();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) { const t = $('#update'); t.hidden = false; t.onclick = () => { nw.postMessage('skip'); }; } });
      });
    }).catch(() => {});
    // Recharger uniquement lors d'une mise à jour acceptée (pas à la toute première installation)
    let reloaded = !navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
}
window.addEventListener('error', (e) => toast(`Erreur : ${e.message}`, 'err'));
window.addEventListener('unhandledrejection', (e) => toast(`Erreur : ${e.reason?.message || e.reason}`, 'err'));
boot();
