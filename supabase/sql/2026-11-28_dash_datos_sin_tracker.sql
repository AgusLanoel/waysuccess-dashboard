-- 28-11 (dueño: "TODO DEL PIPELINE"): dash_datos deja de leer tracker_filas (Google Sheet "Tracker", lectura rota desde 19-11).
--  · pagos       → campos de la oportunidad Ganada en GHL: Fecha/Monto del 2do…5to Pago + Estado cuota N (cobrado en seguimiento)
--  · proyecciones → tabla propia dash_proyecciones (copia congelada de la hoja Proyecciones al 19-11; metas del plan, no son datos del pipeline)
--  · objeciones  → campos de motivo de la oportunidad (ya venían en opps.motivo)
--  La tabla tracker_filas NO se borra (orden del dueño); solo deja de leerse.

create table if not exists public.dash_proyecciones (
  fila int primary key,
  datos jsonb not null,
  actualizado timestamptz not null default now()
);
alter table public.dash_proyecciones enable row level security; -- sin políticas: solo se lee por dash_datos (security definer)
insert into public.dash_proyecciones (fila, datos, actualizado)
select fila, datos, synced_at from public.tracker_filas where hoja = 'Proyecciones'
on conflict (fila) do nothing;

-- Pagos posteriores al cierre, uno por fila, desde los campos de la oportunidad (pipeline Venta)
create or replace view public.v_com_pagos as
with o as (
  select g.id opp_id, g.contact_id, g.name, g.monetary_value, g.cf, c.email_norm, c.phone_norm
  from ghl_opportunities g left join ghl_contacts c on c.id = g.contact_id
  where g.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and g.status = 'won'
)
select o.opp_id, o.contact_id, o.name nombre, o.email_norm email, o.phone_norm telefono, p.n,
       nullif(o.cf->>p.f_fecha, '')::date fecha, coalesce(nullif(o.cf->>p.f_monto, '')::numeric, 0) monto, o.cf->>p.f_estado estado,
       coalesce(o.monetary_value, 0) vendido, coalesce(nullif(o.cf->>'cQtlWKYlLm99Xe2r6mHQ', '')::numeric, 0) cobrado_cierre,
       t.name closer_campo, o.cf->>'50leQ4Rh4kKu08aQOcRQ' oferta_campo
from o
cross join lateral (values
  (2, 'Yuc16IMUxCkLK6jxhtbt', 'ooWpVWCE9meN7h4BLucw', 'fQGcybSUpL3sURBZvYFM'),
  (3, 'E14gOmwwoR3tbppXkf6i', 'HCNsFWrDazPiJengG8sE', 'ucoBEBoN81AyUSOtOWci'),
  (4, 'RpUqsUEXBMaaraf0yNPP', 'oLasL4bIa8I7tCAs33Tx', 'mIGOn6w3ODbLJNG3a9Kt'),
  (5, 'mgsDzSbofXhG42VFPsVk', '67bOHD94szSABMfgGJun', 'UbpAMfLwz6vo4YehegRs')
) p(n, f_fecha, f_monto, f_estado)
left join comercial_team t on t.closer_option = o.cf->>'eDFc3YKm41aXOXf7UR8m'
where o.cf ? p.f_fecha or o.cf ? p.f_monto;
revoke all on public.v_com_pagos from anon, authenticated;

create or replace function public.dash_datos()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  desde date := dashboard_desde();
  todo boolean := ve_todo();
  yo text := my_closer();
  r jsonb;
begin
  if not (is_member() or todo) then return null; end if;
  with
  c as materialized (select id, custom_fields cf, email_norm, phone_norm, date_added, dash_persona(email_norm, phone_norm, id) persona from ghl_contacts),
  primer_contacto as materialized (select persona, min(date_added) creado from c group by persona),
  ll as (
    select k.*, dash_persona(c.email_norm, c.phone_norm, k.contact_id) persona, dash_tier(income_answer(c.cf)) tier
    from com_calls_snap k left join c on c.id = k.contact_id
    where k.fecha_llamada >= desde and (todo or k.closer = yo)
  ),
  op as (
    select o.*, dash_tier(income_answer(c.cf)) tier, pc.creado contacto_creado
    from (select o0.*, dash_persona(o0.email, o0.telefono, o0.contact_id) persona from com_opps_snap o0) o
      left join c on c.id = o.contact_id
      left join primer_contacto pc on pc.persona = o.persona
    where (todo or o.closer = yo)
  ),
  ag as (
    select a.*, dash_persona(c.email_norm, c.phone_norm, a.contact_id) persona, dash_tier(income_answer(c.cf)) tier
    from com_agendas_snap a left join c on c.id = a.contact_id
    where a.fecha_agenda >= desde and (todo or a.closer = yo)
  ),
  pg as (
    select p.*, dash_persona(p.email, p.telefono, p.contact_id) persona,
           coalesce(dash_closer(s.closer), dash_closer(p.closer_campo)) closer,
           coalesce(s.producto, case when p.oferta_campo ilike 'DFY%' then 'DFY' when p.oferta_campo ilike 'JessiK%' then 'JessiK' end) producto, s.fuente, dash_tier(income_answer(c.cf)) tier
    from v_com_pagos p left join com_opps_snap s on s.id = p.opp_id left join c on c.id = p.contact_id
  )
  select jsonb_build_object(
    'generado', now(),
    'desde', desde,
    'rol', my_role(),
    'closer_fijo', yo,
    'sync', (select jsonb_object_agg(source, last_ok) from sync_status()),
    'equipo', (select jsonb_agg(jsonb_build_object('nombre', name, 'rol', role, 'activo', active, 'comision_dfy', comm_dfy, 'comision_jessik', comm_jessik)) from comercial_team),
    'llamadas', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'persona', persona, 'contact_id', contact_id, 'fecha', fecha_llamada, 'inicio', inicio, 'status', status,
        'closer', dash_closer(closer), 'producto', producto, 'asistio', coalesce(asistio, false), 'calificada', coalesce(calificada_closer, false),
        'oferta', coalesce(oferta_hecha, false), 'fuente', fuente, 'tier', tier, 'en_vivo', en_vivo)) from ll), '[]'),
    'opps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'persona', persona, 'contact_id', contact_id, 'nombre', nombre, 'telefono', telefono, 'email', email,
        'etapa', etapa, 'status', status, 'valor', valor, 'producto', producto, 'closer', dash_closer(closer), 'setter', setter,
        'calificacion', calificacion, 'oferta', oferta_hecha, 'asistio', asistio, 'primera_llamada', primera_llamada,
        'fecha_cierre', fecha_cierre, 'cobrado', cobrado, 'motivo', motivo, 'proximo_seguimiento', proximo_seguimiento,
        'plan_pago', plan_pago, 'metodo_cobro', metodo_cobro, 'saldo_pendiente', saldo_pendiente, 'de_ads', de_ads,
        'creada', created_at, 'contacto_creado', contacto_creado, 'cambio_etapa', last_stage_change_at, 'fuente', fuente,
        'tier', tier, 'historico', historico)) from op
        where status <> 'won' or fecha_cierre >= desde), '[]'),
    'agendas', coalesce((select jsonb_agg(jsonb_build_object(
        'key', agenda_key, 'persona', persona, 'contact_id', contact_id, 'fecha', fecha_agenda, 'producto', producto,
        'fuente', fuente, 'closer', dash_closer(closer), 'tier', tier)) from ag), '[]'),
    -- Pagos posteriores al cierre (campos de la oportunidad Ganada). cobrado = fecha ya pasó y la cuota no figura Pendiente/Vencida/Fallida.
    'pagos', coalesce((select jsonb_agg(jsonb_build_object(
        'opp_id', opp_id, 'persona', persona, 'contact_id', contact_id, 'nombre', nombre, 'email', email, 'n', n, 'fecha', fecha,
        'monto', monto, 'estado', estado, 'vendido', vendido, 'cobrado_cierre', cobrado_cierre, 'closer', closer,
        'producto', coalesce(producto, 'Sin definir'), 'fuente', fuente, 'tier', tier,
        'cobrado', fecha is not null and fecha <= current_date and monto > 0 and coalesce(estado, 'Cobrada') not in ('Pendiente', 'Vencida', 'Fallida'))
        order by fecha) from pg where todo or closer = yo), '[]'),
    'proyecciones', case when todo then (select jsonb_object_agg(fila::text, datos) from dash_proyecciones) end,
    -- Compatibilidad SOLO durante el deploy (el front viejo lee d.tracker): vacío, sin leer tracker_filas. Se quita después del push.
    'tracker', jsonb_build_object('llamadas', '[]'::jsonb, 'cobros', '[]'::jsonb, 'cierres', '[]'::jsonb, 'geo', '[]'::jsonb, 'sincronizado', null,
      'proyecciones', case when todo then (select jsonb_object_agg(fila::text, datos) from dash_proyecciones) end)
  ) into r;
  return r;
end $function$;
