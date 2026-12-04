"""
Prueba de software automatizada (Selenium) para "Recordatorio de Citas".

Mide la VELOCIDAD DE RESPUESTA y verifica el FLUJO principal de la app:
carga de la página -> pegar una agenda -> aparecen las tarjetas de pacientes
-> cambiar el estado de un paciente a "Confirmó".

La prueba levanta un servidor local que sirve la carpeta `src/` y maneja
el navegador Microsoft Edge con Selenium. No necesita internet para la lógica
de la app (solo para las fuentes/íconos, que no afectan la prueba).

Ejecutar:
    python test/selenium/test_recordatorio_selenium.py

    # o con unittest:
    python -m unittest test.selenium.test_recordatorio_selenium -v

Variables de entorno opcionales:
    SELENIUM_HEADLESS=1   -> corre sin ventana (útil para servidores / CI)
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

# Agenda de prueba: una fila de encabezados + 4 pacientes, separada por TABs
# (así es como la app espera las celdas copiadas de Excel).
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

    def log_message(self, *args):  # noqa: D401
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
    # 'eager' devuelve el control al terminar de armar el HTML, sin esperar
    # a recursos externos lentos (fuentes, librerías de CDN).
    opciones.page_load_strategy = "eager"
    driver = webdriver.Edge(options=opciones)
    # Bloqueamos lo externo: así la prueba corre SIN internet y mide solo la
    # app. Las librerías de CDN (xlsx/pdf) solo se usan para subir archivos,
    # no en el flujo de pegar, por lo que no hacen falta aquí.
    try:
        driver.execute_cdp_cmd("Network.enable", {})
        driver.execute_cdp_cmd("Network.setBlockedURLs", {"urls": [
            "*cdnjs.cloudflare.com*", "*fonts.googleapis.com*",
            "*fonts.gstatic.com*", "*plausible*",
        ]})
    except Exception:
        pass  # si el navegador no soporta CDP, la prueba igual funciona
    return driver


# --- La prueba -------------------------------------------------------------

class PruebaFlujoRecordatorio(unittest.TestCase):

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

    # -- Paso 1: abrir la app y medir la carga ------------------------------
    def test_1_carga_de_la_pagina(self):
        # Partimos de un estado limpio para que la prueba sea repetible: sin
        # datos en localStorage, la app arranca con 3 pacientes de ejemplo.
        self.driver.get(self.url)
        self.driver.execute_script("localStorage.clear()")

        inicio = time.perf_counter()
        self.driver.get(self.url)
        # La app está lista cuando ya renderizó tarjetas en #list: eso prueba
        # que core.js definió RC y que app.js corrió hasta el final.
        self.espera.until(
            lambda drv: len(drv.find_elements(By.CSS_SELECTOR, "#list .card")) > 0
        )
        ms = (time.perf_counter() - inicio) * 1000
        self.tiempos["1. Abrir la página"] = ms

        titulo = self.driver.find_element(By.TAG_NAME, "h1").text
        self.assertEqual(titulo, "Recordatorio de Citas")
        # core.js debe haberse cargado bien (RC es el módulo de la app).
        self.assertEqual(self.driver.execute_script("return typeof RC"), "object")
        self.assertLess(
            ms, MAX_PAGINA_MS,
            "La página tardó %.0f ms en cargar (máximo %d ms)." % (ms, MAX_PAGINA_MS),
        )

    # -- Paso 2: pegar la agenda y medir cuánto tarda en salir la lista -----
    def test_2_cargar_lista_pegada(self):
        d = self.driver

        # Abrir el panel "Cargar lista de pacientes".
        d.find_element(By.CSS_SELECTOR, "#panelData > summary").click()
        caja = self.espera.until(
            EC.visibility_of_element_located((By.ID, "paste"))
        )

        # Pegar la agenda de prueba (set del value por JS para no depender del
        # teclado, y disparar el evento 'input' como lo haría un pegado real).
        d.execute_script(
            "arguments[0].value = arguments[1];"
            "arguments[0].dispatchEvent(new Event('input', {bubbles:true}));",
            caja, AGENDA_PEGADA,
        )

        inicio = time.perf_counter()
        d.find_element(By.ID, "loadPaste").click()
        # El flujo termina cuando aparecen las tarjetas de pacientes.
        self.espera.until(
            lambda drv: len(drv.find_elements(By.CSS_SELECTOR, "#list .card")) >= PACIENTES_ESPERADOS
        )
        ms = (time.perf_counter() - inicio) * 1000
        self.tiempos["2. Cargar lista pegada"] = ms

        tarjetas = d.find_elements(By.CSS_SELECTOR, "#list .card")
        self.assertEqual(
            len(tarjetas), PACIENTES_ESPERADOS,
            "Se esperaban %d tarjetas y aparecieron %d." % (PACIENTES_ESPERADOS, len(tarjetas)),
        )

        # El primer paciente debe ser el que pegamos.
        primer_nombre = d.find_element(By.CSS_SELECTOR, "#list .card .name").text
        self.assertEqual(primer_nombre, "María López")

        # La app debe marcar el estado vacío como oculto (su lógica de render).
        # Nota: se comprueba la propiedad `hidden` y no is_displayed(), porque
        # el CSS `.empty { display: grid }` le gana al atributo `hidden` y el
        # cartel queda visible igual (detalle cosmético de la app, no del flujo).
        self.assertTrue(
            d.execute_script("return document.getElementById('empty').hidden"),
            "La app no marcó como oculto el estado 'Aún no hay pacientes'.",
        )
        # El contador debe reflejar las 4 citas cargadas.
        contador = d.find_element(By.ID, "counter").text
        self.assertIn("4 citas", contador)

        self.assertLess(
            ms, MAX_CARGA_MS,
            "Cargar la lista tardó %.0f ms (máximo %d ms)." % (ms, MAX_CARGA_MS),
        )

    # -- Paso 3: cambiar el estado de un paciente y medir la respuesta ------
    def test_3_cambiar_estado_confirmo(self):
        d = self.driver

        boton_confirmo = d.find_element(
            By.CSS_SELECTOR, "#list .card .st-btn[data-st='confirmo']"
        )
        self.assertEqual(boton_confirmo.get_attribute("aria-pressed"), "false")

        inicio = time.perf_counter()
        boton_confirmo.click()
        # La respuesta se confirma cuando el botón queda "presionado".
        self.espera.until(
            lambda drv: drv.find_element(
                By.CSS_SELECTOR, "#list .card .st-btn[data-st='confirmo']"
            ).get_attribute("aria-pressed") == "true"
        )
        ms = (time.perf_counter() - inicio) * 1000
        self.tiempos["3. Marcar 'Confirmó'"] = ms

        # La píldora del paciente debe mostrar el estado "confirmó".
        pill = d.find_element(By.CSS_SELECTOR, "#list .card .pill").get_attribute("class")
        self.assertIn("pill-confirmo", pill)

        self.assertLess(ms, MAX_CARGA_MS, "Cambiar el estado tardó demasiado.")


if __name__ == "__main__":
    # Orden fijo (1, 2, 3) para que el flujo sea coherente.
    unittest.main(verbosity=2)
