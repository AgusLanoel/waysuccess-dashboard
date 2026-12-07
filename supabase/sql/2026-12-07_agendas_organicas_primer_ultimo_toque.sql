-- 07-12-2026 (dueño): separar la pieza de la agenda orgánica en primer toque y último toque (de dónde viene la agenda).
-- Agrega la columna pieza_ultima al final; pieza (primer toque) queda igual.
drop function if exists public.agendas_organicas(date, date, boolean);
drop function if exists public.agendas_organicas_base(date, date, boolean);

create function public.agendas_organicas_base(p_from date, p_to date, p_todas boolean default false)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text, pieza text, ref text, landing text, pieza_ultima text)
 language sql stable security definer set search_path to 'public'
as $function$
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
      -- último toque: la pieza con la que agendó (campo del formulario / última UTM), si no la del modelo orgánico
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
    where is_owner())
  select r.contact_id, r.date_added, r.start_time, r.estado, r.tipo, r.nombre, r.email, r.phone, r.nicho, r.ingresos,
         r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, r.timezone, r.pieza, r.ref, r.landing,
         coalesce(r.pieza_ultima, r.pieza)
  from r
  order by r.date_added desc nulls last;
$function$;

create function public.agendas_organicas(p_from date, p_to date, p_todas boolean default false)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, nombre text, email text, phone text, nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text, pieza text, ref text, landing text, pieza_ultima text)
 language sql stable security definer set search_path to 'public'
as $function$ select * from public.agendas_organicas_base(p_from, p_to, p_todas) where public.vista_total() $function$;

revoke all on function public.agendas_organicas_base(date, date, boolean) from public, anon, authenticated;
grant execute on function public.agendas_organicas_base(date, date, boolean) to service_role;
revoke all on function public.agendas_organicas(date, date, boolean) from public, anon;
grant execute on function public.agendas_organicas(date, date, boolean) to authenticated, service_role;
