// Score de viabilité — module pur partagé entre le navigateur, les routes API et les salves GitHub Actions.
import { ACTIVITES } from './catalog.js';

// target : { population, counts:{naf:n} }  ·  mir : { population (somme), n (nb villes), counts:{naf:n} (somme) }
export function computeGaps(target, mir) {
  const rows = [];
  for (const a of ACTIVITES) {
    if (target.counts[a.naf] == null || mir.counts[a.naf] == null || !mir.population) continue;
    const attendu = (mir.counts[a.naf] / mir.population) * target.population;
    const actuel = target.counts[a.naf];
    const moyMiroir = mir.counts[a.naf] / Math.max(mir.n, 1);
    const deficit = attendu > 0 ? (attendu - actuel) / attendu : 0;
    rows.push({
      naf: a.naf, label: a.label, grp: a.grp, reg: !!a.reg, actuel, attendu: +attendu.toFixed(1), moyMiroir: +moyMiroir.toFixed(1),
      manque: +(attendu - actuel).toFixed(1), deficit: +deficit.toFixed(2), statut: statut(actuel, attendu, deficit),
    });
  }
  return rows.sort((x, y) => y.manque - x.manque);
}

export function statut(actuel, attendu, deficit) {
  if (actuel === 0 && attendu >= 1) return 'MANQUE ABSOLU';
  if (deficit >= 0.25 && attendu >= 0.7) return 'SOUS-ÉQUIPEMENT FORT';
  if (deficit > 0 && attendu >= 0.7) return 'OPPORTUNITÉ MODÉRÉE';
  if (deficit <= -0.35) return 'MARCHÉ SATURÉ';
  return 'MARCHÉ ÉQUILIBRÉ';
}

// Score 0-100 transparent : manque (60) + santé du secteur BODACC (25) + coût d'implantation DVF (15).
// b : { ouvertures, creations, months } (département, mots-clés du secteur) · depCount : établissements actifs du secteur dans le département
export function viability(gap, { bodacc: b, depCount, prixLocal } = {}) {
  const ratio = gap.attendu > 0 ? gap.actuel / gap.attendu : 1;
  const manquePts = gap.attendu < 0.7 ? 0
    : Math.max(0, Math.min(1, 1 - ratio)) * 40 + (Math.min(Math.max(gap.manque, 0), 3) / 3) * 12 + Math.min(gap.moyMiroir, 1) * 8;
  let santePts = 15; let tauxDefaillance = null; let dynamisme = null;
  if (b && depCount) {
    tauxDefaillance = b.ouvertures / Math.max(depCount, 1) / (b.months / 12); // procédures ouvertes / établissement / an
    dynamisme = +(b.creations / Math.max(b.ouvertures, 1)).toFixed(2);
    santePts = Math.max(0, 1 - tauxDefaillance / 0.05) * 20 + (Math.min(dynamisme, 3) / 3) * 5;
  }
  const coutPts = prixLocal ? Math.max(0, Math.min(1, 1 - (prixLocal - 700) / 3300)) * 15 : 8;
  const score = Math.round(Math.min(100, manquePts + santePts + coutPts));
  return {
    score, go: score >= 60 ? 'GO' : score >= 45 ? 'PRUDENCE' : 'NO-GO',
    detail: { manque: Math.round(manquePts), sante: Math.round(santePts), cout: Math.round(coutPts) },
    tauxDefaillance: tauxDefaillance == null ? null : +(tauxDefaillance * 100).toFixed(2), dynamisme,
  };
}
