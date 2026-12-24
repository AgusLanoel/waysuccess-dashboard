// 01-11-2026: lista de agendas calificadas del período (reemplaza los gráficos por día en Ads).
// Misma regla que el KPI: primera agenda calificada por persona, solo tráfico pago, día en hora del Pacífico.
// 28-11: el mismo componente sirve a Orgánico (origen="organico" → RPC agendas_organicas, misma regla que la tarjeta
// "Agendas" de Orgánico), con la columna Pieza y el selector Calificadas / Todas.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { rpcReintento } from "../lib/supabase";

interface Row {
  contact_id: string;
  agendada_at: string;
  llamada_at: string | null;
  estado: string | null;
  tipo: "DFY" | "JessiK" | "No calificada";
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
  /** 23-12 (solo Ads): cita nueva de un contacto que ya tenía cita previa. Cuenta igual, se marca. */
  reagenda?: boolean;
  pieza?: string | null;
  /** 07-12: último toque = la pieza con la que agendó */
  pieza_ultima?: string | null;
  ref?: string | null;
  landing?: string | null;
}

type Col = [string, (r: Row) => string, string?];

const fecha = (s: string | null) =>
  s ? new Date(s).toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

const COLS: Col[] = [
  ["Agendó", (r) => fecha(r.agendada_at)],
  ["Nombre", (r) => r.nombre ?? "—", "name"],
  ["Tipo", (r) => r.tipo],
  ["Llamada", (r) => fecha(r.llamada_at)],
  ["Email", (r) => r.email ?? "—"],
  ["Nicho", (r) => r.nicho ?? "—"],
  ["Ingresos", (r) => r.ingresos ?? "—"],
  ["Teléfono", (r) => r.phone ?? "—"],
  ["utm_medium", (r) => r.utm_medium ?? "—"],
  ["utm_campaign", (r) => r.utm_campaign ?? "—", "long"],
  ["utm_content", (r) => r.utm_content ?? "—"],
  ["utm_source", (r) => r.utm_source ?? "—"],
  ["Zona horaria", (r) => r.timezone ?? "—"],
];

const TIPO_CLS: Record<string, string> = { DFY: "t-dfy", JessiK: "t-jessik", "No calificada": "t-nocal" };

interface Props {
  from: string;
  to: string;
  reloadKey: number;
  /** "ads" (por defecto) = agendas pagas; "organico" = agendas orgánicas con su pieza */
  origen?: "ads" | "organico";
  /** Nombre legible de la pieza (solo Orgánico) */
  nombrePieza?: (id: string) => string;
  /** Contenido de la celda Pieza (nombre + link a Instagram si existe) */
  celdaPieza?: (id: string) => ReactNode;
}

export function AgendasCalificadas({ from, to, reloadKey, origen = "ads", nombrePieza, celdaPieza }: Props) {
  const org = origen === "organico";
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [todas, setTodas] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRows([]); // no dejar la lista del período anterior mientras carga el nuevo
    const req = org
      ? rpcReintento<Row[]>("agendas_organicas", { p_from: from, p_to: to, p_todas: todas })
      : rpcReintento<Row[]>("agendas_calificadas", { p_from: from, p_to: to });
    req.then(({ data, error }) => {
      if (!alive) return;
      setErr(error?.message ?? null);
      setRows((data ?? []) as Row[]);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [from, to, reloadKey, org, todas]);

  const cols = useMemo<Col[]>(() => {
    // 23-12 (solo Ads): columna "Reagenda" (cita nueva de alguien que ya tenía cita; cuenta igual).
    if (!org) return [...COLS.slice(0, 3), ["Reagenda", (r) => (r.reagenda ? "Reagenda" : "—")] as Col, ...COLS.slice(3)];
    // 07-12 (dueño): la pieza se separa en primer toque (cómo nos conoció) y último toque (de dónde viene la agenda).
    const nom = (id?: string | null) => (id ? (nombrePieza ? nombrePieza(id) : id) : "—");
    const ultima: Col = ["Agendó desde", (r) => nom(r.pieza_ultima ?? r.pieza), "name"];
    const primera: Col = ["Primer toque", (r) => nom(r.pieza), "name"];
    const dec = (v?: string | null) => { if (!v) return "—"; try { return decodeURIComponent(v); } catch { return v; } };
    const extra: Col[] = [["Referrer", (r) => dec(r.ref), "long"], ["Landing", (r) => dec(r.landing), "long"]];
    return [...COLS.slice(0, 3), ultima, primera, ...COLS.slice(3), ...extra];
  }, [org, nombrePieza]);

  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => cols.some(([, get]) => get(r).toLowerCase().includes(t))) : rows;
  }, [rows, q, cols]);

  const dfy = rows.filter((r) => r.tipo === "DFY").length;
  const jessik = rows.filter((r) => r.tipo === "JessiK").length;
  const nocal = rows.length - dfy - jessik;
  const reagendas = rows.filter((r) => r.reagenda).length;

  return (
    <section className="card table-card agendas-card" aria-busy={loading}>
      <div className="table-head">
        <div className="agendas-title">
          <span className="chart-title">{org && todas ? "Agendas orgánicas" : org ? "Agendas calificadas orgánicas" : "Agendas calificadas"}</span>
          <span className="count-pill">{rows.length}</span>
          <span className="muted small">{dfy} DFY · {jessik} JessiK{org && todas ? ` · ${nocal} no calificadas` : ""}{!org && reagendas ? ` · ${reagendas} reagendas` : ""}</span>
        </div>
        <div className="agendas-ctrl">
          {org && (
            <div className="seg" role="tablist" aria-label="Qué agendas">
              <button role="tab" aria-selected={!todas} className={!todas ? "on" : ""} onClick={() => setTodas(false)}>Calificadas</button>
              <button role="tab" aria-selected={todas} className={todas ? "on" : ""} onClick={() => setTodas(true)}>Todas</button>
            </div>
          )}
          <input className="search" type="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {err && <p className="error">Error: {err}</p>}
      <div className="table-wrap agendas-wrap">
        <table className="agendas">
          <thead>
            <tr>{cols.map(([l, , cls]) => <th key={l} className={cls}>{l}</th>)}</tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={`${r.contact_id}-${r.agendada_at}`}>
                {cols.map(([l, get, cls]) => (
                  <td key={l} className={cls} title={cls === "long" ? get(r) : undefined}>
                    {l === "Tipo" ? <span className={`tipo ${TIPO_CLS[r.tipo] ?? ""}`}>{r.tipo}</span>
                      : l === "Reagenda" ? (r.reagenda ? <span className="tipo t-reagenda">Reagenda</span> : "—")
                      : l === "Agendó desde" && (r.pieza_ultima ?? r.pieza) && celdaPieza ? celdaPieza((r.pieza_ultima ?? r.pieza)!)
                      : l === "Primer toque" && r.pieza && celdaPieza ? celdaPieza(r.pieza)
                      : get(r)}
                  </td>
                ))}
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={cols.length} className="empty">{loading ? "Cargando…" : org ? "Sin agendas orgánicas en este período." : "Sin agendas calificadas en este período."}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
