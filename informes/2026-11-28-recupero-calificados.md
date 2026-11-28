# Recupero de calificados por IG + quiz + diagnóstico calendarios (28-11)

## Qué se hizo
- Supabase: columnas org_mensajes.recupero_at/recupero_error/recupero_calendario_at, interruptor org_automatizaciones.recupero_activo (prendido en las 3), rpc org_recupero_candidatos(p_prueba), org_auto_embudo + recuperados/recup_agendas. Ver supabase/sql/2026-11-28_recupero_calificados.sql.
- ig-respuestas v4 (supabase/functions/ig-respuestas/index.ts, igual a lo desplegado): cada minuto manda UN DM "{nombre}, tus 30 guiones ya están listos 🙌 Solo falta elegir el horario para entregártelos 👇\n<link /l/slug>" a quien llegó al calendario del quiz hace ≥30 min, no agendó y escribió/tocó hace <24 h. Body {"recupero_dry":true} = prueba sin enviar.
- Dashboard: embudo de Automatizaciones con filas "Calificados" (el quiz mostró el calendario) y "Recuperados" (+ cuántos agendaron).
- ghl-calendarios-leer (nueva, SOLO GET, x-sync-key): config + equipo + turnos libres de los 2 calendarios.
- Quiz e583ae4: pantalla del calificado sin "llamada de 1 hora" ("en una llamada con nuestro equipo") + "¿Ningún horario te sirve? Escríbenos" → https://ig.me/m/waysuccess_ (no hay WhatsApp del negocio en quiz ni funnel).

## Verificación
- Prueba en seco con el interruptor apagado: 3 candidatos reales; 2 dentro de ventana (aliaah_bm, eduardojcf29) con texto con nombre; medeoregosum omitido (fuera de 24 h).
- Prendido 17:19 UTC: 2 DMs enviados sin error (org_mensajes 94 y 124, recupero_at). Corridas siguientes: sin reenvíos.
- org_auto_embudo 27–28-11: JESSI calificados 2, recuperados 1; CONTENIDO 1 y 1.
- Capturas escritorio/celular con datos simulados (playwright-core).

## Calendarios (GHL, solo lectura)
- Orgánico Q5crAi9: duración 60 min, buffer 30, reservar hasta 3 días adelante (allowBookingFor 3 días, countAvailableDaysOnly false), solo Luca en el equipo, sin horarios propios (usa la disponibilidad de Luca).
- Ads 7SNm0: 60 min, buffer 30, hasta 4 días adelante, round robin Luca + Mileces + Laura.
- Arreglo (en la UI de GHL, no por PUT parcial): subir "rango de fechas" a 14 días (o 7 días hábiles con "contar solo días disponibles"), sumar a Mileces y Laura al orgánico, y revisar las horas cargadas de cada closer.
