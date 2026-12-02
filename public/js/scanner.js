// Brique 1 — Scanner de ville + Détecteur de manques + Grossistes
import { $, $$, esc, eur, num, toast, api, pool, store, download, toCSV, slug } from './core.js';
import { ACTIVITES, GROS_LABELS, byNaf } from './catalog.js';
import { computeGaps, viability } from './score.js';
import { state, go, entityCard, syncSave } from './app.js';

const D = 86400;
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
let filter = 'top';

export function mountScanner(el) {
  el.innerHTML = `
    <section class="card">
      <div class="row">
        <div class="ac"><input id="sc-q" type="search" placeholder="Ville ou code postal (ex : Dieppe, 76200)" autocomplete="off" enterkeyhint="search"><div id="sc-sugg" class="sugg"></div></div>
        <button id="sc-go" class="btn">Scanner</button>
      </div>
      <div class="row mt8"><button id="sc-loc" class="btn ghost sm">📍 Ma position</button><span class="mut sm">SIRENE · API Géo · BODACC · DVF — données officielles en direct</span></div>
    </section>
    <section id="sc-prog"></section>
    <section id="sc-res"></section>
    <section id="sc-hist"></section>`;
  const q = $('#sc-q', el); const sugg = $('#sc-sugg', el);
  let timer; let choices = [];
  q.addEventListener('input', () => {
    clearTimeout(timer);
    if (q.value.trim().length < 2) { sugg.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      try {
        choices = await api(`/api/data/communes?q=${encodeURIComponent(q.value.trim())}`, { ttl: D * 7, retries: 1 });
        sugg.innerHTML = choices.map((c, i) => `<button data-i="${i}">${esc(c.nom)} <span class="mut">${esc(c.cp || '')} · ${esc(c.depNom || c.dep)} · ${num(c.population)} hab.</span></button>`).join('');
      } catch { sugg.innerHTML = ''; }
    }, 250);
  });
  sugg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const c = choices[+b.dataset.i]; q.value = c.nom; sugg.innerHTML = ''; runScan(c); });
  const launch = async () => {
    sugg.innerHTML = '';
    const v = q.value.trim(); if (!v) return;
    try {
      const l = choices.length && choices[0].nom.toLowerCase() === v.toLowerCase() ? choices : await api(`/api/data/communes?q=${encodeURIComponent(v)}`, { ttl: D * 7 });
      if (!l.length) return toast(`Commune introuvable : ${v}`, 'err');
      runScan(l[0]);
    } catch (e) { toast(e.message, 'err'); }
  };
  $('#sc-go', el).onclick = launch;
  q.addEventListener('keydown', (e) => e.key === 'Enter' && launch());
  $('#sc-loc', el).onclick = () => {
    if (!navigator.geolocation) return toast('Géolocalisation indisponible', 'err');
    navigator.geolocation.getCurrentPosition(async (p) => {
      try { const c = await api(`/api/data/locate?lat=${p.coords.latitude}&lon=${p.coords.longitude}`); q.value = c.nom; runScan(c); } catch (e) { toast(e.message, 'err'); }
    }, () => toast('Position refusée', 'err'), { timeout: 10000 });
  };
  if (state.scan) render(state.scan); else renderHistory();
}

function progress(steps) {
  $('#sc-prog').innerHTML = `<div class="card"><div class="steps">${steps.map((s) => `<div class="step ${s.st}"><i></i><span>${esc(s.label)}</span><em>${esc(s.info || '')}</em></div>`).join('')}</div>
    ${steps.bar != null ? `<div class="bar"><b style="width:${steps.bar}%"></b></div>` : ''}</div>`;
}

export async function runScan(c) {
  if (state.busy) return toast('Un scan est déjà en cours', 'warn');
  state.busy = true; $('#sc-res').innerHTML = ''; $('#sc-hist').innerHTML = '';
  const steps = [
    { label: `Villes miroirs de ${c.nom}`, st: 'run' }, { label: 'Recensement SIRENE de la ville', st: 'wait' },
    { label: 'Recensement SIRENE des villes miroirs', st: 'wait' }, { label: 'Prix réels des locaux (DVF)', st: 'wait' },
    { label: 'Santé des secteurs (BODACC)', st: 'wait' }, { label: 'Score de viabilité', st: 'wait' },
  ];
  steps.bar = 2; progress(steps);
  const set = (i, st, info) => { steps[i].st = st; if (info != null) steps[i].info = info; progress(steps); };
  try {
    const m = await api(`/api/data/mirrors?code=${c.code}&n=4`, { ttl: D * 7 });
    const target = m.target; const mirrors = m.mirrors;
    set(0, 'ok', mirrors.map((x) => x.nom).join(', ')); set(1, 'run'); set(3, 'run');
    const dvfP = api(`/api/data/dvf?code=${target.code}`, { ttl: D * 7, timeout: 30000 })
      .then((d) => { set(3, 'ok', d.local.median ? `${eur(d.local.median)}/m² (${d.local.n} ventes)` : 'pas de vente de local récente'); return d; })
      .catch((e) => { set(3, 'warn', e.message); return null; });

    const nafs = ACTIVITES.map((a) => a.naf);
    const mcodes = mirrors.map((x) => x.code).join(',');
    const jobs = [...chunk(nafs, 10).map((ch) => ({ w: 't', ch })), ...chunk(nafs, 10).map((ch) => ({ w: 'm', ch }))];
    const tc = {}; const mc = {}; let done = 0;
    const res = await pool(jobs, 2, async (j) => {
      const d = await api(`/api/data/counts?commune=${j.w === 't' ? target.code : mcodes}&nafs=${j.ch.join(',')}`, { ttl: D * 3, timeout: 30000 });
      Object.assign(j.w === 't' ? tc : mc, d.counts);
      return d;
    }, (n, t) => { done = n; steps.bar = 5 + (n / t) * 70; if (n === t / 2) set(1, 'ok'); set(n <= t / 2 ? 1 : 2, 'run', `${n}/${t} lots`); });
    // relance individuelle des codes en échec
    const missing = jobs.flatMap((j) => j.ch.filter((n) => (j.w === 't' ? tc : mc)[n] == null).map((n) => ({ w: j.w, n })));
    for (const x of missing) {
      try { const d = await api(`/api/data/counts?commune=${x.w === 't' ? target.code : mcodes}&nafs=${x.n}`, { timeout: 20000 }); Object.assign(x.w === 't' ? tc : mc, d.counts); } catch {}
    }
    const failed = res.filter((r) => !r.ok).length;
    set(1, 'ok', `${Object.keys(tc).length}/${nafs.length} activités`); set(2, failed ? 'warn' : 'ok', `${Object.keys(mc).length}/${nafs.length} activités`);

    const mirPop = mirrors.reduce((s, x) => s + x.population, 0);
    const gaps = computeGaps({ population: target.population, counts: tc }, { population: mirPop, n: mirrors.length, counts: mc });
    const top = gaps.filter((g) => g.attendu >= 0.7 && g.manque > 0).slice(0, 12);

    set(4, 'run');
    const depCounts = {};
    await pool(chunk(top.map((g) => g.naf), 10), 2, async (ch) => Object.assign(depCounts, (await api(`/api/data/counts?departement=${target.dep}&nafs=${ch.join(',')}`, { ttl: D * 3, timeout: 30000 })).counts));
    const bod = {};
    await pool(top, 3, async (g) => { bod[g.naf] = await api(`/api/data/bodacc?dep=${target.dep}&kw=${encodeURIComponent(byNaf(g.naf).kw)}&months=24`, { ttl: D }); },
      (n, t) => { steps.bar = 75 + (n / t) * 20; set(4, 'run', `${n}/${t} secteurs`); });
    set(4, Object.keys(bod).length === top.length ? 'ok' : 'warn', `${Object.keys(bod).length} secteurs analysés`);

    const dvf = await dvfP;
    set(5, 'run');
    const prixLocal = dvf?.local?.median || null;
    const rows = gaps.map((g) => ({ ...g, v: viability(g, { bodacc: bod[g.naf], depCount: depCounts[g.naf], prixLocal }), bodacc: bod[g.naf] || null, depCount: depCounts[g.naf] ?? null }));
    rows.sort((a, b) => b.v.score - a.v.score);
    steps.bar = 100; set(5, 'ok');
    const scan = { id: `${target.code}-${Date.now()}`, date: new Date().toISOString(), target, mirrors, dvf, rows };
    state.scan = scan;
    const hist = store.get('scans', []).filter((s) => s.target.code !== target.code);
    store.set('scans', [scan, ...hist].slice(0, 12));
    syncSave('scan', scan);
    setTimeout(() => ($('#sc-prog').innerHTML = ''), 900);
    render(scan);
  } catch (e) {
    toast(e.message, 'err', 6000);
    $('#sc-prog').innerHTML = `<div class="card err">Scan interrompu : ${esc(e.message)}<br><button class="btn sm mt8" id="sc-retry">Relancer</button></div>`;
    $('#sc-retry').onclick = () => runScan(c);
  } finally { state.busy = false; }
}

function cls(score) { return score >= 60 ? 'go' : score >= 45 ? 'warn' : 'bad'; }

function render(scan) {
  const { target: t, mirrors, dvf, rows } = scan;
  const opp = rows.filter((r) => r.attendu >= 0.7 && r.manque > 0);
  const goN = opp.filter((r) => r.v.go === 'GO').length;
  const grps = [...new Set(rows.map((r) => r.grp))];
  const shown = filter === 'top' ? opp.slice(0, 15) : filter === 'go' ? opp.filter((r) => r.v.go === 'GO') : rows.filter((r) => r.grp === filter);
  $('#sc-res').innerHTML = `
    <div class="card">
      <div class="between"><div><h2>${esc(t.nom)} <span class="mut">(${esc(t.dep)})</span></h2><div class="mut sm">${esc(t.depNom || '')} · ${esc(t.regNom || '')} · scan du ${new Date(scan.date).toLocaleString('fr-FR')}</div></div>
      <div class="col"><button class="btn ghost sm" id="sc-csv">CSV</button><button class="btn ghost sm" id="sc-new">Nouveau</button></div></div>
      <div class="kpis">
        <div><b>${num(t.population)}</b><span>habitants</span></div>
        <div><b>${goN}</b><span>secteurs GO</span></div>
        <div><b>${dvf?.local?.median ? eur(dvf.local.median) : '—'}</b><span>local €/m² (DVF)</span></div>
        <div><b>${dvf?.appartement?.median ? eur(dvf.appartement.median) : '—'}</b><span>appart. €/m²</span></div>
      </div>
      <div class="mut sm mt8">Villes miroirs : ${mirrors.map((m) => `${esc(m.nom)} (${esc(m.dep)}, ${num(m.population)} hab.)`).join(' · ')}</div>
    </div>
    <div class="chips">${[['top', 'Top manques'], ['go', 'GO uniquement'], ...grps.map((g) => [g, g])].map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${esc(k)}">${esc(l)}</button>`).join('')}</div>
    <div id="sc-cards">${shown.map((r) => card(r, t)).join('') || '<div class="card mut">Aucun secteur dans ce filtre.</div>'}</div>
    <details class="card"><summary>Tableau complet (${rows.length} activités)</summary>
      <div class="scroll"><table><thead><tr><th>Activité</th><th>Ici</th><th>Attendu</th><th>Statut</th><th>Score</th></tr></thead><tbody>
      ${[...rows].sort((a, b) => b.manque - a.manque).map((r) => `<tr><td>${esc(r.label)}</td><td>${r.actuel}</td><td>${num(r.attendu, 1)}</td><td><span class="pill ${r.statut === 'MARCHÉ SATURÉ' ? 'bad' : r.deficit > 0 ? 'go' : ''}">${esc(r.statut)}</span></td><td>${r.v.score}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="mut sm">Méthode : densité moyenne d'établissements actifs (SIRENE) dans les villes miroirs ramenée à la population de ${esc(t.nom)}. Score = manque (60) + santé BODACC du secteur dans le département sur 24 mois (25) + coût d'implantation DVF (15). Les chaînes multi-sites comptent pour une entreprise.</p>
    </details>`;
  $$('.chip', $('#sc-res')).forEach((b) => (b.onclick = () => { filter = b.dataset.f; render(scan); }));
  $('#sc-new').onclick = () => { state.scan = null; $('#sc-res').innerHTML = ''; $('#sc-q').value = ''; $('#sc-q').focus(); renderHistory(); };
  $('#sc-csv').onclick = () => download(`market-radar-${slug(t.nom)}.csv`, toCSV(rows, [
    ['Ville', () => t.nom], ['NAF', 'naf'], ['Activité', 'label'], ['Statut', 'statut'], ['Score', (r) => r.v.score], ['Décision', (r) => r.v.go],
    ['Actifs locaux', 'actuel'], ['Attendus', 'attendu'], ['Moyenne miroirs', 'moyMiroir'], ['Taux défaillance %/an', (r) => r.v.tauxDefaillance ?? ''],
    ['Créations/procédures', (r) => r.v.dynamisme ?? ''], ['Prix local €/m²', () => dvf?.local?.median ?? ''],
  ]));
  $('#sc-cards').addEventListener('click', onCardAction);
}

function card(r, t) {
  const a = byNaf(r.naf); const v = r.v;
  return `<article class="card opp" data-naf="${r.naf}">
    <div class="between"><div><h3>${esc(r.label)}${r.reg ? ' <span class="pill sm">réglementé</span>' : ''}</h3>
      <div class="mut sm">NAF ${r.naf} · ici <b>${r.actuel}</b> · attendu <b>${num(r.attendu, 1)}</b> · moyenne miroir ${num(r.moyMiroir, 1)}</div></div>
      <div class="score ${cls(v.score)}"><b>${v.score}</b><span>${v.go}</span></div></div>
    <div class="mt8"><span class="pill ${r.deficit > 0 ? 'go' : 'bad'}">${esc(r.statut)}</span>
      ${v.tauxDefaillance != null ? `<span class="pill">défaillance ${num(v.tauxDefaillance, 2)} %/an</span>` : ''}
      ${v.dynamisme != null ? `<span class="pill">${num(v.dynamisme, 1)} création(s) / procédure</span>` : ''}</div>
    <div class="breakdown"><i style="flex:${v.detail.manque}" title="Manque">${v.detail.manque}</i><i style="flex:${v.detail.sante}" title="Santé">${v.detail.sante}</i><i style="flex:${v.detail.cout}" title="Coût">${v.detail.cout}</i><i style="flex:${Math.max(0, 100 - v.score)}" class="rest"></i></div>
    <div class="mut xs">manque ${v.detail.manque}/60 · santé ${v.detail.sante}/25 · coût ${v.detail.cout}/15</div>
    <div class="row mt8 wrap">
      <button class="btn sm" data-a="gros">Grossistes</button>
      <button class="btn ghost sm" data-a="conc">Concurrents (${r.actuel})</button>
      <button class="btn ghost sm" data-a="prev">Prévisionnel →</button>
      <button class="btn ghost sm" data-a="pros">Clients →</button>
    </div>
    <div class="panel"></div>
  </article>`;
}

async function onCardAction(e) {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const art = b.closest('article'); const naf = art.dataset.naf; const panel = $('.panel', art);
  const t = state.scan.target; const row = state.scan.rows.find((r) => r.naf === naf);
  if (b.dataset.a === 'prev') return go('forecast', { naf, row });
  if (b.dataset.a === 'pros') return go('prospect', { commune: t });
  const isGros = b.dataset.a === 'gros';
  if (panel.dataset.open === b.dataset.a) { panel.innerHTML = ''; panel.dataset.open = ''; return; }
  panel.dataset.open = b.dataset.a;
  panel.innerHTML = '<div class="mut sm mt8 pulse">Extraction SIRENE en direct…</div>';
  try {
    const list = isGros
      ? await api(`/api/data/grossistes?naf=${naf}&dep=${t.dep}&reg=${t.reg}`, { ttl: D * 3, timeout: 40000 })
      : await api(`/api/data/entreprises?commune=${t.code}&naf=${naf}&max=40`, { ttl: D, timeout: 30000 });
    const a = byNaf(naf);
    const title = isGros ? `Grossistes : ${(a.gros || []).map((g) => GROS_LABELS[g] || g).join(', ')}` : `Concurrents actifs à ${t.nom}`;
    state.lastEntities = { type: isGros ? 'grossiste' : 'concurrent', naf, list };
    panel.innerHTML = `<div class="between mt8"><b class="accent sm">${esc(title)} — ${list.length}</b>
      <button class="btn ghost xs" data-csv>CSV</button></div>
      ${list.length ? list.map((x) => entityCard(x, isGros)).join('') : '<div class="mut sm">Aucun établissement actif trouvé (ou tous opposés à la prospection).</div>'}`;
    $('[data-csv]', panel).onclick = () => download(`${isGros ? 'grossistes' : 'concurrents'}-${slug(a.label)}-${slug(t.nom)}.csv`, toCSV(list, [
      ['Nom', 'nom'], ['Enseigne', 'enseigne'], ['SIREN', 'siren'], ['NAF', 'naf'], ['Famille', (x) => GROS_LABELS[x.famille] || ''], ['Portée', 'portee'],
      ['Effectif', 'effectif'], ['Adresse', 'adresse'], ['Dirigeant', (x) => x.dirigeants?.[0]?.nom || ''], ['Qualité', (x) => x.dirigeants?.[0]?.qualite || ''], ['Fiche', 'fiche'],
    ]));
    syncSave('entities', { type: state.lastEntities.type, naf, commune: t.code, list });
  } catch (err) { panel.innerHTML = `<div class="err sm mt8">${esc(err.message)}</div>`; }
}

function renderHistory() {
  const h = store.get('scans', []);
  if (!h.length) { $('#sc-hist').innerHTML = `<div class="card mut sm">Tape une ville pour lancer le scan : l'appli compare ses commerces à ceux de 4 villes de même taille, puis classe les manques par score de viabilité.</div>`; return; }
  $('#sc-hist').innerHTML = `<div class="card"><h3>Scans récents</h3>${h.map((s, i) => `<button class="hist" data-i="${i}"><b>${esc(s.target.nom)}</b> <span class="mut sm">${new Date(s.date).toLocaleDateString('fr-FR')} · ${s.rows.filter((r) => r.v.go === 'GO' && r.manque > 0).length} GO</span></button>`).join('')}</div>`;
  $$('.hist', $('#sc-hist')).forEach((b) => (b.onclick = () => { state.scan = h[+b.dataset.i]; $('#sc-hist').innerHTML = ''; render(state.scan); }));
}
