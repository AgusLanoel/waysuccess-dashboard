// Login real del admin (sin clave): genera un magic link con la clave de servicio (no manda correo), lo canjea por una sesión,
// prueba las RPC como admin y saca capturas de la app desplegada contra la base real.
import { chromium } from "playwright-core";
import { claveServicio, URL_SB } from "./clave.mjs";
const [app, out] = process.argv.slice(2);
const k = claveServicio();
const PUB = "sb_publishable_f5yGv8WLLprMl8cNrbP44w_ZwRRSY7s";
const gl = await fetch(`${URL_SB}/auth/v1/admin/generate_link`, { method: "POST", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" }, body: JSON.stringify({ type: "magiclink", email: "lanoelagustin@gmail.com" }) }).then((r) => r.json());
const ses = await fetch(`${URL_SB}/auth/v1/verify`, { method: "POST", headers: { apikey: PUB, "Content-Type": "application/json" }, body: JSON.stringify({ type: "magiclink", token_hash: gl.hashed_token ?? gl.properties?.hashed_token }) }).then((r) => r.json());
if (!ses.access_token) { console.log("sin sesión", Object.keys(ses)); process.exit(1); }
const rpc = (fn, args = {}) => fetch(`${URL_SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: PUB, Authorization: `Bearer ${ses.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) }).then(async (r) => [r.status, await r.json()]);
const [, cl] = await rpc("org_mis_clientes");
console.log("org_mis_clientes:", cl.map((c) => `${c.slug}:${c.rol}:conectado=${c.conectado}`).join(", "));
const [s1, sec] = await rpc("org_lead_secret", { p_cliente: cl[0].id });
console.log("org_lead_secret como admin:", s1, typeof sec === "string" && sec.length > 10 ? "ok (largo " + sec.length + ")" : sec);
const [s2, link] = await rpc("org_ig_conectar_link", { p_cliente: cl[0].id });
const r = await fetch(link, { redirect: "manual" });
console.log("conectar link:", s2, link.replace(/t=[0-9a-f]+/, "t=…"), "→ start", r.status, (r.headers.get("location") ?? "").slice(0, 60));
const [s3, rep] = await rpc("org_reporte", { p_cliente: cl[0].id, desde: "2026-11-01", hasta: "2026-12-04", modelo: "primero" });
console.log("org_reporte:", s3, Array.isArray(rep) ? rep.length + " filas" : rep);
const sesion = { ...ses, expires_at: Math.floor(Date.now() / 1000) + ses.expires_in };
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
for (const [n, vp] of [["movil", { width: 390, height: 844 }], ["escritorio", { width: 1440, height: 900 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: vp.width < 500 ? 2 : 1, isMobile: vp.width < 500, hasTouch: vp.width < 500 });
  await ctx.addInitScript((s) => { localStorage.setItem("sb-mcnmchsylkchtkdzuluo-auth-token", JSON.stringify(s)); localStorage.removeItem("vista"); }, sesion);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("ERROR:", e.message));
  await p.goto(app + "/"); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}/real-${n}-resumen.png`, fullPage: true });
  await p.locator(".mc-tabs button", { hasText: "Conexiones" }).click(); await p.waitForTimeout(2000); await p.addStyleTag({ content: ".mc-admin code{filter:blur(7px)}" });
  await p.screenshot({ path: `${out}/real-${n}-conexiones.png`, fullPage: true });
  await ctx.close();
}
await browser.close();
await fetch(`${URL_SB}/auth/v1/logout`, { method: "POST", headers: { apikey: PUB, Authorization: `Bearer ${ses.access_token}` } });
