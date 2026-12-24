import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");

function loadServiceWorker(fetch) {
  const handlers = {};
  const stored = new Map([["https://sf.test/produit.html", "produit"], ["./index.html", "accueil"]]);
  vm.runInNewContext(read("service-worker.js"), {
    URL, Promise, fetch,
    Response: { error: () => "erreur" },
    self: { location: { origin: "https://sf.test" }, addEventListener: (name, handler) => { handlers[name] = handler; } },
    caches: {
      open: async () => ({ put: async (request, copy) => stored.set(request.url, copy) }),
      match: async (request, options) => stored.get(
        typeof request === "string" ? request : options?.ignoreSearch ? request.url.split("?")[0] : request.url
      ),
    },
  });
  return async (url, mode = "cors", headers = {}) => {
    let result;
    handlers.fetch({ request: { url, mode, method: "GET", headers: new Headers(headers) }, respondWith: value => { result = value; }, waitUntil() {} });
    return result;
  };
}

test("le service worker sert la version en ligne, puis le cache hors connexion", async () => {
  const online = { ok: true, clone: () => "copie" };
  assert.equal(await loadServiceWorker(async () => online)("https://sf.test/produit.html"), online);

  // La lecture par morceaux d’une vidéo est laissée au navigateur
  assert.equal(await loadServiceWorker(async () => online)("https://sf.test/video.mp4", "no-cors", { Range: "bytes=0-" }), undefined);

  const offline = loadServiceWorker(async () => { throw new Error("hors ligne"); });
  assert.equal(await offline("https://sf.test/produit.html?id=tilapia", "navigate"), "produit");
  assert.equal(await offline("https://sf.test/inconnu.html", "navigate"), "accueil");
  assert.equal(await offline("https://sf.test/inconnu.js"), "erreur");
});

test("chaque fichier préchargé existe et chaque style ou script des pages est préchargé", () => {
  const shell = [...read("service-worker.js").matchAll(/^ {2}"\.\/(.+)",?\r?$/gm)].map(match => match[1]);
  shell.forEach(read);
  const pages = [...readdirSync(root).filter(file => file.endsWith(".html")), "admin/index.html"];
  for (const page of pages) {
    for (const [, asset] of read(page).matchAll(/(?:src|href)="(?:\.\.\/)?(assets\/(?:css|js)\/[^"]+)"/g)) {
      assert.ok(shell.includes(asset), `${page} utilise ${asset}, absent du service worker`);
    }
  }
});

test("le message d’une fonction Edge est lu dans sa réponse", async () => {
  const window = {};
  vm.runInNewContext(read("assets/js/supabase-client.js"), { window, navigator: {}, Boolean });
  const message = window.getFunctionErrorMessage;
  assert.equal(await message({ message: "non-2xx", context: { json: async () => ({ error: "Limite atteinte" }) } }), "Limite atteinte");
  assert.equal(await message({ message: "réseau", context: new TypeError("fetch") }), "réseau");
  assert.equal(await message({ message: "non-2xx", context: { json: async () => { throw new Error("vide"); } } }), "non-2xx");
});

test("seuls le panier et les messages exigent un compte", () => {
  const gated = readdirSync(root).filter(file => file.endsWith(".html") && /<body[^>]*\brequires-auth\b/.test(read(file)));
  assert.deepEqual(gated.sort(), ["contact.html", "panier.html"]);
});

test("chaque article a trois photos présentes dans le projet", () => {
  const window = {};
  vm.runInNewContext(read("assets/js/products.js"), { window });
  for (const product of window.PRODUCTS) {
    for (const photo of [product.image, product.image_2, product.image_bag]) {
      assert.ok(readFileSync(new URL(photo.replace("https://joekbg.github.io/SurvivalFood/", ""), root)).length, photo);
    }
  }
});
