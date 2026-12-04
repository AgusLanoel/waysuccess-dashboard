import { useEffect, useState } from "react";
import { rpc } from "../lib/supabase";
import { money, num } from "../lib/format";
import { usePiezas } from "../lib/datos";
import { type Ctx, type Pieza, nombrePieza, numeros, fechaHora, fechaCorta } from "../lib/tipos";

interface LeadIG { lead_id: number; usuario: string | null; nombre: string | null; primer_toque: string; ultimo_toque: string; toques: number; pieza_primera: string | null; ultimo_tipo: string | null; ultimo_texto: string | null; link: string | null; registrado: boolean; cobrado: number }
interface Registro { persona: string; lead_id: number | null; nombre: string | null; email: string | null; telefono: string | null; ig_username: string | null; primer_registro: string; registros: number; pieza_primera: string | null; pieza_ultima: string | null; en_cohorte: boolean; ventas: number; cobrado: number }
interface Paso { at: string; paso: string; detalle: string | null; pieza_id: string | null }

const TIPO: Record<string, string> = { comentario: "Comentó", historia: "Respondió una historia", dm_kw: "DM con palabra clave", dm_frio: "Escribió por DM", compartido: "Compartió una publicación" };
const PASO: Record<string, [string, string]> = {
  comentario: ["💬", "Comentó"], historia: ["📸", "Respondió una historia"], dm_kw: ["✉️", "DM con palabra clave"], dm_frio: ["✉️", "Escribió por DM"],
  compartido: ["🔁", "Compartió"], dm_enviado: ["📩", "Le llegó su link"], dm_fallido: ["⚠️", "No se pudo mandar el DM"],
  clic: ["👆", "Abrió su link"], registro: ["🧾", "Se registró"], pago: ["💰", "Pagó"],
};

function Recorrido({ ctx, lead, piezas }: { ctx: Ctx; lead: number; piezas: Map<string, Pieza> }) {
  const [pasos, setPasos] = useState<Paso[] | null>(null);
  useEffect(() => { rpc<Paso[]>("org_ig_recorrido", { p_cliente: ctx.cliente.id, p_lead: lead }).then(({ data }) => setPasos(data ?? [])); }, [ctx.cliente.id, lead]);
  if (!pasos) return <p className="muted small">Cargando…</p>;
  const llego = new Set(pasos.map((p) => (PASO[p.paso] ? p.paso : "registro")));
  const faltan = [["dm_enviado", "Recibir su link"], ["clic", "Abrir el link"], ["registro", "Registrarse"], ["pago", "Pagar"]].filter(([k]) => !llego.has(k));
  return (
    <ol className="timeline">
      {pasos.map((p, i) => {
        const [ico, txt] = PASO[p.paso] ?? ["🧾", "Se registró"];
        const pz = p.pieza_id ? piezas.get(p.pieza_id) : undefined;
        return (
          <li key={i} className={`tl-${p.paso}`}>
            <span className="tl-ico" aria-hidden>{ico}</span>
            <div>
              <b>{txt}</b> <span className="muted small">{fechaHora(p.at)}</span>
              {p.paso === "pago" ? <div>{money(Number(p.detalle))}</div> : p.detalle && p.paso !== "clic" ? <div className="muted small">“{p.detalle.slice(0, 120)}”</div> : null}
              {p.pieza_id && <div className="small">en {pz?.permalink ? <a href={pz.permalink} target="_blank" rel="noreferrer">{nombrePieza(p.pieza_id, piezas).slice(0, 70)}</a> : nombrePieza(p.pieza_id, piezas)}</div>}
            </div>
          </li>
        );
      })}
      {faltan.map(([k, txt]) => <li key={k} className="tl-pendiente"><span className="tl-ico" aria-hidden>○</span><div className="muted">{txt}</div></li>)}
    </ol>
  );
}

export function Leads({ ctx }: { ctx: Ctx }) {
  const { cliente, desde, hasta, recarga } = ctx;
  const piezas = usePiezas(ctx);
  const [modo, setModo] = useState<"ig" | "reg">("ig");
  const [ig, setIg] = useState<LeadIG[]>([]);
  const [reg, setReg] = useState<Registro[]>([]);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    const p = { p_cliente: cliente.id, desde, hasta };
    Promise.all([rpc<LeadIG[]>("org_ig_leads", p), rpc<Registro[]>("org_base", p)]).then(([a, b]) => {
      if (!vivo) return;
      setErr(a.error?.message ?? b.error?.message ?? null);
      setIg((a.data ?? []).map((x) => numeros(x, ["toques", "cobrado"])));
      setReg((b.data ?? []).filter((x) => x.en_cohorte).map((x) => numeros(x, ["registros", "ventas", "cobrado"])));
      setLoading(false);
    });
    return () => { vivo = false; };
  }, [cliente.id, desde, hasta, recarga]);

  const f = q.trim().toLowerCase();
  const igV = f ? ig.filter((l) => `${l.usuario} ${l.nombre}`.toLowerCase().includes(f)) : ig;
  const regV = f ? reg.filter((r) => `${r.nombre} ${r.email} ${r.ig_username} ${r.telefono}`.toLowerCase().includes(f)) : reg;

  return (
    <div className="mc-vista" aria-busy={loading}>
      {err && <p className="error">Error: {err}</p>}
      <div className="mc-sec-head">
        <div className="seg" role="tablist" aria-label="Tipo de lead">
          <button role="tab" aria-selected={modo === "ig"} className={modo === "ig" ? "on" : ""} onClick={() => setModo("ig")}>Instagram ({num(ig.length)})</button>
          <button role="tab" aria-selected={modo === "reg"} className={modo === "reg" ? "on" : ""} onClick={() => setModo("reg")}>Registros ({num(reg.length)})</button>
        </div>
        <input className="mc-buscar" type="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar lead" />
      </div>
      <p className="muted small">{modo === "ig" ? "Personas que comentaron, respondieron una historia o escribieron por DM. Toca una para ver su recorrido." : "Personas que se registraron en tu webinar o formulario en el período, con la primera y la última pieza que tocaron."}</p>

      <div className="mc-leads">
        {modo === "ig" && igV.map((l) => {
          const id = `L${l.lead_id}`;
          const etapa = l.cobrado > 0 ? ["Pagó", "e-pago"] : l.registrado ? ["Se registró", "e-agenda"] : l.link ? ["Link enviado", "e-link"] : ["Interactuó", "e-toque"];
          return (
            <article key={id} className={`card mc-lead ${abierto === id ? "abierto" : ""}`}>
              <button className="mc-lead-head" onClick={() => setAbierto(abierto === id ? null : id)} aria-expanded={abierto === id}>
                <span className="avatar" aria-hidden>{(l.usuario ?? "?").slice(0, 1).toUpperCase()}</span>
                <span className="mc-lead-txt">
                  <b>{l.usuario ? `@${l.usuario}` : "Usuario sin resolver"}</b>
                  <span className="muted small clamp">{TIPO[l.ultimo_tipo ?? ""] ?? l.ultimo_tipo}{l.ultimo_texto ? ` · “${l.ultimo_texto}”` : ""}</span>
                  <span className="muted small clamp">Llegó por {nombrePieza(l.pieza_primera, piezas)} · {fechaCorta(l.primer_toque)}</span>
                </span>
                <span className="mc-lead-der"><span className={`etapa ${etapa[1]}`}>{etapa[0]}</span>{l.cobrado > 0 && <b className="good small">{money(l.cobrado)}</b>}</span>
              </button>
              {abierto === id && <Recorrido ctx={ctx} lead={l.lead_id} piezas={piezas} />}
            </article>
          );
        })}
        {modo === "reg" && regV.map((r) => (
          <article key={r.persona} className={`card mc-lead ${abierto === r.persona ? "abierto" : ""}`}>
            <button className="mc-lead-head" onClick={() => setAbierto(abierto === r.persona ? null : r.persona)} aria-expanded={abierto === r.persona}>
              <span className="avatar" aria-hidden>{(r.nombre ?? r.email ?? "?").slice(0, 1).toUpperCase()}</span>
              <span className="mc-lead-txt">
                <b>{r.nombre || r.email || r.telefono || "Sin nombre"}</b>
                <span className="muted small clamp">{[r.email, r.telefono, r.ig_username ? `@${r.ig_username}` : null].filter(Boolean).join(" · ")}</span>
                <span className="muted small clamp">Primer toque: {nombrePieza(r.pieza_primera, piezas)}{r.pieza_ultima && r.pieza_ultima !== r.pieza_primera ? ` · último: ${nombrePieza(r.pieza_ultima, piezas)}` : ""}</span>
              </span>
              <span className="mc-lead-der"><span className="muted small">{fechaCorta(r.primer_registro)}</span>{r.cobrado > 0 && <b className="good small">{money(r.cobrado)}</b>}</span>
            </button>
            {abierto === r.persona && (r.lead_id ? <Recorrido ctx={ctx} lead={r.lead_id} piezas={piezas} /> : <p className="muted small mc-sin-ig">Todavía no la pudimos unir con una cuenta de Instagram{r.registros > 1 ? ` · se registró ${r.registros} veces` : ""}.</p>)}
          </article>
        ))}
        {!loading && (modo === "ig" ? !igV.length : !regV.length) && <p className="vacio">{f ? "Nadie coincide con la búsqueda." : modo === "ig" ? "Nadie interactuó con tu Instagram en este período." : "No hay registros en este período."}</p>}
      </div>
    </div>
  );
}
