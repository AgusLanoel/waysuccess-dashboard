// ig-sync MULTI-CLIENTE (04-12-2026, cron cada hora). Por cada cliente activo con token: trae posts, reels e historias con
// métricas → org_piezas; completa usuario/nombre de leads que escribieron por DM; renueva el token largo de Instagram Login
// (IGAA…, dura 60 días; se renueva si vence en < 20 días) y une registros ↔ leads (org_unir_leads) y pagos (org_cruzar_pagos).
// Solo LEE de Meta. Auth: x-sync-key. Body {"cliente": <id>} → solo ese cliente.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Cli = { cliente_id: number; slug: string; token: string; ig_user_id: string; username: string | null; token_expira: string | null };
const G_IG = "https://graph.instagram.com";
const G_FB = "https://graph.facebook.com/v23.0";

async function ig(G: string, path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(path.startsWith("http") ? path : `${G}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${path.split("?")[0].replace(/access_token=[^&]+/, "")}: ${j.error?.message ?? r.status}`);
  return j;
}
const tipoDe = (m: any) =>
  m.media_product_type === "STORY" ? "historia" : m.media_product_type === "REELS" ? "reel" : m.media_type === "CAROUSEL_ALBUM" ? "carrusel" : "post";

async function insights(G: string, id: string, tipo: string, t: string) {
  const sets = tipo === "historia" ? ["views,reach,shares,replies", "reach,replies"] : ["views,reach,saved,shares", "reach,saved,shares", "reach,saved"];
  for (const metric of sets) {
    try {
      const j = await ig(G, `${id}/insights`, t, { metric });
      const o: Record<string, number> = {};
      for (const d of j.data ?? []) o[d.name] = d.values?.[0]?.value ?? d.total_value?.value ?? 0;
      return o;
    } catch { /* probar con menos métricas */ }
  }
  return null;
}

async function porCliente(c: Cli) {
  const res = { piezas: 0, insights: 0, usuarios: 0, unidos: 0, renovado: false, error: null as string | null };
  let t = c.token;
  const G = t.startsWith("EAA") ? G_FB : G_IG;
  const yo = t.startsWith("EAA") ? c.ig_user_id : "me";
  try {
    // renovación del token largo de Instagram Login
    if (G === G_IG && (!c.token_expira || new Date(c.token_expira).getTime() - Date.now() < 20 * 864e5)) {
      try {
        const r = await ig(G, "refresh_access_token", t, { grant_type: "ig_refresh_token" });
        await sb.rpc("org_ig_token_set", { p_cliente: c.cliente_id, p_token: r.access_token, p_expira: new Date(Date.now() + (r.expires_in ?? 5184000) * 1000).toISOString(), p_user: null, p_username: null });
        t = r.access_token; res.renovado = true;
      } catch (e) { console.error("refresh", c.slug, String(e)); }
    }
    const F = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,media_url,thumbnail_url";
    const media: any[] = [];
    let j = await ig(G, `${yo}/media`, t, { fields: F, limit: "50" });
    for (let pag = 0; ; pag++) {
      media.push(...(j.data ?? []));
      const next = j.paging?.next ?? null;
      if (!next || pag >= 5) break;
      j = await ig(G, next, t);
    }
    try { media.push(...((await ig(G, `${yo}/stories`, t, { fields: F })).data ?? [])); } catch (e) { console.error("stories", String(e)); }

    const { data: prev } = await sb.from("org_piezas").select("id, insights_at").eq("cliente_id", c.cliente_id).like("id", "ig-%");
    const vist = new Map((prev ?? []).map((p: any) => [p.id, p]));
    let llamadas = 0;
    for (const m of media) {
      const id = `ig-${m.id}`, tipo = tipoDe(m);
      const row: Record<string, unknown> = {
        cliente_id: c.cliente_id, id, ig_media_id: m.id, tipo, cuenta: c.username, permalink: m.permalink, publicado_at: m.timestamp,
        caption: m.caption ?? null, titulo: (m.caption ?? "").split("\n")[0].slice(0, 90) || null,
        likes: m.like_count ?? null, comentarios: m.comments_count ?? null, media_url: m.media_url ?? null, thumbnail_url: m.thumbnail_url ?? m.media_url ?? null,
      };
      const p: any = vist.get(id);
      const edadDias = (Date.now() - new Date(m.timestamp).getTime()) / 864e5;
      const cada = edadDias < 60 ? 6 * 36e5 : 7 * 864e5;
      if (llamadas < 80 && (!p?.insights_at || Date.now() - new Date(p.insights_at).getTime() > cada)) {
        llamadas++;
        const i = await insights(G, m.id, tipo, t);
        if (i) { Object.assign(row, { views: i.views ?? null, alcance: i.reach ?? null, guardados: i.saved ?? null, compartidos: i.shares ?? null, insights_at: new Date().toISOString() }); res.insights++; }
      }
      const { error } = await sb.from("org_piezas").upsert(row, { onConflict: "cliente_id,id" });
      if (error) console.error("pieza", id, error.message); else res.piezas++;
    }
    const { data: sinUser } = await sb.from("org_leads").select("id, ig_user_id").eq("cliente_id", c.cliente_id).is("ig_username", null).not("ig_user_id", "is", null).limit(40);
    for (const l of sinUser ?? []) {
      try {
        const u = await ig(G, l.ig_user_id, t, { fields: "username,name" });
        await sb.from("org_leads").update({ ig_username: u.username ?? null, nombre: u.name ?? null }).eq("id", l.id);
        res.usuarios++;
      } catch { /* sin permiso para ese usuario */ }
    }
  } catch (e) { res.error = String(e).slice(0, 300); }
  const { data: n } = await sb.rpc("org_unir_leads", { p_cliente: c.cliente_id });
  res.unidos = (n as number) ?? 0;
  await sb.rpc("org_cruzar_pagos", { p_cliente: c.cliente_id });
  await sb.from("org_webhook_log").insert({ cliente_id: c.cliente_id, fuente: "ig-sync", ok: !res.error, detalle: JSON.stringify(res).slice(0, 300) });
  return res;
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { data: clientes } = await sb.rpc("org_ig_clientes_activos");
  const out: Record<string, unknown> = {};
  for (const c of (clientes as Cli[]) ?? []) {
    if (body?.cliente && Number(body.cliente) !== c.cliente_id) continue;
    out[c.slug] = await porCliente(c);
  }
  // clientes sin Instagram conectado igual cruzan registros ↔ pagos
  const { data: todos } = await sb.from("org_clientes").select("id, slug").eq("activo", true);
  for (const c of todos ?? []) {
    if (out[c.slug] || (body?.cliente && Number(body.cliente) !== c.id)) continue;
    await sb.rpc("org_unir_leads", { p_cliente: c.id });
    await sb.rpc("org_cruzar_pagos", { p_cliente: c.id });
    out[c.slug] = "sin Instagram conectado: solo cruces";
  }
  return Response.json(out);
});
