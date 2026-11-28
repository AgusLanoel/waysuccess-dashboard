-- 28-11 (dueño: "TODO DEL PIPELINE"). Asistencias, ofertas y calificación del closer salen del pipeline de GHL
-- con la fecha en que la oportunidad ENTRÓ a cada etapa (ghl_opportunity_events), no del estado de la última oportunidad.
-- Antes: refresh_comercial miraba solo la etapa ACTUAL y v_com_calls tomaba la oportunidad más nueva del contacto
-- (que desde noviembre suele ser una "Triaje" recién creada) → asistencias y ofertas casi en 0.
--
-- Evidencia (cualquier oportunidad de la persona: mismo contacto, email o teléfono; pipeline vigente kW8p… o histórico LSFV…):
--   asistió  = entró a P1 / P3 / P5 / Reserva / 2da Llamada / Cerrado (también las etapas con emoji del pipeline viejo),
--              pasó a Ganada, campo ¿Asistio? = Si, o entró a "No Califica" después de una llamada. No Show y Canceladas NO.
--   oferta   = entró a P3 / P5 / Reserva / Cerrado, Ganada, o campo ¿Se realizo la oferta? = Si.
--   calificada (closer) = campo Calificación closer = Calificado.
-- Fecha: la evidencia se asigna a la última llamada (cita no cancelada) de la persona que empezó antes del movimiento
-- (30 min de margen). Si no hay llamada previa, no cuenta (no se inventa una asistencia).
-- Rollback: volver a la definición de refresh_comercial en supabase/sql/ anterior (bloque "Asistencia por etapa").

create or replace function public.com_evidencia_pipeline()
returns table (opp_id text, contact_id text, email_norm text, phone_norm text, at timestamptz, asis boolean, oferta boolean, calificada boolean, origen text)
language sql stable security definer set search_path to 'public' as $$
  with o as (
    select g.*, c.email_norm em, c.phone_norm ph
    from ghl_opportunities g left join ghl_contacts c on c.id = g.contact_id
    where g.pipeline_id in ('kW8pBFCaVVZJ1pw9okvh', 'LSFVpjv3cbEXplCCxKa5')
  ), ev as (
    -- entradas a etapa (con fecha real del movimiento)
    select o.id, o.contact_id, o.em, o.ph, e.at,
           e.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or e.to_val = 'No Califica' as asis,
           e.to_val ~ '(P3|P5|Reserva|Cerrado)' as oferta, false as calificada,
           case when e.to_val = 'No Califica' then 'no_califica' else 'etapa' end origen
    from ghl_opportunity_events e join o on o.id = e.opp_id
    where e.kind = 'stage' and (e.to_val ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or e.to_val = 'No Califica')
    union all
    select o.id, o.contact_id, o.em, o.ph, e.at, true, true, false, 'ganada'
    from ghl_opportunity_events e join o on o.id = e.opp_id
    where e.kind = 'status' and e.to_val = 'won'
    union all
    -- estado actual (oportunidades que llegaron a la etapa antes de que existiera el registro de eventos, 22-10)
    select o.id, o.contact_id, o.em, o.ph, coalesce(o.last_stage_change_at, o.updated_at, o.created_at),
           true, o.stage_name ~ '(P3|P5|Reserva|Cerrado)', false,
           case when o.stage_name = 'No Califica' then 'no_califica' else 'etapa_actual' end
    from o where o.stage_name ~ '(P1|P3|P5|Reserva|Cerrado|2da)' or o.stage_name = 'No Califica'
    union all
    select o.id, o.contact_id, o.em, o.ph, coalesce(o.last_status_change_at, o.updated_at, o.created_at), true, true, false, 'ganada_actual'
    from o where o.status = 'won'
    union all
    -- campos que carga el closer
    select o.id, o.contact_id, o.em, o.ph, coalesce(o.last_stage_change_at, o.updated_at, o.created_at),
           coalesce(o.cf->>'Vp3rYUo47OzLrgxol7yP' = 'Si', false), coalesce(o.cf->>'H3JJfIUflRDFxE0vnllM' = 'Si', false),
           coalesce(o.cf->>'iBsP8fpGIsG4LOu8uIuv' = 'Calificado', false), 'campo'
    from o where o.cf->>'Vp3rYUo47OzLrgxol7yP' = 'Si' or o.cf->>'H3JJfIUflRDFxE0vnllM' = 'Si' or o.cf->>'iBsP8fpGIsG4LOu8uIuv' = 'Calificado'
  )
  select id, contact_id, coalesce(em, ''), coalesce(ph, ''), at, asis, oferta, calificada, origen from ev
$$;

create or replace function public.refresh_comercial()
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  delete from com_opps_snap where true; insert into com_opps_snap select * from v_com_opps;
  delete from com_calls_snap where true; insert into com_calls_snap select * from v_com_calls_todas;

  -- Asistencia / oferta / calificación por ENTRADA A ETAPA del pipeline (ver encabezado de este archivo).
  -- Solo llamadas en vivo (GHL, desde el corte 21-10); octubre 1–20 sigue siendo el archivo histórico.
  with k as (
    select k.id, k.inicio, k.contact_id, coalesce(c.email_norm, '') em, coalesce(c.phone_norm, '') ph
    from com_calls_snap k left join ghl_contacts c on c.id = k.contact_id
    where k.en_vivo and k.inicio < now() and k.status not in ('cancelled', 'invalid')
  ), ev as (select * from com_evidencia_pipeline()),
  asignada as (
    select distinct on (ev.opp_id, ev.at, ev.origen) k.id call_id, ev.asis, ev.oferta, ev.calificada, ev.origen
    from ev join k on (k.contact_id = ev.contact_id or (k.em <> '' and k.em = ev.email_norm) or (k.ph <> '' and k.ph = ev.phone_norm))
    where k.inicio <= ev.at + interval '30 minutes'
    order by ev.opp_id, ev.at, ev.origen, k.inicio desc
  ), x as (
    select call_id, bool_or(asis) asis, bool_or(oferta) oferta, bool_or(calificada) calificada from asignada group by 1
  )
  update com_calls_snap s set
    asistio = s.asistio or x.asis or x.oferta,
    oferta_hecha = s.oferta_hecha or x.oferta,
    calificada_closer = s.calificada_closer or (x.calificada and (s.asistio or x.asis or x.oferta))
  from x where s.id = x.call_id;
  -- Una llamada futura no puede tener asistencia ni oferta (el campo de la oportunidad puede venir de una llamada anterior)
  update com_calls_snap set asistio = false, oferta_hecha = false, calificada_closer = false where en_vivo and inicio > now() and (asistio or oferta_hecha or calificada_closer);

  delete from com_agendas_snap where true; insert into com_agendas_snap select * from v_com_agendas;
  delete from com_calls_snap where fecha_llamada < dashboard_desde();
  delete from com_agendas_snap where fecha_agenda < dashboard_desde();
  delete from com_opps_snap where status = 'won' and fecha_cierre < dashboard_desde();
  insert into settings (key, value, note) values ('comercial_refresh', to_jsonb(now()), 'Última foto de los datos comerciales (refresh_comercial)')
  on conflict (key) do update set value = excluded.value;
end $function$;
