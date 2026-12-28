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
    if (action === "sessionActivity") return reply({ active: authenticated });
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
  assert.ok(calls.includes("sessionActivity"), "activity works without browser storage");
  assert.equal(calls.filter(action => action === "listDevices").length,1, "old API needs a second GET");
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

test("combined snapshot, independent signals, expiry and filtered refreshes", async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", timezoneId: "America/Toronto" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  const local = "https://ui.example.test";
  const observed = "2026-12-28T16:10:00+01:00";
  const now = Date.parse(observed) / 1000;
  // Independent browser zone and clock, representative server-side observations.
  await page.clock.install({ time: new Date("2025-04-04T04:04:00Z") });
  await page.clock.pauseAt(new Date("2025-04-04T04:04:10Z"));
  const device = (id, name, linked, ping, online) => ({
    id, name, sort_order:id, is_enabled:true, components:[],
    description: id === 1 ? "Poste de création" : "Poste de test",
    target_ip:"192.0.2."+id, mac_address:"00-00-00-00-00-0"+id, broadcast_address:"192.0.2.255",
    power_state:ping, observed_at:observed, corelink_machine_key:linked ? "fixture-"+id : "",
    agent: linked ? {
      is_online:online, status:online ? "online" : "offline", display_name:name,
      last_seen_unix: now - (online ? 4 : 340), active_shutdown_jobs:[],
      latest_metrics:{
        captured_unix: now - (online ? 4 : 340), captured_at: "2026-12-28 16:09:56",
        cpu_usage_percent:23, memory_used_mb:9216, memory_total_mb:32768,
        uptime_seconds:185315, gpus:[{usage_percent:31}],
        disks:[{total_bytes:2e12, used_bytes:1.25e12}],
      },
    } : null,
  });
  const devices = [
    device(1,"Atelier",true,"online",true),
    device(2,"Studio",true,"offline",true),
    device(3,"Bureau",true,"online",false),
    device(4,"Salon",false,"unknown",false),
  ];
  devices[0].components = [{component_type:"processor", label:"Processeur 8 cœurs"}, {component_type:"memory", label:"32 Go DDR5"}];
  const status = {
    authenticated:true, user:{id:1, username:"Alex"}, can_wake:true, can_shutdown:true,
    can_manage_devices:true, can_manage_users:false,
  };
  const requests = [];
  let snapshot = {status, devices};
  let hold;
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === local) {
      if (url.pathname === "/") return route.fulfill({ path:"dist/index.html" });
      if (/^\/assets\/[\w.-]+$/.test(url.pathname)) return route.fulfill({ path:"dist"+url.pathname });
      return route.abort();
    }
    if (url.hostname === "fonts.googleapis.com") return route.abort();
    if (url.pathname.startsWith("/auth/")) {
      const headers = {
        "Access-Control-Allow-Origin": local, "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      };
      const data = request.postDataJSON()?.action === "sessionActivity" ? {active:true} : {user:null};
      return route.fulfill({ headers, json:{success:true, data} });
    }
    requests.push([request.method(),url.pathname,url.searchParams.get("action"),url.searchParams.get("include")]);
    const body = JSON.stringify({success:true, data:snapshot});
    if (hold) {
      hold.started.resolve();
      await hold.release.promise;
    }
    return route.fulfill({
      contentType:"application/json", body,
      headers:{"Access-Control-Allow-Origin":local, "Access-Control-Allow-Credentials":"true"},
    });
  });
  await page.goto(local);
  const card = index => page.locator("article.device-card").nth(index);
  const counts = page.locator(".signal-counts");
  const age = index => card(index).locator(".measurement-age");
  const shutdown = index => card(index).getByRole("button",{ name:"Éteindre" });
  const refresh = () => page.getByRole("button",{ name:"Actualiser" }).click();
  await card(3).waitFor();
  assert.equal(requests.length,1);
  assert.deepEqual(await counts.locator("strong").allTextContents(),["2/4","2/3"]);
  assert.match(await age(0).textContent(),/il y a 4 s/);
  assert.match(await card(0).textContent(),/2 j 3 h/);
  assert.match(await card(1).textContent(),/Ping · Sans réponseAgent · En ligne/);
  assert.equal(await card(1).locator(".agent-panel").count(),0);
  assert.equal(await shutdown(1).isEnabled(),true);
  assert.equal(await shutdown(2).isEnabled(),false);
  assert.match(await age(2).textContent(),/ancienne · 5 min/);
  assert.match(await card(3).textContent(),/Ping · IndéterminéAgent · Non lié/);
  for (const width of [320,390,768,861,1280]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await page.clock.runFor(2000);
  assert.match(await age(0).textContent(),/il y a 6 s/);
  devices[0].agent.latest_metrics.uptime_seconds = null;
  devices[0].agent.latest_metrics.captured_unix = null;
  devices[1].agent.active_shutdown_jobs = [{ id:1, status:"queued" }];
  devices[2].agent.latest_metrics = null;
  await refresh();
  await card(0).getByText("Âge inconnu").waitFor();
  assert.match(await card(0).textContent(),/Durée d’activitéInconnue/);
  assert.equal(await card(1).getByRole("button",{name:"Extinction en cours"}).isEnabled(),false);
  assert.equal(await age(2).textContent(),"Aucune mesure");
  assert.equal(requests.length,2);
  // One timer, paused in the background, never overlapping a slow request.
  const visibility = hidden => page.evaluate(value => {
    Object.defineProperty(document, "hidden", {value, configurable:true});
    Object.defineProperty(document, "visibilityState", {value:value ? "hidden" : "visible", configurable:true});
    document.dispatchEvent(new Event("visibilitychange"));
  },hidden);
  await visibility(true);
  await page.clock.fastForward(30000);
  assert.equal(requests.length,2);
  snapshot = {status:{...status,can_shutdown:false}, devices:[devices[1]]};
  devices[1].agent.active_shutdown_jobs = [];
  hold = {started:Promise.withResolvers(), release:Promise.withResolvers()};
  await visibility(false);
  await hold.started.promise;
  await page.clock.fastForward(30000);
  await visibility(false);
  assert.equal(requests.length,3);
  hold.release.resolve();
  hold = null;
  await card(1).waitFor({state:"detached"});
  assert.ok(await shutdown(0).isDisabled());
  snapshot = {status:{...status,can_wake:false}, devices};
  await page.clock.fastForward(15001);
  await card(0).waitFor({state:"detached"});
  assert.equal(requests.length,4);
  snapshot = {status, devices:null};
  await refresh();
  await page.getByText("Liste des ordinateurs indisponible.").first().waitFor();
  assert.equal(requests.length,5);
  // An invalid list must never resurrect an old card or retry a different endpoint.
  snapshot = {status, devices:[null]};
  await refresh();
  await page.getByRole("button",{name:"Actualiser"}).waitFor();
  assert.equal(await page.locator("article.device-card").count(),0);
  assert.equal(requests.length,6);
  devices[0].agent.latest_metrics.captured_unix = now - 89;
  snapshot = {status, devices};
  await refresh();
  await card(0).waitFor();
  assert.equal(await age(0).getAttribute("data-stale"),"false");
  await page.clock.runFor(2000);
  assert.equal(await age(0).getAttribute("data-stale"),"true");
  assert.match(await age(0).textContent(),/ancienne/);
  // Logout cancels an outstanding GET. A late snapshot cannot repopulate the session.
  hold = {started:Promise.withResolvers(), release:Promise.withResolvers()};
  await visibility(true);
  await visibility(false);
  await hold.started.promise;
  await page.getByRole("button",{name:"Quitter"}).click();
  await page.getByRole("button",{name:"Se connecter"}).waitFor();
  hold.release.resolve();
  await page.clock.fastForward(30000);
  assert.equal(await page.locator("article.device-card").count(),0);
  assert.equal(requests.length,8);
  for (const entry of requests) assert.deepEqual(entry,["GET","/wake/","status","devices"]);
  assert.deepEqual(errors,[]);
});

test("a failed logout hides machines and offers a retry, confirmed changes reach sibling tabs", async t => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking"],
  });
  t.after(() => browser.close());
  const context = await browser.newContext({serviceWorkers:"block", offline:true});
  context.setDefaultTimeout(5000);
  const local = "https://ui.example.test";
  const headers = {
    "Access-Control-Allow-Origin":local, "Access-Control-Allow-Credentials":"true",
    "Access-Control-Allow-Headers":"content-type", "Access-Control-Allow-Methods":"POST, GET, OPTIONS",
  };
  let logged = false;
  let attempts = 0;
  let statusDown = true;
  const errors = [];
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === local && url.pathname === "/") return route.fulfill({path:"dist/index.html"});
    if (url.origin === local && /^\/assets\/[\w.-]+$/.test(url.pathname))
      return route.fulfill({path:"dist"+url.pathname});
    if (url.origin !== "https://api.shinederu.ch") return route.abort();
    if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
    const reply = data => route.fulfill({headers,json:{success:true,data}});
    if (url.pathname.startsWith("/wake/") && url.searchParams.get("action") === "status") {
      if (statusDown) return route.abort();
      return reply({
        status:{authenticated:logged, user:logged ? {id:7,username:"Demo"} : null, can_wake:logged},
        devices:logged ? [{id:1,name:"Poste fictif",components:[],power_state:"offline",corelink_machine_key:""}] : [],
      });
    }
    if (!url.pathname.startsWith("/auth/")) return route.abort();
    const body = req.postDataJSON();
    if (body.action === "sessionActivity") return reply({active:logged});
    if (body.action === "login" && body.username === "Demo" && body.password === "fixture") {
      logged = true;
      return reply(null);
    }
    if (body.action === "logout") {
      if (++attempts === 1) return route.fulfill({status:503,headers,body:"Maintenance"});
      if (attempts === 2) return route.abort();
      logged = false;
      return reply(null);
    }
    return route.abort();
  });
  const page = await context.newPage(), other = await context.newPage();
  for (const tab of [page,other]) tab.on("pageerror",error => errors.push(error.message));
  const login = tab => tab.getByRole("button",{name:"Se connecter"});
  const machine = tab => tab.getByText("Poste fictif",{exact:true});
  await page.goto(local);
  await page.getByRole("alert").filter({hasText:/vérifier la session/}).waitFor();
  statusDown = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await login(page).waitFor();
  await other.goto(local);
  await login(other).waitFor();
  assert.equal(await page.locator(".login-form").getAttribute("method"),"post");
  await page.getByLabel("Identifiant").fill(" Demo ");
  await page.getByLabel("Mot de passe").fill("fixture");
  await login(page).click();
  await machine(page).waitFor();
  await machine(other).waitFor();
  await page.getByRole("button",{name:"Quitter"}).click();
  const retry = page.getByRole("button",{name:"Réessayer la déconnexion"});
  for (const count of [1,2]) {
    await page.getByRole("alert").filter({hasText:/Déconnexion non confirmée/}).waitFor();
    assert.equal(attempts,count);
    assert.equal(await login(page).count(),0);
    assert.equal(await machine(page).count(),0);
    assert.equal(await machine(other).isVisible(),true);
    await retry.click();
  }
  await login(page).waitFor();
  await login(other).waitFor();
  assert.equal(attempts,3);
  assert.deepEqual(errors,[]);
});
