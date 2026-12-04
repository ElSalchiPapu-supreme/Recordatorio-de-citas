"""
Prueba de software automatizada (Selenium) para "Recordatorio de Citas".

Cubre el FLUJO de casi toda la app y mide la VELOCIDAD DE RESPUESTA:

  1.  Abrir la app                 (carga + tiempo)
  2.  Cargar una agenda pegada     (4 pacientes + tiempo)
  3.  Rellenar la etiqueta {lugar}
  4.  Rellenar la etiqueta {consultorio}
  5.  Cambiar el texto del mensaje (plantilla)
  6.  Cambiar de plantilla         (Recordatorio -> Segundo aviso)
  7.  Agregar una etiqueta nueva   ({garaje})
  8.  "Enviar a todos" (abre la barra de envío en serie)
  9.  Estado -> Avisado            (al tocar WhatsApp) + tiempo
  10. Estado -> Confirmó
  11. Estado -> Canceló
  12. Estado -> No contesta
  13. Filtrar por estado           (Confirmaron) + tiempo
  14. Reiniciar estados            (vuelven a "por avisar")
  15. Vaciar la lista              (borra todos) + tiempo

Nota: la app NO tiene un estado "cambio de fecha" (los estados son Avisado,
Confirmó, No contesta y Canceló), ni permite borrar UN solo paciente; lo más
cercano a borrar es "Vaciar la lista". Por eso se prueba lo que la app ofrece.

Ejecutar:
    python test/selenium/test_recordatorio_selenium.py
    # o:  python -m unittest test.selenium.test_recordatorio_selenium -v

Variables de entorno opcionales:
    SELENIUM_HEADLESS=1   -> corre sin ventana
    MAX_CARGA_MS=4000     -> tiempo máximo aceptable al cargar la lista (ms)
    MAX_PAGINA_MS=6000    -> tiempo máximo aceptable al abrir la página (ms)
"""

import http.server
import os
import socketserver
import threading
import time
import unittest

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.edge.options import Options as EdgeOptions
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

# --- Rutas y configuración -------------------------------------------------

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
DIR_SRC = os.path.join(RAIZ, "src")

HEADLESS = os.environ.get("SELENIUM_HEADLESS", "") not in ("", "0", "false", "False")
MAX_CARGA_MS = int(os.environ.get("MAX_CARGA_MS", "4000"))
MAX_PAGINA_MS = int(os.environ.get("MAX_PAGINA_MS", "6000"))

# Agenda de prueba: encabezados + 4 pacientes, separada por TABs.
AGENDA_PEGADA = "\n".join([
    "Nombre\tTeléfono\tFecha\tHora",
    "María López\t3001234567\t20 nov\t10:00",
    "Juan Carlos Pérez\t3012345678\t20 nov\t10:20",
    "Laura Muñoz\t3023456789\t20 nov\t10:40",
    "Pedro Rojas\t3034567890\t20 nov\t11:00",
])
PACIENTES_ESPERADOS = 4


# --- Servidor local para servir la carpeta src/ ----------------------------

class _ServidorSilencioso(http.server.SimpleHTTPRequestHandler):
    """Sirve src/ sin ensuciar la salida con logs de cada petición."""

    def log_message(self, *args):
        pass

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIR_SRC, **kwargs)

    def guess_type(self, path):
        # IMPORTANTE: declarar UTF-8 en los .js/.css/.html. Sin esto, el
        # navegador decodifica mal los acentos de core.js y rompe la app.
        tipo = super().guess_type(path)
        if path.endswith((".js", ".css", ".html")):
            return tipo.split(";")[0] + "; charset=utf-8"
        return tipo


class _ServidorHTTP(socketserver.ThreadingTCPServer):
    """Servidor por hilos que ignora conexiones cortadas por el navegador."""

    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request, client_address):
        pass  # el navegador cancela peticiones bloqueadas; es esperado


def iniciar_servidor():
    """Levanta el servidor en un puerto libre y devuelve (httpd, url_base)."""
    httpd = _ServidorHTTP(("127.0.0.1", 0), _ServidorSilencioso)
    puerto = httpd.server_address[1]
    hilo = threading.Thread(target=httpd.serve_forever, daemon=True)
    hilo.start()
    return httpd, "http://127.0.0.1:%d/index.html" % puerto


def crear_navegador():
    """Crea el WebDriver de Edge. Selenium Manager descarga el driver solo."""
    opciones = EdgeOptions()
    if HEADLESS:
        opciones.add_argument("--headless=new")
    opciones.add_argument("--window-size=440,900")   # tamaño tipo celular
    opciones.add_argument("--disable-gpu")
    opciones.add_argument("--log-level=3")
    opciones.page_load_strategy = "eager"
    driver = webdriver.Edge(options=opciones)
    try:
        driver.execute_cdp_cmd("Network.enable", {})
        driver.execute_cdp_cmd("Network.setBlockedURLs", {"urls": [
            "*cdnjs.cloudflare.com*", "*fonts.googleapis.com*",
            "*fonts.gstatic.com*", "*plausible*",
        ]})
    except Exception:
        pass
    return driver


# --- La prueba -------------------------------------------------------------

class PruebaRecordatorio(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.httpd, cls.url = iniciar_servidor()
        cls.driver = crear_navegador()
        cls.espera = WebDriverWait(cls.driver, 15)
        cls.tiempos = {}  # nombre del paso -> milisegundos

    @classmethod
    def tearDownClass(cls):
        try:
            cls.driver.quit()
        finally:
            cls.httpd.shutdown()
            cls._imprimir_reporte()

    @classmethod
    def _imprimir_reporte(cls):
        print("\n" + "=" * 52)
        print("  REPORTE DE VELOCIDAD DE RESPUESTA")
        print("=" * 52)
        for paso, ms in cls.tiempos.items():
            print("  %-34s %7.1f ms" % (paso, ms))
        print("=" * 52)

    # -- utilidades ---------------------------------------------------------

    def _cards(self):
        return self.driver.find_elements(By.CSS_SELECTOR, "#list .card")

    def _preview(self):
        # textContent por JS: #preview vive dentro de un panel <details> que
        # suele estar plegado, y Selenium devuelve "" del texto no visible.
        return self.driver.execute_script(
            "return document.getElementById('preview').textContent") or ""

    def _click_js(self, css):
        # Clic por JavaScript: evita los "click intercepted" cuando la barra
        # fija, la barra de progreso o un toast tapan el control del borde.
        el = self.driver.find_element(By.CSS_SELECTOR, css)
        self.driver.execute_script("arguments[0].click();", el)

    def _cronometrar(self, nombre, accion, condicion):
        """Ejecuta `accion`, espera `condicion` y guarda el tiempo en ms."""
        inicio = time.perf_counter()
        accion()
        self.espera.until(condicion)
        ms = (time.perf_counter() - inicio) * 1000
        self.tiempos[nombre] = ms
        return ms

    # -- 1. abrir la app ----------------------------------------------------
    def test_01_carga_de_la_pagina(self):
        self.driver.get(self.url)
        self.driver.execute_script("localStorage.clear()")

        inicio = time.perf_counter()
        self.driver.get(self.url)
        self.espera.until(lambda d: len(self._cards()) > 0)
        ms = (time.perf_counter() - inicio) * 1000
        self.tiempos["1. Abrir la página"] = ms

        self.assertEqual(self.driver.find_element(By.TAG_NAME, "h1").text,
                         "Recordatorio de Citas")
        self.assertEqual(self.driver.execute_script("return typeof RC"), "object")
        self.assertLess(ms, MAX_PAGINA_MS,
                        "La página tardó %.0f ms (máx %d)." % (ms, MAX_PAGINA_MS))

    # -- 2. cargar la lista pegada ------------------------------------------
    def test_02_cargar_lista_pegada(self):
        d = self.driver
        d.find_element(By.CSS_SELECTOR, "#panelData > summary").click()
        caja = self.espera.until(EC.visibility_of_element_located((By.ID, "paste")))
        d.execute_script(
            "arguments[0].value = arguments[1];"
            "arguments[0].dispatchEvent(new Event('input', {bubbles:true}));",
            caja, AGENDA_PEGADA)

        self._cronometrar(
            "2. Cargar lista pegada",
            lambda: d.find_element(By.ID, "loadPaste").click(),
            lambda drv: len(self._cards()) >= PACIENTES_ESPERADOS)

        self.assertEqual(len(self._cards()), PACIENTES_ESPERADOS)
        self.assertEqual(
            d.find_element(By.CSS_SELECTOR, "#list .card:nth-child(1) .name").text,
            "María López")
        self.assertIn("4 citas", d.find_element(By.ID, "counter").text)

    # -- 3. etiqueta {lugar} ------------------------------------------------
    def test_03_etiqueta_lugar(self):
        d = self.driver
        ms = self._cronometrar(
            "3. Rellenar etiqueta {lugar}",
            lambda: d.execute_script(
                "var i=document.getElementById('tagv-lugar');"
                "i.value='Hospital San Félix';"
                "i.dispatchEvent(new Event('input',{bubbles:true}));"),
            lambda drv: "Hospital San Félix" in self._preview())
        self.assertIn("Hospital San Félix", self._preview())

    # -- 4. etiqueta {consultorio} ------------------------------------------
    def test_04_etiqueta_consultorio(self):
        d = self.driver
        d.execute_script(
            "var i=document.getElementById('tagv-consultorio');"
            "i.value='201';"
            "i.dispatchEvent(new Event('input',{bubbles:true}));")
        self.espera.until(lambda drv: "201" in self._preview())
        self.assertIn("201", self._preview())

    # -- 5. cambiar el texto del mensaje ------------------------------------
    def test_05_cambiar_mensaje(self):
        d = self.driver
        nuevo = "Hola {nombre}, le recordamos su cita {cuando}. PRUEBA-SELENIUM-OK"
        d.execute_script(
            "var t=document.getElementById('tpl');"
            "t.value=arguments[0];"
            "t.dispatchEvent(new Event('input',{bubbles:true}));", nuevo)
        self.espera.until(lambda drv: "PRUEBA-SELENIUM-OK" in self._preview())
        # El mensaje se arma con los datos del paciente: debe traer su nombre.
        self.assertIn("PRUEBA-SELENIUM-OK", self._preview())
        self.assertIn("María López", self._preview())

    # -- 6. cambiar de plantilla --------------------------------------------
    def test_06_cambiar_plantilla(self):
        d = self.driver
        # Cambiar a la plantilla "Segundo aviso" (id 'segundo').
        d.execute_script(
            "var s=document.getElementById('tplSelect');"
            "s.value='segundo';"
            "s.dispatchEvent(new Event('change',{bubbles:true}));")
        self.espera.until(lambda drv: "de nuevo" in self._preview())
        self.assertIn("de nuevo", self._preview())

    # -- 7. agregar una etiqueta nueva --------------------------------------
    def test_07_agregar_etiqueta_nueva(self):
        d = self.driver
        d.execute_script(
            "document.getElementById('newTagKey').value='garaje';"
            "document.getElementById('newTagValue').value='Sí, gratis';"
            "document.getElementById('addTag').click();")
        # Debe aparecer el campo de la nueva etiqueta y su chip.
        self.espera.until(EC.presence_of_element_located((By.ID, "tagv-garaje")))
        self.assertTrue(d.find_elements(By.CSS_SELECTOR, '#chips [data-tag="{garaje}"]'),
                        "No apareció el chip de la etiqueta nueva {garaje}.")

    # -- 8. enviar a todos (barra de envío en serie) ------------------------
    def test_08_enviar_a_todos(self):
        d = self.driver
        # Todos siguen "por avisar", así que el botón debe estar habilitado.
        self.espera.until(lambda drv: d.find_element(By.ID, "sendAll").is_enabled())
        d.find_element(By.ID, "sendAll").click()
        barra = self.espera.until(EC.visibility_of_element_located((By.ID, "batchBar")))
        self.assertIn("de 4", d.find_element(By.ID, "batchStep").text)
        # Terminar el envío en serie para dejar el estado limpio.
        d.find_element(By.ID, "batchStop").click()
        self.espera.until(lambda drv: not barra.is_displayed())

    # -- 9. estado -> Avisado (al tocar WhatsApp) ---------------------------
    def test_09_estado_avisado(self):
        d = self.driver
        # Quitamos href/target del enlace para NO navegar a WhatsApp; el
        # manejador de la app igual marca al paciente como "Avisado".
        d.execute_script(
            "var a=document.querySelector(\"#list .card:nth-child(1) .act-wa\");"
            "a.removeAttribute('href'); a.removeAttribute('target');")
        self._cronometrar(
            "9. Marcar 'Avisado'",
            lambda: d.find_element(
                By.CSS_SELECTOR, "#list .card:nth-child(1) .act-wa").click(),
            lambda drv: d.find_elements(
                By.CSS_SELECTOR, "#list .card:nth-child(1) .pill-avisado"))
        self.assertTrue(d.find_elements(
            By.CSS_SELECTOR, "#list .card:nth-child(1) .pill-avisado"))

    # -- 10. estado -> Confirmó ---------------------------------------------
    def test_10_estado_confirmo(self):
        self._marcar_estado(2, "confirmo", "pill-confirmo", "10. Marcar 'Confirmó'")

    # -- 11. estado -> Canceló ----------------------------------------------
    def test_11_estado_cancelo(self):
        self._marcar_estado(3, "cancelo", "pill-cancelo", None)

    # -- 12. estado -> No contesta ------------------------------------------
    def test_12_estado_nocontesta(self):
        self._marcar_estado(4, "nocontesta", "pill-nocontesta", None)

    def _marcar_estado(self, card, st, pill, nombre_tiempo):
        d = self.driver
        sel_btn = "#list .card:nth-child(%d) .st-btn[data-st='%s']" % (card, st)
        sel_pill = "#list .card:nth-child(%d) .%s" % (card, pill)
        accion = lambda: self._click_js(sel_btn)
        cond = lambda drv: d.find_elements(By.CSS_SELECTOR, sel_pill)
        if nombre_tiempo:
            self._cronometrar(nombre_tiempo, accion, cond)
        else:
            accion()
            self.espera.until(cond)
        self.assertTrue(d.find_elements(By.CSS_SELECTOR, sel_pill),
                        "El paciente %d no quedó en estado %s." % (card, st))

    # -- 13. filtrar por estado ---------------------------------------------
    def test_13_filtrar_por_estado(self):
        d = self.driver
        self._cronometrar(
            "13. Filtrar por 'Confirmaron'",
            lambda: self._click_js("#statusFilter [data-status='confirmo']"),
            lambda drv: len(self._cards()) == 1)
        self.assertEqual(len(self._cards()), 1)
        self.assertTrue(d.find_elements(By.CSS_SELECTOR, "#list .card .pill-confirmo"))
        # Volver a "Todos".
        self._click_js("#statusFilter [data-status='']")
        self.espera.until(lambda drv: len(self._cards()) == PACIENTES_ESPERADOS)

    # -- 14. reiniciar estados ----------------------------------------------
    def test_14_reiniciar_estados(self):
        d = self.driver
        self._click_js("#clearDone")   # primer toque: "arma" el botón
        self._click_js("#clearDone")   # segundo toque: confirma
        # Todos deben volver a "Pendiente" (ninguna píldora de otro estado).
        self.espera.until(lambda drv: not d.find_elements(
            By.CSS_SELECTOR, "#list .pill-confirmo, #list .pill-cancelo, "
            "#list .pill-nocontesta, #list .pill-avisado"))
        self.assertEqual(len(d.find_elements(By.CSS_SELECTOR, "#list .pill-pendiente")),
                         PACIENTES_ESPERADOS)

    # -- 15. vaciar la lista ------------------------------------------------
    def test_15_vaciar_lista(self):
        d = self.driver

        def vaciar():
            self._click_js("#clearAll")   # primer toque: "arma"
            self._click_js("#clearAll")   # segundo toque: confirma

        self._cronometrar("15. Vaciar la lista", vaciar,
                          lambda drv: len(self._cards()) == 0)
        self.assertEqual(len(self._cards()), 0)
        # Al vaciar, la app vuelve a abrir el panel de carga de pacientes.
        self.assertTrue(d.execute_script(
            "return document.getElementById('panelData').open"),
            "La app no reabrió el panel de carga tras vaciar la lista.")


if __name__ == "__main__":
    unittest.main(verbosity=2)
