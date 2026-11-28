// Solo LECTURA (28-11): config de los calendarios de agenda (orgánico Q5crAi9… y ads 7SNm0…) para diagnosticar
// por qué no hay turnos. Nunca escribe en GHL (un PUT parcial resetea horarios: feedback-ghl-calendar-put).
// Protegida con x-sync-key. Devuelve la config del calendario, los usuarios del equipo (nombre) y los turnos libres 14 días.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GHL = Deno.env.get("GHL_PIT_TOKEN")!;
const H = { Authorization: `Bearer ${GHL}`, Version: "2021-07-28", Accept: "application/json" };
const API = "https://services.leadconnectorhq.com";
const CALS = ["Q5crAi9OAPOqzrg4cTgU", "7SNm0NGnthgEIWCbOf05"];
const get = async (p: string) => { const r = await fetch(API + p, { headers: H }); return { status: r.status, body: await r.json().catch(() => null) }; };

Deno.serve(async (req) => {
  const { data: ok } = await sb.rpc("check_sync_key", { k: req.headers.get("x-sync-key") });
  if (!ok) return new Response("forbidden", { status: 403 });
  const out: Record<string, unknown> = {};
  const now = Date.now();
  for (const id of CALS) {
    const c = await get(`/calendars/${id}`);
    const cal = c.body?.calendar ?? c.body;
    const team = [];
    for (const m of cal?.teamMembers ?? []) {
      const u = await get(`/users/${m.userId}`);
      team.push({ ...m, nombre: u.body?.name ?? `${u.body?.firstName ?? ""} ${u.body?.lastName ?? ""}`.trim() });
    }
    const fs = await get(`/calendars/${id}/free-slots?startDate=${now}&endDate=${now + 14 * 864e5}&timezone=America/New_York`);
    const slots: Record<string, number> = {};
    for (const [d, v] of Object.entries(fs.body ?? {})) if (/^\d{4}-/.test(d)) slots[d] = (v as any)?.slots?.length ?? 0;
    out[id] = { status: c.status, calendar: cal, team, free_slots: slots };
  }
  return Response.json(out);
});
