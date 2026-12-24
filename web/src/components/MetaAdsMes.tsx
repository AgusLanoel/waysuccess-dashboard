import { useEffect, useState } from "react";
import { rpcReintento, type ReportRow } from "../lib/supabase";
import { iso, money, money0, num } from "../lib/format";

// Metas de ads del mes, copiadas de Proyecciones (artifact 1kQNgGyS…#marketing, doc area_marketing/AAAA-MM).
// Semanas: S1 = 1–7, S2 = 8–14, S3 = 15–21, S4 = 22–28, S5 = 29 al fin de mes. Si cambian las proyecciones, cambiar acá.
interface MetaMes { dfy: number[]; jessik: number[]; inversion: number[]; cpa: number; organico: number[] }
const METAS: Record<string, MetaMes> = {
  "2026-12": {
    dfy: [21, 23, 23, 21, 11],
    jessik: [27, 30, 30, 27, 14],
    inversion: [5200, 5900, 5900, 5200, 2800],
    cpa: 110,
    organico: [12, 15, 15, 12, 6], // mínimo 60, 2 por día
  },
};

const sum = (a: number[]) => a.reduce((t, x) => t + x, 0);

// Cuánto de la meta del mes debería estar hecho ahora, repartido por semana y dentro de la semana por tiempo transcurrido
function esperado(semanas: number[], ahora: Date) {
  const dia = ahora.getDate() - 1 + (ahora.getHours() * 60 + ahora.getMinutes()) / 1440; // días transcurridos (decimal)
  const finMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate();
  let total = 0;
  semanas.forEach((m, i) => {
    const ini = i * 7, fin = i === 4 ? finMes : ini + 7;
    total += m * Math.min(1, Math.max(0, (dia - ini) / (fin - ini)));
  });
  return total;
}

function Barra({ titulo, real, meta, ritmo, fmt, detalle }: { titulo: string; real: number; meta: number; ritmo: number; fmt: (n: number) => string; detalle?: string }) {
  const p = meta > 0 ? Math.min(1, real / meta) : 0;
  const pr = meta > 0 ? Math.min(1, ritmo / meta) : 0;
  const alDia = real >= ritmo;
  return (
    <div className="meta-barra">
      <div className="meta-fila">
        <span className="meta-titulo">{titulo}</span>
        <span className="meta-num"><b>{fmt(real)}</b> de {fmt(meta)} · {Math.round(p * 100)}%</span>
      </div>
      <div className="meta-pista" role="progressbar" aria-valuenow={real} aria-valuemax={meta} aria-label={titulo}>
        <div className={`meta-relleno ${alDia ? "ok" : "atras"}`} style={{ width: `${p * 100}%` }} />
        <div className="meta-ritmo" style={{ left: `${pr * 100}%` }} title={`Debería ir en ${fmt(ritmo)} a esta hora`} />
      </div>
      <div className="meta-sub">
        <span className={alDia ? "ok" : "atras"}>{alDia ? "Al día" : "Atrasado"}: debería ir en {fmt(ritmo)} ({alDia ? "+" : "−"}{fmt(Math.abs(real - ritmo))})</span>
        {detalle && <span>{detalle}</span>}
      </div>
    </div>
  );
}

export function MetaAdsMes({ reloadKey }: { reloadKey: number }) {
  const [ahora, setAhora] = useState(() => new Date());
  const [row, setRow] = useState<{ spend: number; dfy: number; jessik: number; reag: number } | null>(null);
  const [act, setAct] = useState<Date | null>(null);
  const mes = iso(ahora).slice(0, 7);
  const meta = METAS[mes];

  useEffect(() => {
    if (!meta) return;
    let vivo = true;
    const cargar = async () => {
      const t = new Date();
      const desde = iso(new Date(t.getFullYear(), t.getMonth(), 1));
      const r = await rpcReintento("report", { p_from: desde, p_to: iso(t), p_level: "campaign" });
      if (!vivo || r.error) return;
      const rows = (r.data ?? []) as ReportRow[];
      setRow({
        spend: rows.reduce((s, x) => s + (Number(x.spend) || 0), 0),
        dfy: rows.reduce((s, x) => s + (Number(x.calificadas) || 0), 0),
        jessik: rows.reduce((s, x) => s + (Number(x.calificadas_jessik) || 0), 0),
        reag: rows.reduce((s, x) => s + (Number(x.calificadas_reag) || 0) + (Number(x.calificadas_jessik_reag) || 0), 0),
      });
      setAhora(t);
      setAct(t);
    };
    cargar();
    return () => { vivo = false; };
  }, [mes, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!meta) return null;
  const metaCalif = sum(meta.dfy) + sum(meta.jessik);
  const metaInv = sum(meta.inversion);
  const calif = row ? row.dfy + row.jessik : 0;
  const spend = row?.spend ?? 0;
  const cpa = calif > 0 ? spend / calif : null;
  const finMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate();
  const diasRest = Math.max(1, finMes - ahora.getDate() + 1);
  const faltan = Math.max(0, metaCalif - calif);
  const nombreMes = ahora.toLocaleString("es", { month: "long" });
  // 23-12: split nuevas vs reagendas (las reagendas cuentan en el total)
  const reag = row?.reag ?? 0;
  const nuevas = calif - reag;
  const pctNuevas = metaCalif > 0 ? Math.round((nuevas / metaCalif) * 100) : 0;

  return (
    <section className="card meta-mes" aria-busy={!row}>
      <div className="meta-cab">
        <h2 className="section-title">Meta de {nombreMes} · Ads</h2>
        <span className="muted">
          {act ? <><span className="live" title="Se actualiza con el botón Actualizar" /> {act.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</> : "Cargando…"}
        </span>
      </div>
      <Barra
        titulo="Agendas calificadas"
        real={calif}
        meta={metaCalif}
        ritmo={esperado(meta.dfy, ahora) + esperado(meta.jessik, ahora)}
        fmt={(n) => num(Math.round(n))}
        detalle={`${num(nuevas)} nuevas + ${num(reag)} reagendas · solo nuevas ${num(nuevas)}/${num(metaCalif)} = ${pctNuevas}% · DFY ${num(row?.dfy ?? 0)}/${sum(meta.dfy)} · JessiK ${num(row?.jessik ?? 0)}/${sum(meta.jessik)} · faltan ${num(faltan)} en ${diasRest} días → ${(faltan / diasRest).toFixed(1)}/día`}
      />
      <Barra
        titulo="Inversión"
        real={spend}
        meta={metaInv}
        ritmo={esperado(meta.inversion, ahora)}
        fmt={(n) => money0(n)}
        detalle={`Costo por calificada ${cpa == null ? "—" : money(cpa)} · meta ≤ ${money(meta.cpa)}`}
      />
    </section>
  );
}

// 04-12: misma barra para Orgánico. Agendas = calificadas (DFY o JessiK) con la misma regla que la tarjeta "Agendas" de Orgánico (org_base).
export function MetaOrganicoMes({ reloadKey }: { reloadKey: number }) {
  const [ahora, setAhora] = useState(() => new Date());
  const [agendas, setAgendas] = useState<number | null>(null);
  const [act, setAct] = useState<Date | null>(null);
  const mes = iso(ahora).slice(0, 7);
  const meta = METAS[mes];

  useEffect(() => {
    if (!meta) return;
    let vivo = true;
    const cargar = async () => {
      const t = new Date();
      const r = await rpcReintento<{ agendo: boolean }[]>("org_base", { desde: iso(new Date(t.getFullYear(), t.getMonth(), 1)), hasta: iso(t) });
      if (!vivo || r.error) return;
      setAgendas((r.data ?? []).filter((x) => x.agendo).length);
      setAhora(t);
      setAct(t);
    };
    cargar();
    return () => { vivo = false; };
  }, [mes, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!meta) return null;
  const metaOrg = sum(meta.organico);
  const real = agendas ?? 0;
  const finMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate();
  const diasRest = Math.max(1, finMes - ahora.getDate() + 1);
  const faltan = Math.max(0, metaOrg - real);
  const hoyDia = ahora.getDate();

  return (
    <section className="card meta-mes" aria-busy={agendas == null}>
      <div className="meta-cab">
        <h2 className="section-title">Meta de {ahora.toLocaleString("es", { month: "long" })} · Orgánico</h2>
        <span className="muted">
          {act ? <><span className="live" title="Se actualiza con el botón Actualizar" /> {act.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</> : "Cargando…"}
        </span>
      </div>
      <Barra
        titulo="Agendas calificadas orgánicas"
        real={real}
        meta={metaOrg}
        ritmo={esperado(meta.organico, ahora)}
        fmt={(n) => num(Math.round(n))}
        detalle={`Promedio ${(real / hoyDia).toFixed(1)}/día (mínimo 2) · faltan ${num(faltan)} en ${diasRest} días → ${(faltan / diasRest).toFixed(1)}/día`}
      />
    </section>
  );
}
