// lead-webhook (04-12-2026): registros de leads de cualquier plataforma (webinar, formulario, Zapier/Make, quiz…) por cliente.
//   POST /functions/v1/lead-webhook?c=<slug del cliente>&k=<secreto del cliente>
//   (el secreto también puede ir en el header X-Lead-Secret). Lo da la rpc org_lead_secret(<id>) (solo admin de agencia).
// Cuerpo: JSON (objeto o lista) o application/x-www-form-urlencoded / multipart. Campos reconocidos (alias comunes):
//   nombre | name | first_name + last_name | full_name · email | correo · telefono | phone | whatsapp
//   utm_source utm_medium utm_campaign utm_content utm_term (sueltos o dentro de "utms"/"utm" o en una "url"/"page_url" con ?utm_…)
//   instagram | ig | usuario_instagram · evento | event (por defecto "registro") · id | registrant_id (para no duplicar)
// Atribución: si utm_term es un slug /go/ del cliente → pieza del link (y lead de IG si el link era personal);
// si no, pieza = utm_content. Guarda el cuerpo crudo en raw. Nunca manda nada a Meta.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-lead-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...cors } });

function safeEq(a: string, b: string) { if (!a || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

// aplana objetos anidados: {utms: {utm_source: "x"}} → utm_source; claves en minúscula
function plano(o: any, out: Record<string, string> = {}, pre = ""): Record<string, string> {
  for (const [k0, v] of Object.entries(o ?? {})) {
    const k = k0.toLowerCase().trim().replace(/[\s\-\[\]]+/g, "_").replace(/_+$/, "");
    if (v && typeof v === "object" && !Array.isArray(v)) plano(v, out, k + "_");
    else if (v != null && String(v).trim() !== "") { out[k] ??= String(v).trim(); out[pre + k] ??= String(v).trim(); }
  }
  return out;
}
const de = (f: Record<string, string>, ...ks: string[]) => { for (const k of ks) if (f[k]) return f[k]; return null; };

async function leerCuerpo(req: Request): Promise<any[]> {
  const ct = req.headers.get("content-type") ?? "";
  const txt = await req.text();
  if (/json/.test(ct) || /^\s*[\[{]/.test(txt)) { const j = JSON.parse(txt); return Array.isArray(j) ? j : [j]; }
  if (/multipart/.test(ct)) { const fd = await new Response(txt, { headers: { "content-type": ct } }).formData(); return [Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]))]; }
  return [Object.fromEntries(new URLSearchParams(txt))];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return resp({ ok: true, uso: "POST ?c=<cliente>&k=<secreto> con nombre/email/telefono/utm_*" });
  const url = new URL(req.url);
  const slugCli = (url.searchParams.get("c") ?? "").toLowerCase();
  const { data: cs } = await sb.rpc("org_cliente_por_slug", { p_slug: slugCli });
  const c = (cs as any[])?.[0];
  const k = url.searchParams.get("k") ?? req.headers.get("x-lead-secret") ?? "";
  if (!c || !c.activo || !safeEq(k, String(c.lead_secret ?? ""))) {
    await sb.rpc("org_log_sistema", { p_fuente: "lead-webhook", p_ok: false, p_detalle: `rechazado: cliente '${slugCli}' ${c ? "secreto inválido" : "no existe"}`, p_payload: null });
    return resp({ error: "cliente o secreto inválido" }, 401);
  }
  let filas: any[];
  try { filas = await leerCuerpo(req); } catch (e) {
    await sb.from("org_webhook_log").insert({ cliente_id: c.id, fuente: "lead-webhook", ok: false, detalle: `cuerpo ilegible: ${String(e)}`.slice(0, 200) });
    return resp({ error: "cuerpo ilegible" }, 400);
  }
  const ids: number[] = [];
  for (const raw of filas.slice(0, 200)) {
    const f = plano(raw);
    // UTMs que vienen dentro de una URL de la página
    const pagina = de(f, "url", "page_url", "landing_url", "pageurl", "source_url", "referrer_url");
    if (pagina) { try { for (const [kk, vv] of new URL(pagina).searchParams) if (/^utm_/.test(kk)) f[kk.toLowerCase()] ??= vv; } catch { /* no es URL */ } }
    const nombre = de(f, "nombre", "name", "full_name", "fullname", "nombre_completo") ?? ([de(f, "first_name", "firstname", "nombres"), de(f, "last_name", "lastname", "apellido", "apellidos")].filter(Boolean).join(" ") || null);
    const email = de(f, "email", "correo", "e_mail", "mail", "email_address")?.toLowerCase() ?? null;
    const telefono = de(f, "telefono", "phone", "teléfono", "whatsapp", "celular", "phone_number", "mobile");
    const ig = de(f, "instagram", "ig", "usuario_instagram", "instagram_username", "ig_username");
    const utm = (n: string) => de(f, `utm_${n}`, `utms_utm_${n}`, `utm_${n}_`, n === "content" ? "utm_contenido" : "_");
    const term = utm("term");
    let slug: string | null = null, pieza: string | null = utm("content"), leadId: number | null = null;
    if (term) {
      const { data: lk } = await sb.from("org_links").select("slug, pieza_id, lead_id").eq("slug", term.replace(/[^A-Za-z0-9]/g, "")).eq("cliente_id", c.id).maybeSingle();
      if (lk) { slug = lk.slug; pieza = lk.pieza_id ?? pieza; leadId = lk.lead_id; }
    }
    if (pieza) await sb.from("org_piezas").upsert({ cliente_id: c.id, id: pieza.slice(0, 120), tipo: /^hist/i.test(pieza) ? "historia" : /bio/i.test(pieza) ? "bio" : "otro" }, { onConflict: "cliente_id,id", ignoreDuplicates: true });
    const row = {
      cliente_id: c.id, lead_id: leadId, evento: (de(f, "evento", "event", "event_name", "tipo") ?? "registro").slice(0, 60),
      nombre: nombre?.slice(0, 200) ?? null, email, telefono: telefono?.slice(0, 40) ?? null, ig_username: ig?.replace(/^@/, "").slice(0, 60) ?? null,
      utm_source: utm("source"), utm_medium: utm("medium"), utm_campaign: utm("campaign"), utm_content: utm("content"), utm_term: term,
      slug, pieza_id: pieza?.slice(0, 120) ?? null, plataforma: (url.searchParams.get("p") ?? de(f, "plataforma", "platform", "source_platform"))?.slice(0, 60) ?? null,
      externo_id: de(f, "id", "registrant_id", "lead_id", "submission_id", "contact_id")?.slice(0, 120) ?? null, raw,
    };
    if (!row.email && !row.telefono && !row.ig_username) {
      await sb.from("org_webhook_log").insert({ cliente_id: c.id, fuente: "lead-webhook", ok: false, detalle: "sin email, teléfono ni instagram", payload: raw });
      continue;
    }
    const q = row.externo_id ? sb.from("org_registros").upsert(row, { onConflict: "cliente_id,externo_id" }) : sb.from("org_registros").insert(row);
    const { data, error } = await q.select("id").single();
    if (error) { await sb.from("org_webhook_log").insert({ cliente_id: c.id, fuente: "lead-webhook", ok: false, detalle: error.message.slice(0, 200), payload: raw }); continue; }
    ids.push(data.id);
    if (leadId) await sb.from("org_toques").insert({ cliente_id: c.id, lead_id: leadId, pieza_id: row.pieza_id, tipo: "registro", nivel: "A", ig_event_id: `r:${data.id}`, texto: row.evento });
  }
  await sb.rpc("org_unir_leads", { p_cliente: c.id });
  await sb.from("org_webhook_log").insert({ cliente_id: c.id, fuente: "lead-webhook", ok: ids.length > 0, detalle: `${ids.length}/${filas.length} registros` });
  return resp({ ok: ids.length > 0, registros: ids.length });
});
