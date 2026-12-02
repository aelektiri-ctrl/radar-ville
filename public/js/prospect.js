// Brique 3 — Moteur de prospection par salves (clients, recruteurs, sponsors)
import { $, $$, esc, num, toast, api, pool, store, download, toCSV, slug, aiStream, hasAI, vault, copy } from './core.js';
import { ACTIVITES, SECTIONS, byNaf } from './catalog.js';
import { state, entityCard, trackSalve, syncSave } from './app.js';

const STATUTS = ['à contacter', 'envoyé', 'relancé', 'répondu', 'RDV', 'gagné', 'perdu'];
let C = store.get('campaign') || null; // { commune, mode, cible, items:[], subject, body }
const save = () => { store.set('campaign', C); };

const TPL = {
  clients: { subject: 'Proposition pour {{entreprise}}', body: 'Bonjour {{dirigeant}},\n\nJe me permets de vous contacter car j\'accompagne les entreprises de {{ville}} dans votre secteur ({{activite}}).\n\n[Ta proposition en 2 phrases]\n\nSeriez-vous disponible 15 minutes cette semaine ?\n\nBien cordialement,\n[Ton nom] — [Ton téléphone]\n\nPour ne plus recevoir de message de ma part, répondez simplement STOP.' },
  recruteurs: { subject: 'Votre recrutement à {{ville}}', body: 'Bonjour,\n\nJ\'ai vu que {{entreprise}} recrute en ce moment ({{postes}}).\n\n[Ta solution : main-d\'œuvre, sous-traitance, outil…]\n\nPuis-je vous appeler 10 minutes ?\n\nBien cordialement,\n[Ton nom]\n\nRépondez STOP pour ne plus être contacté.' },
  sponsors: { subject: 'Partenariat local — [Nom du club]', body: 'Bonjour {{dirigeant}},\n\nJe suis [rôle] au [Nom du club], qui fait jouer [X] jeunes autour de {{ville}}.\n\nNous cherchons quelques partenaires locaux comme {{entreprise}} pour la saison : visibilité sur les maillots, les réseaux du club et lors des matchs, à partir de [montant] €.\n\nJe peux passer vous présenter le dossier en 10 minutes.\n\nSportivement,\n[Ton nom] — [Téléphone]\n\nRépondez STOP pour ne plus être contacté.' },
};

export function mountProspect(el, payload) {
  if (payload?.commune) {
    C = { commune: payload.commune, mode: 'clients', cible: payload.naf ? `naf:${payload.naf}` : 'section:G', items: [], ...TPL.clients };
    save();
  }
  const cm = C?.commune || state.scan?.target || null;
  const mode = C?.mode || 'clients';
  el.innerHTML = `
    <section class="card">
      <div class="seg" id="pr-mode">${[['clients', 'Clients B2B'], ['recruteurs', 'Recruteurs'], ['sponsors', 'Sponsors']].map(([k, l]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="ac mt8"><input id="pr-city" type="search" placeholder="Ville (ex : Rouen)" value="${esc(cm ? cm.nom : '')}" autocomplete="off"><div id="pr-sugg" class="sugg"></div></div>
      <div id="pr-target" class="mt8"></div>
      <div class="row mt8"><button id="pr-run" class="btn">Extraire 50 prospects</button><button id="pr-bg" class="btn ghost sm" title="Ville complète, en tâche de fond sur GitHub Actions">Salve ville complète ⚙️</button></div>
      <p class="mut xs">Prospection B2B : les entreprises ayant fait opposition à la prospection commerciale (SIRENE) sont exclues automatiquement. Chaque message contient un moyen simple de s'opposer.</p>
    </section>
    <section id="pr-list"></section>`;
  let commune = cm; let choices = [];
  const city = $('#pr-city', el); const sugg = $('#pr-sugg', el); let tm;
  city.addEventListener('input', () => {
    clearTimeout(tm);
    tm = setTimeout(async () => {
      if (city.value.trim().length < 2) return (sugg.innerHTML = '');
      try { choices = await api(`/api/data/communes?q=${encodeURIComponent(city.value.trim())}`, { ttl: 604800, retries: 1 }); sugg.innerHTML = choices.map((c, i) => `<button data-i="${i}">${esc(c.nom)} <span class="mut">${esc(c.cp || '')} · ${num(c.population)} hab.</span></button>`).join(''); } catch {}
    }, 250);
  });
  sugg.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; commune = choices[+b.dataset.i]; city.value = commune.nom; sugg.innerHTML = ''; };
  let curMode = mode;
  const renderTarget = () => {
    const cible = C?.cible || 'section:F';
    $('#pr-target', el).innerHTML = curMode === 'recruteurs'
      ? `<label class="fld"><span>Métier / mots-clés (France Travail)</span><input id="pr-kw" placeholder="ex : maçon, BTP, cariste" value="${esc(C?.kw || '')}"></label><label class="fld"><span>Rayon (km)</span><input id="pr-dist" type="number" value="${C?.dist || 15}"></label>`
      : `<label class="fld"><span>${curMode === 'sponsors' ? 'Secteurs sponsors (entreprises 10+ salariés du département)' : 'Cible'}</span><select id="pr-cible">
          <optgroup label="Grands secteurs">${Object.entries(SECTIONS).map(([k, l]) => `<option value="section:${k}" ${cible === `section:${k}` ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
          <optgroup label="Activité précise">${ACTIVITES.map((a) => `<option value="naf:${a.naf}" ${cible === `naf:${a.naf}` ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</optgroup>
          ${curMode === 'sponsors' ? '<option value="all" ' + (cible === 'all' ? 'selected' : '') + '>Tous secteurs</option>' : ''}</select></label>`;
  };
  renderTarget();
  $('#pr-mode', el).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; curMode = b.dataset.m; $$('#pr-mode button').forEach((x) => x.classList.toggle('on', x === b)); renderTarget(); };

  $('#pr-run', el).onclick = async () => {
    if (!commune) { if (!city.value.trim()) return toast('Choisis une ville', 'warn'); try { commune = (await api(`/api/data/communes?q=${encodeURIComponent(city.value.trim())}`))[0]; } catch (e) { return toast(e.message, 'err'); } }
    if (!commune) return toast('Ville introuvable', 'err');
    const btn = $('#pr-run', el); btn.disabled = true; btn.textContent = 'Extraction…';
    try {
      let items = [];
      const cible = $('#pr-cible', el)?.value;
      if (curMode === 'recruteurs') {
        const kw = $('#pr-kw', el).value.trim(); const dist = Number($('#pr-dist', el).value) || 15;
        const r = await api(`/api/act/recruteurs?commune=${commune.code}&q=${encodeURIComponent(kw)}&distance=${dist}`, { keys: true, timeout: 30000 });
        items = r.entreprises.slice(0, 50).map((x) => ({ nom: x.nom, offres: x.offres, postes: x.postes, ville: commune.nom }));
        C = { commune, mode: curMode, kw, dist, items: [], ...TPL.recruteurs, total: r.total };
        // rapprochement SIRENE pour récupérer SIREN + dirigeant
        await pool(items, 3, async (it) => {
          const l = await api(`/api/data/entreprises?departement=${commune.dep}&q=${encodeURIComponent(it.nom)}&max=1`, { ttl: 86400, retries: 1 }).catch(() => []);
          if (l[0]) Object.assign(it, { ...l[0], nom: it.nom, sirene: l[0].nom });
        });
      } else {
        const [k, v] = (cible || 'all').split(':');
        const p = new URLSearchParams({ max: curMode === 'sponsors' ? 100 : 50 });
        if (curMode === 'sponsors') { p.set('departement', commune.dep); p.set('sponsors', '1'); if (commune.centre) { p.set('lon', commune.centre[0]); p.set('lat', commune.centre[1]); } p.set('rayon', 20); } else p.set('commune', commune.code);
        if (k === 'section') p.set('section', v); if (k === 'naf') p.set('naf', v);
        items = await api(`/api/data/entreprises?${p}`, { ttl: 86400, timeout: 40000 });
        if (curMode === 'sponsors') items = items.filter((x) => x.effectifMin >= 10).slice(0, 50);
        C = { commune, mode: curMode, cible, items: [], ...TPL[curMode] };
      }
      C.items = items.map((x) => ({ ...x, statut: 'à contacter', email: x.email || '', sel: true }));
      save(); syncSave('entities', { type: curMode === 'sponsors' ? 'sponsor' : 'prospect', commune: commune.code, list: C.items });
      toast(`${C.items.length} prospects extraits`, 'ok');
      renderList();
    } catch (e) { toast(e.message, 'err', 6000); } finally { btn.disabled = false; btn.textContent = 'Extraire 50 prospects'; }
  };

  $('#pr-bg', el).onclick = async () => {
    if (!commune) return toast('Choisis une ville', 'warn');
    const cible = $('#pr-cible', el)?.value || 'all';
    try {
      const r = await api('/api/act/dispatch', { method: 'POST', keys: true, retries: 0, body: { task: 'prospection', params: { commune: commune.code, departement: commune.dep, cible, mode: curMode, max: 500 } } });
      trackSalve(r.key, `Prospection complète ${commune.nom}`);
    } catch (e) { toast(e.message, 'err', 6000); }
  };
  renderList();
}

function assertMessageReady(subject, body) {
  const u = `${subject}\n${body}`.match(/\[[^\]]+\]|\{\{[^}]+\}\}/g);
  if (u) throw new Error(`Envoi bloqué : champs non remplis (${[...new Set(u)].join(', ')})`);
}
const fill = (s, it) => s.replace(/{{entreprise}}/g, it.enseigne || it.nom || '').replace(/{{dirigeant}}/g, it.dirigeants?.[0]?.nom ? `${it.dirigeants[0].nom}` : 'Madame, Monsieur')
  .replace(/{{ville}}/g, C.commune?.nom || '').replace(/{{activite}}/g, byNaf(it.naf)?.label || it.naf || 'votre activité').replace(/{{postes}}/g, (it.postes || []).join(', '));

function renderList() {
  const box = $('#pr-list'); if (!box) return;
  if (!C?.items?.length) { box.innerHTML = ''; return; }
  const sel = C.items.filter((i) => i.sel);
  const counts = STATUTS.map((s) => [s, C.items.filter((i) => i.statut === s).length]).filter(([, n]) => n);
  box.innerHTML = `
    <div class="card">
      <div class="between"><h3>${C.items.length} prospects · ${esc(C.commune.nom)}${C.total ? ` · ${num(C.total)} offres` : ''}</h3><button class="btn ghost xs" id="pr-csv">CSV</button></div>
      <div class="chips">${counts.map(([s, n]) => `<span class="pill">${esc(s)} : ${n}</span>`).join('')}</div>
      <div class="row mt8 wrap"><button class="btn ghost xs" id="pr-all">Tout / rien</button><button class="btn ghost sm" id="pr-enrich">🔎 Trouver e-mails (${sel.length})</button><button class="btn ghost sm" id="pr-ai">✨ Personnaliser (IA)</button></div>
    </div>
    <div class="card">
      <h3>Message</h3>
      <label class="fld"><span>Objet</span><input id="pr-subj" value="${esc(C.subject)}"></label>
      <label class="fld"><span>Corps — variables : {{entreprise}} {{dirigeant}} {{ville}} {{activite}} {{postes}}</span><textarea id="pr-body" rows="9">${esc(C.body)}</textarea></label>
      <div class="row wrap"><button class="btn" id="pr-salve">🚀 Envoyer la salve (${sel.filter((i) => i.email).length} avec e-mail)</button></div>
      <p class="mut xs">La salve part depuis GitHub Actions via ton compte Brevo (secret BREVO_API_KEY), une par une, espacées de 20 s. Sans Brevo, utilise ✉️ sur chaque fiche : ta messagerie s'ouvre avec le message prêt.</p>
    </div>
    <div id="pr-items">${C.items.map((it, i) => `
      <div class="pitem ${it.sel ? '' : 'off'}" data-i="${i}">
        <label class="chk"><input type="checkbox" ${it.sel ? 'checked' : ''} data-sel></label>
        <div class="grow">${entityCard(it, false, true)}
          ${it.offres ? `<div class="mut xs">${it.offres} offre(s) : ${esc((it.postes || []).join(', '))}</div>` : ''}
          <div class="row mt4 wrap"><input class="sm" data-email placeholder="e-mail" value="${esc(it.email)}" inputmode="email">
            <select class="sm" data-st>${STATUTS.map((s) => `<option ${s === it.statut ? 'selected' : ''}>${s}</option>`).join('')}</select>
            <button class="btn ghost xs" data-mail>✉️</button><button class="btn ghost xs" data-copy>📋</button></div>
          ${it.tels?.length ? `<div class="xs">📞 ${it.tels.map((t) => `<a href="tel:${esc(t)}">${esc(t)}</a>`).join(' · ')}</div>` : ''}
          ${it.msg ? '<div class="xs accent">✨ message personnalisé prêt</div>' : ''}
        </div></div>`).join('')}</div>`;
  $('#pr-subj').oninput = (e) => { C.subject = e.target.value; save(); };
  $('#pr-body').oninput = (e) => { C.body = e.target.value; save(); };
  $('#pr-all').onclick = () => { const v = !C.items.every((i) => i.sel); C.items.forEach((i) => (i.sel = v)); save(); renderList(); };
  $('#pr-csv').onclick = () => download(`prospects-${slug(C.commune.nom)}.csv`, toCSV(C.items, [['Nom', 'nom'], ['Enseigne', 'enseigne'], ['SIREN', 'siren'], ['NAF', 'naf'], ['Effectif', 'effectif'], ['Adresse', 'adresse'],
    ['Dirigeant', (x) => x.dirigeants?.[0]?.nom || ''], ['Qualité', (x) => x.dirigeants?.[0]?.qualite || ''], ['E-mail', 'email'], ['Téléphones', (x) => (x.tels || []).join(' ')], ['Statut', 'statut'], ['Fiche', 'fiche']]));
  $('#pr-items').onclick = onItem; $('#pr-items').onchange = onItem;
  $('#pr-enrich').onclick = enrich; $('#pr-ai').onclick = personalize; $('#pr-salve').onclick = salve;
}

function onItem(e) {
  const row = e.target.closest('.pitem'); if (!row) return; const it = C.items[+row.dataset.i];
  if (e.type === 'change' && e.target.matches('[data-sel]')) { it.sel = e.target.checked; row.classList.toggle('off', !it.sel); }
  if (e.type === 'change' && e.target.matches('[data-email]')) it.email = e.target.value.trim();
  if (e.type === 'change' && e.target.matches('[data-st]')) it.statut = e.target.value;
  const subj = fill(C.subject, it); const body = it.msg || fill(C.body, it);
  if (e.type === 'click' && e.target.matches('[data-mail]')) { try { assertMessageReady(subj, body); } catch (er) { return toast(er.message, 'err', 6000); } window.location.href = `mailto:${encodeURIComponent(it.email || '')}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`; if (it.statut === 'à contacter') it.statut = 'envoyé'; }
  if (e.type === 'click' && e.target.matches('[data-copy]')) copy(`${subj}\n\n${body}`);
  save();
}

async function enrich() {
  if (!vault.get('firecrawl')) return toast('Ajoute ta clé Firecrawl dans Réglages → Coffre', 'warn');
  const todo = C.items.filter((i) => i.sel && !i.email && !i.enriched);
  if (!todo.length) return toast('Rien à enrichir', 'info');
  const btn = $('#pr-enrich'); btn.disabled = true;
  await pool(todo, 2, async (it) => {
    const r = await api('/api/act/enrich', { method: 'POST', keys: true, retries: 1, timeout: 40000, body: { nom: it.enseigne || it.nom, ville: it.ville || C.commune.nom } });
    it.enriched = true; it.email = r.emails[0] || ''; it.emails = r.emails; it.tels = r.telephones; it.site = r.sites[0]?.url;
  }, (n, t) => { btn.textContent = `🔎 ${n}/${t}…`; save(); });
  save(); renderList(); toast(`${todo.filter((i) => i.email).length}/${todo.length} e-mails trouvés`, 'ok');
}

async function personalize() {
  if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages → Coffre', 'warn');
  const todo = C.items.filter((i) => i.sel).slice(0, 50);
  const btn = $('#pr-ai'); btn.disabled = true;
  let n = 0;
  for (const it of todo) {
    btn.textContent = `✨ ${++n}/${todo.length}…`;
    try {
      it.msg = (await aiStream({ maxTokens: 500, system: 'Tu écris des e-mails de prospection B2B en français : courts (120 mots max), personnels, sans flatterie, une seule demande claire. Tu ne réponds que par le corps du message.', prompt: `Modèle à adapter :\n${C.body}\n\nDestinataire : ${JSON.stringify({ entreprise: it.enseigne || it.nom, dirigeant: it.dirigeants?.[0], activite: byNaf(it.naf)?.label || it.naf, effectif: it.effectif, ville: it.ville || C.commune.nom, creation: it.creation, postes: it.postes })}\nGarde la ligne STOP finale.` }, () => {})).trim();
      save();
    } catch (e) { toast(e.message, 'err'); break; }
  }
  btn.disabled = false; renderList();
}

async function salve() {
  const msgs = C.items.filter((i) => i.sel && i.email).map((it) => ({ to: it.email, name: it.nom, subject: fill(C.subject, it), body: it.msg || fill(C.body, it) }));
  if (!msgs.length) return toast('Aucun prospect sélectionné avec e-mail', 'warn');
  try { msgs.forEach((m) => assertMessageReady(m.subject, m.body)); } catch (er) { return toast(er.message, 'err', 6000); }
  if (!confirm(`Envoyer ${msgs.length} e-mails maintenant via GitHub Actions + Brevo ?`)) return;
  try {
    for (let i = 0; i < msgs.length; i += 25) {
      const r = await api('/api/act/dispatch', { method: 'POST', keys: true, retries: 0, body: { task: 'envoi', params: { from: vault.get('sender') || '', messages: msgs.slice(i, i + 25) } } });
      trackSalve(r.key, `Salve e-mails ${C.commune.nom} (${Math.min(25, msgs.length - i)})`);
    }
    C.items.forEach((it) => { if (it.sel && it.email && it.statut === 'à contacter') it.statut = 'envoyé'; });
    save(); renderList();
  } catch (e) { toast(e.message, 'err', 6000); }
}
