import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "www");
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

await mkdir(output, { recursive: true });
for (const page of pages) {
  await cp(path.join(root, page), path.join(output, page));
}
for (const directory of ["admin", "assets"]) {
  await cp(path.join(root, directory), path.join(output, directory), { recursive: true });
}
for (const file of ["manifest.webmanifest", "service-worker.js"]) {
  await cp(path.join(root, file), path.join(output, file));
}

for (const page of [...pages, ...await readdir(path.join(root, "admin")).then(files => files.filter(file => file.endsWith(".html")).map(file => `admin/${file}`))]) {
  const destination = path.join(output, page);
  const relativeScript = page.startsWith("admin/")
    ? "../assets/js/native-auth.js"
    : "assets/js/native-auth.js";
  const html = await readFile(destination, "utf8");
  if (!html.includes(relativeScript)) {
    await writeFile(destination, html.replace("</head>", `  <script src="${relativeScript}" defer></script>\n</head>`));
  }
}

await build({
  entryPoints: [path.join(root, "assets/js/native-auth.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  outfile: path.join(output, "assets/js/native-auth.js"),
});
