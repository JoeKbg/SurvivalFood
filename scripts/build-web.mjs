import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "www");
const adminOutput = path.join(root, "www-admin");
const customerRedirectUrl = "com.survivalfood.app://login-callback";
const adminRedirectUrl = "com.survivalfood.admin://login-callback";
const pages = [
  "a-propos.html",
  "commande.html",
  "compte.html",
  "contact.html",
  "index.html",
  "panier.html",
  "produit.html",
  "produits.html",
  "solutions.html",
  "suivi.html",
];

// Vide les dossiers sans les supprimer : Windows refuse de supprimer un dossier utilisé par un serveur local.
for (const directory of [output, adminOutput]) {
  await mkdir(directory, { recursive: true });
  for (const entry of await readdir(directory)) {
    await rm(path.join(directory, entry), { recursive: true, force: true });
  }
}
for (const page of pages) {
  await cp(path.join(root, page), path.join(output, page));
}
for (const directory of ["admin", "assets"]) {
  await cp(path.join(root, directory), path.join(output, directory), { recursive: true });
}
for (const file of ["manifest.webmanifest", "service-worker.js"]) {
  await cp(path.join(root, file), path.join(output, file));
}

function addNativeAuth(html, scriptPath, redirectUrl) {
  if (html.includes(scriptPath)) return html;
  return html.replace(
    "</head>",
    `  <script>window.SURVIVAL_FOOD_NATIVE_AUTH_REDIRECT = ${JSON.stringify(redirectUrl)};</script>\n  <script src="${scriptPath}" defer></script>\n</head>`
  );
}

for (const page of [...pages, ...await readdir(path.join(root, "admin")).then(files => files.filter(file => file.endsWith(".html")).map(file => `admin/${file}`))]) {
  const destination = path.join(output, page);
  const relativeScript = page.startsWith("admin/")
    ? "../assets/js/native-auth.js"
    : "assets/js/native-auth.js";
  const redirectUrl = page.startsWith("admin/")
    ? adminRedirectUrl
    : customerRedirectUrl;
  const html = await readFile(destination, "utf8");
  await writeFile(destination, addNativeAuth(html, relativeScript, redirectUrl));
}

await build({
  entryPoints: [path.join(root, "assets/js/native-auth.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  outfile: path.join(output, "assets/js/native-auth.js"),
});

await cp(path.join(root, "assets"), path.join(adminOutput, "assets"), { recursive: true });
const adminHtml = await readFile(path.join(root, "admin/index.html"), "utf8");
const standaloneAdminHtml = addNativeAuth(adminHtml, "assets/js/native-auth.js", adminRedirectUrl)
  .replace('  <link rel="manifest" href="../manifest.webmanifest">\n', "")
  .replaceAll("../assets/", "assets/")
  .replaceAll("../index.html", "https://joekbg.github.io/SurvivalFood/")
  .replaceAll("../compte.html", "https://joekbg.github.io/SurvivalFood/compte.html");
await writeFile(path.join(adminOutput, "index.html"), standaloneAdminHtml);
await cp(
  path.join(output, "assets/js/native-auth.js"),
  path.join(adminOutput, "assets/js/native-auth.js")
);
