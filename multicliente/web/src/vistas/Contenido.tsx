import { useEffect, useMemo, useState } from "react";
import { rpc, supabase } from "../lib/supabase";
import { money, num } from "../lib/format";
import { usePiezas } from "../lib/datos";
import { type Ctx, type FilaReporte, type LinkEstado, type Pieza, TIPO_LBL, nombrePieza, numeros, compacto, dec1, copiar } from "../lib/tipos";

type Formato = "reel" | "post" | "historia";
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const fechaLarga = (d: string) => { const x = new Date(d + "T12:00:00Z"); return `${DIAS[x.getUTCDay()]} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };
const fechaDeCodigo = (c: string) => c.match(/(\d{4}-\d{2}-\d{2})$/)?.[1] ?? null;
const nombreHistoria = (c: string) => c.replace(/^hist-/, "").replace(/-?\d{4}-\d{2}-\d{2}$/, "") || c;

export function Contenido({ ctx }: { ctx: Ctx }) {
  const { cliente, desde, hasta, recarga } = ctx;
  const piezas = usePiezas(ctx);
  const [formato, setFormato] = useState<Formato>("reel");
  const [filas, setFilas] = useState<FilaReporte[]>([]);
  const [links, setLinks] = useState<LinkEstado[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    const p = { p_cliente: cliente.id, desde, hasta };
    Promise.all([rpc<FilaReporte[]>("org_reporte", { ...p, modelo: "primero" }), rpc<LinkEstado[]>("org_links_estado", p)]).then(([r, l]) => {
      if (!vivo) return;
      setErr(r.error?.message ?? l.error?.message ?? null);
      setFilas((r.data ?? []).map((x) => numeros(x, ["registros", "leads_ig", "clics", "views", "ventas", "cobrado"])));
      setLinks((l.data ?? []).map((x) => numeros(x, ["clics", "registros"])));
      setLoading(false);
    });
    return () => { vivo = false; };
  }, [cliente.id, desde, hasta, recarga]);

  return (
    <div className="mc-vista" aria-busy={loading}>
      {err && <p className="error">Error: {err}</p>}
      <div className="seg mc-formatos" role="tablist" aria-label="Formato">
        {([["reel", "Reels"], ["post", "Posts"], ["historia", "Historias"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={formato === k} className={formato === k ? "on" : ""} onClick={() => setFormato(k)}>{l}</button>
        ))}
      </div>
      {formato === "historia"
        ? <Historias ctx={ctx} filas={filas} links={links} piezas={piezas} loading={loading} />
        : <Publicaciones formato={formato} ctx={ctx} filas={filas} piezas={piezas} loading={loading} />}
    </div>
  );
}

function Publicaciones({ formato, ctx, filas, piezas, loading }: { formato: "reel" | "post"; ctx: Ctx; filas: FilaReporte[]; piezas: Map<string, Pieza>; loading: boolean }) {
  const [orden, setOrden] = useState<"negocio" | "views" | "fecha">("negocio");
  const porPieza = useMemo(() => new Map(filas.map((r) => [r.pieza, r])), [filas]);
  const lista = useMemo(() => [...piezas.values()].filter((p) => {
    if (!p.permalink || !p.publicado_at || p.tipo === "historia") return false;
    if ((formato === "reel") !== (p.tipo === "reel")) return false;
    const d = new Date(p.publicado_at).toLocaleDateString("en-CA");
    return d >= ctx.desde && d <= ctx.hasta;
  }), [piezas, formato, ctx.desde, ctx.hasta]);
  const negocio = (p: Pieza) => { const r = porPieza.get(p.id); return r ? r.cobrado * 1e6 + r.registros * 1e3 + r.leads_ig : 0; };
  const ordenada = [...lista].sort((a, b) => orden === "views" ? (b.views ?? 0) - (a.views ?? 0) : orden === "fecha" ? +new Date(b.publicado_at!) - +new Date(a.publicado_at!) : negocio(b) - negocio(a) || (b.views ?? 0) - (a.views ?? 0));
  const tot = lista.reduce((s, p) => { const r = porPieza.get(p.id); return { v: s.v + (p.views ?? 0), c: s.c + (r?.leads_ig ?? 0), g: s.g + (r?.registros ?? 0), $: s.$ + (r?.cobrado ?? 0) }; }, { v: 0, c: 0, g: 0, $: 0 });
  const nombre = formato === "reel" ? "reels" : "posts";
  return (
    <div className="formato">
      <div className="fmt-resumen">
        <span><b>{num(lista.length)}</b> {nombre}</span>
        <span><b>{compacto(tot.v)}</b> vistas</span>
        <span><b>{num(tot.c)}</b> contactos</span>
        <span><b>{dec1(tot.g)}</b> registros</span>
        <span><b>{money(tot.$)}</b> cobrado</span>
      </div>
      <div className="seg" role="group" aria-label="Orden">
        {([["negocio", "Más resultados"], ["views", "Más vistas"], ["fecha", "Recientes"]] as const).map(([k, l]) => <button key={k} className={orden === k ? "on" : ""} onClick={() => setOrden(k)}>{l}</button>)}
      </div>
      <div className="ig-grid">
        {ordenada.map((p) => {
          const r = porPieza.get(p.id);
          return (
            <article key={p.id} className="ig-card">
              <a className="ig-media" href={p.permalink!} target="_blank" rel="noreferrer">
                {p.thumbnail_url ? <img src={p.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className="ig-sin-img">Sin imagen</div>}
                <span className={`ig-tipo t-${p.tipo}`}>{TIPO_LBL[p.tipo ?? ""] ?? p.tipo}</span>
                <span className="ig-views">▶ {compacto(p.views)}</span>
              </a>
              <div className="ig-body">
                <div className="muted small">{new Date(p.publicado_at!).toLocaleDateString("es-CL", { day: "2-digit", month: "short" })}</div>
                <div className="ig-titulo">{nombrePieza(p.id, piezas)}</div>
                <div className="ig-metr">
                  <span title="Alcance">👥 {compacto(p.alcance)}</span>
                  <span title="Guardados">🔖 {compacto(p.guardados)}</span>
                  <span title="Compartidos">↗ {compacto(p.compartidos)}</span>
                  <span title="Comentarios">💬 {compacto(p.comentarios)}</span>
                </div>
                <div className="ig-negocio">
                  <div><b>{num(r?.leads_ig ?? 0)}</b><span>contactos</span></div>
                  <div><b>{dec1(r?.registros ?? 0)}</b><span>registros</span></div>
                  <div className={r?.cobrado ? "cobro" : ""}><b>{r?.cobrado ? money(r.cobrado) : "—"}</b><span>cobrado</span></div>
                </div>
              </div>
            </article>
          );
        })}
        {!ordenada.length && !loading && <p className="vacio">No hay {nombre} publicados en este período{ctx.cliente.conectado ? "." : ". Conecta Instagram en «Conexiones» para traerlos."}</p>}
      </div>
    </div>
  );
}

interface Hist { codigo: string; fecha: string; toques: number; contactos: number; registros: number; cobrado: number; slug: string | null; url: string | null }

function Historias({ ctx, filas, links, piezas, loading }: { ctx: Ctx; filas: FilaReporte[]; links: LinkEstado[]; piezas: Map<string, Pieza>; loading: boolean }) {
  const hoy = new Date().toLocaleDateString("en-CA");
  const [nombre, setNombre] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [destino, setDestino] = useState("");
  const [tieneDestino, setTieneDestino] = useState(true);
  const [creando, setCreando] = useState(false);
  const [nuevo, setNuevo] = useState<{ url: string; codigo: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);

  useEffect(() => {
    supabase.from("org_clientes").select("destino_default").eq("id", ctx.cliente.id).maybeSingle().then(({ data }) => setTieneDestino(!!data?.destino_default));
  }, [ctx.cliente.id]);

  const hist = useMemo(() => {
    const m = new Map<string, Hist>();
    const dar = (c: string) => {
      if (!m.has(c)) { const f = fechaDeCodigo(c) ?? (piezas.get(c)?.publicado_at ? new Date(piezas.get(c)!.publicado_at!).toLocaleDateString("en-CA") : null); if (!f) return null; m.set(c, { codigo: c, fecha: f, toques: 0, contactos: 0, registros: 0, cobrado: 0, slug: null, url: null }); }
      return m.get(c)!;
    };
    for (const r of filas) if (r.tipo === "historia" || /^hist/.test(r.pieza)) { const h = dar(r.pieza); if (h) Object.assign(h, { contactos: r.leads_ig, registros: r.registros, cobrado: r.cobrado, toques: Math.max(h.toques, r.clics) }); }
    for (const l of links) if (/^hist/.test(l.pieza_id ?? "")) { const h = dar(l.pieza_id!); if (h) { h.toques = Math.max(h.toques, l.clics); h.slug = h.slug ?? l.slug; h.url = h.url ?? l.url; } }
    for (const p of piezas.values()) if (p.id.startsWith("hist")) dar(p.id);
    return [...m.values()].filter((h) => h.fecha >= ctx.desde && h.fecha <= ctx.hasta);
  }, [filas, links, piezas, ctx.desde, ctx.hasta]);
  const dias = useMemo(() => {
    const g = new Map<string, Hist[]>();
    for (const h of hist) g.set(h.fecha, [...(g.get(h.fecha) ?? []), h]);
    return [...g.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([f, hs]) => ({ fecha: f, hs: hs.sort((a, b) => b.cobrado - a.cobrado || b.registros - a.registros || b.toques - a.toques) }));
  }, [hist]);
  const tot = hist.reduce((s, h) => ({ t: s.t + h.toques, g: s.g + h.registros, $: s.$ + h.cobrado }), { t: 0, g: 0, $: 0 });

  const crear = async () => {
    setCreando(true); setErr(null);
    const { data, error } = await rpc<{ slug: string; codigo: string; url: string }[]>("org_link_historia", { p_cliente: ctx.cliente.id, p_nombre: nombre, p_fecha: fecha, p_destino: destino.trim() || null });
    setCreando(false);
    if (error) { setErr(error.message); return; }
    const x = data?.[0];
    if (x) { setNuevo({ url: x.url, codigo: x.codigo }); setNombre(""); ctx.refrescar(); }
  };
  const cp = (u: string) => copiar(u).then(() => { setCopiado(u); setTimeout(() => setCopiado(null), 1500); }).catch(() => undefined);

  return (
    <div className="formato">
      <section className="card nuevo-link">
        <h3>Link para el sticker de una historia</h3>
        <p className="muted small">Una historia = un link. Cuenta los toques del sticker y une cada registro y venta con esa historia y su día.</p>
        <div className="nl-form">
          <label>Nombre de la historia<input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="001-webinar" /></label>
          <label>Se publica el<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          {!tieneDestino && <label>A dónde lleva<input type="url" value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="https://tu-pagina-de-registro.com" /></label>}
          <button className="primary" disabled={creando || !nombre.trim() || (!tieneDestino && !destino.trim())} onClick={crear}>{creando ? "Creando…" : "Crear link"}</button>
        </div>
        {err && <p className="error small">{err}</p>}
        {nuevo && (
          <div className="nl-ok">
            <code>{nuevo.url.replace(/^https?:\/\//, "")}</code>
            <button className="btn-sec" onClick={() => cp(nuevo.url)}>{copiado === nuevo.url ? "Copiado ✓" : "Copiar link"}</button>
          </div>
        )}
      </section>
      <div className="fmt-resumen">
        <span><b>{num(hist.length)}</b> historias</span>
        <span><b>{num(tot.t)}</b> toques</span>
        <span><b>{dec1(tot.g)}</b> registros</span>
        <span><b>{money(tot.$)}</b> cobrado</span>
      </div>
      <div className="hist-dias">
        {dias.map((d) => (
          <section key={d.fecha} className="card hist-dia">
            <header><b>{fechaLarga(d.fecha)}</b></header>
            <div className="mc-lista">
              {d.hs.map((h) => (
                <div key={h.codigo} className="mc-fila-hist">
                  <span className="mc-pz"><b>{nombreHistoria(h.codigo)}</b></span>
                  <span data-l="Toques">{h.slug ? num(h.toques) : "—"}</span>
                  <span data-l="Registros">{dec1(h.registros)}</span>
                  <span data-l="Cobrado" className={h.cobrado ? "good" : ""}>{h.cobrado ? money(h.cobrado) : "—"}</span>
                  <span>{h.url ? <button className="link" onClick={() => cp(h.url!)}>{copiado === h.url ? "Copiado" : "Copiar link"}</button> : null}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
        {!dias.length && !loading && <p className="vacio">No hay historias en este período. Crea el link de la próxima arriba.</p>}
      </div>
    </div>
  );
}
