// go MULTI-CLIENTE (04-12-2026): /go/<slug> registra el clic (org_clics con cliente_id) y redirige (302) al destino del
// link con los UTM: utm_content = pieza, utm_term = slug (une el clic con el registro que llega por lead-webhook).
// Igual que go v5 de WaySuccess; si el slug no existe, redirige a FALLBACK_URL (secreto opcional) o responde 404.
// Orgánico: nunca CAPI.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FALLBACK = (Deno.env.get("FALLBACK_URL") ?? "").trim();
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|whatsapp|telegram|preview|headless|lighthouse|curl|python|axios|go-http|wget/i;
const noHay = () => FALLBACK ? Response.redirect(FALLBACK, 302) : new Response("link no encontrado", { status: 404 });

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const slug = (url.searchParams.get("s") ?? parts[parts.length - 1] ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
  if (!slug || slug === "go") return noHay();
  const { data: link } = await sb.from("org_links").select("*").eq("slug", slug).maybeSingle();
  if (!link) return noHay();

  const ua = req.headers.get("user-agent") ?? "";
  if (!BOT.test(ua) && req.method === "GET") {
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    const { error } = await sb.from("org_clics").insert({
      cliente_id: link.cliente_id, slug, movil: /Mobi|Android|iPhone/i.test(ua), pais: req.headers.get("cf-ipcountry") ?? req.headers.get("x-vercel-ip-country") ?? null,
      referer: (req.headers.get("referer") ?? "").slice(0, 200) || null, ua_hash: ip || ua ? await sha(ip + "|" + ua) : null,
    });
    if (error) console.error("go clic", error.message);
    if (link.lead_id) {
      await sb.from("org_toques").insert({ cliente_id: link.cliente_id, lead_id: link.lead_id, pieza_id: link.pieza_id, tipo: "clic", nivel: "A", texto: slug }).then(({ error: e }) => e && console.error("go toque", e.message));
    }
  }
  let dest: URL;
  try { dest = new URL(link.destino); } catch { return noHay(); }
  const set = (k: string, v: string | null) => { if (v) dest.searchParams.set(k, v); };
  set("utm_source", link.utm_source); set("utm_medium", link.utm_medium); set("utm_campaign", link.utm_campaign);
  set("utm_content", link.utm_content ?? link.pieza_id); set("utm_term", slug);
  return new Response(null, { status: 302, headers: { Location: dest.toString(), "Cache-Control": "no-store" } });
});
