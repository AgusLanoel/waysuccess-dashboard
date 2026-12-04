import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, rpc } from "./lib/supabase";
import { iso, addDays } from "./lib/format";
import type { Cliente, Ctx } from "./lib/tipos";
import { Resumen } from "./vistas/Resumen";
import { Contenido } from "./vistas/Contenido";
import { Leads } from "./vistas/Leads";
import { Automatizaciones } from "./vistas/Automatizaciones";
import { Conexiones } from "./vistas/Conexiones";

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recuperando, setRecuperando] = useState(() => /type=recovery/.test(window.location.hash));
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((e, s) => { setSession(s); if (e === "PASSWORD_RECOVERY") setRecuperando(true); });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="center muted">Cargando…</div>;
  if (session && recuperando) return <NuevaClave onListo={() => { setRecuperando(false); history.replaceState(null, "", "/"); }} />;
  return session ? <Panel email={session.user.email ?? ""} /> : <Login />;
}

function Marca() {
  return <div className="by-ws">by WaySuccess</div>;
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [modo, setModo] = useState<"entrar" | "olvide">("entrar");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    if (modo === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg({ ok: false, t: "Email o clave incorrectos." });
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + "/" });
      setMsg(error ? { ok: false, t: "No pudimos mandar el correo. Prueba de nuevo en unos minutos." } : { ok: true, t: "Si el email tiene una cuenta, te llegó un correo para crear tu clave." });
    }
    setBusy(false);
  };
  return (
    <div className="center login-fondo">
      <form className="card login" onSubmit={submit}>
        <div className="brand">Orgánico</div>
        <p className="muted">Lo que trae tu contenido: contactos, registros y ventas.</p>
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        {modo === "entrar" && <label>Clave<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>}
        {msg && <p className={msg.ok ? "ok-msg" : "error"}>{msg.t}</p>}
        <button className="primary" disabled={busy}>{busy ? "Un momento…" : modo === "entrar" ? "Entrar" : "Mandarme el correo"}</button>
        <button type="button" className="link" onClick={() => { setModo(modo === "entrar" ? "olvide" : "entrar"); setMsg(null); }}>
          {modo === "entrar" ? "Olvidé mi clave" : "Volver a entrar con mi clave"}
        </button>
        <Marca />
      </form>
    </div>
  );
}

function NuevaClave({ onListo }: { onListo: () => void }) {
  const [p1, setP1] = useState(""); const [p2, setP2] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (p1.length < 8) return setErr("Usa al menos 8 caracteres.");
    if (p1 !== p2) return setErr("Las dos claves no coinciden.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: p1 });
    setBusy(false);
    if (error) setErr(error.message); else onListo();
  };
  return (
    <div className="center login-fondo">
      <form className="card login" onSubmit={submit}>
        <div className="brand">Crea tu clave</div>
        <label>Clave nueva<input type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} required /></label>
        <label>Repite la clave<input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} required /></label>
        {err && <p className="error">{err}</p>}
        <button className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar y entrar"}</button>
      </form>
    </div>
  );
}

type Vista = "resumen" | "contenido" | "leads" | "automatizaciones" | "conexiones";
const VISTAS: [Vista, string][] = [["resumen", "Resumen"], ["contenido", "Contenido"], ["leads", "Leads"], ["automatizaciones", "Automatizaciones"], ["conexiones", "Conexiones"]];
type Periodo = "7" | "30" | "90" | "mes";
const PERIODOS: [Periodo, string][] = [["7", "7 días"], ["30", "30 días"], ["90", "90 días"], ["mes", "Este mes"]];
function rango(p: Periodo): [string, string] {
  const hoy = new Date();
  if (p === "mes") return [iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), iso(hoy)];
  return [iso(addDays(hoy, -(+p - 1))), iso(hoy)];
}

function Panel({ email }: { email: string }) {
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<number | null>(() => Number(localStorage.getItem("cliente")) || null);
  const [vista, setVista] = useState<Vista>(() => (new URLSearchParams(location.search).has("conectado") ? "conexiones" : ((localStorage.getItem("vista") as Vista) || "resumen")));
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const [recarga, setRecarga] = useState(0);
  const refrescar = useCallback(() => setRecarga((n) => n + 1), []);

  useEffect(() => {
    rpc<Cliente[]>("org_mis_clientes").then(({ data, error }) => { if (error) setErr(error.message); setClientes(data ?? []); });
  }, [recarga]);
  useEffect(() => { localStorage.setItem("vista", vista); }, [vista]);
  const admin = !!clientes?.some((c) => c.rol === "admin_agencia");
  const cliente = clientes?.find((c) => c.id === clienteId) ?? clientes?.[0] ?? null;
  useEffect(() => { if (cliente) localStorage.setItem("cliente", String(cliente.id)); }, [cliente]);
  const [desde, hasta] = useMemo(() => rango(periodo), [periodo]);
  const ctx: Ctx | null = cliente ? { cliente, desde, hasta, admin, recarga, refrescar } : null;

  return (
    <div className="mc-app">
      <header className="mc-barra">
        <div className="mc-fila">
          {admin && clientes && clientes.length > 0 ? (
            <select className="mc-cliente" value={cliente?.id ?? ""} onChange={(e) => setClienteId(+e.target.value)} aria-label="Cliente">
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.activo ? "" : " (pausado)"}</option>)}
            </select>
          ) : <b className="mc-nombre">{cliente?.nombre ?? "Orgánico"}</b>}
          {cliente?.ig_username && <span className="muted small mc-ig">@{cliente.ig_username}</span>}
          <span className="mc-user">
            {admin && <span className="chip chip-admin" title={email}>Agencia</span>}
            <button className="link small" onClick={() => supabase.auth.signOut()}>Salir</button>
          </span>
        </div>
        <nav className="mc-tabs" aria-label="Secciones">
          {VISTAS.map(([k, l]) => <button key={k} className={vista === k ? "on" : ""} aria-current={vista === k ? "page" : undefined} onClick={() => setVista(k)}>{l}</button>)}
        </nav>
        {vista !== "conexiones" && vista !== "automatizaciones" && (
          <div className="seg mc-periodo" role="group" aria-label="Período">
            {PERIODOS.map(([k, l]) => <button key={k} className={periodo === k ? "on" : ""} onClick={() => setPeriodo(k)}>{l}</button>)}
          </div>
        )}
      </header>
      <main className="mc-main">
        {err && <p className="error">Error: {err}</p>}
        {clientes && !clientes.length && <div className="card vacio-grande"><b>Tu usuario todavía no tiene una cuenta asignada.</b><p className="muted">Pídele a tu agencia que te dé acceso.</p></div>}
        {ctx && vista === "resumen" && <Resumen ctx={ctx} />}
        {ctx && vista === "contenido" && <Contenido ctx={ctx} />}
        {ctx && vista === "leads" && <Leads ctx={ctx} />}
        {ctx && vista === "automatizaciones" && <Automatizaciones ctx={ctx} />}
        {ctx && vista === "conexiones" && <Conexiones ctx={ctx} />}
        <Marca />
      </main>
    </div>
  );
}
