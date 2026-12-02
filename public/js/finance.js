// Calcul du prévisionnel 3 ans — module pur (testable sous Node).
const eur = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);

export function compute(p) {
  const emprunt = Math.max(0, p.invest + p.stock + p.tresoDepart - p.apport);
  const r = p.taux / 100 / 12; const n = p.duree * 12;
  const mens = emprunt ? (r ? (emprunt * r) / (1 - (1 + r) ** -n) : emprunt / n) : 0;
  // échéancier annuel
  let crd = emprunt; const sched = [];
  for (let y = 0; y < 3; y++) { let int = 0; let cap = 0; for (let m = 0; m < 12 && crd > 0.01; m++) { const i = crd * r; const c = Math.min(mens - i, crd); int += i; cap += c; crd -= c; } sched.push({ int, cap }); }
  const ca = [p.ca1, p.ca1 * (1 + p.g2 / 100), p.ca1 * (1 + p.g2 / 100) * (1 + p.g3 / 100)];
  let treso = p.apport + emprunt - p.invest - p.stock;
  const tresoInit = treso;
  const years = ca.map((CA, y) => {
    const achats = CA * (1 - p.mb / 100); const MB = CA - achats;
    const loyer = p.loyer * 12; const ext = CA * (p.extPct / 100) + p.extFixe * (1 + y * 0.03);
    const salaires = p.salaries * p.coutSal * 12 * (1 + y * 0.02);
    const remunNet = p.statut === 'micro' ? 0 : p.remun * 12;
    const cotis = p.statut === 'micro' ? CA * (p.vente ? 0.123 : 0.212) : p.statut === 'sasu' ? remunNet * 0.82 : Math.max(remunNet * 0.45, 1300);
    const EBE = MB - loyer - ext - salaires - remunNet - cotis;
    const amort = p.statut === 'micro' ? 0 : p.invest / p.amortAns;
    const { int, cap } = sched[y];
    const RCAI = EBE - amort - int;
    const IS = p.statut === 'micro' || RCAI <= 0 ? 0 : Math.min(RCAI, 42500) * 0.15 + Math.max(RCAI - 42500, 0) * 0.25;
    const RN = RCAI - IS;
    const CAF = RN + amort;
    treso += (p.statut === 'micro' ? EBE - int - p.remun * 12 : CAF) - cap; // en micro, la « rémunération » = prélèvements personnels
    const fixes = loyer + p.extFixe + salaires + remunNet + (p.statut === 'micro' ? 0 : cotis) + amort + int;
    const tauxVar = p.mb / 100 - p.extPct / 100 - (p.statut === 'micro' ? (p.vente ? 0.123 : 0.212) : 0);
    const seuil = tauxVar > 0 ? fixes / tauxVar : null;
    return { CA, achats, MB, loyer, ext, salaires, remunNet, cotis, EBE, amort, int, RCAI, IS, RN, CAF, cap, treso, seuil, revenuDirigeant: p.statut === 'micro' ? EBE - int : remunNet };
  });
  const microPlafond = p.vente ? 203100 : 83600;
  const alerts = [];
  if (p.statut === 'micro' && years.some((y) => y.CA > microPlafond)) alerts.push(`CA au-dessus du plafond micro-entreprise (${eur(microPlafond)}) : passe en société.`);
  if (years.some((y) => y.treso < 0)) alerts.push('Trésorerie négative sur la période : augmente l\'apport, allonge l\'emprunt ou réduis l\'investissement.');
  if (years[0].RN < 0 && years[2].RN < 0) alerts.push('Résultat négatif 3 ans de suite : projet non rentable avec ces hypothèses.');
  if (p.apport / (p.invest + p.stock + p.tresoDepart) < 0.2) alerts.push('Apport < 20 % du besoin : les banques demandent souvent 20 à 30 %.');
  const verdict = years[2].RN > 0 && years.every((y) => y.treso >= 0) ? (years[0].RN > 0 ? 'Rentable dès l\'année 1' : 'Rentable à partir de l\'année 2-3') : 'Non viable en l\'état';
  return { emprunt, mens, years, tresoInit, alerts, verdict };
}

