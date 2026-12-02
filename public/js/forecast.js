// Brique 2 — Prévisionnel 3 ans + Dossier investisseur (export PDF via l'impression du navigateur)
import { $, $$, esc, eur, num, toast, aiStream, hasAI, md, store, download, toCSV, slug } from './core.js';
import { ACTIVITES, byNaf } from './catalog.js';
import { state } from './app.js';
import { compute } from './finance.js';
export { compute };

const COMMERCE = new Set(['Alimentaire', 'Équipement de la personne', 'Maison & jardin', 'High-tech', 'Loisirs & culture']);
let P = null; let aiText = '';

function defaults(naf, row) {
  const a = byNaf(naf) || ACTIVITES[0];
  const scan = state.scan;
  const prix = scan?.dvf?.local?.median || null;
  const score = row?.v?.score ?? 55;
  const vente = COMMERCE.has(a.grp);
  const invest = a.inv;
  const stock = vente ? Math.round((a.ca * a.etp * (1 - a.mb)) / 12) : 0;
  const besoin = invest + stock + 10000;
  const apport = Math.round(besoin * 0.3 / 1000) * 1000;
  return {
    naf: a.naf, projet: `${a.label}${scan ? ` à ${scan.target.nom}` : ''}`, ville: scan?.target?.nom || '', score,
    surface: a.surf, loyer: prix ? Math.round((prix * a.surf * 0.075) / 12 / 10) * 10 : Math.round(a.surf * 12),
    invest, stock, tresoDepart: 10000, apport, taux: 4.5, duree: 7, amortAns: 5,
    statut: 'sasu', remun: 1800, salaries: Math.max(0, Math.round((a.etp - 1) * 10) / 10), coutSal: 2550,
    ca1: Math.round((a.ca * a.etp * (0.7 + (score / 100) * 0.4) * 0.85) / 1000) * 1000, g2: 15, g3: 8,
    mb: Math.round(a.mb * 100), extPct: 6, extFixe: 7000, vente,
  };
}

const FIELDS = [
  ['projet', 'Nom du projet', 'text'], ['surface', 'Surface (m²)'], ['loyer', 'Loyer mensuel HT (€)'], ['invest', 'Investissement (travaux, matériel, fonds) €'],
  ['stock', 'Stock initial (€)'], ['tresoDepart', 'Trésorerie de départ (€)'], ['apport', 'Apport personnel (€)'], ['taux', 'Taux d\'emprunt (%)'], ['duree', 'Durée d\'emprunt (ans)'],
  ['ca1', 'CA année 1 HT (€)'], ['g2', 'Croissance année 2 (%)'], ['g3', 'Croissance année 3 (%)'], ['mb', 'Taux de marge brute (%)'],
  ['extPct', 'Charges externes variables (% CA)'], ['extFixe', 'Charges externes fixes / an (€)'], ['remun', 'Rémunération nette dirigeant / mois (€)'],
  ['salaries', 'Salariés (ETP)'], ['coutSal', 'Coût employeur / ETP / mois (€)'],
];

export function mountForecast(el, payload) {
  if (payload?.naf) { P = defaults(payload.naf, payload.row); aiText = ''; }
  if (!P) P = store.get('forecast') || defaults(state.scan?.rows?.[0]?.naf || '10.71C', state.scan?.rows?.[0]);
  el.innerHTML = `
    <section class="card">
      <label class="fld"><span>Activité (ratios français par code NAF)</span><select id="fc-naf">${ACTIVITES.map((a) => `<option value="${a.naf}" ${a.naf === P.naf ? 'selected' : ''}>${esc(a.label)} — ${a.naf}</option>`).join('')}</select></label>
      <label class="fld"><span>Statut</span><select id="fc-statut">
        <option value="sasu">SASU / SAS (assimilé salarié, IS)</option><option value="eurl">EURL / EI à l'IS (TNS)</option><option value="micro">Micro-entreprise</option></select></label>
      <details ${payload?.naf ? '' : 'open'}><summary>Hypothèses (${state.scan ? `pré-remplies depuis le scan de ${esc(state.scan.target.nom)}` : 'ratios moyens'})</summary>
        <div class="grid2">${FIELDS.map(([k, l, t]) => `<label class="fld"><span>${esc(l)}</span><input data-k="${k}" type="${t || 'number'}" inputmode="decimal" value="${esc(P[k])}"></label>`).join('')}</div>
      </details>
    </section>
    <section id="fc-out"></section>
    <section class="card">
      <div class="row wrap"><button id="fc-ai" class="btn ghost">✨ Synthèse investisseur (IA)</button><button id="fc-pdf" class="btn">📄 Dossier investisseur PDF</button><button id="fc-csv" class="btn ghost">CSV</button><button id="fc-reset" class="btn ghost sm">Réinitialiser</button></div>
      <div id="fc-ai-out" class="ai-out">${aiText ? md(aiText) : ''}</div>
    </section>`;
  $('#fc-statut', el).value = P.statut;
  $('#fc-naf', el).onchange = (e) => { P = defaults(e.target.value, state.scan?.rows?.find((r) => r.naf === e.target.value)); aiText = ''; mountForecast(el); };
  $('#fc-statut', el).onchange = (e) => { P.statut = e.target.value; update(); };
  $$('input[data-k]', el).forEach((i) => i.addEventListener('input', () => { P[i.dataset.k] = i.type === 'number' ? Number(i.value) || 0 : i.value; update(); }));
  $('#fc-reset', el).onclick = () => { P = defaults(P.naf, state.scan?.rows?.find((r) => r.naf === P.naf)); mountForecast(el); };
  $('#fc-pdf', el).onclick = printDossier;
  $('#fc-csv', el).onclick = () => { const R = compute(P); download(`previsionnel-${slug(P.projet)}.csv`, toCSV(LINES.map(([l, k]) => ({ l, a: R.years[0][k], b: R.years[1][k], c: R.years[2][k] })), [['Poste', 'l'], ['Année 1', (r) => Math.round(r.a)], ['Année 2', (r) => Math.round(r.b)], ['Année 3', (r) => Math.round(r.c)]])); };
  $('#fc-ai', el).onclick = async () => {
    if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages → Coffre', 'warn');
    const R = compute(P); const box = $('#fc-ai-out');
    box.innerHTML = '<span class="pulse mut">Rédaction en cours…</span>';
    try {
      aiText = await aiStream({ maxTokens: 1400, prompt: `Rédige la synthèse exécutive d'un dossier investisseur (banque/BPI) pour ce projet. Structure : ## Le projet, ## Le marché local (chiffres), ## Les chiffres clés, ## Pourquoi ça va marcher, ## Risques et parades. 350 mots max, ton factuel, aucun chiffre inventé.\n\nDONNÉES:\n${JSON.stringify(dossierData(R))}` }, (t) => { box.innerHTML = md(t); });
    } catch (e) { box.innerHTML = `<div class="err sm">${esc(e.message)}</div>`; }
  };
  update();
}

const LINES = [['Chiffre d\'affaires', 'CA'], ['Achats consommés', 'achats'], ['Marge brute', 'MB'], ['Loyer', 'loyer'], ['Charges externes', 'ext'], ['Salaires chargés', 'salaires'],
  ['Rémunération dirigeant', 'remunNet'], ['Cotisations dirigeant', 'cotis'], ['EBE', 'EBE'], ['Amortissements', 'amort'], ['Intérêts', 'int'], ['Résultat avant impôt', 'RCAI'],
  ['Impôt sur les sociétés', 'IS'], ['Résultat net', 'RN'], ['CAF', 'CAF'], ['Remboursement capital', 'cap'], ['Trésorerie fin d\'année', 'treso'], ['Seuil de rentabilité (CA)', 'seuil']];

function update() {
  store.set('forecast', P);
  const R = compute(P);
  const y1 = R.years[0];
  const bold = new Set(['MB', 'EBE', 'RN', 'treso']);
  $('#fc-out').innerHTML = `
    <div class="card">
      <div class="between"><h2>${esc(P.projet)}</h2><span class="pill ${R.verdict.startsWith('Non') ? 'bad' : 'go'}">${esc(R.verdict)}</span></div>
      <div class="kpis">
        <div><b>${eur(R.emprunt)}</b><span>emprunt</span></div><div><b>${eur(R.mens)}</b><span>mensualité</span></div>
        <div><b>${eur(y1.seuil)}</b><span>seuil de rentabilité A1</span></div><div><b>${y1.seuil ? num((y1.seuil / y1.CA) * 365) + ' j' : '—'}</b><span>point mort A1</span></div>
      </div>
      ${R.alerts.map((a) => `<div class="alert">⚠️ ${esc(a)}</div>`).join('')}
      <div class="scroll"><table class="fin"><thead><tr><th></th><th>Année 1</th><th>Année 2</th><th>Année 3</th></tr></thead><tbody>
        ${LINES.filter(([, k]) => !(P.statut === 'micro' && ['amort', 'IS', 'CAF', 'remunNet'].includes(k))).map(([l, k]) => `<tr class="${bold.has(k) ? 'b' : ''}"><td>${l}</td>${R.years.map((y) => `<td class="${y[k] < 0 ? 'neg' : ''}">${eur(y[k])}</td>`).join('')}</tr>`).join('')}
        ${P.statut === 'micro' ? `<tr class="b"><td>Revenu du dirigeant</td>${R.years.map((y) => `<td>${eur(y.revenuDirigeant)}</td>`).join('')}</tr>` : ''}
      </tbody></table></div>
      <p class="mut xs">Ratios indicatifs par code NAF (ordres de grandeur sectoriels), cotisations simplifiées (SASU ≈ 82 % du net, TNS ≈ 45 %, micro ${P.vente ? '12,3' : '21,2'} % du CA), IS 15 % jusqu'à 42 500 € puis 25 %. À valider avec un expert-comptable.</p>
    </div>`;
}

function dossierData(R) {
  const scan = state.scan; const row = scan?.rows?.find((r) => r.naf === P.naf);
  return {
    projet: P.projet, activite: byNaf(P.naf)?.label, naf: P.naf, statut: P.statut,
    marche: scan ? { ville: scan.target.nom, population: scan.target.population, departement: scan.target.depNom, villesMiroirs: scan.mirrors.map((m) => m.nom), etablissementsActuels: row?.actuel, etablissementsAttendus: row?.attendu, statut: row?.statut, scoreViabilite: row?.v?.score, tauxDefaillanceAnnuelPct: row?.v?.tauxDefaillance, prixLocalM2: scan.dvf?.local?.median } : null,
    financement: { investissement: P.invest, stock: P.stock, tresorerieDepart: P.tresoDepart, apport: P.apport, emprunt: Math.round(R.emprunt), taux: P.taux, duree: P.duree },
    annees: R.years.map((y, i) => ({ annee: i + 1, ca: Math.round(y.CA), margeBrute: Math.round(y.MB), ebe: Math.round(y.EBE), resultatNet: Math.round(y.RN), tresorerie: Math.round(y.treso) })),
    verdict: R.verdict, alertes: R.alerts,
  };
}

function printDossier() {
  const R = compute(P); const D = dossierData(R); const scan = state.scan; const row = scan?.rows?.find((r) => r.naf === P.naf);
  const root = $('#print-root');
  root.innerHTML = `
    <div class="p-cover"><div class="p-brand">MARKET RADAR</div><h1>${esc(P.projet)}</h1><p>Dossier investisseur · Prévisionnel 3 ans</p><p>${new Date().toLocaleDateString('fr-FR', { dateStyle: 'long' })}</p>
      <div class="p-verdict">${esc(R.verdict)}${row ? ` · Score de viabilité ${row.v.score}/100 (${esc(row.v.go)})` : ''}</div></div>
    ${aiText ? `<h2>Synthèse</h2><div>${md(aiText)}</div>` : ''}
    ${scan ? `<h2>Étude de marché — ${esc(scan.target.nom)}</h2><table><tbody>
      <tr><td>Population</td><td>${num(scan.target.population)} habitants (${esc(scan.target.depNom || scan.target.dep)})</td></tr>
      <tr><td>Villes de comparaison</td><td>${scan.mirrors.map((m) => `${esc(m.nom)} (${num(m.population)} hab.)`).join(', ')}</td></tr>
      ${row ? `<tr><td>Établissements actifs (SIRENE)</td><td>${row.actuel} ici pour ${num(row.attendu, 1)} attendus → ${esc(row.statut)}</td></tr>
      <tr><td>Santé du secteur (BODACC, 24 mois)</td><td>${row.v.tauxDefaillance != null ? `${num(row.v.tauxDefaillance, 2)} % de procédures collectives par an · ${num(row.v.dynamisme, 1)} création(s) par procédure` : 'n.c.'}</td></tr>` : ''}
      <tr><td>Prix des locaux commerciaux (DVF)</td><td>${scan.dvf?.local?.median ? `${eur(scan.dvf.local.median)}/m² (médiane de ${scan.dvf.local.n} ventes ${scan.dvf.annees.join('-')})` : 'pas de transaction récente'}</td></tr>
    </tbody></table>` : ''}
    <h2>Plan de financement initial</h2><table><tbody>
      <tr><td>Investissements</td><td>${eur(P.invest)}</td></tr><tr><td>Stock initial</td><td>${eur(P.stock)}</td></tr><tr><td>Trésorerie de départ</td><td>${eur(P.tresoDepart)}</td></tr>
      <tr class="b"><td>Besoin total</td><td>${eur(P.invest + P.stock + P.tresoDepart)}</td></tr>
      <tr><td>Apport personnel</td><td>${eur(P.apport)}</td></tr><tr><td>Emprunt bancaire (${P.taux} % sur ${P.duree} ans)</td><td>${eur(R.emprunt)} · mensualité ${eur(R.mens)}</td></tr>
    </tbody></table>
    <h2>Compte de résultat prévisionnel</h2><table><thead><tr><th></th><th>Année 1</th><th>Année 2</th><th>Année 3</th></tr></thead><tbody>
      ${LINES.map(([l, k]) => `<tr><td>${l}</td>${R.years.map((y) => `<td>${eur(y[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${R.alerts.length ? `<h2>Points de vigilance</h2><ul>${R.alerts.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
    <h2>Hypothèses</h2><p>Surface ${P.surface} m², loyer ${eur(P.loyer)}/mois, marge brute ${P.mb} %, charges externes ${P.extPct} % du CA + ${eur(P.extFixe)}/an, ${P.salaries} ETP salarié(s) à ${eur(P.coutSal)}/mois chargé, rémunération dirigeant ${eur(P.remun)} net/mois, statut ${P.statut.toUpperCase()}.</p>
    <p class="p-src">Sources : INSEE SIRENE (recherche-entreprises.api.gouv.fr), API Géo, BODACC (DILA), DVF (DGFiP / data.gouv.fr). Prévisionnel indicatif, à valider par un expert-comptable.</p>`;
  document.title = `Dossier investisseur — ${P.projet}`;
  setTimeout(() => { window.print(); document.title = 'Market Radar'; }, 150);
}
