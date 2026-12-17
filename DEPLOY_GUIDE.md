# Guide de Déploiement — Shifts SRP - PT (Sans aucune installation PC)

Ce projet fonctionne **100 % dans le navigateur**, sans Node.js, sans Git CLI et sans droits administrateur IT.

---

## 1. Pré-visualiser immédiatement en local (Mode Démo)
Double-cliquez simplement sur `index.html` pour l'ouvrir dans Chrome ou Edge.
Tant que `config.js` ne contient pas vos clés Supabase, le **Mode Pré-visualisation Local** permet de tester instantanément :
- Le calendrier (Lundi–Jeudi + week-end + Vendredi Al Joumoaa)
- La gestion des absences (décalage automatique d'un créneau)
- Le chat privé + pièces jointes
- Les 24 grilles de mots fléchés portugais (*Palavras Diretas*) + *Meu Caderno PT*
- Le changement de langue `PT / FR / EN`

---

## 2. Activer le mode Temps Réel & Authentification (Supabase gratuit)

1. Créez un compte gratuit sur **https://supabase.com** et créez un nouveau projet (ex. `shifts-srp-pt`, région Europe West).
2. Dans **SQL Editor**, collez tout le contenu du fichier `supabase-setup.sql` et cliquez sur **Run**.
3. *(Optionnel recommandé pour le tirage pile à 09h00 même si personne n'ouvre le site)* : Dans **Database → Extensions**, activez **`pg_cron`**, puis ré-exécutez uniquement le bloc `9` tout en bas de `supabase-setup.sql`.
4. **Désactiver les inscriptions publiques :**
   - Allez dans **Authentication → Providers → Email** (ou **Sign In / Providers**).
   - Décochez **"Enable Sign Ups"** / **"Allow new users to sign up"** pour que personne d'extérieur ne puisse créer de compte.
5. **Créer les 4 comptes de l'équipe :**
   - Allez dans **Authentication → Users → Add user → Create new user**.
   - Créez les 4 utilisateurs (avec chacun son e-mail et son mot de passe initial), puis notez leur **UUID (`User UID`)**.
   - Exécutez ensuite cette requête dans **SQL Editor** en remplaçant les 4 UUID et e-mails :
     ```sql
     insert into public.profiles (id, agent_id, display_name, role, email) values
       ('UUID-DE-BADR', 'badr', 'Badr', 'admin', 'badr@votre-email.com'),
       ('UUID-DE-RABIE', 'rabie', 'Rabie', 'agent', 'rabie@votre-email.com'),
       ('UUID-DE-MOUHSSINE', 'mouhssine', 'Mouhssine', 'agent', 'mouhssine@votre-email.com'),
       ('UUID-DE-ABDELMAJID', 'abdelmajid', 'Abdelmajid', 'agent', 'abdelmajid@votre-email.com');
     ```
6. **Connecter l'application :**
   - Dans Supabase : **Project Settings → API**, copiez **Project URL** et **anon public key**.
   - Ouvrez `config.js` (avec le Bloc-notes) et collez-les dans `SUPABASE_URL` et `SUPABASE_ANON_KEY`.

---

## 3. Mettre en ligne sur GitHub Pages (via navigateur uniquement)

1. Sur **https://github.com**, créez un nouveau dépôt (ex. `shifts-srp-pt` — Public pour GitHub Pages gratuit ; les données restent protégées par l'authentification Supabase + RLS).
2. Cliquez sur **Add file → Upload files**, glissez-déposez tous les fichiers du dossier `Shifts-SRP-PT` (`index.html`, `styles.css`, `config.js`, `js/...`), puis cliquez sur **Commit changes**.
3. Allez dans **Settings → Pages → Build and deployment → Source : Deploy from a branch → `main` / `/ (root)` → Save**.
4. Après 1 minute, votre application est en ligne sur :
   `https://<votre-pseudo>.github.io/shifts-srp-pt/`
5. Partagez ce lien uniquement aux 4 collègues et épinglez-le en favori dans Chrome/Edge !
