// Catalogue des activités de proximité analysées par le Scanner.
// naf   : code NAF/APE (SIRENE)            gros : codes NAF 46.xx/45.31Z des grossistes associés
// kw    : mot-clé recherché dans le BODACC  ca   : CA annuel moyen par ETP (€) — ordre de grandeur
// mb    : taux de marge brute (1 - achats/CA) surf : surface type (m²)
// inv   : investissement de départ type (€) etp  : effectif de démarrage (ETP, dirigeant compris)
// reg   : profession réglementée (diplôme / autorisation)  — ratios indicatifs, à ajuster dans le Prévisionnel.
export const ACTIVITES = [
  { naf: '10.71C', label: 'Boulangerie-pâtisserie', grp: 'Alimentaire', kw: 'boulangerie', gros: ['46.38B', '46.36Z', '46.33Z'], ca: 85000, mb: 0.72, surf: 90, inv: 180000, etp: 4 },
  { naf: '10.71D', label: 'Pâtisserie', grp: 'Alimentaire', kw: 'pâtisserie', gros: ['46.36Z', '46.33Z'], ca: 80000, mb: 0.7, surf: 70, inv: 120000, etp: 3 },
  { naf: '47.22Z', label: 'Boucherie-charcuterie', grp: 'Alimentaire', kw: 'boucherie', gros: ['46.32A', '46.32B'], ca: 150000, mb: 0.35, surf: 80, inv: 130000, etp: 3 },
  { naf: '47.23Z', label: 'Poissonnerie', grp: 'Alimentaire', kw: 'poissonnerie', gros: ['46.38A'], ca: 160000, mb: 0.32, surf: 60, inv: 90000, etp: 2 },
  { naf: '47.21Z', label: 'Primeur fruits & légumes', grp: 'Alimentaire', kw: 'primeur', gros: ['46.31Z'], ca: 170000, mb: 0.3, surf: 70, inv: 60000, etp: 2 },
  { naf: '47.29Z', label: 'Épicerie fine / spécialisée', grp: 'Alimentaire', kw: 'épicerie', gros: ['46.39B', '46.38B'], ca: 140000, mb: 0.33, surf: 60, inv: 60000, etp: 2 },
  { naf: '47.11B', label: 'Alimentation générale / supérette', grp: 'Alimentaire', kw: 'alimentation générale', gros: ['46.39B', '46.39A'], ca: 200000, mb: 0.22, surf: 120, inv: 120000, etp: 3 },
  { naf: '47.25Z', label: 'Caviste', grp: 'Alimentaire', kw: 'cave', gros: ['46.34Z'], ca: 190000, mb: 0.33, surf: 60, inv: 70000, etp: 1.5 },
  { naf: '47.26Z', label: 'Tabac-presse', grp: 'Alimentaire', kw: 'tabac', gros: ['46.35Z', '46.49Z'], ca: 250000, mb: 0.12, surf: 50, inv: 200000, etp: 2, reg: true },
  { naf: '56.10A', label: 'Restaurant traditionnel', grp: 'Restauration', kw: 'restaurant', gros: ['46.39B', '46.34Z', '46.31Z'], ca: 65000, mb: 0.7, surf: 120, inv: 150000, etp: 4 },
  { naf: '56.10C', label: 'Restauration rapide', grp: 'Restauration', kw: 'restauration rapide', gros: ['46.39B', '46.38B'], ca: 70000, mb: 0.68, surf: 70, inv: 90000, etp: 3 },
  { naf: '56.30Z', label: 'Bar / débit de boissons', grp: 'Restauration', kw: 'bar', gros: ['46.34Z'], ca: 75000, mb: 0.72, surf: 80, inv: 120000, etp: 2.5, reg: true },
  { naf: '47.62Z', label: 'Presse / papeterie', grp: 'Équipement de la personne', kw: 'papeterie', gros: ['46.49Z'], ca: 150000, mb: 0.3, surf: 60, inv: 60000, etp: 1.5 },
  { naf: '47.61Z', label: 'Librairie', grp: 'Loisirs & culture', kw: 'librairie', gros: ['46.49Z'], ca: 160000, mb: 0.34, surf: 90, inv: 90000, etp: 2 },
  { naf: '47.65Z', label: 'Jeux & jouets', grp: 'Loisirs & culture', kw: 'jouets', gros: ['46.49Z'], ca: 150000, mb: 0.4, surf: 90, inv: 70000, etp: 1.5 },
  { naf: '47.64Z', label: 'Articles de sport', grp: 'Loisirs & culture', kw: 'articles de sport', gros: ['46.49Z', '46.42Z'], ca: 170000, mb: 0.38, surf: 150, inv: 110000, etp: 2 },
  { naf: '47.71Z', label: 'Prêt-à-porter', grp: 'Équipement de la personne', kw: 'prêt-à-porter', gros: ['46.42Z', '46.41Z'], ca: 130000, mb: 0.5, surf: 80, inv: 70000, etp: 1.5 },
  { naf: '47.72A', label: 'Chaussures', grp: 'Équipement de la personne', kw: 'chaussures', gros: ['46.42Z'], ca: 140000, mb: 0.48, surf: 80, inv: 80000, etp: 1.5 },
  { naf: '47.75Z', label: 'Parfumerie / cosmétiques', grp: 'Équipement de la personne', kw: 'parfumerie', gros: ['46.45Z'], ca: 150000, mb: 0.42, surf: 60, inv: 80000, etp: 1.5 },
  { naf: '47.77Z', label: 'Bijouterie / horlogerie', grp: 'Équipement de la personne', kw: 'bijouterie', gros: ['46.48Z'], ca: 160000, mb: 0.45, surf: 50, inv: 120000, etp: 1.5 },
  { naf: '47.78A', label: 'Opticien', grp: 'Santé', kw: 'optique', gros: ['46.43Z'], ca: 180000, mb: 0.62, surf: 70, inv: 150000, etp: 2, reg: true },
  { naf: '47.74Z', label: 'Matériel médical / orthopédie', grp: 'Santé', kw: 'orthopédie', gros: ['46.46Z'], ca: 200000, mb: 0.45, surf: 80, inv: 100000, etp: 2, reg: true },
  { naf: '86.21Z', label: 'Médecin généraliste', grp: 'Santé', kw: 'médecin', gros: ['46.46Z'], ca: 120000, mb: 0.95, surf: 50, inv: 30000, etp: 1, reg: true },
  { naf: '86.23Z', label: 'Dentiste', grp: 'Santé', kw: 'dentaire', gros: ['46.46Z'], ca: 160000, mb: 0.85, surf: 80, inv: 150000, etp: 2, reg: true },
  { naf: '86.90E', label: 'Kiné / rééducation', grp: 'Santé', kw: 'kinésithérapie', gros: ['46.46Z'], ca: 85000, mb: 0.95, surf: 70, inv: 40000, etp: 1, reg: true },
  { naf: '75.00Z', label: 'Vétérinaire', grp: 'Santé', kw: 'vétérinaire', gros: ['46.46Z'], ca: 110000, mb: 0.75, surf: 120, inv: 150000, etp: 3, reg: true },
  { naf: '47.76Z', label: 'Fleuriste / animalerie', grp: 'Maison & jardin', kw: 'fleuriste', gros: ['46.22Z', '46.23Z'], ca: 110000, mb: 0.55, surf: 60, inv: 50000, etp: 1.5 },
  { naf: '47.52A', label: 'Quincaillerie / bricolage', grp: 'Maison & jardin', kw: 'quincaillerie', gros: ['46.74A', '46.73A'], ca: 180000, mb: 0.35, surf: 200, inv: 120000, etp: 2 },
  { naf: '47.54Z', label: 'Électroménager', grp: 'Maison & jardin', kw: 'électroménager', gros: ['46.43Z'], ca: 220000, mb: 0.28, surf: 150, inv: 110000, etp: 2 },
  { naf: '47.59A', label: 'Meubles', grp: 'Maison & jardin', kw: 'meubles', gros: ['46.47Z'], ca: 200000, mb: 0.42, surf: 300, inv: 150000, etp: 2 },
  { naf: '47.59B', label: 'Décoration / arts de la table', grp: 'Maison & jardin', kw: 'décoration', gros: ['46.44Z', '46.49Z'], ca: 140000, mb: 0.48, surf: 100, inv: 70000, etp: 1.5 },
  { naf: '47.41Z', label: 'Informatique (boutique)', grp: 'High-tech', kw: 'informatique', gros: ['46.51Z'], ca: 230000, mb: 0.22, surf: 70, inv: 60000, etp: 1.5 },
  { naf: '47.42Z', label: 'Téléphonie', grp: 'High-tech', kw: 'téléphonie', gros: ['46.52Z'], ca: 220000, mb: 0.25, surf: 50, inv: 50000, etp: 1.5 },
  { naf: '95.12Z', label: 'Réparation smartphones / informatique', grp: 'High-tech', kw: 'réparation', gros: ['46.52Z', '46.51Z'], ca: 70000, mb: 0.65, surf: 30, inv: 25000, etp: 1 },
  { naf: '96.02A', label: 'Coiffure', grp: 'Services à la personne', kw: 'coiffure', gros: ['46.45Z'], ca: 48000, mb: 0.85, surf: 60, inv: 50000, etp: 2, reg: true },
  { naf: '96.02B', label: 'Institut de beauté', grp: 'Services à la personne', kw: 'esthétique', gros: ['46.45Z'], ca: 50000, mb: 0.82, surf: 50, inv: 40000, etp: 1.5, reg: true },
  { naf: '96.04Z', label: 'Spa / bien-être', grp: 'Services à la personne', kw: 'bien-être', gros: ['46.45Z'], ca: 55000, mb: 0.85, surf: 120, inv: 90000, etp: 2 },
  { naf: '96.01B', label: 'Pressing / blanchisserie', grp: 'Services à la personne', kw: 'pressing', gros: ['46.75Z', '46.69B'], ca: 60000, mb: 0.82, surf: 60, inv: 70000, etp: 1.5 },
  { naf: '95.23Z', label: 'Cordonnerie / clés', grp: 'Services à la personne', kw: 'cordonnerie', gros: ['46.24Z'], ca: 55000, mb: 0.75, surf: 30, inv: 30000, etp: 1 },
  { naf: '93.13Z', label: 'Salle de sport', grp: 'Loisirs & culture', kw: 'salle de sport', gros: ['46.49Z', '46.69B'], ca: 130000, mb: 0.92, surf: 400, inv: 200000, etp: 2 },
  { naf: '88.91A', label: 'Crèche / micro-crèche', grp: 'Services à la personne', kw: 'crèche', gros: ['46.49Z'], ca: 50000, mb: 0.9, surf: 150, inv: 120000, etp: 4, reg: true },
  { naf: '88.10A', label: 'Aide à domicile', grp: 'Services à la personne', kw: 'aide à domicile', gros: [], ca: 38000, mb: 0.97, surf: 30, inv: 15000, etp: 4, reg: true },
  { naf: '85.53Z', label: 'Auto-école', grp: 'Services à la personne', kw: 'auto-école', gros: ['45.11Z'], ca: 75000, mb: 0.85, surf: 50, inv: 60000, etp: 2, reg: true },
  { naf: '45.20A', label: 'Garage, detailing & lavage auto', grp: 'Auto', kw: 'garage', gros: ['45.31Z', '46.75Z'], ca: 110000, mb: 0.55, surf: 300, inv: 120000, etp: 3 },
  { naf: '43.21A', label: 'Électricité générale & bornes IRVE', grp: 'Bâtiment', kw: 'électricité', gros: ['46.69A', '46.43Z'], ca: 95000, mb: 0.6, surf: 50, inv: 35000, etp: 2 },
  { naf: '43.22A', label: 'Plombier-chauffagiste', grp: 'Bâtiment', kw: 'plomberie', gros: ['46.74B'], ca: 100000, mb: 0.58, surf: 50, inv: 40000, etp: 2 },
  { naf: '43.32A', label: 'Menuisier', grp: 'Bâtiment', kw: 'menuiserie', gros: ['46.73A'], ca: 95000, mb: 0.55, surf: 150, inv: 60000, etp: 2 },
  { naf: '43.34Z', label: 'Peintre en bâtiment', grp: 'Bâtiment', kw: 'peinture', gros: ['46.73B', '46.73A'], ca: 75000, mb: 0.75, surf: 40, inv: 25000, etp: 2 },
  { naf: '43.91B', label: 'Couvreur', grp: 'Bâtiment', kw: 'couverture', gros: ['46.73A'], ca: 105000, mb: 0.55, surf: 60, inv: 60000, etp: 2 },
  { naf: '43.22B', label: 'Pompes à chaleur & climatisation', grp: 'Bâtiment', kw: 'climatisation', gros: ['46.74B', '46.69B'], ca: 120000, mb: 0.5, surf: 60, inv: 50000, etp: 2 },
  { naf: '43.99C', label: 'Maçonnerie & gros œuvre', grp: 'Bâtiment', kw: 'maçonnerie', gros: ['46.73A', '46.73B'], ca: 110000, mb: 0.5, surf: 200, inv: 90000, etp: 3 },
  { naf: '43.29A', label: 'Isolation & rénovation énergétique', grp: 'Bâtiment', kw: 'isolation', gros: ['46.73A'], ca: 105000, mb: 0.52, surf: 80, inv: 50000, etp: 2 },
  { naf: '81.22Z', label: 'Nettoyage chantiers & spécialisé', grp: 'Services aux entreprises', kw: 'nettoyage', gros: ['46.44Z', '46.75Z'], ca: 50000, mb: 0.85, surf: 40, inv: 30000, etp: 3 },
  { naf: '81.21Z', label: 'Nettoyage de locaux', grp: 'Services aux entreprises', kw: 'nettoyage', gros: ['46.44Z', '46.75Z'], ca: 42000, mb: 0.9, surf: 30, inv: 20000, etp: 3 },
  { naf: '74.20Z', label: 'Photographe', grp: 'Services aux entreprises', kw: 'photographie', gros: ['46.43Z'], ca: 55000, mb: 0.85, surf: 40, inv: 20000, etp: 1 },
  { naf: '55.10Z', label: 'Hôtel', grp: 'Restauration', kw: 'hôtel', gros: ['46.39B', '46.41Z'], ca: 70000, mb: 0.85, surf: 600, inv: 600000, etp: 5 },
];

// Libellés des 15 grandes familles de grossistes (codes 46.xx)
export const GROS_LABELS = {
  '46.21Z': 'Céréales, semences, aliments bétail', '46.22Z': 'Fleurs et plantes', '46.23Z': 'Animaux vivants', '46.24Z': 'Cuirs et peaux',
  '46.31Z': 'Fruits et légumes', '46.32A': 'Viandes de boucherie', '46.32B': 'Produits à base de viande', '46.33Z': 'Produits laitiers, œufs',
  '46.34Z': 'Boissons', '46.35Z': 'Tabac', '46.36Z': 'Sucre, chocolat, confiserie', '46.38A': 'Poissons, crustacés', '46.38B': 'Alimentaire spécialisé',
  '46.39A': 'Produits surgelés', '46.39B': 'Alimentaire non spécialisé', '46.41Z': 'Textiles', '46.42Z': 'Habillement et chaussures',
  '46.43Z': 'Électroménager, optique, photo', '46.44Z': 'Vaisselle, produits d\'entretien', '46.45Z': 'Parfumerie, beauté', '46.46Z': 'Pharmaceutique, médical',
  '46.47Z': 'Meubles, tapis, luminaires', '46.48Z': 'Horlogerie, bijouterie', '46.49Z': 'Autres biens domestiques', '46.51Z': 'Informatique',
  '46.52Z': 'Électronique, télécom', '46.69A': 'Matériel électrique', '46.69B': 'Fournitures industrielles', '46.73A': 'Bois, matériaux de construction',
  '46.73B': 'Sanitaires, décoration', '46.74A': 'Quincaillerie', '46.74B': 'Plomberie, chauffage', '46.75Z': 'Produits chimiques', '45.31Z': 'Pièces détachées auto',
  '45.11Z': 'Véhicules automobiles',
};

export const TRANCHES = {
  NN: [0, 'Non employeur'], '00': [0, '0 salarié'], '01': [1, '1-2 sal.'], '02': [3, '3-5 sal.'], '03': [6, '6-9 sal.'], '11': [10, '10-19 sal.'],
  '12': [20, '20-49 sal.'], '21': [50, '50-99 sal.'], '22': [100, '100-199 sal.'], '31': [200, '200-249 sal.'], '32': [250, '250-499 sal.'],
  '41': [500, '500-999 sal.'], '42': [1000, '1000-1999 sal.'], '51': [2000, '2000-4999 sal.'], '52': [5000, '5000-9999 sal.'], '53': [10000, '10 000+ sal.'],
};

// Sections NAF pour la prospection (codes lettres acceptés par l'API Recherche d'entreprises)
export const SECTIONS = {
  F: 'BTP / construction', G: 'Commerce', I: 'Hébergement & restauration', C: 'Industrie', H: 'Transport & logistique',
  M: 'Services spécialisés (conseil, archi, comptables…)', N: 'Services administratifs & de soutien', Q: 'Santé & action sociale',
  S: 'Autres services', J: 'Information & communication', K: 'Finance & assurance', L: 'Immobilier', R: 'Arts, spectacles, loisirs',
};

export const byNaf = (naf) => ACTIVITES.find((a) => a.naf === naf);
