import { createClient } from "@supabase/supabase-js";

// URL y clave publicable del proyecto: son públicas por diseño (los datos los protege RLS + login).
export const supabase = createClient(
  "https://iqiyhlcqnxwtdhmmrlsp.supabase.co",
  "sb_publishable_ksz73Q2yla8YN_n5U2demg_5800pWmg",
);

// 28-11: la base (Supabase Nano) a veces se congela unos segundos y una consulta cae por "statement timeout".
// Reintenta hasta 2 veces esas caídas antes de mostrar el error (no cambia ningún número).
export async function rpcReintento<T = unknown>(fn: string, args?: Record<string, unknown>, intentos = 3): Promise<{ data: T | null; error: { message: string } | null }> {
  let ultimo: { data: T | null; error: { message: string } | null } = { data: null, error: null };
  for (let i = 0; i < intentos; i++) {
    const r = await supabase.rpc(fn, args);
    ultimo = { data: (r.data as T) ?? null, error: r.error ? { message: r.error.message } : null };
    if (!r.error || !/timeout|fetch|network|503|502|504/i.test(r.error.message)) return ultimo;
    await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
  }
  return ultimo;
}

export type Level = "campaign" | "adset" | "ad";

export interface ReportRow {
  entity_id: string;
  entity_name: string;
  parent_name: string | null;
  status: string | null;
  thumbnail_url: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  link_clicks: number;
  landing_page_views: number;
  meta_schedules: number;
  agendas: number;
  preview_url?: string | null;
  page_id?: string | null;
  calificadas: number;
  calificadas_jessik: number;
  asistencias: number;
  ofertas: number;
  cierres: number;
  vendido: number;
  cobrado: number;
  /** 23-12: cuántas de las agendas/calificadas son reagendas (cita nueva de alguien con cita previa). */
  agendas_reag?: number;
  calificadas_reag?: number;
  calificadas_jessik_reag?: number;
}

export interface DailyRow {
  d: string;
  spend: number;
  agendas: number;
  calificadas: number;
  asistencias: number;
  cierres: number;
  cobrado: number;
  meta_schedules: number;
}

export interface SyncRow {
  source: string;
  last_ok: string | null;
  last_error: string | null;
}

export interface CierreRow {
  fecha: string;
  nombre: string | null;
  telefono: string | null;
  email: string | null;
  closer: string | null;
  modalidad: string | null;
  vendido: number;
  cobrado: number;
  campaign_name: string | null;
  adset_name: string | null;
  ad_name: string | null;
  ad_id: string | null;
  preview_url: string | null;
  page_id: string | null;
  cuenta: string;
}

export interface FunnelRow {
  producto: string;
  periodo: "actual" | "anterior";
  agendas: number;
  llamadas: number;
  llamadas_pasadas: number;
  canceladas: number;
  asistencias: number;
  asistencias_calificadas: number;
  ofertas: number;
  cierres: number;
  cierres_nuevos: number;
  cierres_seguimiento: number;
  vendido: number;
  cobrado: number;
  vendido_ads: number;
}

export interface ComercialData {
  funnel: FunnelRow[];
  closers: { closer: string; active: boolean; llamadas: number; llamadas_pasadas: number; asistencias: number; ofertas: number; cierres: number; vendido: number; cobrado: number; comision: number; en_seguimiento: number }[];
  objeciones: { motivo: string; producto: string; n: number }[];
  seguimientos: { id: string; nombre: string | null; closer: string | null; producto: string; etapa: string; motivo: string | null; proximo_seguimiento: string | null; primera_llamada: string | null; historico: boolean; dias_en_etapa: number | null }[];
  calidad: { id: string; nombre: string | null; closer: string | null; etapa: string; historico: boolean; producto: string; problema: string }[];
  setter?: { desde: string; agendas: number; contactadas: number; contactadas_antes: number; mediana_min: number | null; p90_min: number | null; sin_contactar_ahora: number };
  cierres: { fecha_cierre: string; nombre: string | null; closer: string | null; producto: string; valor: number; cobrado: number; plan_pago: string | null; metodo_cobro: string | null; saldo_pendiente: number | null; primera_llamada: string | null; dias_a_cierre: number | null; de_ads: boolean; historico: boolean; fuente: string | null }[];
}

export interface EmpresaRow {
  grupo: string;
  orden: number;
  periodo: "actual" | "anterior";
  agendas: number;
  asistencias: number;
  asistencias_calificadas: number;
  ofertas: number;
  cierres: number;
  cierres_seguimiento: number;
  cierres_totales: number;
  clientes_nuevos: number;
  vendido: number;
  cobrado: number;
  comisiones: number;
}

export interface SetterData {
  resumen: {
    setter: string; agendas: number; contactadas: number; contactadas_antes: number; pendientes: number; sin_registro: number;
    mediana_min: number | null; p90_min: number | null;
    pasadas_contactadas: number; asist_contactadas: number; pasadas_no_contactadas: number; asist_no_contactadas: number;
  }[];
  pendientes: { id: string; contact_id: string | null; nombre: string | null; telefono: string | null; producto: string; etapa: string; setter: string; agendada: string; llamada: string; horas_esperando: number; llamada_pasada: boolean }[];
}

export interface CierreDiaData {
  generado: string;
  ultima_sync: string | null;
  texto_equipo: string;
  items: { area: string; responsable: string; tipo: string; nombre: string; contact_id: string | null; opp_id: string | null; producto: string | null; etapa: string | null; detalle: string; referencia: string; es_de_hoy: boolean }[];
}

export interface MiDiaData {
  closer: string | null;
  hoy: string;
  llamadas: { id: string; contact_id: string | null; closer: string; hora: string; dia: string; nombre: string | null; telefono: string | null; email: string | null; etapa: string | null; producto: string; fuente: string | null; ingresos: string | null; negocio: string | null; status: string }[];
  seguimientos: { id: string; contact_id: string | null; nombre: string | null; telefono: string | null; closer: string | null; etapa: string; producto: string; motivo: string | null; proximo_seguimiento: string | null; historico: boolean }[];
  pendientes: { id: string; contact_id: string | null; nombre: string | null; closer: string | null; etapa: string; historico: boolean; problema: string }[];
}
