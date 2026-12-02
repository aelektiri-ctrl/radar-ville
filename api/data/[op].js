// Micro-routes de données publiques (GET, mises en cache CDN). Une route = une étape courte, jamais de timeout.
import * as E from '../../lib/engine.js';
import { cors, send, fail, pool } from '../_util.js';
import { iconPNG } from '../../lib/icon.js';

const DAY = 86400;

const OPS = {
  // /api/data/communes?q=Dieppe
  async communes(q) { return [await E.searchCommunes(q.q), DAY * 7]; },
  // /api/data/commune?code=76217
  async commune(q) { return [await E.commune(q.code), DAY * 7]; },
  // /api/data/locate?lat=49.92&lon=1.08
  async locate(q) { return [await E.locate(Number(q.lat), Number(q.lon)), DAY]; },
  // /api/data/mirrors?code=76217&n=4
  async mirrors(q) { return [await E.mirrors(q.code, Math.min(Number(q.n) || 4, 8)), DAY * 7]; },
  // /api/data/counts?commune=76217&nafs=47.22Z,47.23Z   (ou departement=76) — 10 codes max par appel
  async counts(q) {
    const nafs = String(q.nafs || '').split(',').filter(Boolean).slice(0, 10);
    if (!nafs.length) throw Object.assign(new Error('paramètre nafs manquant'), { status: 400 });
    const scope = q.commune ? { commune: q.commune } : q.departement ? { departement: q.departement } : null;
    if (!scope) throw Object.assign(new Error('commune ou departement requis'), { status: 400 });
    const r = await pool(nafs, 4, (naf) => E.countEtab({ naf, ...scope }));
    const counts = {}; const errors = {};
    nafs.forEach((n, i) => (r[i].ok ? (counts[n] = r[i].v) : (errors[n] = r[i].e)));
    return [{ counts, errors }, Object.keys(errors).length ? 0 : DAY * 3];
  },
  // /api/data/bodacc?dep=76&kw=boulangerie&months=24
  async bodacc(q) { return [await E.bodacc({ dep: q.dep, kw: q.kw, months: Math.min(Number(q.months) || 24, 60) }), DAY]; },
  // /api/data/dvf?code=76217
  async dvf(q) { return [await E.dvf(q.code), DAY * 7]; },
  // /api/data/entreprises?commune=76217&section=F&max=50   (ou naf=43.21A, departement=76)
  async entreprises(q) {
    const params = { code_commune: q.commune, departement: q.departement, activite_principale: q.naf, section_activite_principale: q.section, q: q.q, ...(q.sponsors === '1' ? { tranche_effectif_salarie: '11,12,21,22,31,32', est_association: 'false', est_service_public: 'false' } : {}) };
    if (!params.code_commune && !params.departement) throw Object.assign(new Error('commune ou departement requis'), { status: 400 });
    const l = await E.listEntreprises(params, { max: Math.min(Number(q.max) || 50, 100), codeCommune: q.commune });
    let out = l;
    if (q.sponsors === '1') {  // sociétés commerciales 10+ salariés dans un rayon réel autour de la ville
      out = l.filter((x) => x.effectifMin >= 10 && /^5[4-7]/.test(x.natureJuridique));
      if (q.lat && q.lon) out = out.filter((x) => !x.lat || E.distanceKm(+q.lat, +q.lon, x.lat, x.lon) <= (Number(q.rayon) || 20));
    }
    out.sort((a, b) => b.effectifMin - a.effectifMin);
    return [out, DAY];
  },
  // /api/data/grossistes?naf=10.71C&dep=76&reg=28
  async grossistes(q) { return [await E.grossistes(q.naf, q.dep, q.reg), DAY * 3]; },
  // /api/data/health — état en direct de chaque source
  async health() {
    const t = async (name, fn) => { const s = Date.now(); try { await fn(); return { name, ok: true, ms: Date.now() - s }; } catch (e) { return { name, ok: false, ms: Date.now() - s, error: e.message }; } };
    const r = await Promise.all([
      t('API Géo', () => E.commune('76217')),
      t('SIRENE', () => E.countEtab({ naf: '47.22Z', commune: '76217' })),
      t('BODACC', () => E.bodacc({ dep: '76', months: 1 })),
      t('DVF', async () => { const d = await E.dvf('76217'); if (!d.annees.length) throw new Error('aucun fichier'); }),
    ]);
    return [r, 0];
  },
};

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.query.op === 'icon') { // /api/data/icon?s=192&m=1 (servi aussi sous /icons/*.png)
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=31536000, immutable');
    return res.status(200).end(iconPNG(Number(req.query.s) || 192, req.query.m === '1'));
  }
  const op = OPS[req.query.op];
  if (!op) return send(res, 404, { ok: false, error: `opération inconnue : ${req.query.op}` });
  try {
    const [data, cache] = await op(req.query);
    send(res, 200, { ok: true, data }, cache);
  } catch (e) { fail(res, e); }
}
