# 2026-11-28 — Contexto en GHL para la llamada de Daniel Arenas (17:30 Chile)

- ghl-write v14: ahora permite GET/POST /contacts/{id}/notes, GET/POST /calendars/appointments/{id}/notes (Version 2021-04-15) y GET /contacts/{id}/appointments. Solo agregan notas; no tocan etapa, estado, asignación ni la config del calendario.
- Nota en el contacto kL6QmEQzuEN9lwIihODz: id 0nuWFN8u4xXHkbPZ8QU8 (201).
- Nota en la cita de hoy ySZoyeOX8jbBvHMiOcgu (calendario 7SNm0NGnthgEIWCbOf05, 28-11 17:30): id iFTQBPCOSkljkkEAvYzI (201), queda vinculada a la cita y además aparece en el contacto.
- Verificado leyendo GET /contacts/{id}/notes: 3 notas (las 2 nuevas, texto idéntico al pedido, 579 caracteres, + la original del 09-11). Nada más cambió.
- Llamada vía pg_net con la sync_key del vault (no se imprimió ningún secreto).
