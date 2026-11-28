# Survival Food

Site HTML/CSS/JavaScript. Pour le développement, ouvrez le dossier avec Live Server dans Visual Studio Code.

- Site : `index.html`
- Panier et commande : `panier.html`
- Suivi d’une commande : `suivi.html`
- Administration : `admin/index.html`
- Base de données, authentification et règles d’accès : Supabase
- Les paiements en ligne ne sont pas encore activés; les commandes sont enregistrées pour traitement manuel.

## Utiliser le même service sur le web, Android et iOS

Le site reste l’application web principale. Il peut aussi être installé depuis un navigateur compatible (PWA), et le même code d’interface peut être empaqueté dans des applications Android/iOS avec Capacitor. Les commandes, profils, produits et conversations utilisent le même projet Supabase; une connexion Internet reste nécessaire pour consulter ou modifier les données. Le panier local d’un appareil ne se synchronise pas avant la validation de la commande.

### Site installable (PWA)

Le manifeste [`manifest.webmanifest`](manifest.webmanifest) et le service worker [`service-worker.js`](service-worker.js) permettent l’installation et la mise en cache de la coquille du site. Sur Android, ouvrez le site publié en HTTPS dans Chrome puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Sur iPhone/iPad, ouvrez-le en HTTPS dans Safari, touchez Partager, puis « Sur l’écran d’accueil ». L’utilisation de l’administration, de l’authentification et des données Supabase nécessite une connexion.

### Préparer les applications Android et iOS

Installez Node.js 22 ou plus récent, puis depuis la racine du dépôt :

```sh
npm install
npm run build:web
npx cap add android
npm run cap:sync
npm run cap:android
```

Le projet Android s’ouvre ensuite dans Android Studio. Pour iOS, sur un Mac avec Xcode, clonez le dépôt puis exécutez `npm install`, `npm run build:web`, `npx cap add ios`, `npm run cap:sync` et `npm run cap:ios`. La création/signature d’une version iOS requiert macOS et Xcode; elle ne peut pas être compilée ni publiée depuis Windows. Une fois les plateformes ajoutées, relancez `npm run cap:sync` après chaque changement du site. Ne publiez pas le dossier `www` manuellement : il est généré par `npm run build:web`.

Les connexions Google/Apple dans l’application native utilisent un retour vers `com.survivalfood.app://login-callback`. Après `npx cap add android` et `npx cap add ios` :

1. Ajoutez `com.survivalfood.app://login-callback` à la liste des URL de redirection autorisées dans Supabase Auth.
2. Dans `android/app/src/main/AndroidManifest.xml`, ajoutez à l’activité principale un filtre d’intention `VIEW` avec les catégories `DEFAULT` et `BROWSABLE`, et `<data android:scheme="com.survivalfood.app" android:host="login-callback" />`.
3. Dans `ios/App/App/Info.plist`, déclarez `com.survivalfood.app` comme URL scheme dans `CFBundleURLTypes`.
4. Les fournisseurs Google et Apple doivent continuer à utiliser l’URL de rappel Supabase affichée dans Auth → Providers. Remplacez également les URL locales Live Server dans Supabase Auth → URL Configuration par le domaine HTTPS final du site, puis autorisez ce domaine comme redirection web.

Avant la publication sur les stores, il faudra encore configurer le domaine final, les icônes/splashes natives et la signature des applications dans les comptes Google Play Console et Apple Developer. Les clés privées des fournisseurs OAuth restent dans Supabase et ne doivent pas être intégrées aux applications.

### Publier une adresse de test avec GitHub Pages

Le workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) publie automatiquement le site après chaque envoi sur la branche `main`. Dans GitHub, crée un dépôt, envoie-y le projet sans secrets, puis ouvre **Settings → Pages** et sélectionne **GitHub Actions** comme source. À la fin du workflow, GitHub affichera une URL de test de la forme `https://TON-UTILISATEUR.github.io/NOM-DU-DEPOT/`. Cette adresse sera accessible depuis n’importe quel navigateur; il n’est pas nécessaire d’acheter un domaine pour commencer.

Ajoute ensuite l’URL publique aux redirections autorisées dans **Supabase → Authentication → URL Configuration** (par exemple `https://TON-UTILISATEUR.github.io/NOM-DU-DEPOT/**`) et définis la Site URL. Ajoute la même URL aux origines web autorisées de Google OAuth et configure Apple si ce fournisseur est utilisé. Ne partage jamais une clé `service_role`, les secrets fournisseurs OAuth ou les clés Resend/WhatsApp.

Le dossier `.vs` contient des fichiers locaux Visual Studio : ne les publie pas dans un dépôt public. Le site livré par le workflow est construit dans `www` et n’inclut pas ce dossier. Si tu achètes un nom de domaine plus tard, GitHub Pages permet de le connecter depuis **Settings → Pages → Custom domain**, puis il faudra configurer les DNS chez le registraire.

## Activer Supabase

1. Créez un projet Supabase.
2. Dans l’éditeur SQL du projet, exécutez [`supabase/schema.sql`](supabase/schema.sql). Le catalogue de départ est ajouté avec un stock nul; ajustez les stocks dans l’administration avant d’ouvrir les ventes.
3. Si le schéma a déjà été installé, exécutez [`supabase/order-management.sql`](supabase/order-management.sql). Il ajoute les numéros de commande `SF-000001`, les balises personnalisables des commandes, les conversations sécurisées entre client et administrateur, ainsi que l’historique des changements de statut/paiement. Cette migration est nécessaire pour les références, le suivi et les balises. À exécuter une seule fois après le schéma (le script peut être relancé sans dupliquer les données).
4. Pour une base déjà créée, exécutez [`supabase/admin-messages.sql`](supabase/admin-messages.sql). Cette migration ajoute le numéro WhatsApp et le consentement, les sujets des messages, l’historique des réponses, les droits de suppression réservés aux administrateurs et l’obligation du numéro côté base avant toute nouvelle commande.
5. Pour transmettre les messages Contact à l’équipe et envoyer les réponses admin, créez un compte Resend et vérifiez l’adresse de l’expéditeur. Configurez WhatsApp Business Platform dans Meta et faites approuver deux modèles en français : un modèle de réponse client contenant `Survival Food vous écrit : {{1}}`, et un modèle de notification d’équipe contenant un seul paramètre, par exemple `Nouveau message client : {{1}}`. Dans l’onglet Messages de l’administration, indiquez l’adresse e-mail de réception et, si souhaité, le numéro WhatsApp de l’équipe au format international. Ce dernier doit être un destinataire joignable et distinct du numéro d’envoi Meta. Les réponses WhatsApp aux clients ne partent qu’avec leur consentement.

   Déployez les deux fonctions depuis la racine du dépôt, puis configurez leurs secrets dans Supabase (remplacez les valeurs par vos propres clés; ne les envoyez pas dans le chat et ne les ajoutez jamais au code) :

   ```sh
   supabase functions deploy submit-contact-message
   supabase functions deploy send-admin-message
   supabase secrets set RESEND_API_KEY=... SURVIVAL_FOOD_EMAIL_FROM="Survival Food <contact@votredomaine.com>" WHATSAPP_ACCESS_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... WHATSAPP_TEMPLATE_NAME=... WHATSAPP_TEMPLATE_LANGUAGE=fr WHATSAPP_ADMIN_TEMPLATE_NAME=... WHATSAPP_ADMIN_TEMPLATE_LANGUAGE=fr
   ```

   L’adresse d’envoi doit être vérifiée par Resend. Les messages du formulaire sont enregistrés dans l’administration puis transmis aux coordonnées configurées; les réponses admin sont envoyées au client. Les pièces jointes (maximum 5 fichiers et 4 Mo au total) sont envoyées par e-mail; WhatsApp reçoit le texte. Les états d’envoi sont conservés dans le panneau Messages.
6. Exécutez [`supabase/product-images.sql`](supabase/product-images.sql) dans l’éditeur SQL. Cela crée le stockage public `product-images` pour les photos (JPG, PNG ou WebP, 10 Mo maximum); seuls les administrateurs peuvent importer des images.
7. Dans les paramètres API du projet, copiez l’URL du projet et la clé publique `anon` ou `publishable` dans [`assets/js/supabase-config.js`](assets/js/supabase-config.js). Cette clé est destinée au navigateur. **N’ajoutez jamais la clé secrète `service_role` à ce dépôt ou au code client.**
8. Dans Supabase Auth → Providers, activez Google. Créez un identifiant OAuth de type Web dans Google Cloud, ajoutez l’origine Live Server ou celle du site publié aux origines JavaScript autorisées, puis ajoutez comme URI de redirection le rappel affiché dans Supabase (`https://ihksrqerpwkakkzaskwi.supabase.co/auth/v1/callback`). Saisissez le Client ID et le Client Secret dans Supabase, jamais dans les fichiers du site. Voir le [guide Google de Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
9. Pour Apple/iCloud, un compte Apple Developer est nécessaire. Créez un App ID avec la capacité « Sign in with Apple », un Services ID et une clé de connexion (`.p8`). Configurez le domaine et l’URI de rappel Supabase dans le Services ID, puis activez Apple dans Supabase Auth → Providers avec le Services ID, Team ID, Key ID et secret généré. Conservez la clé `.p8` en lieu sûr et renouvelez le secret Apple tous les six mois. Ne placez aucune clé Apple dans le dépôt. La connexion web Apple ne fournit pas toujours le nom; le client peut le compléter dans son compte ou à la commande. Voir le [guide Apple de Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple).
10. La configuration Supabase actuelle est prévue pour Live Server : Site URL `http://127.0.0.1:5500`, redirections autorisées `http://127.0.0.1:5500/**` et `http://localhost:5500/**`. Ouvrez le site avec un serveur HTTP, pas avec `file://`. Avant publication, remplacez Site URL par le domaine du site et ajoutez ses URL de redirection exactes dans Supabase Auth → URL Configuration. Google ou Apple créera le compte client lors de sa première connexion.
11. Dans Supabase Auth, créez et confirmez un compte de connexion dédié à l’administrateur. N’utilisez pas les comptes clients Google/Apple pour l’administration : seuls les comptes explicitement inscrits dans `admin_users` ont des droits.
12. Dans l’éditeur SQL, remplacez l’adresse ci-dessous par le courriel exact de l’administrateur et exécutez :

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where lower(email) = lower('admin@exemple.com')
   on conflict (user_id) do nothing;
   ```

   Vérifiez que la requête ajoute une ligne. Seuls les comptes présents dans `admin_users` peuvent accéder aux données d’administration; ne créez pas de formulaire public d’inscription administrateur.
13. Ouvrez `admin/index.html` via Live Server et connectez-vous. Le tableau permet de gérer les articles, leur stock, leur visibilité et leurs images (URL ou fichier importé depuis un téléphone/ordinateur), ainsi que les commandes, les conversations, les messages et les clients.

Chaque connexion Google ou Apple crée ou met à jour une fiche client dans `profiles`. À la première connexion, le client doit enregistrer un numéro WhatsApp au format international avant d’accéder aux commandes ou au suivi; l’accord WhatsApp reste facultatif et peut être modifié dans son compte. L’icône de compte en haut ouvre cet espace et affiche la photo du fournisseur lorsqu’elle est disponible (Apple ne fournit pas toujours de photo). Une commande est liée au compte connecté; le client ne peut consulter que ses propres commandes et détails, tandis que l’administrateur voit l’ensemble. La page `compte.html` affiche l’historique des achats et le statut des commandes. Le tableau Clients recense aussi les comptes qui n’ont pas encore commandé.

Les fonctions `place_order` et les politiques RLS appliquent l’authentification, la vérification du stock et les droits côté base. Les coordonnées modifiables au moment de la commande sont enregistrées comme un instantané de livraison et ne remplacent pas le profil; le client peut donc commander pour quelqu’un d’autre. Un article actif avec un stock nul reste visible comme « Épuisé » et ne peut pas être commandé; un article suspendu est masqué de la boutique. Le panier et le formulaire de livraison sont réunis sur `panier.html`; une confirmation en fenêtre propose une autre commande ou le suivi. `suivi.html` affiche l’état, les articles et l’adresse après connexion au compte qui a passé la commande. `compte.html` conserve l’historique des achats et les conversations. Dans l’administration, les informations de commande et la conversation s’ouvrent dans des fenêtres séparées, chaque commande possède une facture imprimable et les réponses aux messages sont envoyées par e-mail et, si le client y a consenti, par le modèle WhatsApp configuré.

Avant le lancement public, configurez les domaines autorisés dans Supabase Auth et activez une protection anti-spam pour le formulaire de contact. La clé `anon` est publique; la sécurité repose sur RLS et ne doit pas être remplacée par une clé secrète côté client.
