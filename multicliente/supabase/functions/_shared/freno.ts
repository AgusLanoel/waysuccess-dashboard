// FRENO de Meta (29-11), copiado igual en ig-webhook, ig-respuestas, ig-comentarios e ig-sync (las funciones se despliegan
// sueltas). El 29-11 desde las 00:40 UTC todas las respuestas fallaron con "(#4) Application request limit reached" y
// ig-respuestas reintentaba cada minuto, lo que mantenía el límite tapado. Ahora:
// - Cualquier error de límite (#4, #17, #32, #613, 80002, 80006 o HTTP 429) activa el freno compartido (tabla org_ig_freno,
//   rpc org_ig_freno_activar): 10 → 20 → 40 → 60 min sin llamar a Meta. Mientras está activo nadie llama (los comentarios
//   nuevos quedan "en espera" y los manda el reenvío cuando se libera).
// - Cada respuesta trae X-App-Usage / X-Business-Use-Case-Usage: si algún porcentaje pasa el 90 % se frena 10 min antes de
//   que Meta corte. El último uso visto queda en org_ig_freno.uso.
export class LimiteMeta extends Error {}
export const LIMITE = new Set([4, 17, 32, 613, 80002, 80006]);
let frenoLocal = false;
let usoVisto: Record<string, unknown> | null = null;
let huboOk = false;

// llamar al empezar cada request (el isolate puede atender varias seguidas)
// multi-cliente (04-12): el freno es por cliente (cuenta de IG). frenoCliente(id) antes de llamar a Meta por ese cliente.
let CLI: number | null = null;
export function frenoCliente(id: number) { CLI = id; frenoLocal = false; usoVisto = null; huboOk = false; }
export function frenoReset() { frenoLocal = false; usoVisto = null; huboOk = false; }

export function usoDe(r: Response) {
  const uso: Record<string, unknown> = {};
  let max = 0;
  for (const h of ["x-app-usage", "x-business-use-case-usage", "x-ad-account-usage"]) {
    const v = r.headers.get(h);
    if (!v) continue;
    try { uso[h] = JSON.parse(v); } catch { uso[h] = v; }
    for (const m of v.matchAll(/"(call_count|total_cputime|total_time|acc_id_util_pct)"\s*:\s*(\d+)/g)) max = Math.max(max, +m[2]);
  }
  return { uso, max };
}

// sb = cliente de supabase con service role
export async function frenado(sb: any): Promise<{ frenado: boolean; segundos: number; motivo: string | null }> {
  if (frenoLocal) return { frenado: true, segundos: 600, motivo: "freno activado en esta corrida" };
  const { data } = await sb.rpc("org_ig_freno_estado", { p_cliente: CLI });
  const x = (data as any[])?.[0];
  return { frenado: !!x?.frenado, segundos: x?.segundos ?? 0, motivo: x?.motivo ?? null };
}

// fetch a Meta con freno. Devuelve el JSON; tira LimiteMeta si Meta corta (y activa el freno) o Error si es otro error.
export async function meta(sb: any, url: string, init: RequestInit = {}, origen = "?"): Promise<any> {
  if (frenoLocal) throw new LimiteMeta("freno activo");
  const r = await fetch(url, init);
  const { uso, max } = usoDe(r);
  // se acumula por header: x-app-usage solo viene en las llamadas que cuentan para el límite de la app (DMs, bandeja)
  if (Object.keys(uso).length) usoVisto = { ...(usoVisto ?? {}), ...uso, max, origen, at: new Date().toISOString() };
  const j: any = await r.json().catch(() => ({}));
  if (r.ok && !j.error) {
    huboOk = true;
    if (max >= 90) { frenoLocal = true; await sb.rpc("org_ig_freno_activar", { p_cliente: CLI, p_motivo: `${origen}: uso ${max} %`, p_uso: usoVisto, p_min: 10 }); }
    return j;
  }
  const code = Number(j.error?.code ?? 0);
  const m0 = String(j.error?.message ?? `HTTP ${r.status}`);
  const msg = /^\(#\d+\)/.test(m0) ? m0 : `(#${code || r.status}) ${m0}`;
  if (LIMITE.has(code) || r.status === 429) {
    frenoLocal = true;
    await sb.rpc("org_ig_freno_activar", { p_cliente: CLI, p_motivo: `${origen}: ${msg}`.slice(0, 300), p_uso: usoVisto });
    throw new LimiteMeta(msg);
  }
  throw new Error(msg);
}

// al final de una corrida sin cortes: guarda el uso visto y baja el nivel del backoff
export async function frenoOk(sb: any) {
  if (!frenoLocal && huboOk) await sb.rpc("org_ig_freno_ok", { p_cliente: CLI, p_uso: usoVisto });
}
