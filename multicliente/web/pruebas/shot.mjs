// Capturas con datos simulados: node pruebas/shot.mjs <baseUrl> <carpeta> [rol]
import { chromium } from "playwright-core";
import { responder, piezas } from "./mock.mjs";
const [base = "http://localhost:5196", out = "shots", rol = "admin_agencia"] = process.argv.slice(2);
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sesion = { access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000,
  user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: rol === "admin_agencia" ? "agencia@ejemplo.com" : "cliente@ejemplo.com", app_metadata: {}, user_metadata: {} } };
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
async function pagina(vp, logueado = true) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: vp.width < 500 ? 2 : 1, locale: "es-CL", isMobile: vp.width < 500, hasTouch: vp.width < 500 });
  if (logueado) await ctx.addInitScript((s) => { localStorage.setItem("sb-mcnmchsylkchtkdzuluo-auth-token", JSON.stringify(s)); }, sesion);
  await ctx.route(/mcnmchsylkchtkdzuluo\.supabase\.co/, async (route) => {
    const u = new URL(route.request().url());
    const m = u.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (m) {
      const r = responder(m[1], rol);
      if (r && r.__error) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: r.__error }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(r) });
    }
    if (u.pathname.endsWith("/org_piezas")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(piezas) });
    if (u.pathname.endsWith("/org_clientes")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ destino_default: "https://ejemplo.com/webinar" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("ERROR pagina:", e.message));
  p.on("console", (m) => { if (m.type() === "error") console.log("consola:", m.text()); });
  return p;
}
const tabs = ["Resumen", "Contenido", "Leads", "Automatizaciones", "Conexiones"];
for (const [nombre, vp] of [["movil", { width: 390, height: 844 }], ["escritorio", { width: 1440, height: 900 }]]) {
  const p = await pagina(vp, false);
  await p.goto(base + "/"); await p.waitForTimeout(700);
  await p.screenshot({ path: `${out}/${nombre}-00-login.png` });
  await p.context().close();
  const q = await pagina(vp);
  await q.goto(base + "/"); await q.waitForTimeout(900);
  for (const [i, t] of tabs.entries()) {
    await q.locator(".mc-tabs button", { hasText: t }).click(); await q.waitForTimeout(600);
    if (t === "Leads") { await q.locator(".mc-lead-head").first().click(); await q.waitForTimeout(500); }
    await q.screenshot({ path: `${out}/${nombre}-${rol}-0${i + 1}-${t.toLowerCase()}.png`, fullPage: true });
    if (t === "Contenido") {
      await q.locator(".mc-formatos button", { hasText: "Historias" }).click(); await q.waitForTimeout(400);
      await q.screenshot({ path: `${out}/${nombre}-${rol}-0${i + 1}b-historias.png`, fullPage: true });
      await q.locator(".mc-formatos button", { hasText: "Reels" }).click();
    }
    if (t === "Automatizaciones") {
      await q.locator("button", { hasText: "+ Nueva" }).click(); await q.waitForTimeout(400);
      await q.screenshot({ path: `${out}/${nombre}-${rol}-0${i + 1}b-editor.png`, fullPage: true });
      await q.locator(".mc-editor button", { hasText: "Cancelar" }).click();
    }
  }
  // texto visible: que no aparezca la marca salvo "by WaySuccess"
  const txt = await q.locator("body").innerText();
  console.log(nombre, rol, "menciones WaySuccess:", (txt.match(/WaySuccess/g) || []).length, "| selector cliente:", await q.locator(".mc-cliente").count(), "| bloque agencia:", await q.locator(".mc-admin").count());
  await q.context().close();
}
await browser.close();
