-- 23-12-2026 BUGFIX (dueño: "por qué salen ads en orgánico"): la pestaña Orgánico contaba
-- agendas/asistencias/ventas de ADS como si fueran orgánicas, y los mismos contactos aparecían
-- a la vez en la pestaña Ads → DOBLE CONTEO.
--
-- PRUEBA (hoy 23-12): el tab Orgánico daba 6 "agendas orgánicas" (Javier Velasco, Alain Fernandez,
-- Hecto Solis, Junior, Carlos Serrano, Hjalmar Mejia) con es_organico_utm=FALSE, utm_medium=cpc y
-- ad_id real (120247836934730080, OD04-AD01-H3). 4 de ellas también estaban en Ads (calificadas+brutas).
--
-- CAUSA: el snapshot com_agendas_snap guardó fuente='Orgánico' para esos ads, porque fuente_contacto()
-- recibe (is_paid AND NOT other_account): como el anuncio del lead todavía NO está en meta_ads (lo
-- lanzaron hoy → other_account=true), queda como "no pago" y cae en Orgánico. Las funciones del tab
-- Orgánico (org_base_base = KPI; agendas_organicas_base = lista) confiaban en ese fuente='Orgánico'
-- sin chequear los UTMs.
--
-- FIX (decide por UTMs, que es la regla del dueño — feedback-dashboard-sin-organico): el evento
-- orgánico (agenda/asistencia/venta) y la lista exigen es_organico_utm(custom_fields)=true. Así un
-- contacto no puede estar a la vez en Ads y en Orgánico, e inmune a la latencia del sync de Meta.
--
-- VERIFICADO 23-12: Orgánico hoy 0 agendas / lista 0 / 0 doble conteo; Ads intacto (KPI 10/4, listas 10/4,
--   los 4 ex-doble siguen en Ads). Impacto histórico (agendas orgánicas reales tras el fix):
--   30d 22→14, 60d 32→23; asistencias orgánicas 30d 11→8, 60d 20→16; ventas orgánicas sin cambio (0 ads).
--
-- VUELTA ATRÁS: re-aplicar las definiciones previas de org_base_base (en
--   supabase/sql/2026-12-07_agendas_organicas_primer_ultimo_toque.sql y la rama org de nov) y de
--   agendas_organicas_base, que no tienen el filtro es_organico_utm.

-- ============================================================================
-- 1) KPI del tab Orgánico: org_base_base — agenda/asistencia/venta solo si el contacto es orgánico por UTM
-- ============================================================================
CREATE OR REPLACE FUNCTION public.org_base_base(desde date, hasta date)
 RETURNS TABLE(contact_id text, creado timestamp with time zone, nombre text, email text, telefono text, pieza_primera text, pieza_ultima text, slug text, medio text, facturacion text, en_cohorte boolean, agendo boolean, asistio boolean, califica boolean, ventas integer, cobrado numeric, pieza_original text, recuperado boolean, confianza text, toque_previo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with
  c as (select g.id, dash_persona(g.email_norm, g.phone_norm, g.id) p from ghl_contacts g),
  ag as (
    select distinct on (coalesce(c.p, a.contact_id)) coalesce(c.p, a.contact_id) p, a.contact_id, a.fecha_agenda, a.fuente
    from com_agendas_snap a left join c on c.id = a.contact_id
    order by coalesce(c.p, a.contact_id), a.fecha_agenda),
  ll as (
    select coalesce(c.p, k.contact_id) p, k.* from com_calls_snap k left join c on c.id = k.contact_id
    where k.status not in ('cancelled', 'invalid')),
  ld as (
    select p, (array_agg(fuente order by coalesce(inicio, fecha_llamada::timestamptz)))[1] fuente,
      (array_agg(ll.contact_id order by coalesce(inicio, fecha_llamada::timestamptz)))[1] contact_id,
      min(fecha_llamada) filter (where ll.asistio) primera_asist,
      bool_or(ll.asistio and calificada_closer) asist_calif
    from ll group by p),
  op as (
    select coalesce(c.p, dash_persona(o.email, o.telefono, o.contact_id)) p, max(o.contact_id) contact_id, count(*)::int n,
      sum(case when o.valor > 0 and o.cobrado > o.valor then 0 else coalesce(o.cobrado, 0) end) cob
    from com_opps_snap o left join c on c.id = o.contact_id
    where o.status = 'won' and o.fecha_cierre >= '2026-10-01' and o.fecha_cierre between desde and hasta and o.fuente = 'Orgánico'
    group by 1),
  ev as (
    select p, max(cid) cid, bool_or(t = 'ag') agendo, bool_or(t = 'as') asistio, bool_or(t = 'as' and cal) califica,
      coalesce(sum(n), 0)::int ventas, coalesce(sum(cob), 0) cobrado
    from (
      -- 23-12: la agenda/asistencia/venta cuenta como orgánica solo si el contacto es orgánico por UTM
      select ag.p, ag.contact_id cid, 'ag' t, false cal, null::int n, null::numeric cob
        from ag join ghl_contacts g on g.id = ag.contact_id
        where ag.fecha_agenda between desde and hasta and ag.fuente = 'Orgánico' and es_organico_utm(g.custom_fields)
      union all
      select ld.p, ld.contact_id, 'as', coalesce(ld.asist_calif, false), null, null
        from ld join ghl_contacts g on g.id = ld.contact_id
        where ld.primera_asist between desde and hasta and ld.fuente = 'Orgánico' and es_organico_utm(g.custom_fields)
      union all
      select op.p, op.contact_id, 'op', false, op.n, op.cob
        from op join ghl_contacts g on g.id = op.contact_id
        where es_organico_utm(g.custom_fields)
    ) x group by p),
  co as (
    select distinct on (dash_persona(v.email_norm, null, v.contact_id)) dash_persona(v.email_norm, null, v.contact_id) p0, v.*
    from org_v_contactos v
    where (v.date_added at time zone 'America/Los_Angeles')::date between desde and hasta
    order by dash_persona(v.email_norm, null, v.contact_id), v.date_added),
  co2 as (select coalesce(c.p, co.p0) p, co.* from co left join c on c.id = co.contact_id),
  u as (
    select coalesce(co2.p, ev.p) p, coalesce(co2.contact_id, ev.cid) cid, co2.contact_id is not null en_cohorte, co2.contact_id co_id,
      coalesce(ev.agendo, false) agendo, coalesce(ev.asistio, false) asistio, coalesce(ev.califica, false) califica,
      coalesce(ev.ventas, 0) ventas, coalesce(ev.cobrado, 0) cobrado
    from co2 full join ev on ev.p = co2.p),
  f as (
    select u.*, co2.date_added, co2.full_name, co2.email co_email, co2.phone, co2.slug co_slug, co2.medio co_medio, co2.facturacion co_fact,
      g.date_added g_date, g.full_name g_name, g.email g_email, g.phone g_phone, g.custom_fields cf,
      coalesce(co2.pieza_primera, nullif(g.first_utm_content, ''), nullif(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', ''), 'sin-pieza') p1,
      coalesce(co2.pieza_ultima, nullif(g.last_utm_content, ''), nullif(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', ''), 'sin-pieza') p2
    from u left join co2 on co2.contact_id = u.co_id left join ghl_contacts g on g.id = u.cid)
  select f.cid,
    coalesce(f.date_added, f.g_date), coalesce(f.full_name, f.g_name), coalesce(f.co_email, f.g_email), coalesce(f.phone, f.g_phone),
    coalesce(rc.pieza_id, f.p1),
    case when rc.pieza_id is not null and f.p2 = rc.pieza_original then rc.pieza_id else f.p2 end,
    coalesce(f.co_slug, nullif(f.cf ->> 'UBBOVwiLanwMp4odGPmT', '')),
    coalesce(f.co_medio, lower(coalesce(f.cf ->> 'iAlLHCOaqMARdN2Qae9R', ''))),
    coalesce(f.co_fact, f.cf ->> 'KO4UpKfZCa61A1MN4qg8', f.cf ->> '3rpSwnn007zZp1yFwwj7'),
    f.en_cohorte, f.agendo, f.asistio, f.califica, f.ventas, f.cobrado,
    f.p1, rc.pieza_id is not null, rc.confianza, rt.pieza_id
  from f
    left join org_atribucion_recuperada rc on rc.contact_id = f.cid and rc.tipo = 'credito'
    left join org_atribucion_recuperada rt on rt.contact_id = f.cid and rt.tipo = 'toque_previo'
  where is_owner()
$function$;

-- ============================================================================
-- 2) Lista del tab Orgánico: agendas_organicas_base — solo agendas orgánicas por UTM
-- ============================================================================
CREATE OR REPLACE FUNCTION public.agendas_organicas_base(p_from date, p_to date, p_todas boolean DEFAULT false)
 RETURNS TABLE(contact_id text, agendada_at timestamp with time zone, llamada_at timestamp with time zone, estado text, tipo text, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text, pieza text, ref text, landing text, pieza_ultima text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with
  c as materialized (select g.id, dash_persona(g.email_norm, g.phone_norm, g.id) p from ghl_contacts g),
  cal as (
    select distinct on (coalesce(c.p, a.contact_id)) coalesce(c.p, a.contact_id) p, a.contact_id, a.fecha_agenda, a.fuente, a.producto
    from com_agendas_snap a left join c on c.id = a.contact_id
    order by coalesce(c.p, a.contact_id), a.fecha_agenda),
  sel_cal as (select p, contact_id, producto tipo from cal where fecha_agenda between p_from and p_to and fuente = 'Orgánico'),
  tod as (
    select distinct on (c.p) c.p, a.contact_id, a.date_added
    from ghl_appointments a join c on c.id = a.contact_id
    where p_todas and not a.deleted and a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ'])
      and a.date_added >= comercial_corte() and a.status not in ('cancelled', 'invalid')
      and a.id not in (select id from v_citas_canceladas_etapa)
    order by c.p, a.date_added),
  tod2 as (
    select t.* from tod t
    where (t.date_added at time zone 'America/Argentina/Buenos_Aires')::date between p_from and p_to
      and not exists (select 1 from cal where cal.p = t.p)),
  att as (select * from contact_attribution_for((select array_agg(contact_id) from tod2))),
  sel_tod as (
    select t.p, t.contact_id, 'No calificada'::text tipo
    from tod2 t join ghl_contacts g on g.id = t.contact_id left join att on att.contact_id = t.contact_id
    where fuente_contacto(g.custom_fields, (att.is_paid and not att.other_account)) = 'Orgánico'),
  sel as (select * from sel_cal union all select * from sel_tod),
  b as (select c.p, nullif(bb.pieza_primera, 'sin-pieza') pp, nullif(bb.pieza_ultima, 'sin-pieza') pu
        from org_base_base(p_from, p_to) bb join c on c.id = bb.contact_id),
  r as (
    select s.contact_id, ap.date_added, ap.start_time,
      case when ap.id in (select id from v_citas_canceladas_etapa) then 'cancelled' else ap.status end estado,
      s.tipo,
      nullif(g.full_name, '') nombre, coalesce(nullif(g.email, ''), g.email_norm) email, coalesce(nullif(g.phone, ''), g.phone_norm) phone,
      g.custom_fields ->> 'Zx82M03hxVfg98NtIvGD' nicho, income_answer(g.custom_fields) ingresos,
      coalesce(g.custom_fields ->> 'TUupa8XeUMM7aVqdHq5Q', g.custom_fields ->> 'FX69') utm_source,
      g.custom_fields ->> 'iAlLHCOaqMARdN2Qae9R' utm_medium,
      coalesce(g.custom_fields ->> 'q2QBhRbgfq64l9PfLCEZ', nullif(g.last_utm_campaign, ''), nullif(g.first_utm_campaign, '')) utm_campaign,
      coalesce(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', nullif(g.last_utm_content, ''), nullif(g.first_utm_content, '')) utm_content,
      nullif(g.timezone, '') timezone,
      coalesce((select b.pp from b where b.p = s.p and b.pp is not null limit 1),
               (select rc.pieza_id from org_atribucion_recuperada rc where rc.contact_id = s.contact_id and rc.tipo = 'credito' limit 1),
               nullif(g.first_utm_content, ''), nullif(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', ''),
               org_origen(g.custom_fields ->> 'iAlLHCOaqMARdN2Qae9R', g.custom_fields ->> 'TUupa8XeUMM7aVqdHq5Q')) pieza,
      coalesce(url_param(g.first_url, 'ref'), url_param(g.last_url, 'ref')) ref,
      coalesce(url_param(g.first_url, 'landing'), url_param(g.last_url, 'landing')) landing,
      coalesce(nullif(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', ''), nullif(g.last_utm_content, ''),
               (select b.pu from b where b.p = s.p and b.pu is not null limit 1)) pieza_ultima
    from sel s
    join ghl_contacts g on g.id = s.contact_id
    left join lateral (
      select a.id, a.date_added, a.start_time, a.status from ghl_appointments a
      where a.contact_id = s.contact_id and not a.deleted
      order by (a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ', 'aLqJG1EY9LmXyuWh6lJE', 'l6nDyuqheYOmLWu813Ez'])) desc,
               (a.date_added at time zone 'America/Argentina/Buenos_Aires')::date between p_from and p_to desc, a.date_added
      limit 1) ap on true
    where is_owner()
      and es_organico_utm(g.custom_fields))   -- 23-12: solo orgánico real por UTM (no ads)
  select r.contact_id, r.date_added, r.start_time, r.estado, r.tipo, r.nombre, r.email, r.phone, r.nicho, r.ingresos,
         r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, r.timezone, r.pieza, r.ref, r.landing,
         coalesce(r.pieza_ultima, r.pieza)
  from r
  order by r.date_added desc nulls last;
$function$;
