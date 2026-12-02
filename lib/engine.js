// Moteur partagé : utilisé par les routes Vercel (api/*) ET par les salves GitHub Actions (scripts/*).
// Aucune dépendance : fetch natif Node 18+. Chaque appel a un timeout, des retries avec backoff et un repli propre.
import { ACTIVITES, TRANCHES, byNaf } from '../public/js/catalog.js';

const UA = 'RadarVille/1.0 (+https://github.com/aelektiri-ctrl/radar-ville)';
const RE = 'https://recherche-entreprises.api.gouv.fr/search';
const GEO = 'https://geo.api.gouv.fr';
const BODACC = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records';

export class UpstreamError extends Error {
  constructor(msg, status = 502, source = '') { super(msg); this.status = status; this.source = source; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchRetry(url, { timeout = 8000, retries = 2, headers = {}, method = 'GET', body, source = '' } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(url, { method, body, headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: ctrl.signal });
      clearTimeout(t);
      if (r.status === 429 || r.status >= 500) {
        const ra = Number(r.headers.get('retry-after'));
        lastErr = new UpstreamError(`${source || 'source'} : HTTP ${r.status}`, r.status === 429 ? 429 : 502, source);
        if (i < retries) { await sleep(Math.min(ra ? ra * 1000 : 500 * 2 ** i + Math.random() * 300, 3000)); continue; }
        throw lastErr;
      }
      return r;
    } catch (e) {
      clearTimeout(t);
      lastErr = e instanceof UpstreamError ? e : new UpstreamError(`${source || 'source'} : ${e.name === 'AbortError' ? 'délai dépassé' : e.message}`, 504, source);
      if (i < retries) { await sleep(400 * 2 ** i); continue; }
    }
  }
  throw lastErr;
}

export async function getJSON(url, opts = {}) {
  const r = await fetchRetry(url, opts);
  if (!r.ok) {
    let detail = '';
    try { detail = (await r.text()).slice(0, 200); } catch {}
    throw new UpstreamError(`${opts.source || 'source'} : HTTP ${r.status} ${detail}`, r.status === 404 ? 404 : 502, opts.source);
  }
  return r.json();
}

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();

// ───────────────────────── Géographie ─────────────────────────
const COMMUNE_FIELDS = 'nom,code,population,codeDepartement,codeRegion,centre,codesPostaux,departement,region';

export async function searchCommunes(q) {
  q = String(q || '').trim();
  if (!q) return [];
  const p = /^\d{5}$/.test(q) ? { codePostal: q } : /^\d[\dAB]\d{3}$/i.test(q) ? null : { nom: q, boost: 'population' };
  if (!p) return [await commune(q)];
  const list = await getJSON(`${GEO}/communes?${qs({ ...p, fields: COMMUNE_FIELDS, limit: 8 })}`, { source: 'API Géo' });
  return list.map(normCommune).sort((a, b) => b.population - a.population);
}

export async function commune(code) {
  return normCommune(await getJSON(`${GEO}/communes/${encodeURIComponent(code)}?fields=${COMMUNE_FIELDS}`, { source: 'API Géo' }));
}

function normCommune(c) {
  return {
    code: c.code, nom: c.nom, population: c.population || 0, dep: c.codeDepartement, reg: c.codeRegion,
    depNom: c.departement?.nom, regNom: c.region?.nom, cp: c.codesPostaux?.[0], centre: c.centre?.coordinates || null,
  };
}

export async function locate(lat, lon) {
  const l = await getJSON(`${GEO}/communes?${qs({ lat, lon, fields: COMMUNE_FIELDS, limit: 1 })}`, { source: 'API Géo' });
  if (!l.length) throw new UpstreamError('Aucune commune à cette position', 404, 'API Géo');
  return normCommune(l[0]);
}

let ALL_COMMUNES = null; // cache mémoire tant que la fonction reste chaude
async function allCommunes() {
  if (ALL_COMMUNES) return ALL_COMMUNES;
  const l = await getJSON(`${GEO}/communes?fields=nom,code,population,codeDepartement,codeRegion&format=json`, { source: 'API Géo', timeout: 15000 });
  ALL_COMMUNES = l.filter((c) => c.population > 0);
  return ALL_COMMUNES;
}

// Villes miroirs : population la plus proche (±25 %), au plus une par département, hors département cible,
// en privilégiant la même région pour garder un contexte économique comparable.
const IDF = new Set(['75', '92', '93', '94']);
export async function mirrors(code, n = 4) {
  const target = await commune(code);
  const all = await allCommunes();
  const P = target.population;
  const cands = all
    .filter((c) => c.code !== code && c.codeDepartement !== target.dep && c.population >= P * 0.75 && c.population <= P * 1.25)
    // même région privilégiée ; la petite couronne parisienne (banlieues-dortoirs) écartée sauf si la cible y est
    .map((c) => ({ ...c, d: Math.abs(Math.log(c.population / P)) - (c.codeRegion === target.reg ? 0.12 : 0) + (IDF.has(c.codeDepartement) && !IDF.has(target.dep) ? 0.3 : 0) }))
    .sort((a, b) => a.d - b.d);
  const out = []; const deps = new Set();
  for (const c of cands) {
    if (deps.has(c.codeDepartement)) continue;
    deps.add(c.codeDepartement);
    out.push({ code: c.code, nom: c.nom, population: c.population, dep: c.codeDepartement, reg: c.codeRegion });
    if (out.length >= n) break;
  }
  return { target, mirrors: out };
}

// ───────────────────────── SIRENE (Recherche d'entreprises) ─────────────────────────
export async function countEtab({ naf, commune: code, departement, region, section }) {
  const j = await getJSON(`${RE}?${qs({ activite_principale: naf, section_activite_principale: section, code_commune: code, departement, region, etat_administratif: 'A', per_page: 1 })}`, { source: 'SIRENE', retries: 3 });
  return j.total_results || 0;
}

const EXCLU = /commissaire|liquidateur|administrateur judiciaire|mandataire|contr[ôo]leur/i;
const PRIO = /pr[ée]sident|g[ée]rant|directeur g[ée]n[ée]ral/i;
export function pickDecisionMaker(dirigeants = []) {
  const h = dirigeants.filter((d) => d.type_dirigeant === 'personne physique' && !EXCLU.test(d.qualite || ''));
  const b = h.find((d) => PRIO.test(d.qualite || '')) || h[0];
  if (!b) return null;
  return { nom: `${(b.prenoms || '').split(' ')[0]} ${b.nom || ''}`.trim(), qualite: b.qualite || 'Dirigeant' };
}
export function distanceKm(a1, o1, a2, o2) {
  const r = (v) => (v * Math.PI) / 180; const x = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
export function normEntreprise(e, codeCommune) {
  const loc = (e.matching_etablissements || []).find((m) => !codeCommune || m.commune === codeCommune) || e.siege || {};
  const tr = TRANCHES[loc.tranche_effectif_salarie || e.tranche_effectif_salarie] || [0, 'n.c.'];
  return {
    siren: e.siren, siret: loc.siret, nom: e.nom_complet, enseigne: loc.liste_enseignes?.[0] || loc.nom_commercial || null,
    naf: loc.activite_principale || e.activite_principale, creation: e.date_creation, categorie: e.categorie_entreprise,
    effectif: tr[1], effectifMin: tr[0], employeur: e.caractere_employeur === 'O',
    adresse: loc.adresse || e.siege?.adresse, cp: loc.code_postal, ville: loc.libelle_commune, lat: Number(loc.latitude) || null, lon: Number(loc.longitude) || null,
    dirigeants: [pickDecisionMaker(e.dirigeants)].filter(Boolean), natureJuridique: String(e.nature_juridique || ''),
    ca: e.finances ? Object.entries(e.finances).sort((a, b) => b[0].localeCompare(a[0]))[0]?.[1]?.ca ?? null : null,
    fiche: `https://annuaire-entreprises.data.gouv.fr/entreprise/${e.siren}`,
  };
}

export async function listEntreprises(params, { max = 50, codeCommune } = {}) {
  const out = []; const seen = new Set();
  for (let page = 1; out.length < max && page <= 8; page++) {
    const j = await getJSON(`${RE}?${qs({ ...params, etat_administratif: 'A', per_page: 25, page })}`, { source: 'SIRENE', retries: 3 });
    for (const e of j.results || []) {
      // Respect de l'opposition à la prospection commerciale et de la diffusion partielle (RGPD).
      if (e.opposition_diffusion_commerciale || e.statut_diffusion === 'P' || seen.has(e.siren)) continue;
      seen.add(e.siren);
      out.push(normEntreprise(e, codeCommune));
    }
    if (page >= (j.total_pages || 1)) break;
  }
  return out.slice(0, max);
}

export async function grossistes(naf, dep, reg, max = 30) {
  const act = byNaf(naf);
  const codes = act?.gros?.length ? act.gros : ['46.90Z'];
  const res = [];
  for (const g of codes) {
    for (const scope of [{ departement: dep }, { region: reg }]) {
      const l = await listEntreprises({ activite_principale: g, ...scope }, { max: 25 }).catch(() => []);
      l.forEach((x) => { x.famille = g; x.portee = scope.departement ? 'département' : 'région'; });
      res.push(...l);
      if (l.length >= 10) break; // assez local, inutile d'élargir
    }
  }
  const uniq = [...new Map(res.map((x) => [x.siren, x])).values()];
  uniq.sort((a, b) => (a.portee === b.portee ? 0 : a.portee === 'département' ? -1 : 1) || b.effectifMin - a.effectifMin);
  return uniq.slice(0, max);
}

// ───────────────────────── BODACC ─────────────────────────
function isoMonthsAgo(m) { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); }

export async function bodacc({ dep, kw, months = 24 }) {
  const since = isoMonthsAgo(months);
  const base = `numerodepartement="${dep}" AND dateparution>=date'${since}'`;
  const k = kw ? ` AND search(listepersonnes,"${String(kw).replace(/"/g, '')}")` : '';
  const count = async (where) => (await getJSON(`${BODACC}?${qs({ where, limit: 0 })}`, { source: 'BODACC' })).total_count || 0;
  const [ouvertures, liquidations, creations] = await Promise.all([
    count(`familleavis="collective" AND search(jugement,"ouverture") AND ${base}${k}`),
    count(`familleavis="collective" AND search(jugement,"liquidation") AND search(jugement,"ouverture") AND ${base}${k}`),
    count(`familleavis="creation" AND ${base}${kw ? ` AND "${String(kw).replace(/"/g, '')}"` : ''}`), // l'activité d'une création figure hors de listepersonnes
  ]);
  return { dep, kw: kw || null, months, since, ouvertures, liquidations, creations };
}

// ───────────────────────── DVF (prix réels) ─────────────────────────
function median(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',');
  const idx = Object.fromEntries(head.map((h, i) => [h, i]));
  return { idx, rows: lines.map((l) => l.split(',')) }; // geo-dvf : pas de virgules dans les champs utilisés
}

export async function dvf(code) {
  const dep = code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2);
  const y0 = new Date().getFullYear();
  const years = [y0 - 1, y0 - 2, y0 - 3, y0 - 4];
  const texts = await Promise.all(years.map(async (y) => {
    try {
      const r = await fetchRetry(`https://files.data.gouv.fr/geo-dvf/latest/csv/${y}/communes/${dep}/${code}.csv`, { timeout: 9000, retries: 1, source: 'DVF', headers: { Accept: 'text/csv' } });
      return r.ok ? [y, await r.text()] : null;
    } catch { return null; }
  }));
  const commerce = []; const appart = []; const maison = []; const used = [];
  for (const t of texts.filter(Boolean)) {
    used.push(t[0]);
    const { idx, rows } = parseCSV(t[1]);
    const byMut = new Map();
    for (const r of rows) { const id = r[idx.id_mutation]; if (!byMut.has(id)) byMut.set(id, []); byMut.get(id).push(r); }
    for (const lines of byMut.values()) {
      const bati = lines.filter((r) => r[idx.type_local] && Number(r[idx.surface_reelle_bati]) > 0);
      if (bati.length !== 1 || lines[0][idx.nature_mutation] !== 'Vente') continue; // mutations mono-local uniquement
      const v = Number(lines[0][idx.valeur_fonciere]); const s = Number(bati[0][idx.surface_reelle_bati]);
      if (!(v > 1000 && s >= 9)) continue;
      const pm2 = v / s; const type = bati[0][idx.type_local];
      if (pm2 < 100 || pm2 > 30000) continue;
      if (type.startsWith('Local')) commerce.push(pm2); else if (type === 'Appartement') appart.push(pm2); else if (type === 'Maison') maison.push(pm2);
    }
  }
  const r = (x) => (x == null ? null : Math.round(x));
  return {
    code, annees: used.sort(), local: { median: r(median(commerce)), n: commerce.length },
    appartement: { median: r(median(appart)), n: appart.length }, maison: { median: r(median(maison)), n: maison.length },
  };
}

// ───────────────────────── France Travail (clé partenaire requise) ─────────────────────────
let FT_TOKEN = null;
async function ftToken(id, secret) {
  if (FT_TOKEN && FT_TOKEN.exp > Date.now() && FT_TOKEN.id === id) return FT_TOKEN.v;
  const r = await fetchRetry('https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire', {
    method: 'POST', source: 'France Travail', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: qs({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'api_offresdemploiv2 o2dsoffre' }),
  });
  if (!r.ok) throw new UpstreamError('France Travail : identifiants refusés', 401, 'France Travail');
  const j = await r.json();
  FT_TOKEN = { v: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, id };
  return j.access_token;
}

export async function recruteurs({ commune: code, motsCles, distance = 10, id, secret }) {
  if (!id || !secret) throw new UpstreamError('France Travail : identifiants non configurés (Réglages → Clés)', 412, 'France Travail');
  const tok = await ftToken(id, secret);
  const r = await fetchRetry(`https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?${qs({ commune: code, distance, motsCles, range: '0-149', sort: 1 })}`, { source: 'France Travail', headers: { Authorization: `Bearer ${tok}` } });
  if (r.status === 204) return { total: 0, entreprises: [], offres: [] };
  if (!r.ok) throw new UpstreamError(`France Travail : HTTP ${r.status}`, 502, 'France Travail');
  const j = await r.json();
  const total = Number((r.headers.get('content-range') || '').split('/')[1]) || j.resultats?.length || 0;
  const offres = (j.resultats || []).map((o) => ({ id: o.id, titre: o.intitule, entreprise: o.entreprise?.nom || null, lieu: o.lieuTravail?.libelle, contrat: o.typeContrat, date: o.dateCreation, rome: o.romeLibelle, url: o.origineOffre?.urlOrigine }));
  const agg = new Map();
  for (const o of offres) { if (!o.entreprise) continue; const a = agg.get(o.entreprise) || { nom: o.entreprise, offres: 0, postes: new Set() }; a.offres++; a.postes.add(o.titre); agg.set(o.entreprise, a); }
  const entreprises = [...agg.values()].map((a) => ({ nom: a.nom, offres: a.offres, postes: [...a.postes].slice(0, 4) })).sort((a, b) => b.offres - a.offres);
  return { total, entreprises, offres: offres.slice(0, 60) };
}

export { computeGaps, viability } from '../public/js/score.js';
export { ACTIVITES };
