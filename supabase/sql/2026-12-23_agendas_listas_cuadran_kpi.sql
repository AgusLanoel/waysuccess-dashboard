-- 23-12-2026 BUGFIX (dueño: "dashboard roto"): las listas de abajo de la pestaña Ads
-- no cuadraban con las KPIs de arriba. Hoy KPI Agendas=10 / Calificadas=4, pero las listas
-- mostraban Brutas=2 / Calificadas=0.
--
-- CAUSA RAÍZ: las 10 agendas de hoy vienen de anuncios lanzados HOY cuyo ad_id/adset/campaña
-- todavía NO está en meta_ads (el sync de Meta aún no los trajo). contact_attribution_for()
-- marca esos contactos como other_account=true (ad desconocido + sin adset/campaña conocida).
--   - El KPI (report_core → v_funnel_events) SÍ los cuenta: los agrupa en la fila "__otra_cuenta"
--     pero el total del front suma todas las filas → Agendas 10 / Calificadas 4.
--   - Las listas (agendas_calificadas_base, agendas_brutas) los DESCARTABAN con
--     "and not ca.other_account" → 0 / 2.
--
-- FIX:
--  1) Quitar "and not ca.other_account" de ambas listas (se cuentan igual que el KPI; basta is_paid).
--     No afecta orgánico (sigue el filtro es_organico_utm) ni mezcla con Ads.
--  2) agendas_brutas: aplicar la MISMA definición de "agenda" que el KPI (v_funnel_events):
--     primera cita del contacto, sin reagenda dentro de 30 días. Antes contaba cada cita (reagendas
--     incluidas) y las marcaba "No calificada / Reagenda", inflando el total por encima del KPI.
--     Así brutas = agendas del KPI (hoy 10) y calificadas = KPI (hoy 4).
--
-- VERIFICADO 23-12: report_core total = 10 agendas / 4 calif; agendas_brutas = 10 (4 calif, 6 no) ;
--   agendas_calificadas = 4. Cuadran.
--
-- VUELTA ATRÁS: re-aplicar supabase/sql/2026-11-23_ecommerce_menos_50k.sql (calificadas_base) y
--   supabase/sql/2026-12-21_agendas_brutas_lista.sql (brutas), que traen de vuelta "and not ca.other_account".

-- 1) Lista "Agendas calificadas" (cuerpo; el wrapper agendas_calificadas() exige vista_total()).
create or replace function public.agendas_calificadas_base(p_from date, p_to date)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text)
 language sql stable security definer set search_path to ''
as $function$
  -- 01-11 (2): contact_attribution_for(ids) en vez de la vista completa (la vista tardaba ~8 s → timeout)
  -- 09-11: una fila por PERSONA dentro del período (v_contact_person). Si vuelve en otro período, cuenta (lead recuperado).
  -- 23-11: ecommerce con menos de $50k/mes no cuenta (public.ecommerce_bajo_50k).
  -- 23-12: se cuentan también anuncios aún no sincronizados (other_account), igual que el KPI.
  with calif as (
    select a.id appt_id, a.contact_id, a.date_added, a.start_time, a.status, c.custom_fields cf,
           row_number() over (partition by a.contact_id order by a.date_added) n
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted and public.is_10k_plus(c.custom_fields) and not public.ecommerce_bajo_50k(c.custom_fields, a.date_added)
  ),
  sel0 as (
    select q.*, row_number() over (partition by coalesce(vp.person_id, q.contact_id) order by q.date_added, q.contact_id) np
    from calif q left join public.v_contact_person vp on vp.contact_id = q.contact_id
    where q.n = 1 and (q.date_added at time zone 'America/Los_Angeles')::date between greatest(p_from, public.dashboard_desde()) and p_to
  ),
  sel as (select * from sel0 where np = 1),
  att as (select * from public.contact_attribution_for((select array_agg(contact_id) from sel)))
  select q.contact_id, q.date_added, q.start_time,
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         case when public.is_jessik(q.cf) then 'JessiK' else 'DFY' end,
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

-- 2) Lista "Agendas brutas": misma definición de agenda que el KPI (primera cita, sin reagenda <30 días).
create or replace function public.agendas_brutas(p_from date, p_to date)
returns table(
  contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, motivo text,
  nombre text, email text, phone text, nicho text, ingresos text,
  utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text
)
language sql stable security definer set search_path to ''
as $$
  with todas as (
    select a.id appt_id, a.contact_id, a.date_added, a.start_time, a.status, c.custom_fields cf,
           lag(a.date_added) over (partition by a.contact_id order by a.date_added) prev
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted
  ),
  -- 23-12: "agenda" = misma regla que v_funnel_events / report_core (KPI): primera cita del
  -- contacto sin reagenda <30 días, y una sola fila por PERSONA (v_contact_person) en el período.
  -- Las reagendas ya NO se listan (no son una agenda nueva). Así brutas total = KPI "Agendas".
  nueva as (
    select * from todas
    where prev is null or (date_added - prev) >= interval '30 days'
  ),
  sel as (
    select * from nueva q
    where (q.date_added at time zone 'America/Los_Angeles')::date between p_from and p_to
  ),
  att as (select * from public.contact_attribution_for((select array_agg(contact_id) from sel))),
  base as (
    select q.appt_id, q.contact_id, q.date_added, q.start_time, q.status, q.cf, ca.utm_campaign, ca.utm_content,
           row_number() over (partition by coalesce(vp.person_id, q.contact_id) order by q.date_added, q.contact_id) pn
    from sel q
    join public.ghl_contacts c on c.id = q.contact_id
    join att ca on ca.contact_id = q.contact_id and ca.is_paid
    left join public.v_contact_person vp on vp.contact_id = q.contact_id
    where public.is_owner()
      and not public.es_organico_utm(c.custom_fields)
  )
  select q.contact_id, q.date_added, q.start_time,
         -- estado: refleja la cancelación por etapa, para ver quién se canceló auto
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         -- tipo: si califica → DFY/JessiK; si no → "No calificada"
         case
           when not public.is_10k_plus(q.cf) then 'No calificada'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'No calificada'
           when public.is_jessik(q.cf) then 'JessiK'
           else 'DFY'
         end,
         -- motivo: por qué no calificó (o "Calificada")
         case
           when not public.is_10k_plus(q.cf) then 'Ingreso menor al mínimo'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'Nicho descalificado <$50k (ecommerce/real estate/ninguno)'
           else 'Calificada'
         end,
         nullif(c.full_name, ''),
         coalesce(nullif(c.email, ''), c.email_norm),
         coalesce(nullif(c.phone, ''), c.phone_norm),
         q.cf->>'Zx82M03hxVfg98NtIvGD',
         public.income_answer(q.cf),
         coalesce(q.cf->>'TUupa8XeUMM7aVqdHq5Q', q.cf->>'FX69'),
         q.cf->>'iAlLHCOaqMARdN2Qae9R',
         coalesce(q.cf->>'q2QBhRbgfq64l9PfLCEZ', q.utm_campaign),
         coalesce(q.cf->>'OVAkHPPCuyxnRql6wKr1', q.utm_content),
         nullif(c.timezone, '')
  from base q
  join public.ghl_contacts c on c.id = q.contact_id
  where q.pn = 1
  order by q.date_added desc;
$$;

revoke all on function public.agendas_brutas(date, date) from public, anon;
grant execute on function public.agendas_brutas(date, date) to authenticated;
