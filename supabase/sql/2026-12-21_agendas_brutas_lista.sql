-- 21-12-2026 (dueño): tabla de agendas BRUTAS para el dashboard (debajo de "Agendas calificadas", desplegable).
-- Trae TODAS las agendas pagas del período (calificadas y NO), con el MOTIVO por el que no calificó y el ESTADO
-- de la cita — para poder rescatar/contactar a alguien que se canceló automático (nicho/ingreso bajo).
-- Misma base que agendas_calificadas; sin los filtros de calificación. Orgánico sigue excluido (tiene su propia tabla).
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
           row_number() over (partition by a.contact_id order by a.date_added) n
    from public.ghl_appointments a join public.ghl_contacts c on c.id = a.contact_id
    where not a.deleted
  ),
  sel as (
    select * from todas q
    where (q.date_added at time zone 'America/Los_Angeles')::date between p_from and p_to
  ),
  att as (select * from public.contact_attribution_for((select array_agg(contact_id) from sel)))
  select q.contact_id, q.date_added, q.start_time,
         -- estado: refleja la cancelación por etapa (igual que agendas_calificadas), para ver quién se canceló auto
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         -- tipo: si califica → DFY/JessiK; si no → "No calificada"
         case
           when not public.is_10k_plus(q.cf) then 'No calificada'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'No calificada'
           when q.n > 1 then 'No calificada'
           when public.is_jessik(q.cf) then 'JessiK'
           else 'DFY'
         end,
         -- motivo: por qué no calificó (o "Calificada")
         case
           when not public.is_10k_plus(q.cf) then 'Ingreso menor al mínimo'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'Nicho descalificado <$50k (ecommerce/real estate/ninguno)'
           when q.n > 1 then 'Reagenda (no es su primera)'
           else 'Calificada'
         end,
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
  join att ca on ca.contact_id = q.contact_id and ca.is_paid and not ca.other_account
  where public.is_owner()
    and not public.es_organico_utm(c.custom_fields)
  order by q.date_added desc;
$$;

revoke all on function public.agendas_brutas(date, date) from public, anon;
grant execute on function public.agendas_brutas(date, date) to authenticated;
