// Lee la clave de servicio de la base nueva desde la CLI (no la imprime) y la deja en process.env para otros scripts.
import { execSync } from "node:child_process";
export function claveServicio() {
  const out = execSync("npx supabase projects api-keys --project-ref mcnmchsylkchtkdzuluo -o json", { cwd: "C:/Users/G15/waysuccess-dashboard/multicliente", encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const keys = JSON.parse(out.slice(out.indexOf("[")));
  const k = keys.find((x) => x.name === "service_role") ?? keys.find((x) => x.type === "secret");
  return k.api_key;
}
export const URL_SB = "https://mcnmchsylkchtkdzuluo.supabase.co";
