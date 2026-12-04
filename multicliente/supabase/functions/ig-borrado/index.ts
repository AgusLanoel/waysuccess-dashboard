// ig-borrado (04-12-2026): callbacks de Meta para App Review.
//   POST /functions/v1/ig-borrado            → "Data Deletion Request" (signed_request). Borra los datos del usuario de IG
//                                              (leads → toques y mensajes en cascada, comentarios, asignaciones A/B) y, si es la
//                                              cuenta conectada de un cliente, su token. Responde {url, confirmation_code}.
//   POST /functions/v1/ig-borrado/deauth     → "Deauthorize callback": quita el token de la cuenta que desconectó la app.
//   GET  /functions/v1/ig-borrado?codigo=<c> → estado del pedido de borrado (texto).
// signed_request = <firma b64url>.<payload b64url>, firma = HMAC-SHA256(payload, app secret). Se acepta IG_APP_SECRET o META_APP_SECRET.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SECRETS = [Deno.env.get("IG_APP_SECRET"), Deno.env.get("META_APP_SECRET")].map((s) => (s ?? "").trim()).filter(Boolean);
const URL_BASE = "https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-borrado";
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)));

async function leer(sr: string): Promise<any | null> {
  const [sig, payload] = sr.split(".");
  if (!sig || !payload) return null;
  for (const s of SECRETS) {
    const k = await crypto.subtle.importKey("raw", enc.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const want = b64u(await crypto.subtle.sign("HMAC", k, enc.encode(payload)));
    if (want.length === sig.length && [...want].every((ch, i) => ch === sig[i])) { try { return JSON.parse(deB64u(payload)); } catch { return null; } }
  }
  return null;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    const c = url.searchParams.get("codigo") ?? "";
    const { data } = await sb.rpc("org_borrado_estado", { p_codigo: c });
    return new Response(data ? `Pedido de borrado ${c}: ${data}. Los datos asociados a tu cuenta de Instagram fueron eliminados.` : "Código no encontrado.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const form = await req.formData().catch(() => null);
  const sr = String(form?.get("signed_request") ?? "");
  const d = await leer(sr);
  if (!d?.user_id) {
    await sb.rpc("org_log_sistema", { p_fuente: "ig-borrado", p_ok: false, p_detalle: SECRETS.length ? "signed_request inválido" : "falta IG_APP_SECRET", p_payload: null });
    return new Response(JSON.stringify({ error: "signed_request inválido" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const uid = String(d.user_id);
  // si es una cuenta conectada (cliente), se quita su token en ambos casos
  const { data: cli } = await sb.from("org_clientes").select("id").eq("ig_user_id", uid).maybeSingle();
  if (cli) await sb.rpc("org_ig_token_set", { p_cliente: cli.id, p_token: null, p_expira: null, p_user: null, p_username: null });
  if (url.pathname.endsWith("/deauth")) {
    await sb.rpc("org_log_sistema", { p_fuente: "ig-borrado", p_ok: true, p_detalle: `deauth ${uid}${cli ? " (cliente " + cli.id + ")" : ""}`, p_payload: null });
    return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
  }
  const { data: codigo, error } = await sb.rpc("org_borrar_usuario_ig", { p_ig_user_id: uid });
  if (error) return new Response(JSON.stringify({ error: "no se pudo borrar" }), { status: 500, headers: { "Content-Type": "application/json" } });
  await sb.rpc("org_log_sistema", { p_fuente: "ig-borrado", p_ok: true, p_detalle: `borrado ${uid} → ${codigo}`, p_payload: null });
  return new Response(JSON.stringify({ url: `${URL_BASE}?codigo=${codigo}`, confirmation_code: codigo }), { headers: { "Content-Type": "application/json" } });
});
