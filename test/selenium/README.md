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

## Versión Selenium IDE (`.side`)

Además del script en Python, está el proyecto **[recordatorio.side](recordatorio.side)**
para la extensión **Selenium IDE** (Chrome / Edge / Firefox), que recorre el
mismo flujo de forma visual.

### Pasos

1. **Instalar** la extensión *Selenium IDE* en el navegador
   (desde la Chrome Web Store o Firefox Add-ons).
2. **Levantar la app** con el servidor incluido (declara UTF-8, imprescindible):

   ```powershell
   python test/selenium/servidor.py
   ```

   Déjalo corriendo; sirve en `http://localhost:8000`. (Si el puerto estuviera
   ocupado o bloqueado por Windows, usa otro con `PORT`, p. ej.
   `$env:PORT=8090; python test/selenium/servidor.py`, y cambia la URL base del
   proyecto en Selenium IDE para que coincida.)
3. **Abrir Selenium IDE** → *Open an existing project* → elegir
   `test/selenium/recordatorio.side`.
4. Pulsar **▶ Run** (o *Run all tests*). El test *"Flujo principal: cargar
   agenda y confirmar"* abre la app, pega 4 pacientes, verifica que aparecen y
   confirma al primero.

### Qué hace cada comando

| Comando | Objetivo | Para qué |
|---------|----------|----------|
| `open` | `/index.html` | abre la app |
| `executeScript` | `localStorage.clear()` | empezar desde cero |
| `click` | `#panelData > summary` | abre el panel de carga |
| `executeScript` | pega la agenda de 4 pacientes | simula el pegado |
| `click` | `loadPaste` | carga lo pegado |
| `waitForElementPresent` | `#list .card:nth-child(4)` | espera las 4 tarjetas |
| `assertText` | `.name` = "María López" | verifica el primer paciente |
| `click` | botón `confirmo` | marca "Confirmó" |
| `waitForElementPresent` | `.pill-confirmo` | verifica el cambio de estado |

> **Nota:** Selenium IDE mide el **flujo** (funcional). Para los **tiempos de
> respuesta** usa el script de Python, que imprime el reporte en milisegundos.

## Nota

La prueba comprueba la *lógica* de la app (la propiedad `hidden` del cartel
"Aún no hay pacientes"), no si se ve en pantalla: por un detalle de CSS
(`.empty { display: grid }` le gana al atributo `hidden`), ese cartel queda
visible aunque haya pacientes. Es cosmético y no afecta el flujo.
