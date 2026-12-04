// ig-webhook MULTI-CLIENTE (04-12-2026). Copia del ig-webhook v16 de WaySuccess (iqiyhl) con:
// - El cliente se resuelve por entry.id (id de la cuenta de IG) → org_clientes / private.ig_cuentas (rpc org_ig_cliente_por_ig).
//   Cada cliente usa SU token. Una cuenta desconocida se registra en private.log_sistema y no se procesa.
// - Todas las filas llevan cliente_id. Links: <link_base del cliente><slug> (por defecto la función go de este proyecto).
// - Recibe el webhook directo de Meta o reenviado por el ig-webhook de producción (mismo body crudo + X-Hub-Signature-256:
//   misma app = mismo secreto, la firma sigue siendo válida).
// - Sin el "reenvío" por límite de Meta (en WaySuccess no tiene cron); el freno es por cliente (_shared/freno.ts).
// GET = verificación de Meta (IG_VERIFY_TOKEN). POST = firma con IG_APP_SECRET o META_APP_SECRET.
// Solo responde con automatizaciones ACTIVAS del cliente (por defecto ninguna).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { frenado, frenoCliente, frenoOk, LimiteMeta, meta } from "../_shared/freno.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const VERIFY = (Deno.env.get("IG_VERIFY_TOKEN") || "jessik-organico-2026").trim();
const SECRETS = [Deno.env.get("IG_APP_SECRET"), Deno.env.get("META_APP_SECRET")].map((s) => (s ?? "").trim()).filter(Boolean);
const enc = new TextEncoder();

type Cliente = { cliente_id: number; slug: string; token: string | null; ig_user_id: string; username: string | null; link_base: string; destino_default: string | null };
let C: Cliente; // cliente del entry que se está procesando

async function firmaOk(req: Request, body: string) {
  const h = req.headers.get("x-hub-signature-256") ?? "";
  if (!SECRETS.length || !h.startsWith("sha256=")) return false;
  const got = h.slice(7);
  for (const s of SECRETS) {
    const k = await crypto.subtle.importKey("raw", enc.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const want = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(body)))).map((x) => x.toString(16).padStart(2, "0")).join("");
    if (got.length !== want.length) continue;
    let r = 0; for (let i = 0; i < got.length; i++) r |= got.charCodeAt(i) ^ want.charCodeAt(i);
    if (r === 0) return true;
  }
  return false;
}
const logSistema = (ok: boolean, detalle: string, payload?: unknown) => sb.rpc("org_log_sistema", { p_fuente: "ig-webhook", p_ok: ok, p_detalle: detalle.slice(0, 300), p_payload: payload ?? null });
const log = (ok: boolean, detalle: string, payload?: unknown) => sb.from("org_webhook_log").insert({ cliente_id: C.cliente_id, fuente: "instagram", ok, detalle: detalle.slice(0, 200), payload: payload ?? null });

async function lead(igId: string, username?: string | null) {
  const { data } = await sb.from("org_leads").upsert({ cliente_id: C.cliente_id, ig_user_id: igId, ...(username ? { ig_username: username } : {}) }, { onConflict: "cliente_id,ig_user_id" }).select("id, ig_username").single();
  return data as { id: number; ig_username: string | null } | null;
}
async function piezaPorMedia(mediaId?: string | null, tipoIg?: string | null) {
  if (!mediaId) return null;
  const { data } = await sb.from("org_piezas").select("id").eq("cliente_id", C.cliente_id).eq("ig_media_id", mediaId).maybeSingle();
  if (data) return data.id as string;
  const tipo = /REEL/i.test(tipoIg ?? "") ? "reel" : /STORY/i.test(tipoIg ?? "") ? "historia" : "post";
  const id = `ig-${mediaId}`;
  await sb.from("org_piezas").upsert({ cliente_id: C.cliente_id, id, ig_media_id: mediaId, tipo }, { onConflict: "cliente_id,id" });
  return id;
}
async function piezaPorPalabra(texto?: string | null) {
  const m = (texto ?? "").toUpperCase().match(/\b([A-ZÑ]{3,})[- ]?(\d{2,3})\b/);
  if (!m) return null;
  const { data } = await sb.from("org_piezas").select("id").eq("cliente_id", C.cliente_id).ilike("palabra_clave", `${m[1]}${m[2]}`).maybeSingle();
  return (data?.id as string) ?? null;
}
async function toque(t: Record<string, unknown>) {
  const { error } = await sb.from("org_toques").insert({ cliente_id: C.cliente_id, ...t });
  if (error && !/duplicate/.test(error.message)) console.error("ig toque", error.message);
}

// ───────── automatizaciones (igual que WaySuccess v16) ─────────
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const coincide = (palabras: string[], texto: string): string | null => {
  if (!palabras?.length) return "";
  const t = ` ${norm(texto).replace(/[^A-Z0-9Ñ]+/g, " ")} `;
  return palabras.find((p) => t.includes(` ${norm(p).trim()} `)) ?? null;
};
const corto = (t: string) => { if (t.length <= 20) return t; const c = t.slice(0, 20); return (c.lastIndexOf(" ") > 8 ? c.slice(0, c.lastIndexOf(" ")) : c).replace(/[,\s]+$/, ""); };
const base = (t: string) => (t.startsWith("EAA") ? "https://graph.facebook.com/v23.0" : "https://graph.instagram.com");
async function get(path: string) {
  const t = C.token;
  if (!t) throw new Error("falta token de IG del cliente");
  return await meta(sb, `${base(t)}/${path}`, { headers: { Authorization: `Bearer ${t}` } }, "ig-webhook GET");
}
async function post(path: string, body: unknown) {
  const t = C.token;
  if (!t) throw new Error("falta token de IG del cliente");
  // token de Instagram Login (IGAA…) → graph.instagram.com/me; token de Facebook (EAA…) → graph.facebook.com/<id de la cuenta>
  return await meta(sb, `${base(t)}/${path.replace(/^me\//, t.startsWith("EAA") ? `${C.ig_user_id}/` : "me/")}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(body) }, path.endsWith("/replies") ? "ig-webhook respuesta pública" : "ig-webhook DM");
}

async function saludoDe(igsid: string | null, username: string | null): Promise<{ nombre: string; tipo: string; usuario?: string | null }> {
  let name: string | null = null, user = username;
  if (igsid) {
    try { const p = await get(`${igsid}?fields=name,username`); name = p?.name ?? null; user = p?.username ?? user; }
    catch (e) { console.error("nombre", String(e)); }
  }
  try {
    const { data, error } = await sb.rpc("org_nombre_pila", { p_name: name, p_username: user });
    const r = (data as any[])?.[0];
    if (!error && r) return { nombre: String(r.nombre ?? ""), tipo: String(r.tipo), usuario: user };
  } catch (e) { console.error("org_nombre_pila", String(e)); }
  return { nombre: "", tipo: "sin_nombre", usuario: user };
}

async function varianteDe(autoId: number, usuario: string | null) {
  if (!usuario) return null;
  try {
    const { data, error } = await sb.rpc("org_auto_asignar", { p_auto: autoId, p_usuario: usuario });
    if (error) { console.error("org_auto_asignar", error.message); return null; }
    return ((data as any[])?.[0] ?? null) as { test_id: number; variante_id: number; letra: string; mensaje_apertura: string | null; boton_apertura: string | null; mensaje: string | null; boton_link: string | null; destino: string | null } | null;
  } catch (e) { console.error("org_auto_asignar", String(e)); return null; }
}

const EN_ESPERA = "en espera: límite de Meta (freno)";

async function mandar(o: { a: any; slug: string; palabra: string; sal: { nombre: string; tipo: string; usuario?: string | null }; filaId: number; comentarioId?: string; senderId?: string }) {
  const { a, slug, palabra, sal } = o;
  const LINK = C.link_base;
  const nombre = sal.nombre;
  const nomUsu = nombre || (sal.usuario ? `@${sal.usuario}` : "");
  const llenar = (m: string) => String(m ?? "").replaceAll("{link}", LINK + slug).replaceAll("{nombre_o_usuario}", nomUsu).replaceAll("{nombre}", nombre).replaceAll("{palabra}", (palabra || "").toUpperCase()).replace(/[ \t]+([!,.])/g, "$1");
  const recipient = o.comentarioId ? { comment_id: o.comentarioId } : { id: o.senderId };
  let error: string | null = null;
  let texto = llenar(a.mensaje);
  let paso = 1;
  let limite = false;
  try {
    if (a.mensaje_apertura && a.boton_apertura) {
      texto = llenar(a.mensaje_apertura);
      const titulos = [String(a.boton_apertura), corto(String(a.boton_apertura))].filter((t, i, arr) => arr.indexOf(t) === i);
      const intentos = [
        { text: texto.slice(0, 1000), quick_replies: [{ content_type: "text", title: corto(String(a.boton_apertura)), payload: `AUTO2:${o.filaId}` }] },
        ...titulos.map((title) => ({ attachment: { type: "template", payload: { template_type: "button", text: texto.slice(0, 640), buttons: [{ type: "postback", title, payload: `AUTO2:${o.filaId}` }] } } })),
      ];
      let enviado = false;
      for (const message of intentos) {
        try { await post("me/messages", { recipient, message }); enviado = true; break; }
        catch (e1) { console.error("apertura", String(e1)); error = String(e1).slice(0, 300); if (e1 instanceof LimiteMeta) { limite = true; break; } }
      }
      if (enviado) error = null;
      else if (limite) throw new LimiteMeta(error ?? "límite");
      else {
        texto = `${texto}\n\n${llenar(a.mensaje).replace(LINK + slug, "").trim()}\n${a.boton_link ? a.boton_link + ": " : ""}${LINK + slug}`;
        await post("me/messages", { recipient, message: { text: texto.slice(0, 1000) } });
        error = null;
        paso = 2;
      }
    } else {
      await post("me/messages", { recipient, message: { text: texto } });
      paso = 2;
    }
    if (o.comentarioId && a.respuesta_publica) {
      try { await post(`${o.comentarioId}/replies`, { message: a.respuesta_publica }); } catch (e) { console.error("respuesta pública", String(e)); }
    }
  } catch (e) { error = String(e).slice(0, 300); limite = limite || e instanceof LimiteMeta; }
  return { texto, error, paso: error ? 1 : paso, limite };
}

async function automatizar(o: { disparador: "comentario" | "dm" | "historia"; texto: string; pieza: string | null; lead: { id: number; ig_username: string | null }; comentarioId?: string; senderId?: string; igId?: string; eventoId: string }) {
  const { data: autos } = await sb.from("org_automatizaciones").select("*").eq("cliente_id", C.cliente_id).eq("activa", true).eq("disparador", o.disparador);
  for (const a0 of autos ?? []) {
    if (a0.pieza_id && a0.pieza_id !== o.pieza) continue;
    const palabra = coincide(a0.palabras, o.texto);
    if (palabra === null) continue;
    const { data: fila, error: dup } = await sb.from("org_mensajes").insert({ cliente_id: C.cliente_id, lead_id: o.lead.id, automatizacion_id: a0.id, comentario_id: o.eventoId, tipo: o.disparador, ig_sender: o.senderId ?? o.igId ?? null, username: o.lead.ig_username }).select("id").single();
    if (dup || !fila) continue;
    const v = await varianteDe(a0.id, o.senderId ?? o.igId ?? null);
    const a = v ? { ...a0, mensaje_apertura: v.mensaje_apertura ?? a0.mensaje_apertura, boton_apertura: v.boton_apertura ?? a0.boton_apertura, mensaje: v.mensaje ?? a0.mensaje, boton_link: v.boton_link ?? a0.boton_link, destino: v.destino ?? a0.destino } : a0;
    const pieza = o.pieza ?? `auto-${a.nombre.toLowerCase()}`;
    if (!o.pieza) await sb.from("org_piezas").upsert({ cliente_id: C.cliente_id, id: pieza, tipo: "dm", titulo: `Automatización ${a.nombre}` }, { onConflict: "cliente_id,id", ignoreDuplicates: true });
    const { data: slug, error: eLink } = await sb.rpc("org_crear_link", { p_cliente: C.cliente_id, p_pieza: pieza, p_lead: o.lead.id, p_destino: a.destino, p_auto: a.nombre, p_medium: o.disparador === "comentario" ? "comentario" : "dm" });
    if (eLink || !slug) { await sb.from("org_mensajes").update({ ok: false, error: `link: ${eLink?.message ?? "sin slug"}`.slice(0, 300) }).eq("id", fila.id); break; }
    if (v) await sb.from("org_links").update({ variante_id: v.variante_id, variante: v.letra }).eq("slug", slug);
    if ((await frenado(sb)).frenado) {
      await sb.from("org_mensajes").update({ slug, ok: false, error: EN_ESPERA, paso: 1, ...(v ? { variante_id: v.variante_id, test_id: v.test_id } : {}) }).eq("id", fila.id);
      break;
    }
    const sal = await saludoDe(o.senderId ?? o.igId ?? null, o.lead.ig_username);
    const r = await mandar({ a, slug, palabra, sal, filaId: fila.id, comentarioId: o.comentarioId, senderId: o.senderId });
    await sb.from("org_mensajes").update({ slug, texto: r.texto, ok: !r.error, error: r.limite ? EN_ESPERA + " · " + r.error : r.error, paso: r.paso, saludo: sal.tipo, ...(v ? { variante_id: v.variante_id, test_id: v.test_id } : {}), ...(r.paso === 2 && !r.error ? { link_enviado_at: new Date().toISOString() } : {}) }).eq("id", fila.id);
    break; // una automatización por evento
  }
}

async function procesarEntry(e: any) {
  for (const ch of e.changes ?? []) {
    const v = ch.value ?? {};
    if ((ch.field === "comments" || ch.field === "live_comments") && v.from?.id && String(v.from.id) !== String(e.id)) {
      const L = await lead(String(v.from.id), v.from.username);
      if (!L) continue;
      const pieza = await piezaPorMedia(v.media?.id, v.media?.media_product_type);
      await toque({ lead_id: L.id, pieza_id: pieza, tipo: v.media?.ad_id ? "anuncio" : "comentario", nivel: "A", ig_event_id: `c:${v.id}`, texto: String(v.text ?? "").slice(0, 500), ocurrio_at: new Date().toISOString() });
      if (!v.parent_id) await automatizar({ disparador: "comentario", texto: String(v.text ?? ""), pieza, lead: L, comentarioId: String(v.id), igId: String(v.from.id), eventoId: `c:${v.id}` });
    }
  }
  for (const m of e.messaging ?? []) {
    const msg = m.message;
    if (!msg && !m.referral && !m.postback) continue;
    if (msg?.is_echo || !m.sender?.id || String(m.sender.id) === String(e.id)) continue;
    const L = await lead(String(m.sender.id));
    if (!L) continue;
    const at = new Date(m.timestamp ?? Date.now()).toISOString();
    const id = `m:${msg?.mid ?? m.timestamp}`;
    const texto = String(msg?.text ?? m.postback?.title ?? "");
    const payload = m.postback?.payload ?? msg?.quick_reply?.payload ?? null;
    // el link del paso 2 lo manda SOLO ig-respuestas (cron cada minuto); acá se registra el toque
    if (payload || msg?.text) {
      const { count: pendiente } = await sb.from("org_mensajes").select("id", { count: "exact", head: true }).eq("cliente_id", C.cliente_id).eq("paso", 1).or(`lead_id.eq.${L.id},ig_sender.eq.${m.sender.id}`);
      if (pendiente || /^AUTO2:/.test(payload ?? "")) { await toque({ lead_id: L.id, tipo: "dm_respuesta", nivel: "B", ig_event_id: id, texto: texto.slice(0, 500), ocurrio_at: at }); continue; }
    }
    const ref = m.referral ?? msg?.referral;
    if (ref?.ad_id) { await toque({ lead_id: L.id, tipo: "anuncio", nivel: "A", ig_event_id: id, texto: `ad ${ref.ad_id}`, ocurrio_at: at }); continue; }
    if (msg?.reply_to?.story?.id) {
      const pieza = await piezaPorMedia(msg.reply_to.story.id, "STORY");
      await toque({ lead_id: L.id, pieza_id: pieza, tipo: "historia", nivel: "A", ig_event_id: id, texto: texto.slice(0, 500), ocurrio_at: at });
      await automatizar({ disparador: "historia", texto, pieza, lead: L, senderId: String(m.sender.id), eventoId: id });
      continue;
    }
    const share = (msg?.attachments ?? []).find((a: any) => ["share", "ig_reel", "reel", "story_mention"].includes(a.type));
    if (share) {
      const mid = share.payload?.reel_video_id ?? share.payload?.id ?? null;
      await toque({ lead_id: L.id, pieza_id: await piezaPorMedia(mid, share.type === "story_mention" ? "STORY" : "REEL"), tipo: share.type === "story_mention" ? "historia" : "compartido", nivel: "B", ig_event_id: id, texto: share.payload?.url?.slice(0, 300) ?? null, ocurrio_at: at });
      continue;
    }
    const p = await piezaPorPalabra(texto);
    const { count } = await sb.from("org_toques").select("id", { count: "exact", head: true }).eq("lead_id", L.id);
    if (p) await toque({ lead_id: L.id, pieza_id: p, tipo: "dm_kw", nivel: "B", ig_event_id: id, texto: texto.slice(0, 500), ocurrio_at: at });
    else if (!count) await toque({ lead_id: L.id, tipo: "dm_frio", nivel: "C", ig_event_id: id, texto: texto.slice(0, 500), ocurrio_at: at });
    if (texto) await automatizar({ disparador: "dm", texto, pieza: p, lead: L, senderId: String(m.sender.id), eventoId: id });
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && VERIFY && url.searchParams.get("hub.verify_token") === VERIFY;
    await logSistema(!!ok, ok ? "verificación OK" : "verificación rechazada (token distinto)");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("forbidden", { status: 403 });
  }
  const body = await req.text();
  const reenviado = req.headers.get("x-reenviado-por") ?? "";
  let j: any = null; try { j = JSON.parse(body); } catch { /* */ }
  if (!(await firmaOk(req, body))) {
    await logSistema(false, `${SECRETS.length ? "firma no coincide" : "falta IG_APP_SECRET"}${reenviado ? " (reenviado " + reenviado + ")" : ""}`, j);
    return new Response("firma", { status: 401 });
  }
  for (const e of j?.entry ?? []) {
    const { data } = await sb.rpc("org_ig_cliente_por_ig", { p_ig_user_id: String(e.id ?? "") });
    const c = (data as Cliente[])?.[0];
    if (!c) { await logSistema(false, `cuenta de IG sin cliente: ${e.id}`, { object: j.object, entry: [e] }); continue; }
    C = c;
    frenoCliente(c.cliente_id);
    try { await procesarEntry(e); await frenoOk(sb); await log(true, `ok${reenviado ? " (reenviado)" : ""}`); }
    catch (err) { console.error("ig procesar", String(err)); await log(false, String(err), { entry: [e] }); }
  }
  return new Response("EVENT_RECEIVED");
});
