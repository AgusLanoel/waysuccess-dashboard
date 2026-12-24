-- 23-12-2026 (dueño): mostrar el split "nuevas + reagendas" en las KPIs y la barra de meta,
-- sin cambiar el total (las reagendas siguen contando, solo se separan).
--
-- v_funnel_events: expone columna 'reagenda' (la cita es de un contacto con cita previa).
-- report_core/report_base/report: agregan agendas_reag, calificadas_reag, calificadas_jessik_reag
--   (cuántas de agendas/calificadas son reagendas, por anuncio). Las columnas van al FINAL para no
--   mover las posiciones existentes.
--
-- VERIFICADO día Chile: Dic agendas = nuevas + reagendas (total intacto); calificadas idem; Hoy 19 = 14+5,
--   calificadas 10 = 6+4. (Los absolutos se mueven durante el día; el total nunca cambia por el split.)
--
-- VUELTA ATRÁS: restaurar v_funnel_events sin 'reagenda' y report_core/base/report sin las 3 columnas
--   *_reag (archivo 2026-12-23_agenda_cada_cita_dia_chile.sql).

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
 select n.contact_id, (n.date_added at time zone dash_tz())::date d, 'agenda'::text kind, 1::numeric amount, n.appt_id event_key, n.tiene_previa reagenda
   from nuevas n
 union all
 select n.contact_id, (n.date_added at time zone dash_tz())::date, 'calificada'::text, 1, n.appt_id, n.tiene_previa
   from nuevas n where n.calif and not n.jessik
 union all
 select n.contact_id, (n.date_added at time zone dash_tz())::date, 'calificada_jessik'::text, 1, n.appt_id, n.tiene_previa
   from nuevas n where n.calif and n.jessik
 union all
 select s.contact_id, s.call_date, 'asistencia'::text, 1, s.contact_id, false
   from sheet_calls s where s.estado_llamada ilike 'asisti%' and s.call_date < comercial_corte()
 union all
 select s.contact_id, s.call_date, 'oferta'::text, 1, s.contact_id, false
   from sheet_calls s where s.oferta_hecha and s.call_date < comercial_corte()
 union all
 select k.contact_id, k.fecha_llamada, 'asistencia'::text, 1, k.contact_id, false
   from com_calls_snap k where k.en_vivo and k.asistio
 union all
 select k.contact_id, k.fecha_llamada, 'oferta'::text, 1, k.contact_id, false
   from com_calls_snap k where k.en_vivo and k.oferta_hecha
 union all
 select o.contact_id, o.fecha_cierre, 'cierre'::text, 1, o.contact_id, false
   from com_opps_snap o where o.status = 'won'
 union all
 select o.contact_id, o.fecha_cierre, 'vendido'::text, o.valor, o.contact_id, false
   from com_opps_snap o where o.status = 'won' and o.valor > 0
 union all
 select o.contact_id, o.fecha_cierre, 'cobrado'::text, o.cobrado, o.contact_id, false
   from com_opps_snap o where o.status = 'won' and o.cobrado > 0;

drop function if exists public.report(date,date,text);
drop function if exists public.report_base(date,date,text);
drop function if exists public.report_core(date,date,text);

create function public.report_core(p_from date, p_to date, p_level text default 'ad')
 returns table(entity_id text, entity_name text, parent_name text, status text, thumbnail_url text, preview_url text, page_id text, spend numeric, impressions bigint, clicks bigint, link_clicks bigint, landing_page_views bigint, meta_schedules bigint, agendas bigint, calificadas bigint, calificadas_jessik bigint, asistencias bigint, ofertas bigint, cierres bigint, vendido numeric, cobrado numeric, agendas_reag bigint, calificadas_reag bigint, calificadas_jessik_reag bigint)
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
    coalesce(sum(r.amount) filter (where r.kind = 'cobrado'), 0) cobrado,
    count(distinct r.event_key) filter (where r.kind = 'agenda' and r.reagenda) agendas_reag,
    count(distinct r.event_key) filter (where r.kind = 'calificada' and r.reagenda) calificadas_reag,
    count(distinct r.event_key) filter (where r.kind = 'calificada_jessik' and r.reagenda) calificadas_jessik_reag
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
  coalesce(ev.vendido, 0), coalesce(ev.cobrado, 0),
  coalesce(ev.agendas_reag, 0), coalesce(ev.calificadas_reag, 0), coalesce(ev.calificadas_jessik_reag, 0)
from ids
left join ent on ent.id = ids.id
left join sp on sp.id = ids.id
left join ev on ev.id = ids.id
order by coalesce(sp.spend, 0) desc, coalesce(ev.agendas, 0) desc;
$function$;

create function public.report_base(p_from date, p_to date, p_level text default 'ad')
 returns table(entity_id text, entity_name text, parent_name text, status text, thumbnail_url text, preview_url text, page_id text, spend numeric, impressions bigint, clicks bigint, link_clicks bigint, landing_page_views bigint, meta_schedules bigint, agendas bigint, calificadas bigint, calificadas_jessik bigint, asistencias bigint, ofertas bigint, cierres bigint, vendido numeric, cobrado numeric, agendas_reag bigint, calificadas_reag bigint, calificadas_jessik_reag bigint)
 language sql stable security definer set search_path to 'public'
as $function$
  select * from report_core(greatest(p_from, dashboard_desde()), p_to, p_level) where is_owner();
$function$;

create function public.report(p_from date, p_to date, p_level text default 'ad')
 returns table(entity_id text, entity_name text, parent_name text, status text, thumbnail_url text, preview_url text, page_id text, spend numeric, impressions bigint, clicks bigint, link_clicks bigint, landing_page_views bigint, meta_schedules bigint, agendas bigint, calificadas bigint, calificadas_jessik bigint, asistencias bigint, ofertas bigint, cierres bigint, vendido numeric, cobrado numeric, agendas_reag bigint, calificadas_reag bigint, calificadas_jessik_reag bigint)
 language sql stable security definer set search_path to 'public'
as $function$ select * from public.report_base(p_from, p_to, p_level) where public.vista_total() $function$;

grant execute on function public.report(date,date,text) to authenticated;
grant execute on function public.report_base(date,date,text) to authenticated;
