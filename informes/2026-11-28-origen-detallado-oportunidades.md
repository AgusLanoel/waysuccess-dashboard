# 28-11 · Origen detallado en cada oportunidad de GHL

## Qué hice
- **Campo nuevo en GHL** (vía API, `ghl-write` POST customFields): oportunidad › "Origen detallado", TEXT, id `3c1DjRXSDT2cwTxz8tWz` (`opportunity.origen_detallado`). No existía nada parecido (revisé los 58 campos de oportunidad con `ghl-scope-check`).
- **No toqué "source"** de la oportunidad: lo lee `v_com_opps` (pestañas comerciales) y lo ponen los workflows de GHL ("ADs", "Orgánico", y uno a mano "Orgánico - Historia IG hist-031 (07-11)").
- **Supabase** (`supabase/sql/2026-11-28_origen_detallado_oportunidades.sql`, commit d608516):
  - `settings.ghl_opp_enrich_fields.origen = 3c1DjRXSDT2cwTxz8tWz`.
  - `org_etiqueta_pieza(pieza, slug)`: link_in_bio → "bio @waysuccess_ / link_in_bio"; bio-… → "bio / <código>"; hist… → "historia <código>"; directo → "Directo"; ref-x → "Referido: x"; reel/post/carrusel de `org_piezas` → "Reel DD-MM "título""; + " · automatización JESSI/CONTENIDO/GANADORES" si el slug del link vino de una automatización.
  - `origen_detallado_for(ids)`: orgánico primero (misma pieza que `org_v_contactos`, última pieza), si no Ads (`contact_attribution_for` + `meta_ads`: "ADs · <anuncio> · <campaña>"), si no "Sin origen".
  - `opp_origen_pendientes(desde, límite)`: oportunidades del pipeline Closers cuyo valor calculado difiere del que tiene GHL.
  - `enriquecer_oportunidades()` (cron `enriquecer-oportunidades`, 12/32/52) ahora además manda, para las creadas en los últimos 30 días y solo si cambió, un PUT con **customFields = [Origen detallado]** y nada más (hasta 60 por corrida).
- **Relleno** de las 391 oportunidades del pipeline Closers creadas desde el 01-11: 327 ADs, 38 Orgánico, 26 Sin origen (23 sin source ni UTM en GHL, 3 con source "ADs" pero sin UTM en el contacto).

## Verificación
- Prueba en Sergio Chávez con GET → PUT → GET: etapa, estado (won), monto (30000), asignado, source ("ADs") y los otros 9 campos personalizados (hash md5) idénticos antes y después; aparece "ADs · TEST-ALEX_H-ORG04 · VSL | Testimonios | Hook ORG04 | DFY | FRÍO Adv+ USA | CBO | 21-10".
- Raza Perrona Academy → "ADs · A7 - Sketch No eres tu · VSL | Rehash Ganchos | DFY | FRÍO Adv+ USA | CBO | 27-10". Leonardo Carvajal → "Orgánico · bio @waysuccess_ / link_in_bio".
- Foto previa de las 391 en `private.origen_backfill_snap` (etapa, estado, monto, asignado, source, campos sin el nuevo) comparada después del sync de las 20:20 UTC: 0 cambios en etapa, estado, monto, asignado y source; 391/391 con el origen igual al calculado. Único otro campo distinto: "Costo de la agenda" en 41, que es el valor que ya escribía el cron de las 20:12 (coincide 41/41 con `v_opp_enriquecer`), no mi PUT.
- 391 PUT con 200 y 0 errores. El cron de las 20:32 completó solo otras 15 (creadas 30–31-10 UTC, dentro de la ventana de 30 días) con 200: el camino automático funciona; las nuevas se completan en ≤20 min después de que sync-ghl las trae.

## Pendiente
- `private.origen_backfill_snap` es solo para la verificación: se puede borrar cuando el director quiera.
- Las etiquetas de cuenta en historias (ws / ag) quedan en el código (hist-…-ws-…); si el dueño quiere "@waysuccess_" / "@alessandrooguzman_" escrito, es un cambio de una línea.

## Para memoria
- GHL opp field "Origen detallado" 3c1DjRXSDT2cwTxz8tWz (TEXT) lo llena `enriquecer_oportunidades()` (cron 12/32/52) vía `opp_origen_pendientes` / `origen_detallado_for`; "source" de la oportunidad NO se toca (lo usa v_com_opps).
