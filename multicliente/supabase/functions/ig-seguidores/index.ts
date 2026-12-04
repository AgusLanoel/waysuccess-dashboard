// ig-seguidores MULTI-CLIENTE (04-12-2026, cron diario). Seguidores ganados por día (follower_count, últimos 30 días) y total
// del día (followers_count) de la cuenta de IG de cada cliente activo → org_ig_seguidores. Solo LEE de Meta. Auth: x-sync-key.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Cli = { cliente_id: number; slug: string; token: string; ig_user_id: string; username: string | null };

async function ig(G: string, path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(`${G}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${path}: ${j.error?.message ?? r.status}`);
  return j;
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const { data: clientes } = await sb.rpc("org_ig_clientes_activos");
  const out: Record<string, unknown> = {};
  for (const c of (clientes as (Cli & { zona?: string })[]) ?? []) {
    const { data: cz } = await sb.from("org_clientes").select("zona").eq("id", c.cliente_id).single();
    const zona = cz?.zona ?? "America/Santiago";
    const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: zona });
    const G = c.token.startsWith("EAA") ? "https://graph.facebook.com/v23.0" : "https://graph.instagram.com";
    const id = c.token.startsWith("EAA") ? c.ig_user_id : "me";
    try {
      const info = await ig(G, id, c.token, { fields: "username,followers_count" });
      const user = info.username ?? c.username ?? c.slug;
      const hasta = Math.floor(Date.now() / 1000), desde = hasta - 29 * 86400;
      const filas = new Map<string, { nuevos: number | null; total: number | null; vacio?: boolean }>();
      const serie = await ig(G, `${id}/insights`, c.token, { metric: "follower_count", period: "day", since: String(desde), until: String(hasta) });
      for (const v of serie.data?.[0]?.values ?? []) {
        const d = dia(new Date(new Date(v.end_time).getTime() - 3600_000));
        const n = Number(v.value ?? 0);
        const reciente = Date.now() - new Date(v.end_time).getTime() < 2 * 86400_000;
        filas.set(d, n === 0 && reciente ? { nuevos: null, total: null, vacio: true } : { nuevos: n, total: null });
      }
      const hoy = dia(new Date());
      filas.set(hoy, { ...(filas.get(hoy) ?? { nuevos: null }), total: info.followers_count ?? null });
      for (const [d, f] of filas) {
        const upd: Record<string, unknown> = { cliente_id: c.cliente_id, cuenta: user, ig_user_id: c.ig_user_id, dia: d, actualizado_at: new Date().toISOString() };
        if (f.nuevos != null || f.vacio) upd.nuevos = f.nuevos;
        if (f.total != null) upd.total = f.total;
        const { error } = await sb.from("org_ig_seguidores").upsert(upd, { onConflict: "cliente_id,dia" });
        if (error) throw new Error(error.message);
      }
      out[c.slug] = { dias: [...filas.values()].filter((f) => f.nuevos != null).length, total: info.followers_count ?? null };
      await sb.from("org_webhook_log").insert({ cliente_id: c.cliente_id, fuente: "ig-seguidores", ok: true, detalle: JSON.stringify(out[c.slug]) });
    } catch (e) {
      out[c.slug] = { error: String(e).slice(0, 200) };
      await sb.from("org_webhook_log").insert({ cliente_id: c.cliente_id, fuente: "ig-seguidores", ok: false, detalle: String(e).slice(0, 200) });
    }
  }
  return Response.json(out);
});
