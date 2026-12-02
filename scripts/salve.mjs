// Salves longues exécutées sur GitHub Actions (aucune limite de durée Vercel, rien ne tourne sur le téléphone).
// Entrées : TASK, RUN_KEY, PAYLOAD (JSON). Sortie : results/<RUN_KEY>.json publié sur la branche « salves ».
import { mkdir, writeFile } from 'node:fs/promises';
import * as E from '../lib/engine.js';
import { ACTIVITES, byNaf } from '../public/js/catalog.js';

const TASK = process.env.TASK; const KEY = process.env.RUN_KEY || `local-${Date.now()}`;
const P = JSON.parse(process.env.PAYLOAD || '{}');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function seq(items, fn, gap = 180) { const out = []; for (const x of items) { try { out.push(await fn(x)); } catch (e) { log('⚠️', e.message); out.push(null); } await sleep(gap); } return out; }

const TASKS = {
  // Scan complet : 6 villes miroirs, BODACC pour les 20 premiers manques, grossistes des 5 meilleurs.
  async scan() {
    const { target, mirrors } = await E.mirrors(P.commune, 6);
    log('Cible', target.nom, '· miroirs', mirrors.map((m) => m.nom).join(', '));
    const tc = {}; const mc = {}; const mcodes = mirrors.map((m) => m.code).join(',');
    await seq(ACTIVITES, async (a) => { tc[a.naf] = await E.countEtab({ naf: a.naf, commune: target.code }); mc[a.naf] = await E.countEtab({ naf: a.naf, commune: mcodes }); });
    const dvf = await E.dvf(target.code).catch(() => null);
    const gaps = E.computeGaps({ population: target.population, counts: tc }, { population: mirrors.reduce((s, m) => s + m.population, 0), n: mirrors.length, counts: mc });
    const top = gaps.filter((g) => g.attendu >= 0.7 && g.manque > 0).slice(0, 20);
    const bod = {}; const dep = {};
    await seq(top, async (g) => { bod[g.naf] = await E.bodacc({ dep: target.dep, kw: byNaf(g.naf).kw }); dep[g.naf] = await E.countEtab({ naf: g.naf, departement: target.dep }); });
    const rows = gaps.map((g) => ({ ...g, v: E.viability(g, { bodacc: bod[g.naf], depCount: dep[g.naf], prixLocal: dvf?.local?.median }) })).sort((a, b) => b.v.score - a.v.score);
    const gros = {};
    for (const r of rows.filter((x) => x.manque > 0).slice(0, 5)) gros[r.naf] = await E.grossistes(r.naf, target.dep, target.reg, 60).catch(() => []);
    return { summary: `${rows.filter((r) => r.v.go === 'GO' && r.manque > 0).length} secteurs GO à ${target.nom}`, target, mirrors, dvf, items: rows, grossistes: gros };
  },
  async grossistes() {
    const c = await E.commune(P.commune);
    const l = await E.grossistes(P.naf, c.dep, c.reg, 300);
    return { summary: `${l.length} grossistes pour ${byNaf(P.naf)?.label}`, items: l };
  },
  async prospection() {
    const [k, v] = String(P.cible || 'all').split(':');
    const params = { ...(P.mode === 'sponsors' ? { departement: P.departement } : { code_commune: P.commune }), ...(k === 'section' ? { section_activite_principale: v } : {}), ...(k === 'naf' ? { activite_principale: v } : {}) };
    let l = await E.listEntreprises(params, { max: Math.min(P.max || 500, 1000), codeCommune: P.commune });
    if (P.mode === 'sponsors') l = l.filter((x) => x.effectifMin >= 10);
    l.sort((a, b) => b.effectifMin - a.effectifMin);
    return { summary: `${l.length} prospects extraits`, items: l };
  },
  // Envoi espacé via Brevo (BREVO_API_KEY en secret du dépôt). Jamais plus de 25 messages par salve.
  async envoi() {
    const key = process.env.BREVO_API_KEY;
    if (!key) throw new Error('Secret BREVO_API_KEY absent dans le dépôt (Settings → Secrets → Actions).');
    const sender = { email: P.from || process.env.SENDER_EMAIL, name: process.env.SENDER_NAME || 'Market Radar' };
    if (!sender.email) throw new Error('Expéditeur absent : renseigne-le dans le coffre ou le secret SENDER_EMAIL.');
    const out = [];
    for (const m of (P.messages || []).slice(0, 25)) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender, to: [{ email: m.to, name: m.name }], subject: m.subject, textContent: m.body, headers: { 'List-Unsubscribe': `<mailto:${sender.email}?subject=STOP>` } }),
      });
      const ok = r.status === 201; out.push({ to: m.to, ok, status: r.status, detail: ok ? null : (await r.text()).slice(0, 200) });
      log(ok ? '✓' : '✗', m.to, r.status);
      await sleep(20000);
    }
    return { summary: `${out.filter((x) => x.ok).length}/${out.length} e-mails envoyés`, items: out };
  },
};

const t0 = Date.now();
if (!TASKS[TASK]) { console.error(`Tâche inconnue : ${TASK}`); process.exit(1); }
const result = await TASKS[TASK]();
await mkdir('results', { recursive: true });
await writeFile(`results/${KEY}.json`, JSON.stringify({ key: KEY, task: TASK, params: { ...P, messages: undefined }, duree_s: Math.round((Date.now() - t0) / 1000), date: new Date().toISOString(), ...result }));
log('Terminé :', result.summary);
