# Prueba automatizada con Selenium

Prueba de software de **extremo a extremo** para la app *Recordatorio de Citas*.
Verifica el **flujo principal** y mide la **velocidad de respuesta** de la app.

## Qué prueba

Son **15 casos** que recorren casi toda la app (⏱ = además mide el tiempo):

| # | Qué hace | Qué verifica |
|---|----------|--------------|
| 1 | Abre la app | Carga correcta (título, `core.js` ok) ⏱ |
| 2 | Pega una agenda de 4 pacientes y da *"Cargar lo pegado"* | Aparecen las 4 tarjetas, el contador y el nombre ⏱ |
| 3 | Rellena la etiqueta `{lugar}` | El mensaje muestra el lugar ⏱ |
| 4 | Rellena la etiqueta `{consultorio}` | El mensaje muestra el consultorio |
| 5 | Cambia el texto del mensaje | El preview refleja el nuevo texto + el nombre del paciente |
| 6 | Cambia de plantilla (*Segundo aviso*) | El preview cambia de plantilla |
| 7 | Agrega una etiqueta nueva `{garaje}` | Aparece el campo y el chip de la etiqueta |
| 8 | *"Enviar a todos"* | Se abre la barra de envío en serie (1 de 4) |
| 9 | Marca *Avisado* (al tocar WhatsApp) | El estado pasa a Avisado ⏱ |
| 10 | Marca *Confirmó* | El estado pasa a Confirmó ⏱ |
| 11 | Marca *Canceló* | El estado pasa a Canceló |
| 12 | Marca *No contesta* | El estado pasa a No contesta |
| 13 | Filtra por *Confirmaron* | Queda solo la tarjeta confirmada ⏱ |
| 14 | *Reiniciar estados* | Todos vuelven a "por avisar" |
| 15 | *Vaciar la lista* | La lista queda vacía ⏱ |

Al terminar imprime un **reporte de tiempos** (en milisegundos) de los pasos marcados con ⏱.

> **Sobre lo pedido:** la app **no** tiene un estado "cambio de fecha" (los
> estados reales son *Avisado, Confirmó, No contesta, Canceló*), ni permite
> borrar **un solo** paciente; por eso el caso 15 prueba *Vaciar la lista*
> (borra todos), que es la opción de borrado que ofrece la app.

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
test_01_carga_de_la_pagina ... ok
test_02_cargar_lista_pegada ... ok
...
test_15_vaciar_lista ... ok

Ran 15 tests in 4.5s
OK

====================================================
  REPORTE DE VELOCIDAD DE RESPUESTA
====================================================
  1. Abrir la página                     40.3 ms
  2. Cargar lista pegada                  59.9 ms
  3. Rellenar etiqueta {lugar}            12.3 ms
  9. Marcar 'Avisado'                    556.8 ms
  10. Marcar 'Confirmó'                   22.8 ms
  13. Filtrar por 'Confirmaron'           15.5 ms
  15. Vaciar la lista                     25.4 ms
====================================================
```

> *"Marcar Avisado"* tarda más (~0,5 s) a propósito: la app espera un momento
> antes de refrescar la lista tras tocar WhatsApp.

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
4. Pulsar **▶ Run** (o *Run all tests*). El test *"Pruebas completas…"* recorre
   los mismos 15 casos del script de Python, de forma visual: carga la agenda,
   rellena las etiquetas, cambia el mensaje y la plantilla, agrega una etiqueta,
   abre *"Enviar a todos"*, marca los 4 estados, filtra, reinicia y vacía la
   lista. Cada comando se pinta verde si pasó.

> **Detalles del proyecto `.side`:** algunos controles se accionan con
> `executeScript` (un `.click()` por JavaScript) para evitar los
> *"element click intercepted"* cuando la barra fija o un toast tapan el botón;
> y el preview se comprueba con patrones `glob:*…*`. Es el mismo criterio del
> script de Python.
>
> Selenium IDE mide el **flujo** (funcional). Para los **tiempos de respuesta**
> usa el script de Python, que imprime el reporte en milisegundos.

## Nota

La prueba comprueba la *lógica* de la app (la propiedad `hidden` del cartel
"Aún no hay pacientes"), no si se ve en pantalla: por un detalle de CSS
(`.empty { display: grid }` le gana al atributo `hidden`), ese cartel queda
visible aunque haya pacientes. Es cosmético y no afecta el flujo.
