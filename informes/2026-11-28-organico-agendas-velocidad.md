# 28-11 · Orgánico: agendas + seguidores · timeouts y velocidad · Amelia

## 1. Qué se hizo
- **Tabla "Agendas calificadas orgánicas"** en Orgánico, entre "Resultado comercial" y Reels/Posts/Historias. Es el mismo componente de Ads con parámetros (`web/src/components/AgendasCalificadas.tsx`, `origen="organico"`). Tiene columna Pieza (con nombre y link "Ver en Instagram") y selector Calificadas/Todas. RPC nueva `agendas_organicas(p_from, p_to, p_todas)`, que aplica la misma regla que la tarjeta "Agendas" (`org_base_base`). Cuadra en Hoy 1=1, Ayer 0=0, 30 días 11=11 y noviembre 10=10.
- **Tarjeta "Seguidores nuevos"** en "Contenido publicado". Tabla nueva `org_ig_seguidores`, edge function `ig-seguidores` (solo lee la Graph API; `verify_jwt false`, con x-sync-key) y cron diario `ig-seguidores` a las 13:30 UTC. Ya tiene cargados 29 días hacia atrás. El token solo ve @waysuccess_, así que @alessandrooguzman_ queda pendiente hasta que tengamos su token. Meta publica el día con 1 a 2 días de atraso: mientras tanto la tarjeta muestra "—" y lo avisa.
- **Timeouts y velocidad** (SQL en `supabase/sql/2026-11-28_velocidad_y_organico.sql`):
  - `sync_status`: recorría 117 mil filas (61 MB) en cada carga, porque `dash_datos` la llama. Le puse índices y búsqueda por fuente: pasó de 1,0 s a 4 ms.
  - `v_contact_attribution` y `contact_attribution_for`: buscaban el contacto hermano recorriendo todos los contactos, uno por uno. Ahora usan los índices de email y teléfono.
  - `match_ad`: índices en meta_ads y reescrita en plpgsql con la misma regla. Pasó de 2,2 s a casi 0.
  - Resultado: `refresh_comercial`, que corre cada 5 min y era el 96 % del tiempo de la base, bajó de 19 s a 1,3 a 1,5 s. `report` bajó de 3,2 s a 0,25 s.
  - `refresh-comercial` ahora corre en los minutos 2, 7, 12… para no chocar con sync-ghl.
  - Front: reintenta hasta 2 veces una consulta que cae por "statement timeout" (`lib/supabase.ts` → `rpcReintento`).
- Commits f5a7b8b y 936f483 en main (producción).

## 2. Verificación
- md5 de `v_contact_attribution` (2.203 filas) y de `contact_attribution_for`: idénticos antes y después.
- Producción, 3 tarjetas antes y después (30 días): Agendas 335, Agendas calificadas 132, Cierres 7, Vendido $133.500 y Cobrado orgánico $15.000. Todas iguales.
- Tiempo por pestaña en producción (pantalla completa):

| Pestaña | Hoy, antes | Hoy, después | 30 días, antes | 30 días, después |
|---|---|---|---|---|
| Resumen | 40 s, con un timeout de `dash_datos` | 1,6 s | 80 s, con timeout | 2,7 s |
| Equipo | 40 s | 2,3 s | 40 s | 2,1 s |
| Ads | — | 1,9 s | 2,1 s | 3,3 s |
| Orgánico | — | 2,9 s | 2,1 s | 3,2 s |

  Por consulta: `dash_datos` pasó de 1,1–5,5 s a 0,8–1,6 s, y `report` de 2,5–7,8 s a 0,6–2,5 s.
- Orgánico en producción con Hoy, Ayer y 30 días, en escritorio y celular: sin errores ni respuestas 5xx.
- `npm run build` sin errores.

## 3. Pendiente
- **Amelia Llamapay no es un error.** Agendó el 27-11 a las 22:19 en hora de Los Ángeles (28-11 03:19 en Chile). Ads cuenta los días en hora de Los Ángeles, por la regla del dueño del 29-10 para cuadrar con Meta, así que aparece como calificada JessiK en "Ayer". Las 5 agendas de Ads "Hoy" son Abelardo, Alice, Claudia, Keyla y Mariah, y las 2 calificadas son Abelardo y Mariah. No cambié la regla: si pasara a hora de Chile, Ads dejaría de cuadrar con Meta. Si el dueño igual lo quiere, necesito su OK.
- Diferencia de zona: el Resumen y Orgánico (`v_com_agendas`) fechan en hora de Buenos Aires, y Ads en hora de Los Ángeles. Por eso Antonio Ramírez cae "Hoy" en Orgánico y Amelia cae 28-11 en el Resumen.
- Siguen apareciendo congelamientos breves de la base: hay COMMIT esperando WalSync y huecos de unos 10 s sin actividad. La instancia de Supabase es **Nano** (224 MB de shared_buffers) y le falta CPU y disco. Recomendación: subir el cómputo a Small, lo que tiene costo y necesita el OK del dueño.

## 4. Para memoria
- Supabase iqiyhlcqnxwtdhmmrlsp es Nano y tiene statement_timeout de 8 s para authenticated.
- `refresh_comercial` corre a los minutos 2-59/5 y tarda unos 1,5 s.
- `org_ig_seguidores` + edge function `ig-seguidores` corren con cron diario a las 13:30 UTC. El token solo ve @waysuccess_ (310 mil seguidores; +8.576 en 30 días).
- RPC `agendas_organicas` (con `p_todas`): la lista de agendas orgánicas sigue la misma regla que la tarjeta "Agendas" de Orgánico.

## 5. Pedidos a otros agentes
- Ninguno.

---
## Adenda 28-11 (2): botón Actualizar a mano + orgánico referral/directo
- **Crons apagados** (solo refrescaban el dashboard): refresh-comercial (cada 5 min), sync-meta (cada 2 h), sync-ghl-deep (diario, 120 días) y tracker-read (cada 15 min; además falla desde el 19-11 porque venció el token de Google).
- **Crons que siguen, con su motivo:**
  - sync-ghl (cada 20 min): alimenta automatizaciones de negocio que leen ghl_appointments y ghl_contacts (comercial-auto revisar, llamada-auto, evaluar-llamada, enriquecer-oportunidades).
  - Automatizaciones de negocio: asignar-closer, comercial-auto (revisar y seguimientos), llamada-auto, evaluar-llamada, enriquecer-oportunidades, ghl-followers, ig-respuestas, ig-comentarios, ig-sync (que también renueva el token y une leads) e ig-seguidores.
  - control-crm: sync 23:55 + refresh 23:58 + aviso 00:00, el control de cierre de día.
  - cleanup-sync-runs: limpieza semanal.
  - Nuevo: refresh-antes-seguimientos a las 11:57 UTC, para que los seguimientos de las 12:00 lean la foto comercial del momento.
  - El reporte de ads de las 19:05 ya llama a refresh_now antes de armarse.
- **Botón Actualizar:**
  - Dispara sync GHL (14 días) y sync Meta (ayer y hoy). Al terminar GHL, la base corre el cálculo con un trigger en sync_runs.
  - Muestra el progreso "Actualizando… GHL ✓ Meta ✓ Cálculo ✓" y después "Actualizado dd/mm hh:mm".
  - Un segundo clic, o una segunda pestaña, se une al refresco que ya está corriendo.
  - Tiempo en producción: 45 s con Meta de 4 días; **19 s** con Meta de ayer y hoy.
  - Arreglo: la extensión safeupdate exigía WHERE en los DELETE de refresh_comercial. Ahora usan "where true", con el mismo efecto.
- **Verificación en producción:** apreté Actualizar 3 veces. La última quedó con GHL ✓, Meta ✓ y Cálculo ✓; los contactos se sincronizaron a las 19:02 UTC y comercial_refresh quedó en 19:02:52 UTC. No había agendas nuevas en GHL durante la prueba (la última es de las 17:21 UTC), así que no pude ver una agenda nueva entrar por el botón.
- **Orgánico, cambios del funnel:**
  - es_organico_utm reconoce utm_medium referral, directo y direct, y utm_campaign organico.
  - Cuando no hay pieza, la pieza de respaldo es "Referido: <host>" o "Directo".
  - La tabla suma las columnas Referrer y Landing, que salen de la URL de atribución.
  - Los md5 de atribución, report y agendas_calificadas dan iguales antes y después: Ads no cambia.
- SQL documentado en supabase/sql/2026-11-28_actualizar_a_mano.sql. Commits 1c4fd6b y fb8d9e9.
