import { useEffect, useState } from "react";
import { rpc } from "../lib/supabase";
import { num } from "../lib/format";
import { usePiezas } from "../lib/datos";
import { type Ctx, type Pieza, nombrePieza, hace } from "../lib/tipos";

type Disp = "comentario" | "dm" | "historia";
interface Auto {
  id: number | null; nombre: string; disparador: Disp; palabras: string[]; pieza_id: string | null; respuesta_publica: string | null; mensaje: string; destino: string | null; activa: boolean;
  mensaje_apertura: string | null; boton_apertura: string | null; boton_link: string | null; enviados?: number; fallidos?: number; links?: number; clics?: number; ultimo_envio?: string | null; ultimo_error?: string | null;
}
const DISP: Record<Disp, string> = { comentario: "Comenta en una publicación", dm: "Escribe por DM", historia: "Responde una historia" };
const NUEVA: Auto = {
  id: null, nombre: "", disparador: "comentario", palabras: [], pieza_id: null, respuesta_publica: "¡Te lo mandé por DM! 📩",
  mensaje_apertura: "¡Hola {nombre}! Gracias por escribir {palabra}. Toca el botón y te paso el link 👇", boton_apertura: "Quiero el link",
  mensaje: "Aquí tienes tu acceso: {link}", boton_link: null, destino: "", activa: false,
};
const previa = (m: string, palabra: string) => (m ?? "").split("{nombre_o_usuario}").join("María").split("{nombre}").join("María").split("{palabra}").join(palabra).split("{link}").join("tu-link.com/l/Ab3xQ9");

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""}`} disabled={disabled} onClick={onChange}><span /></button>;
}

function Conversacion({ a, chica }: { a: Auto; chica?: boolean }) {
  const pal = a.palabras.find((p) => p.trim())?.trim().toUpperCase() || "QUIERO";
  const dos = !!(a.mensaje_apertura && a.boton_apertura);
  return (
    <div className={`dm-conv ${chica ? "chica" : ""}`}>
      {dos && <>
        <div className={`dm-bubble ${chica ? "clamp3" : "grande"}`}>{previa(a.mensaje_apertura!, pal)}<span className="dm-btn">{a.boton_apertura}</span></div>
        {!chica && <div className="dm-yo">{a.boton_apertura}</div>}
      </>}
      {(!chica || !dos) && <div className={`dm-bubble ${chica ? "clamp3" : "grande"}`}>{previa(a.boton_link && !a.mensaje.includes("{link}") ? `${a.mensaje}\n${a.boton_link}: {link}` : a.mensaje, pal)}</div>}
    </div>
  );
}

export function Automatizaciones({ ctx }: { ctx: Ctx }) {
  const { cliente, admin, recarga } = ctx;
  const piezas = usePiezas(ctx);
  const [autos, setAutos] = useState<Auto[]>([]);
  const [edit, setEdit] = useState<Auto | null>(null);
  const [palabrasTxt, setPalabrasTxt] = useState("");
  const [guardando, setGuardando] = useState<number | "form" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [r, setR] = useState(0);

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    rpc<Auto[]>("org_automatizaciones_lista", { p_cliente: cliente.id }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErr(error.message);
      setAutos(data ?? []);
      setLoading(false);
    });
    return () => { vivo = false; };
  }, [cliente.id, recarga, r]);

  const abrir = (a: Auto) => { setEdit({ ...a }); setPalabrasTxt(a.palabras.join(", ")); setErr(null); setOk(null); };
  const guardar = async (a: Auto, desde: number | "form") => {
    setGuardando(desde); setErr(null); setOk(null);
    const palabras = desde === "form" ? palabrasTxt.split(",").map((p) => p.trim()).filter(Boolean) : a.palabras;
    const { error } = await rpc("org_automatizacion_guardar", {
      p_cliente: cliente.id, p_id: a.id, p_nombre: a.nombre.trim() || palabras[0] || "Sin nombre", p_disparador: a.disparador, p_palabras: palabras,
      p_mensaje: a.mensaje, p_respuesta: a.respuesta_publica ?? "", p_destino: a.destino ?? "", p_activa: a.activa, p_pieza: a.pieza_id ?? "",
      p_apertura: a.mensaje_apertura ?? "", p_boton_apertura: a.boton_apertura ?? "", p_boton_link: a.boton_link ?? "",
    });
    setGuardando(null);
    if (error) { setErr(error.message); return; }
    if (desde === "form") { setEdit(null); setOk(a.id ? "Cambios guardados." : "Automatización creada. Quedó apagada hasta que la prendas."); }
    setR((n) => n + 1);
  };
  const alternar = (a: Auto) => {
    if (!a.activa && !window.confirm(`¿Prender «${a.nombre}»? Desde ahora, cada persona que ${DISP[a.disparador].toLowerCase()} con ${a.palabras.length ? a.palabras.join(", ") : "cualquier texto"} recibe el DM automático.`)) return;
    guardar({ ...a, activa: !a.activa }, a.id!);
  };
  const linkOk = (a: Auto) => a.mensaje.includes("{link}") || !!a.boton_link?.trim();
  const largo = (s: string | null) => (s ?? "").length;
  const formOk = edit && linkOk(edit) && !(edit.mensaje_apertura?.trim() && !edit.boton_apertura?.trim()) && largo(edit.boton_apertura) <= 20 && largo(edit.boton_link) <= 20 && !!edit.destino?.trim();
  const piezasLista = [...piezas.values()].filter((p) => p.permalink && p.tipo !== "historia").sort((a, b) => +new Date(b.publicado_at ?? 0) - +new Date(a.publicado_at ?? 0)).slice(0, 60);

  return (
    <div className="mc-vista" aria-busy={loading}>
      <div className="mc-sec-head">
        <h2>Automatizaciones</h2>
        <button className="primary" onClick={() => abrir({ ...NUEVA })}>+ Nueva</button>
      </div>
      <p className="muted small">Palabra clave → mensaje de apertura con un botón → mensaje con el link único de cada persona. Las nuevas entran <b>apagadas</b>{admin ? "." : "; las prende tu agencia cuando estén revisadas."}</p>
      {err && <p className="error">{err}</p>}
      {ok && <p className="ok-msg">{ok}</p>}

      {edit && (
        <div className="card auto-editor mc-editor">
          <div className="auto-form">
            <h3>{edit.id ? `Editar «${edit.nombre}»` : "Nueva automatización"}</h3>
            <label>Nombre<input value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} placeholder="WEBINAR" /></label>
            <label>Cuándo se activa
              <select value={edit.disparador} onChange={(e) => setEdit({ ...edit, disparador: e.target.value as Disp })}>
                {Object.entries(DISP).map(([k, l]) => <option key={k} value={k}>Cuando alguien {l.toLowerCase()}</option>)}
              </select>
            </label>
            <label>Palabras clave <span className="muted">(separadas por coma · vacío = cualquier texto)</span><input value={palabrasTxt} onChange={(e) => setPalabrasTxt(e.target.value)} placeholder="WEBINAR, CLASE" /></label>
            {edit.disparador === "comentario" && <>
              <label>En qué publicación
                <select value={edit.pieza_id ?? ""} onChange={(e) => setEdit({ ...edit, pieza_id: e.target.value || null })}>
                  <option value="">En todas las publicaciones</option>
                  {edit.pieza_id && !piezasLista.some((p) => p.id === edit.pieza_id) && <option value={edit.pieza_id}>{nombrePieza(edit.pieza_id, piezas)}</option>}
                  {piezasLista.map((p: Pieza) => <option key={p.id} value={p.id}>{nombrePieza(p.id, piezas).slice(0, 60)}</option>)}
                </select>
              </label>
              <label>Respuesta pública al comentario <span className="muted">(opcional)</span><input value={edit.respuesta_publica ?? ""} onChange={(e) => setEdit({ ...edit, respuesta_publica: e.target.value })} /></label>
            </>}
            <label>1 · Mensaje de apertura <span className="muted">{"{nombre}"} = nombre de pila · {"{palabra}"} = la palabra que escribió</span><textarea rows={4} value={edit.mensaje_apertura ?? ""} onChange={(e) => setEdit({ ...edit, mensaje_apertura: e.target.value })} /></label>
            <label>Botón de la apertura <span className={largo(edit.boton_apertura) > 20 ? "error" : "muted"}>({largo(edit.boton_apertura)}/20)</span><input maxLength={20} value={edit.boton_apertura ?? ""} onChange={(e) => setEdit({ ...edit, boton_apertura: e.target.value })} /></label>
            <label>2 · Mensaje con el link <span className="muted">pon {"{link}"} donde va el link (en Instagram el link va escrito en el texto)</span><textarea rows={3} value={edit.mensaje} onChange={(e) => setEdit({ ...edit, mensaje: e.target.value })} /></label>
            <label>Link de destino <span className="muted">(tu página de registro o del webinar)</span><input type="url" value={edit.destino ?? ""} onChange={(e) => setEdit({ ...edit, destino: e.target.value })} placeholder="https://…" /></label>
            {admin && edit.id == null && <p className="muted small">Se crea apagada. Préndela desde la tarjeta cuando esté revisada.</p>}
            {!admin && edit.activa && <p className="aviso small">Al guardar cambios se apaga hasta que tu agencia la revise.</p>}
            <div className="fila">
              <button className="primary" disabled={guardando === "form" || !formOk} onClick={() => guardar(edit, "form")}>{guardando === "form" ? "Guardando…" : "Guardar"}</button>
              <button className="link" onClick={() => setEdit(null)}>Cancelar</button>
            </div>
            {!linkOk(edit) && <p className="error small">Pon {"{link}"} en el mensaje 2.</p>}
            {!edit.destino?.trim() && <p className="error small">Falta el link de destino.</p>}
          </div>
          <div className="telefono" aria-label="Vista previa">
            <div className="tel-top">Vista previa en Instagram</div>
            {edit.disparador === "comentario" && (
              <div className="tel-coment"><b>maria.perez</b> {palabrasTxt.split(",")[0]?.trim() || "Quiero"}{edit.respuesta_publica ? <div className="tel-resp"><b>{cliente.ig_username ?? "tu_cuenta"}</b> {edit.respuesta_publica}</div> : null}</div>
            )}
            <Conversacion a={{ ...edit, palabras: palabrasTxt.split(",") }} />
          </div>
        </div>
      )}

      <div className="auto-grid">
        {autos.map((a) => (
          <article key={a.id ?? a.nombre} className={`auto-card ${a.activa ? "activa" : ""}`}>
            <header>
              <div>
                <b className="auto-nombre">{a.nombre}</b>
                <div className="muted small">{DISP[a.disparador]}{a.disparador === "comentario" ? (a.pieza_id ? ` · solo en ${nombrePieza(a.pieza_id, piezas).slice(0, 40)}` : " · todas las publicaciones") : ""}</div>
              </div>
              {admin
                ? <Switch on={a.activa} disabled={guardando === a.id} label={`${a.activa ? "Apagar" : "Prender"} ${a.nombre}`} onChange={() => alternar(a)} />
                : <span className={`etapa ${a.activa ? "e-pago" : "e-toque"}`}>{a.activa ? "Prendida" : "Apagada"}</span>}
            </header>
            <div className="chips">{a.palabras.length ? a.palabras.map((p) => <span key={p} className="chip chip-kw">{p}</span>) : <span className="chip chip-none">Cualquier texto</span>}</div>
            <Conversacion a={a} chica />
            <footer>
              <span title="Personas que recibieron el primer mensaje"><b>{num(a.enviados ?? 0)}</b> enviados</span>
              <span title="Recibieron su link"><b>{num(a.links ?? 0)}</b> links</span>
              <span><b>{num(a.clics ?? 0)}</b> clics</span>
              {a.fallidos ? <span className="error" title={a.ultimo_error ?? ""}><b>{num(a.fallidos)}</b> fallidos</span> : null}
              {a.ultimo_envio && <span className="muted">último {hace(a.ultimo_envio)}</span>}
              <button className="link" onClick={() => abrir(a)}>Editar</button>
            </footer>
          </article>
        ))}
        {!autos.length && !loading && !edit && <p className="vacio">Todavía no hay automatizaciones. Crea la primera con «+ Nueva».</p>}
      </div>
    </div>
  );
}
