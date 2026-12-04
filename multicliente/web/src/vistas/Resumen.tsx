import { useEffect, useMemo, useState } from "react";
import { rpc } from "../lib/supabase";
import { money, num, pct, ratio } from "../lib/format";
import { usePiezas } from "../lib/datos";
import { type Ctx, type FilaReporte, TIPO_LBL, nombrePieza, numeros, dec1 } from "../lib/tipos";

type Modelo = "primero" | "ultimo";
interface Base { persona: string; en_cohorte: boolean; pieza_primera: string | null; ventas: number; cobrado: number }
interface Seg { cuenta: string; nuevos: number | null; dias_con_dato: number; total: number | null }

export function Resumen({ ctx }: { ctx: Ctx }) {
  const { cliente, desde, hasta, recarga } = ctx;
  const piezas = usePiezas(ctx);
  const [modelo, setModelo] = useState<Modelo>("primero");
  const [filas, setFilas] = useState<FilaReporte[]>([]);
  const [base, setBase] = useState<Base[]>([]);
  const [contactosIG, setContactosIG] = useState(0);
  const [segs, setSegs] = useState<Seg[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    const p = { p_cliente: cliente.id, desde, hasta };
    Promise.all([
      rpc<FilaReporte[]>("org_reporte", { ...p, modelo }),
      rpc<Base[]>("org_base", p),
      rpc<{ lead_id: number }[]>("org_ig_leads", p),
      rpc<Seg[]>("org_ig_seguidores_resumen", p),
    ]).then(([r, b, l, s]) => {
      if (!vivo) return;
      setErr(r.error?.message ?? b.error?.message ?? l.error?.message ?? null);
      setFilas((r.data ?? []).map((x) => numeros(x, ["registros", "leads_ig", "clics", "views", "ventas", "cobrado"])));
      setBase((b.data ?? []).map((x) => numeros(x, ["ventas", "cobrado"])));
      setContactosIG((l.data ?? []).length);
      setSegs((s.data ?? []).map((x) => numeros(x, ["nuevos", "dias_con_dato", "total"])));
      setLoading(false);
    });
    return () => { vivo = false; };
  }, [cliente.id, desde, hasta, modelo, recarga]);

  const t = useMemo(() => {
    const co = base.filter((x) => x.en_cohorte);
    return {
      registros: co.length,
      sinPieza: co.filter((x) => !x.pieza_primera || x.pieza_primera === "sin-pieza").length,
      clics: filas.reduce((s, f) => s + f.clics, 0),
      ventas: filas.reduce((s, f) => s + f.ventas, 0),
      cobrado: filas.reduce((s, f) => s + f.cobrado, 0),
    };
  }, [base, filas]);
  const ordenadas = useMemo(() => [...filas].sort((a, b) => {
    if ((a.pieza === "sin-pieza") !== (b.pieza === "sin-pieza")) return a.pieza === "sin-pieza" ? 1 : -1;
    return b.cobrado - a.cobrado || b.registros - a.registros || b.leads_ig - a.leads_ig || b.clics - a.clics;
  }), [filas]);
  const mejor = ordenadas.find((f) => f.pieza !== "sin-pieza" && (f.cobrado > 0 || f.registros > 0));
  const seg = segs[0];

  return (
    <div className="mc-vista" aria-busy={loading}>
      {err && <p className="error">Error: {err}</p>}
      <div className="mc-kpis">
        <div className="kpi"><div className="kpi-label">Contactos de Instagram</div><div className="kpi-value">{num(contactosIG)}</div><div className="kpi-sub">comentaron, respondieron una historia o escribieron por DM</div></div>
        <div className="kpi"><div className="kpi-label">Registros al webinar</div><div className="kpi-value">{num(t.registros)}</div><div className="kpi-sub">{t.registros ? `${pct(ratio(t.registros - t.sinPieza, t.registros), 0)} con su pieza identificada` : "personas nuevas en el período"}</div></div>
        <div className="kpi"><div className="kpi-label">Clics en tus links</div><div className="kpi-value">{num(t.clics)}</div><div className="kpi-sub">{t.clics ? `${pct(ratio(t.registros, t.clics), 0)} terminaron registrándose` : "links únicos de DMs, bio e historias"}</div></div>
        <div className="kpi destacado"><div className="kpi-label">Cobrado</div><div className="kpi-value">{money(t.cobrado)}</div><div className="kpi-sub">{num(t.ventas)} {t.ventas === 1 ? "venta" : "ventas"} por fecha de pago</div></div>
        {seg && seg.dias_con_dato > 0 && <div className="kpi"><div className="kpi-label">Seguidores nuevos</div><div className="kpi-value">+{num(seg.nuevos)}</div><div className="kpi-sub">{seg.total != null ? `${num(seg.total)} seguidores hoy` : ""}</div></div>}
      </div>

      {mejor && <p className="mc-destacado">La pieza que más trajo: <b>{nombrePieza(mejor.pieza, piezas)}</b> · {dec1(mejor.registros)} registros{mejor.cobrado ? ` · ${money(mejor.cobrado)}` : ""}</p>}

      <section className="card mc-seccion">
        <div className="mc-sec-head">
          <h2>Por pieza</h2>
          <div className="seg" role="group" aria-label="Modelo de atribución">
            <button className={modelo === "primero" ? "on" : ""} onClick={() => setModelo("primero")}>Primer toque</button>
            <button className={modelo === "ultimo" ? "on" : ""} onClick={() => setModelo("ultimo")}>Último toque</button>
          </div>
        </div>
        <p className="muted small">{modelo === "primero" ? "El registro se le da a la primera pieza que trajo a la persona." : "El registro se le da a la última pieza que tocó antes de registrarse."} Cobrado por fecha de pago.</p>
        <div className="mc-lista">
          <div className="mc-fila-pieza mc-cab" aria-hidden>
            <span>Pieza</span><span>Registros</span><span>Contactos</span><span>Clics</span><span>Cobrado</span>
          </div>
          {ordenadas.map((f) => {
            const p = piezas.get(f.pieza);
            return (
              <div key={f.pieza} className={`mc-fila-pieza ${f.pieza === "sin-pieza" ? "dim" : ""}`}>
                <span className="mc-pz">
                  {p?.thumbnail_url ? <img className="thumb" src={p.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb thumb-vacio" aria-hidden>{(TIPO_LBL[f.tipo] ?? "·").slice(0, 1)}</span>}
                  <span><b className="clamp">{nombrePieza(f.pieza, piezas)}</b><span className="muted small">{TIPO_LBL[f.tipo] ?? f.tipo}{p?.permalink ? <> · <a href={p.permalink} target="_blank" rel="noreferrer">Ver</a></> : null}</span></span>
                </span>
                <span data-l="Registros"><b>{dec1(f.registros)}</b></span>
                <span data-l="Contactos">{num(f.leads_ig)}</span>
                <span data-l="Clics">{num(f.clics)}</span>
                <span data-l="Cobrado" className={f.cobrado ? "good" : ""}>{f.cobrado ? money(f.cobrado) : "—"}</span>
              </div>
            );
          })}
          {!ordenadas.length && !loading && <p className="vacio">Todavía no hay datos en este período. Cuando la gente comente, toque tus links o se registre, aparece acá.</p>}
        </div>
      </section>
    </div>
  );
}
