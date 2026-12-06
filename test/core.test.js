// Pruebas de la lógica de Recordatorio de Citas.  Correr con:  npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const RC = require("../src/core.js");

const HOY = new Date(2026, 10, 18); // miércoles 18 de noviembre de 2026
const pick = (p) => ({ name: p.name, phones: p.phones, date: p.date, time: p.time, esp: p.esp });

// ------------------------------------------------ agendas reales (anonimizadas)
test("agenda de ginecología: lee los 12 pacientes tal como el PDF real", () => {
  const fx = require("./fixtures/agenda-ginecologia.json");
  const res = RC.agendaParse(fx.lines);
  assert.deepEqual(res.list.map(pick), fx.expected);
  assert.equal(res.place, "Hospital San Felix La Dorada");
  assert.equal(res.list.length, 12);
  // Teléfonos por paciente, incluidos los que quedan en el renglón de abajo.
  assert.deepEqual(res.list.map((p) => p.phones.length), [2, 1, 2, 3, 2, 1, 2, 2, 1, 2, 3, 2]);
  assert.deepEqual(res.list.map((p) => p.esp), Array(9).fill("Ginecología").concat(Array(3).fill("Obstetricia")));
  assert.ok(res.list.every((p) => p.date === "18-noviembre-2026"));
  assert.equal(res.list[0].time, "8:00 a.m.");
  assert.equal(res.list[11].time, "11:40 a.m.");
});

test("agenda de pediatría: entidad de 3 renglones y teléfonos con espacios", () => {
  const fx = require("./fixtures/agenda-pediatria.json");
  const res = RC.agendaParse(fx.lines);
  assert.deepEqual(res.list.map(pick), fx.expected);
  assert.equal(res.list.length, 18);
  assert.deepEqual(res.list.map((p) => p.phones.length), [2, 1, 2, 1, 1, 1, 1, 2, 1, 1, 1, 3, 1, 2, 1, 3, 3, 2]);
  assert.ok(res.list.every((p) => p.esp === "Pediatría" && p.date === "19-noviembre-2026"));
  // Horas de 7:00 a 12:40 cada 20 minutos.
  const horas = [];
  for (let m = 7 * 60; m <= 12 * 60 + 40; m += 20) {
    const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
    horas.push(h + ":" + mm + (h < 12 ? " a.m." : " p.m."));
  }
  assert.deepEqual(res.list.map((p) => p.time), horas);
  // El paciente de la entidad de 3 renglones conserva su nombre y su teléfono.
  assert.equal(res.list[10].name, "Suarez Cano Santiago");
  assert.equal(res.list[10].phones.length, 1);
  // Ningún nombre se confunde con texto del encabezado, servicio o entidad.
  assert.ok(res.list.every((p) => !/agenda|medica|servicio|entidad|consulta|especialista/i.test(p.name)));
});

// ------------------------------------------------------------- teléfonos
test("extractPhones: une números partidos por espacios", () => {
  assert.deepEqual(RC.extractPhones("NUEVA EPS 300 0233215"), ["3000233215"]);
  assert.deepEqual(RC.extractPhones("SALUD TOTAL S.A EPS 300 107 1047"), ["3001071047"]);
});
test("extractPhones: separa números pegados", () => {
  assert.deepEqual(RC.extractPhones("3001175776+3001183695"), ["3001175776", "3001183695"]);
  assert.deepEqual(RC.extractPhones("3001699421 --3001707340"), ["3001699421", "3001707340"]);
  assert.deepEqual(RC.extractPhones("3001280505/3001288424"), ["3001280505", "3001288424"]);
});
test("extractPhones: ignora el código de servicio y otras cifras", () => {
  assert.deepEqual(RC.extractPhones("890383 - CONSULTA DE CONTROL POR ESPECIALISTA 19/03"), []);
});
test("cleanPhone y fmtPhone", () => {
  assert.equal(RC.cleanPhone("3000233215", "57"), "573000233215");
  assert.equal(RC.cleanPhone("+57 300 023 3215", "52"), "573000233215");
  assert.equal(RC.fmtPhone("573000233215"), "+57 300 023 3215");
});

// ---------------------------------------------------------------- fechas
test("relWhen: hoy, mañana, pasado mañana y otras fechas", () => {
  assert.equal(RC.relWhen("18-noviembre-2026", HOY), "hoy, miércoles 18 de noviembre");
  assert.equal(RC.relWhen("19-noviembre-2026", HOY), "mañana, jueves 19 de noviembre");
  assert.equal(RC.relWhen("20-noviembre-2026", HOY), "pasado mañana, viernes 20 de noviembre");
  assert.equal(RC.relWhen("25-noviembre-2026", HOY), "el miércoles 25 de noviembre");
  assert.equal(RC.relWhen("19/11/2026", HOY), "mañana, jueves 19 de noviembre");
  assert.equal(RC.relWhen("3-enero-2027", HOY), "el domingo 3 de enero de 2027");
  assert.equal(RC.relWhen("20 nov", HOY), "el 20 nov");
  assert.equal(RC.relWhen("", HOY), "");
});
test("shortDate: fecha corta para la pantalla", () => {
  assert.equal(RC.shortDate("19-noviembre-2026"), "jue 19 nov");
  assert.equal(RC.shortDate("21-noviembre-2026"), "sáb 21 nov");
  assert.equal(RC.shortDate("20 nov"), "20 nov");
});

// --------------------------------------------------------------- mensajes
const PACIENTE = { name: "Ana Gómez", esp: "Pediatría", date: "19-noviembre-2026", time: "7:00 a.m." };
const TAGS = [{ key: "lugar", value: "Hospital San Félix" }, { key: "consultorio", value: "201" }, { key: "minutos", value: "40" }];
const RECORDATORIO = RC.defaultTemplate("recordatorio").text;

test("mensaje de recordatorio completo", () => {
  assert.equal(RC.buildMessage(RECORDATORIO, PACIENTE, TAGS, HOY),
    "Hola Ana Gómez, le recordamos su cita de Pediatría en Hospital San Félix mañana, jueves 19 de noviembre a las 7:00 a.m. " +
    "Le pedimos presentarse 40 minutos antes para que alcance a facturar. Recuerde traer su orden y autorización médica; " +
    "sin estos documentos no podrá asistir a su cita. Será admitido en el consultorio 201. " +
    "Por favor responda SÍ para confirmar su asistencia, o avísenos si no puede asistir. ¡Gracias!");
});
test("consultorio vacío: se quita la frase completa", () => {
  const tags = TAGS.map((t) => (t.key === "consultorio" ? { key: t.key, value: "" } : t));
  const msg = RC.buildMessage(RECORDATORIO, PACIENTE, tags, HOY);
  assert.ok(!/consultorio/i.test(msg));
  assert.ok(msg.includes("no podrá asistir a su cita. Por favor responda SÍ"));
  assert.ok(!/\.\./.test(msg));
});
test("lugar vacío: se quita con su conector", () => {
  const tags = TAGS.map((t) => (t.key === "lugar" ? { key: t.key, value: "" } : t));
  assert.ok(RC.buildMessage(RECORDATORIO, PACIENTE, tags, HOY).includes("su cita de Pediatría mañana, jueves"));
});
test("especialidad vacía: se quita con su conector", () => {
  const msg = RC.buildMessage(RECORDATORIO, { ...PACIENTE, esp: "" }, TAGS, HOY);
  assert.ok(msg.includes("su cita en Hospital San Félix mañana"));
});
test("etiqueta propia con valor, sin valor y etiqueta inexistente", () => {
  const tpl = "Hola {nombre}. Lo atiende {doctor}. Teléfono {fijo}.";
  const tags = [{ key: "doctor", value: "la Dra. Trujillo ($)" }];
  // {fijo} no existe: se quita su frase entera, no solo la etiqueta.
  assert.equal(RC.buildMessage(tpl, PACIENTE, tags, HOY), "Hola Ana Gómez. Lo atiende la Dra. Trujillo ($).");
  assert.equal(RC.buildMessage(tpl, PACIENTE, [{ key: "doctor", value: "" }], HOY), "Hola Ana Gómez.");
  // Una etiqueta borrada que sigue en la plantilla no deja "Lo atenderá." a medias.
  const conBorrada = RC.buildMessage(RECORDATORIO.replace("Por favor responda", "Lo atenderá {doctor}. Por favor responda"), PACIENTE, TAGS, HOY);
  assert.ok(!conBorrada.includes("Lo atenderá"));
  assert.ok(conBorrada.includes("consultorio 201. Por favor responda SÍ"));
});
test("las otras plantillas se arman sin huecos", () => {
  for (const id of ["segundo", "reprogramar", "cancelar"]) {
    const msg = RC.buildMessage(RC.defaultTemplate(id).text, PACIENTE, TAGS, HOY);
    assert.ok(!/[{}]/.test(msg), id);
    assert.ok(msg.includes("mañana, jueves 19 de noviembre a las 7:00 a.m."), id);
  }
});

// -------------------------------------------------------------- etiquetas
test("validateTagKey y normalizeTagKey", () => {
  assert.equal(RC.normalizeTagKey("Teléfono Consultorio"), "telefono_consultorio");
  assert.equal(RC.normalizeTagKey("{Doctor}"), "doctor");
  assert.ok(RC.validateTagKey("", TAGS));
  assert.ok(RC.validateTagKey("nombre", TAGS));   // automática
  assert.ok(RC.validateTagKey("lugar", TAGS));    // repetida
  assert.ok(RC.validateTagKey("1abc", TAGS));
  assert.equal(RC.validateTagKey("doctor", TAGS), "");
});
test("unknownTags avisa de etiquetas que no existen", () => {
  assert.deepEqual(RC.unknownTags("Hola {nombre}, {doctor} y {Doctor} en {lugar}", TAGS), ["doctor"]);
});

// ---------------------------------------------------------------- estados
test("statusOf: lo marcado manda; si no, avisado o pendiente", () => {
  const st = { sent: { a: true, b: true }, status: { b: "confirmo", c: "nocontesta" } };
  assert.equal(RC.statusOf(st, "a"), "avisado");
  assert.equal(RC.statusOf(st, "b"), "confirmo");
  assert.equal(RC.statusOf(st, "c"), "nocontesta");
  assert.equal(RC.statusOf(st, "d"), "pendiente");
});

// --------------------------------------------- datos guardados (migración)
test("migración desde la versión 1 con el mensaje por defecto", () => {
  const v1 = {
    patients: [{ name: "X", phone: "1", date: "", time: "" }], cc: "57", done: { "X|1||": true, "Y": false },
    tpl: "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} {cuando} a las {hora}. Le pedimos presentarse {minutos} minutos antes para que alcance a facturar. Recuerde traer su orden y autorización médica; sin estos documentos no podrá asistir a su cita. Será admitido en el consultorio {consultorio}. Si no puede asistir, por favor avísenos. ¡Gracias!",
    lugar: "Hospital San Félix", consultorio: "3", minutos: "20"
  };
  const s = RC.migrateState(v1);
  assert.equal(s.v, 2);
  assert.deepEqual(s.sent, { "X|1||": true });
  assert.deepEqual(s.tags, [{ key: "lugar", value: "Hospital San Félix" }, { key: "consultorio", value: "3" }, { key: "minutos", value: "40" }]);
  assert.equal(s.templates.length, 4);
  assert.equal(s.templates[0].text, RECORDATORIO);
  assert.equal(s.activeTemplate, "recordatorio");
  assert.equal(s.cc, "57");
});
test("migración desde la versión 1 con un mensaje personalizado: se conserva", () => {
  const s = RC.migrateState({ tpl: "Mi propio mensaje para {nombre}" });
  assert.equal(s.templates[0].text, "Mi propio mensaje para {nombre}");
});
test("sin datos guardados: valores por defecto", () => {
  const s = RC.migrateState(null);
  assert.deepEqual(s.tags.map((t) => t.key), ["lugar", "consultorio", "minutos"]);
  assert.equal(s.tags[2].value, "40");
  assert.equal(s.templates.length, 4);
  assert.equal(s.patients.length, 0);
});
test("versión 2: se conserva tal cual y se limpia lo inválido", () => {
  const v2 = {
    v: 2, patients: [], cc: "57", sent: { a: true }, status: { a: "confirmo", b: "raro" },
    tags: [{ key: "doctor", value: "Dra. X" }, { key: "Mal Nombre", value: "?" }],
    templates: [{ id: "t1", name: "Mía", text: "Hola {nombre}" }], activeTemplate: "no-existe", waApp: "business"
  };
  const s = RC.migrateState(v2);
  assert.equal(s.waApp, "business");
  assert.equal(RC.migrateState({ v: 2, waApp: "otro" }).waApp, "");
  assert.deepEqual(s.status, { a: "confirmo" });
  assert.deepEqual(s.tags, [{ key: "doctor", value: "Dra. X" }]);
  assert.deepEqual(s.templates, [{ id: "t1", name: "Mía", text: "Hola {nombre}" }]);
  assert.equal(s.activeTemplate, "t1");
});

// ------------------------------------------------------------------ respaldo
test("respaldo: ida y vuelta con tildes, ¡! y emojis, aunque WhatsApp parta el texto", () => {
  const base = RC.migrateState(null);
  const conf = RC.migrateState({
    v: 2, cc: "57", waApp: "business",
    tags: [{ key: "lugar", value: "Hospital San Félix" }, { key: "doctor", value: "la Dra. Peña 😊" }],
    templates: [{ id: "t1", name: "Mía ñ", text: "¡Hola {nombre}! Lo atiende {doctor}." }], activeTemplate: "t1",
    reminder: { on: true, time: "17:30", days: [2, 4, 6] }
  });
  const code = RC.exportConfig(conf);
  assert.ok(code.startsWith("RECORDATORIO-CITAS:"));
  const partido = "Mi respaldo:\n" + code.slice(0, 30) + "\n " + code.slice(30, 90) + "\n" + code.slice(90);
  const otro = { ...base, patients: [{ name: "Ana", phone: "1", date: "", time: "" }], sent: { x: true }, waApp: "personal" };
  const r = RC.importConfig(partido, otro);
  assert.equal(r.error, undefined);
  assert.equal(r.tags, 2);
  assert.equal(r.templates, 1);
  assert.deepEqual(r.state.tags, conf.tags);
  assert.deepEqual(r.state.templates, conf.templates);
  assert.equal(r.state.activeTemplate, "t1");
  assert.deepEqual(r.state.reminder, { on: true, time: "17:30", days: [2, 4, 6] });
  assert.equal(r.state.waApp, "business");
  // Los pacientes y sus estados no se tocan.
  assert.deepEqual(r.state.patients, otro.patients);
  assert.deepEqual(r.state.sent, { x: true });
});
test("respaldo del enlace web: no cambia el WhatsApp elegido en la APK", () => {
  const web = RC.migrateState(null);           // en la web waApp queda vacío
  const apk = { ...RC.migrateState(null), waApp: "business" };
  assert.equal(RC.importConfig(RC.exportConfig(web), apk).state.waApp, "business");
});
test("respaldo: textos que no sirven dan un mensaje claro", () => {
  const s = RC.migrateState(null);
  assert.match(RC.importConfig("hola", s).error, /no es un respaldo/);
  assert.match(RC.importConfig("RECORDATORIO-CITAS:abc$$", s).error, /dañado/);
  assert.match(RC.importConfig("RECORDATORIO-CITAS:" + Buffer.from('{"app":"otra"}').toString("base64"), s).error, /dañado/);
});
test("aviso diario: valores inválidos vuelven a los de por defecto", () => {
  assert.deepEqual(RC.normReminder(null), { on: false, time: "16:00", days: [2, 3, 4, 5, 6] });
  assert.deepEqual(RC.normReminder({ on: true, time: "25:00", days: [7, 2, 2, 9, "3"] }), { on: true, time: "16:00", days: [2, 3, 7] });
});

// ------------------------------------------------------------------- informe
test("timeToMinutes ordena mañana y tarde", () => {
  assert.equal(RC.timeToMinutes("7:20 a.m."), 440);
  assert.equal(RC.timeToMinutes("12:40 p.m."), 760);
  assert.equal(RC.timeToMinutes("12:10 a.m."), 10);
  assert.equal(RC.timeToMinutes("14:30"), 870);
  assert.equal(RC.timeToMinutes(""), 1440);
});
test("informe: agrupa por estado y ordena por hora", () => {
  const fx = require("./fixtures/agenda-pediatria.json");
  const pacientes = RC.agendaParse(fx.lines).list;
  const st = { ...RC.migrateState(null), patients: pacientes };
  const k = (i) => RC.keyFor(pacientes[i]);
  st.sent = { [k(0)]: true, [k(1)]: true, [k(2)]: true, [k(17)]: true, [k(5)]: true };
  st.status = { [k(17)]: "confirmo", [k(0)]: "confirmo", [k(2)]: "cancelo", [k(5)]: "nocontesta" };
  const r = RC.reportData(st, pacientes);
  assert.deepEqual(r.counts, { total: 18, confirmo: 2, cancelo: 1, nocontesta: 1, avisado: 1, pendiente: 13 });
  assert.deepEqual(r.groups.map((g) => g.label), ["Confirmaron", "Cancelaron", "No contestan", "Avisados, sin respuesta", "Por avisar"]);
  assert.deepEqual(r.groups[0].rows.map((x) => x.time), ["7:00 a.m.", "12:40 p.m."]);
  assert.equal(r.groups[0].rows[0].phone.startsWith("+57 "), true);
  assert.deepEqual(r.dates, ["19-noviembre-2026"]);
  assert.deepEqual(r.especialidades, ["Pediatría"]);
});
test("envío en serie guardado: se conserva si es válido y se descarta si no", () => {
  assert.deepEqual(RC.migrateState({ v: 2, batch: { queue: ["a", "b"], idx: 1 } }).batch, { queue: ["a", "b"], idx: 1 });
  assert.equal(RC.migrateState({ v: 2, batch: { queue: ["a"], idx: 3 } }).batch, null);
  assert.equal(RC.migrateState({ v: 2, batch: { queue: [1], idx: 0 } }).batch, null);
  assert.equal(RC.migrateState(null).batch, null);
});

// ------------------------------------------------------------- otros formatos
test("parsePasted: celdas copiadas de Excel", () => {
  const list = RC.parsePasted("Nombre\tTeléfono\tFecha\tHora\nAna\t3001112233\t20 nov\t8:00\nLuis\t3004445566\t20 nov\t8:20");
  assert.equal(list.length, 2);
  assert.deepEqual(list[1], { name: "Luis", phone: "3004445566", phones: ["3004445566"], date: "20 nov", time: "8:20" });
});
test("Excel: una celda con dos celulares se separa; otros números quedan como vienen", () => {
  const list = RC.rowsToPatients([["Nombre", "Teléfono"], ["Ana", "3000128486 / 300 013 6405"], ["Luis", "55 1234 5678"]]);
  assert.deepEqual(list[0].phones, ["3000128486", "3000136405"]);
  assert.equal(list[0].phone, "3000128486");
  assert.equal(list[1].phone, "55 1234 5678");
  assert.equal(list[1].phones, undefined);
});

// ------------------------------------------- defectos corregidos (CP-07 a CP-28)
test("D-13: un PDF de texto común no crea pacientes", () => {
  const res = RC.pdfLinesToPatients(["Receta de cocina", "Mezclar la harina con el azucar", "Hornear por media hora", "Servir frio"]);
  assert.equal(res.list.length, 0);
  assert.equal(res.agenda, false);
});
test("D-13: el lector general sigue aceptando renglones con teléfono u hora", () => {
  const res = RC.pdfLinesToPatients(["Ana Pérez 300 111 2233 20 nov 8:00", "Luis Gil 9:20 a.m.", "Servir frio"]);
  assert.deepEqual(res.list.map((p) => p.name), ["Ana Pérez", "Luis Gil"]);
});
test("D-14: una agenda del hospital con una sola cita da 1 paciente", () => {
  const fx = require("./fixtures/agenda-pediatria.json");
  const res = RC.pdfLinesToPatients(fx.lines.slice(0, 11));
  assert.equal(res.agenda, true);
  assert.equal(res.list.length, 1);
  assert.equal(res.list[0].name, "Gomez Ruiz Ana Maria");
  assert.equal(res.place, "Hospital San Felix La Dorada");
});
test("D-14: las agendas completas se siguen leyendo igual", () => {
  const fx = require("./fixtures/agenda-ginecologia.json");
  assert.equal(RC.pdfLinesToPatients(fx.lines).list.length, 12);
});
test("D-15: un número con código de otro país se respeta", () => {
  const list = RC.rowsToPatients([["Nombre", "Teléfono"], ["Luis", "+52 33 1234 5678"], ["Ana", "+57 300 111 2233"], ["Eva", "+1 305 555 0100 / 300 111 2244"]]);
  assert.deepEqual(list[0].phones, ["+523312345678"]);
  assert.equal(RC.fmtPhone(RC.cleanPhone(list[0].phones[0], "57")), "+523312345678");
  assert.deepEqual(list[1].phones, ["3001112233"]);
  assert.deepEqual(list[2].phones, ["+13055550100", "3001112244"]);
});
test("D-17: isPast distingue citas pasadas, de hoy y futuras", () => {
  assert.equal(RC.isPast("17-noviembre-2026", HOY), true);
  assert.equal(RC.isPast("18-noviembre-2026", HOY), false);
  assert.equal(RC.isPast("19-noviembre-2026", HOY), false);
  assert.equal(RC.isPast("sin fecha", HOY), false);
});
test("D-18: texto CSV con comas dentro de comillas", () => {
  const list = RC.parsePasted('Nombre,Teléfono,Fecha,Hora\n"Perez, Juan",300 111 2233,20-diciembre-2026,8:00 a.m.\n"Gomez ""Ana""",300 111 2255,,');
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "Perez, Juan");
  assert.deepEqual(list[0].phones, ["3001112233"]);
  assert.equal(list[0].date, "20-diciembre-2026");
  assert.equal(list[0].time, "8:00 a.m.");
  assert.equal(list[1].name, 'Gomez "Ana"');
});
test("D-19: dos citas idénticas tienen claves distintas", () => {
  const a = { name: "Ana", phone: "3001112233", date: "20 dic", time: "8:00" };
  const list = RC.markDuplicates([a, Object.assign({}, a), Object.assign({}, a, { time: "8:20" })]);
  const keys = list.map(RC.keyFor);
  assert.equal(new Set(keys).size, 3);
  assert.equal(keys[0], RC.keyFor(a));            // la primera conserva la clave de siempre
  assert.equal(list[2].dup, undefined);
});
