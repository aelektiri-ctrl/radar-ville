// Brique 4 — Promouvoir : contenus multi-formats, annuaires, affiliation Stripe Connect, veille sociale en direct
import { $, $$, esc, eur, toast, api, store, aiStream, hasAI, md, copy, vault } from './core.js';

const FORMATS = [
  ['linkedin', 'Post LinkedIn', 'Post LinkedIn de 150-200 mots : accroche forte en 1 ligne, problème, solution, preuve, appel à l\'action, 3 hashtags.'],
  ['facebook', 'Facebook / Instagram', 'Post Facebook/Instagram : 80 mots, ton chaleureux, 2-3 emojis, appel à l\'action, 5 hashtags.'],
  ['x', 'X / Threads / Bluesky', '3 posts courts différents (250 caractères max chacun), numérotés.'],
  ['tiktok', 'Script vidéo courte', 'Script TikTok/Reels de 30 secondes : accroche 0-3 s, 3 plans, texte à l\'écran, appel à l\'action.'],
  ['email', 'E-mail / newsletter', 'E-mail de lancement : objet + pré-en-tête + corps de 150 mots + bouton.'],
  ['annuaire', 'Fiche annuaire', 'Fiche pour annuaires (Google Business Profile, PagesJaunes, Product Hunt) : nom, slogan 60 car., description courte 160 car., description longue 750 car., 5 catégories, 10 mots-clés.'],
  ['communique', 'Communiqué de presse', 'Communiqué de presse local de 250 mots : titre, chapô, corps, citation du fondateur, contact.'],
  ['faq', 'FAQ', '6 questions/réponses courtes que se posent les clients.'],
];

const ANNUAIRES = [
  ['Google Business Profile', 'https://business.google.com/create'], ['Bing Places', 'https://www.bingplaces.com'], ['Apple Business Connect', 'https://businessconnect.apple.com'],
  ['PagesJaunes', 'https://www.solocal.com/inscription-gratuite-pagesjaunes'], ['Waze / Maps locaux', 'https://www.waze.com/business'], ['Product Hunt', 'https://www.producthunt.com/posts/new'],
  ['AlternativeTo', 'https://alternativeto.net/manage/new/'], ['SaaSHub', 'https://www.saashub.com/submit'], ['BetaList', 'https://betalist.com/submit'], ['Indie Hackers', 'https://www.indiehackers.com/products/new'],
  ['Capterra', 'https://www.capterra.fr/vendors/sign-up'], ['G2', 'https://sell.g2.com/'], ['Hacker News (Show HN)', 'https://news.ycombinator.com/submit'], ['Reddit (r/SideProject)', 'https://www.reddit.com/r/SideProject/submit'],
];

let prod = store.get('product') || { nom: '', url: '', pitch: '', cible: '', ton: 'direct et professionnel' };
let outputs = store.get('promo-out') || {};
let veilleTimer = null;

export function mountPromote(el) {
  clearInterval(veilleTimer);
  const dir = store.get('annuaires', {});
  el.innerHTML = `
    <section class="card">
      <h3>Ton produit</h3>
      <div class="grid2">
        <label class="fld"><span>Nom</span><input data-p="nom" value="${esc(prod.nom)}" placeholder="Market Radar"></label>
        <label class="fld"><span>Lien</span><input data-p="url" value="${esc(prod.url)}" placeholder="https://…" inputmode="url"></label>
      </div>
      <label class="fld"><span>Ce que ça fait, pour qui, pourquoi c'est mieux</span><textarea data-p="pitch" rows="3">${esc(prod.pitch)}</textarea></label>
      <div class="grid2"><label class="fld"><span>Cible</span><input data-p="cible" value="${esc(prod.cible)}" placeholder="créateurs d'entreprise, commerçants…"></label>
      <label class="fld"><span>Ton</span><input data-p="ton" value="${esc(prod.ton)}"></label></div>
    </section>
    <section class="card">
      <div class="between"><h3>Contenus</h3><button class="btn sm" id="pm-all">✨ Tout générer</button></div>
      <div class="chips">${FORMATS.map(([k, l]) => `<button class="chip" data-f="${k}">${esc(l)}</button>`).join('')}</div>
      <div id="pm-out">${FORMATS.filter(([k]) => outputs[k]).map(([k, l]) => outBox(k, l)).join('')}</div>
    </section>
    <section class="card">
      <h3>Annuaires & plateformes <span class="mut sm">${Object.values(dir).filter((v) => v === 'publié').length}/${ANNUAIRES.length} publiés</span></h3>
      ${ANNUAIRES.map(([n, u]) => `<div class="between dir"><a href="${u}" target="_blank" rel="noopener">${esc(n)} ↗</a>
        <select data-d="${esc(n)}">${['à faire', 'en cours', 'publié'].map((s) => `<option ${dir[n] === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`).join('')}
    </section>
    <section class="card">
      <div class="between"><h3>Affiliation · Stripe Connect</h3><button class="btn ghost sm" id="pm-stripe">Actualiser</button></div>
      <div id="pm-stripe-out" class="mut sm">${vault.get('stripe') ? 'Appuie sur Actualiser.' : 'Ajoute une clé Stripe restreinte (lecture) dans Réglages → Coffre.'}</div>
    </section>
    <section class="card">
      <div class="between"><h3>Veille sociale <span class="live" id="pm-live"></span></h3><button class="btn ghost sm" id="pm-veille">Lancer</button></div>
      <input id="pm-q" placeholder="Mot-clé à surveiller (nom du produit, concurrent…)" value="${esc(store.get('veille-q', prod.nom || ''))}">
      <div id="pm-veille-out"></div>
    </section>`;
  $$('[data-p]', el).forEach((i) => (i.oninput = () => { prod[i.dataset.p] = i.value; store.set('product', prod); }));
  $$('[data-d]', el).forEach((s) => (s.onchange = () => { const d = store.get('annuaires', {}); d[s.dataset.d] = s.value; store.set('annuaires', d); }));
  $$('.chip[data-f]', el).forEach((b) => (b.onclick = () => gen(b.dataset.f)));
  $('#pm-all', el).onclick = async () => { for (const [k] of FORMATS) { const ok = await gen(k); if (!ok) break; } };
  $('#pm-out', el).onclick = (e) => { const b = e.target.closest('[data-copy],[data-share]'); if (!b) return; const t = outputs[b.dataset.copy || b.dataset.share]; if (b.dataset.copy) copy(t); else if (navigator.share) navigator.share({ text: t }).catch(() => {}); else copy(t); };
  $('#pm-stripe', el).onclick = stripe;
  $('#pm-veille', el).onclick = () => { veille(); clearInterval(veilleTimer); veilleTimer = setInterval(() => { if (document.visibilityState === 'visible' && $('#pm-veille-out')) veille(true); else if (!$('#pm-veille-out')) clearInterval(veilleTimer); }, 120000); $('#pm-live').textContent = '● direct (2 min)'; };
}

const outBox = (k, l) => `<div class="out" id="out-${k}"><div class="between"><b>${esc(l)}</b><span><button class="btn ghost xs" data-copy="${k}">Copier</button> <button class="btn ghost xs" data-share="${k}">Partager</button></span></div><div class="txt">${md(outputs[k] || '')}</div></div>`;

async function gen(k) {
  if (!hasAI()) { toast('Ajoute ta clé IA dans Réglages → Coffre', 'warn'); return false; }
  if (!prod.nom || !prod.pitch) { toast('Renseigne au moins le nom et le pitch', 'warn'); return false; }
  const [, l, consigne] = FORMATS.find((f) => f[0] === k);
  if (!$(`#out-${k}`)) $('#pm-out').insertAdjacentHTML('beforeend', outBox(k, l));
  const box = $(`#out-${k} .txt`); box.innerHTML = '<span class="pulse mut">Rédaction…</span>';
  try {
    outputs[k] = await aiStream({ maxTokens: 1000, system: 'Tu es un copywriter francophone spécialiste du lancement de produits. Pas de superlatifs creux, des bénéfices concrets. Réponds uniquement avec le contenu demandé.', prompt: `${consigne}\n\nProduit : ${prod.nom}\nLien : ${prod.url}\nDescription : ${prod.pitch}\nCible : ${prod.cible}\nTon : ${prod.ton}` }, (t) => { box.innerHTML = md(t); });
    store.set('promo-out', outputs); return true;
  } catch (e) { box.innerHTML = `<div class="err sm">${esc(e.message)}</div>`; return false; }
}

async function stripe() {
  const o = $('#pm-stripe-out'); o.innerHTML = '<span class="pulse">Lecture Stripe…</span>';
  try {
    const s = await api('/api/act/stripe', { keys: true, retries: 1 });
    const bal = (s.balance.available || []).map((b) => `${eur(b.amount / 100)} ${b.currency.toUpperCase()}`).join(' · ') || '—';
    const pend = (s.balance.pending || []).map((b) => `${eur(b.amount / 100)}`).join(' · ') || '—';
    const tot = (l) => (Array.isArray(l) ? l.reduce((a, x) => a + x.montant, 0) : 0);
    o.innerHTML = `<div class="kpis"><div><b>${bal}</b><span>disponible</span></div><div><b>${pend}</b><span>en attente</span></div>
      <div><b>${Array.isArray(s.comptes) ? s.comptes.length : '—'}</b><span>comptes affiliés</span></div><div><b>${eur(tot(s.commissions))}</b><span>commissions (30 dern.)</span></div></div>
      ${Array.isArray(s.comptes) && s.comptes.length ? `<table><thead><tr><th>Affilié</th><th>Actif</th></tr></thead><tbody>${s.comptes.map((c) => `<tr><td>${esc(c.nom || c.id)}</td><td>${c.actif ? '✅' : '⏳'}</td></tr>`).join('')}</tbody></table>` : ''}
      ${Array.isArray(s.transferts) && s.transferts.length ? `<table><thead><tr><th>Transfert</th><th>Montant</th></tr></thead><tbody>${s.transferts.slice(0, 10).map((t) => `<tr><td>${new Date(t.date * 1000).toLocaleDateString('fr-FR')} → ${esc(t.vers)}</td><td>${eur(t.montant)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  } catch (e) { o.innerHTML = `<div class="err sm">${esc(e.message)}</div>`; }
}

async function veille(silent) {
  const q = $('#pm-q').value.trim(); if (!q) return toast('Mot-clé requis', 'warn');
  store.set('veille-q', q);
  const o = $('#pm-veille-out'); if (!silent) o.innerHTML = '<span class="pulse mut">Recherche sur 4 sources…</span>';
  try {
    const r = await api(`/api/act/veille?q=${encodeURIComponent(q)}`, { retries: 1 });
    const seen = new Set(store.get('veille-seen', []));
    const all = Object.entries(r).flatMap(([src, v]) => (v.ok ? v.items.map((i) => ({ ...i, src })) : []))
      .filter((i) => i.titre).sort((a, b) => new Date(b.date) - new Date(a.date));
    const fresh = all.filter((i) => !seen.has(i.url)).length;
    store.set('veille-seen', [...new Set([...seen, ...all.map((i) => i.url)])].slice(-500));
    if (silent && fresh) toast(`Veille : ${fresh} nouvelle(s) mention(s)`, 'ok');
    o.innerHTML = `<div class="mut xs mt8">${Object.entries(r).map(([s, v]) => `${v.ok ? '🟢' : '🔴'} ${s}${v.ok ? ` (${v.items.length})` : ''}`).join(' · ')} — maj ${new Date().toLocaleTimeString('fr-FR')}</div>
      ${all.slice(0, 40).map((i) => `<a class="vitem ${seen.has(i.url) ? '' : 'new'}" href="${esc(i.url)}" target="_blank" rel="noopener"><span class="pill xs">${esc(i.src)}</span> ${esc(i.titre)}<div class="mut xs">${esc(i.auteur || '')} · ${i.date ? new Date(i.date).toLocaleString('fr-FR') : ''}</div></a>`).join('') || '<div class="mut sm">Aucune mention trouvée.</div>'}`;
  } catch (e) { if (!silent) o.innerHTML = `<div class="err sm">${esc(e.message)}</div>`; }
}
