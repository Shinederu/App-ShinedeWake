// Build first. Intercept all traffic before navigation, including fonts and APIs.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

test("session and project under mobile and desktop viewports, fully mocked", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage disabled"); } });
  });
  page.setDefaultTimeout(5000);
  page.on("dialog", dialog => dialog.accept());
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  let authenticated = false;
  const user = { id: 1, username: "Test" };
  const calls = [];
  const wakeHeaders = [];
  let rejectWake = true;
  let missingList = false;
  const local = "https://ui.example.test";
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (url.origin === local) {
      if (path === "/" || path.startsWith("/s/")) return route.fulfill({ path: "dist/index.html" });
      if (/^\/assets\/[\w.-]+$/.test(path)) return route.fulfill({ path: "dist" + path });
      return route.abort();
    }
    const headers = { "Access-Control-Allow-Origin": local, "Access-Control-Allow-Credentials": "true" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
      ...headers, "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    }});
    const action = url.searchParams.get("action") ?? (path.includes("/auth/") ? route.request().postDataJSON()?.action : null);
    calls.push(action);
    if (path.includes("/wake/")) wakeHeaders.push([route.request().method(), route.request().headers()["content-type"]]);
    if (action === "login") authenticated = true;
    if (action === "logout") authenticated = false;
    const reply = data => route.fulfill({ headers, json: { success: true, data } });
    if (path.includes("/auth/")) return reply({ user });
    if (action === "status") return reply({ status: {
      authenticated, user, can_wake: true, can_shutdown: true, can_manage_users: true, can_manage_devices: true,
    }});
    if (action === "listDevices" && missingList) return reply({});
    if (action === "listDevices") return reply({ devices: [1,2].map(id => ({
      id, name:"Ordinateur "+id, components:[], corelink_machine_key:"fixture", is_enabled:true,
      target_ip:"192.0.2.1", broadcast_address:"", mac_address:"00-00-00-00-00-01",
      power_state:id===1?"offline":"online", agent:{is_online:id===2,active_shutdown_jobs:[]},
    }))});
    if (action === "wakeDevice" && rejectWake) return route.fulfill({ headers, json: {success:false, error:"Commande refusée"} });
    if (action === "wakeDevice" || action === "shutdownDevice") return reply({});
    return route.abort();
  });
  await page.goto(local);
  await page.getByLabel("Identifiant").fill("Test");
  await page.getByLabel("Mot de passe").fill("fixture");
  await page.getByRole("button", { name: "Se connecter" }).click();
  const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByText("Ordinateur 1").waitFor();
  await noOverflow();
  const wake = page.getByRole("button",{name:"Réveiller"});
  await wake.click();
  await page.getByText("Commande refusée").waitFor();
  assert.equal(await page.getByText(/Demande de réveil envoyée/).count(), 0);
  rejectWake = false;
  await page.locator('button:enabled').filter({hasText:"Réveiller"}).waitFor();
  await wake.evaluate(el => { el.click(); el.click(); });
  await page.getByText(/Demande de réveil envoyée/).waitFor();
  assert.equal(calls.filter(a=>a==="wakeDevice").length,2);
  await page.getByText("Sans réponse").waitFor();
  await page.setViewportSize({width:1280,height:800});
  await page.getByRole("button",{name:"Éteindre"}).click();
  await page.getByText(/Extinction demandée à l’agent/).waitFor();
  assert.equal(calls.filter(a=>a==="shutdownDevice").length,1);
  await page.getByRole("button",{name:"Ajouter une machine"}).click();
  await page.getByLabel("Adresse MAC").fill("001122334455");
  assert.equal(await page.getByLabel("Adresse MAC").inputValue(),"00-11-22-33-44-55");
  await noOverflow();
  assert.ok(wakeHeaders.some(([method]) => method === "GET"));
  assert.ok(wakeHeaders.some(([method]) => method === "POST"));
  for (const [method, type] of wakeHeaders) assert.equal(type, method === "GET" ? undefined : "application/json");
  missingList = true;
  await page.getByRole("button",{name:"Actualiser"}).click();
  await page.getByText(/Liste des ordinateurs indisponible/).first().waitFor();
  assert.equal(await page.getByText("Ordinateur 1").count(), 0);
  await page.getByRole("button",{name:"Quitter"}).click();
  await page.getByRole("button",{name:"Se connecter"}).waitFor();
  assert.equal(authenticated, false);
  assert.deepEqual(errors, []);
});
