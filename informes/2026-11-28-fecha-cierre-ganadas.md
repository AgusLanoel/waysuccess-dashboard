# 28-11 Fecha de cierre en Ganadas que no la tenían

Orden del dueño: llenar en GHL la "Fecha de cierre" (campo de oportunidad `UmC8dTOZuUAU5xkYxNLN`, el que `v_com_opps` lee como `fecha_cierre`) en las 6 Ganadas que no la tenían, siempre que alguna fuente la respalde.

## Escrito en GHL (PUT /opportunities/{id} con solo `customFields`, vía ghl-write)

| Oportunidad | Fecha puesta | Fuente | Dashboard antes → después |
|---|---|---|---|
| Darwin Iván | 2026-11-27 | Evento GHL: Cerrado 27-11 21:27 AR, won 21:41 AR; pago Whop "Darwin Salazar" 27-11 19:22 AR | 27-11 (calculada) → 27-11 (cargada) |
| Sergio Chávez | 2026-11-27 | Evento GHL: Cerrado 27-11 21:20 AR, won 21:22 AR | 27-11 → 27-11 |
| Gloria Mesa | 2026-11-11 | Evento GHL won 11-11 14:30 AR + Sheet Llamadas "Fecha primer pago" 11-11. Sheet Cierres FECHA = 04-11 (es la fecha de la primera llamada) | 11-11 → 11-11 |
| Raza Perrona Academy | 2026-11-23 | Evento GHL: etapa Cerrado-Contrato 23-11 22:06 AR (después de la llamada de ese día). El estado won se marcó 25-11 00:20 AR | 25-11 → 23-11 (mismo mes y semana) |

Antes y después de cada PUT leí la oportunidad en GHL: etapa, estado, monto y asignado sin cambios; solo se sumó el campo.

## Sin fecha (no se inventó)

- **Nubia Solá** y **Alex Dey**: importadas del histórico el 25-10 (sin eventos reales), el Sheet (Cierres y Llamadas) no tiene fecha, no hay pagos en Supabase y la oportunidad no tiene notas. Siguen fuera de los cierres por mes (US$144.000 vendido / US$14.000 cobrado sin mes). Necesitan que Ale o el equipo den la fecha.

## Verificación

sync-ghl + refresh_comercial: las 4 aparecen con `fecha_cierre_cargada = true`. Cierres por mes sin cambios: oct 16 / US$313.099,63; nov 8 / US$164.000; sin fecha 2.

## Cambio de código

`ghl-write` v15: se suma la lectura `GET /opportunities/{id}` (para leer antes y después de un PUT). Repo actualizado.
