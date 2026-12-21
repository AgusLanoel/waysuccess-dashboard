-- 21-12-2026 (dueño): se cancela / NO cuenta como calificada SOLO estos 3 nichos cuando facturan menos de $50k/mes:
--   1) Ecommerce  2) Real Estate / Realtor  3) "Ninguno de estos / negocio local o de servicios".
-- Cualquier otro nicho, y CUALQUIER nicho que facture +$50k, SÍ cuenta (no se cancela).
-- Antes solo se descalificaba Ecommerce <$50k (desde 23-11). Ahora se suman Real Estate y "Ninguno" <$50k (desde 21-12),
-- sin tocar los conteos históricos previos a cada fecha.
-- Campo nicho VSL: Zx82M03hxVfg98NtIvGD. Ingreso: public.income_answer(cf). <$50k = empieza con 5k/10k/20k.
-- Espejo en GHL: workflow "02 Agendas VSL" debe mandar a "No Cualificados" (cancela cita, sin CAPI) SOLO esos 3 casos.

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
-- La vista public.v_funnel_events ya usa esta función; con CREATE OR REPLACE queda aplicado sin recrear la vista.
