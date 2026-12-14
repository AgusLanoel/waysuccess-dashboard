// Capa de métricas ÚNICA del dashboard (rediseño 14-11-2026).
// Todas las pestañas leen de acá: ningún componente recalcula una métrica por su cuenta.
// Los datos crudos vienen de la rpc dash_datos() (Supabase) y ya respetan los permisos de cada rol.

// ───────────────────────── Configuración ([A CONFIRMAR] = valor por defecto, cambiar acá) ─────────────────────────
export const FECHA_INICIO_DATOS = "2026-10-01"; // regla 7: nada anterior a esta fecha
export const COMISION = 0.03; // 3% de lo cobrado, DFY y JessiK (confirmado por Luca)
export const COMISION_INCLUYE_SEGUIMIENTO = false; // [A CONFIRMAR] el Tracker no la incluye (US$270 = 3% de US$9.000)
export const EXCLUIR_OUTLIERS_POR_DEFECTO = true; // [A CONFIRMAR] Llamada → pago: excluir > 30 días
export const OUTLIER_DIAS = 30;
export const ETAPAS_SEGUIMIENTO = ["P5 - Compra este mes", "P3 - Interés pero no puede ahora", "P1 - No tiene interés en este momento", "2da Llamada Agenda", "Reserva"] as const;
export const ETAPA_CORTA: Record<string, string> = {
  "P5 - Compra este mes": "P5", "P3 - Interés pero no puede ahora": "P3", "P1 - No tiene interés en este momento": "P1",
  "2da Llamada Agenda": "2da llamada", Reserva: "Reserva",
};
// ───────────────────────── Tipos de los datos crudos ─────────────────────────
export type Producto = "DFY" | "JessiK" | "Sin definir";
export interface Llamada { id: string; persona: string; contact_id: string | null; fecha: string; inicio: string | null; status: string; closer: string | null; producto: Producto; asistio: boolean; calificada: boolean; oferta: boolean; fuente: string | null; tier: string | null; en_vivo: boolean }
export interface Opp {
  id: string; persona: string; contact_id: string | null; nombre: string | null; telefono: string | null; email: string | null;
  etapa: string; status: string; valor: number; producto: Producto; closer: string | null; setter: string | null; calificacion: string | null;
  oferta: boolean | null; asistio: boolean | null; primera_llamada: string | null; fecha_cierre: string | null; cobrado: number;
  motivo: string | null; proximo_seguimiento: string | null; plan_pago: string | null; metodo_cobro: string | null; saldo_pendiente: number | null;
  de_ads: boolean; creada: string | null; contacto_creado: string | null; cambio_etapa: string | null; fuente: string | null; tier: string | null; historico: boolean;
}
export interface Agenda { key: string; persona: string; contact_id: string | null; fecha: string; producto: Producto; fuente: string | null; closer: string | null; tier: string | null }
// Pago posterior al cierre (GHL, oportunidad Ganada: "Fecha/Monto del 2do…5to Pago" + "Estado cuota N").
// cobrado = la fecha ya pasó, hay monto y la cuota no figura Pendiente/Vencida/Fallida (lo calcula la base).
export interface Pago {
  opp_id: string; persona: string; contact_id: string | null; nombre: string | null; email: string | null; n: number; fecha: string | null;
  monto: number; estado: string | null; vendido: number; cobrado_cierre: number; closer: string | null; producto: Producto; fuente: string | null; tier: string | null; cobrado: boolean;
}
export interface DashDatos {
  generado: string; desde: string; rol: string | null; closer_fijo: string | null; sync: Record<string, string>;
  equipo: { nombre: string; rol: string; activo: boolean; comision_dfy: number | null; comision_jessik: number | null }[];
  llamadas: Llamada[]; opps: Opp[]; agendas: Agenda[];
  pagos: Pago[];
  // Metas del plan (copia de la hoja Proyecciones en la tabla dash_proyecciones; solo owner/finanzas)
  proyecciones: Record<string, Record<string, string | number>> | null;
}

// ───────────────────────── Normalización ─────────────────────────
export const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const num0 = (v: unknown) => { const n = typeof v === "number" ? v : Number(v); return isFinite(n) ? n : 0; };
export const numOrNull = (v: unknown) => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : Number(v); return isFinite(n) ? n : null; };
export function closerNorm(c: string | null | undefined): string | null {
  const t = norm(c);
  if (!t) return null;
  if (["milesi", "mileses", "mileces"].includes(t)) return "Mileces";
  if (["alessandro", "ale"].includes(t)) return "Ale";
  return t.charAt(0).toUpperCase() + t.slice(1);
}
// ───────────────────────── Fechas ─────────────────────────
export const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const diasEntre = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
export const sumarDias = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
export const enRango = (d: string | null | undefined, from: string, to: string) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
export function periodoAnterior(from: string, to: string): [string, string] | null {
  const largo = diasEntre(from, to) + 1;
  const f = sumarDias(from, -largo), t = sumarDias(from, -1);
  return f < FECHA_INICIO_DATOS ? null : [f, t]; // regla 7: sin comparación contra datos viejos
}
// Semanas lunes→domingo recortadas al período
export function semanas(from: string, to: string): { ini: string; fin: string; label: string }[] {
  const out: { ini: string; fin: string; label: string }[] = [];
  let d = from;
  while (d <= to) {
    const dow = (new Date(ms(d)).getUTCDay() + 6) % 7; // 0 = lunes
    const fin0 = sumarDias(d, 6 - dow);
    const fin = fin0 > to ? to : fin0;
    out.push({ ini: d, fin, label: `${+d.slice(8, 10)}/${+d.slice(5, 7)}` });
    d = sumarDias(fin, 1);
  }
  return out;
}

// ───────────────────────── Filtros globales ─────────────────────────
export interface Filtros { producto: "Todos" | "DFY" | "JessiK"; closer: string; tier: string; fuente: string }
export const FILTROS_VACIOS: Filtros = { producto: "Todos", closer: "Todos", tier: "Todos", fuente: "Todas" };
type ConDims = { producto?: Producto | string | null; closer?: string | null; tier?: string | null; fuente?: string | null };
export function pasa(r: ConDims, f: Filtros, sin: Partial<Record<keyof Filtros, true>> = {}) {
  if (!sin.producto && f.producto !== "Todos" && r.producto !== f.producto) return false;
  if (!sin.closer && f.closer !== "Todos" && r.closer !== f.closer) return false;
  if (!sin.tier && f.tier !== "Todos" && (r.tier ?? "") !== f.tier) return false;
  if (!sin.fuente && f.fuente !== "Todas" && (r.fuente ?? "") !== f.fuente) return false;
  return true;
}

// ───────────────────────── Base: un lead cuenta UNA vez, con su PRIMERA llamada ─────────────────────────
export interface Lead { persona: string; primeraLlamada: string | null; primeraAsistencia: string | null; asistCalificada: boolean; primeraOferta: string | null; producto: Producto; closer: string | null; fuente: string | null; tier: string | null }
const valida = (l: Llamada) => !["cancelled", "invalid"].includes(l.status);
export function leads(d: DashDatos): Map<string, Lead> {
  const m = new Map<string, Lead>();
  const orden = [...d.llamadas].filter(valida).sort((a, b) => (a.inicio ?? a.fecha).localeCompare(b.inicio ?? b.fecha));
  for (const l of orden) {
    let x = m.get(l.persona);
    if (!x) { x = { persona: l.persona, primeraLlamada: l.fecha, primeraAsistencia: null, asistCalificada: false, primeraOferta: null, producto: l.producto, closer: l.closer, fuente: l.fuente, tier: l.tier }; m.set(l.persona, x); }
    if (l.asistio && !x.primeraAsistencia) { x.primeraAsistencia = l.fecha; x.closer = l.closer ?? x.closer; x.producto = l.producto; }
    if (l.asistio && l.calificada) x.asistCalificada = true;
    if (l.oferta && !x.primeraOferta) x.primeraOferta = l.fecha;
  }
  return m;
}
// Primera agenda por persona (una agenda por lead)
function primerasAgendas(d: DashDatos) {
  const m = new Map<string, Agenda>();
  for (const a of [...d.agendas].sort((x, y) => x.fecha.localeCompare(y.fecha))) if (!m.has(a.persona)) m.set(a.persona, a);
  return [...m.values()];
}
// Fecha/hora de la SESIÓN por persona = primera llamada no cancelada (inicio real con hora, no la fecha en que reservó).
// Es la misma "primera llamada" que usa leads() (orden por inicio??fecha). Sirve para saber si la llamada YA ocurrió.
// Devuelve el `inicio` ISO más temprano entre las llamadas válidas de la persona (null si no hay).
function sesionPorPersona(d: DashDatos) {
  const m = new Map<string, string>();
  for (const l of d.llamadas) {
    if (["cancelled", "invalid"].includes(l.status)) continue;
    const s = l.inicio ?? l.fecha;
    if (!s) continue;
    const cur = m.get(l.persona);
    if (!cur || s < cur) m.set(l.persona, s);
  }
  return m;
}
// Ahora, en ISO completo con hora (para comparar contra inicio de la llamada).
const AHORA_ISO = () => new Date().toISOString();

// Cobrado mayor que vendido = alerta, no dato válido (regla 4). MRR (vendido 0) no cuenta como alerta.
export const cobradoInvalido = (o: Opp) => o.valor > 0 && o.cobrado > o.valor;
export const cobradoValido = (o: Opp) => (cobradoInvalido(o) ? 0 : num0(o.cobrado));
export const ganadas = (d: DashDatos) => d.opps.filter((o) => o.status === "won" && o.fecha_cierre && o.fecha_cierre >= FECHA_INICIO_DATOS);
export const esCierreSeguimiento = (o: Opp) => !!o.primera_llamada && !!o.fecha_cierre && o.primera_llamada.slice(0, 7) < o.fecha_cierre.slice(0, 7);
export const comisionDe = (d: DashDatos, o: Opp) => {
  const t = d.equipo.find((e) => e.nombre === o.closer);
  if (!t || t.rol !== "closer") return 0; // dueño (Ale) sin comisión
  return cobradoValido(o) * COMISION;
};
// Cobrado en seguimiento (28-11, todo del pipeline): pagos 2do…5to cargados en la oportunidad Ganada de GHL.
// Regla 4: si cobrado al cierre + pagos cobrados supera lo vendido, los pagos de esa oportunidad se marcan con alerta y no suman.
export function pagosConAlerta(d: DashDatos) {
  const tot = new Map<string, number>();
  for (const p of d.pagos) if (p.cobrado) tot.set(p.opp_id, (tot.get(p.opp_id) ?? 0) + num0(p.monto));
  return d.pagos.map((p) => {
    const acum = num0(p.cobrado_cierre) + (tot.get(p.opp_id) ?? 0);
    const excede = num0(p.vendido) > 0 && acum > num0(p.vendido);
    return { ...p, acumulado: acum, excede, valido: p.cobrado && !excede };
  });
}
export const pagosValidosDe = (d: DashDatos, oppId: string) => pagosConAlerta(d).filter((p) => p.opp_id === oppId && p.valido).reduce((t, p) => t + num0(p.monto), 0);
export const cobrosSeguimiento = (d: DashDatos, f: Filtros, from: string, to: string, sin: Partial<Record<keyof Filtros, true>> = {}) =>
  pagosConAlerta(d).filter((p) => p.valido && enRango(p.fecha, from, to) && p.fecha! >= FECHA_INICIO_DATOS && pasa(p, f, sin));

// ───────────────────────── Bloque comercial (16 métricas, orden del Tracker) + cobranza ─────────────────────────
export interface Bloque {
  agendas: number; agendas_sesion_pasada: number; agendas_por_venir: number;
  asistencias: number; asistencias_calificadas: number; ofertas: number; llamadas: number;
  cierres: number; cierres_seguimiento: number; cierres_totales: number; clientes_nuevos: number;
  vendido: number; cobrado: number; cobrado_seguimiento: number; cobrado_total: number; comisiones: number;
}
export function bloque(d: DashDatos, f: Filtros, from: string, to: string, sin: Partial<Record<keyof Filtros, true>> = {}, L = leads(d)): Bloque {
  from = from < FECHA_INICIO_DATOS ? FECHA_INICIO_DATOS : from;
  const ag = primerasAgendas(d).filter((a) => enRango(a.fecha, from, to) && pasa(a, f, sin));
  // Show rate (14-12, decisión Rod/Ale = opción B): asistencias ÷ AGENDAS CUYA SESIÓN YA OCURRIÓ.
  // agenda.fecha es la fecha de RESERVA; la sesión real = primera llamada no cancelada de la persona (inicio).
  // Las citas reservadas en el período pero todavía por venir (inicio >= ahora) no bajan el show rate.
  const ses = sesionPorPersona(d);
  const ahora = AHORA_ISO();
  const agPasadas = ag.filter((a) => { const s = ses.get(a.persona); return !!s && s < ahora; });
  const ls = [...L.values()].filter((l) => pasa(l, f, sin));
  const won = ganadas(d).filter((o) => enRango(o.fecha_cierre, from, to) && pasa(o, f, sin));
  const seg = won.filter(esCierreSeguimiento);
  const cobrado = won.reduce((t, o) => t + cobradoValido(o), 0);
  const cobSeg = cobrosSeguimiento(d, f, from, to, sin).reduce((t, c) => t + num0(c.monto), 0);
  return {
    agendas: ag.length,
    agendas_sesion_pasada: agPasadas.length,
    agendas_por_venir: ag.length - agPasadas.length,
    llamadas: ls.filter((l) => enRango(l.primeraLlamada, from, to)).length,
    asistencias: ls.filter((l) => enRango(l.primeraAsistencia, from, to)).length,
    asistencias_calificadas: ls.filter((l) => l.asistCalificada && enRango(l.primeraAsistencia, from, to)).length,
    ofertas: ls.filter((l) => enRango(l.primeraOferta, from, to)).length,
    cierres: won.length - seg.length,
    cierres_seguimiento: seg.length,
    cierres_totales: won.length,
    clientes_nuevos: new Set(won.map((o) => o.persona)).size,
    vendido: won.reduce((t, o) => t + num0(o.valor), 0),
    cobrado,
    cobrado_seguimiento: cobSeg,
    cobrado_total: cobrado + cobSeg,
    comisiones: won.reduce((t, o) => t + comisionDe(d, o), 0) + (COMISION_INCLUYE_SEGUIMIENTO ? cobSeg * COMISION : 0),
  };
}
export const tasa = (a: number, b: number) => (b > 0 ? a / b : null);
export const derivadas = (b: Bloque) => ({
  // % Asistencia = asistencias ÷ agendas cuya sesión YA ocurrió (opción B; las por venir no bajan el show rate).
  pct_asistencia: tasa(b.asistencias, b.agendas_sesion_pasada),
  pct_asist_calificadas: tasa(b.asistencias_calificadas, b.asistencias),
  pct_ofertas: tasa(b.ofertas, b.asistencias),
  pct_cierre: tasa(b.cierres_totales, b.asistencias),
  ticket: tasa(b.cobrado, b.cierres_totales),
  pct_recoleccion: tasa(b.cobrado, b.vendido),
});

// Filas de la "Vista empresa" — nombres y orden de la hoja "Dashboard " del Tracker (sección 2b)
export type Kind = "n" | "p" | "m";
export const FILAS_RESUMEN: { label: string; kind: Kind; get: (b: Bloque) => number | null }[] = [
  { label: "Agendas", kind: "n", get: (b) => b.agendas },
  { label: "Agendas ya ocurridas", kind: "n", get: (b) => b.agendas_sesion_pasada },
  { label: "Agendas por ocurrir", kind: "n", get: (b) => b.agendas_por_venir },
  { label: "Asistencias", kind: "n", get: (b) => b.asistencias },
  { label: "% Asistencia", kind: "p", get: (b) => tasa(b.asistencias, b.agendas_sesion_pasada) },
  { label: "Asistencias calificadas", kind: "n", get: (b) => b.asistencias_calificadas },
  { label: "% Asistencias calificadas", kind: "p", get: (b) => tasa(b.asistencias_calificadas, b.asistencias) },
  { label: "Ofertas", kind: "n", get: (b) => b.ofertas },
  { label: "% Ofertas", kind: "p", get: (b) => tasa(b.ofertas, b.asistencias) },
  { label: "Cierres", kind: "n", get: (b) => b.cierres },
  { label: "Cierres en seguimiento", kind: "n", get: (b) => b.cierres_seguimiento },
  { label: "Cierres totales", kind: "n", get: (b) => b.cierres_totales },
  { label: "Clientes nuevos", kind: "n", get: (b) => b.clientes_nuevos },
  { label: "% Cierre", kind: "p", get: (b) => tasa(b.cierres_totales, b.asistencias) },
  { label: "Vendido", kind: "m", get: (b) => b.vendido },
  { label: "Cobrado", kind: "m", get: (b) => b.cobrado },
  { label: "Cobrado en seguimiento", kind: "m", get: (b) => b.cobrado_seguimiento },
  { label: "Cobrado total", kind: "m", get: (b) => b.cobrado_total },
  { label: "Ticket promedio", kind: "m", get: (b) => tasa(b.cobrado, b.cierres_totales) },
  { label: "Comisiones", kind: "m", get: (b) => b.comisiones },
];
export const FUENTES = ["Ads", "Orgánico", "Referidos", "Afiliados"] as const;

export function variacion(kind: Kind, a: number | null, b: number | null): { txt: string; cls: string } {
  if (a == null || b == null) return { txt: "—", cls: "" };
  if (kind === "p") {
    const dd = (a - b) * 100;
    if (Math.abs(dd) < 0.5) return { txt: "=", cls: "" };
    return { txt: `${dd > 0 ? "▲" : "▼"} ${Math.abs(dd).toFixed(0)} pp`, cls: dd > 0 ? "up" : "down" };
  }
  if (!b) return { txt: a ? "nuevo" : "—", cls: a ? "up" : "" };
  const dd = (a - b) / b;
  if (Math.abs(dd) < 0.005) return { txt: "=", cls: "" };
  return { txt: `${dd > 0 ? "▲" : "▼"} ${Math.abs(dd * 100).toFixed(0)}%`, cls: dd > 0 ? "up" : "down" };
}

// ───────────────────────── Opciones de filtros (salen de los datos, no a mano) ─────────────────────────
export function opcionesFiltros(d: DashDatos) {
  const closers = new Set<string>();
  for (const l of d.llamadas) if (l.closer && l.fecha >= FECHA_INICIO_DATOS) closers.add(l.closer);
  for (const o of ganadas(d)) if (o.closer) closers.add(o.closer);
  const orden = ["Luca", "Jenny", "Mileces", "Ale"];
  const lista = [...closers].filter((c) => d.equipo.some((e) => e.nombre === c && e.activo) || orden.includes(c))
    .sort((a, b) => (orden.indexOf(a) + 1 || 99) - (orden.indexOf(b) + 1 || 99));
  return { closers: lista, tiers: ["S", "A", "B", "C"], fuentes: [...FUENTES] };
}

// ───────────────────────── Equipo · Closers ─────────────────────────
export function metasCloser(d: DashDatos): Record<string, { cierres: number; agendas: number; asistencias: number; ofertas: number }> {
  const p = d.proyecciones;
  const out: Record<string, { cierres: number; agendas: number; asistencias: number; ofertas: number }> = {};
  if (!p) return out;
  for (let f = 36; f <= 45; f++) {
    const r = p[String(f)];
    if (!r?.B || norm(r.B) === "general") continue;
    const n = closerNorm(String(r.B));
    if (n) out[n] = { cierres: num0(r.D), agendas: num0(r.G), asistencias: num0(r.J), ofertas: num0(r.M) };
  }
  return out;
}
const diasMes = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
// Prorratea una meta MENSUAL al período elegido (misma regla que Proyecciones: meta × días / días del mes)
export function prorratear(from: string, to: string, metaMes: (ym: string) => number) {
  let t = 0, d = from;
  while (d <= to) { const ym = d.slice(0, 7); t += metaMes(ym) / diasMes(ym); d = sumarDias(d, 1); }
  return t;
}
export function closers(d: DashDatos, f: Filtros, from: string, to: string) {
  const L = leads(d);
  const metas = metasCloser(d);
  const abiertos = d.opps.filter((o) => o.status === "open" && (ETAPAS_SEGUIMIENTO as readonly string[]).includes(o.etapa));
  return opcionesFiltros(d).closers
    .filter((c) => f.closer === "Todos" || c === f.closer)
    .map((c) => {
      const b = bloque(d, { ...f, closer: c }, from, to, {}, L);
      const meta = metas[c] ? prorratear(from, to, () => metas[c].cierres) : null;
      return { closer: c, ...b, comision_txt: `${(COMISION * 100).toFixed(0)}%`, meta_cierres: meta, pct_meta: meta ? b.cierres_totales / meta : null,
        seguimientos_abiertos: abiertos.filter((o) => o.closer === c && pasa(o, f, { closer: true })).length };
    })
    .filter((r) => r.llamadas + r.asistencias + r.cierres_totales + r.seguimientos_abiertos > 0);
}

// ───────────────────────── Seguimientos ─────────────────────────
export interface FilaSeg { id: string; contact_id: string | null; nombre: string | null; telefono: string | null; closer: string | null; producto: Producto; tier: string | null; etapa: string; motivo: string | null; fecha_llamada: string | null; proximo: string | null; dias_en_etapa: number | null; estado: "vencido" | "sin fecha" | "hoy" | "ok"; persona: string }
export function seguimientos(d: DashDatos, f: Filtros): FilaSeg[] {
  const hoy = hoyISO();
  const rango = (e: string) => ["P5 - Compra este mes", "P3 - Interés pero no puede ahora", "P1 - No tiene interés en este momento"].indexOf(e);
  const filas = d.opps
    .filter((o) => o.status === "open" && (ETAPAS_SEGUIMIENTO as readonly string[]).includes(o.etapa) && pasa(o, f))
    .map((o): FilaSeg => {
      const p = o.proximo_seguimiento;
      return {
        id: o.id, contact_id: o.contact_id, nombre: o.nombre, telefono: o.telefono, closer: o.closer, producto: o.producto, tier: o.tier, etapa: o.etapa,
        motivo: o.motivo, fecha_llamada: o.primera_llamada, proximo: p, persona: o.persona,
        dias_en_etapa: o.cambio_etapa ? diasEntre(o.cambio_etapa.slice(0, 10), hoy) : null,
        estado: !p ? "sin fecha" : p < hoy ? "vencido" : p === hoy ? "hoy" : "ok",
      };
    });
  const grupo = (x: FilaSeg) => (x.estado === "vencido" || x.estado === "sin fecha" ? 0 : 1);
  return filas.sort((a, b) => grupo(a) - grupo(b) || (rango(a.etapa) + 1 || 9) - (rango(b.etapa) + 1 || 9) || (b.dias_en_etapa ?? 0) - (a.dias_en_etapa ?? 0));
}
// Top objeciones de los leads de la tabla (28-11: del pipeline). Sale del motivo de la oportunidad en GHL
// (Motivo de pérdida · Motivo de no venta - Seguimiento Caliente · Razón de Seguimiento General). Cuenta LEADS con ese motivo.
export function topObjeciones(d: DashDatos, personas: Set<string>, producto: "Todos" | "DFY" | "JessiK") {
  const filas = d.opps.filter((o) => personas.has(o.persona) && o.status !== "won" && !!o.motivo?.trim() && (producto === "Todos" || o.producto === producto));
  const porLead = new Map<string, Set<string>>();
  for (const o of filas) { const s = porLead.get(o.persona) ?? new Set(); s.add(o.motivo!.trim()); porLead.set(o.persona, s); }
  const conteo = new Map<string, number>();
  porLead.forEach((s) => s.forEach((o) => conteo.set(o, (conteo.get(o) ?? 0) + 1)));
  const total = porLead.size;
  return { total, top: [...conteo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([objecion, n]) => ({ objecion, n, pct: total ? n / total : 0 })) };
}

// ───────────────────────── Tendencias ─────────────────────────
export function semanal(d: DashDatos, f: Filtros, from: string, to: string) {
  from = from < FECHA_INICIO_DATOS ? FECHA_INICIO_DATOS : from;
  const L = leads(d);
  const totalAg = bloque(d, f, from, to, {}, L).agendas;
  return semanas(from, to).map((s, i) => {
    const b = bloque(d, f, s.ini, s.fin, {}, L);
    const agTot = d.agendas.filter((a) => enRango(a.fecha, s.ini, s.fin) && pasa(a, f)).length;
    return { n: i + 1, ...s, ...b, ...derivadas(b), pct_agendas_calificadas: tasa(b.agendas, agTot), participacion: tasa(b.agendas, totalAg), pct_cierres_seguimiento: tasa(b.cierres_seguimiento, b.cierres_totales) };
  });
}
// ───────────────────────── Metas (Proyecciones) ─────────────────────────
const pctTxt = (v: unknown) => { const n = numOrNull(String(v ?? "").replace("%", "").replace(",", ".")); return n == null ? null : n / 100; };
const montoTxt = (v: unknown) => numOrNull(String(v ?? "").replace(/[^\d,-]/g, "").replace(",", "."));
const MESES_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export function planMensual(d: DashDatos) {
  const p = d.proyecciones;
  if (!p) return [];
  const out: { ym: string; mes: string; ads: number; organico: number; referidos: number; afiliados: number; comercial: number; fase: string; gates: string; meta_siguiente: number; agendas: number; asistencias: number; agendas_ads: number; asistencias_ads: number }[] = [];
  for (let f = 2; f <= 30; f++) {
    const r = p[String(f)];
    const t = norm(r?.T);
    const m = t.match(/^([a-z]+) (\d{4})$/);
    if (!m || !MESES_ES.includes(m[1])) continue;
    const ym = `${m[2]}-${String(MESES_ES.indexOf(m[1]) + 1).padStart(2, "0")}`;
    if (ym < FECHA_INICIO_DATOS.slice(0, 7)) continue; // el plan empieza en octubre 2026
    out.push({
      ym, mes: String(r.T), ads: num0(r.U), organico: num0(r.V), referidos: num0(r.W), afiliados: num0(r.X), comercial: num0(r.Y), fase: String(r.Z ?? ""),
      gates: `cierre ${r.AA ?? "—"} · margen ${r.AB ?? "—"} · recolección ${r.AC ?? "—"} · clientes ${r.AD ?? "—"}`, meta_siguiente: num0(r.AE),
      agendas: num0(r.AF) + num0(r.AG) + num0(r.AH) + num0(r.AI), asistencias: num0(r.AJ) + num0(r.AK) + num0(r.AL) + num0(r.AM),
      agendas_ads: num0(r.AF), asistencias_ads: num0(r.AJ),
    });
  }
  return out;
}
// Tasas objetivo de Proyecciones (columna G): constantes del plan
export function objetivos(d: DashDatos) {
  const p = d.proyecciones ?? {};
  const fila = (nombre: string) => Object.values(p).find((r) => norm(r.B) === norm(nombre));
  return {
    pct_asistencia: pctTxt(fila("% Asistencia")?.G) ?? 0.7,
    pct_cierre: pctTxt(fila("% Cierre directo")?.G) ?? 0.15,
    pct_recoleccion: pctTxt(fila("% Recolección")?.G) ?? 0.5,
    ticket: montoTxt(fila("Ticket Promedio")?.G) ?? 30000,
    pct_oferta: pctTxt(fila("% TASA DE OFERTA")?.G) ?? 1,
  };
}
export function metas(d: DashDatos, f: Filtros, from: string, to: string) {
  from = from < FECHA_INICIO_DATOS ? FECHA_INICIO_DATOS : from;
  const plan = planMensual(d);
  const obj = objetivos(d);
  const mes = (ym: string) => plan.find((x) => x.ym === ym);
  const soloAds = f.fuente === "Ads";
  const cierresMeta = prorratear(from, to, (ym) => (soloAds ? mes(ym)?.ads : mes(ym)?.comercial) ?? 0);
  const agendasMeta = prorratear(from, to, (ym) => (soloAds ? mes(ym)?.agendas_ads : mes(ym)?.agendas) ?? 0);
  const asistMeta = prorratear(from, to, (ym) => (soloAds ? mes(ym)?.asistencias_ads : mes(ym)?.asistencias) ?? 0);
  const b = bloque(d, f, from, to);
  const der = derivadas(b);
  const vendidoMeta = cierresMeta * obj.ticket;
  const cobradoMeta = vendidoMeta * obj.pct_recoleccion;
  const filas: { label: string; kind: Kind; actual: number | null; meta: number | null }[] = [
    { label: "Agendas", kind: "n", actual: b.agendas, meta: agendasMeta },
    { label: "% Asistencia", kind: "p", actual: der.pct_asistencia, meta: obj.pct_asistencia },
    { label: "Asistencias", kind: "n", actual: b.asistencias, meta: asistMeta },
    { label: "% Cierre", kind: "p", actual: der.pct_cierre, meta: obj.pct_cierre },
    { label: "Cierres totales", kind: "n", actual: b.cierres_totales, meta: cierresMeta },
    { label: "Vendido", kind: "m", actual: b.vendido, meta: vendidoMeta },
    { label: "Cobrado", kind: "m", actual: b.cobrado, meta: cobradoMeta },
    { label: "Cobrado en seguimiento", kind: "m", actual: b.cobrado_seguimiento, meta: null },
    { label: "Cobrado total", kind: "m", actual: b.cobrado_total, meta: cobradoMeta },
    { label: "% Recolección", kind: "p", actual: der.pct_recoleccion, meta: obj.pct_recoleccion },
    { label: "Ticket promedio", kind: "m", actual: der.ticket, meta: obj.ticket },
    { label: "Comisiones", kind: "m", actual: b.comisiones, meta: cobradoMeta * COMISION },
    { label: "Ofertas", kind: "n", actual: b.ofertas, meta: asistMeta * obj.pct_oferta },
    { label: "% Ofertas", kind: "p", actual: der.pct_ofertas, meta: obj.pct_oferta },
  ];
  // Encabezado: días transcurridos y alineación de los cierres contra lo proyectado a la fecha [A CONFIRMAR fórmula]
  const hoy = hoyISO();
  const total = diasEntre(from, to) + 1;
  const pasados = Math.max(0, Math.min(total, diasEntre(from, hoy < to ? hoy : to) + 1));
  const metaAlDia = prorratear(from, hoy < to ? hoy : to, (ym) => (soloAds ? mes(ym)?.ads : mes(ym)?.comercial) ?? 0);
  const alineacion = metaAlDia > 0 ? b.cierres_totales / metaAlDia : null;
  const estado = alineacion == null ? "Sin meta" : alineacion >= 1 ? "En ruta" : alineacion >= 0.7 ? "En riesgo" : "Fuera de ruta";
  return { filas, pasados, total, alineacion, estado, plan, metasCloser: metasCloser(d) };
}

// ───────────────────────── Cobranza ─────────────────────────
export function cobranza(d: DashDatos, f: Filtros, from: string, to: string) {
  from = from < FECHA_INICIO_DATOS ? FECHA_INICIO_DATOS : from;
  const b = bloque(d, f, from, to);
  const clientesTodos = ganadas(d).filter((o) => pasa(o, f));
  const porCobrarDe = (o: Opp) => Math.max(0, num0(o.valor) - cobradoValido(o) - pagosValidosDe(d, o.id));
  const porCobrarTotal = clientesTodos.reduce((t, o) => t + porCobrarDe(o), 0);
  const ant = periodoAnterior(from, to);
  const bAnt = ant ? bloque(d, f, ant[0], ant[1]) : null;
  const semanalCob = semanas(from, to).map((s) => {
    const x = bloque(d, f, s.ini, s.fin);
    return { label: s.label, cobrado: x.cobrado, seguimiento: x.cobrado_seguimiento };
  });
  const porCliente = clientesTodos.map((o) => ({ id: o.id, nombre: o.nombre ?? "—", saldo: porCobrarDe(o) }))
    .filter((x) => x.saldo > 0).sort((a, b2) => b2.saldo - a.saldo);
  // Pagos 2do…5to de GHL con fecha en el período: cobrados y programados (estos no suman, se muestran con su estado)
  const aFila = (p: ReturnType<typeof pagosConAlerta>[number]) => ({
    ...p, cliente: p.nombre, cobrado: p.monto, vendido_original: p.vendido, cobrado_acumulado: p.acumulado,
    saldo: num0(p.vendido) ? num0(p.vendido) - p.acumulado : null, alerta: p.excede,
    tipo: `Pago ${p.n}${p.cobrado ? "" : ` · ${p.estado ?? "programado"}`}`,
    observacion: p.excede ? "Cobrado al cierre + pagos supera lo vendido: revisar \"$Efectivo recolectado\" en GHL (no suma)" : p.cobrado ? null : `No suma: ${p.estado ?? "fecha futura"}`,
  });
  const pagosTodos = pagosConAlerta(d).filter((p) => pasa(p, f));
  const pagos = pagosTodos.filter((p) => enRango(p.fecha, from, to)).map(aFila).sort((a, b2) => (b2.fecha ?? "").localeCompare(a.fecha ?? ""));
  const clientes = clientesTodos.filter((o) => enRango(o.fecha_cierre, from, to)).map((o) => ({
    ...o, cobrado_ok: cobradoValido(o), por_cobrar: porCobrarDe(o), tipo: esCierreSeguimiento(o) ? "Seguimiento" : "Nuevo",
    pagos: pagosTodos.filter((p) => p.opp_id === o.id).map(aFila),
    dias_a_cierre: o.primera_llamada && o.fecha_cierre ? diasEntre(o.primera_llamada, o.fecha_cierre) : null,
  })).sort((a, b2) => (b2.fecha_cierre ?? "").localeCompare(a.fecha_cierre ?? ""));
  // MRR = cobrado mensual de clientes mes a mes (vendido 0); ARR = MRR × 12
  const mrr = clientesTodos.filter((o) => num0(o.valor) === 0 && num0(o.cobrado) > 0).reduce((t, o) => t + num0(o.cobrado), 0);
  const porMes = new Map<string, { nuevos: number; seguimiento: number }>();
  for (const o of clientesTodos) { const k = o.fecha_cierre!.slice(0, 7); const x = porMes.get(k) ?? { nuevos: 0, seguimiento: 0 }; esCierreSeguimiento(o) ? x.seguimiento++ : x.nuevos++; porMes.set(k, x); }
  return {
    b, bAnt, porCobrarTotal, semanal: semanalCob, porCliente, pagos, clientes, mrr, arr: mrr * 12,
    cierresPorMes: [...porMes.entries()].sort().map(([k, v]) => ({ mes: k, ...v })),
  };
}
