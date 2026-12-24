# Survival Food 

Application web et mobile de vente d'aliments d'urgence surgelés prêts à cuire avec livraison au Québec, basée à Longueuil (Québec).

## Profils et comptes canadiens

Les nouveaux comptes demandent un nom complet, un numéro WhatsApp et une adresse canadienne. La connexion Google reste disponible; l’inscription par courriel et mot de passe est également activée.

Après déploiement, exécutez `supabase/schema.sql` dans l’éditeur SQL du projet Supabase afin d’ajouter les champs de profil et le préfixe canadien des nouvelles références. Les anciennes commandes conservent leurs références `SF-000001`; les nouvelles utilisent `SF-CA-000001`.

Si une erreur `Could not find the 'address' column of 'profiles' in the schema cache` apparaît, exécutez aussi `supabase/profile-address.sql` dans l’éditeur SQL Supabase. Ce script ajoute les coordonnées du profil de façon idempotente et recharge le schéma PostgREST.

Dans **Authentication → URL Configuration**, définissez comme **Site URL** `https://joekbg.github.io/SurvivalFood/` et ajoutez `https://joekbg.github.io/SurvivalFood/**` à **Redirect URLs**. Pour le développement local, ajoutez aussi `http://127.0.0.1:5500/**` et `http://localhost:5500/**`. Vérifiez que le fournisseur **Email** est activé dans Supabase : ces URL servent à OAuth, à la confirmation de courriel et à la réinitialisation du mot de passe.

## Livraison et stock

L’administrateur fixe les frais de livraison par commande, sans taxes, dans **Administration → Produits → Livraison et paiement**. Ils valent 0 $ tant qu’ils ne sont pas définis. Annuler une commande remet ses articles en stock; la réactiver les retire de nouveau, si le stock le permet. Exécutez `supabase/schema.sql` avant de publier le site : sans lui, le panier bloque les commandes.

## Paiement

Après sa commande, le client choisit entre le virement Interac et l’argent comptant à la livraison; il retrouve ce choix dans **Mon compte** tant que la commande est impayée. L’administrateur inscrit l’adresse Interac dans **Administration → Produits → Livraison et paiement** (vide : Interac n’est pas proposé), puis marque lui-même la commande « Payée ». Aucune carte n’est acceptée sur le site.

Sur une base existante, exécutez `supabase/payment-methods.sql` **avant** de mettre le site à jour.

## Annulation par le client

Dans **Mon compte**, le client annule une commande « En attente » et impayée; ses articles reviennent en stock. Il peut ensuite la supprimer de sa liste : elle reste visible dans l’administration. Sur une base existante, exécutez `supabase/customer-cancel.sql` **avant** de mettre le site à jour.

## Boîte de réception client

Chaque article a trois photos : deux de l’article et une dans son sachet zip. Sur une base existante, exécutez `supabase/product-photos.sql` juste après la mise en ligne des images : sans lui, l’administration ne peut pas enregistrer un article.

Pour une nouvelle base, exécutez `supabase/schema.sql`, puis `supabase/admin-messages.sql` et `supabase/customer-inbox.sql` dans l’éditeur SQL Supabase. Sur une base existante, exécutez au minimum les deux derniers scripts dans cet ordre. Le dernier script associe les messages au compte, applique les règles RLS de lecture privée et active Realtime pour les messages et les réponses.

Déployez les fonctions mises à jour depuis la racine du dépôt avec `supabase functions deploy submit-contact-message` et `supabase functions deploy send-admin-message`. Les notifications e-mail et WhatsApp restent soumises à la configuration de leurs secrets Supabase et au consentement WhatsApp du client.

## Vérifications

`npm test` vérifie la base de données (commandes, stock, livraison), le mode hors connexion, les fichiers préchargés et les messages d’erreur. La mise en ligne est bloquée si un test échoue.

## Applications Android et iOS

L’application client réutilise le site avec Capacitor. L’application d’administration est un projet Android distinct (`com.survivalfood.admin`) et ne charge que l’interface d’administration.

```sh
npm ci
npm run cap:add:customer:android
npm run cap:sync:customer:android
npm run cap:open:customer:android

npm run cap:add:admin:android
npm run cap:sync:admin:android
npm run cap:open:admin:android
```

Le projet client iOS se prépare avec `npm run cap:add:customer:ios` puis `npm run cap:sync:customer:ios`. La compilation et la signature iOS exigent macOS avec Xcode. Android nécessite Android Studio et un JDK pris en charge.

Pour les connexions OAuth natives du client, ajoutez `com.survivalfood.app://login-callback` aux URL de redirection Supabase. L’application admin utilise une connexion par courriel et mot de passe et vérifie les droits avec la fonction `is_admin`.

Les commits mobiles sur `main` déclenchent **Build mobile test apps** : les APK Android de débogage client/admin et l’app iOS pour simulateur sont publiés comme artefacts GitHub Actions. L’app iOS de simulateur n’est pas installable sur un iPhone; TestFlight demandera un compte Apple Developer et une signature de distribution.
