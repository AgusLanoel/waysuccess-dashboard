-- 23-12-2026 (DECISIÓN DIRECTA DEL DUEÑO, Ale, en sesión) — dos cambios al dashboard:
--
-- (1) TIMEZONE: el corte de día de las métricas de agendas/calificadas pasa a America/Santiago (Chile),
--     no LA. Helper central public.dash_tz(). (El gasto de Meta sigue en la tz de su cuenta para el costo.)
--
-- (2) DEFINICIÓN DE AGENDA (reemplaza la regla del 13-11 "1ª cita por persona sin reagenda <30d"):
--     - Agenda = CADA cita NUEVA creada (date_added) — NO deduplicar por persona.
--     - Reagenda del propio lead (cita nueva de un contacto con cita previa) SÍ cuenta y se MARCA (reagenda=true,
--       badge en el dashboard).
--     - NO cuenta: la movida de horario del closer (no crea cita nueva; queda en ghl_appointment_history),
--       ni la "2da Llamada Agenda" del closer (cita nueva de seguimiento: tiene_previa AND etapa 2da).
--     Señal sin created_by: agenda = cita nueva (día Chile) EXCEPTO (tiene cita previa Y opp en etapa
--     "2da Llamada Agenda"). event_key = id de la cita → se cuenta por cita.
--
-- VERIFICADO 23-12 (día Chile): report=brutas=_rep_rango=19 agendas (5 reagendas), calificadas 10 (4 reag);
--   día 22: 23 / 12. Impacto: Dic 1-23 348->422 ag / 149->194 cal; 30d 435->534 / 193->244; 60d 790->993 / 343->448.
--   NOTA Hecto Solis: tiene 2 citas hoy; su 1ª (etapa ya avanzó a 2da) CUENTA, su 2ª (2da llamada del closer) NO.
--
-- VUELTA ATRÁS: restaurar v_funnel_events (regla reagenda<30d, día LA, sin event_key), report_core/report_daily_core/
--   _rep_rango (dedup por persona, distinct contact_id) y agendas_brutas/agendas_calificadas_base (día LA, 1ª por persona)
--   de los archivos previos (2026-12-23_ads_vs_organico_por_utm_raiz.sql y anteriores). dash_tz() puede quedar.

create or replace function public.dash_tz() returns text language sql immutable set search_path to '' as $$ select 'America/Santiago'::text $$;

-- ---------------------------------------------------------------------------
-- v_funnel_events: agenda/calificada = cada cita nueva (día Chile), sin dedup, excluye 2da-llamada del closer.
-- event_key = id de la cita (agenda/calificada) o contact_id (resto).
-- ---------------------------------------------------------------------------
create or replace view public.v_funnel_events as
 with ap as (
   select a.id appt_id, a.contact_id, a.date_added, c.custom_fields cf,
     is_jessik(c.custom_fields) jessik,
     (is_10k_plus(c.custom_fields) and not ecommerce_bajo_50k(c.custom_fields, a.date_added)) calif,
     exists(select 1 from ghl_appointments b where b.contact_id=a.contact_id and not b.deleted and b.date_added < a.date_added) tiene_previa,
     exists(select 1 from ghl_opportunities o where o.contact_id=a.contact_id and o.pipeline_id='kW8pBFCaVVZJ1pw9okvh' and o.stage_name='2da Llamada Agenda') es_2da
   from ghl_appointments a join ghl_contacts c on c.id = a.contact_id
   where not a.deleted
 ), nuevas as (
   select * from ap where not (tiene_previa and es_2da)
 )
 select n.contact_id, (n.date_added at time zone dash_tz())::date d, 'agenda'::text kind, 1::numeric amount, n.appt_id event_key
   from nuevas n
 union all
 select n.contact_id, (n.date_added at time zone dash_tz())::date, 'calificada'::text, 1, n.appt_id
   from nuevas n where n.calif and not n.jessik
 union all
 select n.contact_id, (n.date_added at time zone dash_tz())::date, 'calificada_jessik'::text, 1, n.appt_id
   from nuevas n where n.calif and n.jessik
 union all
 select s.contact_id, s.call_date, 'asistencia'::text, 1, s.contact_id
   from sheet_calls s where s.estado_llamada ilike 'asisti%' and s.call_date < comercial_corte()
 union all
 select s.contact_id, s.call_date, 'oferta'::text, 1, s.contact_id
   from sheet_calls s where s.oferta_hecha and s.call_date < comercial_corte()
 union all
 select k.contact_id, k.fecha_llamada, 'asistencia'::text, 1, k.contact_id
   from com_calls_snap k where k.en_vivo and k.asistio
 union all
 select k.contact_id, k.fecha_llamada, 'oferta'::text, 1, k.contact_id
   from com_calls_snap k where k.en_vivo and k.oferta_hecha
 union all
 select o.contact_id, o.fecha_cierre, 'cierre'::text, 1, o.contact_id
   from com_opps_snap o where o.status = 'won'
 union all
 select o.contact_id, o.fecha_cierre, 'vendido'::text, o.valor, o.contact_id
   from com_opps_snap o where o.status = 'won' and o.valor > 0
 union all
 select o.contact_id, o.fecha_cierre, 'cobrado'::text, o.cobrado, o.contact_id
   from com_opps_snap o where o.status = 'won' and o.cobrado > 0;

-- ---------------------------------------------------------------------------
-- report_core: agenda/calificada por CITA (count distinct event_key); asistencia/oferta/cierre siguen por persona.
-- ---------------------------------------------------------------------------
create or replace function public.report_core(p_from date, p_to date, p_level text default 'ad')
 returns table(entity_id text, entity_name text, parent_name text, status text, thumbnail_url text, preview_url text, page_id text, spend numeric, impressions bigint, clicks bigint, link_clicks bigint, landing_page_views bigint, meta_schedules bigint, agendas bigint, calificadas bigint, calificadas_jessik bigint, asistencias bigint, ofertas bigint, cierres bigint, vendido numeric, cobrado numeric)
 language sql stable set search_path to ''
as $function$
with ent as (
  select
    case p_level when 'campaign' then a.campaign_id when 'adset' then a.adset_id else a.ad_id end as id,
    max(case p_level when 'campaign' then a.campaign_name when 'adset' then a.adset_name else a.ad_name end) as name,
    max(case p_level when 'campaign' then null when 'adset' then a.campaign_name else a.adset_name end) as parent,
    case when bool_or(a.effective_status = 'ACTIVE') then 'ACTIVE' else max(a.effective_status) end as status,
    max(case when p_level = 'ad' then a.thumbnail_url end) as thumb,
    max(case when p_level = 'ad' then a.preview_url end) as preview,
    max(a.page_id) as page
  from public.meta_ads a group by 1
  union all
  select '__adset_' || a.adset_id, 'Sin anuncio identificado', max(a.adset_name), null, null, null, null
  from public.meta_ads a where p_level = 'ad' group by a.adset_id
),
sp as (
  select case p_level when 'campaign' then i.campaign_id when 'adset' then i.adset_id else i.ad_id end as id,
    sum(i.spend) spend, sum(i.impressions) impressions, sum(i.clicks) clicks, sum(i.link_clicks) link_clicks,
    sum(i.landing_page_views) lpv, sum(i.meta_schedules) ms
  from public.meta_insights_daily i where i.date between p_from and p_to group by 1
),
raw as (
  select e.*, coalesce(vp.person_id, e.contact_id) person_id,
    case p_level when 'campaign' then ca.campaign_id when 'adset' then ca.adset_id
                else coalesce(ca.ad_id, '__adset_' || ca.adset_id) end as rid
  from public.v_funnel_events e
  join public.v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid
  left join public.v_contact_person vp on vp.contact_id = e.contact_id
  where e.d between p_from and p_to
),
ded as (
  select r.*,
    case when r.kind in ('agenda','calificada','calificada_jessik') then 1
         else row_number() over (partition by r.person_id, r.kind order by r.d, r.contact_id) end n
  from raw r
),
ev as (
  select case when r.rid is null then '__sin_id'
              when not exists (select 1 from ent where ent.id = r.rid) then '__otra_cuenta'
              else r.rid end as id,
    count(distinct r.event_key) filter (where r.kind = 'agenda') agendas,
    count(distinct r.event_key) filter (where r.kind = 'calificada') calificadas,
    count(distinct r.event_key) filter (where r.kind = 'calificada_jessik') calificadas_jessik,
    count(*) filter (where r.kind = 'asistencia' and r.n = 1) asistencias,
    count(*) filter (where r.kind = 'oferta' and r.n = 1) ofertas,
    count(*) filter (where r.kind = 'cierre' and r.n = 1) cierres,
    coalesce(sum(r.amount) filter (where r.kind = 'vendido'), 0) vendido,
    coalesce(sum(r.amount) filter (where r.kind = 'cobrado'), 0) cobrado
  from ded r group by 1
),
ids as (select id from sp union select id from ev)
select
  ids.id,
  case when ids.id = '__sin_id' then 'Anuncios sin ID en la URL'
       when ids.id = '__otra_cuenta' then 'Anuncios de otra cuenta (cerrada)'
       else coalesce(ent.name, 'ID ' || ids.id) end,
  ent.parent, ent.status, ent.thumb, ent.preview, ent.page,
  coalesce(sp.spend, 0), coalesce(sp.impressions, 0)::bigint, coalesce(sp.clicks, 0)::bigint, coalesce(sp.link_clicks, 0)::bigint,
  coalesce(sp.lpv, 0)::bigint, coalesce(sp.ms, 0)::bigint,
  coalesce(ev.agendas, 0), coalesce(ev.calificadas, 0), coalesce(ev.calificadas_jessik, 0), coalesce(ev.asistencias, 0), coalesce(ev.ofertas, 0), coalesce(ev.cierres, 0),
  coalesce(ev.vendido, 0), coalesce(ev.cobrado, 0)
from ids
left join ent on ent.id = ids.id
left join sp on sp.id = ids.id
left join ev on ev.id = ids.id
order by coalesce(sp.spend, 0) desc, coalesce(ev.agendas, 0) desc;
$function$;

-- ---------------------------------------------------------------------------
-- report_daily_core (curva diaria Resumen) y _rep_rango (tile Resumen): agenda/calificada por event_key.
-- ---------------------------------------------------------------------------
create or replace function public.report_daily_core(p_from date, p_to date)
 returns table(d date, spend numeric, agendas bigint, calificadas bigint, asistencias bigint, cierres bigint, cobrado numeric, meta_schedules bigint)
 language sql stable set search_path to ''
as $function$
with days as (select generate_series(p_from, p_to, interval '1 day')::date d),
sp as (select i.date d, sum(i.spend) spend, sum(i.meta_schedules) ms from public.meta_insights_daily i where i.date between p_from and p_to group by 1),
ev as (
  select e.d,
    count(distinct e.event_key) filter (where e.kind='agenda') agendas,
    count(distinct e.event_key) filter (where e.kind='calificada') calificadas,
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

create or replace function public._rep_rango(p_from date, p_to date)
 returns table(spend numeric, clicks bigint, lpv bigint, ag bigint, cal bigint, asis bigint, cie bigint, vend numeric, cob numeric, jes bigint)
 language sql stable set search_path to ''
as $function$
  select
    (select coalesce(sum(i.spend), 0) from public.meta_insights_daily i where i.date between p_from and p_to),
    (select coalesce(sum(i.link_clicks), 0)::bigint from public.meta_insights_daily i where i.date between p_from and p_to),
    (select coalesce(sum(i.landing_page_views), 0)::bigint from public.meta_insights_daily i where i.date between p_from and p_to),
    count(distinct e.event_key) filter (where e.kind = 'agenda'),
    count(distinct e.event_key) filter (where e.kind = 'calificada'),
    count(distinct e.contact_id) filter (where e.kind = 'asistencia'),
    count(distinct e.contact_id) filter (where e.kind = 'cierre'),
    coalesce(sum(e.amount) filter (where e.kind = 'vendido'), 0),
    coalesce(sum(e.amount) filter (where e.kind = 'cobrado'), 0),
    count(distinct e.event_key) filter (where e.kind = 'calificada_jessik')
  from public.v_funnel_events e
  join public.v_contact_attribution ca on ca.contact_id = e.contact_id and ca.is_paid
  where e.d between p_from and p_to
$function$;

-- ---------------------------------------------------------------------------
-- Lista "Agendas brutas": cada cita nueva (día Chile), columna reagenda, excluye 2da-llamada del closer.
-- ---------------------------------------------------------------------------
drop function if exists public.agendas_brutas(date, date);
create function public.agendas_brutas(p_from date, p_to date)
returns table(
  contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, motivo text,
  reagenda boolean,
  nombre text, email text, phone text, nicho text, ingresos text,
  utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text
)
language sql stable security definer set search_path to ''
as $$
  with todas as (
    select a.id appt_id, a.contact_id, a.date_added, a.start_time, a.status, c.custom_fields cf,
           exists(select 1 from public.ghl_appointments b where b.contact_id=a.contact_id and not b.deleted and b.date_added < a.date_added) tiene_previa,
           exists(select 1 from public.ghl_opportunities o where o.contact_id=a.contact_id and o.pipeline_id='kW8pBFCaVVZJ1pw9okvh' and o.stage_name='2da Llamada Agenda') es_2da
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted
  ),
  sel as (
    select * from todas q
    where (q.date_added at time zone public.dash_tz())::date between p_from and p_to
      and not (q.tiene_previa and q.es_2da)
  ),
  att as (select * from public.contact_attribution_for((select array_agg(contact_id) from sel)))
  select q.contact_id, q.date_added, q.start_time,
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         case
           when not public.is_10k_plus(q.cf) then 'No calificada'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'No calificada'
           when public.is_jessik(q.cf) then 'JessiK'
           else 'DFY'
         end,
         case
           when not public.is_10k_plus(q.cf) then 'Ingreso menor al mínimo'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'Nicho descalificado <$50k (ecommerce/real estate/ninguno)'
           else 'Calificada'
         end,
         q.tiene_previa,
         nullif(c.full_name, ''),
         coalesce(nullif(c.email, ''), c.email_norm),
         coalesce(nullif(c.phone, ''), c.phone_norm),
         q.cf->>'Zx82M03hxVfg98NtIvGD',
         public.income_answer(q.cf),
         coalesce(q.cf->>'TUupa8XeUMM7aVqdHq5Q', q.cf->>'FX69'),
         q.cf->>'iAlLHCOaqMARdN2Qae9R',
         coalesce(q.cf->>'q2QBhRbgfq64l9PfLCEZ', ca.utm_campaign),
         coalesce(q.cf->>'OVAkHPPCuyxnRql6wKr1', ca.utm_content),
         nullif(c.timezone, '')
  from sel q
  join public.ghl_contacts c on c.id = q.contact_id
  join att ca on ca.contact_id = q.contact_id and ca.is_paid
  where public.is_owner()
    and not public.es_organico_utm(c.custom_fields)
  order by q.date_added desc;
$$;
revoke all on function public.agendas_brutas(date, date) from public, anon;
grant execute on function public.agendas_brutas(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Lista "Agendas calificadas": cada cita nueva calificada (día Chile), columna reagenda, excluye 2da-llamada.
-- ---------------------------------------------------------------------------
drop function if exists public.agendas_calificadas_base(date, date);
create function public.agendas_calificadas_base(p_from date, p_to date)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, reagenda boolean, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text)
 language sql stable security definer set search_path to ''
as $function$
  with cal as (
    select a.id appt_id, a.contact_id, a.date_added, a.start_time, a.status, c.custom_fields cf,
           exists(select 1 from public.ghl_appointments b where b.contact_id=a.contact_id and not b.deleted and b.date_added < a.date_added) tiene_previa,
           exists(select 1 from public.ghl_opportunities o where o.contact_id=a.contact_id and o.pipeline_id='kW8pBFCaVVZJ1pw9okvh' and o.stage_name='2da Llamada Agenda') es_2da
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted and public.is_10k_plus(c.custom_fields) and not public.ecommerce_bajo_50k(c.custom_fields, a.date_added)
  ),
  sel as (
    select * from cal q
    where (q.date_added at time zone public.dash_tz())::date between greatest(p_from, public.dashboard_desde()) and p_to
      and not (q.tiene_previa and q.es_2da)
  ),
  att as (select * from public.contact_attribution_for((select array_agg(contact_id) from sel)))
  select q.contact_id, q.date_added, q.start_time,
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         case when public.is_jessik(q.cf) then 'JessiK' else 'DFY' end,
         q.tiene_previa,
         nullif(c.full_name, ''),
         coalesce(nullif(c.email, ''), c.email_norm),
         coalesce(nullif(c.phone, ''), c.phone_norm),
         q.cf->>'Zx82M03hxVfg98NtIvGD',
         public.income_answer(q.cf),
         coalesce(q.cf->>'TUupa8XeUMM7aVqdHq5Q', q.cf->>'FX69'),
         q.cf->>'iAlLHCOaqMARdN2Qae9R',
         coalesce(q.cf->>'q2QBhRbgfq64l9PfLCEZ', ca.utm_campaign),
         coalesce(q.cf->>'OVAkHPPCuyxnRql6wKr1', ca.utm_content),
         nullif(c.timezone, '')
  from sel q
  join public.ghl_contacts c on c.id = q.contact_id
  join att ca on ca.contact_id = q.contact_id and ca.is_paid
  where public.is_owner()
    and not public.es_organico_utm(c.custom_fields)
  order by q.date_added desc;
$function$;

drop function if exists public.agendas_calificadas(date, date);
create function public.agendas_calificadas(p_from date, p_to date)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, reagenda boolean, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text)
 language sql stable security definer set search_path to 'public'
as $function$ select * from public.agendas_calificadas_base(p_from, p_to) where public.vista_total() $function$;
revoke all on function public.agendas_calificadas(date, date) from public, anon;
grant execute on function public.agendas_calificadas(date, date) to authenticated;
