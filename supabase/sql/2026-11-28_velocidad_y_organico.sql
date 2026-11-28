-- 28-11-2026 · Velocidad del dashboard (timeouts) + agendas orgánicas + seguidores de IG.
-- Aplicado en Supabase como migraciones: sync_status_indexado, atribucion_src_por_indice, meta_ads_indices_match_ad,
-- match_ad_plpgsql_rapido, agendas_organicas, org_ig_seguidores, cron_ig_seguidores. Ningún resultado cambia
-- (v_contact_attribution y contact_attribution_for: md5 de las 2.203 filas idéntico antes y después).

-- 1) sync_status: recorría 117k filas / 61 MB de sync_runs en cada carga (dash_datos la llama): 1 s → 4 ms.
create index if not exists sync_runs_source_id_idx on public.sync_runs (source, id);
create index if not exists sync_runs_ok_source_fin_idx on public.sync_runs (source, finished_at) where ok;
create index if not exists sync_runs_err_source_id_idx on public.sync_runs (source, id) where ok = false;
create or replace function public.sync_status()
 returns table(source text, last_ok timestamp with time zone, last_error text)
 language sql stable set search_path to ''
as $function$
  with recursive s(source) as (
    (select r.source from public.sync_runs r order by r.source limit 1)
    union all
    select (select r.source from public.sync_runs r where r.source > s.source order by r.source limit 1)
    from s where s.source is not null
  )
  select s.source,
    (select max(r.finished_at) from public.sync_runs r where r.source = s.source and r.ok),
    (select r.detail->>'error' from public.sync_runs r where r.source = s.source and r.ok = false order by r.id desc limit 1)
  from s where s.source is not null;
$function$;

-- 2) v_contact_attribution / contact_attribution_for: el "contacto hermano con atribución" se buscaba recorriendo el
--    CTE raw entero por cada contacto (1.168 × 2.203). Ahora busca en ghl_contacts por los índices email_norm/phone_norm.
do $mig$
declare v text; f text; n0 int;
  ha constant text := '(COALESCE(s.first_ad_id, s.last_ad_id, s.first_adset_id, s.last_adset_id, s.first_campaign_id, s.last_campaign_id, s.first_url, s.last_url, s.first_utm_content, s.last_utm_content) IS NOT NULL)';
begin
  v := pg_get_viewdef('public.v_contact_attribution'::regclass);
  n0 := length(v);
  v := regexp_replace(v, 'FROM raw s\s+WHERE \(s\.has_attr AND', 'FROM ghl_contacts s WHERE (' || ha || ' AND');
  if length(v) = n0 then raise notice 'vista ya migrada'; else execute 'create or replace view public.v_contact_attribution as ' || v; end if;
  f := pg_get_functiondef('public.contact_attribution_for'::regproc);
  n0 := length(f);
  f := replace(f, '(select s.id from raw s
          where s.has_attr and', '(select s.id from ghl_contacts s
          where ' || lower(ha) || ' and');
  if length(f) = n0 then raise notice 'función ya migrada'; else execute f; end if;
end $mig$;

-- 3) match_ad: índices + plpgsql con salida temprana (misma regla). 1,3 ms × 1.776 llamadas → casi 0.
create index if not exists meta_ads_adset_id_idx on public.meta_ads (adset_id);
create index if not exists meta_ads_ad_code_idx on public.meta_ads (public.ad_code(ad_name));
create index if not exists meta_ads_campaign_id_idx on public.meta_ads (campaign_id);

create or replace function public.match_ad(p_adset text, p_code text)
 returns text language plpgsql stable security definer set search_path to ''
as $function$
declare c text := public.ad_code(p_code); n int; r text;
begin
  -- Sin conjunto (la URL no trae utm_term): solo nombre exacto y único en toda la cuenta.
  if p_adset is null then
    if c is null then return null; end if;
    select count(*), min(a.ad_id) into n, r from public.meta_ads a where public.ad_code(a.ad_name) = c;
    return case when n = 1 then r end;
  end if;
  if c is not null then
    select count(*), min(a.ad_id) into n, r from public.meta_ads a where a.adset_id = p_adset and public.ad_code(a.ad_name) = c;
    if n = 1 then return r; end if;
    select count(*), min(a.ad_id) into n, r from public.meta_ads a
      where a.adset_id = p_adset and (public.ad_code(a.ad_name) like c || '%' or c like public.ad_code(a.ad_name) || '%');
    if n = 1 then return r; end if;
  end if;
  select count(*), min(a.ad_id) into n, r from public.meta_ads a where a.adset_id = p_adset;
  return case when n = 1 then r end;
end $function$;

create or replace function public.match_ad(p_adset text, p_code text, p_at timestamp with time zone)
 returns text language plpgsql stable security definer set search_path to ''
as $function$
declare m text := public.match_ad(p_adset, p_code); c text; r text;
begin
  -- Igual que match_ad(adset, código). Si la URL no trae conjunto y hay varios anuncios con ese nombre,
  -- desempata con el gasto de los 3 días previos a la agenda: gana el único que gastó, o el que concentra >= 80%.
  if m is not null then return m; end if;
  c := public.ad_code(p_code);
  if p_adset is not null or p_at is null or c is null then return null; end if;
  with cand as (
    select a.ad_id, coalesce(sum(i.spend), 0) sp
    from public.meta_ads a
    left join public.meta_insights_daily i on i.ad_id = a.ad_id
      and i.date between (p_at at time zone 'America/Los_Angeles')::date - 3 and (p_at at time zone 'America/Los_Angeles')::date
    where public.ad_code(a.ad_name) = c
    group by a.ad_id
  ),
  top as (select ad_id, sp, sp / nullif(sum(sp) over (), 0) share from cand order by sp desc limit 1)
  select ad_id into r from top where sp > 0 and share >= 0.8;
  return r;
end $function$;

-- 4) refresh-comercial (cada 5 min) se corre en los minutos 2, 7, 12… para no chocar con sync-ghl (:00/:20/:40).
select cron.alter_job((select jobid from cron.job where jobname = 'refresh-comercial'), schedule := '2-59/5 * * * *');

-- 5) Agendas orgánicas (tabla de la pestaña Orgánico). Calificadas = misma regla que la tarjeta "Agendas".
create or replace function public.agendas_organicas_base(p_from date, p_to date, p_todas boolean default false)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, nombre text, email text, phone text,
   nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text, pieza text)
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
  b as (select c.p, bb.pieza_primera from org_base_base(p_from, p_to) bb join c on c.id = bb.contact_id where bb.pieza_primera <> 'sin-pieza')
  select s.contact_id, ap.date_added, ap.start_time,
    case when ap.id in (select id from v_citas_canceladas_etapa) then 'cancelled' else ap.status end,
    s.tipo,
    nullif(g.full_name, ''), coalesce(nullif(g.email, ''), g.email_norm), coalesce(nullif(g.phone, ''), g.phone_norm),
    g.custom_fields ->> 'Zx82M03hxVfg98NtIvGD', income_answer(g.custom_fields),
    coalesce(g.custom_fields ->> 'TUupa8XeUMM7aVqdHq5Q', g.custom_fields ->> 'FX69'),
    g.custom_fields ->> 'iAlLHCOaqMARdN2Qae9R',
    coalesce(g.custom_fields ->> 'q2QBhRbgfq64l9PfLCEZ', nullif(g.last_utm_campaign, ''), nullif(g.first_utm_campaign, '')),
    coalesce(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', nullif(g.last_utm_content, ''), nullif(g.first_utm_content, '')),
    nullif(g.timezone, ''),
    coalesce((select b.pieza_primera from b where b.p = s.p limit 1),
             (select rc.pieza_id from org_atribucion_recuperada rc where rc.contact_id = s.contact_id and rc.tipo = 'credito' limit 1),
             nullif(g.first_utm_content, ''), nullif(g.custom_fields ->> 'OVAkHPPCuyxnRql6wKr1', ''))
  from sel s
  join ghl_contacts g on g.id = s.contact_id
  left join lateral (
    select a.id, a.date_added, a.start_time, a.status from ghl_appointments a
    where a.contact_id = s.contact_id and not a.deleted
    order by (a.calendar_id = any (array['7SNm0NGnthgEIWCbOf05', 'Q5crAi9OAPOqzrg4cTgU', 'sZdepV5YHrczI8waGvwZ', 'aLqJG1EY9LmXyuWh6lJE', 'l6nDyuqheYOmLWu813Ez'])) desc,
             (a.date_added at time zone 'America/Argentina/Buenos_Aires')::date between p_from and p_to desc, a.date_added
    limit 1) ap on true
  where is_owner()
  order by ap.date_added desc nulls last;
$function$;

create or replace function public.agendas_organicas(p_from date, p_to date, p_todas boolean default false)
 returns table(contact_id text, agendada_at timestamptz, llamada_at timestamptz, estado text, tipo text, nombre text, email text, phone text,
   nicho text, ingresos text, utm_source text, utm_medium text, utm_campaign text, utm_content text, timezone text, pieza text)
 language sql stable security definer set search_path to 'public'
as $function$ select * from public.agendas_organicas_base(p_from, p_to, p_todas) where public.vista_total() $function$;
revoke all on function public.agendas_organicas_base(date, date, boolean) from public, anon, authenticated;
revoke all on function public.agendas_organicas(date, date, boolean) from public, anon;
grant execute on function public.agendas_organicas(date, date, boolean) to authenticated;

-- 6) Seguidores de IG por día (edge function ig-seguidores, cron diario 13:30 UTC).
create table if not exists public.org_ig_seguidores (
  cuenta text not null, ig_user_id text not null, dia date not null,
  nuevos integer, total integer, actualizado_at timestamptz not null default now(),
  primary key (cuenta, dia)
);
alter table public.org_ig_seguidores enable row level security;
revoke all on public.org_ig_seguidores from anon, authenticated;

create or replace function public.org_ig_seguidores_resumen(desde date, hasta date)
 returns table(cuenta text, nuevos bigint, dias_con_dato bigint, total integer, total_dia date)
 language sql stable security definer set search_path to 'public'
as $function$
  select s.cuenta,
    sum(s.nuevos) filter (where s.dia between desde and hasta),
    count(s.nuevos) filter (where s.dia between desde and hasta),
    (array_agg(s.total order by s.dia desc) filter (where s.total is not null))[1],
    max(s.dia) filter (where s.total is not null)
  from org_ig_seguidores s
  where public.vista_total() and public.is_owner()
  group by s.cuenta
  order by s.cuenta = 'waysuccess_' desc, s.cuenta;
$function$;
revoke all on function public.org_ig_seguidores_resumen(date, date) from public, anon;
grant execute on function public.org_ig_seguidores_resumen(date, date) to authenticated;

select cron.schedule('ig-seguidores', '30 13 * * *', $$select private.call_fn('ig-seguidores', '{}'::jsonb)$$);
