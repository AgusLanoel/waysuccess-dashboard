-- Prueba de aislamiento del front (todo dentro de una transacción que se revierte: no deja datos)
begin;
create temp table res(n serial, k text, v text) on commit drop;
grant all on res to authenticated; grant usage on sequence res_n_seq to authenticated;
insert into org_clientes (slug, nombre) values ('prueba-front-a','Prueba A'), ('prueba-front-b','Prueba B');
insert into org_registros (cliente_id, email, nombre) select id, 'b@ejemplo.com', 'Persona B' from org_clientes where slug='prueba-front-b';
insert into org_automatizaciones (cliente_id, nombre, palabras, mensaje, activa) select id, 'AUTO-B', '{X}', 'hola {link}', false from org_clientes where slug='prueba-front-b';
insert into auth.users (id, aud, role, email, instance_id) values ('11111111-2222-3333-4444-555555555555','authenticated','authenticated','cliente-prueba@ejemplo.invalid','00000000-0000-0000-0000-000000000000');
insert into org_miembros (user_id, cliente_id, rol) select '11111111-2222-3333-4444-555555555555', id, 'cliente' from org_clientes where slug='prueba-front-a';
select set_config('request.jwt.claims', '{"sub":"11111111-2222-3333-4444-555555555555","role":"authenticated"}', true);
set local role authenticated;
do $$
declare a bigint := (select id from org_clientes where slug='prueba-front-a');
        b bigint; x text; nid bigint;
begin
  insert into res(k,v) values ('org_mis_clientes', (select string_agg(slug||':'||rol, ',') from org_mis_clientes()));
  insert into res(k,v) values ('org_clientes visibles', (select string_agg(slug, ',') from org_clientes));
  insert into res(k,v) values ('org_registros visibles', (select count(*)::text from org_registros));
  insert into res(k,v) values ('org_automatizaciones visibles', (select count(*)::text from org_automatizaciones));
  b := 999999; -- el id de B no es visible; se prueba con todos los ids posibles de B vía slug no visible
  insert into res(k,v) values ('id de B visible?', coalesce((select id::text from org_clientes where slug='prueba-front-b'), 'no'));
  reset role; b := (select id from org_clientes where slug='prueba-front-b'); set local role authenticated;
  insert into res(k,v) values ('org_base(B)', (select count(*)::text from org_base(b, '2000-01-01', '2100-01-01')));
  insert into res(k,v) values ('org_reporte(B)', (select count(*)::text from org_reporte(b, '2000-01-01', '2100-01-01')));
  insert into res(k,v) values ('org_automatizaciones_lista(B)', (select count(*)::text from org_automatizaciones_lista(b)));
  insert into res(k,v) values ('org_conexiones(B)', coalesce((select org_conexiones(b))::text, 'null'));
  begin perform org_ig_conectar_link(b); insert into res(k,v) values ('conectar_link(B)', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('conectar_link(B)', 'rechazado: '||sqlerrm); end;
  begin perform org_link_historia(b, 'x', current_date, 'https://e.com'); insert into res(k,v) values ('link_historia(B)', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('link_historia(B)', 'rechazado: '||sqlerrm); end;
  begin perform org_automatizacion_guardar(b, null, 'N', 'comentario', '{X}', 'hola {link}', '', 'https://e.com', false); insert into res(k,v) values ('auto_guardar(B)', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('auto_guardar(B)', 'rechazado: '||sqlerrm); end;
  begin perform org_lead_secret(a); insert into res(k,v) values ('lead_secret(A) como cliente', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('lead_secret(A) como cliente', 'rechazado: '||sqlerrm); end;
  -- reglas nuevas en su propio cliente
  nid := org_automatizacion_guardar(a, null, 'MIA', 'comentario', '{QUIERO}', 'hola {link}', '', 'https://e.com', true);
  insert into res(k,v) values ('cliente crea con activa=true → queda', (select case when activa then 'PRENDIDA (mal)' else 'apagada' end from org_automatizaciones where id = nid));
  begin perform org_automatizacion_guardar(a, nid, 'MIA', 'comentario', '{QUIERO}', 'hola {link}', '', 'https://e.com', true); insert into res(k,v) values ('cliente prende', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('cliente prende', 'rechazado: '||sqlerrm); end;
  begin perform org_automatizacion_guardar(a, nid, 'MIA', 'comentario', '{QUIERO}', 'hola {link}', '', 'https://e.com', false, null, 'abre', 'Un botón de más de veinte'); insert into res(k,v) values ('botón > 20', 'PERMITIDO (mal)'); exception when others then insert into res(k,v) values ('botón > 20', 'rechazado: '||sqlerrm); end;
  reset role; update org_automatizaciones set activa = true where id = nid; set local role authenticated;
  perform org_automatizacion_guardar(a, nid, 'MIA', 'comentario', '{QUIERO}', 'hola de nuevo {link}', '', 'https://e.com', true);
  insert into res(k,v) values ('cliente edita una prendida → queda', (select case when activa then 'prendida (mal)' else 'apagada' end from org_automatizaciones where id = nid));
  insert into res(k,v) values ('link_historia(A)', (select codigo||' '||url from org_link_historia(a, '001 Webinar', current_date, 'https://e.com/webinar')));
end $$;
reset role;
select k, v from res order by n;
rollback;
