// ig-respuestas MULTI-CLIENTE (04-12-2026). Paso 2 de las automatizaciones por sondeo (cron cada minuto), como el v6 de
// WaySuccess: a quien respondió el DM de apertura se le manda el DM con su link único (escrito en el texto; IG no muestra
// botones de plantilla). Recorre los clientes activos con token; cada uno con su token, su freno y su cursor de bandeja.
// Sin el "recupero" de WaySuccess (depende del quiz y de GHL). Recordatorio único opcional (apagado por defecto).
// Auth: x-sync-key. Body {"cliente": <id>} → solo ese cliente.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { frenado, frenoCliente, frenoOk, LimiteMeta, meta } from "../_shared/freno.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Cli = { cliente_id: number; slug: string; token: string; ig_user_id: string; link_base: string };

const base = (t: string) => (t.startsWith("EAA") ? "https://graph.facebook.com/v23.0" : "https://graph.instagram.com");
const cuenta = (c: Cli) => (c.token.startsWith("EAA") ? c.ig_user_id : "me");
async function enviar(c: Cli, body: unknown) {
  await meta(sb, `${base(c.token)}/${cuenta(c)}/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.token}` }, body: JSON.stringify(body) }, "ig-respuestas DM");
}
export function textoLink(a: any, link: string, nombre = "") {
  const raw = String(a?.mensaje ?? "");
  let m = raw.replaceAll("{nombre_o_usuario}", nombre).replaceAll("{nombre}", nombre).replaceAll("{palabra}", "").replace(/[ \t]+([!,.])/g, "$1").trim();
  if (nombre && !raw.includes("{nombre}") && /^\p{L}/u.test(m)) m = `${nombre}, ${m.charAt(0).toLowerCase()}${m.slice(1)}`;
  if (m.includes("{link}")) return m.replaceAll("{link}", link);
  return `${m}\n\n👉 ${a?.boton_link ? a.boton_link + ": " : ""}${link}`;
}
async function nombrePaso2(c: Cli, igsid: string, username: string | null) {
  let name: string | null = null, user = username;
  try {
    const j: any = await meta(sb, `${base(c.token)}/${igsid}?fields=name,username`, { headers: { Authorization: `Bearer ${c.token}` } }, "ig-respuestas perfil");
    name = j.name ?? null; user = j.username ?? user;
  } catch { /* sin nombre */ }
  try {
    const { data, error } = await sb.rpc("org_nombre_pila", { p_name: name, p_username: user });
    const x = (data as any[])?.[0];
    if (!error && x) return { nombre: String(x.nombre ?? ""), tipo: String(x.tipo) };
  } catch { /* sin nombre */ }
  return { nombre: "", tipo: "sin_nombre" };
}
async function textosDe(autoId: number, varianteId: number | null, cache: Map<string, any>) {
  const k = `${autoId}:${varianteId ?? ""}`;
  if (cache.has(k)) return cache.get(k);
  const a = (await sb.from("org_automatizaciones").select("*").eq("id", autoId).single()).data;
  let r = a;
  if (varianteId && a) {
    const { data: v } = await sb.from("org_auto_variantes").select("*").eq("id", varianteId).maybeSingle();
    if (v) r = { ...a, mensaje_apertura: v.mensaje_apertura ?? a.mensaje_apertura, boton_apertura: v.boton_apertura ?? a.boton_apertura, mensaje: v.mensaje ?? a.mensaje, boton_link: v.boton_link ?? a.boton_link };
  }
  cache.set(k, r);
  return r;
}
const corto = (t: string) => { if (t.length <= 20) return t; const c = t.slice(0, 20); return (c.lastIndexOf(" ") > 8 ? c.slice(0, c.lastIndexOf(" ")) : c).replace(/[,\s]+$/, ""); };

async function porCliente(c: Cli) {
  frenoCliente(c.cliente_id);
  const fr = await frenado(sb);
  if (fr.frenado) return { frenado: fr };
  const desde = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { data: pend } = await sb.from("org_mensajes").select("id, slug, ig_sender, username, enviado_at, automatizacion_id, variante_id, tipo, recordatorio_at, respondio_at")
    .eq("cliente_id", c.cliente_id).eq("paso", 1).eq("ok", true).not("slug", "is", null).not("ig_sender", "is", null).gte("enviado_at", desde).order("id", { ascending: false });
  if (!pend?.length) return { pendientes: 0 };

  const { data: lec } = await sb.from("org_ig_freno").select("ultimo_ok_at").eq("cliente_id", c.cliente_id).eq("clave", "bandeja").maybeSingle();
  const inicioLectura = Date.now();
  const masVieja = Math.max(Math.min(...pend.map((p) => Date.parse(p.enviado_at))), lec?.ultimo_ok_at ? Date.parse(lec.ultimo_ok_at) - 180e3 : 0);
  const respondio = new Map<string, number>();
  let url: string | null = `${base(c.token)}/${cuenta(c)}/conversations?platform=instagram&limit=50&fields=updated_time,messages.limit(6){from,created_time}`;
  for (let pag = 0; url && pag < 6; pag++) {
    let j: any;
    try { j = await meta(sb, url, { headers: { Authorization: `Bearer ${c.token}` } }, "ig-respuestas bandeja"); }
    catch (e) { return { error: String(e), frenado: e instanceof LimiteMeta }; }
    let viejas = false;
    for (const conv of j.data ?? []) {
      if (Date.parse(conv.updated_time) < masVieja) { viejas = true; break; }
      for (const m of conv.messages?.data ?? []) {
        const de = String(m.from?.id ?? "");
        if (!de || de === c.ig_user_id) continue;
        const at = Date.parse(m.created_time);
        if (at > (respondio.get(de) ?? 0)) respondio.set(de, at);
      }
    }
    url = viejas ? null : j.paging?.next ?? null;
  }

  const enviados: string[] = [];
  const autos = new Map<string, any>();
  const atendidos = new Set<number>();
  const vistos = new Set<string>();
  for (const p of pend) {
    const quien = String(p.ig_sender);
    if (vistos.has(quien)) { await sb.from("org_mensajes").update({ paso: 3 }).eq("id", p.id).eq("paso", 1); continue; }
    const ult = respondio.get(quien) ?? (pend.filter((q) => String(q.ig_sender) === quien && q.respondio_at).map((q) => Date.parse(q.respondio_at)).sort((x, y) => y - x)[0]);
    if (!ult || ult <= Date.parse(p.enviado_at)) {
      if (!ult || !pend.some((q) => String(q.ig_sender) === quien && ult > Date.parse(q.enviado_at))) continue;
    }
    vistos.add(quien);
    const { data: ya } = await sb.from("org_mensajes").select("id").eq("cliente_id", c.cliente_id).eq("ig_sender", quien).gte("link_enviado_at", p.enviado_at).limit(1);
    if (ya?.length) { await sb.from("org_mensajes").update({ paso: 3 }).eq("id", p.id).eq("paso", 1); continue; }
    const { data: tomado } = await sb.from("org_mensajes").update({ paso: 2 }).eq("id", p.id).eq("paso", 1).select("id");
    if (!tomado?.length) continue;
    atendidos.add(p.id);
    const a = await textosDe(p.automatizacion_id, p.variante_id ?? null, autos);
    const sal = await nombrePaso2(c, quien, p.username ?? null);
    let error: string | null = null, limite = false;
    try { await enviar(c, { recipient: { id: quien }, message: { text: textoLink(a, c.link_base + p.slug, sal.nombre) } }); }
    catch (e) { error = String(e).slice(0, 300); limite = e instanceof LimiteMeta; }
    await sb.from("org_mensajes").update({ ...(error ? { paso: 1, error2: error } : { link_enviado_at: new Date().toISOString(), error2: null }), respondio_at: new Date(ult ?? Date.now()).toISOString(), saludo2: sal.tipo }).eq("id", p.id);
    enviados.push(`${p.username ?? quien}${error ? " ✗ " + error : ""}`);
    if (limite) break;
  }
  // recordatorio único (apagado por defecto): solo aperturas por DM/historia (a un comentario Meta permite un solo mensaje)
  const recordados: string[] = [];
  const conRec = new Set(((await sb.from("org_automatizaciones").select("id").eq("cliente_id", c.cliente_id).eq("recordatorio_activo", true)).data ?? []).map((x: any) => x.id));
  if (conRec.size) {
    for (const p of pend) {
      if (atendidos.has(p.id) || p.recordatorio_at || !conRec.has(p.automatizacion_id) || !["dm", "historia"].includes(p.tipo)) continue;
      const a = await textosDe(p.automatizacion_id, p.variante_id ?? null, autos);
      const edad = Date.now() - Date.parse(p.enviado_at);
      if (!a?.recordatorio_texto || edad < (a.recordatorio_horas ?? 4) * 3600e3 || edad > 23 * 3600e3) continue;
      if ((respondio.get(String(p.ig_sender)) ?? 0) > Date.parse(p.enviado_at)) continue;
      if ((await frenado(sb)).frenado) break;
      const { data: tomado } = await sb.from("org_mensajes").update({ recordatorio_at: new Date().toISOString() }).eq("id", p.id).eq("paso", 1).is("recordatorio_at", null).select("id");
      if (!tomado?.length) continue;
      const texto = String(a.recordatorio_texto).replaceAll("{nombre}", "").replace(/[ \t]+([!,.])/g, "$1").trim();
      try {
        await enviar(c, { recipient: { id: String(p.ig_sender) }, message: { text: texto.slice(0, 1000), ...(a.boton_apertura ? { quick_replies: [{ content_type: "text", title: corto(String(a.boton_apertura)), payload: `AUTO2:${p.id}` }] } : {}) } });
        recordados.push(p.username ?? String(p.ig_sender));
      } catch (e) { await sb.from("org_mensajes").update({ recordatorio_error: String(e).slice(0, 300) }).eq("id", p.id); }
    }
  }
  if (!(await frenado(sb)).frenado) await sb.from("org_ig_freno").upsert({ cliente_id: c.cliente_id, clave: "bandeja", ultimo_ok_at: new Date(inicioLectura).toISOString(), actualizado_at: new Date().toISOString() });
  await frenoOk(sb);
  if (enviados.length || recordados.length) await sb.from("org_webhook_log").insert({ cliente_id: c.cliente_id, fuente: "ig-respuestas", ok: !enviados.some((x) => x.includes(" ✗ ")), detalle: `links: ${enviados.join(", ")}${recordados.length ? " · recordatorios: " + recordados.join(", ") : ""}`.slice(0, 200) });
  return { pendientes: pend.length, respondieron: enviados, recordados };
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("no", { status: 401 });
  const body = await req.json().catch(() => ({}));
  const { data: clientes } = await sb.rpc("org_ig_clientes_activos");
  const out: Record<string, unknown> = {};
  for (const c of (clientes as Cli[]) ?? []) {
    if (body?.cliente && Number(body.cliente) !== c.cliente_id) continue;
    // sin aperturas pendientes en 24 h, porCliente sale sin llamar a Meta
    try { out[c.slug] = await porCliente(c); } catch (e) { out[c.slug] = { error: String(e).slice(0, 200) }; }
  }
  return Response.json(out);
});
