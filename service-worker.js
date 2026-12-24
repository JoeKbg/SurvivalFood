const CACHE_NAME = "survival-food-v6";
const APP_SHELL = [
  "./",
  "./index.html",
  "./produits.html",
  "./produit.html",
  "./panier.html",
  "./commande.html",
  "./compte.html",
  "./suivi.html",
  "./contact.html",
  "./a-propos.html",
  "./solutions.html",
  "./admin/index.html",
  "./manifest.webmanifest",
  "./assets/css/style.css",
  "./assets/css/checkout.css",
  "./assets/css/admin.css",
  "./assets/css/login.css",
  "./assets/js/app.js",
  "./assets/js/products.js",
  "./assets/js/supabase-config.js",
  "./assets/js/supabase-client.js",
  "./assets/js/auth.js",
  "./assets/js/account.js",
  "./assets/js/admin.js",
  "./assets/js/checkout.js",
  "./assets/icons/survival-food.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // La vidéo est lue par morceaux (réponses 206), que le cache ne peut pas enregistrer.
  if (request.headers.has("range")) return;

  // Réseau d'abord : sinon le HTML récent serait servi avec un ancien CSS ou JS après une mise en ligne.
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok && !url.search) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => (await caches.match(request, { ignoreSearch: true }))
        || (request.mode === "navigate" && (await caches.match("./index.html")))
        || Response.error())
  );
});
