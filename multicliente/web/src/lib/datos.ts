import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { Ctx, Pieza } from "./tipos";

// Piezas del cliente (RLS deja leer solo las de los clientes del usuario; el admin ve todas, por eso se filtra por cliente_id).
export function usePiezas(ctx: Ctx) {
  const [piezas, setPiezas] = useState<Map<string, Pieza>>(new Map());
  useEffect(() => {
    let vivo = true;
    supabase.from("org_piezas").select("id, tipo, titulo, permalink, thumbnail_url, publicado_at, views, alcance, guardados, compartidos, likes, comentarios, caption")
      .eq("cliente_id", ctx.cliente.id).then(({ data }) => { if (vivo) setPiezas(new Map(((data ?? []) as Pieza[]).map((p) => [p.id, p]))); });
    return () => { vivo = false; };
  }, [ctx.cliente.id, ctx.recarga]);
  return piezas;
}
