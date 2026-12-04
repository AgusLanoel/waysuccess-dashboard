import { useEffect, useState } from "react";
import { rpc, SUPABASE_URL } from "../lib/supabase";
import { num } from "../lib/format";
import { type Ctx, hace, fechaCorta, copiar } from "../lib/tipos";

interface Evento { ok: boolean; detalle: string | null; at: string }
interface Conex {
  ig_conectada: boolean; ig_usuario: string | null; token_vence: string | null; ig_ultimo: Evento | null; sync_ultimo: Evento | null; leads_ultimo: Evento | null; whop_ultimo: Evento | null;
  registros: number; leads_ig: number; pagos: number; pagos_sin_cruzar: number; clics: number; piezas_ig: number; mensajes_ok: number;
}

function Estado({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  return <span className={`estado ${ok == null ? "off" : ok ? "ok" : "warn"}`}>{children}</span>;
}

export function Conexiones({ ctx }: { ctx: Ctx }) {
  const { cliente, admin, recarga } = ctx;
  const [c, setC] = useState<Conex | null>(null);
  const [secreto, setSecreto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [conectando, setConectando] = useState(false);
  const [copiado, setCopiado] = useState<string | null>(null);
  const volvio = new URLSearchParams(location.search).has("conectado");

  useEffect(() => {
    let vivo = true;
    rpc<Conex>("org_conexiones", { p_cliente: cliente.id }).then(({ data, error }) => { if (vivo) { setC(data); if (error) setErr(error.message); } });
    if (admin) rpc<string>("org_lead_secret", { p_cliente: cliente.id }).then(({ data }) => { if (vivo) setSecreto(data); });
    else setSecreto(null);
    return () => { vivo = false; };
  }, [cliente.id, admin, recarga]);

  const conectar = async () => {
    setConectando(true); setErr(null);
    const { data, error } = await rpc<string>("org_ig_conectar_link", { p_cliente: cliente.id });
    if (error || !data) { setErr(error?.message ?? "No se pudo generar el link."); setConectando(false); return; }
    window.location.href = data;
  };
  const cp = (t: string) => copiar(t).then(() => { setCopiado(t); setTimeout(() => setCopiado(null), 1500); }).catch(() => undefined);

  const dias = c?.token_vence ? Math.round((new Date(c.token_vence).getTime() - Date.now()) / 864e5) : null;
  const leadUrl = secreto ? `${SUPABASE_URL}/functions/v1/lead-webhook?c=${cliente.slug}&k=${secreto}` : null;
  const whopUrl = `${SUPABASE_URL}/functions/v1/whop-webhook?c=${cliente.slug}`;

  return (
    <div className="mc-vista">
      {err && <p className="error">Error: {err}</p>}
      {volvio && c?.ig_conectada && <p className="ok-msg">¡Listo! Instagram quedó conectado.</p>}

      <section className="card mc-seccion mc-conex">
        <div className="mc-sec-head">
          <h2>Instagram</h2>
          {c && <Estado ok={c.ig_conectada && (dias == null || dias > 7)}>{c.ig_conectada ? `Conectado${c.ig_usuario ? ` · @${c.ig_usuario}` : ""}` : "Sin conectar"}</Estado>}
        </div>
        {c?.ig_conectada ? (
          <ul className="mc-datos">
            <li><span>Permiso de acceso</span><b>{dias == null ? "Vigente" : dias > 0 ? `Vence en ${num(dias)} días (${fechaCorta(c.token_vence)}) · se renueva solo` : "Vencido: vuelve a conectar"}</b></li>
            <li><span>Publicaciones sincronizadas</span><b>{num(c.piezas_ig)}{c.sync_ultimo ? ` · ${hace(c.sync_ultimo.at)}` : ""}</b></li>
            <li><span>Comentarios y DMs</span><b>{c.ig_ultimo ? `Recibiendo · último ${hace(c.ig_ultimo.at)}` : "Esperando el primer evento"}</b></li>
            <li><span>Personas que interactuaron</span><b>{num(c.leads_ig)}</b></li>
            <li><span>Mensajes automáticos enviados</span><b>{num(c.mensajes_ok)}</b></li>
          </ul>
        ) : (
          <p className="muted">Conecta tu cuenta profesional de Instagram para traer tus publicaciones con sus métricas, ver quién comenta y responder con las automatizaciones.</p>
        )}
        {c?.sync_ultimo && !c.sync_ultimo.ok && <p className="error small">Último intento de sincronizar: {c.sync_ultimo.detalle?.slice(0, 160)}</p>}
        <button className={c?.ig_conectada ? "btn-sec" : "primary mc-btn-ig"} disabled={conectando} onClick={conectar}>
          {conectando ? "Abriendo Instagram…" : c?.ig_conectada ? "Volver a conectar Instagram" : "Conectar Instagram"}
        </button>
        <p className="muted small">Te lleva a Instagram para que autorices el acceso. El link dura 15 minutos.</p>
      </section>

      <section className="card mc-seccion">
        <div className="mc-sec-head">
          <h2>Registros y ventas</h2>
          {c && <Estado ok={c.registros > 0 ? true : null}>{c.registros > 0 ? `${num(c.registros)} registros recibidos` : "Esperando el primer registro"}</Estado>}
        </div>
        {c && (
          <ul className="mc-datos">
            <li><span>Último registro</span><b>{c.leads_ultimo ? `${c.leads_ultimo.ok ? "Recibido" : "Con error"} · ${hace(c.leads_ultimo.at)}` : "—"}</b></li>
            <li><span>Clics en tus links</span><b>{num(c.clics)}</b></li>
            <li><span>Pagos</span><b>{num(c.pagos)}{c.pagos_sin_cruzar ? ` · ${num(c.pagos_sin_cruzar)} sin unir a una persona` : ""}</b></li>
          </ul>
        )}
        {!admin && <p className="muted small">Tu agencia conecta tu plataforma de registro para que cada registro llegue con la pieza que lo trajo.</p>}
      </section>

      {admin && (
        <section className="card mc-seccion mc-admin">
          <div className="mc-sec-head"><h2>Webhooks del cliente</h2><span className="chip chip-admin">Solo agencia</span></div>
          <p className="muted small">Pega esta URL en la plataforma de registro del cliente (o en Zapier/Make) como webhook POST. Acepta JSON o formulario con nombre, email, teléfono y los utm_* (o la URL de la página). No la compartas por canales públicos: lleva la clave del cliente.</p>
          <div className="mc-url">
            <code>{leadUrl ?? "Cargando…"}</code>
            {leadUrl && <button className="btn-sec" onClick={() => cp(leadUrl)}>{copiado === leadUrl ? "Copiado ✓" : "Copiar"}</button>}
          </div>
          <p className="muted small">Whop (opcional, firma con el secreto de Whop del cliente):</p>
          <div className="mc-url"><code>{whopUrl}</code><button className="btn-sec" onClick={() => cp(whopUrl)}>{copiado === whopUrl ? "Copiado ✓" : "Copiar"}</button></div>
        </section>
      )}
    </div>
  );
}
