-- 28-11 (TODO DEL PIPELINE): Orgánico deja de sumar "cobrado" desde sheet_calls (hoja Llamadas).
-- org_ig_leads.cobrado = $Efectivo recolectado de las oportunidades Ganadas del contacto + pagos 2do–5to cobrados (v_com_pagos).
-- org_ig_recorrido: los hitos "pago" salen de la oportunidad Ganada (fecha de cierre) y de v_com_pagos.
-- Aplicado con replace() sobre la definición viva (ver migración org_cobrado_desde_ghl):
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.org_ig_leads(date,date)'::regprocedure);
  n := replace(d, $x$coalesce((select sum(s.cobrado) from sheet_calls s where s.contact_id = l.ghl_contact_id and coalesce(s.cobrado,0) > 0), 0)$x$,
    $x$coalesce((select sum(coalesce(nullif(g.cf->>'cQtlWKYlLm99Xe2r6mHQ','')::numeric,0)) from ghl_opportunities g where g.contact_id = l.ghl_contact_id and g.status = 'won'), 0)
    + coalesce((select sum(p.monto) from v_com_pagos p where p.contact_id = l.ghl_contact_id and p.fecha <= current_date and coalesce(p.estado,'Cobrada') not in ('Pendiente','Vencida','Fallida')), 0)$x$);
  if n = d then raise exception 'org_ig_leads sin cambio'; end if;
  execute n;
  d := pg_get_functiondef('public.org_ig_recorrido(bigint)'::regprocedure);
  n := replace(d, $x$select s.call_date::timestamptz, 'pago', s.cobrado::text, null from org_leads l join sheet_calls s on s.contact_id = l.ghl_contact_id
      where l.id = p_lead and coalesce(s.cobrado,0) > 0$x$,
    $x$select coalesce(nullif(g.cf->>'UmC8dTOZuUAU5xkYxNLN','')::date::timestamptz, g.last_status_change_at), 'pago', (g.cf->>'cQtlWKYlLm99Xe2r6mHQ'), null
      from org_leads l join ghl_opportunities g on g.contact_id = l.ghl_contact_id
      where l.id = p_lead and g.status = 'won' and coalesce(nullif(g.cf->>'cQtlWKYlLm99Xe2r6mHQ','')::numeric,0) > 0
    union all
    select p.fecha::timestamptz, 'pago', p.monto::text, null from org_leads l join v_com_pagos p on p.contact_id = l.ghl_contact_id
      where l.id = p_lead and p.monto > 0 and p.fecha <= current_date and coalesce(p.estado,'Cobrada') not in ('Pendiente','Vencida','Fallida')$x$);
  if n = d then raise exception 'org_ig_recorrido sin cambio'; end if;
  execute n;
end $$;
