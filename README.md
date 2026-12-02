# Market Radar

Scanner de ville, détecteur de manques, prévisionnel 3 ans, grossistes, prospection par salves et promotion, construits sur les données publiques françaises. Pas de build, pas de serveur à gérer.

| Brique | Ce qu'elle fait | Sources |
|---|---|---|
| 🛰️ Scanner | Compare 56 activités de proximité à 4 villes de même taille (au plus une par département), calcule un score de viabilité de 0 à 100 (manque 60 + santé du secteur 25 + coût du local 15), donne un statut (MANQUE ABSOLU → MARCHÉ SATURÉ) et un GO / NO-GO, puis liste concurrents et grossistes | SIRENE, API Géo, BODACC, DVF |
| 📊 Prévisionnel | Compte de résultat sur 3 ans, plan de financement, emprunt, IS, seuil de rentabilité, comparaison micro / EURL / SASU, synthèse par IA, dossier investisseur exporté en PDF | ratios par code NAF |
| 🎯 Prospection | 50 clients B2B, recruteurs (France Travail) ou sponsors, avec exclusion automatique des entreprises opposées à la prospection. Recherche d'e-mails (Firecrawl), messages personnalisés par IA, envoi un par un ou salve Brevo, suivi des statuts | SIRENE, France Travail |
| 📣 Promouvoir | 8 formats de contenu générés par IA, suivi de 14 annuaires, affiliation Stripe Connect, veille sociale actualisée toutes les 2 min | Google News, HN, Bluesky, Reddit, Stripe |

## Architecture « zéro infra lourde »

- **`public/`** : PWA en modules ES natifs (aucune étape de build), installable et utilisable hors ligne grâce au service worker.
- **`api/`** : 3 fonctions Vercel (la limite Hobby est de 12). `data/[op]` sert les micro-routes publiques mises en cache par le CDN pendant 1 à 7 jours, `act/[op]` les actions et `ai` le streaming IA en BYOK.
- **`lib/engine.js`** : le moteur, partagé entre Vercel et GitHub Actions. Chaque appel a un timeout, 2 à 3 relances avec backoff (le 429 est géré) et un repli sur le cache.
- **`scripts/salve.mjs`** + **`.github/workflows/salve.yml`** : les tâches longues (scan complet, 300 grossistes, 1 000 prospects, envoi d'e-mails) tournent sur GitHub Actions. Le résultat est publié sur la branche `salves` et l'appli le suit en direct.
- **Coffre BYOK** : les clés sont chiffrées en AES-256-GCM sur le téléphone, avec une clé dérivée du code secret par PBKDF2 (250 000 itérations). Le serveur ne les stocke jamais et Supabase ne reçoit que le chiffré.
- **Supabase (optionnel)** : `supabase/migrations/0001_market_radar.sql` crée les rôles master/public (le premier inscrit devient master), le coffre, les audits et les entités, avec RLS.
- **Binaires** : workflows « Android APK » (Capacitor) et « Desktop » (Tauri : Windows, macOS, Linux). Les deux chargent l'URL en ligne, donc les mises à jour sont instantanées.

## Variables d'environnement Vercel (toutes optionnelles)

| Variable | Rôle |
|---|---|
| `MASTER_PASSPHRASE` | verrouille l'usage des clés serveur ci-dessous (en-tête `x-master`) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `MISTRAL_API_KEY` | IA côté serveur pour le master (sinon BYOK depuis le coffre) |
| `FT_CLIENT_ID` / `FT_CLIENT_SECRET` | France Travail, API « Offres d'emploi v2 » (gratuite sur francetravail.io) |
| `GITHUB_TOKEN` / `GITHUB_REPO` | déclenchement des salves (sinon jeton dans le coffre) |
| `FIRECRAWL_API_KEY`, `STRIPE_SECRET_KEY` | enrichissement des contacts, affiliation |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | synchro multi-appareils |

Secrets du dépôt GitHub pour l'envoi des salves : `BREVO_API_KEY`, `SENDER_EMAIL`, `SENDER_NAME`.

## En local

```bash
node dev.mjs            # http://localhost:3000, vraies APIs
MOCK=1 node dev.mjs     # APIs simulées, hors connexion
npm test                # tests du moteur, du score et du prévisionnel
```

## Limites connues

- SIRENE compte des **entreprises** dont l'activité principale correspond et qui ont un établissement dans la commune. Une chaîne multi-sites compte donc pour 1.
- Les ratios du prévisionnel sont des **ordres de grandeur sectoriels**, ajustables dans l'appli. Un expert-comptable doit les valider avant un rendez-vous bancaire.
- La recherche de revenus INSEE (Filosofi) n'a pas d'API publique sans clé : elle n'est pas encore branchée.
- iOS : l'installation se fait en PWA (Safari → Partager → Sur l'écran d'accueil). Un binaire natif iOS exige un compte Apple Developer.
