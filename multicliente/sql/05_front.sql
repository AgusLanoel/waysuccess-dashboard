-- 05 · Front para clientes (04-12-2026)
-- Automatizaciones: un miembro del cliente puede crear y editar las suyas, pero NO prenderlas.
--   · nueva creada por un cliente → siempre apagada
--   · un cliente edita una prendida → se apaga (la vuelve a prender la agencia después de revisarla)
--   · un cliente puede apagar; prender solo admin_agencia (prender manda DMs a personas reales)
create or replace function public.org_automatizacion_guardar(p_cliente bigint, p_id bigint, p_nombre text, p_disparador text, p_palabras text[], p_mensaje text,
  p_respuesta text, p_destino text, p_activa boolean, p_pieza text default null, p_apertura text default null, p_boton_apertura text default null, p_boton_link text default null)
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare r bigint; adm boolean := public.is_admin_agencia(); actual org_automatizaciones; act boolean;
begin
  perform private.exigir(p_cliente);
  if coalesce(p_mensaje,'') !~ '\{link\}' and coalesce(p_boton_link,'') = '' then raise exception 'El mensaje tiene que incluir {link} o un botón con el link'; end if;
  if coalesce(p_apertura,'') <> '' and coalesce(p_boton_apertura,'') = '' then raise exception 'El DM de apertura necesita el texto del botón'; end if;
  if char_length(coalesce(p_boton_apertura,'')) > 20 or char_length(coalesce(p_boton_link,'')) > 20 then raise exception 'Los textos de botón tienen como máximo 20 caracteres'; end if;
  if p_id is null then
    act := adm and coalesce(p_activa, false);
    insert into org_automatizaciones (cliente_id, nombre, disparador, palabras, mensaje, respuesta_publica, destino, activa, pieza_id, mensaje_apertura, boton_apertura, boton_link)
    values (p_cliente, p_nombre, p_disparador, p_palabras, p_mensaje, nullif(p_respuesta,''), nullif(p_destino,''), act, nullif(p_pieza,''),
      nullif(p_apertura,''), nullif(p_boton_apertura,''), nullif(p_boton_link,'')) returning id into r;
  else
    select * into actual from org_automatizaciones where id = p_id and cliente_id = p_cliente;
    if not found then raise exception 'Automatización no encontrada'; end if;
    if adm then act := coalesce(p_activa, false);
    elsif coalesce(p_activa, false) and not actual.activa then raise exception 'solo admin de agencia';
    elsif actual.activa and (actual.nombre, actual.disparador, actual.palabras, actual.mensaje, coalesce(actual.respuesta_publica,''), coalesce(actual.destino,''), coalesce(actual.pieza_id,''),
          coalesce(actual.mensaje_apertura,''), coalesce(actual.boton_apertura,''), coalesce(actual.boton_link,''))
       is distinct from (p_nombre, p_disparador, p_palabras, p_mensaje, coalesce(p_respuesta,''), coalesce(p_destino,''), coalesce(p_pieza,''),
          coalesce(p_apertura,''), coalesce(p_boton_apertura,''), coalesce(p_boton_link,'')) then act := false;
    else act := coalesce(p_activa, false) and actual.activa;
    end if;
    update org_automatizaciones set nombre = p_nombre, disparador = p_disparador, palabras = p_palabras, mensaje = p_mensaje,
      respuesta_publica = nullif(p_respuesta,''), destino = nullif(p_destino,''), activa = act, pieza_id = nullif(p_pieza,''),
      mensaje_apertura = nullif(p_apertura,''), boton_apertura = nullif(p_boton_apertura,''), boton_link = nullif(p_boton_link,'')
    where id = p_id and cliente_id = p_cliente returning id into r;
  end if;
  return r;
end $function$;
revoke all on function public.org_automatizacion_guardar(bigint, bigint, text, text, text[], text, text, text, boolean, text, text, text, text) from public, anon;
grant execute on function public.org_automatizacion_guardar(bigint, bigint, text, text, text[], text, text, text, boolean, text, text, text, text) to authenticated;
