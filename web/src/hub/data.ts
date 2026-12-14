// ───────── Datos en vivo del Hub (una sola carga para todas las áreas) ─────────
// Reusa las mismas RPC del dashboard para que los números COINCIDAN con las pestañas:
//   comercial_empresa → Comercial y parte de CEO
//   report + ads_show_rate → Marketing/Ads y parte de CEO
//   mrr → CEO (recurrente)
// Degrada con gracia: si una RPC no devuelve datos (permisos o período vacío), ese bloque queda en null.
import { useEffect, useState } from "react";
import { rpcReintento, type EmpresaRow, type ReportRow } from "../lib/supabase";

export interface ComercialKpis {
  agendas: number; asistencias: number; ofertas: number; cierres: number;
  vendido: number; cobrado: number; comisiones: number;
  pctAsistencia: number | null; pctCierre: number | null; pctOfertas: number | null;
}
export interface MarketingKpis {
  inversion: number; agendas: number; calificadas: number;
  cpa: number | null; cpq: number | null; qrate: number | null;
  ctr: number | null; cpm: number | null; visitas: number;
}
export interface Mrr { mrr: number; arr: number; clientes: number; mrr_nuevo: number; clientes_nuevos: number }
export interface Show { pasadas: number; asistencias: number; por_venir: number }

export interface HubData {
  comercial: ComercialKpis | null;
  marketing: MarketingKpis | null;
  mrr: Mrr | null;
  show: Show | null;
  loading: boolean;
  err: string | null;
  sinAcceso: boolean; // true cuando las RPC devuelven vacío (el usuario no tiene vista total)
}

const calif = (r: ReportRow) => Number(r.calificadas || 0) + Number(r.calificadas_jessik || 0);
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export function useHubData(from: string, to: string, reloadKey: number): HubData {
  const [d, setD] = useState<HubData>({ comercial: null, marketing: null, mrr: null, show: null, loading: true, err: null, sinAcceso: false });
  useEffect(() => {
    let vivo = true;
    setD((x) => ({ ...x, loading: true, err: null }));
    Promise.all([
      rpcReintento<EmpresaRow[]>("comercial_empresa", { p_from: from, p_to: to, p_producto: "Todos" }),
      rpcReintento<ReportRow[]>("report", { p_from: from, p_to: to, p_level: "campaign" }),
      rpcReintento<Show>("ads_show_rate", { p_from: from, p_to: to }),
      rpcReintento<Mrr>("mrr", { p_from: from, p_to: to }),
    ]).then(([emp, rep, sr, m]) => {
      if (!vivo) return;
      const err = emp.error?.message ?? rep.error?.message ?? null;

      // Comercial: suma de los grupos del período actual (mismas filas que la Vista empresa)
      const filas = (emp.data ?? []).filter((r) => r.periodo === "actual");
      const comercial: ComercialKpis | null = filas.length
        ? (() => {
            const s = filas.reduce(
              (a, r) => ({
                agendas: a.agendas + Number(r.agendas || 0),
                asistencias: a.asistencias + Number(r.asistencias || 0),
                ofertas: a.ofertas + Number(r.ofertas || 0),
                cierres: a.cierres + Number(r.cierres_totales || 0),
                vendido: a.vendido + Number(r.vendido || 0),
                cobrado: a.cobrado + Number(r.cobrado || 0),
                comisiones: a.comisiones + Number(r.comisiones || 0),
              }),
              { agendas: 0, asistencias: 0, ofertas: 0, cierres: 0, vendido: 0, cobrado: 0, comisiones: 0 },
            );
            return {
              ...s,
              pctAsistencia: ratio(s.asistencias, s.agendas),
              pctCierre: ratio(s.cierres, s.asistencias),
              pctOfertas: ratio(s.ofertas, s.asistencias),
            };
          })()
        : null;

      // Marketing/Ads: suma de todas las campañas (excluye filas sintéticas "__*")
      const camp = (rep.data ?? []).filter((r) => !r.entity_id.startsWith("__"));
      const marketing: MarketingKpis | null = camp.length
        ? (() => {
            const t = camp.reduce(
              (a, r) => ({
                inversion: a.inversion + Number(r.spend || 0),
                agendas: a.agendas + Number(r.agendas || 0),
                calificadas: a.calificadas + calif(r),
                impressions: a.impressions + Number(r.impressions || 0),
                link_clicks: a.link_clicks + Number(r.link_clicks || 0),
                visitas: a.visitas + Number(r.landing_page_views || 0),
              }),
              { inversion: 0, agendas: 0, calificadas: 0, impressions: 0, link_clicks: 0, visitas: 0 },
            );
            return {
              inversion: t.inversion, agendas: t.agendas, calificadas: t.calificadas, visitas: t.visitas,
              cpa: ratio(t.inversion, t.agendas), cpq: ratio(t.inversion, t.calificadas), qrate: ratio(t.calificadas, t.agendas),
              ctr: ratio(t.link_clicks, t.impressions), cpm: t.impressions > 0 ? (t.inversion / t.impressions) * 1000 : null,
            };
          })()
        : null;

      setD({
        comercial, marketing,
        mrr: (m.data as Mrr) ?? null,
        show: (sr.data as Show) ?? null,
        loading: false, err,
        sinAcceso: !comercial && !marketing && !err,
      });
    });
    return () => { vivo = false; };
  }, [from, to, reloadKey]);
  return d;
}
