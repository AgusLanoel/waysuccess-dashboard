-- Log de eventos sin cliente (para edge functions vía service_role) + crons equivalentes a WaySuccess + ping diario.
create or replace function public.org_log_sistema(p_fuente text, p_ok boolean, p_detalle text, p_payload jsonb default null)
 returns void language sql security definer set search_path to '' as $function$
  insert into private.log_sistema (fuente, ok, detalle, payload) values (p_fuente, p_ok, left(p_detalle, 300), p_payload) $function$;
revoke execute on function public.org_log_sistema(text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.org_log_sistema(text, boolean, text, jsonb) to service_role;

-- crons (mismos horarios que iqiyhl; cada función recorre los clientes activos)
do $$
declare j text;
begin
  foreach j in array array['org-ig-respuestas','org-ig-sync','org-ig-comentarios','org-ig-seguidores','org-ping-diario','org-limpieza'] loop
    if exists (select 1 from cron.job where jobname = j) then perform cron.unschedule(j); end if;
  end loop;
end $$;
select cron.schedule('org-ig-respuestas', '* * * * *', $$select private.call_fn('ig-respuestas', '{}'::jsonb)$$);
select cron.schedule('org-ig-sync', '17 * * * *', $$select private.call_fn('ig-sync', '{}'::jsonb)$$);
select cron.schedule('org-ig-comentarios', '41 * * * *', $$select private.call_fn('ig-comentarios', '{}'::jsonb)$$);
select cron.schedule('org-ig-seguidores', '30 13 * * *', $$select private.call_fn('ig-seguidores', '{}'::jsonb)$$);
-- plan gratis: actividad diaria (base + una llamada a una edge function) para que el proyecto no se pause
select cron.schedule('org-ping-diario', '0 12 * * *', $$select public.org_ping(); select net.http_get('https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/go/ping')$$);
-- limpieza: logs de más de 60 días y tokens OAuth vencidos
select cron.schedule('org-limpieza', '30 9 * * 0', $$delete from public.org_webhook_log where recibido_at < now() - interval '60 days'; delete from private.log_sistema where recibido_at < now() - interval '60 days'; delete from private.oauth_tokens where vence < now() - interval '1 day'$$);

select jobname, schedule, active from cron.job order by jobname;
