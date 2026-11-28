// ig-seguidores (cron diario + manual): seguidores por día de las cuentas de IG → org_ig_seguidores.
// Solo LEE la Graph API (no publica ni manda mensajes). Token EAA de private.ig_cuenta (el mismo de ig-sync).
// - follower_count (period=day): seguidores ganados por día, últimos 30 días (Meta no da más atrás; excluye hoy).
// - followers_count: total al momento de correr (foto del día).
// Cuentas: la de private.ig_cuenta + las cuentas de IG de las páginas que el token ve (me/accounts), si las hay.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const G = "https://graph.facebook.com/v23.0";
const diaLA = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

async function ig(path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(path.startsWith("http") ? path : `${G}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${path.split("?")[0]}: ${j.error?.message ?? r.status}`);
  return j;
}

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const res: { cuentas: Record<string, { dias: number; total: number | null; error?: string }>; error: string | null } = { cuentas: {}, error: null };
  try {
    const { data } = await sb.rpc("org_ig_token_get");
    const row = (data as { ig_user_id: string; username: string; token: string }[])?.[0];
    if (!row?.token?.startsWith("EAA")) throw new Error("token de IG ausente o no es EAA");
    const t = row.token;
    const cuentas = new Map<string, string>([[row.ig_user_id, row.username]]);
    try {
      const pages = await ig("me/accounts", t, { fields: "instagram_business_account{id,username}", limit: "50" });
      for (const p of pages.data ?? []) if (p.instagram_business_account?.id) cuentas.set(p.instagram_business_account.id, p.instagram_business_account.username);
    } catch (e) { console.log("me/accounts", String(e)); /* token de página: solo la cuenta propia */ }

    const hasta = Math.floor(Date.now() / 1000);
    const desde = hasta - 29 * 86400;
    for (const [id, user0] of cuentas) {
      try {
        const info = await ig(id, t, { fields: "username,followers_count" });
        const user = info.username ?? user0;
        const filas = new Map<string, { nuevos: number | null; total: number | null; vacio?: boolean }>();
        const serie = await ig(`${id}/insights`, t, { metric: "follower_count", period: "day", since: String(desde), until: String(hasta) });
        for (const v of serie.data?.[0]?.values ?? []) {
          // end_time = fin del día (medianoche en la zona de la cuenta); el día medido es el anterior
          const dia = diaLA(new Date(new Date(v.end_time).getTime() - 3600_000));
          // Meta publica el día con 1–2 días de demora y mientras tanto devuelve 0: un 0 reciente queda "sin dato"
          // (el cron de mañana vuelve a pedir los 30 días y lo completa).
          const n = Number(v.value ?? 0);
          const reciente = Date.now() - new Date(v.end_time).getTime() < 2 * 86400_000;
          filas.set(dia, n === 0 && reciente ? { nuevos: null, total: null, vacio: true } : { nuevos: n, total: null });
        }
        const hoy = diaLA(new Date());
        filas.set(hoy, { ...(filas.get(hoy) ?? { nuevos: null }), total: info.followers_count ?? null });
        const rows = [...filas].map(([dia, f]) => ({ cuenta: user, ig_user_id: id, dia, ...f, actualizado_at: new Date().toISOString() }));
        // nuevos: solo se pisa cuando Meta lo trae; total: solo el de hoy
        for (const r of rows) {
          const upd: Record<string, unknown> = { cuenta: r.cuenta, ig_user_id: r.ig_user_id, dia: r.dia, actualizado_at: r.actualizado_at };
          if (r.nuevos != null || r.vacio) upd.nuevos = r.nuevos;
          if (r.total != null) upd.total = r.total;
          const { error } = await sb.from("org_ig_seguidores").upsert(upd, { onConflict: "cuenta,dia" });
          if (error) throw new Error(error.message);
        }
        res.cuentas[user] = { dias: rows.filter((r) => r.nuevos != null).length, total: info.followers_count ?? null };
      } catch (e) { res.cuentas[user0] = { dias: 0, total: null, error: String(e).slice(0, 200) }; }
    }
  } catch (e) { res.error = String(e).slice(0, 300); }
  await sb.from("org_webhook_log").insert({ fuente: "ig-seguidores", ok: !res.error, detalle: JSON.stringify(res).slice(0, 300) });
  return Response.json(res);
});
