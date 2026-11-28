# 28-11 · Todo del pipeline: el dashboard deja de leer el Sheet

Orden del dueño (28-11): "eso no se tiene que leer del sheets, eso se tiene que leer del pipeline, TODO DEL PIPELINE".
Commit `369d0ae` en `main` (Vercel). La tabla `tracker_filas` NO se borró: solo dejó de leerse.

## 1. Inventario: qué salía del Sheet y de dónde sale ahora

| Qué muestra el dashboard | Antes (Sheet `tracker_filas`) | Ahora (GHL) |
|---|---|---|
| Cobrado en seguimiento (Resumen, Equipo, Metas, Cobranza) | hoja Cobros (`dash_datos` CTE `tc`; `metricas.ts` `cobrosSeguimiento`) | campos de la oportunidad Ganada: **Fecha del 2do…5to Pago** (Yuc16…, E14g…, RpUq…, mgsD…), **Monto del 2do…5to Pago** (ooWp…, HCNs…, oLas…, 67bO…), **Estado cuota 2…5** (fQGc…, ucoB…, mIGO…, UbpA…). Suma si la fecha ya pasó y la cuota no está Pendiente/Vencida/Fallida. Vista `v_com_pagos`. |
| Cobranza → "Pagos en seguimiento" y pagos de cada cliente | hoja Cobros | los mismos campos; también muestra los programados (no suman) |
| Por cobrar | vendido − cobrado al cierre | vendido − $Efectivo recolectado (cQtl…) − pagos 2do…5to cobrados |
| Top 5 objeciones (Seguimientos) | hoja Llamadas, columnas U:AM | Motivo de pérdida (Tps3…), Motivo de no venta - Seguimiento Caliente (Jd2q…), Razón de Seguimiento General (I1YD…) |
| Metas / proyecciones (Metas, Equipo, tasas objetivo) | hoja Proyecciones | tabla nueva `dash_proyecciones` (copia de la hoja al 19-11). Son metas del plan, no datos del pipeline. |
| Pestañas Clientes, Números, Gráficos, Ciclo, Tendencias, Hoy | Llamadas, Cierres, Geo, Cobros | código borrado (el dueño las había sacado el 16-11; no estaban montadas) |
| Orgánico → cobrado por lead y recorrido "pago" | `sheet_calls.cobrado` (hoja Llamadas vía Apps Script) | oportunidad Ganada ($Efectivo recolectado + fecha de cierre) + `v_com_pagos` |
| Asistencias, ofertas, calificada por closer | ya eran de GHL, pero solo miraban la oportunidad **más nueva** del contacto (desde noviembre suele ser una "Triaje" recién creada) | `com_evidencia_pipeline()` + `refresh_comercial()`: entrada a etapa con fecha (`ghl_opportunity_events`), estado actual y campos ¿Asistio? / ¿Se realizo la oferta? / Calificación closer, de **cualquier** oportunidad de la persona (pipeline vigente y el viejo con emojis) |
| Agendas, cierres, vendido, cobrado al cierre | ya eran de GHL | sin cambio |

Reglas nuevas (escritas en `supabase/sql/2026-11-28_asistencias_ofertas_pipeline.sql`):
- **Asistencia**: la persona entró a P1, P3, P5, Reserva, 2da Llamada, Cerrado o Ganada; o tiene ¿Asistio? = Si; o pasó a "No Califica" después de una llamada. La cita en "showed" también cuenta. No Show y Canceladas no cuentan.
- **Oferta**: la persona entró a P3, P5, Reserva, Cerrado o Ganada; o tiene ¿Se realizo la oferta? = Si.
- **Fecha**: cada movimiento se asigna a la última llamada que empezó antes de ese movimiento (con 30 minutos de margen). Si no hay una llamada previa, no cuenta. Una llamada futura nunca suma asistencia ni oferta.
- **Archivo de octubre**: las llamadas del 1 al 20 de octubre siguen saliendo del archivo histórico (`sheet_calls`, de antes de la migración a GHL del 21-10). No hay pipeline nuevo para esas fechas.

Archivos:
- `supabase/sql/2026-11-28_asistencias_ofertas_pipeline.sql`: `com_evidencia_pipeline()` y `refresh_comercial()`.
- `supabase/sql/2026-11-28_dash_datos_sin_tracker.sql`: `dash_proyecciones`, `v_com_pagos` y `dash_datos()`.
- `supabase/sql/2026-11-28_org_cobrado_desde_ghl.sql`: `org_ig_leads` y `org_ig_recorrido`.
- `web/src/lib/metricas.ts`, `web/src/components/tabs/{Cobranza,Equipo,Metas,Resumen,Seguimientos,Organico}.tsx`, `web/src/App.tsx`.
- Rollback: `settings.rollback_refresh_comercial_2026_11_28` y `settings.rollback_dash_datos_2026_11_28` guardan las definiciones anteriores.

## 2. Antes y después (Resumen, columna Comercial; datos reales al 28-11)

| | 30 días (30-10 → 28-11) antes → después | Noviembre (1 → 28) antes → después | Sheet (congelado al 19-11), nov |
|---|---|---|---|
| Agendas | 128 → 128 | 118 → 118 | 105 |
| Asistencias | 85 → 85 | 73 → 73 | 43 |
| Ofertas | 51 → **64** | 41 → **53** | 34 |
| Cierres totales | 9 → 9 | 8 → 8 | 3 |
| Vendido | US$173.500 → igual | US$164.000 → igual | US$34.000 |
| Cobrado (al cierre) | US$52.500 → igual | US$43.000 → igual | US$10.000 |
| Cobrado en seguimiento | US$20.000 → **US$0** | US$20.000 → **US$0** | US$20.000 |
| Cobrado total | US$72.500 → **US$52.500** | US$63.000 → **US$43.000** | US$30.000 |

Solo Ads, noviembre: ofertas 38 → 48; cobrado en seguimiento US$20.000 → US$0. Octubre: asistencias 78 → 79, ofertas 64 → 70.

Por qué cambia cada número:
- **Ofertas (+12 en noviembre)**: antes solo contaba el campo de la oportunidad más nueva. Ahora también cuenta a quien entró a P3, P5 o Cerrado, aunque después le crearan una oportunidad nueva en Triaje.
- **Asistencias (sin cambio por persona)**: la regla vieja ya cruzaba la etapa por email y teléfono. La nueva suma las entradas a etapa con fecha; además ahora marca la llamada correcta, no la última. Suma 1 en octubre.
- **Cobrado en seguimiento (−US$20.000)**: son datos que el Sheet tenía y GHL no. Hay 6 cobros de noviembre que no están cargados en los campos de pago de GHL (lista abajo). El único pago 2do–5to cargado en GHL que ya pasó (Jorge Cobos, US$2.000 del 19-11) no suma: cobrado al cierre US$10.000 + US$2.000 supera lo vendido (US$10.000).
- **El Sheet contra GHL**: el Sheet dejó de actualizarse el 19-11 (token vencido). Por eso tiene menos agendas, asistencias y cierres. Además, en noviembre casi no cargó la columna de calificación.

## 3. Para corregir en GHL (no toqué nada)

1. **Pagos que no están en GHL** (cargar Fecha, Monto y Estado del pago N en la oportunidad Ganada):
   - Gabriel Pedraza Mendivelso: pagos del 02-11 (US$2.000), 06-11 (US$2.000) y 10-11 (US$1.000). Además, su "$Efectivo recolectado" dice US$7.000; según el Sheet, al cierre pagó US$2.000.
   - Ana Maruri: 03-11, US$5.000 (cuota mensual).
   - Silvia Quiñonez: 07-11, US$5.000 (2.º mes).
   - Martin A: 16-11, US$5.000 (2.º mes; el Sheet dice "fecha exacta a confirmar").
2. **Jorge Cobos**: "$Efectivo recolectado" US$10.000 + 2.º pago US$2.000 suman más que lo vendido (US$10.000). Hay que dejar el cobrado al cierre como lo que entró ese día.
3. **Ganadas sin "Fecha de cierre"** (hoy el dashboard usa la fecha en que pasaron a Ganada): Nubia Solá, Sergio Chávez, Raza Perrona Academy, Gloria Mesa, Alex Dey, Darwin Iván.
4. **Daniel Arenas**: está en No Show con ¿Asistio? = No, pero tuvo llamada el 12-11. Tiene 2 oportunidades (una en Reagenda y otra en No Show) y sus citas siguen "confirmed".
5. **Llamadas pasadas sin resultado** (siguen en Llamada Confirmada o Agenda): Tomas Casas (10-11), Adriana Molina (20-11), Yoana Petit (20-11), Giorgi Uzcategui (23-11), Ruth Altuve (23-11), Juan Camilo Cortes (23-11), Michael Cortes (25-11), Rafael Hernandez (27-11), Jorge Chavez (27-11, en Agenda).
6. **Haylen Cordandi, Alejandro Luengas y Fernando Jahen**: estuvieron en P1, P3 o P5 y hoy están en No Show. Cuentan como asistencia por haber entrado a esa etapa. Hay que confirmar que no fue un error de etapa.

## 4. Campo en GHL: no hace falta crear uno por ahora

GHL ya tiene campos para pagos posteriores con fecha: Fecha, Monto y Estado del 2do al 5to pago, más Cuotas y Cuotas cobradas. Alcanzan para un DFY de US$30k en 6 cuotas (1 al cierre + 5). El problema es que el equipo no los carga: solo 2 oportunidades tienen datos. Si algún cliente paga más de 6 veces (cobranza mensual larga), hará falta un 6.º pago o un registro de pagos aparte. Lo dejo para que lo decida el dueño.

## 5. Verificación

- Después de cada migración corrí `refresh_comercial()` y saqué `dash_datos()` con el usuario real. Las cifras de la tabla salen de la misma capa de métricas del front (`metricas.ts`, compilada con esbuild) aplicada a la foto anterior y a la nueva.
- `org_ig_leads` y `org_ig_recorrido` corren bien después del cambio (230 leads en noviembre).
- Build OK (`tsc -b` + `vite build`). Capturas en escritorio y en celular con datos simulados (nombres enmascarados), rol owner y finanzas, de Resumen, Equipo, Seguimientos, Metas y Cobranza, sin errores de página.
- Producción: el bundle `index-B9mXo0rz.js` ya está en waysuccess-dashboard.vercel.app con los textos nuevos. Después saqué de `dash_datos` la clave `tracker` de compatibilidad y verifiqué `dash_datos` con el usuario real: devuelve `pagos` y `proyecciones` y ya no trae `tracker`.

## 6. Pendientes
- La función `tracker-read` sigue apagada; `tracker_filas` queda como archivo.
- La hoja Llamadas sigue entrando a `sheet_calls` por Apps Script. Solo se usa para el archivo del 1 al 20 de octubre (`v_com_calls_archivo`, `v_com_agendas`, `v_funnel_events` antes del corte 21-10). Si el dueño quiere cortar también eso, hay que congelar `sheet_calls` (desinstalar el Apps Script).
- Proyecciones: si cambian las metas, hoy se editan en `dash_proyecciones` (no hay pantalla).
