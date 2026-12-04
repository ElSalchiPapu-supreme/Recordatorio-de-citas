"""
Servidor estático para abrir la app con Selenium IDE (o en el navegador).

Sirve la carpeta `src/` en http://localhost:8080 declarando UTF-8 en los
archivos .js/.css/.html. Esto es imprescindible: sin el charset, el navegador
decodifica mal los acentos de core.js y la app no arranca.

Ejecutar (desde la raíz del proyecto):
    python test/selenium/servidor.py
    # luego abrir http://localhost:8080/index.html

Detener con Ctrl+C. Puerto configurable con la variable PORT.
"""

import http.server
import os
import socketserver

PUERTO = int(os.environ.get("PORT", "8080"))
DIR_SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "src"))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIR_SRC, **kwargs)

    def guess_type(self, path):
        tipo = super().guess_type(path)
        if path.endswith((".js", ".css", ".html")):
            return tipo.split(";")[0] + "; charset=utf-8"
        return tipo

    def end_headers(self):
        # Permite que Selenium IDE / el navegador no cacheen versiones viejas.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Servidor(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    with Servidor(("127.0.0.1", PUERTO), Handler) as httpd:
        print("Sirviendo %s" % DIR_SRC)
        print("Abra:  http://localhost:%d/index.html" % PUERTO)
        print("Ctrl+C para detener.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor detenido.")
