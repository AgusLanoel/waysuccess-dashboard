// ig-oauth (04-12-2026): "Conectar Instagram" tipo ManyChat con Business Login for Instagram (app JessiK Ai).
//   1) El dashboard (miembro logueado) llama rpc org_ig_conectar_link(<cliente>) → URL .../ig-oauth/start?c=<slug>&t=<token de un uso, 15 min>
//   2) start: valida el token y redirige a instagram.com/oauth/authorize con los permisos y un state firmado (HMAC).
//   3) callback: verifica el state, consume el token, canjea code → token corto → token largo (60 días), lee /me
//      (user_id = id de la cuenta profesional = entry.id de los webhooks, username), guarda en private.ig_cuentas y
//      org_clientes, suscribe la cuenta a los webhooks (comments, messages, messaging_postbacks) y redirige a OAUTH_EXITO_URL
//      (o muestra un texto si no está configurada).
// Secretos: IG_APP_ID, IG_APP_SECRET (app de Instagram de JessiK Ai). Redirect URI a registrar en la app:
//   https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-oauth/callback
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_ID = (Deno.env.get("IG_APP_ID") ?? "").trim();
const APP_SECRET = (Deno.env.get("IG_APP_SECRET") ?? "").trim();
const REDIRECT = "https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-oauth/callback";
const EXITO = (Deno.env.get("OAUTH_EXITO_URL") ?? "").trim();
const SCOPES = "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments,instagram_business_manage_insights";
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)));
const texto = (t: string, status = 200) => new Response(t, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

async function firma(s: string) {
  const { data: clave } = await sb.rpc("org_oauth_clave");
  const k = await crypto.subtle.importKey("raw", enc.encode(String(clave ?? "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(s)));
}
function safeEq(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const sistema = (ok: boolean, detalle: string) => sb.rpc("org_log_sistema", { p_fuente: "ig-oauth", p_ok: ok, p_detalle: detalle.slice(0, 300), p_payload: null });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const ruta = url.pathname.split("/").filter(Boolean).pop();
  if (!APP_ID || (ruta === "callback" && !APP_SECRET)) return texto("Falta configurar IG_APP_ID / IG_APP_SECRET en el proyecto.", 503);

  if (ruta === "start") {
    const c = url.searchParams.get("c") ?? "", t = url.searchParams.get("t") ?? "";
    const { data: cid } = await sb.rpc("org_oauth_validar", { p_slug: c, p_token: t, p_consumir: false });
    if (!cid) return texto("Link vencido o inválido. Vuelve al panel y toca «Conectar Instagram» otra vez.", 400);
    const cuerpo = b64u(enc.encode(JSON.stringify({ c, t, ts: Date.now() })));
    const state = `${cuerpo}.${await firma(cuerpo)}`;
    const a = new URL("https://www.instagram.com/oauth/authorize");
    a.searchParams.set("enable_fb_login", "0");
    a.searchParams.set("force_reauth", "true");
    a.searchParams.set("client_id", APP_ID);
    a.searchParams.set("redirect_uri", REDIRECT);
    a.searchParams.set("response_type", "code");
    a.searchParams.set("scope", SCOPES);
    a.searchParams.set("state", state);
    return new Response(null, { status: 302, headers: { Location: a.toString(), "Cache-Control": "no-store" } });
  }

  if (ruta === "callback") {
    if (url.searchParams.get("error")) return texto(`Instagram no autorizó la conexión (${url.searchParams.get("error_reason") ?? url.searchParams.get("error")}). Puedes volver a intentarlo desde el panel.`, 400);
    const [cuerpo, sig] = (url.searchParams.get("state") ?? "").split(".");
    if (!cuerpo || !sig || !safeEq(sig, await firma(cuerpo))) return texto("Estado inválido.", 400);
    let st: { c: string; t: string; ts: number };
    try { st = JSON.parse(deB64u(cuerpo)); } catch { return texto("Estado inválido.", 400); }
    if (Date.now() - st.ts > 20 * 60e3) return texto("La conexión tardó demasiado. Vuelve a intentarlo desde el panel.", 400);
    const { data: cid } = await sb.rpc("org_oauth_validar", { p_slug: st.c, p_token: st.t, p_consumir: true });
    if (!cid) return texto("Link vencido o ya usado. Vuelve a intentarlo desde el panel.", 400);
    const code = (url.searchParams.get("code") ?? "").replace(/#_$/, "");
    try {
      // code → token corto
      const r1 = await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body: new URLSearchParams({ client_id: APP_ID, client_secret: APP_SECRET, grant_type: "authorization_code", redirect_uri: REDIRECT, code }) });
      const j1: any = await r1.json().catch(() => ({}));
      const corto = j1.access_token ?? j1.data?.[0]?.access_token;
      if (!corto) throw new Error(`canje del code: ${j1.error_message ?? j1.error?.message ?? r1.status}`);
      // token corto → largo (60 días)
      const u2 = new URL("https://graph.instagram.com/access_token");
      u2.searchParams.set("grant_type", "ig_exchange_token"); u2.searchParams.set("client_secret", APP_SECRET); u2.searchParams.set("access_token", corto);
      const j2: any = await (await fetch(u2)).json().catch(() => ({}));
      if (!j2.access_token) throw new Error(`token largo: ${j2.error?.message ?? "sin token"}`);
      const largo = j2.access_token as string;
      const vence = new Date(Date.now() + (j2.expires_in ?? 5184000) * 1000).toISOString();
      // cuenta
      const j3: any = await (await fetch(`https://graph.instagram.com/v23.0/me?fields=user_id,username&access_token=${encodeURIComponent(largo)}`)).json().catch(() => ({}));
      if (!j3.user_id && !j3.id) throw new Error(`/me: ${j3.error?.message ?? "sin id"}`);
      const igId = String(j3.user_id ?? j3.id);
      // ¿esa cuenta ya está conectada a otro cliente?
      const { data: otro } = await sb.from("org_clientes").select("id, slug").eq("ig_user_id", igId).neq("id", cid).maybeSingle();
      if (otro) throw new Error(`la cuenta @${j3.username} ya está conectada al cliente ${otro.slug}`);
      const { error: eSet } = await sb.rpc("org_ig_token_set", { p_cliente: cid, p_token: largo, p_expira: vence, p_user: igId, p_username: j3.username ?? null });
      if (eSet) throw new Error(`guardar token: ${eSet.message}`);
      // suscribir la cuenta a los webhooks de la app
      const r4 = await fetch(`https://graph.instagram.com/v23.0/me/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks&access_token=${encodeURIComponent(largo)}`, { method: "POST" });
      const j4: any = await r4.json().catch(() => ({}));
      const sus = j4.success ? "suscrita a webhooks" : `suscripción falló: ${j4.error?.message ?? r4.status}`;
      await sb.from("org_webhook_log").insert({ cliente_id: cid, fuente: "ig-oauth", ok: !!j4.success, detalle: `conectada @${j3.username} (${igId}) · ${sus}`.slice(0, 200) });
      if (EXITO) { const e = new URL(EXITO); e.searchParams.set("ig", "conectado"); e.searchParams.set("c", st.c); return Response.redirect(e.toString(), 302); }
      return texto(`Listo: Instagram @${j3.username} quedó conectado${j4.success ? "" : " (falta la suscripción a webhooks: avisa a la agencia)"}. Ya puedes cerrar esta pestaña.`);
    } catch (e) {
      await sistema(false, `cliente ${st.c}: ${String(e)}`);
      await sb.from("org_webhook_log").insert({ cliente_id: cid, fuente: "ig-oauth", ok: false, detalle: String(e).slice(0, 200) });
      return texto(`No se pudo conectar Instagram: ${String(e).replace(/^Error: /, "")}. Vuelve a intentarlo desde el panel.`, 502);
    }
  }
  return texto("ig-oauth: rutas /start y /callback", 404);
});
