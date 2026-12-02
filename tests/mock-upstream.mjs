// Simulation déterministe des APIs publiques (tests hors ligne uniquement).
const h = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
const DIEPPE = { nom: 'Dieppe', code: '76217', population: 28496, codeDepartement: '76', codeRegion: '28', codesPostaux: ['76200'], departement: { nom: 'Seine-Maritime' }, region: { nom: 'Normandie' }, centre: { coordinates: [1.08, 49.92] } };
const ALL = [DIEPPE, ...Array.from({ length: 300 }, (_, i) => ({ nom: `Ville ${i}`, code: `${String(10 + (i % 80)).padStart(2, '0')}${String(100 + i).padStart(3, '0')}`, population: 20000 + i * 60, codeDepartement: String(10 + (i % 80)).padStart(2, '0'), codeRegion: String(i % 13) }))];
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  await new Promise((r) => setTimeout(r, 20));
  if (u.host === 'geo.api.gouv.fr') {
    if (u.pathname === '/communes' && u.searchParams.get('format') === 'json') return J(ALL);
    if (u.pathname.startsWith('/communes/')) return J({ ...DIEPPE, code: u.pathname.split('/')[2] });
    return J([DIEPPE]);
  }
  if (u.host === 'recherche-entreprises.api.gouv.fr') {
    const k = h(u.search); const per = Number(u.searchParams.get('per_page'));
    const n = u.searchParams.get('code_commune')?.includes(',') ? k % 30 : k % 9;
    if (per === 1) return J({ total_results: n, results: [] });
    return J({ total_pages: 1, results: Array.from({ length: 25 }, (_, i) => ({ siren: String(100000000 + i + (k % 1000) * 100), nom_complet: `ENTREPRISE ${i} ${u.searchParams.get('activite_principale') || u.searchParams.get('section_activite_principale') || ''}`, statut_diffusion: 'O', opposition_diffusion_commerciale: i % 7 === 0, tranche_effectif_salarie: ['01', '02', '11', '12', '21'][i % 5], date_creation: '2015-03-01', siege: { adresse: `${i} RUE DU PORT 76200 DIEPPE`, commune: '76217', libelle_commune: 'DIEPPE' }, matching_etablissements: [], dirigeants: [{ type_dirigeant: 'personne physique', nom: 'MARTIN', prenoms: 'PAUL', qualite: 'Gérant' }] })) });
  }
  if (u.host.startsWith('bodacc')) return J({ total_count: h(u.search) % 40, results: [] });
  if (u.host === 'files.data.gouv.fr') {
    const rows = ['id_mutation,nature_mutation,valeur_fonciere,type_local,surface_reelle_bati', ...Array.from({ length: 30 }, (_, i) => `M${i},Vente,${80000 + i * 5000},${i % 3 ? 'Appartement' : 'Local industriel. commercial ou assimilé'},${50 + i}`)];
    return new Response(rows.join('\n'), { status: 200 });
  }
  return new Response('{}', { status: 404 });
};
