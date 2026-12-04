// Datos simulados para las capturas (nada real): intercepta las llamadas a Supabase.
const svg = (c1, c2, t) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='360' height='640'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${c1}'/><stop offset='1' stop-color='${c2}'/></linearGradient></defs><rect width='360' height='640' fill='url(#g)'/><text x='24' y='320' font-family='Arial' font-weight='700' font-size='34' fill='white'>${t}</text></svg>`);
const d = (n) => new Date(Date.now() - n * 864e5).toISOString();
export const piezas = [
  { id: "ig-101", tipo: "reel", titulo: "3 errores al vender en Amazon", permalink: "https://instagram.com/p/x1", thumbnail_url: svg("#f58529", "#dd2a7b", "3 errores"), publicado_at: d(2), views: 184300, alcance: 120400, guardados: 2310, compartidos: 980, likes: 8100, comentarios: 612, caption: "3 errores al vender en Amazon" },
  { id: "ig-102", tipo: "reel", titulo: "Cómo elegir tu primer producto", permalink: "https://instagram.com/p/x2", thumbnail_url: svg("#4f46e5", "#06b6d4", "Producto"), publicado_at: d(5), views: 72100, alcance: 50300, guardados: 940, compartidos: 310, likes: 3100, comentarios: 233, caption: "" },
  { id: "ig-103", tipo: "reel", titulo: "Mi primera venta de USD 10.000", permalink: "https://instagram.com/p/x3", thumbnail_url: svg("#059669", "#84cc16", "10K"), publicado_at: d(9), views: 39800, alcance: 30100, guardados: 410, compartidos: 120, likes: 1900, comentarios: 98, caption: "" },
  { id: "ig-104", tipo: "carrusel", titulo: "Checklist para lanzar en Amazon", permalink: "https://instagram.com/p/x4", thumbnail_url: svg("#111827", "#8a5cf6", "Checklist"), publicado_at: d(3), views: 15200, alcance: 11800, guardados: 1220, compartidos: 260, likes: 900, comentarios: 141, caption: "" },
  { id: "ig-105", tipo: "post", titulo: "Webinar gratis este jueves", permalink: "https://instagram.com/p/x5", thumbnail_url: svg("#b91c1c", "#f59e0b", "Webinar"), publicado_at: d(6), views: 8300, alcance: 7400, guardados: 120, compartidos: 80, likes: 420, comentarios: 77, caption: "" },
  { id: "hist-001-webinar-" + d(1).slice(0, 10), tipo: "historia", titulo: "001-webinar", permalink: null, thumbnail_url: null, publicado_at: d(1), views: null, alcance: null, guardados: null, compartidos: null, likes: null, comentarios: null, caption: null },
  { id: "hist-002-caso-ana-" + d(1).slice(0, 10), tipo: "historia", titulo: "002-caso-ana", permalink: null, thumbnail_url: null, publicado_at: d(1), views: null, alcance: null, guardados: null, compartidos: null, likes: null, comentarios: null, caption: null },
  { id: "hist-003-bts-" + d(4).slice(0, 10), tipo: "historia", titulo: "003-bts", permalink: null, thumbnail_url: null, publicado_at: d(4), views: null, alcance: null, guardados: null, compartidos: null, likes: null, comentarios: null, caption: null },
];
const h1 = piezas[5].id, h2 = piezas[6].id, h3 = piezas[7].id;
export const reporte = [
  { pieza: "ig-101", tipo: "reel", titulo: null, registros: 41, leads_ig: 318, clics: 266, views: 184300, ventas: 3, cobrado: 2991 },
  { pieza: "ig-102", tipo: "reel", titulo: null, registros: 17, leads_ig: 121, clics: 104, views: 72100, ventas: 1, cobrado: 997 },
  { pieza: h1, tipo: "historia", titulo: null, registros: 9, leads_ig: 0, clics: 58, views: null, ventas: 0, cobrado: 0 },
  { pieza: "ig-104", tipo: "carrusel", titulo: null, registros: 6, leads_ig: 44, clics: 39, views: 15200, ventas: 0, cobrado: 0 },
  { pieza: h2, tipo: "historia", titulo: null, registros: 4, leads_ig: 0, clics: 21, views: null, ventas: 0, cobrado: 0 },
  { pieza: "ig-103", tipo: "reel", titulo: null, registros: 3, leads_ig: 27, clics: 22, views: 39800, ventas: 0, cobrado: 0 },
  { pieza: "link_in_bio", tipo: "bio", titulo: null, registros: 5, leads_ig: 0, clics: 47, views: null, ventas: 0, cobrado: 0 },
  { pieza: "sin-pieza", tipo: "sin origen", titulo: null, registros: 7, leads_ig: 0, clics: 0, views: null, ventas: 0, cobrado: 0 },
];
const nombres = ["Ana Torres", "Luis Pérez", "María José Rojas", "Carlos Díaz", "Valentina Soto", "Jorge Muñoz"];
export const base = nombres.map((n, i) => ({ persona: "L" + (i + 1), lead_id: i < 4 ? i + 1 : null, nombre: n, email: n.toLowerCase().split(" ")[0] + "@ejemplo.com", telefono: "+56 9 1234 56" + (10 + i), ig_username: i < 4 ? n.toLowerCase().replace(/ /g, ".") : null, primer_registro: d(i), registros: 1, pieza_primera: ["ig-101", "ig-102", h1, "ig-101", "sin-pieza", "ig-104"][i], pieza_ultima: ["ig-101", h2, h1, "ig-102", "sin-pieza", "ig-104"][i], slug: null, medio: "dm", fuente: "instagram", en_cohorte: true, ventas: i === 0 ? 1 : 0, cobrado: i === 0 ? 997 : 0 }));
export const igLeads = [
  { lead_id: 1, usuario: "ana.torres", nombre: "Ana", primer_toque: d(3), ultimo_toque: d(0.2), toques: 4, pieza_primera: "ig-101", ultimo_tipo: "comentario", ultimo_texto: "WEBINAR", link: "Ab3xQ9", registrado: true, cobrado: 997 },
  { lead_id: 2, usuario: "luis.perez", nombre: "Luis", primer_toque: d(2), ultimo_toque: d(0.5), toques: 2, pieza_primera: "ig-102", ultimo_tipo: "dm_kw", ultimo_texto: "clase", link: "Kp2mZ7", registrado: true, cobrado: 0 },
  { lead_id: 7, usuario: "emprende.con.sofi", nombre: null, primer_toque: d(1), ultimo_toque: d(1), toques: 1, pieza_primera: "ig-101", ultimo_tipo: "comentario", ultimo_texto: "Quiero info del webinar por favor", link: "Tt8wQ2", registrado: false, cobrado: 0 },
  { lead_id: 8, usuario: "pablo_ventas", nombre: null, primer_toque: d(1.2), ultimo_toque: d(1.2), toques: 1, pieza_primera: "ig-104", ultimo_tipo: "historia", ultimo_texto: "🔥", link: null, registrado: false, cobrado: 0 },
];
export const recorrido = [
  { at: d(3), paso: "comentario", detalle: "WEBINAR", pieza_id: "ig-101" },
  { at: d(3), paso: "dm_enviado", detalle: "¡Hola Ana! Gracias por escribir WEBINAR…", pieza_id: null },
  { at: d(2.9), paso: "clic", detalle: "Ab3xQ9", pieza_id: "ig-101" },
  { at: d(2.9), paso: "webinar", detalle: "ana@ejemplo.com", pieza_id: "ig-101" },
  { at: d(0.2), paso: "pago", detalle: "997", pieza_id: null },
];
export const links = [
  { slug: "Hs01aa", url: "https://organico-clientes.vercel.app/l/Hs01aa", pieza_id: h1, automatizacion: null, destino: "https://ejemplo.com/webinar", creado_at: d(1), clics: 58, ultimo_clic: d(0.1), registros: 9 },
  { slug: "Hs02bb", url: "https://organico-clientes.vercel.app/l/Hs02bb", pieza_id: h2, automatizacion: null, destino: "https://ejemplo.com/webinar", creado_at: d(1), clics: 21, ultimo_clic: d(0.3), registros: 4 },
  { slug: "Hs03cc", url: "https://organico-clientes.vercel.app/l/Hs03cc", pieza_id: h3, automatizacion: null, destino: "https://ejemplo.com/webinar", creado_at: d(4), clics: 12, ultimo_clic: d(3), registros: 0 },
];
export const autos = [
  { id: 1, nombre: "WEBINAR", disparador: "comentario", palabras: ["WEBINAR", "CLASE"], pieza_id: null, respuesta_publica: "¡Te lo mandé por DM! 📩", mensaje: "Aquí tienes tu lugar en el webinar del jueves: {link}", destino: "https://ejemplo.com/webinar", activa: true, mensaje_apertura: "¡Hola {nombre}! Gracias por escribir {palabra}. Toca el botón y te paso tu lugar 👇", boton_apertura: "Quiero mi lugar", boton_link: null, enviados: 412, fallidos: 3, links: 298, clics: 266, ultimo_envio: d(0.05), ultimo_error: "Usuario no disponible" },
  { id: 2, nombre: "GUIA", disparador: "dm", palabras: ["GUIA"], pieza_id: null, respuesta_publica: null, mensaje: "Te dejo la guía gratis: {link}", destino: "https://ejemplo.com/guia", activa: false, mensaje_apertura: null, boton_apertura: null, boton_link: null, enviados: 0, fallidos: 0, links: 0, clics: 0, ultimo_envio: null, ultimo_error: null },
];
export const conexiones = (con) => ({ ig_conectada: con, ig_usuario: con ? "javigarcia.ceo" : "javigarcia.ceo", token_vence: con ? d(-48) : null, ig_ultimo: con ? { ok: true, detalle: "", at: d(0.01) } : null, sync_ultimo: con ? { ok: true, detalle: "", at: d(0.03) } : null, leads_ultimo: { ok: true, detalle: "", at: d(0.1) }, whop_ultimo: null, registros: 92, leads_ig: 510, pagos: 4, pagos_sin_cruzar: 0, clics: 557, piezas_ig: 38, mensajes_ok: 412 });
export const clientes = (rol) => rol === "admin_agencia"
  ? [{ id: 1, slug: "mundo-amazon", nombre: "Mundo Amazon", ig_username: "javigarcia.ceo", conectado: true, activo: true, rol }, { id: 2, slug: "otro-cliente", nombre: "Otro Cliente", ig_username: "otro.cliente", conectado: false, activo: true, rol }]
  : [{ id: 1, slug: "mundo-amazon", nombre: "Mundo Amazon", ig_username: "javigarcia.ceo", conectado: true, activo: true, rol }];
export function responder(fn, rol) {
  switch (fn) {
    case "org_mis_clientes": return clientes(rol);
    case "org_reporte": return reporte;
    case "org_base": return base;
    case "org_ig_leads": return igLeads;
    case "org_ig_recorrido": return recorrido;
    case "org_ig_seguidores_resumen": return [{ cuenta: "javigarcia.ceo", nuevos: 1840, dias_con_dato: 28, total: 61230, total_dia: d(1).slice(0, 10) }];
    case "org_links_estado": return links;
    case "org_automatizaciones_lista": return autos;
    case "org_conexiones": return conexiones(true);
    case "org_lead_secret": if (rol !== "admin_agencia") return { __error: "solo admin de agencia" }; return "0f3c…secreto-simulado";
    default: return null;
  }
}
