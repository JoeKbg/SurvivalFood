# Survival Food 

Application web et mobile de vente d'aliments d'urgence surgelés prêts à cuire avec livraison au Québec, basée à Longueuil (Québec).

## Profils et comptes canadiens

Les nouveaux comptes demandent un nom complet, un numéro WhatsApp et une adresse canadienne. Google et Apple restent disponibles; l’inscription par courriel et mot de passe est également activée.

Après déploiement, exécutez `supabase/schema.sql` dans l’éditeur SQL du projet Supabase afin d’ajouter les champs de profil et le préfixe canadien des nouvelles références. Les anciennes commandes conservent leurs références `SF-000001`; les nouvelles utilisent `SF-CA-000001`.

Dans **Authentication → URL Configuration**, définissez comme **Site URL** `https://joekbg.github.io/SurvivalFood/` et ajoutez `https://joekbg.github.io/SurvivalFood/**` à **Redirect URLs**. Pour le développement local, ajoutez aussi `http://127.0.0.1:5500/**` et `http://localhost:5500/**`. Vérifiez que le fournisseur **Email** est activé dans Supabase : ces URL servent à OAuth, à la confirmation de courriel et à la réinitialisation du mot de passe.