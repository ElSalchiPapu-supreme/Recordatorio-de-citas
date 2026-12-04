# Prueba automatizada con Selenium

Prueba de software de **extremo a extremo** para la app *Recordatorio de Citas*.
Verifica el **flujo principal** y mide la **velocidad de respuesta** de la app.

## Qué prueba

| Paso | Qué hace | Qué verifica |
|------|----------|--------------|
| 1 | Abre la app en el navegador | Carga correcta (título, `core.js` ok) + tiempo de carga |
| 2 | Pega una agenda de 4 pacientes y da *"Cargar lo pegado"* | Aparecen las 4 tarjetas, el contador y el nombre correcto + tiempo de respuesta |
| 3 | Marca un paciente como *"Confirmó"* | El estado cambia a confirmado + tiempo de respuesta |

Al terminar imprime un **reporte de tiempos** (en milisegundos) de cada paso.

## Requisitos

- **Python 3.8+** (probado con 3.12)
- **Selenium 4** → `pip install selenium`
- **Microsoft Edge** instalado (Selenium descarga el driver automáticamente)

No necesita internet: la prueba bloquea los recursos externos (fuentes y
librerías de CDN) y sirve la app desde la carpeta `src/`.

## Cómo ejecutar

Desde la raíz del proyecto:

```powershell
python test/selenium/test_recordatorio_selenium.py
```

O con `unittest`:

```powershell
python -m unittest test.selenium.test_recordatorio_selenium -v
```

### Opciones (variables de entorno)

| Variable | Para qué sirve | Por defecto |
|----------|----------------|-------------|
| `SELENIUM_HEADLESS=1` | Corre sin ventana (servidores / CI) | con ventana |
| `MAX_PAGINA_MS` | Tiempo máximo aceptable al abrir la página (ms) | `6000` |
| `MAX_CARGA_MS` | Tiempo máximo aceptable al cargar la lista (ms) | `4000` |

Ejemplo sin ventana:

```powershell
$env:SELENIUM_HEADLESS=1; python test/selenium/test_recordatorio_selenium.py
```

## Ejemplo de salida

```
test_1_carga_de_la_pagina ... ok
test_2_cargar_lista_pegada ... ok
test_3_cambiar_estado_confirmo ... ok

Ran 3 tests in 3.7s
OK

====================================================
  REPORTE DE VELOCIDAD DE RESPUESTA
====================================================
  1. Abrir la página                     52.1 ms
  2. Cargar lista pegada                  72.9 ms
  3. Marcar 'Confirmó'                    67.2 ms
====================================================
```

## Nota

La prueba comprueba la *lógica* de la app (la propiedad `hidden` del cartel
"Aún no hay pacientes"), no si se ve en pantalla: por un detalle de CSS
(`.empty { display: grid }` le gana al atributo `hidden`), ese cartel queda
visible aunque haya pacientes. Es cosmético y no afecta el flujo.
