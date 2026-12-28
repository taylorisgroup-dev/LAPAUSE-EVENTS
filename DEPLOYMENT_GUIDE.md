# Guide de déploiement & Administration — LA PAUSE (Nouvel An 2027)

## 1. Variables d'environnement
Copiez `.env.example` en `.env` (en local) ou configurez ces variables dans **Netlify → Site configuration → Environment variables** :

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_DATABASE_ID` (laisser vide uniquement si vous utilisez la base `(default)`)
- `ADMIN_ACCESS_CODE` (**variable serveur uniquement — ne jamais préfixer par `VITE_`**) : code d'accès requis à l'ouverture de `/admin` (ex. dans AI Studio **Settings → Secrets** et dans **Netlify → Site configuration → Environment variables**).

> **Important :** Dans Firebase Console → Authentication → Settings → **Authorized domains**, ajoutez votre domaine Netlify (ex. `votre-site.netlify.app`).

---

## 2. Déploiement sur Netlify
Le fichier `netlify.toml` est déjà configuré pour React/Vite (redirection SPA `/* -> /index.html` pour que `/admin` fonctionne directement) ainsi que la fonction serveur `netlify/functions/admin-code.mjs` pour `/api/admin/*`.

1. Poussez ce dépôt sur GitHub, GitLab ou Bitbucket.
2. Sur [Netlify](https://app.netlify.com/), cliquez sur **Add new site → Import an existing project**.
3. Paramètres de build détectés automatiquement :
   - **Build command :** `npm run build`
   - **Publish directory :** `dist`
4. Ajoutez les variables `VITE_FIREBASE_*` et `ADMIN_ACCESS_CODE` dans **Environment variables** (cochez bien **All scopes** ou **Functions** pour `ADMIN_ACCESS_CODE`).
5. Lancez **Deploy site** (ou **Deploys → Trigger deploy → Deploy site** si vous avez ajouté la variable après un premier déploiement).

> **Astuce Open Graph (WhatsApp) :** Une fois le site en ligne sur votre domaine définitif, remplacez les chemins relatifs `og:image` / `twitter:image` dans `index.html` par l'URL absolue `https://votre-domaine.netlify.app/assets/aistudio/burgers_session_15dad490.png` afin que WhatsApp affiche immédiatement la vignette.

---

## 3. Création et gestion du compte administrateur

### Accès propriétaire principal
L'ouverture de `/admin` (ou du lien **Espace administration** en bas de page) est protégée en deux étapes :
1. **Code d'accès serveur (`ADMIN_ACCESS_CODE`)** vérifié par `/api/admin/verify` (avec écran d'initialisation unique au premier lancement si la variable n'est pas encore définie).
2. **Firebase Authentication (Google Sign-In)** indispensable pour que les règles Firestore protègent strictement les données personnelles des invités.

Le compte propriétaire `mhzonesante@gmail.com` est autorisé par défaut dans `firestore.rules` et `src/firebase.ts` (avec vérification obligatoire de l'e-mail `email_verified == true`).

### Ajouter un autre administrateur
1. Demandez à la personne de tenter une première connexion Google sur `/admin` (elle verra son UID dans Firebase Console → **Authentication → Users**).
2. Dans **Firestore Database**, créez la collection `admins`.
3. Ajoutez un document dont **l'ID est exactement l'UID** de l'utilisateur, avec les champs :
   - `uid` (string) : l'UID Firebase
   - `email` (string) : son adresse e-mail vérifiée
   - `createdAt` (timestamp) : date actuelle
4. L'utilisateur peut immédiatement accéder au back-office.

*(Si vous souhaitez aussi activer la connexion e-mail/mot de passe, activez le fournisseur « Email/Password » dans Firebase Console → Authentication → Sign-in method.)*

---

## 4. Règles de sécurité Firestore (`firestore.rules`)
- **Public :** création uniquement sur `/reservations/{id}` (statut forcé `pending`, note interne vide, contrôle strict des types et de la somme `totalGuests == adults + children`).
- **Lecture / Liste / Modification / Suppression des réservations :** strictement réservées aux administrateurs authentifiés et vérifiés.
- **Informations de la soirée (`/eventSettings/nye2027`) :** lecture publique, écriture administrateur uniquement.

Pensez à relire et adapter `firestore.rules` (en particulier la liste des e-mails administrateurs) avant toute diffusion publique à grande échelle.
