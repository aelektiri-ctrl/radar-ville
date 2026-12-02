import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGaps, viability, statut } from '../public/js/score.js';
import { compute } from '../public/js/finance.js';
import { ACTIVITES } from '../public/js/catalog.js';
import * as E from '../lib/engine.js';

test('catalogue : codes NAF uniques et ratios cohérents', () => {
  const s = new Set(ACTIVITES.map((a) => a.naf));
  assert.equal(s.size, ACTIVITES.length);
  for (const a of ACTIVITES) { assert.match(a.naf, /^\d\d\.\d\d[A-Z]$/); assert.ok(a.mb > 0 && a.mb < 1); assert.ok(a.ca > 0 && a.etp > 0); }
});

test('manques : densité des villes miroirs ramenée à la population', () => {
  const counts = Object.fromEntries(ACTIVITES.map((a) => [a.naf, 2]));
  const t = { population: 30000, counts: { ...counts, '47.23Z': 0 } };
  const m = { population: 120000, n: 4, counts: { ...counts, '47.23Z': 8 } };
  const g = computeGaps(t, m);
  const p = g.find((r) => r.naf === '47.23Z');
  assert.equal(p.attendu, 2); assert.equal(p.manque, 2); assert.equal(p.statut, 'MANQUE ABSOLU');
  assert.equal(g[0].naf, '47.23Z');
  assert.equal(statut(5, 2, -1.5), 'MARCHÉ SATURÉ');
});

test('viabilité : bornée 0-100, pénalise les défaillances', () => {
  const gap = { attendu: 3, actuel: 0, manque: 3, moyMiroir: 3 };
  const sain = viability(gap, { bodacc: { ouvertures: 2, creations: 40, months: 24 }, depCount: 200, prixLocal: 1200 });
  const malade = viability(gap, { bodacc: { ouvertures: 60, creations: 10, months: 24 }, depCount: 200, prixLocal: 1200 });
  assert.ok(sain.score > malade.score); assert.ok(sain.score <= 100 && malade.score >= 0); assert.equal(sain.go, 'GO');
  assert.equal(viability({ attendu: 0.2, actuel: 0, manque: 0.2, moyMiroir: 0.2 }).detail.manque, 0);
});

test('prévisionnel : emprunt, IS et trésorerie cohérents', () => {
  const p = { invest: 100000, stock: 10000, tresoDepart: 10000, apport: 30000, taux: 4.5, duree: 7, amortAns: 5, statut: 'sasu', remun: 1800, salaries: 1, coutSal: 2500,
    ca1: 300000, g2: 10, g3: 5, mb: 70, extPct: 5, extFixe: 6000, loyer: 1500, vente: true };
  const R = compute(p);
  assert.equal(R.emprunt, 90000);
  assert.ok(Math.abs(R.mens - 1251) < 3, `mensualité ${R.mens}`);
  const y = R.years[0];
  assert.ok(Math.abs(y.MB - 210000) < 1);
  if (y.RCAI > 42500) assert.ok(Math.abs(y.IS - (42500 * 0.15 + (y.RCAI - 42500) * 0.25)) < 1);
  assert.ok(Math.abs(R.tresoInit - 10000) < 1);
  const micro = compute({ ...p, statut: 'micro', ca1: 250000 });
  assert.ok(micro.alerts.some((a) => a.includes('plafond')));
});

test('DVF : médiane €/m² des locaux, mutations multi-lots ignorées', async () => {
  const H = 'id_mutation,date_mutation,numero_disposition,nature_mutation,valeur_fonciere,adresse_numero,code_commune,type_local,surface_reelle_bati';
  const csv = [H, 'A,2024-01-01,1,Vente,100000,1,76217,Local industriel. commercial ou assimilé,100', 'B,2024-01-01,1,Vente,300000,1,76217,Local industriel. commercial ou assimilé,100',
    'C,2024-01-01,1,Vente,200000,1,76217,Local industriel. commercial ou assimilé,100', 'C,2024-01-01,1,Vente,200000,1,76217,Appartement,50', 'D,2024-01-01,1,Vente,150000,1,76217,Appartement,50'].join('\n');
  const orig = globalThis.fetch;
  globalThis.fetch = async (u) => (String(u).includes(`/${new Date().getFullYear() - 1}/`) ? new Response(csv, { status: 200 }) : new Response('', { status: 404 }));
  try {
    const d = await E.dvf('76217');
    assert.equal(d.local.median, 2000); assert.equal(d.local.n, 2); assert.equal(d.appartement.median, 3000);
  } finally { globalThis.fetch = orig; }
});

test('SIRENE : normalisation + exclusion des oppositions à la prospection', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ total_pages: 1, results: [
    { siren: '1', nom_complet: 'OK SARL', opposition_diffusion_commerciale: false, statut_diffusion: 'O', tranche_effectif_salarie: '11', siege: { adresse: 'X', commune: '76217' }, matching_etablissements: [{ commune: '76217', adresse: '1 rue A', siret: '1x', tranche_effectif_salarie: '02', liste_enseignes: ['BOULANGERIE A'] }], dirigeants: [{ type_dirigeant: 'personne physique', nom: 'DURAND', prenoms: 'MARIE ANNE', qualite: 'Gérant' }] },
    { siren: '2', nom_complet: 'OPPOSÉE', opposition_diffusion_commerciale: true, statut_diffusion: 'O' },
  ] }), { status: 200 });
  try {
    const l = await E.listEntreprises({ code_commune: '76217' }, { codeCommune: '76217' });
    assert.equal(l.length, 1); assert.equal(l[0].enseigne, 'BOULANGERIE A'); assert.equal(l[0].adresse, '1 rue A');
    assert.equal(l[0].effectif, '3-5 sal.'); assert.equal(l[0].dirigeants[0].nom, 'MARIE DURAND');
  } finally { globalThis.fetch = orig; }
});

test('retry : 429 puis succès', async () => {
  const orig = globalThis.fetch; let n = 0;
  globalThis.fetch = async () => (++n < 2 ? new Response('', { status: 429, headers: { 'retry-after': '0' } }) : new Response('{"total_results":7}', { status: 200 }));
  try { assert.equal(await E.countEtab({ naf: '47.22Z', commune: '76217' }), 7); assert.equal(n, 2); } finally { globalThis.fetch = orig; }
});
