// 21-12-2026 (dueño): tabla de agendas BRUTAS, debajo de "Agendas calificadas" en Ads, desplegable (cerrada por defecto).
// Trae TODAS las agendas pagas del período (calificadas y NO) con el MOTIVO por el que no calificó y el ESTADO de la cita,
// con nombre/email/teléfono para poder contactar a alguien que se canceló automático (nicho/ingreso bajo).
// RPC public.agendas_brutas(p_from, p_to). Mismo rango y reloadKey que el dashboard. Orgánico excluido (tiene su propia tabla).
import { useEffect, useMemo, useState } from "react";
import { rpcReintento } from "../lib/supabase";

interface Row {
  contact_id: string;
  agendada_at: string;
  llamada_at: string | null;
  estado: string | null;
  tipo: "DFY" | "JessiK" | "No calificada";
  motivo: string | null;
  /** 23-12: cita nueva de un contacto que ya tenía una cita previa. Cuenta igual, se marca. */
  reagenda?: boolean;
  nombre: string | null;
  email: string | null;
  phone: string | null;
  nicho: string | null;
  ingresos: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  timezone: string | null;
}

type Col = [string, (r: Row) => string, string?];

const fecha = (s: string | null) =>
  s ? new Date(s).toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

const COLS: Col[] = [
  ["Agendó", (r) => fecha(r.agendada_at)],
  ["Nombre", (r) => r.nombre ?? "—", "name"],
  ["Tipo", (r) => r.tipo],
  ["Reagenda", (r) => (r.reagenda ? "Reagenda" : "—")],
  ["Motivo", (r) => r.motivo ?? "—", "long"],
  ["Estado", (r) => r.estado ?? "—"],
  ["Llamada", (r) => fecha(r.llamada_at)],
  ["Email", (r) => r.email ?? "—"],
  ["Teléfono", (r) => r.phone ?? "—"],
  ["Nicho", (r) => r.nicho ?? "—", "long"],
  ["Ingresos", (r) => r.ingresos ?? "—"],
  ["utm_campaign", (r) => r.utm_campaign ?? "—", "long"],
  ["utm_content", (r) => r.utm_content ?? "—"],
];

const TIPO_CLS: Record<string, string> = { DFY: "t-dfy", JessiK: "t-jessik", "No calificada": "t-nocal" };

export function AgendasBrutas({ from, to, reloadKey }: { from: string; to: string; reloadKey: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [soloNoCalif, setSoloNoCalif] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRows([]);
    rpcReintento<Row[]>("agendas_brutas", { p_from: from, p_to: to }).then(({ data, error }) => {
      if (!alive) return;
      setErr(error?.message ?? null);
      setRows((data ?? []) as Row[]);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [from, to, reloadKey]);

  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    let list = soloNoCalif ? rows.filter((r) => r.motivo !== "Calificada") : rows;
    if (t) list = list.filter((r) => COLS.some(([, get]) => get(r).toLowerCase().includes(t)));
    return list;
  }, [rows, q, soloNoCalif]);

  const calificadas = rows.filter((r) => r.motivo === "Calificada").length;
  const noCalif = rows.length - calificadas;
  const reagendas = rows.filter((r) => r.reagenda).length;

  return (
    <section className="card table-card agendas-card" aria-busy={loading}>
      <div className="table-head">
        <div className="agendas-title">
          <span className="chart-title">Agendas brutas</span>
          <span className="count-pill">{rows.length}</span>
          <span className="muted small">{calificadas} calificadas · {noCalif} no calificadas · {reagendas} reagendas</span>
        </div>
        <div className="agendas-ctrl">
          <label className="check">
            <input type="checkbox" checked={soloNoCalif} onChange={(e) => setSoloNoCalif(e.target.checked)} />
            Solo no calificadas
          </label>
          <input className="search" type="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {err && <p className="error">Error: {err}</p>}
      <div className="table-wrap agendas-wrap">
        <table className="agendas">
          <thead>
            <tr>{COLS.map(([l, , cls]) => <th key={l} className={cls}>{l}</th>)}</tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={`${r.contact_id}-${r.agendada_at}`}>
                {COLS.map(([l, get, cls]) => (
                  <td key={l} className={cls} title={cls === "long" ? get(r) : undefined}>
                    {l === "Tipo" ? <span className={`tipo ${TIPO_CLS[r.tipo] ?? ""}`}>{r.tipo}</span>
                      : l === "Reagenda" ? (r.reagenda ? <span className="tipo t-reagenda">Reagenda</span> : "—")
                      : l === "Email" && r.email ? <a href={`mailto:${r.email}`}>{r.email}</a>
                      : get(r)}
                  </td>
                ))}
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={COLS.length} className="empty">{loading ? "Cargando…" : "Sin agendas en este período."}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
