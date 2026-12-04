// whop-webhook MULTI-CLIENTE (opcional, 04-12-2026): POST /functions/v1/whop-webhook?c=<slug del cliente>
// Pagos de Whop del cliente → org_pagos (cliente_id) y cruce con registros/leads (email, teléfono, usuario).
// Firma con el secreto del cliente (private.cliente_secretos.whop_secret; se carga por SQL, nunca en archivos).
// Formatos: Standard Webhooks (webhook-id/timestamp/signature) o el viejo X-Whop-Signature t=,v1=. Igual que whop-webhook v6.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const enc = new TextEncoder();
function b64(buf: ArrayBuffer) { return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function hmac(keyBytes: Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
function safeEq(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function verify(req: Request, body: string, S: string): Promise<string> {
  if (!S) return "sin_secreto";
  const id = req.headers.get("webhook-id"), ts = req.headers.get("webhook-timestamp"), sig = req.headers.get("webhook-signature");
  if (id && ts && sig) {
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return "vencido";
    const keys: Uint8Array[] = [enc.encode(S)];
    for (const raw of [S, S.replace(/^(whsec_|ws_)/, "")]) { try { keys.push(fromB64(raw)); } catch { /* no es base64 */ } }
    keys.push(enc.encode(S.replace(/^(whsec_|ws_)/, "")));
    for (const k of keys) {
      const want = b64(await hmac(k, `${id}.${ts}.${body}`));
      if (sig.split(" ").some((s) => safeEq(s.replace(/^v1,/, ""), want))) return "ok";
    }
    return "firma";
  }
  const old = req.headers.get("x-whop-signature");
  if (old) {
    const m = Object.fromEntries(old.split(",").map((p) => p.split("=") as [string, string]));
    if (!m.t || !m.v1) return "firma";
    return safeEq(hex(await hmac(enc.encode(S), `${m.t}.${body}`)), m.v1) ? "ok" : "firma";
  }
  return "sin_firma";
}
const num = (v: unknown) => { const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN; return Number.isFinite(n) ? n : null; };
const ts = (v: unknown) => typeof v === "number" ? new Date(v > 1e12 ? v : v * 1000).toISOString() : typeof v === "string" && v ? new Date(v).toISOString() : null;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const slug = (new URL(req.url).searchParams.get("c") ?? "").toLowerCase();
  const { data: cs } = await sb.rpc("org_cliente_por_slug", { p_slug: slug });
  const c = (cs as any[])?.[0];
  const body = await req.text();
  let j: any = null; try { j = JSON.parse(body); } catch { /* */ }
  if (!c) { await sb.rpc("org_log_sistema", { p_fuente: "whop", p_ok: false, p_detalle: `cliente '${slug}' no existe`, p_payload: null }); return new Response("cliente", { status: 404 }); }
  const v = await verify(req, body, String(c.whop_secret ?? "").trim());
  const ok = v === "ok";
  const accion = j?.type ?? j?.action ?? j?.event ?? "?";
  await sb.from("org_webhook_log").insert({ cliente_id: c.id, fuente: "whop", ok, detalle: `${accion} · ${v}`.slice(0, 80), payload: ok ? null : j });
  if (!ok) return new Response(JSON.stringify({ error: v }), { status: 401 });
  const d = j?.data ?? {};
  if (!/payment/.test(String(accion)) || !d.id) return new Response(JSON.stringify({ ok: true, ignorado: accion }));
  const u = d.user ?? d.member?.user ?? {};
  const row = {
    id: `${c.id}:${d.id}`, cliente_id: c.id, fuente: "whop", estado: d.status ?? String(accion).replace(/^payment\./, ""),
    monto_usd: num(d.final_amount ?? d.total ?? d.amount ?? d.subtotal), neto_usd: num(d.amount_after_fees ?? d.settlement_amount ?? d.net_amount),
    email: (u.email ?? d.email ?? d.billing_email ?? null)?.toLowerCase() ?? null, nombre: u.name ?? d.billing_address?.name ?? null,
    usuario: u.username ?? null, telefono: d.billing_address?.phone ?? u.phone ?? null,
    plan_id: d.plan_id ?? d.plan?.id ?? null, producto: d.product?.title ?? d.product_id ?? d.product?.id ?? null,
    pagado_at: ts(d.paid_at ?? d.created_at), raw: j,
  };
  const { error } = await sb.from("org_pagos").upsert(row, { onConflict: "id" });
  if (error) { console.error("whop upsert", error.message); return new Response(JSON.stringify({ error: "guardar" }), { status: 500 }); }
  await sb.rpc("org_cruzar_pagos", { p_cliente: c.id });
  return new Response(JSON.stringify({ ok: true }));
});
