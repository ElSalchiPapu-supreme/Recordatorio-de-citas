// Crea datos de prueba ANONIMIZADOS a partir de una agenda real en PDF.
//
//   npm run fixture -- "<ruta a la agenda.pdf>" <nombre>
//
// Lee el PDF con pdf.js y el mismo agrupador de renglones que usa la app, cambia nombres,
// números de historia, teléfonos y nombre del médico por datos falsos (conservando espacios,
// guiones y saltos de línea, que es lo que hace difícil la lectura), y guarda el resultado en
// test/fixtures/<nombre>.json con lo que el lector debe extraer. El PDF real no se copia.
"use strict";
const fs = require("fs");
const path = require("path");
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
const RC = require("../src/core.js");

const FAKE_NAMES = [
  "GOMEZ RUIZ ANA MARIA", "PEREZ LOPEZ JUAN CARLOS", "MUÑOZ DIAZ LAURA", "TORRES VEGA CAMILA ANDREA",
  "ROJAS MORA PEDRO", "CASTRO LEON SOFIA", "VARGAS GIL MATEO", "RAMIREZ SOTO VALENTINA",
  "HERRERA PAZ DANIEL", "MEDINA RIOS ISABELLA", "SUAREZ CANO SANTIAGO", "ORTIZ LARA MARIANA",
  "CRUZ NIETO SAMUEL", "REYES PARRA LUCIA", "MORALES ARIAS TOMAS", "JIMENEZ SALAS EMMA",
  "NAVARRO PINTO DAVID", "SILVA ROMERO PAULA", "MENDEZ SOLER ANDRES", "AGUILAR RUBIO SARA",
  "CARDENAS LUNA MIGUEL", "OSORIO VELEZ ELENA", "QUINTERO BRAVO LUIS", "ACOSTA DUQUE CLARA"
];
function fakePhone(i, j) {
  const n = (104729 * (i + 1) + 7919 * (j + 3)) % 1000000000;
  return "3" + String(n).padStart(9, "0");
}
function fakeDigits(i, len) {
  let s = String(1 + (i % 9));
  while (s.length < len) s += String((i * 7 + s.length * 3) % 10);
  return s;
}

async function main() {
  const [pdfPath, outName] = process.argv.slice(2);
  if (!pdfPath || !outName) {
    console.error('Uso: npm run fixture -- "<agenda.pdf>" <nombre>');
    process.exit(1);
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), verbosity: 0 }).promise;
  let lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    lines = lines.concat(RC.groupTextItems((await page.getTextContent()).items));
  }
  const real = RC.agendaParse(lines);

  // 1) Historia y nombre: van entre la hora y el código de servicio de cada renglón de paciente.
  let row = 0;
  const realNames = [];
  lines = lines.map((L) => {
    const m = L.match(/^(\d{1,2}:\d{2}(?::\d{2})?\s*[ap]\.?\s?m\.?)\s+(\d{4,12})\s+(.*?)\s+(\d{5,6}\s*-.*)$/i);
    if (!m) return L;
    const i = row++;
    realNames.push(m[3]);
    return m[1] + " " + fakeDigits(i, m[2].length) + " " + FAKE_NAMES[i % FAKE_NAMES.length] + " " + m[4];
  });
  if (row !== real.list.length) throw new Error(`Renglones de paciente (${row}) ≠ pacientes leídos (${real.list.length})`);

  // 2) Teléfonos: se cambian dígito a dígito, conservando espacios y separadores.
  const phoneMap = {};
  real.list.forEach((p, i) => p.phones.forEach((ph, j) => { if (!phoneMap[ph]) phoneMap[ph] = fakePhone(i, j); }));
  Object.keys(phoneMap).forEach((ph) => {
    const re = new RegExp(ph.split("").join("[\\s.\\-+/~]*"), "g");
    lines = lines.map((L) => L.replace(re, (match) => {
      let q = 0;
      return match.replace(/\d/g, () => phoneMap[ph][q++]);
    }));
  });

  // Notas escritas junto a un teléfono ("3000764779~ CONTACTO"): suelen ser nombres de contacto.
  lines = lines.map((L) => L.replace(/~\s*[A-ZÑÁÉÍÓÚ]{2,}(?:\s+[A-ZÑÁÉÍÓÚ]{2,})*/g, "~ CONTACTO"));

  // 3) Nombre del médico: el renglón antes de "MEDICO :".
  const iMed = lines.findIndex((l) => /^MEDICO\s*:/i.test(l));
  if (iMed > 0) lines[iMed - 1] = "NOMBRE DEL MEDICO";

  // 4) Comprobar que no quedó nada real.
  const joined = lines.join("\n"), digitsOnly = joined.replace(/\D/g, "");
  realNames.forEach((n) => { if (joined.includes(n)) throw new Error("Quedó un nombre real en los datos"); });
  Object.keys(phoneMap).forEach((ph) => { if (digitsOnly.includes(ph)) throw new Error("Quedó un teléfono real en los datos"); });

  // 5) Lo que el lector debe extraer = lo que extraía del PDF real, con los datos falsos.
  const expected = real.list.map((p, i) => ({
    name: RC.titleCase(FAKE_NAMES[i % FAKE_NAMES.length]),
    phones: p.phones.map((ph) => phoneMap[ph]),
    date: p.date, time: p.time, esp: p.esp
  }));
  const again = RC.agendaParse(lines).list.map((p) => ({ name: p.name, phones: p.phones, date: p.date, time: p.time, esp: p.esp }));
  if (JSON.stringify(again) !== JSON.stringify(expected)) throw new Error("Los datos anonimizados no se leen igual que el original");

  const out = path.join(__dirname, "..", "test", "fixtures", outName + ".json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ place: real.place, lines, expected }, null, 2) + "\n", "utf8");
  console.log(`Listo: ${out} (${expected.length} pacientes, ${Object.keys(phoneMap).length} teléfonos anonimizados)`);
}
main().catch((e) => { console.error("Error:", e.message); process.exit(1); });
