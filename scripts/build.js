// Arma la app.
//   npm run build           → dist/recordatorio-citas.html  (para publicar en el enlace; sin <head>, lo pone la plataforma)
//                             dist/Recordatorio de Citas.html (versión descargable que se abre sola)
//   npm run build -- --android → además www/ para la APK: lectores de PDF y Excel incluidos, sin depender de internet
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = (f) => fs.readFileSync(path.join(root, "src", f), "utf8");

const CDN_XLSX = '<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>';
const CDN_PDF = '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>';
const FONTS = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n?/;

function inlineScripts(page) {
  for (const name of ["core.js", "app.js"]) {
    const tag = `<script src="${name}"></script>`;
    if (!page.includes(tag)) throw new Error(`No encontré ${tag} en src/index.html`);
    const code = src(name).replace(/<\/script/gi, "<\\/script");   // no cerrar la etiqueta antes de tiempo
    page = page.replace(tag, () => `<script>\n${code}</script>`);
  }
  return page;
}
function wrap(page, extraHead) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f766e">${extraHead || ""}
<style>
:root{color-scheme:light;padding-top:env(safe-area-inset-top,0);padding-bottom:env(safe-area-inset-bottom,0)}
html,body{margin:0}
body{font:14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
img{max-width:100%}
[hidden]{display:none!important}
</style>
</head>
<body>
${page}
</body>
</html>
`;
}

const page = inlineScripts(src("index.html"));
if (!page.includes(CDN_XLSX) || !page.includes(CDN_PDF)) throw new Error("Cambiaron las etiquetas de los lectores en src/index.html");

const dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, "recordatorio-citas.html"), page, "utf8");
// El archivo descargable sí puede bajar archivos (el informe PDF); el enlace publicado no.
fs.writeFileSync(path.join(dist, "Recordatorio de Citas.html"),
  wrap(page.replace("<script>\n", "<script>window.RC_CONFIG = { canDownload: true };</script>\n<script>\n")), "utf8");
console.log(`Listo: dist/recordatorio-citas.html (${Math.round(page.length / 1024)} KB) y dist/Recordatorio de Citas.html`);

if (process.argv.includes("--android")) {
  const www = path.join(root, "www");
  fs.rmSync(www, { recursive: true, force: true });
  fs.mkdirSync(path.join(www, "vendor"), { recursive: true });
  const vendor = {
    "xlsx.full.min.js": "node_modules/xlsx/dist/xlsx.full.min.js",
    "pdf.min.js": "node_modules/pdfjs-dist/build/pdf.min.js",
    "pdf.worker.min.js": "node_modules/pdfjs-dist/build/pdf.worker.min.js",
    "capacitor.js": "node_modules/@capacitor/core/dist/capacitor.js",
    "jspdf.umd.min.js": "node_modules/jspdf/dist/jspdf.umd.min.js"
  };
  for (const [name, from] of Object.entries(vendor)) fs.copyFileSync(path.join(root, from), path.join(www, "vendor", name));
  const local = page
    .replace(CDN_XLSX, '<script src="vendor/xlsx.full.min.js"></script>')
    .replace(CDN_PDF, '<script src="vendor/pdf.min.js"></script>')
    .replace(FONTS, "")                                   // sin internet: se usan las letras del teléfono
    .replace("<script>\n", '<script src="vendor/capacitor.js"></script>\n' +
      '<script>window.RC_CONFIG = { pdfWorker: "vendor/pdf.worker.min.js", jspdf: "vendor/jspdf.umd.min.js" };</script>\n<script>\n');
  fs.writeFileSync(path.join(www, "index.html"), wrap(local), "utf8");
  console.log("Listo: www/ para la APK (lectores incluidos, funciona sin internet)");
}
