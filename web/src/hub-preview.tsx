import { createRoot } from "react-dom/client";
import { supabase } from "./lib/supabase";
import { Hub, type AreaKey } from "./hub/Hub";

// Solo vista previa local: reemplaza las RPC por datos de ejemplo (parecidos a los del dashboard real).
const MOCK: Record<string, unknown> = {
  comercial_empresa: [
    { grupo: "Comercial", orden: 1, periodo: "actual", agendas: 199, asistencias: 44, asistencias_calificadas: 30, ofertas: 20, cierres: 6, cierres_seguimiento: 0, cierres_totales: 6, clientes_nuevos: 6, vendido: 105000, cobrado: 29133, comisiones: 874 },
  ],
  report: [
    { entity_id: "c1", entity_name: "CBO A", parent_name: null, status: "ACTIVE", thumbnail_url: null, spend: 6200, impressions: 410000, clicks: 9000, link_clicks: 7200, landing_page_views: 5100, meta_schedules: 60, agendas: 130, calificadas: 54, calificadas_jessik: 6, asistencias: 28, ofertas: 12, cierres: 4, vendido: 70000, cobrado: 19000 },
    { entity_id: "c2", entity_name: "CBO B", parent_name: null, status: "ACTIVE", thumbnail_url: null, spend: 2992, impressions: 190000, clicks: 4100, link_clicks: 3300, landing_page_views: 2300, meta_schedules: 28, agendas: 69, calificadas: 24, calificadas_jessik: 4, asistencias: 12, ofertas: 8, cierres: 2, vendido: 35000, cobrado: 10133 },
  ],
  ads_show_rate: { pasadas: 74, asistencias: 40, por_venir: 13 },
  mrr: { mrr: 12400, arr: 148800, clientes: 9, mrr_nuevo: 3100, clientes_nuevos: 2 },
  refresh_estado: { ultima: new Date().toISOString() },
};
(supabase as unknown as { rpc: (fn: string) => Promise<{ data: unknown; error: null }> }).rpc = async (fn: string) => ({ data: MOCK[fn] ?? null, error: null });

const hashArea = (): AreaKey => {
  const h = (location.hash || "").replace("#", "") as AreaKey;
  return (["ceo", "gerencia", "marketing", "comercial", "finanzas", "entrega"] as AreaKey[]).includes(h) ? h : "ceo";
};
const root = createRoot(document.getElementById("root")!);
const pintar = () =>
  root.render(
    <Hub
      key={location.hash}
      email="preview@waysuccess"
      initialArea={hashArea()}
      from="2026-12-01" to="2026-12-14" reloadKey={0}
      onActualizar={() => {}} actualizando={false} ultima="14/12, 13:00"
      onOpenDash={(t) => alert(`Abrir dashboard → ${t}`)}
    />,
  );
window.addEventListener("hashchange", pintar);
pintar();
