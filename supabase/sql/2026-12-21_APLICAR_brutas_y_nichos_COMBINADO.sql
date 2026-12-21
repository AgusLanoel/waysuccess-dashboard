-- ============================================================================
-- 21-12-2026 — APLICAR EN EL SQL EDITOR DE SUPABASE (proyecto iqiyhlcqnxwtdhmmrlsp, el del dashboard).
-- Pega TODO este archivo y ejecútalo. Aplica las 2 migraciones y corre las verificaciones al final.
-- (waysuccess-datos no tiene acceso de DDL a este proyecto; por eso lo aplica el dueño/director.)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) ecommerce_bajo_50k: descalifica 3 nichos con <$50k.
--    Ecommerce desde 23-11 (regla vieja, no se toca) + Real Estate/Realtor y "Ninguno" desde 21-12.
--    CREATE OR REPLACE → la vista v_funnel_events y agendas_calificadas la usan sin recrearse.
-- ---------------------------------------------------------------------------
create or replace function public.ecommerce_bajo_50k(cf jsonb, at timestamptz)
returns boolean language sql immutable set search_path to '' as $$
  select coalesce(public.income_answer(cf), '') ~* '^\s*\$?\s*(5|10|20)\s*k'   -- menos de $50k
     and (
          (at >= timestamptz '2026-11-23 00:00:00 America/Los_Angeles'
            and coalesce(cf->>'Zx82M03hxVfg98NtIvGD', '') ~* '^\s*e-?commerce')
       or (at >= timestamptz '2026-12-21 00:00:00 America/Los_Angeles'
            and coalesce(cf->>'Zx82M03hxVfg98NtIvGD', '') ~* '(real\s*estate|realtor|^\s*ninguno)')
     )
$$;

-- ---------------------------------------------------------------------------
-- 2) agendas_brutas: TODAS las agendas pagas del período (calificadas y no) con MOTIVO y ESTADO.
-- ---------------------------------------------------------------------------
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
         case when q.appt_id in (select id from public.v_citas_canceladas_etapa) then 'cancelled' else q.status end,
         case
           when not public.is_10k_plus(q.cf) then 'No calificada'
           when public.ecommerce_bajo_50k(q.cf, q.date_added) then 'No calificada'
           when q.n > 1 then 'No calificada'
           when public.is_jessik(q.cf) then 'JessiK'
           else 'DFY'
         end,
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

-- ============================================================================
-- VERIFICACIONES (ejecútalas; deben dar lo descrito en cada comentario)
-- ============================================================================

-- A) ecommerce_bajo_50k sobre CONTACTOS REALES (no depende de adivinar el id del campo de ingresos).
--    Agrupa por nicho + ingreso real y muestra si quedan descalificados HOY. Esperado:
--    Real State/Realtor, Ecommerce y "Ninguno…" con ingreso 5k/10k/20k → descalifica=true;
--    los mismos con 50k+/100k → false; Coach/Seguros/otros → siempre false.
select
  c.custom_fields->>'Zx82M03hxVfg98NtIvGD'        as nicho,
  public.income_answer(c.custom_fields)            as ingreso,
  public.ecommerce_bajo_50k(c.custom_fields, now()) as descalifica_hoy,
  count(*)                                          as personas
from public.ghl_contacts c
where c.custom_fields->>'Zx82M03hxVfg98NtIvGD' is not null
  and (c.custom_fields->>'Zx82M03hxVfg98NtIvGD' ~* '(e-?commerce|real\s*(e)?state|realtor|^\s*ninguno|coach|seguro)')
group by 1,2,3
order by 1,2;

-- B) agendas_brutas: cuántas filas y conteo por motivo del período en curso.
select motivo, count(*) from public.agendas_brutas('2026-12-01','2026-12-21') group by motivo order by 2 desc;

-- C) coherencia con agendas_calificadas: las filas 'Calificada' de brutas deben coincidir con agendas_calificadas.
select
  (select count(*) from public.agendas_brutas('2026-12-01','2026-12-21') where motivo = 'Calificada') as brutas_calificadas,
  (select count(*) from public.agendas_calificadas('2026-12-01','2026-12-21'))                          as rpc_calificadas;
-- Pueden diferir en pocas filas: agendas_calificadas dedupe por PERSONA (v_contact_person) y brutas por contact_id.
