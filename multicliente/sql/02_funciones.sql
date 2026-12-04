-- RPCs del orgánico multi-cliente. Todas las de lectura reciben p_cliente y validan con is_miembro().
-- Las internas (tokens, secretos, freno, sync key) solo las ejecuta service_role.

-- ───────────── utilidades copiadas de WaySuccess (sin cambios de lógica) ─────────────
create or replace function public.org_norm_usuario(v text) returns text language sql immutable as $function$
  with a as (select lower(trim(coalesce(v,''))) u),
  b as (select coalesce(substring(u from 'instagram\.com/([^/?#[:space:]]+)'), u) u from a),
  c as (select regexp_replace(regexp_replace(u, '^@+', ''), '\s+', '', 'g') u from b)
  select case when u ~ '^[a-z0-9._]{1,30}$' and u !~ '^\.|\.$|\.\.' then u end from c $function$;

create or replace function public.org_norm_tel(v text) returns text language sql immutable as $function$
  select nullif(right(regexp_replace(coalesce(v,''), '\D', '', 'g'), 10), '') $function$;

create or replace function public.org_nombre_pila(p_name text, p_username text)
 returns table(nombre text, tipo text) language plpgsql stable security definer set search_path to 'public' as $function$
declare tok text; toks text[]; i int; r text; pre text;
begin
  tok := regexp_replace(split_part(btrim(coalesce(p_name, '')), ' ', 1), '[^[:alpha:]''-]', '', 'g');
  if length(tok) >= 2 then
    return query select upper(left(tok, 1)) || lower(substr(tok, 2)), 'nombre_api'::text; return;
  end if;
  toks := regexp_split_to_array(lower(coalesce(p_username, '')), '[^a-z]+');
  for i in 1 .. least(coalesce(array_length(toks, 1), 0), 4) loop
    foreach pre in array array['', 'soy', 'dra', 'dr', 'lic', 'ing', 'coach', 'its', 'iam', 'im', 'the', 'mr', 'mrs', 'ms'] loop
      continue when pre <> '' and toks[i] not like pre || '%';
      tok := substr(toks[i], length(pre) + 1);
      continue when length(tok) < 3 or length(tok) > 20;
      r := null;
      select n.nombre into r from org_nombres_pila n where n.clave = tok and length(tok) <= 12;
      if r is null then
        select n.nombre into r from org_nombres_pila n
         where length(n.clave) >= 4 and tok like n.clave || '%' and length(tok) - length(n.clave) between 1 and 3
         order by length(n.clave) desc limit 1;
      end if;
      if r is null then
        select n.nombre into r from org_nombres_pila n
         where length(n.clave) >= 4 and not n.es_palabra and tok like n.clave || '%' and length(tok) - length(n.clave) >= 4
         order by length(n.clave) desc limit 1;
      end if;
      if r is not null then return query select r, 'nombre_usuario'::text; return; end if;
    end loop;
  end loop;
  return query select ''::text, 'sin_nombre'::text;
end $function$;

-- ───────────── sync key (cron → edge functions) ─────────────
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'sync_key') then
    perform vault.create_secret(replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''), 'sync_key', 'clave x-sync-key para cron → edge functions');
  end if;
end $$;
create or replace function private.get_sync_key() returns text language sql security definer set search_path to '' as $function$
  select decrypted_secret from vault.decrypted_secrets where name = 'sync_key' limit 1 $function$;
create or replace function public.check_sync_key(k text) returns boolean language sql security definer set search_path to '' as $function$
  select k is not null and k = (select decrypted_secret from vault.decrypted_secrets where name = 'sync_key' limit 1) $function$;
create or replace function private.call_fn(fn text, body jsonb default '{}'::jsonb) returns bigint language plpgsql security definer set search_path to '' as $function$
declare rid bigint;
begin
  select net.http_post(
    url := 'https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/' || fn,
    headers := jsonb_build_object('Content-Type','application/json','x-sync-key', private.get_sync_key()),
    body := body, timeout_milliseconds := 150000) into rid;
  return rid;
end $function$;
-- clave para firmar el state del OAuth de Instagram (la usa ig-oauth vía service_role)
create or replace function public.org_oauth_clave() returns text language sql security definer set search_path to '' as $function$
  select private.get_sync_key() $function$;

-- ───────────── clientes ─────────────
create or replace function public.org_cliente_crear(p_slug text, p_nombre text, p_ig_username text default null, p_destino text default null)
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare r bigint;
begin
  if not public.is_admin_agencia() then raise exception 'solo admin de agencia' using errcode = '42501'; end if;
  insert into org_clientes (slug, nombre, ig_username, destino_default)
  values (lower(btrim(p_slug)), btrim(p_nombre), nullif(lower(btrim(coalesce(p_ig_username,''), '@ ')), ''), nullif(p_destino,''))
  on conflict (slug) do update set nombre = excluded.nombre,
    ig_username = coalesce(excluded.ig_username, org_clientes.ig_username), destino_default = coalesce(excluded.destino_default, org_clientes.destino_default)
  returning id into r;
  insert into private.cliente_secretos (cliente_id) values (r) on conflict do nothing;
  insert into org_ig_freno (cliente_id, clave) values (r, 'meta') on conflict do nothing;
  return r;
end $function$;

create or replace function public.org_mis_clientes()
 returns table(id bigint, slug text, nombre text, ig_username text, conectado boolean, activo boolean, rol text)
 language sql stable security definer set search_path to 'public' as $function$
  select c.id, c.slug, c.nombre, c.ig_username, exists (select 1 from private.ig_cuentas i where i.cliente_id = c.id and i.token is not null), c.activo,
    case when public.is_admin_agencia() then 'admin_agencia' else 'cliente' end
  from org_clientes c where public.is_miembro(c.id) order by c.nombre $function$;

-- secreto del webhook de leads (para mostrarlo al admin y validarlo en lead-webhook)
create or replace function public.org_lead_secret(p_cliente bigint) returns text language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.is_admin_agencia() then raise exception 'solo admin de agencia' using errcode = '42501'; end if;
  return (select lead_secret from private.cliente_secretos where cliente_id = p_cliente);
end $function$;
create or replace function public.org_cliente_por_slug(p_slug text)
 returns table(id bigint, nombre text, activo boolean, lead_secret text, whop_secret text, destino_default text, link_base text)
 language sql stable security definer set search_path to 'public' as $function$
  select c.id, c.nombre, c.activo, s.lead_secret, s.whop_secret, c.destino_default, c.link_base
  from org_clientes c left join private.cliente_secretos s on s.cliente_id = c.id where c.slug = lower(p_slug) $function$;

-- ───────────── tokens de Instagram (solo service_role) ─────────────
create or replace function public.org_ig_token_get(p_cliente bigint)
 returns table(ig_user_id text, username text, token text, token_expira timestamptz)
 language sql security definer set search_path to '' as $function$
  select ig_user_id, username, token, vence from private.ig_cuentas where cliente_id = p_cliente $function$;
create or replace function public.org_ig_token_set(p_cliente bigint, p_token text, p_expira timestamptz, p_user text, p_username text)
 returns void language sql security definer set search_path to '' as $function$
  insert into private.ig_cuentas (cliente_id, token, vence, ig_user_id, username, actualizado_at) values (p_cliente, p_token, p_expira, p_user, p_username, now())
  on conflict (cliente_id) do update set token = excluded.token, vence = excluded.vence,
    ig_user_id = coalesce(excluded.ig_user_id, private.ig_cuentas.ig_user_id), username = coalesce(excluded.username, private.ig_cuentas.username), actualizado_at = now();
  update public.org_clientes set ig_user_id = coalesce(p_user, ig_user_id), ig_username = coalesce(p_username, ig_username) where id = p_cliente;
$function$;
-- webhook: cuenta de IG (entry.id) → cliente activo + token
create or replace function public.org_ig_cliente_por_ig(p_ig_user_id text)
 returns table(cliente_id bigint, slug text, token text, ig_user_id text, username text, link_base text, destino_default text)
 language sql stable security definer set search_path to '' as $function$
  select c.id, c.slug, i.token, coalesce(i.ig_user_id, c.ig_user_id), coalesce(i.username, c.ig_username), c.link_base, c.destino_default
  from public.org_clientes c left join private.ig_cuentas i on i.cliente_id = c.id
  where c.activo and (c.ig_user_id = p_ig_user_id or i.ig_user_id = p_ig_user_id) limit 1 $function$;
-- crons: clientes activos con token
create or replace function public.org_ig_clientes_activos()
 returns table(cliente_id bigint, slug text, token text, ig_user_id text, username text, token_expira timestamptz, link_base text, destino_default text)
 language sql stable security definer set search_path to '' as $function$
  select c.id, c.slug, i.token, coalesce(i.ig_user_id, c.ig_user_id), coalesce(i.username, c.ig_username), i.vence, c.link_base, c.destino_default
  from public.org_clientes c join private.ig_cuentas i on i.cliente_id = c.id
  where c.activo and i.token is not null order by c.id $function$;

-- ───────────── OAuth "Conectar Instagram" (token de un solo uso) ─────────────
create table if not exists private.oauth_tokens (
  token text primary key, cliente_id bigint not null references public.org_clientes(id) on delete cascade,
  user_id uuid, creado_at timestamptz not null default now(), vence timestamptz not null default now() + interval '15 minutes', usado_at timestamptz);
-- un miembro logueado del cliente pide el link de conexión (el dashboard lo abre en una pestaña nueva)
create or replace function public.org_ig_conectar_link(p_cliente bigint) returns text language plpgsql security definer set search_path to 'public' as $function$
declare t text; s text;
begin
  perform private.exigir(p_cliente);
  select slug into s from org_clientes where id = p_cliente;
  t := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  insert into private.oauth_tokens (token, cliente_id, user_id) values (t, p_cliente, auth.uid());
  return 'https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-oauth/start?c=' || s || '&t=' || t;
end $function$;
-- ig-oauth: valida (start) y consume (callback) el token
create or replace function public.org_oauth_validar(p_slug text, p_token text, p_consumir boolean)
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare r bigint;
begin
  select o.cliente_id into r from private.oauth_tokens o join org_clientes c on c.id = o.cliente_id
   where o.token = p_token and c.slug = lower(p_slug) and o.usado_at is null and o.vence > now();
  if r is not null and p_consumir then update private.oauth_tokens set usado_at = now() where token = p_token; end if;
  return r;
end $function$;

-- ───────────── freno de Meta por cliente (copiado, con p_cliente) ─────────────
create or replace function public.org_ig_freno_activar(p_cliente bigint, p_motivo text, p_uso jsonb default null, p_min integer default null)
 returns timestamptz language plpgsql security definer set search_path to 'public' as $function$
declare r org_ig_freno; m int;
begin
  insert into org_ig_freno (cliente_id, clave) values (p_cliente, 'meta') on conflict do nothing;
  select * into r from org_ig_freno where cliente_id = p_cliente and clave = 'meta' for update;
  if r.hasta is not null and r.hasta > now() then
    update org_ig_freno set motivo = p_motivo, uso = coalesce(uso, '{}'::jsonb) || coalesce(p_uso, '{}'::jsonb), actualizado_at = now() where cliente_id = p_cliente and clave = 'meta';
    return r.hasta;
  end if;
  m := coalesce(p_min, least(60, 10 * power(2, least(r.nivel, 3))::int));
  update org_ig_freno set hasta = now() + make_interval(mins => m), nivel = least(r.nivel + 1, 4), motivo = p_motivo,
    uso = coalesce(uso, '{}'::jsonb) || coalesce(p_uso, '{}'::jsonb), actualizado_at = now() where cliente_id = p_cliente and clave = 'meta';
  insert into org_webhook_log(cliente_id, fuente, ok, detalle) values (p_cliente, 'ig-freno', false, left(format('freno %s min: %s', m, p_motivo), 200));
  return now() + make_interval(mins => m);
end $function$;
create or replace function public.org_ig_freno_estado(p_cliente bigint)
 returns table(frenado boolean, segundos integer, nivel integer, motivo text, uso jsonb) language sql security definer set search_path to 'public' as $function$
  select coalesce(hasta > now(), false), greatest(0, extract(epoch from (hasta - now()))::int), nivel, motivo, uso
  from org_ig_freno where cliente_id = p_cliente and clave = 'meta' $function$;
create or replace function public.org_ig_freno_ok(p_cliente bigint, p_uso jsonb default null)
 returns void language sql security definer set search_path to 'public' as $function$
  update org_ig_freno set nivel = case when hasta is null or hasta < now() then 0 else nivel end,
    uso = coalesce(uso, '{}'::jsonb) || coalesce(p_uso, '{}'::jsonb), ultimo_ok_at = now(), actualizado_at = now()
  where cliente_id = p_cliente and clave = 'meta' $function$;

-- ───────────── links únicos ─────────────
create or replace function public.org_crear_link(p_cliente bigint, p_pieza text, p_lead bigint, p_destino text default null, p_auto text default null, p_medium text default 'dm')
 returns text language plpgsql security definer set search_path to 'public' as $function$
declare s text; abc text := 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; d text;
begin
  perform private.exigir(p_cliente);
  d := coalesce(nullif(p_destino,''), (select destino_default from org_clientes where id = p_cliente));
  if d is null then raise exception 'El cliente no tiene destino_default: pasa p_destino (URL de la landing/webinar)'; end if;
  if p_pieza is not null then insert into org_piezas (cliente_id, id, tipo) values (p_cliente, p_pieza, 'otro') on conflict do nothing; end if;
  loop
    s := '';
    for i in 1..6 loop s := s || substr(abc, 1 + floor(random()*length(abc))::int, 1); end loop;
    exit when not exists (select 1 from org_links where slug = s);
  end loop;
  insert into org_links (slug, cliente_id, lead_id, pieza_id, destino, utm_medium, utm_content, automatizacion)
  values (s, p_cliente, p_lead, p_pieza, d, coalesce(p_medium,'dm'), p_pieza, p_auto);
  return s;
end $function$;

-- link de historia / bio / pieza manual (el dashboard lo crea; código hist-<nombre>-AAAA-MM-DD como en WaySuccess)
create or replace function public.org_link_historia(p_cliente bigint, p_nombre text, p_fecha date, p_destino text default null)
 returns table(slug text, codigo text, url text) language plpgsql security definer set search_path to 'public' as $function$
declare n text; c text; s text; z text;
begin
  perform private.exigir(p_cliente);
  n := trim(both '-' from regexp_replace(lower(translate(coalesce(p_nombre,''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z0-9]+', '-', 'g'));
  n := regexp_replace(n, '^hist-', '');
  if n = '' then raise exception 'Pon un nombre para la historia (ej. 001-javi)'; end if;
  if p_fecha is null then raise exception 'Falta la fecha de publicación'; end if;
  c := 'hist-' || n || '-' || to_char(p_fecha, 'YYYY-MM-DD');
  select zona into z from org_clientes where id = p_cliente;
  select l.slug into s from org_links l where l.cliente_id = p_cliente and l.pieza_id = c and l.lead_id is null order by l.creado_at limit 1;
  if s is null then
    insert into org_piezas (cliente_id, id, tipo, titulo, publicado_at) values (p_cliente, c, 'historia', n, (p_fecha + time '12:00') at time zone z)
      on conflict do nothing;
    s := org_crear_link(p_cliente, c, null, p_destino, null, 'organico');
  end if;
  return query select s, c, (select link_base from org_clientes where id = p_cliente) || s;
end $function$;

-- ───────────── uniones y cruces ─────────────
-- registros ↔ leads de IG: por slug (utm_term = link único de una persona), por email/teléfono/usuario
create or replace function public.org_unir_leads(p_cliente bigint) returns integer language plpgsql security definer set search_path to 'public' as $function$
declare n int := 0; m int;
begin
  perform private.exigir(p_cliente);
  update org_registros r set lead_id = k.lead_id from org_links k
   where r.cliente_id = p_cliente and r.lead_id is null and k.slug = r.slug and k.lead_id is not null;
  get diagnostics m = row_count; n := n + m;
  update org_registros r set lead_id = l.id from org_leads l
   where r.cliente_id = p_cliente and l.cliente_id = p_cliente and r.lead_id is null and r.ig_username is not null
     and lower(l.ig_username) = public.org_norm_usuario(r.ig_username);
  get diagnostics m = row_count; n := n + m;
  update org_registros r set lead_id = l.id from org_leads l
   where r.cliente_id = p_cliente and l.cliente_id = p_cliente and r.lead_id is null and r.email is not null and lower(l.email) = lower(r.email);
  get diagnostics m = row_count; n := n + m;
  update org_leads l set email = coalesce(l.email, r.email), telefono = coalesce(l.telefono, r.telefono), nombre = coalesce(l.nombre, r.nombre)
    from org_registros r where r.lead_id = l.id and l.cliente_id = p_cliente;
  update org_leads l set primer_toque_at = t.m from (select lead_id, min(ocurrio_at) m from org_toques where cliente_id = p_cliente group by 1) t
   where t.lead_id = l.id and l.primer_toque_at is distinct from t.m;
  return n;
end $function$;

create or replace function public.org_cruzar_pagos(p_cliente bigint) returns integer language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  perform private.exigir(p_cliente);
  update org_pagos p set registro_id = r.id, lead_id = coalesce(p.lead_id, r.lead_id), cruce = 'email'
    from (select distinct on (lower(email)) id, lead_id, lower(email) e from org_registros where cliente_id = p_cliente and email is not null order by lower(email), recibido_at) r
   where p.cliente_id = p_cliente and p.registro_id is null and p.email is not null and lower(p.email) = r.e;
  update org_pagos p set registro_id = r.id, lead_id = coalesce(p.lead_id, r.lead_id), cruce = 'telefono'
    from (select distinct on (public.org_norm_tel(telefono)) id, lead_id, public.org_norm_tel(telefono) t from org_registros
          where cliente_id = p_cliente and length(public.org_norm_tel(telefono)) >= 8 order by public.org_norm_tel(telefono), recibido_at) r
   where p.cliente_id = p_cliente and p.registro_id is null and public.org_norm_tel(p.telefono) = r.t;
  update org_pagos p set lead_id = l.id, cruce = coalesce(p.cruce, 'email') from org_leads l
   where p.cliente_id = p_cliente and l.cliente_id = p_cliente and p.lead_id is null and p.email is not null and lower(l.email) = lower(p.email);
  update org_pagos p set lead_id = l.id, cruce = coalesce(p.cruce, 'usuario') from org_leads l
   where p.cliente_id = p_cliente and l.cliente_id = p_cliente and p.lead_id is null and p.usuario is not null and lower(l.ig_username) = lower(p.usuario);
  select count(*) into n from org_pagos where cliente_id = p_cliente and registro_id is null and lead_id is null;
  return n;
end $function$;

-- ───────────── reportes para el dashboard (por cliente) ─────────────
-- personas registradas en el período: primera y última pieza (toques de IG + registros), ventas y cobrado
create or replace function public.org_base(p_cliente bigint, desde date, hasta date)
 returns table(persona text, lead_id bigint, nombre text, email text, telefono text, ig_username text, primer_registro timestamptz, registros integer,
   pieza_primera text, pieza_ultima text, slug text, medio text, fuente text, en_cohorte boolean, ventas integer, cobrado numeric)
 language sql stable security definer set search_path to 'public' as $function$
  with c as (select zona z from org_clientes where id = p_cliente and public.is_miembro(p_cliente)),
  r as (
    select r.*, coalesce('L' || r.lead_id, 'E' || lower(r.email), 'T' || public.org_norm_tel(r.telefono), 'R' || r.id) persona
    from org_registros r where r.cliente_id = p_cliente),
  ev as ( -- todos los contactos con pieza: registros + toques de IG de la persona
    select persona, recibido_at at_, coalesce(pieza_id, 'sin-pieza') pieza from r
    union all
    select 'L' || t.lead_id, t.ocurrio_at, t.pieza_id from org_toques t
     where t.cliente_id = p_cliente and t.pieza_id is not null and 'L' || t.lead_id in (select persona from r)),
  pz as (select persona, (array_agg(pieza order by at_))[1] primera, (array_agg(pieza order by at_ desc))[1] ultima from ev group by 1),
  pg as (
    select coalesce('L' || p.lead_id, 'E' || lower(p.email)) persona, count(*) n, sum(coalesce(p.neto_usd, p.monto_usd)) m
    from org_pagos p where p.cliente_id = p_cliente and coalesce(p.estado,'') not in ('refunded','failed','pending','reembolsado','fallido')
    group by 1)
  select r.persona, max(r.lead_id), max(r.nombre), max(r.email), max(r.telefono), max(r.ig_username), min(r.recibido_at), count(*)::int,
    max(pz.primera), max(pz.ultima), (array_agg(r.slug order by r.recibido_at) filter (where r.slug is not null))[1],
    (array_agg(r.utm_medium order by r.recibido_at))[1], (array_agg(r.utm_source order by r.recibido_at))[1],
    (min(r.recibido_at) at time zone (select z from c))::date between desde and hasta,
    coalesce(max(pg.n), 0)::int, coalesce(max(pg.m), 0)
  from r cross join c left join pz on pz.persona = r.persona left join pg on pg.persona = r.persona
  group by r.persona
  having (min(r.recibido_at) at time zone max(c.z))::date <= hasta and (max(r.recibido_at) at time zone max(c.z))::date >= desde
  order by min(r.recibido_at) desc
$function$;

-- por pieza: registros (modelo primero | ultimo | mitad), leads de IG nuevos, clics, vistas, ventas y cobrado (por fecha de pago)
create or replace function public.org_reporte(p_cliente bigint, desde date, hasta date, modelo text default 'primero')
 returns table(pieza text, tipo text, titulo text, registros numeric, leads_ig bigint, clics bigint, views bigint, ventas numeric, cobrado numeric)
 language sql stable security definer set search_path to 'public' as $function$
  with c as (select zona z from org_clientes where id = p_cliente and public.is_miembro(p_cliente)),
  b as (select * from public.org_base(p_cliente, desde, hasta) where en_cohorte),
  w as (
    select pieza_primera pieza, case when modelo = 'ultimo' then 0 when modelo = 'mitad' and pieza_primera <> pieza_ultima then .5 else 1 end::numeric peso, b.persona from b
    union all
    select pieza_ultima, case when modelo = 'ultimo' then 1 else .5 end::numeric, b.persona from b
     where modelo = 'ultimo' or (modelo = 'mitad' and pieza_primera <> pieza_ultima)),
  reg as (select w.pieza, sum(peso) n from w where peso > 0 group by 1),
  todas as (select coalesce(pieza_primera, 'sin-pieza') persona_pieza, coalesce('L' || p.lead_id, 'E' || lower(p.email)) persona, coalesce(p.neto_usd, p.monto_usd) m
            from org_pagos p left join public.org_base(p_cliente, '2000-01-01', '2100-01-01') bb on bb.persona = coalesce('L' || p.lead_id, 'E' || lower(p.email))
            where p.cliente_id = p_cliente and coalesce(p.estado,'') not in ('refunded','failed','pending','reembolsado','fallido')
              and (p.pagado_at at time zone (select z from c))::date between desde and hasta),
  vta as (select persona_pieza pieza, count(*) n, sum(m) m from todas group by 1),
  lig as (select t.pieza_id pieza, count(distinct t.lead_id) n from org_toques t
          where t.cliente_id = p_cliente and t.pieza_id is not null and (t.ocurrio_at at time zone (select z from c))::date between desde and hasta group by 1),
  clk as (select l.pieza_id pieza, count(*) n from org_clics k join org_links l on l.slug = k.slug
          where k.cliente_id = p_cliente and (k.ocurrio_at at time zone (select z from c))::date between desde and hasta group by 1),
  ps as (select pieza from reg union select pieza from vta union select pieza from lig union select pieza from clk)
  select ps.pieza, coalesce(p.tipo, case when ps.pieza ~* '^hist' then 'historia' when ps.pieza ~* 'bio' then 'bio' when ps.pieza = 'sin-pieza' then 'sin origen' else 'otro' end),
    p.titulo, coalesce(reg.n, 0), coalesce(lig.n, 0), coalesce(clk.n, 0), p.views, coalesce(vta.n, 0), coalesce(vta.m, 0)
  from ps cross join c left join org_piezas p on p.cliente_id = p_cliente and p.id = ps.pieza
  left join reg on reg.pieza = ps.pieza left join vta on vta.pieza = ps.pieza left join lig on lig.pieza = ps.pieza left join clk on clk.pieza = ps.pieza
  order by 9 desc, 4 desc, 6 desc
$function$;

create or replace function public.org_links_estado(p_cliente bigint, desde date, hasta date)
 returns table(slug text, url text, pieza_id text, automatizacion text, destino text, creado_at timestamptz, clics bigint, ultimo_clic timestamptz, registros bigint)
 language sql stable security definer set search_path to 'public' as $function$
  select l.slug, c.link_base || l.slug, l.pieza_id, l.automatizacion, l.destino, l.creado_at,
    (select count(*) from org_clics k where k.slug = l.slug and (k.ocurrio_at at time zone c.zona)::date between desde and hasta),
    (select max(k.ocurrio_at) from org_clics k where k.slug = l.slug),
    (select count(*) from org_registros r where r.slug = l.slug)
  from org_links l join org_clientes c on c.id = l.cliente_id
  where l.cliente_id = p_cliente and public.is_miembro(p_cliente) and l.lead_id is null
  order by l.creado_at $function$;

create or replace function public.org_conexiones(p_cliente bigint) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select case when public.is_miembro(p_cliente) then jsonb_build_object(
    'ig_conectada', exists (select 1 from private.ig_cuentas where cliente_id = p_cliente and token is not null),
    'ig_usuario', (select coalesce(i.username, c.ig_username) from org_clientes c left join private.ig_cuentas i on i.cliente_id = c.id where c.id = p_cliente),
    'token_vence', (select vence from private.ig_cuentas where cliente_id = p_cliente),
    'ig_ultimo', (select jsonb_build_object('ok', ok, 'detalle', detalle, 'at', recibido_at) from org_webhook_log where cliente_id = p_cliente and fuente = 'instagram' order by id desc limit 1),
    'sync_ultimo', (select jsonb_build_object('ok', ok, 'detalle', detalle, 'at', recibido_at) from org_webhook_log where cliente_id = p_cliente and fuente = 'ig-sync' order by id desc limit 1),
    'leads_ultimo', (select jsonb_build_object('ok', ok, 'detalle', detalle, 'at', recibido_at) from org_webhook_log where cliente_id = p_cliente and fuente = 'lead-webhook' order by id desc limit 1),
    'whop_ultimo', (select jsonb_build_object('ok', ok, 'detalle', detalle, 'at', recibido_at) from org_webhook_log where cliente_id = p_cliente and fuente = 'whop' order by id desc limit 1),
    'registros', (select count(*) from org_registros where cliente_id = p_cliente),
    'leads_ig', (select count(*) from org_leads where cliente_id = p_cliente),
    'pagos', (select count(*) from org_pagos where cliente_id = p_cliente),
    'pagos_sin_cruzar', (select count(*) from org_pagos where cliente_id = p_cliente and registro_id is null and lead_id is null),
    'clics', (select count(*) from org_clics where cliente_id = p_cliente),
    'piezas_ig', (select count(*) from org_piezas where cliente_id = p_cliente and permalink is not null),
    'mensajes_ok', (select count(*) from org_mensajes where cliente_id = p_cliente and ok)) end $function$;

create or replace function public.org_ig_leads(p_cliente bigint, desde date, hasta date)
 returns table(lead_id bigint, usuario text, nombre text, primer_toque timestamptz, ultimo_toque timestamptz, toques integer, pieza_primera text,
   ultimo_tipo text, ultimo_texto text, link text, registrado boolean, cobrado numeric)
 language sql stable security definer set search_path to 'public' as $function$
  with t as (
    select t.*, row_number() over (partition by lead_id order by ocurrio_at) r1, row_number() over (partition by lead_id order by ocurrio_at desc) r2
    from org_toques t where t.cliente_id = p_cliente)
  select l.id, l.ig_username, l.nombre, min(t.ocurrio_at), max(t.ocurrio_at), count(t.id)::int,
    max(t.pieza_id) filter (where t.r1 = 1), max(t.tipo) filter (where t.r2 = 1), max(t.texto) filter (where t.r2 = 1),
    (select k.slug from org_links k where k.lead_id = l.id order by k.creado_at desc limit 1),
    exists (select 1 from org_registros r where r.lead_id = l.id),
    coalesce((select sum(coalesce(p.neto_usd, p.monto_usd)) from org_pagos p where p.lead_id = l.id), 0)
  from org_leads l join t on t.lead_id = l.id
  where l.cliente_id = p_cliente and public.is_miembro(p_cliente)
  group by l.id
  having (min(t.ocurrio_at))::date <= hasta and (max(t.ocurrio_at))::date >= desde
  order by max(t.ocurrio_at) desc limit 500 $function$;

create or replace function public.org_ig_recorrido(p_cliente bigint, p_lead bigint)
 returns table(at timestamptz, paso text, detalle text, pieza_id text) language sql stable security definer set search_path to 'public' as $function$
  select * from (
    select t.ocurrio_at, t.tipo, t.texto, t.pieza_id from org_toques t where t.lead_id = p_lead and t.cliente_id = p_cliente
    union all
    select m.enviado_at, case when m.ok then 'dm_enviado' else 'dm_fallido' end, coalesce(m.texto, m.error), null from org_mensajes m where m.lead_id = p_lead and m.cliente_id = p_cliente
    union all
    select c.ocurrio_at, 'clic', c.slug, k.pieza_id from org_clics c join org_links k on k.slug = c.slug where k.lead_id = p_lead and k.cliente_id = p_cliente
    union all
    select r.recibido_at, r.evento, coalesce(r.email, r.nombre), r.pieza_id from org_registros r where r.lead_id = p_lead and r.cliente_id = p_cliente
    union all
    select p.pagado_at, 'pago', coalesce(p.neto_usd, p.monto_usd)::text, null from org_pagos p where p.lead_id = p_lead and p.cliente_id = p_cliente
  ) x where public.is_miembro(p_cliente) order by 1 $function$;

create or replace function public.org_ig_seguidores_resumen(p_cliente bigint, desde date, hasta date)
 returns table(cuenta text, nuevos bigint, dias_con_dato bigint, total integer, total_dia date) language sql stable security definer set search_path to 'public' as $function$
  select s.cuenta, sum(s.nuevos) filter (where s.dia between desde and hasta), count(s.nuevos) filter (where s.dia between desde and hasta),
    (array_agg(s.total order by s.dia desc) filter (where s.total is not null))[1], max(s.dia) filter (where s.total is not null)
  from org_ig_seguidores s where s.cliente_id = p_cliente and public.is_miembro(p_cliente) group by s.cuenta $function$;

-- ───────────── automatizaciones ─────────────
create or replace function public.org_automatizaciones_lista(p_cliente bigint)
 returns table(id bigint, nombre text, disparador text, palabras text[], pieza_id text, respuesta_publica text, mensaje text, destino text, activa boolean,
   mensaje_apertura text, boton_apertura text, boton_link text, enviados integer, fallidos integer, links integer, clics bigint, ultimo_envio timestamptz, ultimo_error text)
 language sql stable security definer set search_path to 'public' as $function$
  select a.id, a.nombre, a.disparador, a.palabras, a.pieza_id, a.respuesta_publica, a.mensaje, a.destino, a.activa, a.mensaje_apertura, a.boton_apertura, a.boton_link,
    (select count(*) from org_mensajes m where m.automatizacion_id = a.id and m.ok)::int,
    (select count(*) from org_mensajes m where m.automatizacion_id = a.id and (m.ok is false or m.error2 is not null))::int,
    (select count(*) from org_mensajes m where m.automatizacion_id = a.id and m.link_enviado_at is not null)::int,
    (select count(*) from org_clics c join org_links k on k.slug = c.slug where k.cliente_id = a.cliente_id and k.automatizacion = a.nombre),
    (select max(enviado_at) from org_mensajes m where m.automatizacion_id = a.id),
    (select coalesce(m.error2, m.error) from org_mensajes m where m.automatizacion_id = a.id and (m.ok is false or m.error2 is not null) order by m.enviado_at desc limit 1)
  from org_automatizaciones a where a.cliente_id = p_cliente and public.is_miembro(p_cliente) order by a.id $function$;

-- crear/editar: solo admin de agencia (prender una automatización manda DMs a personas reales)
create or replace function public.org_automatizacion_guardar(p_cliente bigint, p_id bigint, p_nombre text, p_disparador text, p_palabras text[], p_mensaje text,
  p_respuesta text, p_destino text, p_activa boolean, p_pieza text default null, p_apertura text default null, p_boton_apertura text default null, p_boton_link text default null)
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare r bigint;
begin
  if not public.is_admin_agencia() then raise exception 'solo admin de agencia' using errcode = '42501'; end if;
  if coalesce(p_mensaje,'') !~ '\{link\}' and coalesce(p_boton_link,'') = '' then raise exception 'El mensaje tiene que incluir {link} o un botón con el link'; end if;
  if coalesce(p_apertura,'') <> '' and coalesce(p_boton_apertura,'') = '' then raise exception 'El DM de apertura necesita el texto del botón'; end if;
  if p_id is null then
    insert into org_automatizaciones (cliente_id, nombre, disparador, palabras, mensaje, respuesta_publica, destino, activa, pieza_id, mensaje_apertura, boton_apertura, boton_link)
    values (p_cliente, p_nombre, p_disparador, p_palabras, p_mensaje, nullif(p_respuesta,''), nullif(p_destino,''), p_activa, nullif(p_pieza,''),
      nullif(p_apertura,''), nullif(p_boton_apertura,''), nullif(p_boton_link,'')) returning id into r;
  else
    update org_automatizaciones set nombre = p_nombre, disparador = p_disparador, palabras = p_palabras, mensaje = p_mensaje,
      respuesta_publica = nullif(p_respuesta,''), destino = nullif(p_destino,''), activa = p_activa, pieza_id = nullif(p_pieza,''),
      mensaje_apertura = nullif(p_apertura,''), boton_apertura = nullif(p_boton_apertura,''), boton_link = nullif(p_boton_link,'')
    where id = p_id and cliente_id = p_cliente returning id into r;
  end if;
  return r;
end $function$;

create or replace function public.org_auto_asignar(p_auto bigint, p_usuario text)
 returns table(test_id bigint, variante_id bigint, letra text, mensaje_apertura text, boton_apertura text, mensaje text, boton_link text, destino text)
 language plpgsql security definer set search_path to 'public' as $function$
declare t public.org_auto_tests; v public.org_auto_variantes; tot int; r int; acc int := 0;
begin
  if p_usuario is null or p_usuario = '' then return; end if;
  select * into t from org_auto_tests x where x.automatizacion_id = p_auto and x.estado = 'corriendo' limit 1;
  if not found then return; end if;
  select va.* into v from org_auto_asignaciones s join org_auto_variantes va on va.id = s.variante_id where s.test_id = t.id and s.usuario = p_usuario;
  if not found then
    select sum(x.peso) into tot from org_auto_variantes x where x.test_id = t.id and x.peso > 0;
    if coalesce(tot, 0) = 0 then return; end if;
    r := floor(random() * tot)::int;
    for v in select * from org_auto_variantes x where x.test_id = t.id and x.peso > 0 order by x.letra loop
      acc := acc + v.peso; exit when r < acc;
    end loop;
    insert into org_auto_asignaciones (cliente_id, test_id, usuario, variante_id) values (t.cliente_id, t.id, p_usuario, v.id) on conflict do nothing;
    select va.* into v from org_auto_asignaciones s join org_auto_variantes va on va.id = s.variante_id where s.test_id = t.id and s.usuario = p_usuario;
  end if;
  return query select t.id, v.id, v.letra, v.mensaje_apertura, v.boton_apertura, v.mensaje, v.boton_link, v.destino;
end $function$;

-- ───────────── borrado de datos (Meta data deletion callback) ─────────────
create table if not exists private.borrados (
  codigo text primary key, ig_user_id text not null, pedido_at timestamptz not null default now(), leads integer, estado text not null default 'hecho');
-- borra todo lo de un usuario de IG (en todos los clientes): leads (cascada a toques y mensajes), comentarios, asignaciones
create or replace function public.org_borrar_usuario_ig(p_ig_user_id text) returns text language plpgsql security definer set search_path to 'public' as $function$
declare c text := replace(gen_random_uuid()::text,'-',''); n int;
begin
  delete from org_comentarios where ig_user_id = p_ig_user_id;
  delete from org_auto_asignaciones where usuario = p_ig_user_id;
  delete from org_dm_vistos where ig_sender = p_ig_user_id;
  delete from org_leads where ig_user_id = p_ig_user_id;
  get diagnostics n = row_count;
  insert into private.borrados (codigo, ig_user_id, leads) values (c, p_ig_user_id, n);
  return c;
end $function$;
create or replace function public.org_borrado_estado(p_codigo text) returns text language sql stable security definer set search_path to '' as $function$
  select estado from private.borrados where codigo = p_codigo $function$;

-- keep-alive del plan gratis (cron diario)
create or replace function public.org_ping() returns timestamptz language sql security definer set search_path to '' as $function$
  insert into private.config (clave, valor) values ('ultimo_ping', now()::text) on conflict (clave) do update set valor = excluded.valor returning now() $function$;

-- ───────────── permisos de ejecución ─────────────
do $$
declare f record;
  dashboard text[] := array['is_miembro','is_admin_agencia','org_es_servicio','org_mis_clientes','org_lead_secret','org_cliente_crear','org_crear_link','org_link_historia',
    'org_unir_leads','org_cruzar_pagos','org_base','org_reporte','org_links_estado','org_conexiones','org_ig_leads','org_ig_recorrido','org_ig_seguidores_resumen',
    'org_automatizaciones_lista','org_automatizacion_guardar','org_ig_conectar_link','org_norm_usuario','org_norm_tel'];
begin
  for f in select p.oid::regprocedure sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'public' and (p.proname like 'org\_%' or p.proname in ('is_miembro','is_admin_agencia','check_sync_key'))) or n.nspname = 'private' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.nspname = 'public' and f.proname = any(dashboard) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
-- la RLS llama a is_miembro como el usuario: necesita execute (ya dado arriba a authenticated)
