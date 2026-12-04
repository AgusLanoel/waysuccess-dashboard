export interface Cliente { id: number; slug: string; nombre: string; ig_username: string | null; conectado: boolean; activo: boolean; rol: "admin_agencia" | "cliente" }
export interface Ctx { cliente: Cliente; desde: string; hasta: string; admin: boolean; recarga: number; refrescar: () => void }
export interface Pieza {
  id: string; tipo: string | null; titulo: string | null; permalink: string | null; thumbnail_url: string | null; publicado_at: string | null;
  views: number | null; alcance: number | null; guardados: number | null; compartidos: number | null; likes: number | null; comentarios: number | null; caption: string | null;
}
export interface FilaReporte { pieza: string; tipo: string; titulo: string | null; registros: number; leads_ig: number; clics: number; views: number | null; ventas: number; cobrado: number }
export interface LinkEstado { slug: string; url: string; pieza_id: string | null; automatizacion: string | null; destino: string; creado_at: string; clics: number; ultimo_clic: string | null; registros: number }

export const TIPO_LBL: Record<string, string> = { reel: "Reel", carrusel: "Carrusel", post: "Post", imagen: "Post", historia: "Historia", bio: "Bio", dm: "DM", "sin origen": "Sin origen", otro: "Otro" };

export function nombrePieza(id: string | null, piezas: Map<string, Pieza>) {
  if (!id || id === "sin-pieza") return "Sin pieza identificada";
  const p = piezas.get(id);
  if (p?.titulo) return p.titulo;
  if (p?.caption) return p.caption.split("\n")[0].slice(0, 70);
  if (id.startsWith("hist-")) return "Historia " + id.replace(/^hist-/, "").replace(/-?\d{4}-\d{2}-\d{2}$/, "");
  if (id.startsWith("ig-")) return `${TIPO_LBL[p?.tipo ?? ""] ?? "Publicación"} de Instagram`;
  if (id === "link_in_bio" || id === "bio") return "Link de la bio";
  return id;
}

export const numeros = <T extends object>(x: T, claves: (keyof T)[]) => { const y = { ...x }; for (const k of claves) (y as Record<string, unknown>)[k as string] = (x[k] == null ? null : +(x[k] as unknown as number)); return y; };
export const compacto = (n: number | null | undefined) => (n == null ? "—" : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")} M` : n >= 1e4 ? `${Math.round(n / 1e3)} mil` : new Intl.NumberFormat("es-US").format(n));
export const dec1 = (n: number) => (Number.isInteger(n) ? new Intl.NumberFormat("es-US").format(n) : n.toFixed(1).replace(".", ","));
export const fechaCorta = (s: string | null, zona?: string) => (s ? new Date(s).toLocaleDateString("es-CL", { day: "2-digit", month: "short", timeZone: zona }) : "—");
export const fechaHora = (s: string | null) => (s ? new Date(s).toLocaleString("es-CL", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const hace = (s: string | null) => {
  if (!s) return "—";
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  return m < 1 ? "recién" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
};
export function copiar(texto: string) { return navigator.clipboard?.writeText(texto) ?? Promise.reject(); }
