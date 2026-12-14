// ───────── WaySuccess Hub ─────────
// Portada por áreas de la empresa. Cada área = encabezado + líder + tarjetas "Abrir →" + números en vivo.
// Estética clara propia (hub.css), distinta del dashboard oscuro. Los números salen de useHubData (mismas RPC
// que las pestañas, así coinciden). "Abrir →" interno entra al dashboard; externo abre la herramienta.
import { useState } from "react";
import { money, num, pct } from "../lib/format";
import { useHubData } from "./data";
import "./hub.css";

export type DashTab = "resumen" | "equipo" | "ads" | "organico";

type Tool = { estado?: "ok" | "cargar"; titulo: string; desc?: string };
type Card = { kicker: string; titulo: string; desc: string } & ({ dash: DashTab } | { href: string } | { pendiente: true });
export type AreaKey = "ceo" | "gerencia" | "marketing" | "comercial" | "finanzas" | "entrega";

const CREADORES = "https://creadores.waysuccess.io";

const AREAS: {
  key: AreaKey; nav: string; kicker: string; titulo: string; desc: string;
  lider?: string; cards: Card[]; tools: Tool[];
}[] = [
  {
    key: "ceo", nav: "Dashboard CEO", kicker: "Dashboard CEO · en tiempo real",
    titulo: "Cómo va WaySuccess hoy",
    desc: "Agendas, calificadas, renovaciones, LTV y CAC. Abajo, un semáforo de cada área.",
    cards: [], tools: [],
  },
  {
    key: "gerencia", nav: "Gerencia", kicker: "Área", titulo: "Gerencia",
    desc: "Planificación, reuniones, metas y cultura de toda la empresa.", lider: "Alessandro",
    cards: [{ kicker: "Dónde se planifica", titulo: "Proyecciones del mes", desc: "Dónde se planifica cada semana, con la meta mensual, proyección y reunión mensual.", pendiente: true }],
    tools: [
      { titulo: "Reportes de líderes", desc: "Cada líder reporta su área." },
      { titulo: "SOP de planificación mensual", desc: "El paso a paso de la reunión." },
      { estado: "cargar", titulo: "Reunión mensual de metas", desc: "Shout del equipo." },
      { titulo: "Billion Dollar Blueprint" },
      { titulo: "Cultura WaySuccess" },
      { estado: "cargar", titulo: "Contrato y scorecard" },
    ],
  },
  {
    key: "marketing", nav: "Marketing", kicker: "Área", titulo: "Marketing",
    desc: "Dos equipos: Performance trae agendas con anuncios, y Branding crece las marcas hacia los seguidores.", lider: "Agus",
    cards: [{ kicker: "Dónde trabaja Performance", titulo: "Dashboard de performance", desc: "Dónde trabaja Performance: inversión, agendas, costo por agenda calificada y resultados por anuncio.", dash: "ads" }],
    tools: [
      { titulo: "Investigación de anuncios", desc: "Competencia y ángulos." },
      { titulo: "Guiones y edición", desc: "Pipeline de producción de ads." },
      { estado: "cargar", titulo: "Branding · orgánico", desc: "Crecimiento de las marcas." },
    ],
  },
  {
    key: "comercial", nav: "Comercial", kicker: "Área", titulo: "Comercial",
    desc: "Setters, closers, CRM y la oferta vigente.", lider: "Rod",
    cards: [{ kicker: "Dónde trabaja el área", titulo: "WaySuccess Sales System", desc: "El sistema comercial: el script, las objeciones, el funnel, la evaluación y el entrenamiento.", dash: "resumen" }],
    tools: [
      { titulo: "La propuesta", desc: "Cómo se presenta la oferta." },
      { titulo: "Fair Play", desc: "Las reglas de juego." },
      { titulo: "Casos de éxito", desc: "Resultados que se muestran." },
      { titulo: "Script de la asesoría", desc: "El guion de la llamada." },
    ],
  },
  {
    key: "finanzas", nav: "Finanzas", kicker: "Área", titulo: "Finanzas",
    desc: "Ingresos, egresos, cobranzas y motivos financieros.", lider: "Alessandro, Backeth",
    cards: [{ kicker: "Dónde trabaja el área", titulo: "Tracker de finanzas WaySuccess", desc: "Dónde se cargan ingresos, egresos proyectados, ingresos por traspaso y diario de egresos.", pendiente: true }],
    tools: [],
  },
  {
    key: "entrega", nav: "Entrega de servicio", kicker: "Área", titulo: "Entrega de servicio",
    desc: "Onboarding, producción, logística de grabaciones y resultados de cada cliente.", lider: "Manager de Fulfillment",
    cards: [
      { kicker: "Dónde trabaja Entrega", titulo: "Creadores", desc: "Calendario de contenido de cada cliente, fases de producción, aprobaciones y publicación.", href: CREADORES },
      { kicker: "Dónde trabaja Logística", titulo: "Logística WaySuccess", desc: "Grabaciones del mes: filmmakers, ruta por ciudad, agenda de clientes, vuelos y alojamiento, checklist de equipo y cierre.", pendiente: true },
    ],
    tools: [
      { estado: "cargar", titulo: "Onboarding de clientes" },
      { estado: "cargar", titulo: "Account managers" },
      { estado: "cargar", titulo: "Producción", desc: "Filmmaker, editor y carruselero." },
      { estado: "cargar", titulo: "Resultados y renovación", desc: "Semáforo de resultados por cliente." },
    ],
  },
];

const chip = (estado?: "ok" | "cargar") => (estado === "cargar" ? "Por cargar" : estado === "ok" ? "Conectado" : null);

export function Hub({ email, onOpenDash, onActualizar, actualizando, ultima, from, to, reloadKey, initialArea }: {
  email: string; onOpenDash: (t: DashTab) => void; onActualizar: () => void; actualizando: boolean;
  ultima: string | null; from: string; to: string; reloadKey: number; initialArea?: AreaKey;
}) {
  const [area, setArea] = useState<AreaKey>(initialArea ?? "ceo");
  const data = useHubData(from, to, reloadKey);
  const a = AREAS.find((x) => x.key === area)!;

  return (
    <div className="hub">
      <aside className="hub-side">
        <div className="hub-brand"><span className="hub-logo">WS</span> WaySuccess Hub</div>
        <div className="hub-side-label">Empresa</div>
        <nav>
          {AREAS.map((x) => (
            <button key={x.key} className={x.key === area ? "on" : ""} onClick={() => setArea(x.key)}>
              <i className="pt" />{x.nav}
            </button>
          ))}
        </nav>
        <div className="hub-side-foot">
          Números en vivo desde Meta Ads y el dashboard comercial. Finanzas y Entrega, en conexión.
        </div>
      </aside>

      <main className="hub-main">
        <div className="hub-top">
          <span className="hub-user">{email}</span>
          <button className="hub-link" onClick={onActualizar} disabled={actualizando}>{actualizando ? "Actualizando…" : "Actualizar"}</button>
          <span className="hub-muted">{ultima ? `Actualizado ${ultima}` : ""}</span>
        </div>

        <div className="hub-kicker">{a.kicker}</div>
        <h1 className="hub-h1">{a.titulo}</h1>
        <p className="hub-sub">{a.desc}</p>
        {a.lider && <div className="hub-lider"><span className="hub-lider-ic">{a.lider[0]}</span> Líder: {a.lider}</div>}

        {/* Tarjetas "Abrir →" */}
        {a.cards.map((c, i) => (
          <div className="hub-card" key={i}>
            <div className="hub-card-ic">WS</div>
            <div className="hub-card-txt">
              <div className="hub-card-kicker">{c.kicker}</div>
              <div className="hub-card-titulo">{c.titulo}</div>
              <div className="hub-card-desc">{c.desc}</div>
            </div>
            {"dash" in c ? (
              <button className="hub-abrir" onClick={() => onOpenDash(c.dash)}>Abrir →</button>
            ) : "href" in c ? (
              <a className="hub-abrir" href={c.href} target="_blank" rel="noreferrer">Abrir →</a>
            ) : (
              <span className="hub-abrir off" title="Falta conectar la fuente">Por cargar</span>
            )}
          </div>
        ))}

        {/* Números en vivo por área */}
        <AreaNumeros area={area} data={data} onOpenDash={onOpenDash} />

        {/* Otras herramientas */}
        {a.tools.length > 0 && (
          <>
            <h2 className="hub-h2">Otras herramientas</h2>
            <div className="hub-tools">
              {a.tools.map((t, i) => (
                <div className="hub-tool" key={i}>
                  {chip(t.estado) && <span className={`hub-tool-chip ${t.estado}`}>{chip(t.estado)}</span>}
                  <div className="hub-tool-titulo">{t.titulo}</div>
                  {t.desc && <div className="hub-tool-desc">{t.desc}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// ───────── Bloques de números por área ─────────
function Num({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="hub-num">
      <div className="hub-num-label">{label}</div>
      <div className="hub-num-value">{value}</div>
      {sub && <div className="hub-num-sub">{sub}</div>}
    </div>
  );
}
function PorConectar({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="hub-vacio">
      <span className="hub-tool-chip cargar">Sin fuente conectada</span>
      <div className="hub-vacio-titulo">{titulo}</div>
      <div className="hub-vacio-txt">{texto}</div>
    </div>
  );
}

function AreaNumeros({ area, data, onOpenDash }: { area: AreaKey; data: ReturnType<typeof useHubData>; onOpenDash: (t: DashTab) => void }) {
  const { comercial, marketing, mrr, show, loading, sinAcceso } = data;

  if (area === "ceo") {
    const ticket = comercial && comercial.cierres ? comercial.cobrado / comercial.cierres : null;
    const roas = marketing && marketing.inversion > 0 && comercial ? comercial.cobrado / marketing.inversion : null;
    return (
      <>
        <h2 className="hub-h2">Salud del negocio <span className="hub-vivo">● en vivo · este mes</span></h2>
        {sinAcceso ? <SinAcceso /> : (
          <div className="hub-nums">
            <Num label="Agendas calificadas" value={marketing ? num(marketing.calificadas) : comercial ? num(comercial.ofertas) : "—"} sub="Meta Ads, este mes" />
            <Num label="Inversión (CAC)" value={marketing ? money(marketing.inversion) : "—"} sub={marketing?.cpq != null ? `${money(marketing.cpq)} por calificada` : undefined} />
            <Num label="Cierres" value={comercial ? num(comercial.cierres) : "—"} />
            <Num label="Vendido" value={comercial ? money(comercial.vendido) : "—"} />
            <Num label="Cobrado" value={comercial ? money(comercial.cobrado) : "—"} />
            <Num label="Ticket promedio" value={ticket != null ? money(ticket) : "—"} />
            <Num label="MRR" value={mrr ? money(mrr.mrr) : "—"} sub={mrr ? `${num(mrr.clientes)} clientes recurrentes` : undefined} />
            <Num label="ROAS cobrado" value={roas != null ? `${roas.toFixed(2)}x` : "—"} sub="cobrado ÷ inversión" />
            <Num label="LTV" value="Por cargar" sub="definir fórmula con el dueño" />
          </div>
        )}
        {loading && <div className="hub-loading">Cargando números…</div>}
        <PorConectar titulo="Semáforo por área y próximas renovaciones" texto="Cuando exista la lista de clientes activos (inicio, fin de contrato, resultado prometido), aquí va el semáforo de cada cliente y las renovaciones del mes." />
      </>
    );
  }

  if (area === "marketing") {
    return (
      <>
        <h2 className="hub-h2">Marketing · Meta Ads <span className="hub-vivo">● en vivo · este mes</span></h2>
        {sinAcceso ? <SinAcceso /> : (
          <div className="hub-nums">
            <Num label="Inversión" value={marketing ? money(marketing.inversion) : "—"} />
            <Num label="Agendas" value={marketing ? num(marketing.agendas) : "—"} sub={marketing?.cpa != null ? `${money(marketing.cpa)} c/u` : undefined} />
            <Num label="Calificadas" value={marketing ? num(marketing.calificadas) : "—"} sub={marketing?.cpq != null ? `${money(marketing.cpq)} c/u · ${pct(marketing.qrate)}` : undefined} />
            <Num label="Asistencias" value={show ? num(show.asistencias) : "—"} sub={show ? `${num(show.pasadas)} llamadas ya pasaron` : undefined} />
            <Num label="CTR" value={marketing?.ctr != null ? pct(marketing.ctr) : "—"} />
            <Num label="CPM" value={marketing?.cpm != null ? money(marketing.cpm) : "—"} />
          </div>
        )}
        <button className="hub-link mas" onClick={() => onOpenDash("ads")}>Ver el detalle por anuncio en el dashboard →</button>
      </>
    );
  }

  if (area === "comercial") {
    return (
      <>
        <h2 className="hub-h2">Comercial · dashboard WaySuccess <span className="hub-vivo">● en vivo · este mes</span></h2>
        {sinAcceso ? <SinAcceso /> : (
          <div className="hub-nums">
            <Num label="Agendas" value={comercial ? num(comercial.agendas) : "—"} />
            <Num label="Asistencias" value={comercial ? num(comercial.asistencias) : "—"} sub={comercial?.pctAsistencia != null ? `${pct(comercial.pctAsistencia)} show` : undefined} />
            <Num label="Ofertas" value={comercial ? num(comercial.ofertas) : "—"} sub={comercial?.pctOfertas != null ? `${pct(comercial.pctOfertas)} de asistencias` : undefined} />
            <Num label="Cierres" value={comercial ? num(comercial.cierres) : "—"} sub={comercial?.pctCierre != null ? `${pct(comercial.pctCierre)} cierre` : undefined} />
            <Num label="Vendido" value={comercial ? money(comercial.vendido) : "—"} />
            <Num label="Cobrado" value={comercial ? money(comercial.cobrado) : "—"} />
          </div>
        )}
        <button className="hub-link mas" onClick={() => onOpenDash("resumen")}>Abrir el dashboard comercial completo →</button>
      </>
    );
  }

  if (area === "finanzas") {
    return <PorConectar titulo="Ingresos, egresos y cobranzas del mes" texto="La data vive hoy en la Plantilla de Finanzas 2026. Falta decidir la fuente única (Google Sheet nativo o re-leer el Excel) para mostrar ingresos, egresos y el acumulado en vivo." />;
  }

  if (area === "entrega") {
    return <PorConectar titulo="Clientes activos y sus resultados" texto="Todavía no hay una fuente con los clientes activos. Cuando exista la lista (inicio, fin de contrato, resultado prometido), aquí va el semáforo de cada cliente." />;
  }

  return null;
}

const SinAcceso = () => (
  <div className="hub-vacio">
    <div className="hub-vacio-titulo">Sin acceso a estos números</div>
    <div className="hub-vacio-txt">Tu usuario todavía no tiene habilitada la vista total. Pedí que te la activen para ver los números en vivo.</div>
  </div>
);
