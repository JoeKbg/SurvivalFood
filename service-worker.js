const CACHE_NAME = "survival-food-v1";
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
  "./assets/css/admin-messages.css",
  "./assets/js/app.js",
  "./assets/js/products.js",
  "./assets/js/supabase-config.js",
  "./assets/js/supabase-client.js",
  "./assets/js/auth.js",
  "./assets/js/account.js",
  "./assets/js/admin.js",
  "./assets/js/checkout.js",
  "./assets/js/tracking.js",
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

  if (request.mode === "navigate") {
    if (url.search) {
      event.respondWith(fetch(request));
      return;
    }

    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || (await caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
