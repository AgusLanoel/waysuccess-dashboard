-- 28-11: campo de oportunidad "Origen detallado" (GHL 3c1DjRXSDT2cwTxz8tWz, opportunity.origen_detallado, TEXT).
-- No se toca el campo estándar "source" de la oportunidad (lo leen v_com_opps y las automatizaciones de GHL).
-- Valor: Ads  -> "ADs · <anuncio> · <campaña>" (atribución por anuncio del dashboard)
--        Org. -> "Orgánico · <pieza>" (misma pieza que org_v_contactos: última pieza; directo / referido / bio / historia / reel…)
--        sin dato -> "Sin origen"
-- Lo escribe enriquecer_oportunidades() (cron 12,32,52) con PUT customFields únicamente, solo si cambió.

update settings set value = value || '{"origen": "3c1DjRXSDT2cwTxz8tWz"}'::jsonb where key = 'ghl_opp_enrich_fields';

create or replace function public.org_etiqueta_pieza(p text, p_slug text default null)
returns text language sql stable security definer set search_path = public as $$
  select case
           when p is null or p in ('', 'sin-pieza') then 'sin pieza identificada'
           when p = 'directo' then 'Directo'
           when p like 'ref-%' then 'Referido: ' || substr(p, 5)
           when lower(p) in ('link_in_bio', 'linkinbio') then 'bio @waysuccess_ / link_in_bio'
           when lower(p) like 'bio%' then 'bio / ' || p
           when lower(p) like 'hist%' then 'historia ' || p
           when pz.id is not null then
             initcap(coalesce(pz.tipo, 'post')) || coalesce(' ' || to_char(pz.publicado_at at time zone 'America/Los_Angeles', 'DD-MM'), '')
             || coalesce(' "' || left(regexp_replace(nullif(btrim(pz.titulo), ''), '\s+', ' ', 'g'), 50) || '"', '')
           else p
         end
         || coalesce((select ' · automatización ' || l.automatizacion from org_links l
                      where l.slug = p_slug and l.automatizacion ~* 'jessi|contenido|ganador' limit 1), '')
  from (select 1) x left join org_piezas pz on pz.id = p or pz.ig_media_id = p
  limit 1
$$;

-- Origen por contacto (ids de GHL). Orgánico primero (UTM orgánica gana), después Ads.
create or replace function public.origen_detallado_for(p_ids text[])
returns table(contact_id text, origen text) language sql stable security definer set search_path = public as $$
  with org as (
    select v.contact_id, 'Orgánico · ' || org_etiqueta_pieza(v.pieza_ultima, v.slug) as origen
    from org_v_contactos v where v.origen = 'ghl' and v.contact_id = any(p_ids)
  ), ads as (
    select a.contact_id,
           'ADs' || case when a.other_account then ' (otra cuenta)' else '' end
           || ' · ' || coalesce(m.ad_name, nullif(a.utm_content, ''), 'anuncio sin identificar')
           || ' · ' || coalesce(m.campaign_name, (select max(m2.campaign_name) from meta_ads m2 where m2.campaign_id = a.campaign_id), nullif(a.utm_campaign, ''), 'campaña sin identificar') as origen
    from contact_attribution_for(p_ids) a left join meta_ads m on m.ad_id = a.ad_id
    where a.is_paid
  )
  select i, left(coalesce(org.origen, ads.origen, 'Sin origen'), 300)
  from unnest(p_ids) i left join org on org.contact_id = i left join ads on ads.contact_id = i
$$;

-- Oportunidades del pipeline Closers creadas desde el 01-11 con su origen calculado y el valor actual en GHL.
create or replace function public.opp_origen_pendientes(p_desde timestamptz default '2026-11-01', p_limite int default 120)
returns table(id text, origen text, origen_actual text) language sql stable security definer set search_path = public as $$
  with o as (
    select o.id, o.contact_id, o.cf ->> (select value ->> 'origen' from settings where key = 'ghl_opp_enrich_fields') as actual
    from ghl_opportunities o
    where o.pipeline_id = 'kW8pBFCaVVZJ1pw9okvh' and o.created_at >= p_desde and o.contact_id is not null
  ), d as (select * from origen_detallado_for((select array_agg(distinct contact_id) from o)))
  select o.id, d.origen, o.actual from o join d on d.contact_id = o.contact_id
  where d.origen is distinct from o.actual
  limit p_limite
$$;

revoke all on function public.org_etiqueta_pieza(text, text), public.origen_detallado_for(text[]), public.opp_origen_pendientes(timestamptz, int) from public, anon, authenticated;

create or replace function public.enriquecer_oportunidades()
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare
  f jsonb := (select value from settings where key = 'ghl_opp_enrich_fields');
  ops jsonb;
  ops_origen jsonb;
  r bigint;
begin
  select jsonb_agg(jsonb_build_object('method', 'PUT', 'path', '/opportunities/' || e.id, 'body',
           jsonb_build_object('customFields', (
             select jsonb_agg(x) from (
               select jsonb_build_object('id', f ->> 'negocio', 'field_value', e.negocio) x where e.negocio is not null and e.negocio is distinct from e.negocio_actual
               union all
               select jsonb_build_object('id', f ->> 'facturacion', 'field_value', e.facturacion) where e.facturacion is not null and e.facturacion is distinct from e.facturacion_actual
               union all
               select jsonb_build_object('id', f ->> 'costo', 'field_value', e.costo) where e.costo is not null and e.costo is distinct from e.costo_actual
             ) y))))
    into ops
  from (select * from v_opp_enriquecer e
        where (e.negocio is not null and e.negocio is distinct from e.negocio_actual)
           or (e.facturacion is not null and e.facturacion is distinct from e.facturacion_actual)
           or (e.costo is not null and e.costo is distinct from e.costo_actual)
        limit 120) e;
  -- 28-11: Origen detallado (solo ese campo, solo si cambió). Mira las creadas en los últimos 30 días.
  select jsonb_agg(jsonb_build_object('method', 'PUT', 'path', '/opportunities/' || p.id, 'body',
           jsonb_build_object('customFields', jsonb_build_array(jsonb_build_object('id', f ->> 'origen', 'field_value', p.origen)))))
    into ops_origen
  from opp_origen_pendientes(now() - interval '30 days', 60) p;
  if ops_origen is not null then r := private.call_fn('ghl-write', jsonb_build_object('ops', ops_origen)); end if;
  if ops is null then return r; end if;
  return private.call_fn('ghl-write', jsonb_build_object('ops', ops));
end $function$;
