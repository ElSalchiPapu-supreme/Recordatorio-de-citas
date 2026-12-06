/* Recordatorio de Citas — lógica sin interfaz.
   Lectura de agendas (PDF del hospital, Excel, texto pegado), armado de mensajes,
   etiquetas, plantillas, estados y migración de datos guardados.
   Funciona en el navegador (window.RC) y en Node (require) para las pruebas. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RC = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------- texto
  function normName(h) {
    return String(h || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  }
  function titleCase(l) {
    return String(l || "").replace(/\s+/g, " ").trim().toLowerCase()
      .replace(/(^|\s)([a-zñáéíóúü])/g, function (a, s, c) { return s + c.toUpperCase(); });
  }
  function fmtEsp(s) {
    var n = normName(s);
    if (n.indexOf("ginecolog") > -1 && n.indexOf("obstetr") > -1) return "Ginecología y Obstetricia";
    if (n.indexOf("ginecolog") > -1) return "Ginecología";
    if (n.indexOf("obstetr") > -1) return "Obstetricia";
    if (n.indexOf("pediatr") > -1) return "Pediatría";
    return titleCase(s);
  }

  // ------------------------------------------------------------ teléfonos
  function cleanPhone(raw, cc) {
    var s = String(raw == null ? "" : raw).trim();
    var plus = s.indexOf("+") === 0;
    var digits = s.replace(/\D/g, "");
    if (!digits) return "";
    if (plus || !cc) return digits;
    if (digits.indexOf(cc) === 0 && digits.length > cc.length + 6) return digits;
    return cc + digits;
  }
  function fmtPhone(cleaned) {
    if (/^57\d{10}$/.test(cleaned)) {
      var r = cleaned.slice(2);
      return "+57 " + r.slice(0, 3) + " " + r.slice(3, 6) + " " + r.slice(6);
    }
    return "+" + cleaned;
  }
  // Celulares colombianos (10 dígitos que empiezan por 3), tolerando espacios, guiones,
  // "+", "/", números pegados ("3001175776+3001183695") o partidos ("300 107 1047").
  function extractPhones(tail) {
    tail = String(tail || "").replace(/^\s*\d{5,6}\s*-/, "");   // quitar el código de servicio inicial
    var phones = [], runs = tail.match(/3\d[\d\s.\-+\/]{6,}/g) || [];
    runs.forEach(function (r) {
      var d = r.replace(/\D/g, ""), guard = 0;
      while (d.length >= 10 && guard < 8) {
        guard++;
        if (d[0] !== "3") { var k = d.indexOf("3"); if (k < 0) break; d = d.slice(k); continue; }
        var p = d.slice(0, 10);
        if (phones.indexOf(p) < 0) phones.push(p);
        d = d.slice(10);
      }
    });
    return phones;
  }

  // ------------------------------------------- texto de pdf.js en renglones
  // items: los de page.getTextContent().items ({str, transform}). Devuelve los renglones de UNA página.
  function groupTextItems(items) {
    var its = items.filter(function (i) { return i.str && i.str.trim() !== ""; });
    its.sort(function (a, b) {
      var dy = b.transform[5] - a.transform[5];
      if (Math.abs(dy) > 3) return dy;
      return a.transform[4] - b.transform[4];
    });
    var lines = [], cur = [], curY = null;
    its.forEach(function (it) {
      var y = it.transform[5];
      if (curY === null || Math.abs(y - curY) <= 3) { cur.push(it); if (curY === null) curY = y; }
      else { lines.push(cur); cur = [it]; curY = y; }
    });
    if (cur.length) lines.push(cur);
    return lines.map(function (ln) {
      ln.sort(function (a, b) { return a.transform[4] - b.transform[4]; });
      return ln.map(function (i) { return i.str; }).join(" ").replace(/\s+/g, " ").trim();
    }).filter(Boolean);
  }

  // ----------------------------------------- Agenda Médica (PDF del hospital)
  // pdf.js arma cada paciente en un renglón: Hora | Historia | Nombre | Servicio (890xxx - …) | Entidad | Teléfono,
  // y lo que no cabe (entidad o servicio largos, otro teléfono) sigue en los renglones de abajo.
  // Por eso cada paciente se ancla en SU hora y su bloque llega hasta la hora del siguiente.
  var RE_DATE_ES = /\b\d{1,2}\s*[-\/ ]\s*(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s*[-\/ ]\s*\d{2,4}\b/i;
  var RE_TIME_G = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])\.?\s?m\.?/gi;

  function parseBlock(block, date, esp, A) {
    var hora = parseInt(A.h, 10) + ":" + A.mm + " " + A.ap.toLowerCase() + ".m.";
    var rest = block.slice(A.len).replace(/^\s*\d{4,12}\s+/, "");   // quitar la hora y el nº de historia
    var name = "", tail = "";
    var svc = rest.search(/\d{5,6}\s*-/);
    if (svc > 0) { name = rest.slice(0, svc).trim(); tail = rest.slice(svc); }
    else {
      var cut = rest.search(/\s+(?:NUEVA\s+EPS|SALUD\s+TOTAL|SALUD\b|ENTIDAD|REGIONAL|FIDEICOMISO|EPS\b|3\d{3})/i);
      name = cut > 0 ? rest.slice(0, cut).trim() : rest.trim();
      tail = rest;
    }
    name = titleCase(name);
    var phones = extractPhones(tail);
    if (!name && !phones.length) return null;
    return { name: name || "(sin nombre)", phone: phones[0] || "", phones: phones, date: date, time: hora, esp: esp };
  }

  function agendaParse(lines) {
    lines = lines.map(function (l) { return String(l).trim(); }).filter(Boolean);
    var place = "", full = "", marks = [], gdate = "";
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i], n = normName(L), start = full.length;
      full += (full ? "\n" : "") + L;
      if (!place && n.indexOf("hospital") > -1) place = titleCase(L.replace(/^\s*ese\s+/i, ""));
      var md = L.match(RE_DATE_ES);
      if (md) { marks.push({ pos: start, type: "date", val: md[0].trim() }); if (!gdate) gdate = md[0].trim(); }
      var ms = L.match(/especialidad\s*:\s*(.+)$/i);
      if (ms) marks.push({ pos: start, type: "esp", val: fmtEsp(ms[1].trim()) });
    }
    var anchors = [], m, re = new RegExp(RE_TIME_G.source, "gi");
    while ((m = re.exec(full))) anchors.push({ idx: m.index, len: m[0].length, h: m[1], mm: m[2], ap: m[3] });
    var out = [];
    for (var a = 0; a < anchors.length; a++) {
      var A = anchors[a];
      var block = full.slice(A.idx, (a + 1 < anchors.length) ? anchors[a + 1].idx : full.length);
      var date = gdate, esp = "";
      for (var k = 0; k < marks.length; k++) {
        if (marks[k].pos <= A.idx) { if (marks[k].type === "date") date = marks[k].val; else esp = marks[k].val; }
      }
      var rec = parseBlock(block, date, esp, A);
      if (rec) out.push(rec);
    }
    return { list: out, place: place };
  }

  // --------------------------------------- otros formatos (uno por renglón)
  function lineToPatient(text) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    var work = text, time = "", date = "", phone = "";
    var mt = work.match(/\b\d{1,2}:\d{2}\s*(?:a\.?\s?m\.?|p\.?\s?m\.?|hrs?|horas?)?/i);
    if (mt) { time = mt[0].trim(); work = work.replace(mt[0], " "); }
    var md = work.match(/\b\d{1,2}\s*(?:de\s*)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-zñ.]*\.?(?:\s*(?:de\s*)?\d{2,4})?\b/i)
          || work.match(/\b\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{2,4})?\b/);
    if (md) { date = md[0].trim(); work = work.replace(md[0], " "); }
    var mp = work.match(/\+?\d[\d\s().\-]{6,}\d/);
    if (mp) {
      var digits = mp[0].replace(/\D/g, "");
      if (digits.length >= 8 && digits.length <= 15) { phone = mp[0].trim(); work = work.replace(mp[0], " "); }
    }
    var name = work.replace(/\s+/g, " ").replace(/^[\s.,;:|\-]+|[\s.,;:|\-]+$/g, "").trim();
    var nn = normName(name);
    var looksHeader = !phone && (nn.indexOf("nombre") > -1 || nn.indexOf("paciente") > -1 ||
      nn.indexOf("telefono") > -1 || nn.indexOf("celular") > -1);
    if (looksHeader || (!phone && !name)) return null;
    // Sin teléfono ni hora no es una cita: así un PDF de texto común no se vuelve una lista de pacientes.
    if (!phone && !time) return null;
    return { name: name || "(sin nombre)", phone: phone, date: date, time: time };
  }

  // Renglones de un PDF → pacientes. Si es la agenda del hospital se usa su lector (aunque tenga
  // una sola cita); si no, se toma un paciente por renglón.
  function pdfLinesToPatients(lines) {
    var ag = agendaParse(lines);
    var header = lines.some(function (l) {
      return /^\s*(?:especialidad|medico)\s*:/i.test(normName(l)) || /\bagenda\s+medica\b/.test(normName(l));
    });
    if (ag.list.length >= 2 || (ag.list.length === 1 && header)) return { list: ag.list, agenda: true, place: ag.place };
    var out = [];
    lines.forEach(function (t) { var pt = lineToPatient(t); if (pt) out.push(pt); });
    return { list: out, agenda: false, place: "" };
  }

  function pickHeader(headers, options) {
    for (var i = 0; i < headers.length; i++) {
      var h = normName(headers[i]);
      for (var j = 0; j < options.length; j++) if (h.indexOf(options[j]) !== -1) return i;
    }
    return -1;
  }
  function rowsToPatients(rows) {
    rows = rows.filter(function (r) { return r && r.some(function (c) { return String(c).trim() !== ""; }); });
    if (!rows.length) return [];
    var headers = rows[0].map(function (c) { return String(c); });
    var iName = pickHeader(headers, ["nombre", "paciente", "name"]);
    var iPhone = pickHeader(headers, ["tel", "cel", "whats", "phone", "movil", "numero"]);
    var iDate = pickHeader(headers, ["fecha", "dia", "date"]);
    var iTime = pickHeader(headers, ["hora", "time"]);
    var start = 1;
    if (iName === -1 && iPhone === -1) { iName = 0; iPhone = 1; iDate = 2; iTime = 3; start = 0; }
    var out = [];
    for (var r = start; r < rows.length; r++) {
      var row = rows[r];
      var name = iName > -1 ? String(row[iName] || "").trim() : "";
      var phone = iPhone > -1 ? String(row[iPhone] || "").trim() : "";
      if (!name && !phone) continue;
      var rec = {
        name: name || "(sin nombre)", phone: phone,
        date: iDate > -1 ? String(row[iDate] || "").trim() : "",
        time: iTime > -1 ? String(row[iTime] || "").trim() : ""
      };
      // Una celda puede traer varios celulares ("300… / 315…"): se separan como en el PDF.
      var found = phonesFromCell(phone);
      if (found.length) { rec.phone = found[0]; rec.phones = found; }
      out.push(rec);
    }
    return out;
  }
  // Celda de teléfonos → lista. Un número que empieza con + y otro código de país se deja completo
  // ("+52 33 1234 5678" → "+523312345678"); los colombianos se separan como en el PDF.
  function phonesFromCell(cell) {
    var out = [];
    String(cell || "").split(/\s*(?:[\/;,|]|\s+y\s+|\s+o\s+)\s*/i).forEach(function (part) {
      var digits = part.replace(/\D/g, "");
      var found = (/^\s*\+/.test(part) && digits.indexOf("57") !== 0)
        ? (digits.length >= 8 && digits.length <= 15 ? ["+" + digits] : [])
        : extractPhones(part);
      found.forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); });
    });
    return out;
  }
  // Un renglón de CSV: respeta las comillas ("Perez, Juan") y las comillas dobles dentro de ellas.
  function splitRow(line, sep) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"' && cur.trim() === "") { q = true; cur = ""; }
      else if (c === sep) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }
  function parsePasted(text) {
    var txt = String(text || "").trim();
    if (!txt) return [];
    var first = txt.split(/\r?\n/)[0];
    var sep = first.indexOf("\t") > -1 ? "\t" : (first.indexOf(";") > -1 ? ";" : ",");
    return rowsToPatients(txt.split(/\r?\n/).map(function (line) { return splitRow(line, sep); }));
  }

  // --------------------------------------------------------------- fechas
  var SP_MONTHS = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7,
    septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
    ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, set: 8, oct: 9, nov: 10, dic: 11 };
  var SP_WEEK = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  var SP_MON = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  function parseSpanishDate(str) {
    if (!str) return null;
    var s = normName(str);
    var m = s.match(/(\d{1,2})\s*[-\/ ]+\s*([a-z]+)\s*[-\/ ]+\s*(\d{4})/);
    if (m && SP_MONTHS[m[2]] != null) return new Date(+m[3], SP_MONTHS[m[2]], +m[1]);
    m = s.match(/(\d{1,2})\s*[\/-]\s*(\d{1,2})\s*[\/-]\s*(\d{2,4})/);
    if (m) { var y = +m[3]; if (y < 100) y += 2000; return new Date(y, (+m[2]) - 1, +m[1]); }
    return null;
  }
  function prettyDate(d, withYear) {
    var s = SP_WEEK[d.getDay()] + " " + d.getDate() + " de " + SP_MON[d.getMonth()];
    if (withYear) s += " de " + d.getFullYear();
    return s;
  }
  // "jue 19 nov" para mostrar en pantalla; si no se entiende la fecha, se deja como viene.
  function shortDate(str) {
    var d = parseSpanishDate(str);
    if (!d) return String(str || "");
    return SP_WEEK[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + SP_MON[d.getMonth()].slice(0, 3);
  }
  // "jueves 19 de noviembre de 2026" (para el informe); si no se entiende la fecha, se deja como viene.
  function longDate(str) {
    var d = parseSpanishDate(str);
    return d ? prettyDate(d, true) : String(str || "");
  }
  // "hoy, …" / "mañana, …" / "pasado mañana, …" / "el …", relativo a `now`.
  function relWhen(dateStr, now) {
    var d = parseSpanishDate(dateStr);
    if (!d) return dateStr ? ("el " + dateStr) : "";
    now = now || new Date();
    var t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diff = Math.round((d0 - t0) / 86400000);
    var pretty = prettyDate(d, d.getFullYear() !== now.getFullYear());
    if (diff === 0) return "hoy, " + pretty;
    if (diff === 1) return "mañana, " + pretty;
    if (diff === 2) return "pasado mañana, " + pretty;
    return "el " + pretty;
  }
  // true si la fecha de la cita ya pasó (antes de hoy). Sin fecha entendible: false.
  function isPast(dateStr, now) {
    var d = parseSpanishDate(dateStr);
    if (!d) return false;
    now = now || new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()) < new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  // ------------------------------------------------------------ etiquetas
  // Automáticas: salen de cada paciente. Las demás las configura el usuario (valor fijo).
  var AUTO_TAGS = [
    { key: "nombre", label: "nombre del paciente" },
    { key: "especialidad", label: "especialidad" },
    { key: "cuando", label: "hoy / mañana / pasado mañana" },
    { key: "fecha", label: "fecha tal como viene" },
    { key: "hora", label: "hora de la cita" }
  ];
  var DEFAULT_TAGS = [
    { key: "lugar", value: "" },
    { key: "consultorio", value: "" },
    { key: "minutos", value: "40" }
  ];
  function normalizeTagKey(raw) {
    return normName(raw).replace(/[{}]/g, "").replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
  }
  // Devuelve "" si la clave sirve, o el motivo por el que no.
  function validateTagKey(key, tags) {
    if (!key) return "Escribe un nombre para la etiqueta (solo letras, números o _).";
    if (key.length > 24) return "El nombre es muy largo (máximo 24 caracteres).";
    if (!/^[a-z][a-z0-9_]*$/.test(key)) return "Debe empezar con una letra y usar solo letras, números o _.";
    for (var i = 0; i < AUTO_TAGS.length; i++) {
      if (AUTO_TAGS[i].key === key) return "{" + key + "} ya existe y se llena sola con los datos del paciente.";
    }
    for (var j = 0; j < (tags || []).length; j++) {
      if (tags[j].key === key) return "Ya tienes una etiqueta {" + key + "}.";
    }
    return "";
  }
  // Etiquetas usadas en el texto que no existen (para avisar antes de enviar).
  function unknownTags(text, tags) {
    var known = {};
    AUTO_TAGS.forEach(function (t) { known[t.key] = 1; });
    (tags || []).forEach(function (t) { known[t.key] = 1; });
    var out = [], m, re = /\{([a-z0-9_]+)\}/gi;
    while ((m = re.exec(String(text || "")))) {
      var k = m[1].toLowerCase();
      if (!known[k] && out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }

  // ------------------------------------------------------------- mensaje
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  var CONNECTORS = "(?:de|del|en|para|al|a\\s+las|a\\s+la)";

  // Etiqueta automática vacía: se quita junto con su conector ("de {especialidad}").
  function fillAuto(t, key, val) {
    val = val == null ? "" : String(val).trim();
    var ph = "\\{" + esc(key) + "\\}";
    if (val) return t.replace(new RegExp(ph, "gi"), function () { return val; });
    return t.replace(new RegExp("\\s*\\b" + CONNECTORS + "\\s+" + ph, "gi"), "")
            .replace(new RegExp("\\s*" + ph, "gi"), "");
  }
  // Etiqueta configurable vacía: si va tras un conector ("en {lugar}") se quita con él;
  // si no ("…en el consultorio {consultorio}."), se quita la frase completa.
  function fillUser(t, key, val) {
    val = val == null ? "" : String(val).trim();
    var ph = "\\{" + esc(key) + "\\}";
    if (val) return t.replace(new RegExp(ph, "gi"), function () { return val; });
    t = t.replace(new RegExp("\\s*\\b" + CONNECTORS + "\\s+" + ph, "gi"), "");
    return t.replace(new RegExp("(^|[.!?¡¿])\\s*[^.!?]*" + ph + "[^.!?]*(?=[.!?]|$)", "gi"), "$1");
  }
  function tidy(t) {
    return t.replace(/\{[a-z0-9_]+\}/gi, "")        // etiquetas que no existen: no se envían
      .replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([.,;:!?])/g, "$1")
      .replace(/([.!?])[ \t]*([.!?])/g, "$1").replace(/\.{2,}/g, ".")
      .replace(/^[\s.,;:!?]+/, "").trim();
  }
  // text: plantilla; p: paciente; tags: [{key,value}]; now: fecha de "hoy" (opcional).
  function buildMessage(text, p, tags, now) {
    var t = String(text || "");
    (tags || []).forEach(function (tag) { t = fillUser(t, tag.key, tag.value); });
    // Etiquetas que ya no existen: se tratan como vacías, así no queda una frase a medias.
    unknownTags(t, tags).forEach(function (k) { t = fillUser(t, k, ""); });
    t = fillAuto(t, "nombre", p.name);
    t = fillAuto(t, "especialidad", p.esp);
    t = fillAuto(t, "cuando", relWhen(p.date, now));
    t = fillAuto(t, "fecha", p.date);
    t = fillAuto(t, "hora", p.time);
    return tidy(t);
  }

  // ----------------------------------------------------------- plantillas
  var DEFAULT_TEMPLATES = [
    { id: "recordatorio", name: "Recordatorio",
      text: "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} {cuando} a las {hora}. Le pedimos presentarse {minutos} minutos antes para que alcance a facturar. Recuerde traer su orden y autorización médica; sin estos documentos no podrá asistir a su cita. Será admitido en el consultorio {consultorio}. Por favor responda SÍ para confirmar su asistencia, o avísenos si no puede asistir. ¡Gracias!" },
    { id: "segundo", name: "Segundo aviso",
      text: "Hola {nombre}, le escribimos de nuevo para recordarle su cita de {especialidad} en {lugar} {cuando} a las {hora}. Por favor responda SÍ para confirmar su asistencia. Recuerde traer su orden y autorización médica. ¡Gracias!" },
    { id: "reprogramar", name: "Reprogramación",
      text: "Hola {nombre}, le informamos que su cita de {especialidad} programada para {cuando} a las {hora} debe ser reprogramada. Por favor comuníquese con nosotros para asignarle una nueva fecha. Disculpe las molestias." },
    { id: "cancelar", name: "Cancelación",
      text: "Hola {nombre}, le informamos que su cita de {especialidad} programada para {cuando} a las {hora} fue cancelada. Por favor comuníquese con nosotros si desea una nueva cita. Disculpe las molestias." }
  ];
  function defaultTemplate(id) {
    for (var i = 0; i < DEFAULT_TEMPLATES.length; i++) if (DEFAULT_TEMPLATES[i].id === id) return DEFAULT_TEMPLATES[i];
    return null;
  }
  // Textos por defecto de la versión anterior: si siguen sin tocar, pasan al texto nuevo.
  var V1_DEFAULT_TPLS = [
    "Hola {nombre}, le recordamos su cita el {fecha} a las {hora}. Por favor confirme su asistencia. ¡Gracias!",
    "Hola {nombre}, le recordamos su cita médica para el {fecha} a las {hora}. Le pedimos presentarse 20 minutos antes. Si no puede asistir, por favor avísenos. ¡Gracias!",
    "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} el {fecha} a las {hora}. Le pedimos presentarse 20 minutos antes. Si no puede asistir, por favor avísenos. ¡Gracias!",
    "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} el {fecha} a las {hora}. Le pedimos presentarse {minutos} minutos antes. Si no puede asistir, por favor avísenos. ¡Gracias!",
    "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} {cuando} a las {hora}. Le pedimos presentarse {minutos} minutos antes para que alcance a facturar (admisión). Recuerde traer su orden y autorización médica; sin estos documentos no podrá asistir a su cita. Si no puede asistir, por favor avísenos. ¡Gracias!",
    "Hola {nombre}, le recordamos su cita de {especialidad} en {lugar} {cuando} a las {hora}. Le pedimos presentarse {minutos} minutos antes para que alcance a facturar. Recuerde traer su orden y autorización médica; sin estos documentos no podrá asistir a su cita. Será admitido en el consultorio {consultorio}. Si no puede asistir, por favor avísenos. ¡Gracias!"
  ];

  // -------------------------------------------------------------- estados
  var STATUSES = {
    pendiente: { label: "Pendiente" },
    avisado: { label: "Avisado" },
    confirmo: { label: "Confirmó" },
    cancelo: { label: "Canceló" },
    nocontesta: { label: "No contesta" }
  };
  var STATUS_ORDER = ["pendiente", "avisado", "confirmo", "nocontesta", "cancelo"];
  function baseKey(p) { return p.name + "|" + p.phone + "|" + p.date + "|" + p.time; }
  // La clave guarda el estado de cada cita. Una cita repetida lleva "dup" (2, 3…) para tener el suyo.
  function keyFor(p) { return baseKey(p) + (p.dup ? "|" + p.dup : ""); }
  function markDuplicates(list) {
    var seen = {};
    return list.map(function (p) {
      var b = baseKey(p), q = {};
      seen[b] = (seen[b] || 0) + 1;
      Object.keys(p).forEach(function (k) { if (k !== "dup") q[k] = p[k]; });
      if (seen[b] > 1) q.dup = seen[b];
      return q;
    });
  }
  // Estado visible: el que marcó la persona; si no marcó nada, "avisado" si ya se le escribió o llamó.
  function statusOf(state, k) {
    var s = state.status && state.status[k];
    if (s && STATUSES[s] && s !== "pendiente" && s !== "avisado") return s;
    return state.sent && state.sent[k] ? "avisado" : "pendiente";
  }

  // --------------------------------------------------------- aviso diario
  // Días con la numeración de Capacitor: 1 = domingo … 7 = sábado.
  var DEFAULT_REMINDER = { on: false, time: "16:00", days: [2, 3, 4, 5, 6] };
  function normReminder(r) {
    r = r && typeof r === "object" ? r : {};
    var time = /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : DEFAULT_REMINDER.time;
    var days = Array.isArray(r.days) ? r.days.map(Number).filter(function (d, i, a) {
      return d >= 1 && d <= 7 && Math.floor(d) === d && a.indexOf(d) === i;
    }).sort() : DEFAULT_REMINDER.days.slice();
    return { on: r.on === true, time: time, days: days };
  }

  // --------------------------------------------------------------- estado
  function cloneTemplates() {
    return DEFAULT_TEMPLATES.map(function (t) { return { id: t.id, name: t.name, text: t.text }; });
  }
  function cloneTags() {
    return DEFAULT_TAGS.map(function (t) { return { key: t.key, value: t.value }; });
  }
  // Recibe lo que haya guardado (versión 1, versión 2 o nada) y devuelve un estado completo v2.
  function migrateState(raw) {
    var s = raw && typeof raw === "object" ? raw : {};
    var out = {
      v: 2,
      patients: Array.isArray(s.patients) ? s.patients.filter(function (p) { return p && typeof p === "object"; }) : [],
      cc: s.cc !== undefined && s.cc !== null ? String(s.cc) : "57",
      source: typeof s.source === "string" ? s.source : "",
      filterDate: typeof s.filterDate === "string" ? s.filterDate : "",
      filterStatus: typeof s.filterStatus === "string" ? s.filterStatus : "",
      sent: {}, status: {},
      tags: [], templates: [], activeTemplate: "recordatorio",
      // Solo en la APK: con qué WhatsApp se abren los mensajes ("" = aún no se eligió).
      waApp: ["auto", "personal", "business"].indexOf(s.waApp) > -1 ? s.waApp : "",
      reminder: normReminder(s.reminder),
      // Envío en serie en curso: claves de los pacientes que faltan y en cuál va.
      batch: s.batch && Array.isArray(s.batch.queue) && s.batch.queue.every(function (k) { return typeof k === "string"; }) &&
        s.batch.idx >= 0 && s.batch.idx < s.batch.queue.length ? { queue: s.batch.queue.slice(), idx: Math.floor(s.batch.idx) } : null
    };
    if (s.v === 2) {
      if (s.sent && typeof s.sent === "object") Object.keys(s.sent).forEach(function (k) { if (s.sent[k]) out.sent[k] = true; });
      if (s.status && typeof s.status === "object") Object.keys(s.status).forEach(function (k) {
        if (STATUSES[s.status[k]]) out.status[k] = s.status[k];
      });
      if (Array.isArray(s.tags)) out.tags = s.tags.filter(function (t) {
        return t && typeof t.key === "string" && /^[a-z][a-z0-9_]*$/.test(t.key);
      }).map(function (t) { return { key: t.key, value: t.value == null ? "" : String(t.value) }; });
      if (Array.isArray(s.templates)) out.templates = s.templates.filter(function (t) {
        return t && typeof t.id === "string" && typeof t.text === "string";
      }).map(function (t) { return { id: t.id, name: String(t.name || "Plantilla"), text: t.text }; });
      if (typeof s.activeTemplate === "string") out.activeTemplate = s.activeTemplate;
    } else {
      // Versión 1: "done" pasa a "avisado"; lugar, consultorio y minutos pasan a ser etiquetas.
      if (s.done && typeof s.done === "object") Object.keys(s.done).forEach(function (k) { if (s.done[k]) out.sent[k] = true; });
      var mm = s.minutos !== undefined && s.minutos !== null ? String(s.minutos) : "";
      out.tags = [
        { key: "lugar", value: s.lugar ? String(s.lugar) : "" },
        { key: "consultorio", value: s.consultorio ? String(s.consultorio) : "" },
        { key: "minutos", value: (mm === "" || mm === "20") ? "40" : mm }
      ];
      out.templates = cloneTemplates();
      var old = typeof s.tpl === "string" ? s.tpl.trim() : "";
      if (old && V1_DEFAULT_TPLS.indexOf(old) < 0) out.templates[0].text = old;   // la había personalizado
    }
    if (!out.templates.length) out.templates = cloneTemplates();
    if (!s.v && !out.tags.length) out.tags = cloneTags();
    var ids = out.templates.map(function (t) { return t.id; });
    if (ids.indexOf(out.activeTemplate) < 0) out.activeTemplate = ids[0];
    return out;
  }

  // --------------------------------------------------------------- informe
  // "7:20 a.m." / "12:40 p.m." / "14:30" → minutos desde medianoche (para ordenar); sin hora → al final.
  function timeToMinutes(t) {
    var m = String(t || "").match(/(\d{1,2}):(\d{2})\s*([ap])?/i);
    if (!m) return 24 * 60;
    var h = +m[1] % 12 + (m[3] && m[3].toLowerCase() === "p" ? 12 : (m[3] ? 0 : Math.floor(+m[1] / 12) * 12));
    return h * 60 + (+m[2]);
  }
  var REPORT_GROUPS = [
    { key: "confirmo", label: "Confirmaron" },
    { key: "cancelo", label: "Cancelaron" },
    { key: "nocontesta", label: "No contestan" },
    { key: "avisado", label: "Avisados, sin respuesta" },
    { key: "pendiente", label: "Por avisar" }
  ];
  // Datos del informe de un día (o de la lista que se pase): grupos por estado, ordenados por hora.
  function reportData(state, patients) {
    var counts = { total: patients.length }, groups = REPORT_GROUPS.map(function (g) {
      return { key: g.key, label: g.label, rows: [] };
    });
    var byKey = {};
    groups.forEach(function (g) { byKey[g.key] = g; counts[g.key] = 0; });
    patients.forEach(function (p) {
      var st = statusOf(state, keyFor(p));
      counts[st]++;
      var phones = (p.phones && p.phones.length) ? p.phones : (p.phone ? [p.phone] : []);
      byKey[st].rows.push({ time: p.time || "", name: p.name, phone: phones[0] ? fmtPhone(cleanPhone(phones[0], state.cc)) : "", esp: p.esp || "" });
    });
    groups.forEach(function (g) { g.rows.sort(function (a, b) { return timeToMinutes(a.time) - timeToMinutes(b.time); }); });
    var dates = [];
    patients.forEach(function (p) { if (p.date && dates.indexOf(p.date) < 0) dates.push(p.date); });
    var esps = [];
    patients.forEach(function (p) { if (p.esp && esps.indexOf(p.esp) < 0) esps.push(p.esp); });
    return { dates: dates, especialidades: esps, counts: counts, groups: groups };
  }

  // -------------------------------------------------------------- respaldo
  // La configuración (no los pacientes) viaja como un texto que se puede copiar, pegar o enviar por
  // WhatsApp. Va en base64 para que el teclado o WhatsApp no cambien comillas ni saltos de línea.
  var BACKUP_PREFIX = "RECORDATORIO-CITAS:";
  function b64encode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64decode(b64) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function exportConfig(state) {
    return BACKUP_PREFIX + b64encode(JSON.stringify({
      app: "recordatorio-citas", v: 2, cc: state.cc, waApp: state.waApp,
      tags: state.tags, templates: state.templates, activeTemplate: state.activeTemplate, reminder: state.reminder
    }));
  }
  // Devuelve { state, tags, templates } con la configuración aplicada (pacientes y estados se conservan),
  // o { error } con un mensaje para la persona.
  function importConfig(text, state) {
    var t = String(text || "").replace(/\s+/g, "");
    var i = t.indexOf(BACKUP_PREFIX);
    if (i < 0) return { error: "Eso no es un respaldo de Recordatorio de Citas. Pegue el texto completo, que empieza con RECORDATORIO-CITAS:" };
    var data;
    try { data = JSON.parse(b64decode(t.slice(i + BACKUP_PREFIX.length))); } catch (e) { data = null; }
    if (!data || data.app !== "recordatorio-citas") return { error: "El respaldo está incompleto o dañado. Cópielo otra vez, completo." };
    var clean = migrateState({ v: 2, cc: data.cc, waApp: data.waApp, tags: data.tags, templates: data.templates,
      activeTemplate: data.activeTemplate, reminder: data.reminder });
    var out = {};
    Object.keys(state).forEach(function (k) { out[k] = state[k]; });
    out.cc = clean.cc;
    out.tags = clean.tags;
    out.templates = clean.templates;
    out.activeTemplate = clean.activeTemplate;
    out.reminder = clean.reminder;
    if (clean.waApp) out.waApp = clean.waApp;   // un respaldo del enlace web no trae WhatsApp elegido
    return { state: out, tags: clean.tags.length, templates: clean.templates.length };
  }

  return {
    normName: normName, titleCase: titleCase, fmtEsp: fmtEsp,
    cleanPhone: cleanPhone, fmtPhone: fmtPhone, extractPhones: extractPhones,
    groupTextItems: groupTextItems, agendaParse: agendaParse,
    lineToPatient: lineToPatient, pdfLinesToPatients: pdfLinesToPatients,
    rowsToPatients: rowsToPatients, phonesFromCell: phonesFromCell, parsePasted: parsePasted,
    parseSpanishDate: parseSpanishDate, relWhen: relWhen, isPast: isPast, shortDate: shortDate, longDate: longDate,
    AUTO_TAGS: AUTO_TAGS, DEFAULT_TAGS: DEFAULT_TAGS, normalizeTagKey: normalizeTagKey,
    validateTagKey: validateTagKey, unknownTags: unknownTags,
    buildMessage: buildMessage,
    DEFAULT_TEMPLATES: DEFAULT_TEMPLATES, defaultTemplate: defaultTemplate,
    STATUSES: STATUSES, STATUS_ORDER: STATUS_ORDER, keyFor: keyFor, markDuplicates: markDuplicates, statusOf: statusOf,
    migrateState: migrateState,
    DEFAULT_REMINDER: DEFAULT_REMINDER, normReminder: normReminder,
    exportConfig: exportConfig, importConfig: importConfig,
    timeToMinutes: timeToMinutes, reportData: reportData
  };
});
