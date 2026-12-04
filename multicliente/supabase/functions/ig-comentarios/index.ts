// ig-comentarios MULTI-CLIENTE (04-12-2026, cron cada hora). Trae comentarios (y respuestas) de los posts/reels de los
// últimos N días de cada cliente activo → org_comentarios. Solo LEE de Meta (no responde). Sin la "atribución recuperada"
// de WaySuccess (depende de GHL). Auth: x-sync-key. Body opcional {"dias": 21, "max_llamadas": 300, "cliente": <id>}.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Cli = { cliente_id: number; slug: string; token: string; ig_user_id: string; username: string | null };
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const F = "id,text,timestamp,username,from{id,username}";

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  const dias = Math.min(Math.max(Number(body.dias) || 21, 1), 120);
  const maxLlamadas = Math.min(Math.max(Number(body.max_llamadas) || 300, 10), 1500);
  const { data: clientes } = await sb.rpc("org_ig_clientes_activos");
  const out: Record<string, unknown> = {};
  for (const c of (clientes as Cli[]) ?? []) {
    if (body?.cliente && Number(body.cliente) !== c.cliente_id) continue;
    let llamadas = 0, frenado: string | null = null;
    const get = async (url: string): Promise<any> => {
      for (let intento = 0; ; intento++) {
        if (llamadas >= maxLlamadas) { frenado = "tope de llamadas"; return null; }
        llamadas++;
        const r = await fetch(url);
        for (const h of ["x-app-usage", "x-business-use-case-usage"]) {
          const nums = ((r.headers.get(h) ?? "").match(/"(call_count|total_cputime|total_time)"\s*:\s*(\d+)/g) ?? []).map((s) => +s.split(":")[1]);
          if (nums.some((n) => n >= 85)) frenado = `uso de la API ${Math.max(...nums)} %`;
        }
        const j = await r.json().catch(() => ({}));
        if (r.ok && !j.error) return j;
        const code = j.error?.code;
        if (!([4, 17, 32, 613].includes(code) || r.status === 429 || r.status >= 500) || intento >= 3) throw new Error(`${code ?? r.status}: ${j.error?.message ?? "error"}`);
        await espera([2000, 6000, 15000][intento]);
      }
    };
    const res = { piezas: 0, comentarios: 0, errores: 0, llamadas: 0, frenado: null as string | null, error: null as string | null };
    try {
      const G = c.token.startsWith("EAA") ? "https://graph.facebook.com/v23.0" : "https://graph.instagram.com";
      const desde = new Date(Date.now() - dias * 864e5).toISOString();
      const { data: piezas } = await sb.from("org_piezas").select("id, ig_media_id, comentarios").eq("cliente_id", c.cliente_id)
        .like("id", "ig-%").neq("tipo", "historia").gte("publicado_at", desde).order("publicado_at", { ascending: false });
      for (const p of piezas ?? []) {
        if (frenado) break;
        if (!p.ig_media_id || !(p.comentarios > 0)) continue;
        const filas: Record<string, unknown>[] = [];
        const meter = (x: any, parent: string | null) => {
          const user = x.username ?? x.from?.username ?? null;
          filas.push({ id: x.id, cliente_id: c.cliente_id, pieza_id: p.id, ig_media_id: p.ig_media_id, parent_id: parent, ig_user_id: x.from?.id ?? null,
            username: user, usuario_norm: user ? String(user).toLowerCase() : null, texto: x.text ?? null, ocurrio_at: x.timestamp,
            propio: (user ?? "").toLowerCase() === (c.username ?? "").toLowerCase() || x.from?.id === c.ig_user_id, traido_at: new Date().toISOString() });
        };
        try {
          let url: string | null = `${G}/${p.ig_media_id}/comments?fields=${encodeURIComponent(`${F},replies.limit(50){${F}}`)}&limit=50&access_token=${c.token}`;
          let pag = 0;
          while (url && pag++ < 20) {
            const j = await get(url);
            if (!j) break;
            for (const x of j.data ?? []) { meter(x, null); for (const r of x.replies?.data ?? []) meter(r, x.id); }
            url = j.paging?.next ?? null;
          }
        } catch (e) { res.errores++; console.error("comentarios", p.id, String(e)); }
        for (let i = 0; i < filas.length; i += 500) {
          const { error } = await sb.from("org_comentarios").upsert(filas.slice(i, i + 500), { onConflict: "id" });
          if (error) res.errores++;
        }
        res.piezas++; res.comentarios += filas.length;
      }
    } catch (e) { res.error = String(e).slice(0, 300); }
    res.llamadas = llamadas; res.frenado = frenado;
    await sb.from("org_webhook_log").insert({ cliente_id: c.cliente_id, fuente: "ig-comentarios", ok: !res.error, detalle: JSON.stringify(res).slice(0, 300) });
    out[c.slug] = res;
  }
  return Response.json(out);
});
