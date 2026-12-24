-- 23-12-2026 FIX DE RAÍZ (autorizado por el dueño): Ads vs Orgánico se decide SOLO por is_paid
-- (UTM / ad_id), NUNCA por other_account. Un anuncio que todavía no está sincronizado en meta_ads
-- (other_account=true) SIGUE siendo Ads. Antes, mientras el ad no entraba a meta_ads, el lead quedaba
-- 'Orgánico' en el snapshot (com_agendas_snap.fuente) y se caía del tab Ads; combinado con el parche
-- de Orgánico (es_organico_utm), esos leads desaparecían de AMBOS tabs (ej. Hjalmar Mejia, calificada).
--
-- CAUSA: fuente_contacto(cf, paid) se llamaba con paid = (ca.is_paid AND NOT ca.other_account).
-- is_paid ya es señal de UTM/ad_id; other_account solo dice en qué cuenta de ads está el anuncio
-- (o si aún no se sincronizó). Usarlo para decidir orgánico es el error.
--
-- CAMBIO: en las vistas del snapshot comercial y en el reporte diario/ventana, paid = ca.is_paid.
-- Se CONSERVA other_account donde solo etiqueta o calcula costo (needs spend): report_core
-- (fila __otra_cuenta), origen_detallado_for (texto "(otra cuenta)"), v_opp_enriquecer (CPA por ad),
-- v_contact_attribution / contact_attribution_for (definen el flag).
--
-- Tras aplicar: SELECT public.refresh_comercial();  -- repuebla com_*_snap con la fuente correcta.
--
-- VERIFICADO 23-12 (con refresh_comercial corrido):
--   - Hjalmar/Carlos/Alain/Javier/Junior/Hecto: com_agendas_snap.fuente pasó de 'Orgánico' a 'Ads'.
--   - Hjalmar (nicho local $50k-250k) aparece como DFY/Calificada en agendas_brutas del día que le toca
--     en hora del Pacífico (LA): su cita es 2026-12-23 04:29 UTC = 2026-12-22 en LA, así que cae el 22.
--   - Día 22 (LA): KPI 15 agendas / 8 calif = brutas 15 / lista calif 8. Día 23 (LA): 10 / 4 = 10 / 4.
--   - 0 doble conteo (nadie en Ads y Orgánico a la vez) en hoy/22/30d/60d.
--   - Orgánico real: 30d 14 agendas, 60d 23 (sin cambios respecto del parche anterior; los ads ya no entran).
--   - Residual sano: 5-6 leads SIN ningún UTM (Christian Arana, Rafael Hernandez) quedan 'Orgánico' por
--     defecto (no tienen ad_id ni UTM orgánica); no son ads, no entran al tab Orgánico (es_organico_utm=false).
--
-- VUELTA ATRÁS: re-crear las vistas v_com_agendas/v_com_calls/v_com_opps y las funciones
--   report_daily_core / reporte_ads_ventana con "(ca.is_paid AND NOT ca.other_account)" y correr refresh_comercial().

-- ============================================================================
-- v_com_agendas: paid = ca.is_paid
-- ============================================================================
CREATE OR REPLACE VIEW public.v_com_agendas AS
 SELECT a.contact_id,
    ((a.date_added AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date AS fecha_agenda,
        CASE
            WHEN is_jessik(c.custom_fields) THEN 'JessiK'::text
            WHEN is_qualified(c.custom_fields) THEN 'DFY'::text
            ELSE 'Sin definir'::text
        END AS producto,
    (a.calendar_id = ANY (ARRAY['7SNm0NGnthgEIWCbOf05'::text, 'Q5crAi9OAPOqzrg4cTgU'::text, 'sZdepV5YHrczI8waGvwZ'::text])) AS en_vivo,
    fuente_contacto(c.custom_fields, ca.is_paid) AS fuente,
    t.name AS closer,
    a.contact_id AS agenda_key
   FROM (((ghl_appointments a
     LEFT JOIN ghl_contacts c ON ((c.id = a.contact_id)))
     LEFT JOIN v_contact_attribution ca ON ((ca.contact_id = a.contact_id)))
     LEFT JOIN comercial_team t ON ((t.ghl_user_id = a.assigned_user_id)))
  WHERE ((NOT a.deleted) AND (((a.calendar_id = ANY (ARRAY['7SNm0NGnthgEIWCbOf05'::text, 'Q5crAi9OAPOqzrg4cTgU'::text, 'sZdepV5YHrczI8waGvwZ'::text])) AND (a.date_added >= comercial_corte())) OR ((a.calendar_id = ANY (ARRAY['aLqJG1EY9LmXyuWh6lJE'::text, 'l6nDyuqheYOmLWu813Ez'::text])) AND (a.date_added < comercial_corte()))) AND (is_jessik(c.custom_fields) OR is_qualified(c.custom_fields)) AND ((a.status <> ALL (ARRAY['cancelled'::text, 'invalid'::text])) AND (NOT (a.id IN ( SELECT v_citas_canceladas_etapa.id
           FROM v_citas_canceladas_etapa)))) AND (((a.date_added AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date > historico_hasta()))
UNION ALL
 SELECT s.contact_id,
    s.call_date AS fecha_agenda,
        CASE
            WHEN (s.producto = '30k'::text) THEN 'DFY'::text
            WHEN (s.producto ~~* 'jessik'::text) THEN 'JessiK'::text
            ELSE 'Sin definir'::text
        END AS producto,
    false AS en_vivo,
    fuente_hoja(s.origen) AS fuente,
    closer_norm(s.closer) AS closer,
    ('hoja-'::text || s.row_num) AS agenda_key
   FROM sheet_calls s
  WHERE (s.call_date <= historico_hasta());

-- ============================================================================
-- v_com_opps: paid = ca.is_paid  (alimenta de_ads + fuente_contacto)
-- ============================================================================
CREATE OR REPLACE VIEW public.v_com_opps AS
 WITH appt AS (
         SELECT a.contact_id,
            min(a.start_time) FILTER (WHERE ((a.status <> ALL (ARRAY['cancelled'::text, 'invalid'::text])) AND (NOT (a.id IN ( SELECT v_citas_canceladas_etapa.id
                   FROM v_citas_canceladas_etapa))))) AS primera_llamada,
            (array_agg(a.assigned_user_id ORDER BY a.start_time DESC))[1] AS ultimo_closer_id,
            bool_or((a.status = 'showed'::text)) AS showed
           FROM ghl_appointments a
          WHERE ((a.calendar_id = ANY (ARRAY['7SNm0NGnthgEIWCbOf05'::text, 'Q5crAi9OAPOqzrg4cTgU'::text, 'sZdepV5YHrczI8waGvwZ'::text])) AND (NOT a.deleted))
          GROUP BY a.contact_id
        ), base AS (
         SELECT o_1.id, o_1.contact_id, o_1.pipeline_id, o_1.stage_id, o_1.stage_name, o_1.status,
            o_1.monetary_value, o_1.source, o_1.created_at, o_1.updated_at, o_1.synced_at, o_1.name,
            o_1.assigned_to, o_1.cf, o_1.lost_reason_id, o_1.last_stage_change_at, o_1.last_status_change_at,
            c.email_norm, c.phone_norm, c.custom_fields AS ccf, c.tags,
            ('historico-importado'::text = ANY (COALESCE(c.tags, '{}'::text[]))) AS es_historico,
            COALESCE(ca.is_paid, false) AS paid
           FROM ((ghl_opportunities o_1
             LEFT JOIN ghl_contacts c ON ((c.id = o_1.contact_id)))
             LEFT JOIN v_contact_attribution ca ON ((ca.contact_id = o_1.contact_id)))
          WHERE (o_1.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh'::text)
        )
 SELECT o.id, o.contact_id,
    COALESCE(o.name, o.email_norm) AS nombre, o.email_norm AS email, o.phone_norm AS telefono,
    o.stage_name AS etapa, o.status, COALESCE(o.monetary_value, (0)::numeric) AS valor,
        CASE
            WHEN ((o.cf ->> '50leQ4Rh4kKu08aQOcRQ'::text) ~~* 'DFY%'::text) THEN 'DFY'::text
            WHEN ((o.cf ->> '50leQ4Rh4kKu08aQOcRQ'::text) ~~* 'JessiK%'::text) THEN 'JessiK'::text
            WHEN is_jessik(o.ccf) THEN 'JessiK'::text
            WHEN is_qualified(o.ccf) THEN 'DFY'::text
            ELSE 'Sin definir'::text
        END AS producto,
    COALESCE(tc.name, ta.name, tl.name) AS closer,
    (o.cf ->> 'XD595uUhP5aHlrwXpjPk'::text) AS setter,
    (o.cf ->> 'iBsP8fpGIsG4LOu8uIuv'::text) AS calificacion,
    ((o.cf ->> 'H3JJfIUflRDFxE0vnllM'::text) = 'Si'::text) AS oferta_hecha,
    (COALESCE(((o.cf ->> 'Vp3rYUo47OzLrgxol7yP'::text) = 'Si'::text), false) OR COALESCE(appt.showed, false) OR (o.status = 'won'::text) OR (o.stage_name = ANY (ARRAY['P1 - No tiene interés en este momento'::text, 'P3 - Interés pero no puede ahora'::text, 'P5 - Compra este mes'::text, 'Reserva'::text, 'Cerrado - Contrato'::text, '2da Llamada Agenda'::text]))) AS asistio,
    COALESCE(((appt.primera_llamada AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date, ( SELECT min(((a.start_time AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date) AS min
           FROM (ghl_appointments a
             JOIN ghl_contacts c2 ON ((c2.id = a.contact_id)))
          WHERE ((NOT a.deleted) AND ((a.status <> ALL (ARRAY['cancelled'::text, 'invalid'::text])) AND (NOT (a.id IN ( SELECT v_citas_canceladas_etapa.id
                   FROM v_citas_canceladas_etapa)))) AND (((o.email_norm <> ''::text) AND (c2.email_norm = o.email_norm)) OR ((o.phone_norm <> ''::text) AND (c2.phone_norm = o.phone_norm)))))) AS primera_llamada,
        CASE
            WHEN (o.status = 'won'::text) THEN COALESCE(((o.cf ->> 'UmC8dTOZuUAU5xkYxNLN'::text))::date,
            CASE
                WHEN (NOT o.es_historico) THEN ((o.last_status_change_at AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date
                ELSE NULL::date
            END)
            ELSE NULL::date
        END AS fecha_cierre,
    ((o.cf ->> 'UmC8dTOZuUAU5xkYxNLN'::text) IS NOT NULL) AS fecha_cierre_cargada,
    COALESCE(((o.cf ->> 'cQtlWKYlLm99Xe2r6mHQ'::text))::numeric, (0)::numeric) AS cobrado,
    COALESCE((o.cf ->> 'Tps3Qa5SUKABPs5Nks3f'::text), (o.cf ->> 'Jd2qCnJz54LxGP5HPlCS'::text), (o.cf ->> 'I1YDC7yUCv8z7eTWJQIl'::text)) AS motivo,
    ((o.cf ->> 'cZQznvJEZOmObwid7Lgs'::text))::date AS proximo_seguimiento,
    (o.cf ->> 'vbhiRxCKHaeUT9TUNzqC'::text) AS plan_pago,
    (o.cf ->> 'rhKzKMydHOcBUCjRrW3y'::text) AS metodo_cobro,
    ((o.cf ->> 'n92CtwQu5OqNYk7hwvbs'::text))::numeric AS saldo_pendiente,
    ((o.cf ->> 'b21wY5kT3kByWdbZpXJZ'::text))::date AS proximo_cobro_fecha,
    ((o.cf ->> 'T7WlzpunagSGPlFSklRz'::text))::numeric AS proximo_cobro_monto,
    (o.cf ->> '2lrp6WvUZk1HcWPVLLCa'::text) AS link_grabacion,
    o.es_historico AS historico,
    o.paid AS de_ads,
    o.created_at, o.last_stage_change_at,
    fuente_contacto(o.ccf, o.paid) AS fuente
   FROM ((((base o
     LEFT JOIN appt ON ((appt.contact_id = o.contact_id)))
     LEFT JOIN comercial_team tc ON ((tc.closer_option = (o.cf ->> 'eDFc3YKm41aXOXf7UR8m'::text))))
     LEFT JOIN comercial_team ta ON ((ta.ghl_user_id = o.assigned_to)))
     LEFT JOIN comercial_team tl ON ((tl.ghl_user_id = appt.ultimo_closer_id)));

-- ============================================================================
-- v_com_calls: paid = ca.is_paid
-- ============================================================================
CREATE OR REPLACE VIEW public.v_com_calls AS
 SELECT a.id, a.contact_id,
    ((a.date_added AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date AS fecha_agenda,
    ((a.start_time AT TIME ZONE 'America/Argentina/Buenos_Aires'::text))::date AS fecha_llamada,
    a.start_time,
        CASE WHEN (cx.id IS NOT NULL) THEN 'cancelled'::text ELSE a.status END AS status,
    COALESCE(t.name, o.closer) AS closer,
    COALESCE(o.producto,
        CASE
            WHEN is_jessik(c.custom_fields) THEN 'JessiK'::text
            WHEN is_qualified(c.custom_fields) THEN 'DFY'::text
            ELSE 'Sin definir'::text
        END) AS producto,
    ((a.status = 'showed'::text) OR ((a.status = 'confirmed'::text) AND (cx.id IS NULL) AND (a.start_time < now()) AND COALESCE(o.asistio, false))) AS asistio,
    COALESCE((o.calificacion = 'Calificado'::text), false) AS calificada_closer,
    COALESCE(o.oferta_hecha, false) AS oferta_hecha,
    o.id AS opp_id, o.etapa, o.nombre,
    COALESCE(o.fuente, fuente_contacto(c.custom_fields, ca.is_paid)) AS fuente
   FROM (((((ghl_appointments a
     LEFT JOIN ghl_contacts c ON ((c.id = a.contact_id)))
     LEFT JOIN v_contact_attribution ca ON ((ca.contact_id = a.contact_id)))
     LEFT JOIN v_citas_canceladas_etapa cx ON ((cx.id = a.id)))
     LEFT JOIN comercial_team t ON ((t.ghl_user_id = a.assigned_user_id)))
     LEFT JOIN ( SELECT DISTINCT ON (x.contact_id) x.id, x.contact_id, x.nombre, x.email, x.telefono,
            x.etapa, x.status, x.valor, x.producto, x.closer, x.setter, x.calificacion, x.oferta_hecha,
            x.asistio, x.primera_llamada, x.fecha_cierre, x.fecha_cierre_cargada, x.cobrado, x.motivo,
            x.proximo_seguimiento, x.plan_pago, x.metodo_cobro, x.saldo_pendiente, x.proximo_cobro_fecha,
            x.proximo_cobro_monto, x.link_grabacion, x.historico, x.de_ads, x.created_at,
            x.last_stage_change_at, x.fuente
           FROM v_com_opps x
          ORDER BY x.contact_id, x.created_at DESC) o ON ((o.contact_id = a.contact_id)))
  WHERE ((a.calendar_id = ANY (ARRAY['7SNm0NGnthgEIWCbOf05'::text, 'Q5crAi9OAPOqzrg4cTgU'::text, 'sZdepV5YHrczI8waGvwZ'::text])) AND (NOT a.deleted));

-- ============================================================================
-- report_daily_core (curva diaria del Resumen): agendas Ads por is_paid (no other_account)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.report_daily_core(p_from date, p_to date)
 RETURNS TABLE(d date, spend numeric, agendas bigint, calificadas bigint, asistencias bigint, cierres bigint, cobrado numeric, meta_schedules bigint)
 LANGUAGE sql STABLE SET search_path TO ''
AS $function$
with days as (select generate_series(p_from, p_to, interval '1 day')::date d),
sp as (select i.date d, sum(i.spend) spend, sum(i.meta_schedules) ms from public.meta_insights_daily i where i.date between p_from and p_to group by 1),
ev as (
  select e.d,
    count(distinct e.contact_id) filter (where e.kind='agenda') agendas,
    count(distinct e.contact_id) filter (where e.kind='calificada') calificadas,
    count(distinct e.contact_id) filter (where e.kind='asistencia') asistencias,
    count(distinct e.contact_id) filter (where e.kind='cierre') cierres,
    coalesce(sum(e.amount) filter (where e.kind='cobrado'),0) cobrado
  from public.v_funnel_events e
  join public.v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid
  where e.d between p_from and p_to group by 1
)
select days.d, coalesce(sp.spend,0), coalesce(ev.agendas,0), coalesce(ev.calificadas,0), coalesce(ev.asistencias,0), coalesce(ev.cierres,0), coalesce(ev.cobrado,0), coalesce(sp.ms,0)::bigint
from days left join sp on sp.d = days.d left join ev on ev.d = days.d order by 1;
$function$;

-- ============================================================================
-- reporte_ads_ventana: el conteo de agendas (v_ag) de las últimas 24 h por is_paid (no other_account).
-- (El resto del reporte usa agendas_calificadas() y report_core(), que ya cuentan other_account.)
-- NOTA: este archivo re-crea la función completa cambiando SOLO esa línea; ver migración
-- reporte_ads_ventana_agendas_sin_other_account aplicada el 23-12 (cuerpo idéntico salvo ese AND).
-- ============================================================================
-- (cuerpo completo aplicado por migración; se omite aquí por extensión — el único cambio es:
--   join contact_attribution_for(...) ca on ca.contact_id = ap.contact_id and ca.is_paid
--   [antes: and ca.is_paid and not ca.other_account] en el cálculo de v_ag.)

-- Repoblar snapshots con la fuente corregida:
-- SELECT public.refresh_comercial();
