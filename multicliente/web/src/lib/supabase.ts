import { createClient } from "@supabase/supabase-js";

// URL y clave publicable de la base multi-cliente: son públicas por diseño (los datos los protege RLS + login).
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "https://mcnmchsylkchtkdzuluo.supabase.co";
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_f5yGv8WLLprMl8cNrbP44w_ZwRRSY7s";

export const supabase = createClient(SUPABASE_URL, KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit" } });

type R<T> = { data: T | null; error: { message: string } | null };
// Reintenta caídas de red / timeouts (plan gratis: la base a veces tarda en despertar).
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>, intentos = 3): Promise<R<T>> {
  let ultimo: R<T> = { data: null, error: null };
  for (let i = 0; i < intentos; i++) {
    const r = await supabase.rpc(fn, args);
    ultimo = { data: (r.data as T) ?? null, error: r.error ? { message: traducir(r.error.message) } : null };
    if (!r.error || !/timeout|fetch|network|503|502|504/i.test(r.error.message)) return ultimo;
    await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
  }
  return ultimo;
}

export function traducir(m: string) {
  if (/solo admin de agencia/i.test(m)) return "Solo tu agencia puede hacer este cambio.";
  if (/sin permiso para el cliente/i.test(m)) return "No tienes acceso a esta cuenta.";
  if (/destino_default/i.test(m)) return "Falta la URL de destino (la página de registro o del webinar).";
  return m;
}
