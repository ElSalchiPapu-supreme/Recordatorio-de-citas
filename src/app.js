/* Recordatorio de Citas — interfaz. La lógica (lectura de agendas, mensajes, estados) vive en core.js. */
(function () {
  "use strict";
  var RC = window.RC;
  var LS_KEY = "recordatorio_citas_v1";
  // La APK define window.RC_CONFIG para usar los lectores incluidos en la app (sin internet).
  var CONFIG = Object.assign({
    pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    canDownload: false        // el archivo descargable sí puede bajar el informe; el enlace publicado no
  }, window.RC_CONFIG || {});
  // En la APK existen los plugins "Nativo" (android/…/NativoPlugin.java) y LocalNotifications; en el navegador no.
  var Cap = window.Capacitor;
  var Nativo = Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.registerPlugin ? Cap.registerPlugin("Nativo") : null;
  var LN = Nativo ? Cap.registerPlugin("LocalNotifications") : null;
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  function $(s) { return document.querySelector(s); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // ------------------------------------------------------------ estado
  function readStorage() {
    try { var raw = localStorage.getItem(LS_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  var state = RC.migrateState(readStorage());
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }

  var el = {
    list: $("#list"), empty: $("#empty"), toolbar: $("#toolbar"), counter: $("#counter"),
    tplSelect: $("#tplSelect"), sendTpl: $("#sendTpl"), tplName: $("#tplName"), tpl: $("#tpl"),
    tplWarn: $("#tplWarn"), chips: $("#chips"), tplReset: $("#tplReset"), tplDelete: $("#tplDelete"),
    preview: $("#preview"), previewLbl: $("#previewLbl"),
    tagList: $("#tagList"), newTagKey: $("#newTagKey"), newTagValue: $("#newTagValue"), tagErr: $("#tagErr"),
    cc: $("#cc"), paste: $("#paste"), statusFilter: $("#statusFilter"), dateFilter: $("#dateFilter"),
    toast: $("#toast")
  };

  // ------------------------------------------------------------ avisos
  var toastTimer = null;
  function toast(msg, isError) {
    el.toast.textContent = msg;
    el.toast.className = "toast" + (isError ? " error" : "");
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, isError ? 6000 : 3000);
  }
  // Acciones que borran algo piden un segundo toque (los diálogos del navegador no funcionan en todos lados).
  function confirmTap(btn, question, action) {
    if (btn.getAttribute("data-armed")) {
      clearTimeout(+btn.getAttribute("data-armed"));
      btn.removeAttribute("data-armed");
      btn.textContent = btn.getAttribute("data-label");
      btn.classList.remove("armed");
      action();
      return;
    }
    btn.setAttribute("data-label", btn.textContent);
    btn.textContent = question;
    btn.classList.add("armed");
    var t = setTimeout(function () {
      btn.removeAttribute("data-armed");
      btn.textContent = btn.getAttribute("data-label");
      btn.classList.remove("armed");
    }, 6000);
    btn.setAttribute("data-armed", String(t));
  }

  // ------------------------------------------------------- utilidades
  function activeTpl() {
    for (var i = 0; i < state.templates.length; i++) if (state.templates[i].id === state.activeTemplate) return state.templates[i];
    return state.templates[0];
  }
  function tagByKey(key) {
    for (var i = 0; i < state.tags.length; i++) if (state.tags[i].key === key) return state.tags[i];
    return null;
  }
  function phonesOf(p) {
    var raw = (p.phones && p.phones.length) ? p.phones : (p.phone ? [p.phone] : []);
    var out = [];
    raw.forEach(function (ph) { var c = RC.cleanPhone(ph, state.cc); if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  function distinctDates() {
    var seen = {}, arr = [];
    state.patients.forEach(function (p) { var d = p.date || ""; if (d && !seen[d]) { seen[d] = 1; arr.push(d); } });
    return arr;
  }
  function byDate() {
    return state.patients.filter(function (p) { return !state.filterDate || (p.date || "") === state.filterDate; });
  }
  function message(p) { return RC.buildMessage(activeTpl().text, p, state.tags); }
  function samplePatient() {
    var d = new Date(); d.setDate(d.getDate() + 1);
    return { name: "María López", esp: "Pediatría", time: "8:00 a.m.",
      date: d.getDate() + "-" + MESES[d.getMonth()] + "-" + d.getFullYear() };
  }

  // ------------------------------------------- plantillas y etiquetas
  function renderTplOptions() {
    var opts = state.templates.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === state.activeTemplate ? " selected" : "") + ">" + esc(t.name || "Sin nombre") + "</option>";
    }).join("");
    el.tplSelect.innerHTML = opts;
    el.sendTpl.innerHTML = opts;
  }
  function renderChips() {
    var auto = RC.AUTO_TAGS.map(function (t) {
      return '<button type="button" class="chip" data-tag="{' + t.key + '}" title="' + esc(t.label) + '" aria-label="{' + t.key + "}, " + esc(t.label) + '">{' + t.key + "}</button>";
    });
    var user = state.tags.map(function (t) {
      return '<button type="button" class="chip user" data-tag="{' + esc(t.key) + '}">{' + esc(t.key) + "}</button>";
    });
    el.chips.innerHTML = auto.concat(user).join("");
  }
  function renderTags() {
    if (!state.tags.length) {
      el.tagList.innerHTML = '<p class="hint" style="margin:0">No tienes etiquetas propias. Agrega una abajo.</p>';
      return;
    }
    el.tagList.innerHTML = state.tags.map(function (t) {
      var k = esc(t.key);
      var ph = t.key === "minutos" ? "ej: 40" : t.key === "consultorio" ? "ej: 201" : t.key === "lugar" ? "ej: Hospital San Félix" : "";
      return '<div class="tag-row">' +
        '<label class="tag-key" for="tagv-' + k + '">{' + k + "}</label>" +
        '<input type="text" id="tagv-' + k + '" data-tagkey="' + k + '" value="' + esc(t.value) + '" placeholder="' + esc(ph) + '">' +
        '<button type="button" class="icon-btn" data-deltag="' + k + '" aria-label="Quitar la etiqueta {' + k + '}">Quitar</button>' +
        "</div>";
    }).join("");
  }
  function renderWarn() {
    var unknown = RC.unknownTags(activeTpl().text, state.tags);
    el.tplWarn.hidden = !unknown.length;
    if (unknown.length) {
      el.tplWarn.textContent = "El mensaje usa " + unknown.map(function (k) { return "{" + k + "}"; }).join(", ") +
        ", que no existe. Créala en “Mis etiquetas” o bórrala del texto; si no, no se enviará.";
    }
  }
  function renderPreview() {
    var p = byDate()[0];
    el.previewLbl.textContent = p ? "Así le llegará a " + p.name + ":" : "Así se verá el mensaje (ejemplo):";
    el.preview.textContent = message(p || samplePatient());
  }
  function renderSettings() {
    renderTplOptions();
    var t = activeTpl();
    if (document.activeElement !== el.tplName) el.tplName.value = t.name;
    if (document.activeElement !== el.tpl) el.tpl.value = t.text;
    el.tplReset.hidden = !RC.defaultTemplate(t.id);
    el.tplDelete.disabled = state.templates.length <= 1;
    el.cc.value = state.cc;
    renderChips();
    renderTags();
    renderWarn();
    renderPreview();
  }

  // ------------------------------------------------------------ lista
  var WA_ICON = '<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M.057 24l1.687-6.163a11.867 11.867 0 01-1.587-5.945C.16 5.335 5.495 0 12.05 0a11.82 11.82 0 018.413 3.488 11.82 11.82 0 013.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 01-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.82 9.82 0 001.516 5.26l-.999 3.648 3.472-.607zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.372-.025-.521-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg>';
  var CALL_ICON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>';
  var ST_BUTTONS = [
    { st: "confirmo", label: "✓ Confirmó" },
    { st: "nocontesta", label: "No contesta" },
    { st: "cancelo", label: "✕ Canceló" }
  ];
  var FILTER_LABELS = { "": "Todos", pendiente: "Por avisar", avisado: "Avisados", confirmo: "Confirmaron", nocontesta: "No contestan", cancelo: "Cancelaron" };

  function cardHtml(p) {
    var k = RC.keyFor(p), kEnc = encodeURIComponent(k);
    var st = RC.statusOf(state, k);
    var cl = phonesOf(p), primary = cl[0] || "", extra = cl.slice(1);
    var msg = encodeURIComponent(message(p));
    var more = !extra.length ? "" : '<div class="more-phones">' + extra.map(function (c) {
      return '<div class="ph-row"><span class="num">' + esc(RC.fmtPhone(c)) + "</span>" +
        '<a class="btn mini act-call" href="tel:+' + c + '" data-k="' + kEnc + '">Llamar</a>' +
        '<a class="btn mini act-wa" href="https://wa.me/' + c + "?text=" + msg + '" target="_blank" rel="noopener" data-k="' + kEnc + '">WhatsApp</a></div>';
    }).join("") + "</div>";
    return '<div class="card' + (st === "confirmo" || st === "cancelo" ? " closed" : "") + '">' +
      '<div class="card-head"><div class="who">' +
        '<div class="name">' + esc(p.name) + "</div>" +
        (p.esp ? '<div class="meta">' + esc(p.esp) + "</div>" : "") +
        '<div class="tel">' + (primary ? esc(RC.fmtPhone(primary)) + (extra.length ? ' <span style="opacity:.7">(+' + extra.length + ")</span>" : "")
          : '<span class="flag">⚠ Sin teléfono</span>') + "</div>" +
        (RC.isPast(p.date) ? '<div class="flag">⚠ Esta cita ya pasó</div>' : "") +
      '</div><div class="side">' +
        ((p.date || p.time) ? '<div class="appt"><div class="d">' + esc(RC.shortDate(p.date)) + "</div>" + esc(p.time || "") + "</div>" : "") +
        '<span class="pill pill-' + st + '">' + RC.STATUSES[st].label + "</span>" +
      "</div></div>" +
      '<div class="actions">' +
        (primary ? '<a class="btn act-wa" href="https://wa.me/' + primary + "?text=" + msg + '" target="_blank" rel="noopener" data-k="' + kEnc + '">' + WA_ICON + "WhatsApp</a>"
          : '<span class="btn act-wa" style="opacity:.4">WhatsApp</span>') +
        (primary ? '<a class="btn act-call" href="tel:+' + primary + '" data-k="' + kEnc + '">' + CALL_ICON + "Llamar</a>"
          : '<span class="btn act-call" style="opacity:.4">Llamar</span>') +
      "</div>" +
      '<div class="st-row" role="group" aria-label="Respuesta de ' + esc(p.name) + '">' + ST_BUTTONS.map(function (b) {
        return '<button type="button" class="st-btn" data-st="' + b.st + '" data-k="' + kEnc + '" aria-pressed="' + (st === b.st) + '">' + b.label + "</button>";
      }).join("") + "</div>" + more + "</div>";
  }

  function renderList() {
    var has = state.patients.length > 0;
    el.empty.hidden = has;
    el.toolbar.hidden = !has;
    $("#listActions").hidden = !has;
    $("#reviewBanner").hidden = !(has && state.source === "pdf");
    $("#emptyTitle").textContent = "Aún no hay pacientes";

    // Filtro por día (agendas de varios días)
    var dates = distinctDates();
    if (state.filterDate && dates.indexOf(state.filterDate) < 0) state.filterDate = "";
    el.dateFilter.hidden = dates.length < 2;
    el.dateFilter.innerHTML = dates.length < 2 ? "" : '<span class="lbl">Día:</span>' +
      '<button class="fchip' + (!state.filterDate ? " on" : "") + '" data-date="">Todos</button>' +
      dates.map(function (d) { return '<button class="fchip' + (state.filterDate === d ? " on" : "") + '" data-date="' + esc(d) + '">' + esc(RC.shortDate(d)) + "</button>"; }).join("");

    // Conteo por estado del día elegido
    var day = byDate(), counts = { pendiente: 0, avisado: 0, confirmo: 0, nocontesta: 0, cancelo: 0 };
    day.forEach(function (p) { counts[RC.statusOf(state, RC.keyFor(p))]++; });
    if (state.filterStatus && !counts[state.filterStatus]) state.filterStatus = "";
    el.statusFilter.hidden = !has;
    el.statusFilter.innerHTML = has ? ['<button class="fchip' + (!state.filterStatus ? " on" : "") + '" data-status="">Todos ' + day.length + "</button>"]
      .concat(RC.STATUS_ORDER.filter(function (s) { return counts[s]; }).map(function (s) {
        return '<button class="fchip' + (state.filterStatus === s ? " on" : "") + '" data-status="' + s + '">' + FILTER_LABELS[s] + " " + counts[s] + "</button>";
      })).join("") : "";

    var vis = day.filter(function (p) { return !state.filterStatus || RC.statusOf(state, RC.keyFor(p)) === state.filterStatus; });
    el.list.innerHTML = vis.map(cardHtml).join("");

    var total = day.length || 1;
    $("#pbConf").style.width = (counts.confirmo / total * 100) + "%";
    $("#pbAvis").style.width = (counts.avisado / total * 100) + "%";
    $("#pbOther").style.width = ((counts.nocontesta + counts.cancelo) / total * 100) + "%";
    var faltan = has ? pendingQueue().length : 0, sendAll = $("#sendAll");
    // Pendientes que no se pueden avisar por aquí: no tienen teléfono.
    var sinTel = day.filter(function (p) { return RC.statusOf(state, RC.keyFor(p)) === "pendiente" && !phonesOf(p).length; }).length;
    sendAll.disabled = !faltan || !!state.batch;
    sendAll.textContent = state.batch ? "Enviando a todos…" : faltan ? "Enviar a todos los que faltan (" + faltan + ")"
      : sinTel ? (sinTel === 1 ? "Falta 1 paciente sin teléfono" : "Faltan " + sinTel + " pacientes sin teléfono")
      : "Ya se avisó a todos";
    $("#pdfReport").hidden = !(Nativo || CONFIG.canDownload);
    el.counter.textContent = day.length + (day.length === 1 ? " cita" : " citas") +
      " · " + counts.confirmo + (counts.confirmo === 1 ? " confirmó" : " confirmaron") +
      " · " + counts.pendiente + " por avisar";
  }

  function render() { renderSettings(); renderList(); renderBatch(); }

  // ----------------------------------------------- eventos: plantillas
  function chooseTemplate(id) { state.activeTemplate = id; save(); render(); }
  el.tplSelect.addEventListener("change", function () { chooseTemplate(el.tplSelect.value); });
  el.sendTpl.addEventListener("change", function () {
    chooseTemplate(el.sendTpl.value);
    toast("Ahora se envía: " + activeTpl().name);
  });
  el.tplName.addEventListener("input", function () {
    activeTpl().name = el.tplName.value.trim() || "Sin nombre";
    save(); renderTplOptions();
  });
  el.tpl.addEventListener("input", function () {
    activeTpl().text = el.tpl.value;
    save(); renderWarn(); renderPreview(); renderList();
  });
  $("#tplNew").addEventListener("click", function () {
    var t = { id: "t" + Date.now(), name: "Nueva plantilla", text: activeTpl().text };
    state.templates.push(t);
    state.activeTemplate = t.id;
    save(); render();
    el.tplName.focus(); el.tplName.select();
    toast("Plantilla creada. Cámbiale el nombre y el texto.");
  });
  el.tplReset.addEventListener("click", function () {
    var def = RC.defaultTemplate(activeTpl().id);
    if (!def) return;
    confirmTap(el.tplReset, "¿Seguro? Toca otra vez", function () {
      activeTpl().text = def.text;
      save(); render();
      toast("Se restauró el texto original.");
    });
  });
  el.tplDelete.addEventListener("click", function () {
    if (state.templates.length <= 1) return;
    confirmTap(el.tplDelete, "¿Eliminar? Toca otra vez", function () {
      var name = activeTpl().name;
      state.templates = state.templates.filter(function (t) { return t.id !== state.activeTemplate; });
      state.activeTemplate = state.templates[0].id;
      save(); render();
      toast("Se eliminó la plantilla “" + name + "”.");
    });
  });
  el.chips.addEventListener("click", function (e) {
    var c = e.target.closest("[data-tag]");
    if (!c) return;
    var tag = c.getAttribute("data-tag"), ta = el.tpl;
    var s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
    ta.value = v.slice(0, s) + tag + v.slice(en);
    ta.focus(); ta.selectionStart = ta.selectionEnd = s + tag.length;
    activeTpl().text = ta.value;
    save(); renderWarn(); renderPreview(); renderList();
  });

  // ----------------------------------------------- eventos: etiquetas
  el.tagList.addEventListener("input", function (e) {
    var key = e.target.getAttribute("data-tagkey");
    var t = key && tagByKey(key);
    if (!t) return;
    t.value = e.target.value;
    save(); renderPreview(); renderList();
  });
  el.tagList.addEventListener("click", function (e) {
    var b = e.target.closest("[data-deltag]");
    if (!b) return;
    var key = b.getAttribute("data-deltag");
    confirmTap(b, "¿Quitar?", function () {
      state.tags = state.tags.filter(function (t) { return t.key !== key; });
      save(); render();
      toast("Se quitó la etiqueta {" + key + "}.");
    });
  });
  function addTag() {
    var key = RC.normalizeTagKey(el.newTagKey.value);
    var err = RC.validateTagKey(key, state.tags);
    el.tagErr.hidden = !err;
    el.tagErr.textContent = err;
    if (err) { el.newTagKey.focus(); return; }
    state.tags.push({ key: key, value: el.newTagValue.value.trim() });
    el.newTagKey.value = ""; el.newTagValue.value = "";
    save(); render();
    toast("Etiqueta {" + key + "} creada. Tócala arriba para ponerla en el mensaje.");
  }
  $("#addTag").addEventListener("click", addTag);
  [el.newTagKey, el.newTagValue].forEach(function (inp) {
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addTag(); } });
  });

  // En la APK se abre WhatsApp directamente (o WhatsApp Business), sin pasar por el navegador.
  function openWhatsAppNative(href) {
    var m = (href || "").match(/wa\.me\/(\d+)\?text=(.*)$/);
    if (!m) return;
    Nativo.abrirWhatsApp({ phone: m[1], text: decodeURIComponent(m[2]), app: state.waApp || "auto" })
      .catch(function (err) { toast((err && err.message) || "No se pudo abrir WhatsApp.", true); });
  }
  function waLink(p) { return "https://wa.me/" + phonesOf(p)[0] + "?text=" + encodeURIComponent(message(p)); }
  function patientByKey(k) {
    for (var i = 0; i < state.patients.length; i++) if (RC.keyFor(state.patients[i]) === k) return state.patients[i];
    return null;
  }

  // ------------------------------------------- enviar a todos (en serie)
  // WhatsApp no deja que una app envíe sola: se abre cada chat con el mensaje listo, la persona toca
  // Enviar, vuelve y la barra de abajo ya tiene al siguiente. Un toque aquí y uno en WhatsApp por paciente.
  function pendingQueue() {
    return byDate().filter(function (p) {
      return RC.statusOf(state, RC.keyFor(p)) === "pendiente" && phonesOf(p).length;
    }).map(RC.keyFor);
  }
  function renderBatch() {
    var b = state.batch, bar = $("#batchBar");
    while (b && b.idx < b.queue.length && !patientByKey(b.queue[b.idx])) b.idx++;   // la lista cambió
    if (!b || b.idx >= b.queue.length) {
      if (b) { state.batch = null; save(); }
      bar.hidden = true;
      document.body.classList.remove("batching");
      return;
    }
    var p = patientByKey(b.queue[b.idx]);
    bar.hidden = false;
    document.body.classList.add("batching");
    $("#batchStep").textContent = "Enviar a todos · " + (b.idx + 1) + " de " + b.queue.length;
    $("#batchName").textContent = p.name + (p.time ? " · " + p.time : "");
    $("#batchGo").href = waLink(p);
  }
  function batchAdvance(markSent) {
    var b = state.batch;
    if (!b) return;
    if (markSent) state.sent[b.queue[b.idx]] = true;
    b.idx++;
    if (b.idx >= b.queue.length) {
      var n = b.queue.length;
      state.batch = null;
      toast("Listo, terminó la lista: " + n + (n === 1 ? " paciente." : " pacientes."));
    }
    save(); renderList(); renderBatch();
  }
  $("#sendAll").addEventListener("click", function () {
    var q = pendingQueue();
    if (!q.length) { toast("No quedan pacientes por avisar que tengan teléfono."); return; }
    state.batch = { queue: q, idx: 0 };
    save(); renderList(); renderBatch();
    toast("Toque «Abrir WhatsApp», envíe el mensaje y vuelva aquí: el siguiente ya estará listo.");
  });
  $("#batchGo").addEventListener("click", function (e) {
    if (!state.batch) { e.preventDefault(); return; }
    if (Nativo) { e.preventDefault(); openWhatsAppNative(this.getAttribute("href")); }
    // Se avanza después de que el navegador tome el enlace actual.
    setTimeout(function () { batchAdvance(true); }, 300);
  });
  $("#batchSkip").addEventListener("click", function () { batchAdvance(false); });
  $("#batchStop").addEventListener("click", function () {
    state.batch = null;
    save(); renderList(); renderBatch();
    var left = pendingQueue().length;
    toast("Envío detenido." + (left ? " Quedan " + left + " por avisar." : ""));
  });

  // ------------------------------------------------------ informe PDF
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (window.jspdf) { resolve(); return; }
      var s = document.createElement("script");
      s.src = src; s.onload = resolve;
      s.onerror = function () { reject(new Error("jspdf")); };
      document.head.appendChild(s);
    });
  }
  var GROUP_RGB = { confirmo: [21, 128, 61], cancelo: [180, 35, 24], nocontesta: [161, 92, 7], avisado: [15, 118, 110], pendiente: [93, 122, 116] };
  function buildReport() {
    var day = byDate(), r = RC.reportData(state, day);
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    var M = 16, y = 20, bottom = 280;
    var conEsp = r.especialidades.length > 0;    // sin especialidad en la agenda, esa columna sobra
    var cols = conEsp
      ? [{ t: "Hora", x: M, w: 24 }, { t: "Paciente", x: M + 25, w: 76 }, { t: "Teléfono", x: M + 103, w: 38 }, { t: "Especialidad", x: M + 143, w: 35 }]
      : [{ t: "Hora", x: M, w: 24 }, { t: "Paciente", x: M + 25, w: 110 }, { t: "Teléfono", x: M + 140, w: 38 }];
    function newPageIfNeeded(h) { if (y + h > bottom) { doc.addPage(); y = 20; } }

    doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(22, 48, 44);
    doc.text("Informe de citas", M, y); y += 8;
    doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(70, 95, 90);
    var lugar = tagByKey("lugar");
    var info = [];
    if (r.dates.length) info.push("Fecha: " + r.dates.map(RC.longDate).join(", "));
    if (lugar && lugar.value.trim()) info.push("Lugar: " + lugar.value.trim());
    if (r.especialidades.length) info.push("Especialidad: " + r.especialidades.join(", "));
    var now = new Date();
    info.push("Generado: " + now.toLocaleDateString("es-CO") + " " + now.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" }));
    info.forEach(function (line) { doc.text(line, M, y); y += 5.5; });
    y += 2;
    var c = r.counts;
    doc.setFont("helvetica", "bold"); doc.setTextColor(22, 48, 44);
    doc.text("Total: " + c.total + "   ·   Confirmaron: " + c.confirmo + "   ·   Cancelaron: " + c.cancelo, M, y); y += 5.5;
    doc.text("No contestan: " + c.nocontesta + "   ·   Sin respuesta: " + c.avisado + "   ·   Por avisar: " + c.pendiente, M, y);
    y += 10;

    r.groups.forEach(function (g) {
      if (!g.rows.length && g.key !== "confirmo" && g.key !== "cancelo") return;
      newPageIfNeeded(20);
      var rgb = GROUP_RGB[g.key];
      doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.rect(M, y - 4.5, 3, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(12.5); doc.setTextColor(rgb[0], rgb[1], rgb[2]);
      doc.text(g.label + " (" + g.rows.length + ")", M + 5, y); y += 6;
      doc.setFontSize(9.5);
      if (!g.rows.length) {
        doc.setFont("helvetica", "normal"); doc.setTextColor(93, 122, 116);
        doc.text("Ninguno.", M + 5, y); y += 9; return;
      }
      doc.setTextColor(93, 122, 116);
      cols.forEach(function (col) { doc.text(col.t, col.x, y); });
      y += 1.8; doc.setDrawColor(220, 230, 227); doc.line(M, y, M + 178, y); y += 4.2;
      doc.setFont("helvetica", "normal"); doc.setTextColor(22, 48, 44);
      g.rows.forEach(function (row) {
        var cells = [row.time, row.name, row.phone, row.esp].slice(0, cols.length)
          .map(function (v, i) { return doc.splitTextToSize(v || "-", cols[i].w); });
        var h = Math.max.apply(null, cells.map(function (l) { return l.length; })) * 4.3 + 1.6;
        newPageIfNeeded(h);
        cells.forEach(function (lines, i) { doc.text(lines, cols[i].x, y); });
        y += h;
      });
      y += 5;
    });

    var pages = doc.getNumberOfPages();
    for (var i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(120, 140, 135);
      doc.text("Recordatorio de Citas · Página " + i + " de " + pages, M, 290);
    }
    var name = "informe-citas" + (r.dates.length === 1 ? "-" + RC.normName(r.dates[0]).replace(/[^a-z0-9]+/g, "-") : "") + ".pdf";
    return { doc: doc, name: name };
  }
  $("#pdfReport").addEventListener("click", function () {
    if (!byDate().length) { toast("No hay citas para el informe."); return; }
    var btn = this;
    btn.disabled = true;
    loadScript(CONFIG.jspdf).then(function () {
      var rep = buildReport();
      if (Nativo) {
        return Nativo.compartirArchivo({ name: rep.name, mime: "application/pdf", title: "Enviar informe",
          data: rep.doc.output("datauristring").split(",")[1] });
      }
      rep.doc.save(rep.name);
      toast("Informe descargado: " + rep.name);
    }).catch(function (err) {
      toast(err && err.message === "jspdf" ? "No se pudo cargar el creador de PDF. Revise la conexión." : "No se pudo crear el informe.", true);
    }).then(function () { btn.disabled = false; });
  });

  // ------------------------------------------------ eventos: la lista
  el.list.addEventListener("click", function (e) {
    var stBtn = e.target.closest("[data-st]");
    if (stBtn) {
      var k = decodeURIComponent(stBtn.getAttribute("data-k")), st = stBtn.getAttribute("data-st");
      if (state.status[k] === st) delete state.status[k]; else state.status[k] = st;
      save(); renderList(); renderPreview();
      return;
    }
    var act = e.target.closest(".act-wa, .act-call");
    if (act && Nativo && act.classList.contains("act-wa")) {
      e.preventDefault();
      openWhatsAppNative(act.getAttribute("href"));
    }
    if (act && act.getAttribute("data-k")) {
      state.sent[decodeURIComponent(act.getAttribute("data-k"))] = true;
      save();
      setTimeout(renderList, 400);
    }
  });
  el.dateFilter.addEventListener("click", function (e) {
    var b = e.target.closest("[data-date]");
    if (!b) return;
    state.filterDate = b.getAttribute("data-date"); save(); renderList(); renderPreview();
  });
  el.statusFilter.addEventListener("click", function (e) {
    var b = e.target.closest("[data-status]");
    if (!b) return;
    state.filterStatus = b.getAttribute("data-status"); save(); renderList();
  });

  // ---------------------------------------------- resumen y limpieza
  function copyText(txt, btn) {
    var orig = btn.textContent;
    function ok() { btn.textContent = "Copiado ✓"; setTimeout(function () { btn.textContent = orig; }, 1500); }
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.focus(); ta.select();
        var done = document.execCommand("copy");
        document.body.removeChild(ta);
        if (done) ok(); else toast("No se pudo copiar el resumen en este dispositivo.", true);
      } catch (e) { toast("No se pudo copiar el resumen en este dispositivo.", true); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, fallback);
      else fallback();
    } catch (e) { fallback(); }
  }
  $("#copySummary").addEventListener("click", function () {
    var day = byDate();
    if (!day.length) { toast("No hay citas para resumir."); return; }
    var groups = { pendiente: [], avisado: [], confirmo: [], nocontesta: [], cancelo: [] };
    day.forEach(function (p) {
      var cl = phonesOf(p);
      groups[RC.statusOf(state, RC.keyFor(p))].push("• " + p.name + (p.time ? " — " + p.time : "") + (cl[0] ? " — " + RC.fmtPhone(cl[0]) : ""));
    });
    var titles = { confirmo: "CONFIRMARON", avisado: "AVISADOS, SIN RESPUESTA", nocontesta: "NO CONTESTAN", cancelo: "CANCELARON", pendiente: "POR AVISAR" };
    var fecha = state.filterDate || distinctDates()[0] || "";
    var txt = "Resumen de citas" + (fecha ? " — " + fecha : "") + "\nTotal: " + day.length + "\n";
    ["confirmo", "avisado", "nocontesta", "cancelo", "pendiente"].forEach(function (s) {
      if (groups[s].length) txt += "\n" + titles[s] + " (" + groups[s].length + "):\n" + groups[s].join("\n") + "\n";
    });
    copyText(txt.trim(), this);
  });
  $("#clearDone").addEventListener("click", function () {
    var btn = this;
    confirmTap(btn, "¿Reiniciar? Toca otra vez", function () {
      state.sent = {}; state.status = {}; state.filterStatus = ""; state.batch = null;
      save(); renderList(); renderBatch();
      toast("Todos los pacientes quedaron por avisar.");
    });
  });
  $("#clearAll").addEventListener("click", function () {
    var btn = this;
    confirmTap(btn, "¿Vaciar? Toca otra vez", function () {
      state.patients = []; state.sent = {}; state.status = {}; state.source = ""; state.batch = null;
      state.filterDate = ""; state.filterStatus = "";
      save(); render();
      $("#panelData").open = true;
    });
  });

  // ------------------------------------------------- cargar pacientes
  function setPatients(list, source) {
    if (!list.length) {
      toast(source === "pdf"
        ? "No se encontraron pacientes en el PDF. Puede estar escaneado o tener otro formato; pruebe con el Excel o pegando las celdas."
        : "No se encontraron pacientes. Revise que haya columnas de Nombre y Teléfono.", true);
      return;
    }
    state.patients = RC.markDuplicates(list);
    state.sent = {}; state.status = {}; state.batch = null;
    state.source = source || "";
    state.filterDate = ""; state.filterStatus = "";
    save(); render();
    $("#panelData").open = false;
    var past = list.filter(function (p) { return RC.isPast(p.date); }).length;
    toast(list.length + (list.length === 1 ? " paciente cargado." : " pacientes cargados.") +
      (past ? " Ojo: " + (past === 1 ? "1 cita ya pasó." : past + " citas ya pasaron.") : ""), !!past);
  }
  el.cc.addEventListener("change", function () { state.cc = el.cc.value; save(); renderList(); });
  $("#loadPaste").addEventListener("click", function () {
    if (!el.paste.value.trim()) { toast("Primero pegue las celdas copiadas de Excel.", true); return; }
    setPatients(RC.parsePasted(el.paste.value), "");
    el.paste.value = "";
  });

  async function pdfToPatients(buf) {
    if (typeof pdfjsLib === "undefined") throw new Error("pdf-lib");
    try { pdfjsLib.GlobalWorkerOptions.workerSrc = CONFIG.pdfWorker; } catch (e) {}
    var pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    var lines = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      lines = lines.concat(RC.groupTextItems((await page.getTextContent()).items));
    }
    return RC.pdfLinesToPatients(lines);
  }
  function handleFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) { processBuffer(ev.target.result, file.name, file.type); };
    reader.readAsArrayBuffer(file);
  }
  function processBuffer(buf, name, type) {
    var isPdf = /\.pdf$/i.test(name || "") || type === "application/pdf";
    if (isPdf) {
      pdfToPatients(buf).then(function (res) {
        if (res.agenda) {
          state.cc = "57";
          var lugar = tagByKey("lugar");
          if (lugar && !lugar.value.trim() && res.place) lugar.value = res.place;
        }
        setPatients(res.list, "pdf");
      }).catch(function (err) {
        toast(err && err.message === "pdf-lib"
          ? "No se pudo cargar el lector de PDF. Revise la conexión a internet e intente de nuevo."
          : "No se pudo leer el PDF. Puede estar escaneado o protegido; pruebe con el Excel o pegando las celdas.", true);
      });
      return;
    }
    if (typeof XLSX === "undefined") { toast("No se pudo cargar el lector de Excel. Revise la conexión o pegue las celdas.", true); return; }
    try {
      var wb = XLSX.read(buf, { type: "array" });
      var rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
      setPatients(RC.rowsToPatients(rows), "");
    } catch (err) {
      toast("No se pudo leer el archivo. Use un Excel (.xlsx), CSV o la agenda en PDF.", true);
    }
  }
  $("#file").addEventListener("change", function (e) { handleFile(e.target.files[0]); e.target.value = ""; });
  var drop = $("#drop");
  ["dragenter", "dragover"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("drag"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("drag"); });
  });
  drop.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  // ------------------------------------------------------------ respaldo
  $("#bkCopy").addEventListener("click", function () {
    copyText(RC.exportConfig(state), this);
    toast("Respaldo copiado. Péguelo en la app, en “Aviso diario y respaldo”, o envíeselo por WhatsApp.");
  });
  $("#bkShare").addEventListener("click", function () {
    Nativo.compartirTexto({ text: RC.exportConfig(state), title: "Enviar respaldo" })
      .catch(function () { toast("No se pudo abrir el menú de compartir.", true); });
  });
  $("#bkRestore").addEventListener("click", function () {
    var box = $("#bkPaste");
    var check = RC.importConfig(box.value, state);
    if (check.error) { toast(check.error, true); return; }
    confirmTap(this, "¿Reemplazar? Toca otra vez", function () {
      var res = RC.importConfig(box.value, state);
      state = res.state;
      save(); render(); renderReminder(); scheduleReminder();
      if (Nativo) $("#waApp").value = state.waApp || "auto";
      box.value = "";
      toast("Se restauraron " + res.tags + " etiquetas y " + res.templates + " plantillas.");
    });
  });

  // -------------------------------------------- aviso diario (solo APK)
  var DAY_NAMES = { 1: "domingo", 2: "lunes", 3: "martes", 4: "miércoles", 5: "jueves", 6: "viernes", 7: "sábado" };
  var REMINDER_BASE_ID = 7000;
  function daysText(days) {
    var s = days.slice().sort().join(",");
    if (s === "2,3,4,5,6") return "de lunes a viernes";
    if (s === "2,3,4,5,6,7") return "de lunes a sábado";
    if (days.length === 7) return "todos los días";
    var order = [2, 3, 4, 5, 6, 7, 1].filter(function (d) { return days.indexOf(d) > -1; }).map(function (d) { return DAY_NAMES[d]; });
    return order.length === 1 ? "los " + order[0] : "los " + order.slice(0, -1).join(", ") + " y " + order[order.length - 1];
  }
  function time12(hm) {
    var p = hm.split(":"), h = +p[0];
    return (h % 12 || 12) + ":" + p[1] + (h < 12 ? " a. m." : " p. m.");
  }
  function renderReminder() {
    var r = state.reminder;
    $("#remOn").checked = r.on;
    $("#remTime").value = r.time;
    document.querySelectorAll("#remDays input").forEach(function (cb) { cb.checked = r.days.indexOf(+cb.value) > -1; });
    $("#remStatus").textContent = !r.on ? "El aviso está apagado."
      : !r.days.length ? "Elija al menos un día para recibir el aviso."
      : "Le avisaremos " + daysText(r.days) + " a las " + time12(r.time);   // termina en "a. m." / "p. m."
  }
  // Cancela los avisos anteriores y programa uno semanal por cada día elegido.
  function scheduleReminder() {
    if (!LN) return Promise.resolve();
    var all = [1, 2, 3, 4, 5, 6, 7].map(function (d) { return { id: REMINDER_BASE_ID + d }; });
    return LN.cancel({ notifications: all }).catch(function () {}).then(function () {
      var r = state.reminder;
      if (!r.on || !r.days.length) return;
      var hm = r.time.split(":");
      return LN.schedule({ notifications: r.days.map(function (d) {
        // isExactNotification:false → aviso normal. Con "exacto" Android puede abrir la pantalla de
        // Ajustes "Alarmas y recordatorios" y dejar la app esperando; para un aviso diario no hace falta.
        return { id: REMINDER_BASE_ID + d, title: "Recordatorio de Citas",
          body: "Es hora de avisar a los pacientes de sus citas.", isExactNotification: false,
          schedule: { on: { weekday: d, hour: +hm[0], minute: +hm[1] } } };
      }) });
    }).catch(function () { toast("No se pudo programar el aviso diario.", true); });
  }
  function saveReminder() { save(); renderReminder(); scheduleReminder(); }
  $("#remOn").addEventListener("change", function () {
    var box = this;
    if (!box.checked) { state.reminder.on = false; saveReminder(); return; }
    LN.requestPermissions().then(function (p) {
      if (p.display !== "granted") {
        box.checked = false;
        toast("Para recibir el aviso, permita las notificaciones de Recordatorio de Citas en los Ajustes del teléfono.", true);
        return;
      }
      state.reminder.on = true;
      saveReminder();
      toast("Aviso activado.");
    });
  });
  $("#remTime").addEventListener("change", function () {
    if (/^\d{2}:\d{2}$/.test(this.value)) { state.reminder.time = this.value; saveReminder(); }
  });
  $("#remDays").addEventListener("change", function () {
    state.reminder.days = Array.prototype.filter.call(document.querySelectorAll("#remDays input"), function (cb) { return cb.checked; })
      .map(function (cb) { return +cb.value; }).sort();
    saveReminder();
  });

  // ---------------------------------------------------- solo en la APK
  function setupNative() {
    if (!Nativo) return;
    $("#secReminder").hidden = false;
    $("#bkShare").hidden = false;
    renderReminder();
    if (state.reminder.on) scheduleReminder();   // por si el teléfono se reinició o se reinstaló la app
    // Al volver de WhatsApp, la barra de "Enviar a todos" muestra al siguiente.
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { renderList(); renderBatch(); } });
    $("#shareHint").hidden = false;
    var field = $("#waAppField"), sel = $("#waApp"), hint = $("#waAppHint");
    field.hidden = false;
    Nativo.appsWhatsApp().then(function (apps) {
      sel.querySelector('[value="business"]').disabled = !apps.business;
      sel.querySelector('[value="personal"]').disabled = !apps.personal;
      var ok = state.waApp === "auto" || (state.waApp === "business" && apps.business) || (state.waApp === "personal" && apps.personal);
      if (!ok) {   // primera vez, o se desinstaló el que estaba elegido: Business si existe (sirve con el límite de chats nuevos)
        state.waApp = apps.business ? "business" : apps.personal ? "personal" : "auto";
        save();
      }
      sel.value = state.waApp;
      hint.textContent = !apps.business && !apps.personal ? "No se encontró WhatsApp en este teléfono."
        : !apps.business ? "WhatsApp Business no está instalado." : "";
    }).catch(function () { sel.value = state.waApp || "auto"; });
    sel.addEventListener("change", function () { state.waApp = sel.value; save(); });

    // Agenda compartida desde otra app ("Compartir" o "Abrir con").
    Nativo.addListener("archivo", function (f) {
      if (!f || f.error || !f.data) { toast((f && f.error) || "No se pudo abrir el archivo compartido.", true); return; }
      var bin = atob(f.data), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      processBuffer(bytes.buffer, f.name || "", f.type || "");
    });
  }

  // -------------------------------------------------------------- inicio
  if (!state.patients.length && !readStorage()) {
    var d = samplePatient().date;
    state.patients = [
      { name: "María López (ejemplo)", phone: "3001234567", date: d, time: "8:00 a.m.", esp: "Pediatría" },
      { name: "Juan Pérez (ejemplo)", phone: "3007654321", date: d, time: "8:20 a.m.", esp: "Pediatría" },
      { name: "Rosa Martínez (ejemplo)", phone: "3009876543", date: d, time: "8:40 a.m.", esp: "Pediatría" }
    ];
  }
  save();
  render();
  setupNative();
})();
