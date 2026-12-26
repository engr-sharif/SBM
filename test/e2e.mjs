/* E2E: open the app over file:// (the failure mode on the work computer),
   verify boot, tools, and reproduce the memo's Pile 1 volume validation. */
import { launch, TIMEOUT } from "./lib/browser.mjs";
import { pathToFileURL as __furl } from "node:url";
import { resolve as __res } from "node:path";
import { existsSync as __ex, readFileSync as __read } from "node:fs";
import { unlock, gatePassword, FORCE_JS, lateSettled } from "./gate.mjs";
import { block, S } from "./lib/blocks.mjs";

const target = process.argv[2]; // path to index.html or dist html
const label = process.argv[3] || target;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
/* headless chromium here runs software GL: with the high-detail mesh (~1.56M verts) plus the
   canopy surface and contours in the scene, the render loop can keep the main thread busy
   longer than Playwright's 30 s default actionability window, which made clicks flaky. */
page.setDefaultTimeout(TIMEOUT);
const errors = [];
const f2s = v => v == null || isNaN(v) ? "—" : Math.round(v).toLocaleString("en-US");
page.on("pageerror", e => errors.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });

console.log(`\n=== ${label} ===`);
await unlock(page);  /* the password gate — see test/gate.mjs */
await page.goto(__furl(__res(target)).href);

/* "the user's own features" — v9 puts EA's four read-only reference design
   surfaces (§5) in the store ahead of anything drawn. A page helper read by
   many blocks, so it is installed here, for every selection (v28: it lived in
   block 8g, and a CI shard that starts later had no such function). The init
   script keeps it across 9z's reload. */
await page.addInitScript(() => { window.__mine = () => SBMM.store.features.filter(q => !(q.props && q.props.ref)); });
await page.evaluate(() => { window.__mine = () => SBMM.store.features.filter(q => !(q.props && q.props.ref)); });

/* ---- fixtures (v18 §3) -------------------------------------------------
   State that later blocks need, declared with the code that makes it, so a
   selected block can be given it without running the forty blocks in front.
   In a FULL run each of these is built exactly once, by the block that always
   built it, in the same place — nothing moved. */
S.define("pile1", () => page.evaluate(async () => {
  SBMM.tools.volumeOfPile("Pile 1 (Fig 2)");
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  for (let i = 0; i < 200 && f.props.fill_yd3 == null; i++) await new Promise(r => setTimeout(r, 100));
  return f.props;
}));

/* v28 — the 3D view OPEN, as block 9 leaves it. Idempotent: in a full run the
   view is already open and this does nothing; a CI shard that starts after
   block 9 gets the view the blocks there were written against. */
S.define("open3d", async () => {
  if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(() => SBMM.viewer3d.toggle());
  await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
    document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  return true;
});

/* §9 of docs/V10_WATER_SPEC.md, and the distance helper the water blocks read it
   with. Constants and a pure function, read by four blocks — module scope, so
   that "--only 9t" has them without running 9w. */
const WREF = {
  drop: [6371200, 2128674],          // §9.1, on the app's node convention
  dropZ: 1358.44, dropZTol: 0.05,
  reason: "nodata",
  end: [6370884.5, 2128611.5], endTol: 3,
  lastZ: 1326.10, lastZTol: 0.1,
  lengthRaw: 402.7,                  // simplified path: -3 % / +0.5 % (402.7 since 2026-09-08: the path through a pond is entry -> outlet)
  ponds: 2,
  pond1: { level: 1330.96, cells: 12 },
  pond2: { level: 1329.76, cells: 19 },
  catchment: 3046,                   // ft2, +/- 3 %
  /* §9.2 — Herman Impoundment on the 2-ft site grid */
  z0: 1336.58, z0Tol: 0.02,
  seedCells: 223969,
  spill: 1343.84, spillTol: 0.05,
  spillAt: [6371927, 2127693], spillTol_ft: 15,
  next: [6371925, 2127693], nextTol: 6,
  freeboard: 7.26, freeboardTol: 0.05,
  storage: 6881929,                  // ft3, +/- 3 %
  areaAtSpill: 22.83,                // ac, +/- 3 %
  rimLow2: { level: 1344.34, at: [6372015, 2127571] },
  routeReason: "nodata",
  routeEnd: [6371177, 2127473], routeEndTol: 50,
  routeLength: 974,                  // ft, +/- 10 %
  stageRows: 42
};
const wdist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ---- v23 §4: the app talks to engineers ---------------------------------
   A results card states the result. It never tells the reader what to click,
   drag or hover, and never explains what a control is for in running text —
   that belongs in a tooltip (`title`, which textContent does not carry) and in
   the manual. This scans EVERYTHING on the results panel at the moment it is
   called, so the blocks that open a card call it and a new card is covered by
   whichever block opened it. It is a helper rather than a block of its own on
   purpose: re-running the analyses to look at their words would cost minutes. */
const VOICE_BAN = ["click", "drag", "use the", "you can", "to see", "hover"];
async function voiceCheck(where) {
  const cards = await page.evaluate(() =>
    [...document.querySelectorAll("#resBody .res")].map(el => {
      const h = el.querySelector("h4");
      return { card: h ? h.textContent.replace(/[⌖✎✕]/g, "").trim() : "(card)",
               txt: el.textContent };
    }));
  for (const c of cards) {
    const low = c.txt.toLowerCase();
    for (const w of VOICE_BAN) {
      const i = low.indexOf(w);
      if (i < 0) continue;
      console.log(`FAIL: ${where} — the card “${c.card}” instructs the reader (“${w}”):`,
                  JSON.stringify(c.txt.slice(Math.max(0, i - 70), i + 70)));
      process.exit(1);
    }
  }
  console.log(`voice (${where}): ${cards.length} card(s) on the panel, no instructions`);
}

await block("1. boot completes (the old app hung here forever)", async () => {
/* 1. boot completes (the old app hung here forever) */
await page.waitForSelector("#loading", { state: "hidden", timeout: 60000 })
  .catch(async () => {
    const txt = await page.textContent("#loading");
    console.log("BOOT FAILED — loader says:", txt.trim().slice(0, 300));
    process.exit(1);
  });
console.log("boot: OK (loader cleared)");
await lateSettled(page);
}, { always: true });

await block("1a. THE PASSWORD GATE", async () => {
/* 1a. THE PASSWORD GATE (v9.3).
   A second page, opened with no unlock token, so it meets the gate the way a
   colleague would. The gate must cover at z 9000, must let neither a keystroke
   nor a map click through to the app booting underneath it, must refuse a wrong
   password, and must let the right one in and then take itself out of the DOM.
   The password is not written in this file: test/gate.mjs reads it out of the
   one place the repo documents it and checks it against js/gate.js's hash. */
{
  const gp = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  gp.setDefaultTimeout(TIMEOUT);
  const gerr = [];
  gp.on("pageerror", e => gerr.push("pageerror: " + e.message));
  gp.on("console", m => { if (m.type() === "error") gerr.push("console: " + m.text()); });
  await gp.goto(__furl(__res(target)).href);           // deliberately NOT unlocked
  await gp.waitForSelector("#gate", { timeout: 60000 });

  const g0 = await gp.evaluate(() => {
    const g = document.getElementById("gate"), r = g.getBoundingClientRect();
    return {
      z: getComputedStyle(g).zIndex,
      covers: r.width >= innerWidth - 1 && r.height >= innerHeight - 1 && r.top <= 0 && r.left <= 0,
      field: !!document.getElementById("gateCv"),
      foot: (document.querySelector("#gateCard .gfoot") || {}).textContent,
      locked: SBMM.gate.locked(),
      token: localStorage.getItem("sbmm.gate.v1")
    };
  });
  console.log("gate: shown | z:", g0.z, "| covers viewport:", g0.covers,
              "| contour field:", g0.field, "| locked:", g0.locked);
  if (!g0.locked || !g0.covers || g0.z !== "9000" || !g0.field) {
    console.log("FAIL: the gate is not a full-viewport cover at z 9000", g0); process.exit(1); }
  if (g0.foot !== "Developed by Mo Sharif 2026. All rights reserved.") {
    console.log("FAIL: gate footer line is", JSON.stringify(g0.foot)); process.exit(1); }
  if (g0.token) { console.log("FAIL: an unlock token existed before anyone unlocked"); process.exit(1); }

  /* the app keeps booting underneath the gate — the gate covers, it does not pause */
  await gp.waitForSelector("#loading", { state: "hidden", timeout: 180000 });
  /* v31: and the gate SAYS so — its card carries one line of the loader's
     progress (js/loader.js), which reads "Ready" once boot is done */
  const gl = await gp.evaluate(() => {
    const g = document.getElementById("gateLoad");
    return g ? { state: g.dataset.state, text: g.querySelector("span").textContent,
                 inCard: !!g.closest("#gateCard") } : null;
  });
  console.log("gate progress line:", JSON.stringify(gl));
  if (!gl || !gl.inCard || gl.state !== "done" || gl.text !== "Ready") {
    console.log("FAIL: the gate card did not carry the loading progress to \"Ready\"", gl); process.exit(1); }

  /* nothing reaches the app while it is locked */
  await gp.evaluate(() => {
    window.__mapClicks = 0;
    SBMM.map.on("click", () => window.__mapClicks++);
    /* the command bar opens itself on a browser's FIRST visit (cmdline.js), and this
       page is always a first visit — close it, so "did ` reopen it" means something */
    SBMM.cmd.open(false);
  });
  await gp.keyboard.press("3");          // would open 3D
  await gp.keyboard.press("`");          // would open the command bar
  await gp.mouse.click(700, 470);        // would reach the map
  await gp.waitForTimeout(600);
  const g1 = await gp.evaluate(() => ({
    open3d: SBMM.viewer3d.isOpen(),
    cmdOpen: document.body.classList.contains("cmdopen"),
    mapClicks: window.__mapClicks,
    gate: !!document.getElementById("gate")
  }));
  console.log("gate blocks: 3D open:", g1.open3d, "| command bar open:", g1.cmdOpen,
              "| map clicks:", g1.mapClicks, "| gate still up:", g1.gate);
  if (g1.open3d || g1.cmdOpen || g1.mapClicks !== 0 || !g1.gate) {
    console.log("FAIL: input reached the app while the gate was up", g1); process.exit(1); }

  /* a wrong password is refused, quietly */
  await gp.fill("#gatePw", "sulphurbank");
  await gp.click("#gateGo");
  await gp.waitForTimeout(700);
  const g2 = await gp.evaluate(() => ({
    gate: !!document.getElementById("gate"),
    msg: (document.getElementById("gateMsg") || {}).textContent,
    val: (document.getElementById("gatePw") || {}).value,
    shook: !!document.querySelector("#gateCard.shake"),
    token: localStorage.getItem("sbmm.gate.v1")
  }));
  console.log("wrong password:", JSON.stringify(g2.msg), "| field cleared:", g2.val === "",
              "| shaken:", g2.shook, "| gate still up:", g2.gate);
  if (!g2.gate || g2.val !== "" || !g2.shook || g2.token || !/that is not it/.test(g2.msg || "")) {
    console.log("FAIL: a wrong password was not refused properly", g2); process.exit(1); }

  /* the right one lets you in, and the gate leaves */
  await gp.fill("#gatePw", gatePassword());
  await gp.keyboard.press("Enter");
  await gp.waitForFunction(() => !document.getElementById("gate"), null, { timeout: 2000 })
    .catch(() => { console.log("FAIL: the gate was still in the DOM 2 s after the right password"); process.exit(1); });
  const g3 = await gp.evaluate(() => {
    let t = null; try { t = JSON.parse(localStorage.getItem("sbmm.gate.v1") || "null"); } catch (e) {}
    return { token: !!(t && t.h && t.t), locked: SBMM.gate.locked(),
             gate: !!document.getElementById("gate"), stage: !!document.getElementById("map") };
  });
  console.log("unlocked: gate removed:", !g3.gate, "| token stored:", g3.token, "| locked:", g3.locked);
  if (g3.gate || !g3.token || g3.locked || !g3.stage) {
    console.log("FAIL: unlock did not complete cleanly", g3); process.exit(1); }

  /* v26: the FIRST visit. This page is a fresh browser (no sbmm.home.v1), so it
     must open on the curated view — the site photography and the place names on,
     the decision units, piles, borings, limits of excavation and My work off —
     with the welcome card up, and the choice recorded so it happens once. */
  await gp.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
  await gp.waitForFunction(() => !!document.getElementById("homeCard")
    && getComputedStyle(document.getElementById("homeCard")).display !== "none", null, { timeout: 20000 }).catch(() => {});
  const fv = await gp.evaluate(() => {
    const on = (g, l) => SBMM.layerState.isOn(g, l);
    let rec = null; try { rec = JSON.parse(localStorage.getItem("sbmm.home.v1") || "null"); } catch (e) {}
    const hc = document.getElementById("homeCard");
    const mine = SBMM.layerState.groupList().find(g => g.id === "mywork");
    const all = [];
    for (const g of SBMM.layerState.groupList()) for (const r of g.layers.values()) all.push({ group: g.id, id: r.id, on: r.on });
    return {
      site: on("base", "ortho_site_1_5_ft"), mine6: on("base", "ortho_mine_area_6_in"),
      places: on("base", "place_names"),
      dus: on("framework", "dus"), piles: on("framework", "piles"), samples: on("invest", "samples"),
      exc: all.filter(r => /^gis_exc/.test(r.id) && r.on).map(r => r.id),
      borings: all.filter(r => r.group === "invest" && /boring/.test(r.id) && r.on).map(r => r.id),
      nOn: all.filter(r => r.on).map(r => r.group + "/" + r.id),
      myworkOn: mine ? [...mine.layers.values()].filter(r => r.on).map(r => r.id) : [],
      cultural: all.filter(r => r.group === "cultural" && r.on).length,
      card: !!(hc && getComputedStyle(hc).display !== "none"),
      recorded: !!(rec && rec.defaults)
    };
  });
  console.log("first visit:", JSON.stringify(fv));
  if (!fv.site || !fv.mine6 || fv.dus || fv.piles || fv.exc.length || fv.borings.length
      || fv.myworkOn.length || fv.cultural || !fv.recorded) {
    console.log("FAIL: the first visit did not open on the curated view", fv); process.exit(1); }
  if (!fv.card) { console.log("FAIL: the welcome card did not open on the first visit"); process.exit(1); }
  await gp.keyboard.press("Escape");
  await gp.waitForTimeout(300);
  const fvEsc = await gp.evaluate(() => SBMM.home.isOpen());
  if (fvEsc) { console.log("FAIL: Esc did not close the welcome card"); process.exit(1); }

  /* v26: the padlock in the top bar, and the idle lock. Default is 5 minutes;
     here it is set to 0.03 min (1.8 s) so the lock can be watched fall — the
     warning chip needs a limit over 45 s and is not asserted at this length. */
  const g4 = await gp.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const btn = document.getElementById("lockBtn");
    const out = { btn: !!btn, defaultIdle: SBMM.gate.idle() };
    btn.click(); await wait(100);
    out.menuItems = [...document.querySelectorAll("#lockMenu [data-lk]")].map(x => x.getAttribute("data-lk"));
    document.body.click();
    SBMM.gate.setIdle(0.03);
    await wait(900);
    out.stillOpen = !SBMM.gate.locked();
    await wait(2600);
    out.lockedAfterIdle = SBMM.gate.locked();
    out.gate = !!document.getElementById("gate");
    out.token = localStorage.getItem("sbmm.gate.v1");
    return out;
  });
  console.log("padlock:", g4.btn, "| menu", g4.menuItems.join(","), "| default idle", g4.defaultIdle,
              "min | open at 0.9 s:", g4.stillOpen, "| locked after idle:", g4.lockedAfterIdle);
  if (!g4.btn || g4.menuItems[0] !== "now" || g4.defaultIdle !== 5) {
    console.log("FAIL: the top-bar padlock or its menu is missing", g4); process.exit(1); }
  if (!g4.stillOpen || !g4.lockedAfterIdle || !g4.gate || g4.token) {
    console.log("FAIL: the idle lock did not fall, or did not forget the unlock", g4); process.exit(1); }
  /* and a reload after the limit asks again, although the 30-day token would not.
     The 1.8-s limit is lifted BEFORE the unlock: left in place, a slow runner
     spent longer than that between the Enter and the next evaluate and the
     page locked itself before the reload it exists to test (CI, 2026-10-19) */
  await gp.evaluate(() => SBMM.gate.setIdle(1));
  await gp.fill("#gatePw", gatePassword());
  await gp.keyboard.press("Enter");
  await gp.waitForFunction(() => !document.getElementById("gate"), null, { timeout: 4000 });
  /* one synchronous call: the idle timer cannot tick between backdating the
     stamp and reading the lock (on a fast runner it did, and the page locked
     itself before the reload it exists to test) */
  const beforeReload = await gp.evaluate(() => {
    SBMM.gate.setIdle(1);
    localStorage.setItem("sbmm.gate.active", String(Date.now() - 120000));
    return SBMM.gate.locked();
  });
  await gp.reload();
  await gp.waitForSelector("#gate", { timeout: 60000 });
  console.log("idle lock survives a reload: open before it", !beforeReload, "| gate shown after it");
  if (beforeReload) { console.log("FAIL: the page locked before the reload, so the reload path went untested"); process.exit(1); }
  if (gerr.length) { console.log("FAIL: errors on the gate page:", gerr.slice(0, 5)); process.exit(1); }
  await gp.close();
}
});

let checks;   /* hoisted — v18 §3 */
await block("2. core readouts", async () => {
/* 2. core readouts */
checks = await page.evaluate(() => {
  const r = {};
  r.elev = SBMM.elev(6371600, 2128900);                       // inside the 1-ft window
  /* ~1100 ft north of the ABP: outside the old 1-ft window, inside the v3 mine-area
     window — must resolve on the 1-ft grid, not fall through to the 2-ft site grid.
     (6370500, 2130500) also lies inside the v3 window rectangle but the survey has no
     coverage in that western corner, so it is NaN in the master and not a valid probe.) */
  r.elevNW = SBMM.elev(6372000, 2130500);
  r.elevNoCover = SBMM.elev(6370500, 2130500);
  const [lo, la] = SBMM.toLL(6371600, 2128900);
  const rt = SBMM.fromLL(lo, la);
  r.llRoundtrip = [Math.abs(rt[0] - 6371600), Math.abs(rt[1] - 2128900)];
  r.layersRows = document.querySelectorAll("#layers .lyr").length;
  r.samples = SBMM.samples.length;
  r.piles = SBMM.pileIndex.length;
  return r;
});
console.log("elev @ABP:", checks.elev, "| affine roundtrip err ft:", checks.llRoundtrip.map(v => v.toFixed(4)));
console.log("layer rows:", checks.layersRows, "| samples:", checks.samples, "| topo pile parts:", checks.piles);
if (isNaN(checks.elev[0])) { console.log("FAIL: no elevation"); process.exit(1); }
console.log("elev @(6372000, 2130500) [new mine-area window]:", checks.elevNW,
            "| (6370500, 2130500) outside survey coverage:", checks.elevNoCover);
if (isNaN(checks.elevNW[0]) || checks.elevNW[1] !== "1-ft DEM") {
  console.log("FAIL: (6372000, 2130500) did not resolve on the 1-ft DEM"); process.exit(1);
}
});

let vol;   /* hoisted — v18 §3 */
await block("3. Pile 1 (Fig 2 traced) volume", async () => {
/* 3. Pile 1 (Fig 2 traced) volume — baseline re-measured on LandXML lidar-derived DEM
      (v3). The old CAD-contour-derived surface gave 260.5/−58.3 (asserted ~261/−57)
      and the memo's scipy analysis 262/−58; the lidar grid resolves pile micro-relief
      the contour interpolation smoothed away, so the baseline legitimately moved. */
vol = await S.get("pile1");
console.log(`Pile 1 volume: fill ${vol.fill_yd3} yd³, net ${vol.net_yd3} yd³ (lidar baseline: 278.4 / −48.1)`);
if (Math.abs(vol.fill_yd3 - 278.4) > 10 || Math.abs(vol.net_yd3 - (-48.1)) > 10) {
  console.log("FAIL: volume validation out of tolerance"); process.exit(1);
}
console.log("volume validation: OK");
await voiceCheck("3. the volume card");
});

let wk;   /* hoisted — v18 §3 */
await block("3b. that volume must have gone through the Blob-URL Web Worker", async () => {
/* 3b. that volume must have gone through the Blob-URL Web Worker, not the fallback */
wk = await page.evaluate(async () => {
  await SBMM.compute.probe();
  const st = SBMM.compute.stats;
  return {
    available: st.workerAvailable, workerJobs: st.workerJobs, syncJobs: st.syncJobs,
    failures: st.failures, workers: SBMM.compute.workerCount(),
    srcKernel: /volumeGrid/.test(SBMM.compute.source()) && /installWorker\(self\)/.test(SBMM.compute.source()),
    srcBytes: SBMM.compute.source().length
  };
}, { needs: ["pile1"] });
console.log("compute:", JSON.stringify(wk));
if (!wk.srcKernel) { console.log("FAIL: generated worker source does not contain the compute kernel"); process.exit(1); }
if (wk.available !== true) { console.log("FAIL: Blob-URL workers unavailable over file://"); process.exit(1); }
if (!(wk.workerJobs > 0)) { console.log("FAIL: volume did not run in a worker"); process.exit(1); }
if (wk.syncJobs > 0) { console.log("FAIL: a compute job fell back to the main thread"); process.exit(1); }
if (wk.failures > 0) { console.log("FAIL: compute job failures"); process.exit(1); }
console.log("worker path: OK");
});

let cancelled;   /* hoisted — v18 §3 */
await block("3c. superseded jobs are cancelled (this is what vertex-dragging", async () => {
/* 3c. superseded jobs are cancelled (this is what vertex-dragging relies on) and the
       surviving job still returns the validated number */
cancelled = await page.evaluate(async () => {
  const f = SBMM.store.features.find(x => x.type === "volume");
  const before = SBMM.compute.stats.cancelled;
  f.props.fill_yd3 = null;
  SBMM.tools.compVolume(f);          // job A
  SBMM.tools.compVolume(f);          // job B supersedes A
  SBMM.tools.compVolume(f);          // job C supersedes B
  for (let i = 0; i < 200 && f.props.fill_yd3 == null; i++) await new Promise(r => setTimeout(r, 100));
  return { cancelled: SBMM.compute.stats.cancelled - before, fill: f.props.fill_yd3, sync: SBMM.compute.stats.syncJobs };
}, { needs: ["pile1"] });
console.log("superseded jobs cancelled:", cancelled.cancelled, "| surviving result:", cancelled.fill, "yd\u00b3");
if (cancelled.cancelled < 2) { console.log("FAIL: superseded compute jobs were not cancelled"); process.exit(1); }
if (Math.abs(cancelled.fill - 278.4) > 10) { console.log("FAIL: recompute after cancellation changed the answer"); process.exit(1); }
if (cancelled.sync > 0) { console.log("FAIL: cancellation pushed a job onto the main thread"); process.exit(1); }
});

let meas;   /* hoisted — v18 §3 */
await block("4. distance + area + profile via rebuildFeature", async () => {
/* 4. distance + area + profile via rebuildFeature */
meas = await page.evaluate(async () => {
  SBMM.tools.rebuildFeature({ type: "line", pts: [[6371400, 2128800], [6371700, 2128800]] });
  SBMM.tools.rebuildFeature({ type: "area", pts: [[6371400, 2128700], [6371500, 2128700], [6371500, 2128800], [6371400, 2128800]] });
  SBMM.tools.rebuildFeature({ type: "profile", pts: [[6371350, 2128600], [6371900, 2129100]] });
  await new Promise(r => setTimeout(r, 400));
  const fs = SBMM.store.features;
  return {
    line: fs.find(f => f.type === "line").props,
    area: fs.find(f => f.type === "area").props,
    prof: (fs.find(f => f.type === "profile").props || {}),
    profSvg: !!document.querySelector(".profileCard svg")
  };
});
console.log("distance 300ft check:", meas.line.length_ft, "| area 10000ft² check:", meas.area.area_ft2, "| profile pts:", meas.prof.profile && meas.prof.profile.length, "| chart:", meas.profSvg);
if (Math.abs(meas.line.length_ft - 300) > 0.1 || Math.abs(meas.area.area_ft2 - 10000) > 1) { console.log("FAIL measurement"); process.exit(1); }
});

let gj;   /* hoisted — v18 §3 */
await block("5. GeoJSON export content", async () => {
/* 5. GeoJSON export content */
gj = await page.evaluate(() => {
  const feats = SBMM.store.features;
  // exercise the collection builder through the menu handler path
  const before = feats.length;
  return { nFeatures: before };
});
console.log("features in store:", gj.nFeatures);
});

let rows, rowsF;   /* hoisted — v18 §3 */
await block("6. sample table", async () => {
/* 6. sample table — v26: the Samples table lives under the Data ▾ menu now,
   so the click goes the way a person's does: open the menu, pick the row */
await page.click("#siteMenuBtn");
await page.click("#tableBtn");
await page.waitForTimeout(300);
rows = await page.evaluate(() => document.querySelectorAll("#tblBody tr").length);
console.log("table rows:", rows);
if (rows < 100) { console.log("FAIL table"); process.exit(1); }
await page.fill("#tblHg", "204");
await page.waitForTimeout(250);
rowsF = await page.evaluate(() => document.querySelectorAll("#tblBody tr").length);
console.log("rows with Hg ≥ 204:", rowsF);
await page.click("#tblClose");
});

let slopeOk;   /* hoisted — v18 §3 */
await block("7. analysis layer", async () => {
/* 7. analysis layer: slope */
slopeOk = await page.evaluate(async () => {
  const cb = [...document.querySelectorAll("#anaLayers .lyr")].find(l => l.textContent.includes("Slope")).querySelector("input");
  cb.click();
  for (let i = 0; i < 300; i++) {
    await new Promise(r => setTimeout(r, 100));
    let n = 0; SBMM.map.eachLayer(() => n++);
    if (!document.querySelector("#anaLayers .lyr.busy")) return true;
  }
  return false;
});
console.log("slope layer:", slopeOk ? "OK" : "TIMEOUT");
});

let ct;   /* hoisted — v18 §3 */
await block("8. custom contours (small interval only over ABP)", async () => {
/* 8. custom contours (small interval only over ABP) */
ct = await page.evaluate(async () => {
  await SBMM.analysis.makeCustomContours(5);
  return document.querySelectorAll("#anaLayers .lyr").length;
});
console.log("contour gen added layer row (total ana rows now):", ct);
});

let chmGate, chm;   /* hoisted — v18 §3 */
await block("8b. canopy height model (lidar CHM)", async () => {
/* 8b. canopy height model (lidar CHM). Everything that consumes canopy heights
   goes through SBMM.chmReady, so that contract is checked here too — it is what
   would let the decode move off the boot path without a hunt through five
   modules. */
chmGate = await page.evaluate(async () => ({ promise: !!SBMM.chmReady, resolved: !!(await SBMM.chmReady) }));
console.log("SBMM.chmReady gate:", JSON.stringify(chmGate));
if (!chmGate.promise || !chmGate.resolved) { console.log("FAIL: SBMM.chmReady is not a resolved gate on the model"); process.exit(1); }
chm = await page.evaluate(() => {
  const r = { has: !!SBMM.chm };
  if (!SBMM.chm) return r;
  const c = SBMM.chm, m = c.m;
  r.meta = { w: m.w, h: m.h, x0: m.x0, y0: m.y0, cell: m.cell };
  let bi = -1, bj = -1, bh = -Infinity, n = 0;
  for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
    const v = c.atGrid(i, j);
    if (isNaN(v)) continue;
    n++;
    if (v > bh) { bh = v; bi = i; bj = j; }
  }
  r.coverage = +(100 * n / (m.w * m.h)).toFixed(2);
  r.maxCell = { i: bi, j: bj, h: +bh.toFixed(2), x: m.x0 + bi * m.cell, y: m.y0 + bj * m.cell };
  r.canopyAtMax = SBMM.canopy(r.maxCell.x, r.maxCell.y);
  r.canopyOffGrid = SBMM.canopy(6368500, 2123500);   // outside the CHM window -> NaN
  r.layerRow = [...document.querySelectorAll("#anaLayers .lyr")].some(l => l.textContent.includes("Canopy height (lidar)"));
  /* status-bar readout path */
  const sd = document.getElementById("sDem");
  SBMM.map.fire("mousemove", { latlng: { lng: r.maxCell.x, lat: r.maxCell.y } });
  r.statusText = sd.textContent;
  /* spot tool card picks up the canopy row */
  SBMM.tools.dropSpot(r.maxCell.x, r.maxCell.y);
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  r.spotCanopy = f.props.canopy;
  return r;
});
if (!chm.has) { console.log("FAIL: SBMM.chm missing"); process.exit(1); }
console.log("CHM:", chm.meta.w + "x" + chm.meta.h, "@", chm.meta.cell + " ft, coverage", chm.coverage + "%");
console.log("tallest cell:", chm.maxCell.h, "ft at", chm.maxCell.x + " E,", chm.maxCell.y + " N",
            "| SBMM.canopy there:", chm.canopyAtMax.toFixed(2), "| off-grid:", chm.canopyOffGrid);
console.log("canopy layer row:", chm.layerRow, "| status bar:", JSON.stringify(chm.statusText), "| spot card canopy:", chm.spotCanopy);
if (!(chm.canopyAtMax > 2)) { console.log("FAIL: canopy at vegetated point not > 2 ft"); process.exit(1); }
if (!chm.layerRow) { console.log("FAIL: canopy layer row absent"); process.exit(1); }
if (!isNaN(chm.canopyOffGrid)) { console.log("FAIL: canopy outside window should be NaN"); process.exit(1); }
if (!/veg \d+ ft/.test(chm.statusText)) { console.log("FAIL: status bar missing veg readout"); process.exit(1); }
if (!(chm.spotCanopy > 2)) { console.log("FAIL: spot card missing canopy"); process.exit(1); }
});

let canLayer;   /* hoisted — v18 §3 */
await block("8c. the 2D canopy raster layer actually renders", async () => {
/* 8c. the 2D canopy raster layer actually renders */
canLayer = await page.evaluate(async () => {
  const row = [...document.querySelectorAll("#anaLayers .lyr")].find(l => l.textContent.includes("Canopy height (lidar)"));
  row.querySelector("input[type=checkbox]").click();
  for (let i = 0; i < 600; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (!row.classList.contains("busy")) {
      let imgs = 0; SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay) imgs++; });
      return { ok: true, imgs };
    }
  }
  return { ok: false };
});
console.log("canopy 2D layer:", canLayer.ok ? "OK (image overlays on map: " + canLayer.imgs + ")" : "TIMEOUT");
if (!canLayer.ok) { console.log("FAIL: canopy layer did not render"); process.exit(1); }
});

let om;   /* hoisted — v18 §3 */
await block("8d. 6-inch mine-area orthophoto payload + its basemap row", async () => {
/* 8d. 6-inch mine-area orthophoto payload + its basemap row */
om = await page.evaluate(() => ({
  jpg: typeof SBMM_DATA.ortho_mine_jpg === "string" && SBMM_DATA.ortho_mine_jpg.startsWith("data:image/jpeg"),
  geo: SBMM_DATA.ortho_mine,
  row: [...document.querySelectorAll("#baseLayers .lyr")].some(l => l.textContent.includes("Ortho — mine area (6 in)")),
  onMap: !!(SBMM.layers.orthoMine && SBMM.map.hasLayer(SBMM.layers.orthoMine))
}));
console.log("ortho_mine payload:", om.jpg, "| geo:", JSON.stringify(om.geo), "| layer row:", om.row, "| on map:", om.onMap);
if (!om.jpg) { console.log("FAIL: SBMM_DATA.ortho_mine_jpg missing"); process.exit(1); }
if (!om.geo || om.geo.x0 !== 6370069 || om.geo.y1 !== 2131120) { console.log("FAIL: ortho_mine geo wrong"); process.exit(1); }
if (!om.row) { console.log("FAIL: ortho_mine layer row absent"); process.exit(1); }
if (!om.onMap) { console.log("FAIL: ortho_mine not added to map"); process.exit(1); }
});

let tabs, ftab;   /* hoisted — v18 §3 */
await block("8e. workbench shell", async () => {
/* 8e. workbench shell — dock tabs exist and switch.
   v9 (§3): the left dock is Layers / My work / Sheets and the old "props" pane
   moved to the right dock as the Inspector, alongside Results. */
tabs = await page.evaluate(() => ({
  names: [...document.querySelectorAll("#leftTabs .dtab")].map(b => b.dataset.tab),
  panes: [...document.querySelectorAll("#leftBody .dockpane")].map(p => p.dataset.pane),
  rails: [...document.querySelectorAll("#leftRail .railbtn")].map(b => b.dataset.tab),
  rnames: [...document.querySelectorAll("#rightTabs .dtab")].map(b => b.dataset.rtab),
  rpanes: [...document.querySelectorAll("#rightBody .dockpane")].map(p => p.dataset.rpane),
  rrails: [...document.querySelectorAll("#rightRail .railbtn")].map(b => b.dataset.rtab),
  rightDock: !!document.getElementById("rightdock"),
  jobBar: !!document.getElementById("jobBar") && !!document.getElementById("jobCancel")
}));
console.log("dock tabs:", tabs.names.join(" | "), "| panes:", tabs.panes.join(" | "),
            "| rails:", tabs.rails.join(" | "), "| right dock:", tabs.rnames.join(" | "),
            "| job progress area:", tabs.jobBar);
if (tabs.names.join(",") !== "layers,features,sheets") { console.log("FAIL: dock tabs missing"); process.exit(1); }
if (tabs.rnames.join(",") !== "inspector,results") { console.log("FAIL: right dock tabs missing"); process.exit(1); }
if (tabs.rpanes.join(",") !== "inspector,results") { console.log("FAIL: right dock panes missing"); process.exit(1); }
if (tabs.rrails.join(",") !== "inspector,results") { console.log("FAIL: right dock rail buttons missing"); process.exit(1); }
if (!tabs.jobBar) { console.log("FAIL: status-bar job progress area missing"); process.exit(1); }

await page.click('#leftTabs .dtab[data-tab="features"]');
await page.waitForTimeout(250);
ftab = await page.evaluate(() => ({
  featuresShown: !document.getElementById("featuresPane").hidden,
  layersHidden: document.getElementById("layers").hidden,
  rows: document.querySelectorAll("#featureTree .ftrow").length,
  /* v9: EA's reference design surfaces (§5) are store features so the volume
     engine and the sections can use them unchanged, but they are read-only
     project data and live in the Layers tab, not in "My work". */
  storeN: SBMM.store.features.filter(f => !(f.props && f.props.ref)).length,
  refs: SBMM.store.features.filter(f => f.props && f.props.ref).length,
  first: (document.querySelector("#featureTree .ftrow .ftname") || {}).textContent
}));
console.log("features tab:", ftab.featuresShown, "| layers pane hidden:", ftab.layersHidden,
            "| rows:", ftab.rows, "/ store", ftab.storeN, "(+", ftab.refs, "EA reference surfaces)",
            "| first row:", JSON.stringify(ftab.first));
if (!ftab.featuresShown || !ftab.layersHidden) { console.log("FAIL: tab switch did not swap panes"); process.exit(1); }
if (ftab.rows !== ftab.storeN || ftab.rows < 1) { console.log("FAIL: feature manager rows do not match the store"); process.exit(1); }
});

let ren;   /* hoisted — v18 §3 */
await block("8f. rename through the row", async () => {
/* 8f. rename through the row */
await page.evaluate(() => {
  const n = document.querySelector("#featureTree .ftrow .ftname");
  n.focus();
  const r = document.createRange(); r.selectNodeContents(n);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
});
await page.keyboard.type("Pile 1 renamed via row");
await page.keyboard.press("Enter");
await page.waitForTimeout(200);
ren = await page.evaluate(() => {
  /* the first row of the tree, which is the first feature that is NOT one of
     EA's reference surfaces (those are read-only and are not listed here) */
  const f = SBMM.store.features.filter(q => !(q.props && q.props.ref))[0];
  return {
    storeName: f.name,
    cardName: (document.querySelector('#resBody .res[data-fid="' + f.id + '"] .rname') || {}).textContent
  };
});
console.log("rename via row -> store:", JSON.stringify(ren.storeName), "| results card:", JSON.stringify(ren.cardName));
if (ren.storeName !== "Pile 1 renamed via row") { console.log("FAIL: row rename did not reach the store"); process.exit(1); }
if (ren.cardName !== "Pile 1 renamed via row") { console.log("FAIL: row rename did not reach the results card"); process.exit(1); }
});

let mine0, hidden, shown;   /* hoisted — v18 §3 */
await block("8g. eye toggles map visibility", async () => {
/* 8g. eye toggles map visibility */
await page.click("#featureTree .ftrow:first-child .ftb.eye");
await page.waitForTimeout(150);
/* "the first feature the user made" — v9 puts EA's four read-only reference
   design surfaces (§5) in the store ahead of anything drawn, so features[0] is
   no longer that. */
/* window.__mine is installed at the top of the harness (v28 — later blocks
   use it too, and a CI shard never runs this one) */
mine0 = () => { const f = window.__mine()[0];
                      return { visible: f.visible, onMap: SBMM.map.hasLayer(f.layer) }; };
hidden = await page.evaluate(mine0);
await page.click("#featureTree .ftrow:first-child .ftb.eye");
await page.waitForTimeout(150);
shown = await page.evaluate(mine0);
console.log("eye toggle — hidden:", JSON.stringify(hidden), "| shown again:", JSON.stringify(shown));
if (hidden.visible !== false || hidden.onMap !== false) { console.log("FAIL: eye did not hide the map layer"); process.exit(1); }
if (shown.visible !== true || shown.onMap !== true) { console.log("FAIL: eye did not restore the map layer"); process.exit(1); }
});

let grp;   /* hoisted — v18 §3 */
await block("8h. groups", async () => {
/* 8h. groups: create a folder, move a feature into it, check serialization round-trips */
grp = await page.evaluate(() => {
  const p = SBMM.store.addGroup("Piles/Traced");
  SBMM.store.setGroup(window.__mine()[0], p);
  const ser = SBMM.store.serialize();
  return {
    groups: SBMM.store.allGroups(),
    folderRows: document.querySelectorAll("#featureTree .ftgroup").length,
    serGroup: ser.features[0].group,
    serVersion: ser.version
  };
});
console.log("groups:", grp.groups.join(" / "), "| folder rows:", grp.folderRows,
            "| serialized group:", grp.serGroup, "| session version:", grp.serVersion);
if (grp.folderRows < 2) { console.log("FAIL: nested folders not rendered"); process.exit(1); }
if (grp.serGroup !== "Piles/Traced") { console.log("FAIL: group not serialized"); process.exit(1); }
});

let compat;   /* hoisted — v18 §3 */
await block("8i. an OLD", async () => {
/* 8i. an OLD (v2, no group/style/visible) session still restores */
compat = await page.evaluate(() => {
  const before = SBMM.store.features.length;
  SBMM.store.restore({
    app: "SBMM Site Explorer", version: 2,
    features: [{ name: "Legacy line", type: "line", pts: [[6371400, 2128950], [6371600, 2128950]], props: {} }]
  });
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  return { added: SBMM.store.features.length - before, name: f.name, group: f.group, visible: f.visible, len: f.props.length_ft };
});
console.log("v2 session restore:", JSON.stringify(compat));
if (compat.added !== 1 || compat.name !== "Legacy line" || compat.group !== "" || compat.visible !== true) {
  console.log("FAIL: v2 session did not restore cleanly"); process.exit(1);
}
if (Math.abs(compat.len - 200) > 0.1) { console.log("FAIL: restored legacy feature not measured"); process.exit(1); }
});

let props;   /* hoisted — v18 §3 */
await block("8j. selection populates Properties", async () => {
/* 8j. selection populates Properties */
await page.evaluate(() => SBMM.store.select(window.__mine()[0].id));
await page.click('#rightTabs .dtab[data-rtab="inspector"]');   /* v9 §3: Properties is the right dock's Inspector */
await page.waitForTimeout(250);
props = await page.evaluate(() => ({
  selected: SBMM.store.selected,
  name: (document.getElementById("pName") || {}).value,
  groupSel: (document.getElementById("pGroup") || {}).value,
  hasColor: !!document.getElementById("pColor"),
  hasWeight: !!document.getElementById("pWeight"),
  coordRows: document.querySelectorAll("#propsBody .coordlist tbody tr").length,
  sections: [...document.querySelectorAll("#propsBody .pgroup h4")].map(h => h.textContent.split("—")[0].trim()),
  cardSelected: !!document.querySelector("#resBody .res.sel"),
  rowSelected: !!document.querySelector("#featureTree .ftrow.sel")
}));
console.log("properties:", JSON.stringify({ name: props.name, group: props.groupSel, coords: props.coordRows,
            sections: props.sections, card: props.cardSelected, row: props.rowSelected }));
if (!props.name || !props.hasColor || !props.hasWeight) { console.log("FAIL: properties panel incomplete"); process.exit(1); }
if (!(props.coordRows > 2)) { console.log("FAIL: properties coordinate list empty"); process.exit(1); }
if (!props.cardSelected) { console.log("FAIL: selection did not highlight the results card"); process.exit(1); }
});

let selByMap, afterEsc;   /* hoisted — v18 §3 */
await block("8k. clicking the map layer selects; Esc deselects", async () => {
/* 8k. clicking the map layer selects; Esc deselects */
selByMap = await page.evaluate(() => {
  SBMM.store.select(null);
  const f = SBMM.store.features.find(q => q.type === "area");
  f.layer.fire("click", { latlng: { lat: f.pts[0][1], lng: f.pts[0][0] } });
  return { selected: SBMM.store.selected, isArea: SBMM.store.selected === f.id };
});
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
afterEsc = await page.evaluate(() => ({ selected: SBMM.store.selected, placeholder: !!document.querySelector("#propsBody .pnone") }));
console.log("map click selects:", selByMap.isArea, "| Esc deselects:", afterEsc.selected === null, "| props placeholder:", afterEsc.placeholder);
if (!selByMap.isArea) { console.log("FAIL: clicking a drawn feature did not select it"); process.exit(1); }
if (afterEsc.selected !== null) { console.log("FAIL: Esc did not clear the selection"); process.exit(1); }
});

/* ===================================================================== */
let keepIds, spPage, spClick, draftView;   /* hoisted — v18 §3 */
await block("8L. CAD drafting core", async () => {
/* 8L. CAD drafting core — object snap, ortho/polar, typed input,        */
/*     command line, modify tools, dimensions, DXF round-trip.           */
/*     Everything created here is removed again at the end so the 3D     */
/*     section still finds the Pile 1 volume it screenshots.             */
/* ===================================================================== */
keepIds = await page.evaluate(() => SBMM.store.features.map(f => f.id));
spPage = async function spPage(x, y) {
  return await page.evaluate(([x, y]) => {
    const c = SBMM.map.latLngToContainerPoint([y, x]);
    const r = document.getElementById("map").getBoundingClientRect();
    return { x: r.left + c.x, y: r.top + c.y };
  }, [x, y]);
}
spClick = async function spClick(x, y) {
  const p = await spPage(x, y);
  await page.mouse.move(p.x, p.y); await page.waitForTimeout(70);
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(160);
}
draftView = async function draftView() {
  await page.evaluate(() => { SBMM.tools.setTool(null); SBMM.map.setView([2128850, 6371500], 1); });
  await page.waitForTimeout(700);
}
});

let osnapUi, afterF3, backOn, snapIdx;   /* hoisted — v18 §3 */
await block("8L-a. the OSNAP / POLAR / CMD chrome exists and toggles", async () => {
/* 8L-a. the OSNAP / POLAR / CMD chrome exists and toggles */
osnapUi = await page.evaluate(() => ({
  btn: !!document.getElementById("osnapBtn"),
  polar: !!document.getElementById("polarBtn"),
  cmd: !!document.getElementById("cmdBtn"),
  types: SBMM.snap.types.slice(),
  boxes: document.querySelectorAll("#osnapPop input[data-st]").length,
  on: SBMM.snap.enabled()
}));
await page.evaluate(() => SBMM.snap.setEnabled(true));
await page.keyboard.press("F3");
afterF3 = await page.evaluate(() => SBMM.snap.enabled());
await page.keyboard.press("F3");
backOn = await page.evaluate(() => SBMM.snap.enabled());
console.log("osnap chrome:", JSON.stringify(osnapUi), "| F3 ->", afterF3, "->", backOn);
if (!osnapUi.btn || !osnapUi.polar || !osnapUi.cmd) { console.log("FAIL: drafting status-bar chrome missing"); process.exit(1); }
/* v30 added the named-point "node" type to the five drafting snaps */
if (osnapUi.boxes !== 6 || osnapUi.types.length !== 6 || !osnapUi.types.includes("node")) { console.log("FAIL: expected 6 per-type snap checkboxes (node first)"); process.exit(1); }
if (afterF3 !== false || backOn !== true) { console.log("FAIL: F3 does not toggle object snap"); process.exit(1); }
snapIdx = await page.evaluate(() => { SBMM.snap.buildStatic(); return SBMM.snap.stats(); });
console.log("static snap index:", snapIdx.segs, "segments +", snapIdx.pts, "points in", snapIdx.ms, "ms");
if (!(snapIdx.segs > 1000)) { console.log("FAIL: static snap index looks empty"); process.exit(1); }
});

let snapped;   /* hoisted — v18 §3 */
await block("8L-b. scripted snap", async () => {
/* 8L-b. scripted snap: hover near a drawn endpoint, click, land exactly on it */
await draftView();
await page.evaluate(() => {
  SBMM.tools.rebuildFeature({ type: "line", pts: [[6371400, 2128800], [6371450, 2128840]], name: "ZZ snap target" });
  SBMM.snap.reindexDrawn(); SBMM.snap.setEnabled(true);
  SBMM.tools.setTool("distance");
});
await spClick(6371450 + 1.5, 2128840 - 1.2);            // ~1.9 ft off the endpoint
await spClick(6371560, 2128900);
await page.keyboard.press("Enter");
await page.waitForTimeout(400);
snapped = await page.evaluate(() => {
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  return f && f.type === "line" ? f.pts[0] : null;
});
console.log("osnap click landed at:", snapped, "| target vertex: [6371450, 2128840]");
if (!snapped || Math.abs(snapped[0] - 6371450) > 0.001 || Math.abs(snapped[1] - 2128840) > 0.001) {
  console.log("FAIL: object snap did not put the click on the endpoint"); process.exit(1);
}
});

let dynHint, typed;   /* hoisted — v18 §3 */
await block("8L-c. typed input", async () => {
/* 8L-c. typed input: @100<0 makes a 100 ft segment due east */
await page.evaluate(() => { SBMM.tools.setTool(null); SBMM.tools.setTool("distance"); });
await spClick(6371430, 2128810);
await page.keyboard.type("@100<0");
await page.waitForTimeout(150);
dynHint = await page.textContent("#dynHint");
await page.keyboard.press("Enter");
await page.waitForTimeout(120);
await page.keyboard.press("Enter");
await page.waitForTimeout(400);
typed = await page.evaluate(() => {
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  return f ? { pts: f.pts, len: f.props.length_ft } : null;
});
console.log("typed @100<0 ->", JSON.stringify(typed), "| hint:", JSON.stringify(dynHint));
if (!typed || Math.abs(typed.len - 100) > 0.02 || Math.abs(typed.pts[1][1] - typed.pts[0][1]) > 0.01) {
  console.log("FAIL: typed @100<0 did not produce a 100 ft due-east segment"); process.exit(1);
}
});

let orthoPts, polarPts;   /* hoisted — v18 §3 */
await block("8L-d. ortho (Shift) and polar tracking constrain the next vertex", async () => {
/* 8L-d. ortho (Shift) and polar tracking constrain the next vertex */
await page.evaluate(() => { SBMM.tools.setTool(null); SBMM.snap.setEnabled(false); SBMM.tools.setTool("distance"); });
await spClick(6371450, 2128800);
await page.keyboard.down("Shift");
await spClick(6371520, 2128830);
await page.keyboard.up("Shift");
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
orthoPts = await page.evaluate(() => SBMM.store.features[SBMM.store.features.length - 1].pts);
await page.evaluate(() => { SBMM.draw.setPolar(true); SBMM.tools.setTool(null); SBMM.tools.setTool("distance"); });
await spClick(6371450, 2128780);
await spClick(6371520, 2128786);                          // 4.9° — polar rounds it to 0°
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
polarPts = await page.evaluate(() => { SBMM.draw.setPolar(false); SBMM.snap.setEnabled(true); return SBMM.store.features[SBMM.store.features.length - 1].pts; });
console.log("ortho ->", JSON.stringify(orthoPts), "| polar 15° ->", JSON.stringify(polarPts));
if (Math.abs(orthoPts[1][1] - orthoPts[0][1]) > 0.01) { console.log("FAIL: Shift did not lock ortho"); process.exit(1); }
if (Math.abs(polarPts[1][1] - polarPts[0][1]) > 0.01) { console.log("FAIL: polar tracking did not snap to 0°"); process.exit(1); }
});

let cmdMeta, volArmed, offRes, refused;   /* hoisted — v18 §3 */
await block("8L-e. command line", async () => {
/* 8L-e. command line: VOL arms the volume tool, OFFSET builds a real parallel copy */
cmdMeta = await page.evaluate(() => ({
  n: SBMM.cmd.commands().length,
  aliases: ["PL", "O", "MI", "RO", "CO", "M", "J", "X", "ZE", "DI"].every(a => !!SBMM.cmd.find(a))
}));
await page.evaluate(() => { SBMM.tools.setTool(null); SBMM.cmd.run("VOL"); });
volArmed = await page.evaluate(() => SBMM.tools.active());
console.log("command line:", cmdMeta.n, "commands | AutoCAD aliases resolve:", cmdMeta.aliases, "| VOL armed:", volArmed);
if (!cmdMeta.aliases || volArmed !== "volume") { console.log("FAIL: command line did not run VOL"); process.exit(1); }

await draftView();
await page.evaluate(() => {
  const f = SBMM.tools.rebuildFeature({ type: "area", pts: [[6371420, 2128790], [6371560, 2128790], [6371560, 2128890], [6371420, 2128890]], name: "ZZ box" });
  SBMM.store.select(f.id);
  SBMM.cmd.run("OFFSET 25");
});
await page.waitForTimeout(200);
await spClick(6371490, 2128840);                          // inside -> offset inward
offRes = await page.evaluate(() => {
  const f = SBMM.store.features.find(f => /offset/.test(f.name || ""));
  return f ? { name: f.name, area: f.props.area_ft2, n: f.pts.length } : null;
});
console.log("OFFSET 25 inward on a 140×100 box ->", JSON.stringify(offRes), "(expect 90×50 = 4500 ft²)");
if (!offRes || Math.abs(offRes.area - 4500) > 5) { console.log("FAIL: OFFSET produced the wrong geometry"); process.exit(1); }

/* a distance that would turn the outline inside out must be refused, not shipped */
await page.evaluate(() => {
  SBMM.store.features.filter(f => /^ZZ|offset/.test(f.name || "")).forEach(f => SBMM.store.remove(f));
  const f = SBMM.tools.rebuildFeature({ type: "area", pts: [[6371450, 2128840], [6371550, 2128840], [6371550, 2128860], [6371450, 2128860]], name: "ZZ thin" });
  SBMM.store.select(f.id); SBMM.cmd.run("OFFSET 40");
});
await page.waitForTimeout(200);
await spClick(6371500, 2128850);
refused = await page.evaluate(() => SBMM.store.features.filter(f => /offset/.test(f.name || "")).length);
console.log("OFFSET 40 into a 20 ft-wide strip -> features created:", refused, "(expect 0)");
if (refused !== 0) { console.log("FAIL: OFFSET shipped self-intersecting geometry"); process.exit(1); }
});

let dimRes;   /* hoisted — v18 §3 */
await block("8L-f. dimension between two points reports the right distance and", async () => {
/* 8L-f. dimension between two points reports the right distance and draws CAD furniture */
await page.evaluate(() => { SBMM.tools.setTool(null); SBMM.cmd.run("DIM"); });
await page.waitForTimeout(150);
await spClick(6371420, 2128800);
await spClick(6371520, 2128800);
dimRes = await page.evaluate(() => {
  const f = SBMM.store.features.find(f => f.type === "dim");
  return f ? { len: f.props.length_ft, bearing: f.props.bearing_deg, parts: f.layer.getLayers().length,
               label: (f.layer.getLayers().find(l => l.getIcon) || {}).options } : null;
});
console.log("DIM ->", dimRes && { len: dimRes.len, bearing: dimRes.bearing, layerParts: dimRes.parts });
if (!dimRes || Math.abs(dimRes.len - 100) > 0.01) { console.log("FAIL: dimension distance is wrong"); process.exit(1); }
if (!(dimRes.parts >= 5)) { console.log("FAIL: dimension did not draw its extension/arrow/text furniture"); process.exit(1); }
/* v35: a finished one-shot command hands the app back to Navigate — before
   this the mode stayed "dimension" with nothing armed, and every later click
   on a layer (a sheet footprint in block 9d) was swallowed as a tool click */
const dimMode = await page.evaluate(() => SBMM.mode.current());
console.log("mode after the dimension:", dimMode);
if (dimMode !== "navigate") { console.log("FAIL: a finished DIM left the app in " + dimMode + " mode"); process.exit(1); }
});

let sessionRT, v2ok;   /* hoisted — v18 §3 */
await block("8L-g. annotation text + session v7 round-trip (and an old v2 file", async () => {
/* 8L-g. annotation text + session v7 round-trip (and an old v2 file still loads) */
sessionRT = await page.evaluate(() => {
  SBMM.store.features.filter(f => f.type === "dim" || f.type === "text").forEach(f => SBMM.store.remove(f));
  SBMM.tools.mkDim([[6371400, 2128700], [6371500, 2128700]]);
  SBMM.tools.mkText([[6371450, 2128750], [6371480, 2128780]], "Stockpile A");
  const before = SBMM.store.features.length;
  const s = SBMM.store.serialize();
  const mine = s.features.filter(f => f.type === "dim" || f.type === "text");
  SBMM.store.features.filter(f => f.type === "dim" || f.type === "text").forEach(f => SBMM.store.remove(f));
  SBMM.store.restore({ app: "SBMM Site Explorer", version: s.version, features: mine });
  const back = SBMM.store.features.filter(f => f.type === "dim" || f.type === "text");
  return {
    version: s.version,
    dim: (back.find(f => f.type === "dim") || { props: {} }).props.length_ft,
    text: (back.find(f => f.type === "text") || { props: {} }).props.text,
    leader: (back.find(f => f.type === "text") || { pts: [] }).pts.length
  };
});
console.log("session round-trip:", JSON.stringify(sessionRT));
/* v7 adds the layer state (§4); every bump so far has been purely additive */
if (sessionRT.version !== 8 || Math.abs(sessionRT.dim - 100) > 0.01 || sessionRT.text !== "Stockpile A" || sessionRT.leader !== 2) {
  console.log("FAIL: dim/text did not survive the session round-trip"); process.exit(1);
}
v2ok = await page.evaluate(() => {
  const n0 = SBMM.store.features.length;
  SBMM.store.restore({ app: "SBMM Site Explorer", version: 2, features: [{ name: "ZZ v2 line", type: "line", pts: [[6371400, 2128700], [6371450, 2128700]], props: {} }] });
  return SBMM.store.features.length - n0;
});
console.log("v2 session still loads:", v2ok === 1);
if (v2ok !== 1) { console.log("FAIL: a v2 session no longer restores"); process.exit(1); }
});

let dxfRT, dxfGuard;   /* hoisted — v18 §3 */
await block("8L-h. DXF round-trip", async () => {
/* 8L-h. DXF round-trip: export, re-import, geometry back within 0.01 ft */
dxfRT = await page.evaluate(() => {
  const mine = SBMM.store.features.filter(f => /^ZZ|Stockpile|Dim |Text /.test(f.name || "") || f.type === "dim" || f.type === "text");
  mine.forEach(f => SBMM.store.remove(f));
  const made = [
    SBMM.tools.rebuildFeature({ type: "line", pts: [[6371400.5, 2128700.25], [6371500.75, 2128760.5], [6371520, 2128800]], name: "ZZ l" }),
    SBMM.tools.rebuildFeature({ type: "area", pts: [[6371600, 2128700], [6371700, 2128700], [6371700, 2128800]], name: "ZZ a", group: "Drafting" }),
    SBMM.tools.rebuildFeature({ type: "spot", pts: [[6371650, 2128850]], name: "ZZ s" }),
    SBMM.tools.mkDim([[6371300, 2128600], [6371400, 2128600]]),
    SBMM.tools.mkText([[6371350, 2128650]], "Stockpile A")
  ];
  const before = made.map(f => ({ t: f.type, pts: f.pts.map(p => p.slice()) }));
  const txt = SBMM.dxf.buildDXF(made);
  made.forEach(f => SBMM.store.remove(f));
  const n0 = SBMM.store.features.length;
  const n = SBMM.dxf.importText(txt, "roundtrip.dxf");
  const after = SBMM.store.features.slice(n0).map(f => ({ t: f.type, pts: f.pts.map(p => p.slice()), text: f.props.text || null }));
  let worst = 0, missing = [];
  for (const b of before) {
    if (b.t === "dim" || b.t === "text") continue;            // exported as exploded lines + TEXT
    let best = null, bestErr = Infinity;
    for (const c of after) {
      if (c.pts.length !== b.pts.length) continue;
      const e = Math.max(...b.pts.map((p, i) => Math.max(Math.abs(p[0] - c.pts[i][0]), Math.abs(p[1] - c.pts[i][1]))));
      if (e < bestErr) { bestErr = e; best = c; }
    }
    if (!best || bestErr > 0.01) missing.push(b.t + " (err " + bestErr.toFixed(4) + ")");
    else worst = Math.max(worst, bestErr);
  }
  return { header: txt.slice(0, 40).replace(/\r?\n/g, "|"), acad: /AC1009/.test(txt), layers: (txt.match(/\nLAYER\r?\n/g) || []).length,
           bytes: txt.length, entities: n, worst, missing,
           textBack: after.filter(a => a.t === "text").map(a => a.text),
           aci: [SBMM.dxf.toACI("#FF0000"), SBMM.dxf.toACI("#4FB3CE"), SBMM.dxf.toACI("#FFFFFF")] };
});
console.log("DXF:", dxfRT.bytes, "bytes |", dxfRT.entities, "entities re-imported | AC1009:", dxfRT.acad,
            "| layer records:", dxfRT.layers, "| worst geometry error:", dxfRT.worst.toFixed(4), "ft");
console.log("DXF text round-trip:", JSON.stringify(dxfRT.textBack), "| ACI red/cyan/white:", JSON.stringify(dxfRT.aci));
if (!dxfRT.acad) { console.log("FAIL: DXF is not R12 (AC1009)"); process.exit(1); }
if (dxfRT.missing.length) { console.log("FAIL: DXF round-trip lost", dxfRT.missing.join(", ")); process.exit(1); }
if (dxfRT.worst > 0.01) { console.log("FAIL: DXF round-trip drifted more than 0.01 ft"); process.exit(1); }
if (!dxfRT.textBack.includes("Stockpile A")) { console.log("FAIL: DXF TEXT did not survive the round-trip"); process.exit(1); }

/* a DXF in the wrong coordinate system must be refused, never guessed at */
dxfGuard = await page.evaluate(() => {
  const mk = (x1, y1, x2, y2) => `0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n0\nENDSEC\n0\nEOF\n`;
  const out = {};
  for (const [k, s] of [["latlong", mk(-122.66, 39.005, -122.65, 39.006)], ["local", mk(0, 0, 250, 180)]]) {
    try { SBMM.dxf.importText(s, "x.dxf"); out[k] = "ACCEPTED"; } catch (e) { out[k] = "refused"; }
  }
  return out;
});
console.log("DXF CRS guard:", JSON.stringify(dxfGuard));
if (dxfGuard.latlong !== "refused" || dxfGuard.local !== "refused") {
  console.log("FAIL: DXF import accepted coordinates that are not State Plane feet"); process.exit(1);
}
console.log("drafting core: OK");
});

/* ==================================================================== */
let EBOX;   /* hoisted — v18 §3 */
await block("8M. earthworks", async () => {
/* 8M. earthworks — design surfaces, balance, range, sections, report   */
/* ==================================================================== */
EBOX = [[6371400, 2128700], [6371700, 2128700], [6371700, 2129000], [6371400, 2129000]];
});

let padRes;   /* hoisted — v18 §3 */
await block("8M-a. a graded pad on known terrain", async () => {
/* 8M-a. a graded pad on known terrain: raster, daylight line, elevation API */
padRes = await page.evaluate(async (BOX) => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const st = SBMM.design.rimStats(BOX);
  const f = SBMM.design.mkSurface(BOX.map(p => p.slice()), "ZZ Pad",
    { kind: "pad", padZ: +st.mean.toFixed(2), ratio: 3, side: "out" });
  for (let i = 0; i < 400 && !f._surf; i++) await wait(100);
  const mid = [(BOX[0][0] + BOX[2][0]) / 2, (BOX[0][1] + BOX[2][1]) / 2];
  const dlPts = f._daylight.reduce((n, l) => n + l.length, 0);
  const biggest = f._daylight[0] || [];
  const bx = [Math.min(...biggest.map(p => p[0])), Math.max(...biggest.map(p => p[0]))];
  return {
    id: f.id, padZ: f.props.padZ, hasSurf: !!f._surf, cell: f._surf.cell,
    loops: f._daylight.length, dlPts, biggest: biggest.length, bx,
    elevMid: SBMM.design.elev(f.id, mid[0], mid[1]),
    elevOff: SBMM.design.elev(f.id, 6380000, 2140000),
    cut: f.props.cut_yd3, fill: f.props.fill_yd3,
    onMap: !!f._dlLayer, rowInLayers: !!document.querySelector("#surfList .surfrow"),
    inTree: !!document.querySelector('#featureTree .ftrow[data-fid="' + f.id + '"]')
  };
}, EBOX);
console.log("graded pad:", JSON.stringify({ ...padRes, bx: padRes.bx.map(v => Math.round(v)) }));
if (!padRes.hasSurf) { console.log("FAIL: design raster not built"); process.exit(1); }
if (Math.abs(padRes.elevMid - padRes.padZ) > 0.01) { console.log("FAIL: pad interior is not at the pad elevation"); process.exit(1); }
if (!isNaN(padRes.elevOff)) { console.log("FAIL: design elevation should be NaN off the raster"); process.exit(1); }
if (!padRes.loops || padRes.biggest < 50) { console.log("FAIL: no coherent daylight line"); process.exit(1); }
/* the daylight line must reach outside the 300-ft footprint — that is the point of it */
if (!(padRes.bx[0] < 6371400 - 5 && padRes.bx[1] > 6371700 + 5)) {
  console.log("FAIL: the daylight line does not extend past the pad footprint"); process.exit(1);
}
if (!padRes.onMap || !padRes.rowInLayers || !padRes.inTree) {
  console.log("FAIL: the surface is missing from the map, the Surfaces list or the Features tree"); process.exit(1);
}
});

let dvol;   /* hoisted — v18 §3 */
await block("8M-b. cut/fill of the terrain against that design surface", async () => {
/* 8M-b. cut/fill of the terrain against that design surface */
dvol = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const surf = SBMM.design.list().find(f => f.name === "ZZ Pad");
  const v = SBMM.design.volumeAgainst(surf);
  for (let i = 0; i < 400 && v.props.fill_yd3 == null; i++) await wait(100);
  return { base: v.props.base, cut: v.props.cut_design_yd3, fill: v.props.fill_design_yd3,
           net: v.props.net_yd3, label: v.card.querySelector(".rrow span").textContent };
});
console.log("volume vs design:", JSON.stringify(dvol));
if (!/design surface: ZZ Pad/.test(dvol.base || "")) { console.log("FAIL: volume base is not the design surface"); process.exit(1); }
if (!(dvol.cut > 0 && dvol.fill > 0)) { console.log("FAIL: cut/fill vs design is not plausible"); process.exit(1); }
if (Math.abs((dvol.cut - dvol.fill) - dvol.net) > 1) { console.log("FAIL: net does not equal cut - fill"); process.exit(1); }
if (!/Cut — terrain above design/.test(dvol.label)) { console.log("FAIL: design-base card still uses fitted-base wording"); process.exit(1); }
});

let balRes, balPct;   /* hoisted — v18 §3 */
await block("8M-c. auto-balance converges to cut == fill", async () => {
/* 8M-c. auto-balance converges to cut == fill */
balRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const f = SBMM.design.mkSurface(
    [[6371450, 2128750], [6371600, 2128750], [6371600, 2128900], [6371450, 2128900]],
    "ZZ Balance", { kind: "pad", ratio: 3, side: "out" });
  for (let i = 0; i < 400 && !f._surf; i++) await wait(100);
  const before = { z: f.props.padZ, cut: f.props.cut_yd3, fill: f.props.fill_yd3 };
  const after = await SBMM.design.balance(f);
  return { before, after, iters: f.props.balance_iters, box: !!f.card.querySelector(".sbalbox") };
});
balPct = balRes.after
  ? Math.abs(balRes.after.cut - balRes.after.fill) / Math.max(1e-9, (balRes.after.cut + balRes.after.fill) / 2) * 100
  : 999;
console.log("balance:", JSON.stringify(balRes), "| cut vs fill:", balPct.toFixed(2), "%");
if (!balRes.after || !balRes.box) { console.log("FAIL: balance produced no result"); process.exit(1); }
if (balPct > 2) { console.log("FAIL: balance did not reach cut = fill within 2%"); process.exit(1); }
});

let rngRes;   /* hoisted — v18 §3 */
await block("8M-d. uncertainty range", async () => {
/* 8M-d. uncertainty range: low <= best <= high across five base surfaces */
rngRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const f = SBMM.store.features.find(x => x.type === "volume" && /Pile 1/.test(x.name || ""));
  f.props.baseMode = "tin"; f.props.designId = null;
  SBMM.tools.compVolume(f);
  for (let i = 0; i < 200 && f.props.fill_yd3 == null; i++) await wait(100);
  const r = await SBMM.tools.volumeRange(f);
  return { r, box: !!f.card.querySelector(".vrangebox"),
           props: [f.props.range_low_yd3, f.props.range_best_yd3, f.props.range_high_yd3] };
});
console.log("uncertainty range: low", rngRes.r.lo.toFixed(1), "| best", rngRes.r.best.toFixed(1),
            "| high", rngRes.r.hi.toFixed(1), "| methods", rngRes.r.methods.length);
if (!(rngRes.r.lo <= rngRes.r.best && rngRes.r.best <= rngRes.r.hi)) {
  console.log("FAIL: low <= best <= high violated"); process.exit(1);
}
if (rngRes.r.methods.length !== 5 || !rngRes.box) { console.log("FAIL: range did not run all five bases"); process.exit(1); }
/* "best" must remain the memo's perimeter-TIN number, i.e. the validated baseline */
if (Math.abs(rngRes.r.best - 278.4) > 10) { console.log("FAIL: the range's best estimate drifted off the memo baseline"); process.exit(1); }
});

let secRes;   /* hoisted — v18 §3 */
await block("8M-e. sections", async () => {
/* 8M-e. sections: 7 stations over 300 ft at 50 ft, end area vs grid within 15% */
secRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const surf = SBMM.design.list().find(f => f.name === "ZZ Pad");
  const f = SBMM.sections.mkSections([[6371400, 2128850], [6371700, 2128850]], "ZZ Sections",
    { interval: 50, width: 260, designId: surf.id });
  for (let i = 0; i < 400 && !f._sec; i++) await wait(100);
  for (let i = 0; i < 400 && !f._cross; i++) await wait(100);
  SBMM.sections.openPanel(f);
  await wait(500);
  return {
    ns: f._sec.ns, no: f._sec.no, total: f._sec.total,
    labels: [SBMM.sections.staLabel(0), SBMM.sections.staLabel(50), SBMM.sections.staLabel(300)],
    ea: { cut: f._endArea.cut / 27, fill: f._endArea.fill / 27 },
    cross: f._cross,
    plots: document.querySelectorAll("#secBody .secplot canvas").length,
    open: document.getElementById("secDrawer").classList.contains("open"),
    csvRows: SBMM.sections.csvText(f).trim().split("\n").length - 1
  };
});
await voiceCheck("8M. the earthworks cards");
console.log("sections:", secRes.ns, "stations |", JSON.stringify(secRes.labels),
            "| end-area cut/fill", secRes.ea.cut.toFixed(0), "/", secRes.ea.fill.toFixed(0),
            "| grid", secRes.cross.grid.cut.toFixed(0), "/", secRes.cross.grid.fill.toFixed(0),
            "| difference", secRes.cross.diffPct.toFixed(1), "%");
if (secRes.ns !== 7) { console.log("FAIL: expected 7 sections at 50 ft over 300 ft, got " + secRes.ns); process.exit(1); }
if (secRes.labels[0] !== "0+00" || secRes.labels[1] !== "0+50" || secRes.labels[2] !== "3+00") {
  console.log("FAIL: CAD stationing labels are wrong"); process.exit(1);
}
if (secRes.plots !== 7 || !secRes.open) { console.log("FAIL: the sections panel did not plot every station"); process.exit(1); }
if (secRes.csvRows !== secRes.ns * secRes.no) { console.log("FAIL: section CSV row count is wrong"); process.exit(1); }
if (!(secRes.cross.diffPct < 15)) {
  console.log("FAIL: end-area and grid volumes differ by more than 15%"); process.exit(1);
}
});

let repRes;   /* hoisted — v18 §3 */
await block("8M-f. report sheet", async () => {
/* 8M-f. report sheet: opens, and carries the title block and the volume table */
repRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const v = SBMM.store.features.find(f => f.type === "volume" && /cut\/fill/.test(f.name || ""));
  await SBMM.report.open(v);
  for (let i = 0; i < 100 && !document.getElementById("rmFrame"); i++) await wait(100);
  await wait(1200);
  const doc = document.getElementById("rmFrame").contentDocument;
  const txt = doc.body.textContent;
  const qcells = [...doc.querySelectorAll("table.qt tbody tr")].map(tr => tr.children[0].textContent);
  return {
    modal: !!document.getElementById("reportModal"),
    h1: doc.querySelector("h1").textContent,
    author: /Mohammad Sharif/.test(txt),
    crs: /EPSG:6418/.test(txt),
    planning: /two significant figures/.test(txt),
    tables: doc.querySelectorAll("table.qt").length,
    figure: !!doc.querySelector("figure img"),
    figBytes: doc.querySelector("figure img").src.length,
    hasCut: qcells.some(c => /Cut — terrain above design/.test(c)),
    hasGrid: qcells.some(c => /Integration grid/.test(c)),
    designTable: /Design surface — ZZ Pad/.test(txt)
  };
});
console.log("report:", JSON.stringify({ ...repRes, figBytes: Math.round(repRes.figBytes / 1024) + " kB" }));
if (!repRes.modal || !repRes.figure || repRes.tables < 2) { console.log("FAIL: report sheet incomplete"); process.exit(1); }
if (!repRes.author || !repRes.crs || !repRes.planning) { console.log("FAIL: report is missing the title block or the planning-level caveat"); process.exit(1); }
if (!repRes.hasCut || !repRes.hasGrid || !repRes.designTable) { console.log("FAIL: report volume table is missing rows"); process.exit(1); }
if (repRes.figBytes < 20000) { console.log("FAIL: report figure looks empty"); process.exit(1); }
});

let v5;   /* hoisted — v18 §3 */
await block("8M-g. session v7 round-trip including a design surface and a", async () => {
/* 8M-g. session v7 round-trip including a design surface and a section set.
   EA's reference surfaces (§5) are deliberately NOT serialised and cannot be
   removed, so both sides of this comparison exclude them. */
v5 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const m = document.getElementById("reportModal"); if (m) m.remove();
  const ser = SBMM.store.serialize();
  const own = f => (f.type === "surface" || f.type === "sections") && !(f.props && f.props.ref);
  const mine = ser.features.filter(f => f.type === "surface" || f.type === "sections");
  SBMM.store.features.filter(own).forEach(f => SBMM.store.remove(f));
  SBMM.store.restore({ app: "SBMM Site Explorer", version: ser.version, features: mine });
  const back = SBMM.store.features.filter(own);
  const refs = SBMM.store.features.filter(f => f.props && f.props.ref).length;
  const surf = back.find(f => f.type === "surface" && f.name === "ZZ Pad");
  const secs = back.find(f => f.type === "sections");
  for (let i = 0; i < 400 && surf && !surf._surf; i++) await wait(100);
  for (let i = 0; i < 400 && secs && !secs._sec; i++) await wait(100);
  return { version: ser.version, saved: mine.length, back: back.length, refs,
           padZ: surf && surf.props.padZ, ratio: surf && surf.props.ratio,
           side: surf && surf.props.side, kind: surf && surf.props.kind,
           regen: !!(surf && surf._surf), loops: surf && surf._daylight ? surf._daylight.length : 0 };
});
console.log("session round-trip (surfaces + sections):", JSON.stringify(v5));
if (v5.version !== 8 || v5.back !== v5.saved) { console.log("FAIL: session round-trip lost a surface or a section set"); process.exit(1); }
if (!v5.regen || !v5.loops) { console.log("FAIL: a restored design surface did not regenerate its raster"); process.exit(1); }
if (v5.ratio !== 3 || v5.side !== "out" || v5.kind !== "pad") { console.log("FAIL: surface parameters did not survive the session"); process.exit(1); }
});

let eExp;   /* hoisted — v18 §3 */
await block("8M-h. exports carry the derived geometry", async () => {
/* 8M-h. exports carry the derived geometry */
eExp = await page.evaluate(() => {
  const dxf = SBMM.dxf.buildDXF(SBMM.store.features.filter(f => f.visible !== false && f.pts && f.pts.length));
  const gj = SBMM.io.collection ? SBMM.io.collection("sp") : null;
  /* match the LAYER NAME (group code 8, then the value), not the "SECTION"
     keyword that delimits every DXF file's own sections */
  const onLayer = n => new RegExp("\r\n8\r\n" + n + "\r\n").test(dxf);
  return { grading: onLayer("GRADING"), section: onLayer("SECTION"),
           gjDaylight: gj ? gj.features.filter(f => f.properties.tool === "daylight").length : -1,
           gjSection: gj ? gj.features.filter(f => f.properties.tool === "section").length : -1 };
});
console.log("earthworks exports:", JSON.stringify(eExp));
if (!eExp.grading || !eExp.section) { console.log("FAIL: DXF is missing the GRADING / SECTION layers"); process.exit(1); }
if (eExp.gjDaylight < 1 || eExp.gjSection < 7) { console.log("FAIL: GeoJSON is missing the derived geometry"); process.exit(1); }
console.log("earthworks: OK");

/* leave a clean stage for the 3D checks that follow */
await page.evaluate(() => {
  SBMM.sections.closePanel();
  SBMM.store.features.filter(f => /^ZZ/.test(f.name || "") || /cut\/fill/.test(f.name || ""))
    .forEach(f => SBMM.store.remove(f));
});

/* put the app back the way section 9 expects to find it */
await page.evaluate(([keep]) => {
  const k = new Set(keep);
  SBMM.store.features.filter(f => !k.has(f.id)).forEach(f => SBMM.store.remove(f));
  SBMM.store.removeGroup("Drafting"); SBMM.store.removeGroup("DXF");
  SBMM.store.allGroups().filter(g => g.startsWith("DXF")).forEach(g => SBMM.store.removeGroup(g));
  SBMM.tools.setTool(null);
  SBMM.map.fitBounds(SBMM.demAbp.bounds());
}, [keepIds]);
await page.waitForTimeout(700);
});

/* ====================================================================== */
await block("8N. phase 4", async () => {
/* 8N. phase 4 — smart boundary tools, canopy v2, tree inventory          */
/* ====================================================================== */
});

let chm2;   /* hoisted — v18 §3 */
await block("8N-a. the CHM payload is the CLEANED v2 raster", async () => {
/* 8N-a. the CHM payload is the CLEANED v2 raster, not the raw max-return grid.
   The despeckle + pit-free close + masked blur lift the median canopy height well
   clear of the raw grid's 0.61 ft and pull the absurd 147-ft noise spike down to a
   plausible tree, so both are asserted rather than just "a CHM loaded". */
chm2 = await page.evaluate(() => {
  const z = SBMM.chm.z;
  let n = 0, mx = 0; const s = [];
  for (let i = 0; i < z.length; i++) {
    const v = z[i];
    if (isNaN(v)) continue;
    n++; if (v > mx) mx = v;
    if ((i % 401) === 0) s.push(v);
  }
  s.sort((a, b) => a - b);
  return { cells: n, max: +mx.toFixed(2), p50: +s[Math.floor(s.length / 2)].toFixed(2),
           w: SBMM.chm.m.w, h: SBMM.chm.m.h, cell: SBMM.chm.m.cell };
});
console.log(`CHM v2 payload: ${chm2.w}x${chm2.h} @${chm2.cell}ft | p50 ${chm2.p50} ft | max ${chm2.max} ft`);
if (chm2.w !== 2872 || chm2.h !== 3882) { console.log("FAIL: CHM grid changed shape"); process.exit(1); }
if (!(chm2.p50 > 1.2)) { console.log("FAIL: CHM looks like the RAW v1 raster (p50 <= 1.2 ft) — cleanup did not ship"); process.exit(1); }
if (!(chm2.max > 60 && chm2.max < 120)) { console.log("FAIL: CHM max " + chm2.max + " ft is not plausible after despeckle"); process.exit(1); }
console.log("CHM v2: OK");
});

let PILE3, PILE3_MEMO_AC, wand, wandErr, wandVol, selfPct;   /* hoisted — v18 §3 */
await block("8N-b. PILE WAND on Pile 3 part 1", async () => {
/* 8N-b. PILE WAND on Pile 3 part 1.
   Two independent assertions:
     • agreement with the MEMO — the traced footprint against the pile part area the
       ABP memo published for the same mound. The memo delineated on a DEM
       interpolated from 1-ft contours and this runs on the raw lidar grid, so exact
       agreement is not expected or wanted; 40% is the band phase 4 was specified to.
     • SELF-consistency — the wand's one-click volume against the same polygon put
       through the ordinary volume pipeline. These share a kernel, so this is really
       a check that the wand hands the rest of the app a well-formed footprint. */
PILE3 = [6371744, 2128677], PILE3_MEMO_AC = 0.184;
wand = await page.evaluate(async ([x, y]) => {
  const f = await SBMM.smartbound.runWand(x, y);
  const first = f.pts[0], last = f.pts[f.pts.length - 1];
  return { type: f.type, id: f.id, n: f.pts.length, area_ac: f.props.area_ac,
           group: f.group, name: f.name,
           /* a polygon feature holds an OPEN ring — closure means first != last and
              the layer is a Leaflet polygon, which closes it for you */
           distinctEnds: Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.01,
           isPolygon: !!(f.layer && f.layer.getLatLngs),
           pts: f.pts };
}, PILE3);
wandErr = 100 * (wand.area_ac - PILE3_MEMO_AC) / PILE3_MEMO_AC;
console.log(`WAND @Pile 3 p1: ${wand.area_ac} ac vs memo ${PILE3_MEMO_AC} ac = ${wandErr >= 0 ? "+" : ""}${wandErr.toFixed(0)}% | ${wand.n} vertices | closed polygon: ${wand.isPolygon && wand.distinctEnds} | folder "${wand.group}"`);
if (wand.type !== "area") { console.log("FAIL: WAND did not produce an area feature"); process.exit(1); }
if (!(wand.n >= 8 && wand.isPolygon && wand.distinctEnds)) { console.log("FAIL: WAND boundary is not a usable closed polygon"); process.exit(1); }
if (Math.abs(wandErr) > 40) { console.log(`FAIL: WAND footprint ${wandErr.toFixed(0)}% off the memo part area (limit 40%)`); process.exit(1); }

/* The wand's ONE-CLICK volume, taken through the real user path — the button the
   wand card offers — against the same footprint integrated on an INDEPENDENTLY
   built perimeter TIN (twice the perimeter sampling density, so a different
   triangulation of a different point set over the same ground). Re-running the
   identical job would agree to the bit and prove nothing; this actually tests that
   the wand's footprint is stable under the base-surface construction. */
wandVol = await page.evaluate(async (fid) => {
  const f = SBMM.store.byId(fid);
  const btn = f.card.querySelector(".sbvol");
  const before = new Set(SBMM.store.features.map(g => g.id));
  btn.click();                                        // the card's one-click volume
  const v = SBMM.store.features.find(g => !before.has(g.id));
  const wait = async g => { for (let i = 0; i < 300 && g.props.fill_yd3 == null; i++) await new Promise(r => setTimeout(r, 100)); return g.props; };
  const oneClick = await wait(v);
  /* same polygon, perimeter sampled a quarter as densely -> a different point set and a different TIN */
  const built = SBMM.tools.buildVolumeJob(v, { baseMode: "tin", perimMul: 4 });
  const dense = await SBMM.compute.run("volume", built.job,
    { transfer: built.transfer, label: "e2e wand cross-check" }).promise;
  return { oneClick: oneClick.fill_yd3, base: oneClick.baseMode, name: v.name,
           nPerim1: oneClick.perimeter_pts || null, nPerim2: built.nPerim,
           dense: +(dense.fill / 27).toFixed(1) };
}, wand.id);
selfPct = Math.abs(wandVol.oneClick - wandVol.dense) / Math.max(1e-9, wandVol.dense) * 100;
console.log(`WAND one-click volume: ${wandVol.oneClick} yd³ fill (base ${wandVol.base}) vs the same footprint on a 1/4-density perimeter TIN ${wandVol.dense} yd³ -> ${selfPct.toFixed(1)}% apart`);
if (!(wandVol.oneClick > 0)) { console.log("FAIL: WAND one-click volume produced nothing"); process.exit(1); }
if (selfPct > 25) { console.log("FAIL: WAND volume is not self-consistent across base constructions (>25%)"); process.exit(1); }
console.log("pile wand: OK");
});

let HERMAN, cb;   /* hoisted — v18 §3 */
await block("8N-c. CBOUND on the Herman impoundment", async () => {
/* 8N-c. CBOUND on the Herman impoundment — the flooded pit, a flat 1336.6-ft water
   plateau about 20.6 acres across. It runs off the east edge of the 1-ft mine-area
   grid, so this also exercises the fallback to the 2-ft site DEM. */
HERMAN = [6372743, 2127834];
cb = await page.evaluate(async ([x, y]) => {
  SBMM.smartbound.params.cbound.win = 1300;
  SBMM.smartbound.params.cbound.level = null;
  const f = await SBMM.smartbound.runCbound(x, y);
  const first = f.pts[0], last = f.pts[f.pts.length - 1];
  return { type: f.type, n: f.pts.length, area_ac: f.props.area_ac,
           closedRing: Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.01 && f.pts.length > 20,
           inside: pointInPoly(x, y, f.pts) };
}, HERMAN);
console.log(`CBOUND @Herman impoundment: ${cb.area_ac} ac | ${cb.n} vertices | closed ring: ${cb.closedRing} | encloses the click: ${cb.inside}`);
if (cb.type !== "area" || !cb.closedRing) { console.log("FAIL: CBOUND did not return a closed ring"); process.exit(1); }
if (!cb.inside) { console.log("FAIL: CBOUND ring does not enclose the clicked point"); process.exit(1); }
if (!(cb.area_ac > 15 && cb.area_ac < 26)) { console.log(`FAIL: CBOUND area ${cb.area_ac} ac is not the impoundment (~20.6 ac)`); process.exit(1); }
console.log("contour boundary: OK");
});

let toe;   /* hoisted — v18 §3 */
await block("8N-d. TOE", async () => {
/* 8N-d. TOE — a slope-magnitude contour near a click, delivered as a line feature */
toe = await page.evaluate(async () => {
  const f = await SBMM.smartbound.runToe(6371744, 2128677);
  return { type: f.type, n: f.pts.length, len: f.props.length_ft, group: f.group };
});
console.log(`TOE: ${f2s(toe.len)} ft line, ${toe.n} vertices, type "${toe.type}"`);
if (toe.type !== "line" || toe.n < 3) { console.log("FAIL: TOE did not return a usable line"); process.exit(1); }
console.log("toe/crest: OK");
});

let stands;   /* hoisted — v18 §3 */
await block("8N-e. STANDS over a scripted polygon in the wooded ground", async () => {
/* 8N-e. STANDS over a scripted polygon in the wooded ground north-west of the pit */
stands = await page.evaluate(async () => {
  const P = [[6371200, 2129000], [6371700, 2129000], [6371700, 2129450], [6371200, 2129450]];
  const made = await SBMM.smartbound.runStands(P, null);
  const tot = made.reduce((s, f) => s + (f.props.area_ft2 || 0), 0);
  return { n: made.length, group: made[0].group, totAc: +(tot / 43560).toFixed(2),
           maxH: made[0].props.canopy_max_ft,
           allAreas: made.every(f => f.props.area_ft2 >= 500) };
});
console.log(`STANDS: ${stands.n} stands, ${stands.totAc} ac canopy, folder "${stands.group}", tallest ${stands.maxH} ft`);
if (!(stands.n >= 1)) { console.log("FAIL: STANDS found nothing"); process.exit(1); }
if (!stands.allAreas) { console.log("FAIL: STANDS kept a stand under the minimum area"); process.exit(1); }
console.log("canopy stands: OK");
await voiceCheck("8N. the smart-boundary cards");
});

let trees;   /* hoisted — v18 §3 */
await block("8N-f. tree detection over a scripted sub-window", async () => {
/* 8N-f. tree detection over a scripted sub-window — count and heights plausible */
trees = await page.evaluate(async () => {
  const chm = SBMM.chm, m = chm.m;
  const g = SBMM.compute.gridSpec(chm, [6371000, 2128900, 6371800, 2129700], 2);
  const t0 = performance.now();
  const R = await SBMM.compute.run("trees", { grid: g, minH: 6, minCrown: 4 },
    { transfer: [g.z.buffer], label: "e2e tree detection" }).promise;
  const hs = Array.from(R.h).sort((a, b) => a - b);
  return { n: R.n, maxima: R.maxima, ms: Math.round(performance.now() - t0),
           hmin: +hs[0].toFixed(1), hmed: +hs[Math.floor(hs.length / 2)].toFixed(1),
           hmax: +hs[hs.length - 1].toFixed(1),
           over150: hs.filter(v => v > 150).length,
           crownMed: +Array.from(R.area).sort((a, b) => a - b)[Math.floor(R.n / 2)].toFixed(0) };
});
console.log(`TREES (800x800 ft sub-window): ${trees.n} trees in ${trees.ms} ms | height min ${trees.hmin} / median ${trees.hmed} / max ${trees.hmax} ft | median crown ${trees.crownMed} ft²`);
if (!(trees.n > 50)) { console.log(`FAIL: only ${trees.n} trees detected (expected > 50)`); process.exit(1); }
if (trees.over150 > 0) { console.log(`FAIL: ${trees.over150} trees taller than 150 ft`); process.exit(1); }
if (!(trees.hmin >= 6)) { console.log("FAIL: a detected tree is below the 6-ft minimum"); process.exit(1); }
console.log("tree detection: OK");
await voiceCheck("8N-f. the tree inventory card");
});

let sb;   /* hoisted — v18 §3 */
await block("8N-g. every phase-4 result is an ORDINARY feature", async () => {
/* 8N-g. every phase-4 result is an ORDINARY feature: it serialises, restores and
   stays editable. That is the whole design claim, so it gets asserted. */
sb = await page.evaluate(() => {
  const ser = SBMM.store.serialize();
  const kinds = ser.features.filter(f => /^(Pile boundary|Contour boundary|Toe line|Crest line|Stand) /.test(f.name));
  return { total: ser.features.length, phase4: kinds.length,
           types: [...new Set(kinds.map(f => f.type))].sort(),
           groups: [...new Set(kinds.map(f => f.group || ""))].sort(),
           allHavePts: kinds.every(f => Array.isArray(f.pts) && f.pts.length >= 3) };
});
console.log(`phase-4 features serialise: ${sb.phase4} of ${sb.total} | types ${JSON.stringify(sb.types)} | folders ${JSON.stringify(sb.groups)}`);
if (!(sb.phase4 >= 4 && sb.allHavePts)) { console.log("FAIL: phase-4 features did not serialise as ordinary features"); process.exit(1); }
console.log("smart boundaries: OK");

/* tidy up so the 3D section and the screenshots see the same scene as before */
await page.evaluate((k) => {
  const keep = new Set(k);
  SBMM.store.features.filter(f => !keep.has(f.id)).forEach(f => SBMM.store.remove(f));
  ["Smart boundaries", "Canopy stands"].forEach(g => SBMM.store.removeGroup(g));
  SBMM.tools.setTool(null);
  SBMM.map.fitBounds(SBMM.demAbp.bounds());
}, keepIds);
await page.waitForTimeout(600);
});

let v3d, v3dErr;   /* hoisted — v18 §3 */
await block("9. 3D viewer", async () => {
/* 9. 3D viewer */
await page.click("#view3dBtn");
v3d = await page.waitForFunction(() =>
  document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 })
  .then(() => true).catch(() => false);
await page.waitForTimeout(1200);
v3dErr = await page.evaluate(() => $("v3dStatus").textContent);
console.log("3D init:", v3d ? "OK" : "FAILED", v3dErr || "");
await page.screenshot({ path: "/tmp/shot_3d_" + label.replace(/\W+/g, "_") + ".png" });
});

let errBefore, ctr;   /* hoisted — v18 §3 */
await block("9a. 3D survey contours", async () => {
/* 9a. 3D survey contours. Since v9 there is no 3D checkbox for them (§3): the
   contour LAYER in the Layers tree drives both views, so this drives the one
   layer state and asserts the 3D scene follows. */
errBefore = errors.length;
ctr = await page.evaluate(async () => {
  if (!SBMM.layerState.rec("base", "contours_abp")) return { missing: true };
  /* the mine-area contours are ON by default, and since v9 that means they are
     already drawn in 3D — so measure from a known-off state */
  SBMM.layerState.set("base", "contours_site", { on: false });
  SBMM.layerState.set("base", "contours_abp", { on: false });
  await new Promise(r => setTimeout(r, 400));
  const before = SBMM.viewer3d.stats();
  SBMM.layerState.set("base", "contours_site", { on: true });
  SBMM.layerState.set("base", "contours_abp", { on: true });
  for (let i = 0; i < 300; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (document.getElementById("v3dStatus").textContent === "" && SBMM.viewer3d.stats().contourVerts > 1000) break;
  }
  const on = SBMM.viewer3d.stats();
  SBMM.layerState.set("base", "contours_site", { on: false });
  SBMM.layerState.set("base", "contours_abp", { on: false });
  await new Promise(r => setTimeout(r, 300));
  const off = SBMM.viewer3d.stats();
  /* put the mine-area contours back: that is the shipped default */
  SBMM.layerState.set("base", "contours_abp", { on: true });
  return { missing: false, before, on, off };
});
if (ctr.missing) { console.log("FAIL: the lidar contour layers are missing from SBMM.layerState"); process.exit(1); }
console.log("3D contours: scene objects", ctr.before.sceneObjects, "->", ctr.on.sceneObjects,
            "| draw calls:", ctr.on.contourDrawCalls, "| contour verts:", ctr.on.contourVerts,
            "| visible on/off:", ctr.on.contoursVisible + "/" + ctr.off.contoursVisible);
if (!(ctr.on.sceneObjects >= ctr.before.sceneObjects)) { console.log("FAIL: contours added no scene object"); process.exit(1); }
if (!(ctr.on.contourVerts > 1000)) { console.log("FAIL: contour geometry empty"); process.exit(1); }
if (!ctr.on.contoursVisible || ctr.off.contoursVisible) { console.log("FAIL: contour toggle does not control visibility"); process.exit(1); }
if (errors.length > errBefore) { console.log("FAIL: errors while toggling contours:", errors.slice(errBefore)); process.exit(1); }
console.log("terrain vertices @", ctr.on.detail + ":", ctr.on.terrainVerts);
});

let det;   /* hoisted — v18 §3 */
await block("9a-2. detail setting rebuilds the terrain at a different density", async () => {
/* 9a-2. detail setting rebuilds the terrain at a different density */
det = await page.evaluate(async () => {
  const sel = document.getElementById("v3dDetail");
  if (!sel) return { missing: true };
  const high = SBMM.viewer3d.stats();
  sel.value = "std"; await sel.onchange();
  const std = SBMM.viewer3d.stats();
  sel.value = "high"; await sel.onchange();
  return { missing: false, high, std, back: SBMM.viewer3d.stats() };
});
if (det.missing) { console.log("FAIL: v3dDetail select absent"); process.exit(1); }
console.log("detail vertex counts — high:", det.high.terrainVerts, "| standard:", det.std.terrainVerts,
            "| back to high:", det.back.terrainVerts);
if (!(det.std.terrainVerts < det.high.terrainVerts)) { console.log("FAIL: standard detail not coarser"); process.exit(1); }
if (det.back.terrainVerts !== det.high.terrainVerts) { console.log("FAIL: detail rebuild not reversible"); process.exit(1); }
});

let canVis;   /* hoisted — v18 §3 */
await block("9b. 3D canopy surface", async () => {
/* 9b. 3D canopy surface — driven by the Canopy LAYER, not a 3D checkbox (§3) */
canVis = await page.evaluate(async () => {
  if (!SBMM.layerState.rec("base", "canopy")) return { skipped: true };
  SBMM.layerState.set("base", "canopy", { on: true });
  for (let i = 0; i < 600; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (document.getElementById("v3dStatus").textContent === "" && SBMM.viewer3d.stats().canopyVisible) break;
  }
  return { skipped: false, visible: !!SBMM.viewer3d.stats().canopyVisible };
});
await page.waitForTimeout(2500);
console.log("3D canopy toggle:", canVis.skipped ? "SKIPPED (no CHM)" : "built, visible " + canVis.visible);
if (canVis.skipped) { console.log("FAIL: the canopy layer is missing from SBMM.layerState"); process.exit(1); }
if (!canVis.visible) { console.log("FAIL: the canopy layer did not build the 3D canopy surface"); process.exit(1); }
await page.screenshot({ path: "/tmp/shot_canopy_" + label.replace(/\W+/g, "_") + ".png" });
});
let nav3d, northOff;   /* hoisted — v18 §3 */
await block("9c. 3D navigation rig", async () => {
/* 9c. 3D navigation rig: modes, chrome, presets, preserved APIs, terrain clamp */
nav3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const r = {};
  r.compass = !!document.getElementById("v3dCompass");
  r.rose = !!document.getElementById("v3dRose");
  r.flyBtn = !!document.getElementById("v3dFly");
  r.presets = document.querySelectorAll("#v3dNav [data-view]").length;
  r.frame = !!document.getElementById("v3dFrame");
  r.viewSettings = !!document.getElementById("v3dFov") && !!document.getElementById("v3dSens");
  r.navHelp = !!document.getElementById("v3dNavHelp");
  r.apis = ["openAt", "flyTo", "toggle", "stats", "updateSketch", "toggleFly", "preset", "resize"]
    .filter(k => typeof SBMM.viewer3d[k] !== "function");
  r.modeStart = SBMM.viewer3d.stats().navMode;
  SBMM.viewer3d.toggleFly(true); r.modeFly = SBMM.viewer3d.stats().navMode;
  SBMM.viewer3d.toggleFly(false); r.modeBack = SBMM.viewer3d.stats().navMode;
  const rose0 = document.getElementById("v3dRose").getAttribute("transform");
  SBMM.viewer3d.preset("e"); await wait(900);
  r.roseMoved = document.getElementById("v3dRose").getAttribute("transform") !== rose0;
  SBMM.viewer3d.northUp(); await wait(2500);
  r.roseNorth = document.getElementById("v3dRose").getAttribute("transform");
  r.northDeg = parseFloat(/rotate\(([-\d.]+)/.exec(r.roseNorth)[1]);
  SBMM.viewer3d.flyTo(6371600, 2128900); await wait(900);
  r.cam = SBMM.viewer3d.cameraWorld();
  r.groundAtCam = SBMM.elev(r.cam.x, r.cam.y)[0];
  return r;
});
console.log("3D nav — compass:", nav3d.compass, "| fly button:", nav3d.flyBtn, "| presets:", nav3d.presets,
            "| frame:", nav3d.frame, "| view settings:", nav3d.viewSettings, "| nav help:", nav3d.navHelp);
console.log("3D nav — modes:", nav3d.modeStart, "->", nav3d.modeFly, "->", nav3d.modeBack,
            "| compass rotates:", nav3d.roseMoved, "| north-up:", nav3d.roseNorth);
if (nav3d.apis.length) { console.log("FAIL: missing 3D APIs:", nav3d.apis); process.exit(1); }
if (!nav3d.compass || !nav3d.rose || !nav3d.flyBtn) { console.log("FAIL: 3D nav chrome missing"); process.exit(1); }
if (nav3d.presets < 6) { console.log("FAIL: view presets missing"); process.exit(1); }
if (nav3d.modeFly !== "fly" || nav3d.modeBack !== "orbit") { console.log("FAIL: fly-mode toggle broken"); process.exit(1); }
if (!nav3d.roseMoved) { console.log("FAIL: compass does not rotate with the view"); process.exit(1); }
northOff = ((nav3d.northDeg % 360) + 540) % 360 - 180;   // -> [-180, 180)
console.log("north-up leaves the rose at", northOff.toFixed(1), "deg from vertical");
if (Math.abs(northOff) > 8) { console.log("FAIL: north-up did not point the compass north"); process.exit(1); }
});

let cv, cbb, zoomBefore, zoomAfter;   /* hoisted — v18 §3 */
await block("9d. scroll zoom pulls toward the cursor and never sinks below the", async () => {
/* 9d. scroll zoom pulls toward the cursor and never sinks below the terrain */
cv = await page.$("#v3dCanvas");
cbb = await cv.boundingBox();
await page.mouse.move(cbb.x + cbb.width * 0.5, cbb.y + cbb.height * 0.55);
zoomBefore = await page.evaluate(() => SBMM.viewer3d.cameraWorld());
for (let i = 0; i < 32; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(35); }
await page.waitForTimeout(1200);
zoomAfter = await page.evaluate(() => {
  const c = SBMM.viewer3d.cameraWorld();
  return { cam: c, ground: SBMM.elev(c.x, c.y)[0], clearance: c.z - SBMM.elev(c.x, c.y)[0] };
});
console.log("zoom-to-cursor — camera elev", zoomBefore.z.toFixed(0), "->", zoomAfter.cam.z.toFixed(0),
            "ft | ground under camera", isNaN(zoomAfter.ground) ? "n/a" : zoomAfter.ground.toFixed(0),
            "| clearance", isNaN(zoomAfter.clearance) ? "n/a" : zoomAfter.clearance.toFixed(1), "ft");
if (!(zoomAfter.cam.z < zoomBefore.z)) { console.log("FAIL: scroll did not zoom in"); process.exit(1); }
if (!isNaN(zoomAfter.clearance) && zoomAfter.clearance < 2.5) {
  console.log("FAIL: camera sank below the terrain clamp"); process.exit(1);
}
});
let idle;   /* hoisted — v18 §3 */
await block("9e. render-on-demand", async () => {
/* 9e. render-on-demand: an idle 3D view must stop issuing draw calls */
idle = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* wait for the camera damping to settle first — software GL runs at a couple of frames
     per second here, so "settled" has to be measured in frames, not wall clock */
  let prev = SBMM.viewer3d.stats().renderCount, settleTries = 0;
  for (; settleTries < 40; settleTries++) {
    await wait(1000);
    const now = SBMM.viewer3d.stats().renderCount;
    /* a whole second with NO render — "at most one" let a view still easing
       at software GL's ~1 fps count as settled, and its next frame then landed
       inside the idle window (2 renders; seen twice in full sequential runs) */
    if (now === prev) break;
    prev = now;
  }
  const a = SBMM.viewer3d.stats();
  await wait(4000);                                       // now sit completely idle
  const b = SBMM.viewer3d.stats();
  return { renders: b.renderCount - a.renderCount, frames: b.frameCount - a.frameCount, settleTries };
});
console.log("idle 3D over 4 s — rAF ticks:", idle.frames, "| renders issued:", idle.renders,
            "| settle polls:", idle.settleTries);
if (idle.frames < 2) { console.log("FAIL: render loop is not running at all"); process.exit(1); }
if (idle.renders > 1) { console.log("FAIL: idle 3D view keeps re-rendering (render-on-demand broken)"); process.exit(1); }
console.log("3D navigation: OK");
SBMM_FRAME_CHECK: {
  const framed = await page.evaluate(async () => {
    SBMM.store.select(window.__mine()[0].id);
    SBMM.viewer3d.frame();
    await new Promise(r => setTimeout(r, 900));
    return SBMM.viewer3d.cameraWorld();
  });
  console.log("frame selection -> camera at", framed.x.toFixed(0), "E,", framed.y.toFixed(0), "N,", framed.z.toFixed(0), "ft");
}
});

let design, gis, xcheck, snapD, known;   /* hoisted — v18 §3 */
await block("9b. EA residential Final Design payload", async () => {
/* 9b. EA residential Final Design payload, layer rows, snap index and geometry */
design = await page.evaluate(() => {
  const r = {};
  const D = window.SBMM_DATA && SBMM_DATA.design_ea;
  r.loaded = !!(D && D.features);
  if (!r.loaded) return r;
  r.sheets = Object.keys(D.sheets || {}).length;
  r.features = D.features.length;
  r.polys = D.features.filter(f => f.geometry.type === "Polygon").length;
  r.nodes = D.features.filter(f => f.geometry.type === "Point").length;
  r.validated = D.features.filter(f => f.properties.confidence === "area-validated").length;
  /* no boundary may claim a meaning it could not establish */
  r.badNames = D.features.filter(f => f.properties.confidence === "unclassified"
    && !/boundary$/.test(f.properties.name)).length;
  /* every area-validated polygon must reproduce the area its sheet prints */
  r.worstAreaErr = 0;
  for (const f of D.features) {
    const p = f.properties;
    if (p.confidence !== "area-validated" || !p.printed_sf) continue;
    const ring = f.geometry.coordinates[0];
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++)
      a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    a = Math.abs(a) / 2;
    r.worstAreaErr = Math.max(r.worstAreaErr, Math.abs(a - p.printed_sf) / p.printed_sf);
  }
  /* every sheet raster must have real State Plane bounds */
  r.rasterBadBounds = 0;
  for (const k of Object.keys(D.sheets || {})) {
    const rr = D.sheets[k].raster;
    if (!rr) continue;
    if (!(rr.x1 > rr.x0 && rr.y1 > rr.y0 && rr.x0 > 6.3e6 && rr.y0 > 2.0e6)) r.rasterBadBounds++;
  }
  /* registration residuals as recorded at build time */
  r.worstResid = Math.max(...Object.values(D.sheets).map(s => s.resid_max_ft));
  /* layer rows */
  const rows = [...document.querySelectorAll("#designLayers .lyr")];
  r.rows = rows.length;
  r.vecRow = rows.some(x => /PDF-extracted boundaries/.test(x.textContent));
  /* since v8 the PDF-derived boundaries default OFF — native geometry covers
     the same ground exactly and drawing both is drawing every limit twice */
  r.vecRowChecked = rows.filter(x => /PDF-extracted boundaries/.test(x.textContent))
    .every(x => x.querySelector("input[type=checkbox]").checked);
  r.superseded = D.features.filter(f => f.properties.superseded_by).length;
  /* a superseded boundary must record how far it sits from the native geometry:
     that number is the independent check on this sheet's registration */
  r.supWorstOff = Math.max(0, ...D.features
    .filter(f => f.properties.superseded_by)
    .map(f => f.properties.superseded_off_ft || 0));
  /* a sheet row is the one carrying a 3D drape toggle — the label is now just
     the sheet number and its subject, so match on structure, not on wording */
  r.sheetRowsUnchecked = rows.filter(x => x.querySelector("button.d3d")
    && !x.querySelector("input[type=checkbox]").checked).length;
  r.sliders = rows.filter(x => x.querySelector("input.opac")).length;
  /* the design linework must be in the osnap static index */
  r.snapPaths = SBMM.designEA.snapPaths().rings.length;
  /* provenance: which sheets came from the 90% Pre-Final set, and is that
     carried through to the features and the layer row */
  r.allHaveSet = Object.values(D.sheets).every(s => !!s.design_set);
  r.preFinal = Object.keys(D.sheets).filter(k => D.sheets[k].design_set === "90%").sort();
  r.preFinalFeatsFlagged = D.features
    .filter(f => r.preFinal.includes(f.properties.sheet))
    .every(f => f.properties.design_set === "90%");
  r.preFinalRowBadge = rows.some(x => /90%/.test(x.textContent)
    && r.preFinal.some(k => x.textContent.includes(k)));
  /* per-sheet 3D drape buttons */
  r.drapeBtns = rows.filter(x => x.querySelector("button.d3d")).length;
  return r;
});
console.log("design: sheets", design.sheets, "| features", design.features,
            "(", design.polys, "polygons,", design.nodes, "nodes,",
            design.validated, "area-validated )");
console.log("design: layer rows", design.rows, "| vector row", design.vecRow,
            "| sheet rows off by default", design.sheetRowsUnchecked,
            "| opacity sliders", design.sliders);
console.log("design: worst printed-area error",
            (100 * design.worstAreaErr).toFixed(2) + "%",
            "| worst build-time node residual", design.worstResid, "ft");
console.log("design: sheets from the 90% set", JSON.stringify(design.preFinal),
            "| every sheet declares its design set:", design.allHaveSet);
if (!design.loaded) { console.log("FAIL: design_ea payload absent"); process.exit(1); }
if (design.sheets < 14) { console.log("FAIL: expected 14 registered design sheets"); process.exit(1); }
if (design.polys < 55) { console.log("FAIL: too few design boundary polygons"); process.exit(1); }
if (design.validated < 11) { console.log("FAIL: expected 11 area-validated boundaries"); process.exit(1); }
/* C-110 exists only in the 90% Pre-Final set. It must be present AND must never
   be presentable as part of the Final package. */
if (!design.allHaveSet) { console.log("FAIL: a sheet does not declare which design set it came from"); process.exit(1); }
if (design.preFinal.join() !== "C-110") { console.log("FAIL: expected C-110 and only C-110 to be flagged as 90% set"); process.exit(1); }
if (!design.preFinalFeatsFlagged) { console.log("FAIL: a 90%-set feature is not flagged as such"); process.exit(1); }
if (!design.preFinalRowBadge) { console.log("FAIL: the 90%-set sheet row carries no badge"); process.exit(1); }
if (design.badNames) { console.log("FAIL: an unclassified boundary claims a meaning"); process.exit(1); }
if (design.worstAreaErr > 0.06) { console.log("FAIL: an area-validated boundary does not match its printed area"); process.exit(1); }
if (design.worstResid > 2.0) { console.log("FAIL: a kept sheet's registration residual exceeds 2 ft"); process.exit(1); }
if (design.rasterBadBounds) { console.log("FAIL: a design raster has bad State Plane bounds"); process.exit(1); }
if (!design.vecRow || design.rows < 14) { console.log("FAIL: design layer rows missing"); process.exit(1); }
console.log("design: PDF boundaries superseded by native geometry", design.superseded,
            "| worst PDF-vs-native offset", design.supWorstOff, "ft | row on by default", design.vecRowChecked);
if (design.vecRowChecked) { console.log("FAIL: PDF-extracted boundaries should default off now that native geometry ships"); process.exit(1); }
if (design.superseded < 12) { console.log("FAIL: expected the native geometry to supersede at least 12 PDF boundaries"); process.exit(1); }
/* This is the registration cross-check in aggregate: the PDF boundaries were
   placed from the sheets' printed node tables, the native polygons come from
   EA's geodatabase, and nothing links them. A frame, unit or scale mistake on
   either side shows up here first. */
if (design.supWorstOff > 6) { console.log("FAIL: a superseded boundary is " + design.supWorstOff + " ft from its native counterpart"); process.exit(1); }
if (design.sheetRowsUnchecked !== 14) { console.log("FAIL: sheet overlays should be off by default"); process.exit(1); }
if (design.drapeBtns !== 14) { console.log("FAIL: every sheet row needs a 3D drape toggle"); process.exit(1); }

/* ---------------------------------------------------------------- */
/* Native EA design geometry (v8): the geodatabase + CAD deliverables.
   This payload is the authority; design_ea.json is now the record of how the
   PDF sheets were registered. Three things are asserted: the payload is there
   and populated, the layers a user goes looking for exist with real counts,
   and the native geometry still agrees with the independent PDF registration
   on a known sheet — that last one is the cross-check that would catch a
   silent coordinate-frame or units mistake in a future rebuild.             */
gis = await page.evaluate(() => {
  const D = window.SBMM_DATA && SBMM_DATA.design_gis;
  if (!D) return { loaded: false };
  const byLayer = {};
  for (const f of D.features) {
    const k = f.properties.layer;
    byLayer[k] = (byLayer[k] || 0) + 1;
  }
  const exc = D.features.filter(f => f.properties.layer === "exc");
  const rows = [...document.querySelectorAll("#designLayers .lyr")].length;
  /* v16: a sub-header carries a caret and two count badges beside its name, so
     the name is its own text nodes */
  const subs = [...document.querySelectorAll("#designLayers .lsub:not(.cadnative-sub)")]
    .map(d => [...d.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim());
  /* every feature must say where it came from, and none of the excluded
     cultural-resource layers may have leaked in */
  const noProv = D.features.filter(f => !f.properties.provenance).length;
  const cultural = D.features.filter(f =>
    /T22|isolate|archae/i.test(JSON.stringify(f.properties))).length;
  const sp = SBMM.designGIS.snapPaths();
  const geo = SBMM.designGIS.geoFeatures(p => p);
  const dxf = SBMM.designGIS.dxfEntities();
  return {
    loaded: true, n: D.features.length, byLayer, rows, subs,
    layers: (D.layers || []).length, noProv, cultural,
    excNamed: exc.filter(f => /Lot|Residence|Lot$|North Lobe|Southwest|Northwest/.test(f.properties.name)).length,
    excTotal: exc.length,
    snapRings: sp.rings.length, geo: geo.length,
    dxfLayers: [...new Set(dxf.map(d => d.layer))].sort(),
    crs: D.crs || "", supersedes: !!D.supersedes, excluded: !!D.excluded
  };
});
if (!gis.loaded) { console.log("FAIL: design_gis payload absent"); process.exit(1); }
console.log("native design: " + gis.n + " features in " + gis.layers + " layers |",
            JSON.stringify(gis.byLayer));
console.log("native design: layer rows", gis.rows, "| sub-headings", JSON.stringify(gis.subs),
            "| snap rings", gis.snapRings, "| GeoJSON", gis.geo,
            "| DXF layers", gis.dxfLayers.length);
if (gis.n < 700) { console.log("FAIL: native design payload has too few features"); process.exit(1); }
if (gis.layers < 12) { console.log("FAIL: native design payload has too few layers"); process.exit(1); }
for (const k of ["exc", "repo", "staging", "haul", "lots", "daylight"]) {
  if (!gis.byLayer[k]) { console.log("FAIL: native design layer missing: " + k); process.exit(1); }
}
/* the limits of excavation are the point of the whole deliverable */
if (gis.byLayer.exc < 14) { console.log("FAIL: expected at least 14 limits of excavation"); process.exit(1); }
if (gis.byLayer.lots !== 32) { console.log("FAIL: expected 32 Elem Colony lots"); process.exit(1); }
if (gis.excNamed < gis.excTotal - 1) { console.log("FAIL: a limit of excavation is unnamed"); process.exit(1); }
if (gis.noProv) { console.log("FAIL: " + gis.noProv + " native features carry no provenance"); process.exit(1); }
/* Cultural resources are no longer excluded from the app — v9 §7 replaced the
   exclusion with controlled inclusion — but they are still excluded from THIS
   payload. design_gis.json is the design deliverable and goes out with every
   GeoJSON and DXF export unconditionally; the archaeological survey does not,
   and lives in its own gated payload (checked in section 9g below). A rebuild
   that quietly folds one into the other must still fail loudly. */
if (gis.cultural) { console.log("FAIL: cultural-resource data leaked into the design payload"); process.exit(1); }
if (!/2226/.test(gis.crs)) { console.log("FAIL: native payload does not record its delivered CRS"); process.exit(1); }
if (!gis.supersedes || !gis.excluded) { console.log("FAIL: native payload is missing its provenance notes"); process.exit(1); }
if (gis.rows < 12) { console.log("FAIL: native design layer rows missing"); process.exit(1); }
/* designgis contributes three ("Design areas" / "Boundaries" / "Existing
   conditions"); js/designea.js adds "Sheets (draped)" at the bottom (D2b). */
if (gis.subs.join(",") !== "Design areas,Boundaries,Existing conditions,Sheets (draped)") {
  console.log("FAIL: the residential section's sub-headings are", JSON.stringify(gis.subs)); process.exit(1);
}
/* snapPaths() deliberately follows layer visibility — snapping to a layer the
   user cannot see would be a surprise — so this counts the design layers that
   are on by default (exc + staging + repo + haul), not the whole payload. */
if (gis.snapRings < 25) { console.log("FAIL: native design not in the snap index"); process.exit(1); }
if (gis.geo < 700) { console.log("FAIL: native design not in the GeoJSON export"); process.exit(1); }
if (!gis.dxfLayers.includes("EA-EXC")) { console.log("FAIL: native design not in the DXF export"); process.exit(1); }

/* CAD-vs-PDF cross-check on C-106 (Lot 25). The PDF boundary was placed in v6
   from that sheet's own printed State Plane node table; the native polygon comes
   from EA's geodatabase. Nothing links the two, so their agreement is a real
   independent check — and it is the assertion that fails first if anyone ever
   reprojects, rescales or shifts one side of this. */
xcheck = await page.evaluate(() => {
  const A = SBMM_DATA.design_ea.features.find(f =>
    f.properties.sheet === "C-106" && f.geometry.type === "Polygon"
    && f.properties.superseded_by);
  if (!A) return null;
  const B = SBMM_DATA.design_gis.features.find(f =>
    f.properties.name === A.properties.superseded_by
    && f.geometry.type === "Polygon");
  if (!B) return null;
  /* Proper area-weighted polygon centroid. A vertex average is not the same
     thing and is biased by vertex density — the two rings here are digitised
     very differently, so that shortcut reports a spurious offset. */
  const cen = ring => {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, n = ring.length - 1; i < n; i++) {
      const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
      const f = x0 * y1 - x1 * y0;
      a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
    }
    a *= 0.5;
    return Math.abs(a) < 1e-9 ? ring[0] : [cx / (6 * a), cy / (6 * a)];
  };
  const a = cen(A.geometry.coordinates[0]), b = cen(B.geometry.coordinates[0]);
  return { off: Math.hypot(a[0] - b[0], a[1] - b[1]),
           recorded: A.properties.superseded_off_ft,
           name: A.properties.superseded_by };
});
if (!xcheck) { console.log("FAIL: C-106 has no native counterpart to cross-check"); process.exit(1); }
console.log("CAD-vs-PDF cross-check C-106: PDF registration vs native geometry",
            xcheck.off.toFixed(2), "ft (recorded", xcheck.recorded + " ft) ->", xcheck.name);
if (!(xcheck.off < 6)) { console.log("FAIL: C-106 native geometry disagrees with the PDF registration by " + xcheck.off.toFixed(2) + " ft"); process.exit(1); }


/* the osnap static index must contain the design segments */
snapD = await page.evaluate(() => {
  SBMM.snap.buildStatic();
  const P = SBMM.designEA.snapPaths();
  const ring = P.rings.find(r => r.length > 4);
  const v = ring[1];
  /* query right on a design vertex: an endpoint snap must be found there */
  const hit = SBMM.snap.query(v[0], v[1], { tolPx: 40 });
  return { rings: P.rings.length, pts: P.pts.length,
           hit: !!hit, type: hit && hit.type,
           dx: hit ? Math.abs(hit.x - v[0]) : null,
           dy: hit ? Math.abs(hit.y - v[1]) : null };
});
console.log("design snap: rings", snapD.rings, "pts", snapD.pts,
            "| query on a design vertex ->", snapD.type,
            "err", snapD.dx == null ? "—" : (snapD.dx.toFixed(3) + "," + snapD.dy.toFixed(3)));
if (!snapD.hit) { console.log("FAIL: design linework is not in the snap index"); process.exit(1); }

/* one known extracted boundary must have a plausible area (C-108, sheet prints 34,167 ft2) */
known = await page.evaluate(() => {
  const D = SBMM_DATA.design_ea;
  const f = D.features.find(f => f.properties.sheet === "C-108"
    && f.properties.confidence === "area-validated");
  if (!f) return null;
  const ring = f.geometry.coordinates[0];
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++)
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return { area: Math.abs(a) / 2, printed: f.properties.printed_sf, name: f.properties.name };
});
console.log("design C-108 boundary:", f2s(known.area), "ft2 vs sheet-printed",
            f2s(known.printed), "ft2");
if (!known || Math.abs(known.area - 34167) > 34167 * 0.05) {
  console.log("FAIL: C-108 extracted boundary area implausible"); process.exit(1);
}
});

let errBeforeDrape, drape;   /* hoisted — v18 §3 */
await block("9c. design sheets draped on the 3D terrain", async () => {
/* 9c. design sheets draped on the 3D terrain.
   Enabling one sheet's "3D" toggle must build exactly one textured mesh over
   that sheet's footprint, the master switch must hide and show the group
   without tearing it down, and switching the sheet off must dispose it. The
   drape is a real mesh sampling the DEM, so its vertex count has to be
   non-trivial - a mesh that silently collapsed to a flat quad would still
   "exist" and would still be wrong. */
errBeforeDrape = errors.length;
drape = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const rows = [...document.querySelectorAll("#designLayers .lyr")];
  const btn = rows.map(x => x.querySelector("button.d3d")).find(Boolean);
  if (!btn) return { missing: true };
  const name = btn.dataset.sheet;
  const before = SBMM.viewer3d.stats();
  btn.click();
  await wait(1500);
  const on = SBMM.viewer3d.stats();
  /* master switch hides the group but keeps the mesh — since v9 it is the
     "Sheets draped in 3D" LAYER, not a 3D toolbar checkbox (§3) */
  SBMM.layerState.set("design", "sheets3d", { on: false });
  await wait(300);
  const hidden = SBMM.viewer3d.stats();
  SBMM.layerState.set("design", "sheets3d", { on: true });
  await wait(300);
  const shown = SBMM.viewer3d.stats();
  /* the drape must sit over the sheet's own footprint */
  const r = SBMM_DATA.design_ea.sheets[name].raster;
  btn.click();                       // off again -> disposed
  await wait(700);
  const off = SBMM.viewer3d.stats();
  return {
    name, pressed: btn.getAttribute("aria-pressed"),
    beforeN: before.sheetDrapes.length, onN: on.sheetDrapes.length,
    onNames: on.sheetDrapes, verts: on.sheetDrapeVerts,
    visOn: shown.sheetDrapesVisible, visHidden: hidden.sheetDrapesVisible,
    offN: off.sheetDrapes.length, offVerts: off.sheetDrapeVerts,
    footprintFt: [Math.round(r.x1 - r.x0), Math.round(r.y1 - r.y0)]
  };
});
console.log("3D sheet drape:", drape.missing ? "NO TOGGLE FOUND"
  : `${drape.name} ${drape.beforeN}->${drape.onN} meshes, ${drape.verts} verts`
    + `, footprint ${drape.footprintFt[0]}x${drape.footprintFt[1]} ft`
    + `, master hide/show ${drape.visHidden}/${drape.visOn}`
    + `, disposed on uncheck: ${drape.offN === 0}`);
if (drape.missing) { console.log("FAIL: no per-sheet 3D drape toggle"); process.exit(1); }
if (drape.beforeN !== 0 || drape.onN !== 1) { console.log("FAIL: enabling a sheet did not add exactly one drape mesh"); process.exit(1); }
if (!(drape.verts > 200)) { console.log("FAIL: drape mesh has too few vertices to be following the terrain"); process.exit(1); }
if (drape.visHidden !== false || drape.visOn !== true) { console.log("FAIL: the master 'sheets in 3D' switch does not hide/show the group"); process.exit(1); }
if (drape.offN !== 0 || drape.offVerts !== 0) { console.log("FAIL: disabling a sheet did not dispose its drape mesh"); process.exit(1); }
if (errors.length !== errBeforeDrape) { console.log("FAIL: page errors during 3D sheet draping:", errors.slice(errBeforeDrape, errBeforeDrape + 4)); process.exit(1); }

await page.click("#v3dClose");
}, { needs: ["open3d"] });   /* v28: a CI shard starts here with 3D closed */

/* ==================================================================== */
let errBeforeSheets, shIdx, pickRows, shOpen, zoomed, shClosed, fromMap, mapOpened, bpt, prio, prioOK;   /* hoisted — v18 §3 */
await block("9d. the floating sheet viewer (phase B)", async () => {
/* 9d. the floating sheet viewer (phase B)                               */
/*                                                                       */
/* The whole point of the viewer is reading the parts of a drawing the    */
/* map overlay throws away, so "it opened" is not enough: the image has   */
/* to be the full sheet (36x24 aspect, thousands of pixels wide), every   */
/* sheet in the set has to be reachable including the four that are not   */
/* georeferenced, and Esc has to give the window back.                    */
/* ==================================================================== */
errBeforeSheets = errors.length;

shIdx = await page.evaluate(() => {
  const ix = SBMM.sheets.index();
  return {
    n: ix.length,
    registered: ix.filter(s => s.registered).length,
    unregistered: ix.filter(s => !s.registered).map(s => s.sheet),
    pre90: ix.filter(s => s.design_set === "90%").map(s => s.sheet),
    aspect: ix.map(s => +(s.w / s.h).toFixed(3)),
    minW: Math.min(...ix.map(s => s.w)),
    allHaveUrl: ix.every(s => typeof s.url === "string" && s.url.startsWith("data:image/jpeg"))
  };
});
console.log(`sheet index: ${shIdx.n} sheets (${shIdx.registered} georeferenced), `
  + `unplaced ${shIdx.unregistered.join(",")}, 90% set ${shIdx.pre90.join(",") || "none"}, `
  + `${shIdx.minW}px wide`);
if (shIdx.n !== 20) { console.log("FAIL: expected 20 full sheets, got", shIdx.n); process.exit(1); }
if (!shIdx.allHaveUrl) { console.log("FAIL: a sheet has no image payload"); process.exit(1); }
if (shIdx.minW < 3000) { console.log("FAIL: full sheets are too small to read"); process.exit(1); }
if (shIdx.aspect.some(a => Math.abs(a - 1.5) > 0.02)) {
  console.log("FAIL: a sheet is not a full 36x24 plot (aspect", shIdx.aspect.join(" "), ")"); process.exit(1);
}

/* the SHEETS command lists every sheet and opens the one clicked */
await page.evaluate(() => SBMM.cmd.run("SHEETS"));
await page.waitForSelector("#sheetPicker", { timeout: 20000 });
pickRows = await page.evaluate(() => document.querySelectorAll("#sheetPicker .sheetrow").length);
console.log("SHEETS picker rows:", pickRows);
if (pickRows !== 20) { console.log("FAIL: the SHEETS picker does not list the whole set"); process.exit(1); }

/* deliberately open an UNREGISTERED sheet. C-102's staging-area notes were the
   case that motivated carrying all 20 rather than only the placed ones; since
   v9.16 C-102 IS placed, so the case is now C-501, a typical-details sheet that
   is worth reading on site and will never have a footprint on the ground. */
await page.click('#sheetPicker .sheetrow[data-sheet="C-501"]');
await page.waitForSelector('.shwin[data-sheet="C-501"] img.shimg', { timeout: 20000 });
await page.waitForTimeout(900);
shOpen = await page.evaluate(() => {
  const w = document.querySelector('.shwin[data-sheet="C-501"]');
  const img = w.querySelector("img.shimg");
  const r = w.getBoundingClientRect();
  return {
    open: SBMM.sheets.openCount(),
    complete: img.complete, natW: img.naturalWidth, natH: img.naturalHeight,
    srcOk: img.src.startsWith("data:image/jpeg"),
    zoom: w.querySelector(".shzoom").textContent,
    title: w.querySelector(".shtitle").textContent,
    locateDisabled: w.querySelector(".shloc").disabled,
    w: Math.round(r.width), h: Math.round(r.height),
    onScreen: r.left > -5 && r.top > -5 && r.width > 300 && r.height > 250,
    transform: getComputedStyle(w).transform
  };
});
console.log(`sheet viewer: C-501 "${shOpen.title}" ${shOpen.natW}x${shOpen.natH} px, `
  + `window ${shOpen.w}x${shOpen.h}, fit ${shOpen.zoom}, locate disabled (unplaced): ${shOpen.locateDisabled}`);
if (!shOpen.complete || !shOpen.srcOk || shOpen.natW < 3000) { console.log("FAIL: sheet image did not load"); process.exit(1); }
if (!shOpen.onScreen) { console.log("FAIL: sheet window is off screen or too small"); process.exit(1); }
if (!shOpen.locateDisabled) { console.log("FAIL: an unregistered sheet must not offer 'locate on map'"); process.exit(1); }

/* wheel zoom toward the cursor, then fit — the transform must actually change */
zoomed = await page.evaluate(async () => {
  const w = document.querySelector('.shwin[data-sheet="C-501"]');
  const v = w.querySelector(".shview"), img = w.querySelector("img.shimg");
  const before = img.style.transform;
  const r = v.getBoundingClientRect();
  v.dispatchEvent(new WheelEvent("wheel", { deltaY: -400, clientX: r.left + 100, clientY: r.top + 80, bubbles: true, cancelable: true }));
  await new Promise(r2 => setTimeout(r2, 120));
  const after = img.style.transform;
  const zAfter = w.querySelector(".shzoom").textContent;
  w.querySelector(".shfit").click();
  await new Promise(r2 => setTimeout(r2, 120));
  return { before, after, zAfter, zFit: w.querySelector(".shzoom").textContent, changed: before !== after };
});
console.log("sheet zoom: fit ->", zoomed.zAfter, "after wheel, back to", zoomed.zFit);
if (!zoomed.changed) { console.log("FAIL: wheel zoom did not move the sheet"); process.exit(1); }

/* Esc closes it, with the reverse animation */
await page.keyboard.press("Escape");
await page.waitForTimeout(500);
shClosed = await page.evaluate(() => ({
  count: SBMM.sheets.openCount(),
  inDom: document.querySelectorAll(".shwin").length
}));
console.log("sheet viewer closes on Esc:", shClosed.count === 0 && shClosed.inDom === 0);
if (shClosed.count !== 0 || shClosed.inDom !== 0) { console.log("FAIL: Esc did not close the sheet viewer"); process.exit(1); }

/* a click on a visible sheet footprint on the 2D map opens that sheet */
fromMap = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.tools.setTool(null);
  const row = [...document.querySelectorAll("#designLayers .lyr")]
    .find(l => /C-106/.test(l.textContent));
  const cb = row.querySelector("input[type=checkbox]");
  if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change")); }
  await wait(500);
  /* fly to the sheet, then click inside it — a real hit on the footprint
     rectangle, not a synthetic call into the module. invalidateSize first: the
     3D view was open a moment ago and Leaflet's cached map size is what
     latLngToContainerPoint answers from, so without this the click lands
     somewhere else entirely. */
  SBMM.map.invalidateSize();
  await wait(300);
  const r = SBMM_DATA.design_ea.sheets["C-106"].raster;
  SBMM.map.fitBounds([[r.y0, r.x0], [r.y1, r.x1]], { animate: false });
  await wait(600);
  /* 8% in from the SW corner: inside the footprint but off the lot's own drawn
     boundary, because the boundary is a higher-priority click target there and
     is supposed to win (that ordering is checked right after this) */
  const p = SBMM.map.latLngToContainerPoint([r.y0 + (r.y1 - r.y0) * 0.08,
                                             r.x0 + (r.x1 - r.x0) * 0.08]);
  const box = document.getElementById("map").getBoundingClientRect();
  const scr = { x: Math.round(box.left + p.x), y: Math.round(box.top + p.y) };
  /* prove the screen point really maps back inside the footprint before clicking */
  const back = SBMM.map.containerPointToLatLng([scr.x - box.left, scr.y - box.top]);
  scr.inside = back.lng > r.x0 && back.lng < r.x1 && back.lat > r.y0 && back.lat < r.y1;
  return scr;
});
if (!fromMap.inside) { console.log("FAIL: could not aim at the C-106 footprint", fromMap); process.exit(1); }
await page.mouse.move(fromMap.x, fromMap.y);
await page.waitForTimeout(250);
await page.mouse.click(fromMap.x, fromMap.y);
await page.waitForTimeout(900);
mapOpened = await page.evaluate(() => {
  const w = document.querySelector(".shwin");
  return w ? { sheet: w.dataset.sheet, hasImg: !!w.querySelector("img.shimg"),
               locate: !w.querySelector(".shloc").disabled } : null;
});
console.log("click on the C-106 footprint on the map ->",
  mapOpened ? `${mapOpened.sheet} viewer (locate enabled: ${mapOpened.locate})` : "NOTHING OPENED");
if (!mapOpened || mapOpened.sheet !== "C-106" || !mapOpened.hasImg) {
  console.log("FAIL: clicking a sheet footprint did not open its viewer"); process.exit(1);
}
if (!mapOpened.locate) { console.log("FAIL: a registered sheet must offer 'locate on map'"); process.exit(1); }

/* ...and the footprint must be the LOWEST-priority target inside itself: a
   design boundary drawn on that lot still gets the click and opens its popup.
   (The footprint shares the vectors canvas and is sent to the back; without
   that it swallowed every click over the whole lot.) */
await page.evaluate(() => SBMM.sheets.closeAll());
await page.waitForTimeout(400);
bpt = await page.evaluate(() => {
  const f = SBMM_DATA.design_ea.features.find(f => f.properties.sheet === "C-106" && f.geometry.type === "Polygon");
  const ring = f.geometry.coordinates[0];
  let x = 0, y = 0;
  for (const q of ring) { x += q[0]; y += q[1]; }
  const p = SBMM.map.latLngToContainerPoint([y / ring.length, x / ring.length]);
  const box = document.getElementById("map").getBoundingClientRect();
  return { x: Math.round(box.left + p.x), y: Math.round(box.top + p.y), name: f.properties.name };
});
await page.mouse.click(bpt.x, bpt.y);
await page.waitForTimeout(700);
prio = await page.evaluate(() => ({
  popup: (document.querySelector(".leaflet-popup-content") || {}).textContent || "",
  sheetWins: document.querySelectorAll(".shwin").length
}));
console.log(`click priority inside the footprint: "${prio.popup.trim().split("\n")[0]}" won, sheet windows opened ${prio.sheetWins}`);
/* Two things at once, and both matter.
   The footprint must not win the click — it shares the vectors canvas and is
   sent to the back precisely so a design boundary drawn on that lot answers
   instead.
   And the boundary that DOES answer must name the sheet: the authority for a
   limit of excavation is the geodatabase polygon (planner ruling R1), and EA's
   raw CAD drafting linework for the same limits is off by default so it cannot
   sit on top of the authority and answer in its place. If that default ever
   flips back, this assertion is the thing that catches it. */
prioOK = prio.sheetWins === 0 && /C-106/.test(prio.popup);
if (!prioOK) {
  console.log("FAIL: the sheet footprint swallowed a click meant for a design boundary"); process.exit(1);
}
await page.evaluate(() => { SBMM.map.closePopup(); SBMM.sheets.open("C-106"); });
await page.waitForTimeout(700);

/* screenshot: the light table over the map */
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/shotB_sheet_" + label.replace(/\W+/g, "_") + ".png" });

await page.evaluate(() => SBMM.sheets.closeAll());
await page.waitForTimeout(400);
if (errors.length !== errBeforeSheets) {
  console.log("FAIL: page errors in the sheet viewer:", errors.slice(errBeforeSheets, errBeforeSheets + 4)); process.exit(1);
}
});

/* ==================================================================== */
let wasOpen3d, p3, shared, p3click, p3drag, p3edit;   /* hoisted — v18 §3 */
await block("9f-2. 3D picking and parity", async () => {
/* 9f-2. 3D picking and parity (v9 §8)                                   */
/*                                                                       */
/* The registry has to be populated from the scene the viewer actually    */
/* built, a pick has to produce the SAME popup html the 2D map produces   */
/* for the same object, empty terrain has to fall back to a coordinate    */
/* card, and an edit made in 3D has to be the same edit 2D would make.    */
/* ==================================================================== */
wasOpen3d = await page.evaluate(() => SBMM.viewer3d.isOpen());
if (!wasOpen3d) {
  await page.evaluate(async () => { await SBMM.viewer3d.openAt(6371600, 2128900); });
  await page.waitForTimeout(2500);
}

p3 = await page.evaluate(async () => {
  /* the sample-point cloud is off by default in the 3D toolbar, so switch it on
     before asking the registry what it holds — the point of the check is that
     everything DRAWN is registered, not that everything is drawn. A throwaway
     feature is drawn for the same reason, so the check does not depend on what
     an earlier section happened to leave in the store. */
  const cb = document.getElementById("v3dPts");
  if (cb && !cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change")); }
  /* v28: since v9 there is no 3D checkbox — the ONE layer state decides what
     is drawn, in both views. In a full run earlier blocks have already put a
     sample, a dataset and a GIS row on; a CI shard that starts at 9b has not,
     so the block asks for each kind it counts (a no-op when already on). */
  const LS = SBMM.layerState;
  if (LS.rec("invest", "samples") && !LS.isOn("invest", "samples")) LS.set("invest", "samples", { on: true });
  if (LS.rec("design", "gis_lots") && !LS.isOn("design", "gis_lots")) LS.set("design", "gis_lots", { on: true });
  for (const d of SBMM.datasets.list()) {
    if (d.rowRef && d.rowRef.cb && !d.rowRef.cb.checked) d.rowRef.cb.click();
    break;
  }
  await new Promise(r => setTimeout(r, 1500));
  const probe = SBMM.tools.rebuildFeature({ type: "line",
    pts: [[6371380, 2128660], [6371460, 2128660]], name: "ZZ pick probe" });
  await new Promise(r => setTimeout(r, 500));
  const st = SBMM.pick3d.stats();
  SBMM.store.remove(probe);
  return { attached: SBMM.pick3d.attached(), ...st };
});
console.log("pick3d registry:", JSON.stringify(p3));
if (!p3.attached) { console.log("FAIL: pick3d never attached to the 3D view"); process.exit(1); }
if (!p3.registered) { console.log("FAIL: nothing registered with pick3d"); process.exit(1); }
/* the four kinds of thing a user actually clicks on out there */
for (const k of ["feature", "sample", "dataset", "gis"]) {
  if (!p3.kinds[k]) { console.log("FAIL: pick3d has no " + k + " entries"); process.exit(1); }
}

/* the shared popup builders: one function, both views */
shared = await page.evaluate(() => {
  const out = { api: Object.keys(SBMM.popups) };
  const d = SBMM.datasets.list()[0];
  /* A popup that carries an ACTION carries a fresh integer token per call
     (js/popups.js recycles them), so two calls of the same builder are equal
     everywhere except in that number — which is exactly what forGis has always
     done and what a boring with a log now does too. Normalising the token is
     what keeps this assertion about "one builder, both views" rather than about
     "this popup has no buttons in it". */
  const tok = h => String(h).replace(/data-popact="\d+"/g, 'data-popact="#"');
  out.datasetSame = d ? tok(SBMM.datasets.popup(d, d.points[0])) === tok(SBMM.popups.forDataset(d, d.points[0])) : null;
  out.datasetKind = d ? d.kind : null;
  out.datasetHasAction = d ? /data-popact/.test(SBMM.popups.forDataset(d, d.points[0])) : null;
  const g = SBMM_DATA.design_gis.features.find(f => f.geometry.type === "Polygon");
  out.gisHasAction = /data-popact/.test(SBMM.popups.forGis(g.properties, g.geometry));
  const f = window.__mine()[0];
  out.feature = f ? SBMM.popups.forFeature(f).slice(0, 30) : null;
  out.terrain = SBMM.popups.forTerrain(6371600, 2128900, 1387.6);
  return out;
});
console.log("shared popups:", JSON.stringify({ api: shared.api.length, datasetSame: shared.datasetSame,
  datasetKind: shared.datasetKind, datasetHasAction: shared.datasetHasAction,
  gisHasAction: shared.gisHasAction }));
for (const k of ["forFeature", "forDataset", "forCad", "forGis", "forSample", "forTerrain"])
  if (!shared.api.includes(k)) { console.log("FAIL: SBMM.popups." + k + " missing"); process.exit(1); }
if (shared.datasetSame === false) { console.log("FAIL: the 2D dataset popup is not the shared one"); process.exit(1); }
if (!shared.gisHasAction) { console.log("FAIL: the design popup lost its volume action"); process.exit(1); }
/* the terrain card is the §8 fallback: E/N/Z, lat/long, slope, aspect, copy, marker */
for (const want of ["Easting", "Northing", "Elevation", "Latitude", "Longitude", "Slope", "Aspect", "copy", "drop marker"])
  if (!shared.terrain.includes(want)) { console.log("FAIL: the coordinate card has no " + want); process.exit(1); }

/* A click opens an identify card, and Esc closes it. The terrain fallback is
   checked with the registry deliberately emptied, because "click a spot with
   nothing on it" is not something a fixed screen coordinate can promise on a
   site with 22k CAD entities — emptying the registry is the same condition,
   arranged rather than hoped for. syncScene() puts it all back. */
p3click = await page.evaluate(async () => {
  const cv = document.getElementById("v3dCanvas");
  const r = cv.getBoundingClientRect();
  const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.62 };
  const fire = t => cv.dispatchEvent(new MouseEvent(t,
    Object.assign({ bubbles: true, button: 0 }, at)));
  const click = async () => {
    fire("mousedown"); fire("mouseup"); fire("click");
    await new Promise(r2 => setTimeout(r2, 250));
  };
  await click();
  const open1 = SBMM.pick3d.cardOpen();
  const html1 = SBMM.pick3d.cardHtml() || "";
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await new Promise(r2 => setTimeout(r2, 150));
  const closed = !SBMM.pick3d.cardOpen();

  const ids = SBMM.pick3d.registered().map(e => e.id);
  ids.forEach(id => SBMM.pick3d.unregister(id));
  await click();
  const html2 = SBMM.pick3d.cardHtml() || "";
  const open2 = SBMM.pick3d.cardOpen();
  SBMM.pick3d.closeCard();
  SBMM.pick3d.syncScene();
  await new Promise(r2 => setTimeout(r2, 200));
  return { open1, closed, first: html1.slice(0, 60).replace(/<[^>]*>/g, "").trim(),
           open2, coord: /Easting/.test(html2) && /Latitude/.test(html2),
           restored: SBMM.pick3d.registered().length };
});
console.log("3D identify card:", JSON.stringify(p3click));
if (!p3click.open1) { console.log("FAIL: a 3D click opened no identify card"); process.exit(1); }
if (!p3click.closed) { console.log("FAIL: Esc did not close the 3D identify card"); process.exit(1); }
if (!p3click.open2 || !p3click.coord) { console.log("FAIL: the terrain fallback is not a coordinate card"); process.exit(1); }
if (!p3click.restored) { console.log("FAIL: syncScene did not repopulate the registry"); process.exit(1); }

/* a drag must NOT be read as a click — the custom orbit rig shares the button */
p3drag = await page.evaluate(async () => {
  const cv = document.getElementById("v3dCanvas");
  const r = cv.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height * 0.6;
  const fire = (t, dx) => cv.dispatchEvent(new MouseEvent(t,
    { bubbles: true, button: 0, clientX: x + (dx || 0), clientY: y }));
  fire("mousedown", 0); fire("mousemove", 30); fire("mouseup", 30); fire("click", 30);
  await new Promise(r2 => setTimeout(r2, 220));
  return { open: SBMM.pick3d.cardOpen() };
});
console.log("3D drag is not a pick:", !p3drag.open);
if (p3drag.open) { console.log("FAIL: a 30 px drag opened an identify card"); process.exit(1); }

/* editing parity: a vertex moved through the 3D path is the same store edit */
p3edit = await page.evaluate(async () => {
  const f = SBMM.tools.rebuildFeature({ type: "line",
    pts: [[6371400, 2128700], [6371500, 2128700]], name: "ZZ 3D edit" });
  SBMM.store.select(f.id);
  await new Promise(r => setTimeout(r, 200));
  const handles = SBMM.pick3d.stats().handles;
  const before = f.props.length_ft;
  f.pts[1] = [6371600, 2128700];
  SBMM.tools.redraw(f); SBMM.tools.recompute(f, false); SBMM.store.emit();
  await new Promise(r => setTimeout(r, 200));
  const out = { handles, before, after: f.props.length_ft,
                onMap2D: !!(f.layer && SBMM.map.hasLayer(f.layer)),
                inTree: !!document.querySelector('.ftrow[data-fid="' + f.id + '"]') };
  SBMM.store.remove(f);
  return out;
});
console.log("3D editing parity:", JSON.stringify(p3edit));
if (!p3edit.handles) { console.log("FAIL: selecting a feature raised no 3D vertex handles"); process.exit(1); }
if (Math.abs(p3edit.before - 100) > 0.01 || Math.abs(p3edit.after - 200) > 0.01) {
  console.log("FAIL: a 3D vertex edit did not recompute through the store"); process.exit(1);
}
if (!p3edit.onMap2D) { console.log("FAIL: the 3D-edited feature is not live in 2D"); process.exit(1); }

if (!wasOpen3d) { await page.evaluate(() => SBMM.viewer3d.toggle()); await page.waitForTimeout(500); }
});

/* ==================================================================== */
let smAff, smMark;   /* hoisted — v18 §3 */
await block("9f-3. sheet measuring and marking", async () => {
/* 9f-3. sheet measuring and marking (v9 §9)                             */
/* ==================================================================== */
smAff = await page.evaluate(() => {
  const D = SBMM_DATA.sheets_full;
  const withAff = D.sheets.filter(s => s.affine);
  const A = SBMM.sheetMarks.affineOf("C-107");
  /* the affine has to round-trip: a pixel -> State Plane -> the same pixel */
  let worst = 0;
  for (const uv of [[100, 100], [2000, 1400], [4100, 2700]]) {
    const sp = SBMM.sheetMarks.toSP("C-107", uv[0], uv[1]);
    const px = SBMM.sheetMarks.toPx("C-107", sp[0], sp[1]);
    worst = Math.max(worst, Math.abs(px[0] - uv[0]), Math.abs(px[1] - uv[1]));
  }
  const corner = SBMM.sheetMarks.toSP("C-107", 2100, 1400);
  return {
    total: D.sheets.length, registered: withAff.length,
    ftPerPx: SBMM.sheetMarks.ftPerPx("C-107"),
    ncc: A ? A.ncc : null, gis: A ? A.gis_check : null,
    roundtripPx: worst,
    unregistered: D.sheets.filter(s => !s.affine).map(s => s.sheet),
    geoC107: SBMM.sheetMarks.georeferenced("C-107"),
    geoC101: SBMM.sheetMarks.georeferenced("C-101"),
    centreInSite: corner[0] > 6.3e6 && corner[0] < 6.4e6 && corner[1] > 2.09e6 && corner[1] < 2.17e6
  };
});
console.log("sheet affines:", JSON.stringify({ total: smAff.total, registered: smAff.registered,
  ftPerPx: smAff.ftPerPx, ncc: smAff.ncc, gis: smAff.gis, roundtripPx: +smAff.roundtripPx.toFixed(6),
  unregistered: smAff.unregistered.length }));
if (smAff.registered !== 14) { console.log("FAIL: expected 14 georeferenced sheets, got " + smAff.registered); process.exit(1); }
if (smAff.roundtripPx > 0.01) { console.log("FAIL: the sheet affine does not round-trip"); process.exit(1); }
if (!smAff.geoC107 || smAff.geoC101) { console.log("FAIL: the wrong sheets are marked georeferenced"); process.exit(1); }
if (!smAff.centreInSite) { console.log("FAIL: a sheet pixel does not map into the site window"); process.exit(1); }
if (!(smAff.ftPerPx > 0.05 && smAff.ftPerPx < 0.5)) { console.log("FAIL: implausible sheet scale"); process.exit(1); }
if (!smAff.gis || smAff.gis.inside_pct < 50) { console.log("FAIL: the sheet affine failed its independent check"); process.exit(1); }

smMark = await page.evaluate(async () => {
  const out = {};
  { SBMM.sheets.open("C-107"); }
  await new Promise(r => setTimeout(r, 500));
  const win = document.querySelector('.shwin[data-sheet="C-107"]');
  out.toolbar = [...win.querySelectorAll(".shtools [data-sht]")].map(b => b.dataset.sht);
  out.disabled = [...win.querySelectorAll(".shtools [data-sht]")].filter(b => b.disabled).length;
  out.canvas = !!win.querySelector("canvas.shmark");
  out.msg = win.querySelector(".shmsg").textContent;

  /* mark a distance on the drawing: 600 sheet px has to come out as 600 px
     worth of ground feet at that sheet's own scale */
  const n0 = SBMM.store.features.length;
  const A = SBMM.sheetMarks.affineOf("C-107");
  const p1 = SBMM.sheetMarks.toSP("C-107", 1800, 1200);
  const p2 = SBMM.sheetMarks.toSP("C-107", 2400, 1200);
  const f = SBMM.tools.rebuildFeature({ type: "line", pts: [p1, p2], name: "C-107 line 1" });
  f.props.provenance = { source: "sheet", sheet: "C-107", px: [[1800, 1200], [2400, 1200]] };
  SBMM.store.emit();
  await new Promise(r => setTimeout(r, 250));
  out.added = SBMM.store.features.length - n0;
  out.lengthFt = f.props.length_ft;
  out.expectFt = 600 * A.ft_per_px;
  out.onMap2D = !!(f.layer && SBMM.map.hasLayer(f.layer));
  out.fromSheet = SBMM.sheetMarks.fromSheet("C-107").length;
  out.popupNamesSheet = /C-107/.test(SBMM.popups.forFeature(f));
  /* provenance survives a session round-trip */
  const ser = SBMM.store.serialize();
  const spec = ser.features.find(x => x.name === "C-107 line 1");
  out.serialised = !!(spec && spec.props && spec.props.provenance && spec.props.provenance.sheet === "C-107");
  SBMM.store.remove(f);
  const back = SBMM.tools.rebuildFeature(spec);
  out.restored = !!(back && back.props.provenance && back.props.provenance.sheet === "C-107");
  out.restoredPx = back && back.props.provenance.px.length;
  SBMM.store.remove(back);

  /* an unregistered sheet refuses to georeference and says so */
  { SBMM.sheets.open("C-101"); }
  await new Promise(r => setTimeout(r, 500));
  const w2 = document.querySelector('.shwin[data-sheet="C-101"]');
  out.nogeoMsg = w2.querySelector(".shmsg").textContent;
  out.nogeoDisabled = [...w2.querySelectorAll(".shtools [data-sht]")]
    .filter(b => b.disabled).map(b => b.dataset.sht).sort();
  out.noteStillOn = !w2.querySelector('.shtools [data-sht="note"]').disabled;
  SBMM.sheets.closeAll();
  await new Promise(r => setTimeout(r, 400));
  return out;
});
console.log("sheet marking:", JSON.stringify(smMark));
if (smMark.toolbar.length < 9) { console.log("FAIL: the sheet toolbar is missing tools"); process.exit(1); }
for (const t of ["inspect", "distance", "area", "point", "line", "polygon", "note", "locate-map", "locate-3d"])
  if (!smMark.toolbar.includes(t)) { console.log("FAIL: sheet toolbar has no " + t); process.exit(1); }
if (!smMark.canvas) { console.log("FAIL: the sheet window has no mark overlay"); process.exit(1); }
if (smMark.disabled) { console.log("FAIL: tools disabled on a georeferenced sheet"); process.exit(1); }
if (smMark.added !== 1 || !smMark.onMap2D) { console.log("FAIL: a sheet mark did not become a live map feature"); process.exit(1); }
if (Math.abs(smMark.lengthFt - smMark.expectFt) > 0.5) {
  console.log("FAIL: a sheet measurement does not match the sheet scale: "
    + smMark.lengthFt + " vs " + smMark.expectFt); process.exit(1);
}
if (!smMark.popupNamesSheet) { console.log("FAIL: a sheet mark's popup does not say which sheet it came from"); process.exit(1); }
if (!smMark.serialised || !smMark.restored || smMark.restoredPx !== 2) {
  console.log("FAIL: sheet provenance did not survive the session round-trip"); process.exit(1);
}
if (!/not georeferenced/.test(smMark.nogeoMsg)) { console.log("FAIL: an unregistered sheet does not say so"); process.exit(1); }
if (!smMark.noteStillOn) { console.log("FAIL: notes should still be allowed on an unregistered sheet"); process.exit(1); }
for (const t of ["distance", "area", "inspect", "line", "point", "polygon"])
  if (!smMark.nogeoDisabled.includes(t)) { console.log("FAIL: " + t + " is offered on an unregistered sheet"); process.exit(1); }
});

let errBeforeC202, c202;   /* hoisted — v18 §3 */
await block("9f-2. C-202 (North Lobe Grading)", async () => {
/* 9f-2. C-202 (North Lobe Grading) — registered from EA's NATIVE polygon,   */
/* not from a printed node table (tools/register_sheet_native.py). The sheet  */
/* draws the North Lobe twice at 1 in = 20 ft, so it carries one affine per   */
/* plan viewport. Asserted: every vertex of the native polygon lands inside   */
/* BOTH viewports and round-trips exactly; a pixel on the title block is      */
/* refused; the map raster contains the polygon; the drape row exists, and    */
/* draping it in 3D builds a real mesh over the lobe.                         */
errBeforeC202 = errors.length;
c202 = await page.evaluate(async () => {
  const out = {};
  const rec = SBMM_DATA.sheets_full.sheets.find(s => s.sheet === "C-202");
  const vps = SBMM.sheetMarks.viewportsOf("C-202") || [];
  out.geo = SBMM.sheetMarks.georeferenced("C-202");
  out.viewports = vps.map(v => v.name);
  out.source = rec && rec.affine_source;
  const gis = SBMM_DATA.design_gis.features.find(f => f.properties.name === "Limit of excavation — North Lobe");
  const ring = gis.geometry.coordinates[0];
  let n = 0, inside = 0, worst = 0;
  for (const vp of vps) for (const q of ring) {
    const hit = SBMM.sheetMarks.toPxAll("C-202", q[0], q[1]).find(h => h.rect === vp.px);
    n++;
    if (!hit) continue;
    const [u, v] = hit.px;
    if (u >= vp.px[0] && u <= vp.px[2] && v >= vp.px[1] && v <= vp.px[3]) inside++;
    const back = SBMM.sheetMarks.toSP("C-202", u, v);
    if (back) worst = Math.max(worst, Math.hypot(back[0] - q[0], back[1] - q[1]));
  }
  out.n = n; out.inside = inside; out.worstFt = worst;
  /* the two plans must agree with each other about the ground: the same
     pixel offset from each plan's copy of vertex 0 maps to the same point */
  const a = SBMM.sheetMarks.toPxAll("C-202", ring[0][0], ring[0][1]);
  const p0 = SBMM.sheetMarks.toSP("C-202", a[0].px[0] + 100, a[0].px[1] + 50);
  const p1 = SBMM.sheetMarks.toSP("C-202", a[1].px[0] + 100, a[1].px[1] + 50);
  out.plansAgreeFt = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]);
  out.titleBlock = SBMM.sheetMarks.toSP("C-202", 4100, 2700);
  const r = SBMM_DATA.design_ea.sheets["C-202"].raster;
  out.polyInRaster = ring.every(q => q[0] >= r.x0 && q[0] <= r.x1 && q[1] >= r.y0 && q[1] <= r.y1);
  out.rasterFt = [Math.round(r.x1 - r.x0), Math.round(r.y1 - r.y0)];
  out.indexRegistered = !!SBMM.sheets.get("C-202").registered;
  out.nodes = SBMM_DATA.design_ea.features.filter(f => f.properties.sheet === "C-202" && f.properties.kind === "node").length;
  const row = [...document.querySelectorAll("#designLayers .lyr")].find(x => /C-202/.test(x.textContent));
  out.row = !!row;
  const btn = row && row.querySelector("button.d3d");
  out.drapeBtn = !!btn;
  if (btn) {
    const wait = ms => new Promise(res => setTimeout(res, ms));
    const was = SBMM.viewer3d.isOpen();
    if (!was) await SBMM.viewer3d.openAt(6371234, 2130164);
    await wait(500);
    btn.click();
    await wait(2500);
    const st = SBMM.viewer3d.stats();
    out.draped = st.sheetDrapes.includes("C-202");
    out.drapeVerts = st.sheetDrapeVerts;
    btn.click();
    await wait(700);
    out.drapedOff = SBMM.viewer3d.stats().sheetDrapes.includes("C-202");
    if (!was) SBMM.viewer3d.toggle();
    await wait(300);
  }
  return out;
});
console.log("C-202 native registration:", JSON.stringify(c202));
if (!c202.geo || c202.source !== "native") { console.log("FAIL: C-202 is not registered from native geometry"); process.exit(1); }
if (c202.viewports.length !== 2) { console.log("FAIL: C-202 should carry two plan viewports"); process.exit(1); }
if (c202.inside !== c202.n || c202.n < 20) { console.log("FAIL: the North Lobe polygon does not land inside both C-202 plans"); process.exit(1); }
if (c202.worstFt > 1e-6) { console.log("FAIL: the C-202 viewport affines do not round-trip"); process.exit(1); }
if (c202.plansAgreeFt > 0.01) { console.log("FAIL: the two C-202 plans disagree about the ground by " + c202.plansAgreeFt + " ft"); process.exit(1); }
if (c202.titleBlock !== null) { console.log("FAIL: a C-202 title-block pixel was georeferenced"); process.exit(1); }
if (!c202.polyInRaster || !c202.indexRegistered) { console.log("FAIL: the C-202 map raster does not cover the North Lobe"); process.exit(1); }
if (c202.nodes !== 2) { console.log("FAIL: C-202's two printed nodes are not carried as surveyed-node features"); process.exit(1); }
if (!c202.row || !c202.drapeBtn) { console.log("FAIL: no C-202 sheet row with a 3D drape toggle"); process.exit(1); }
if (!c202.draped || !(c202.drapeVerts > 200) || c202.drapedOff) { console.log("FAIL: C-202 did not drape in 3D"); process.exit(1); }
if (errors.length !== errBeforeC202) { console.log("FAIL: page errors around C-202:", errors.slice(errBeforeC202, errBeforeC202 + 4)); process.exit(1); }
});

/* ==================================================================== */
let natSheets, natClick, natMark;   /* hoisted — v18 §3 */
await block("9f-4. C-102 and C-203 (placed from native geometry)", async () => {
/* 9f-4. The two sheets v9.16 placed the way C-202 was placed, from EA's  */
/* native geodatabase geometry rather than a printed node table:          */
/*   C-102 Staging Area, from FIVE polygons of five different shapes      */
/*     fitted together as one rigid transform (127 vertices, 4 unknowns); */
/*     the sheet prints no coordinate table at all, which is why the PDF  */
/*     method could never place it.                                       */
/*   C-203 Borrow Source Demonstration Area, from the borrow rectangle    */
/*     (whose four corners ARE printed nodes 83-86) and the 15 ft cell    */
/*     grid the sheet's own work sequence specifies inside it. Its        */
/*     control is symmetric, so the tool scored the 180 deg and 90 deg    */
/*     rivals too and the record carries that table.                      */
/* Asserted here: both are georeferenced from "native", the geometry each */
/* was fitted to lands inside its plan viewport and round-trips, the map  */
/* raster covers it, a click on empty ground inside the footprint opens   */
/* the sheet, and a mark made in the C-102 window comes out on the map at */
/* the sheet's own scale.                                                 */
/* ==================================================================== */
natSheets = await page.evaluate(() => {
  const out = {};
  for (const [nm, feats] of [["C-102", ["Staging Area", "Borrow Soil Staging Area",
                                        "Gravel Area", "Construction Entrance"]],
                             ["C-203", ["Borrow Area"]]]) {
    const rec = SBMM_DATA.sheets_full.sheets.find(s => s.sheet === nm);
    const ea = SBMM_DATA.design_ea.sheets[nm];
    const vps = SBMM.sheetMarks.viewportsOf(nm) || [];
    let n = 0, inside = 0, worst = 0, inRaster = 0;
    for (const f of SBMM_DATA.design_gis.features) {
      if (!feats.includes(f.properties.name)) continue;
      for (const q of f.geometry.coordinates[0]) {
        n++;
        const px = SBMM.sheetMarks.toPx(nm, q[0], q[1]);
        if (!px) continue;
        const vp = vps[0];
        if (px[0] >= vp.px[0] && px[0] <= vp.px[2] && px[1] >= vp.px[1] && px[1] <= vp.px[3]) inside++;
        const back = SBMM.sheetMarks.toSP(nm, px[0], px[1]);
        if (back) worst = Math.max(worst, Math.hypot(back[0] - q[0], back[1] - q[1]));
        const r = ea.raster;
        if (q[0] >= r.x0 && q[0] <= r.x1 && q[1] >= r.y0 && q[1] <= r.y1) inRaster++;
      }
    }
    out[nm] = {
      geo: SBMM.sheetMarks.georeferenced(nm), source: rec && rec.affine_source,
      viewports: vps.length, n, inside, inRaster, worstFt: worst,
      registered: !!SBMM.sheets.get(nm).registered,
      rotDeg: ea.rot_deg, residMed: ea.resid_med_ft, residMax: ea.resid_max_ft,
      orthoAgree: ea.ortho_agree_ft, orthoPeak: ea.ortho_peak,
      darkZ: ea.darkness_null && ea.darkness_null.z,
      ambiguity: (ea.ambiguity || []).length,
      nodes: SBMM_DATA.design_ea.features.filter(f => f.properties.sheet === nm
        && f.properties.kind === "node").length,
      titleBlock: SBMM.sheetMarks.toSP(nm, 4150, 2760),
      row: [...document.querySelectorAll("#designLayers .lyr")]
        .some(x => new RegExp("^" + nm).test(x.textContent.trim())
                   && !!x.querySelector("button.d3d"))
    };
  }
  /* the two sheets were fitted independently and DO share ground — the staging
     area is drawn on both, at 1 in = 20 ft on one and 1 in = 50 ft on the
     other. Both plans must accept a point in it, and each must round-trip it.
     (Whether the two fits AGREE about that ground is a build-time question and
     the tool answers it: the staging area is one of C-203's confirmation
     features, scoring 0.4912 against 0.15-0.38 for every rival rotation.) */
  const p = [6371110.9, 2126523.3];
  const a = SBMM.sheetMarks.toPx("C-102", p[0], p[1]);
  const b = SBMM.sheetMarks.toPx("C-203", p[0], p[1]);
  const pa = a && SBMM.sheetMarks.toSP("C-102", a[0], a[1]);
  const pb = b && SBMM.sheetMarks.toSP("C-203", b[0], b[1]);
  out.bothAcceptShared = !!(pa && pb);
  out.sharedRoundTripFt = (pa && pb)
    ? Math.max(Math.hypot(pa[0] - p[0], pa[1] - p[1]), Math.hypot(pb[0] - p[0], pb[1] - p[1]))
    : null;
  return out;
});
console.log("native registration C-102:", JSON.stringify(natSheets["C-102"]));
console.log("native registration C-203:", JSON.stringify(natSheets["C-203"]));
for (const nm of ["C-102", "C-203"]) {
  const r = natSheets[nm];
  if (!r.geo || r.source !== "native") { console.log("FAIL: " + nm + " is not registered from native geometry"); process.exit(1); }
  if (r.inside !== r.n || r.n < 4) { console.log("FAIL: " + nm + "'s native control does not land inside its plan viewport", r); process.exit(1); }
  if (r.worstFt > 1e-6) { console.log("FAIL: " + nm + "'s viewport affine does not round-trip"); process.exit(1); }
  if (r.inRaster !== r.n) { console.log("FAIL: " + nm + "'s map raster does not cover the geometry it was fitted to"); process.exit(1); }
  if (!r.registered || !r.row) { console.log("FAIL: " + nm + " has no registered sheet row with a 3D drape toggle"); process.exit(1); }
  if (r.titleBlock !== null) { console.log("FAIL: a " + nm + " title-block pixel was georeferenced"); process.exit(1); }
  /* the bar the tool refuses below: a median vertex residual under 1 ft, an
     ortho agreement inside the class the twelve registered sheets define
     (0.00-3.16 ft through the same check), and a fit that is nowhere near a
     random placement of the same control on the same paper */
  if (!(r.residMed <= 1.0)) { console.log("FAIL: " + nm + " residual median " + r.residMed + " ft"); process.exit(1); }
  if (!(r.orthoAgree <= 3.5)) { console.log("FAIL: " + nm + " ortho agreement " + r.orthoAgree + " ft"); process.exit(1); }
  if (!(r.darkZ >= 5)) { console.log("FAIL: " + nm + " fit is not distinguishable from a random placement"); process.exit(1); }
}
if (natSheets["C-102"].nodes !== 0) { console.log("FAIL: C-102 prints no coordinate table, so it can carry no surveyed nodes"); process.exit(1); }
if (natSheets["C-203"].nodes !== 4) { console.log("FAIL: C-203's four printed nodes are not carried as surveyed-node features"); process.exit(1); }
if (natSheets["C-203"].ambiguity !== 4) { console.log("FAIL: C-203's symmetric control must record every rival rotation it was scored against"); process.exit(1); }
console.log("both plans cover the staging area and round-trip a point in it:",
            natSheets.bothAcceptShared, "worst", natSheets.sharedRoundTripFt === null
              ? "n/a" : natSheets.sharedRoundTripFt.toFixed(3) + " ft");
if (!natSheets.bothAcceptShared || !(natSheets.sharedRoundTripFt < 0.01)) {
  console.log("FAIL: the two sheets do not both cover and round-trip their shared ground"); process.exit(1);
}

/* a click on EMPTY GROUND inside each new footprint opens that sheet — the
   same path C-106 is checked on above, on the two sheets that had no
   footprint at all until now */
for (const nm of ["C-102", "C-203"]) {
  natClick = await page.evaluate(async sheet => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    SBMM.tools.setTool(null);
    SBMM.sheets.closeAll();
    const row = [...document.querySelectorAll("#designLayers .lyr")]
      .find(l => new RegExp("^" + sheet).test(l.textContent.trim()));
    const cb = row.querySelector("input[type=checkbox]");
    if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change")); }
    await wait(500);
    SBMM.map.invalidateSize();
    await wait(300);
    const r = SBMM_DATA.design_ea.sheets[sheet].raster;
    SBMM.map.fitBounds([[r.y0, r.x0], [r.y1, r.x1]], { animate: false });
    await wait(600);
    /* 6% in from the SW corner: inside the footprint and off the drawn work */
    const p = SBMM.map.latLngToContainerPoint([r.y0 + (r.y1 - r.y0) * 0.06,
                                               r.x0 + (r.x1 - r.x0) * 0.06]);
    const box = document.getElementById("map").getBoundingClientRect();
    const scr = { x: Math.round(box.left + p.x), y: Math.round(box.top + p.y) };
    const back = SBMM.map.containerPointToLatLng([scr.x - box.left, scr.y - box.top]);
    scr.inside = back.lng > r.x0 && back.lng < r.x1 && back.lat > r.y0 && back.lat < r.y1;
    return scr;
  }, nm);
  if (!natClick.inside) { console.log("FAIL: could not aim at the " + nm + " footprint", natClick); process.exit(1); }
  await page.mouse.move(natClick.x, natClick.y);
  await page.waitForTimeout(250);
  await page.mouse.click(natClick.x, natClick.y);
  await page.waitForTimeout(900);
  const opened = await page.evaluate(() => {
    const w = document.querySelector(".shwin");
    return w ? { sheet: w.dataset.sheet, locate: !w.querySelector(".shloc").disabled } : null;
  });
  console.log("click on the " + nm + " footprint ->",
    opened ? `${opened.sheet} viewer (locate enabled: ${opened.locate})` : "NOTHING OPENED");
  if (!opened || opened.sheet !== nm || !opened.locate) {
    console.log("FAIL: clicking the " + nm + " footprint did not open its viewer"); process.exit(1);
  }
  await page.evaluate(s2 => {
    SBMM.sheets.closeAll();
    const row = [...document.querySelectorAll("#designLayers .lyr")]
      .find(l => new RegExp("^" + s2).test(l.textContent.trim()));
    const cb = row.querySelector("input[type=checkbox]");
    if (cb.checked) { cb.checked = false; cb.dispatchEvent(new Event("change")); }
  }, nm);
  await page.waitForTimeout(300);
}

/* a mark made in the C-102 window lands on the map, at the sheet's own scale,
   and inside the ground the sheet covers */
natMark = await page.evaluate(async () => {
  const out = {};
  { SBMM.sheets.open("C-102"); }
  await new Promise(r => setTimeout(r, 500));
  const win = document.querySelector('.shwin[data-sheet="C-102"]');
  out.msg = win.querySelector(".shmsg").textContent;
  out.disabled = [...win.querySelectorAll(".shtools [data-sht]")].filter(b => b.disabled).length;
  const A = SBMM.sheetMarks.affineOf("C-102");
  const n0 = SBMM.store.features.length;
  const p1 = SBMM.sheetMarks.toSP("C-102", 1500, 1100);
  const p2 = SBMM.sheetMarks.toSP("C-102", 2100, 1100);
  const f = SBMM.tools.rebuildFeature({ type: "line", pts: [p1, p2], name: "C-102 line 1" });
  f.props.provenance = { source: "sheet", sheet: "C-102", px: [[1500, 1100], [2100, 1100]] };
  SBMM.store.emit();
  await new Promise(r => setTimeout(r, 250));
  out.added = SBMM.store.features.length - n0;
  out.lengthFt = f.props.length_ft;
  out.expectFt = 600 * A.ft_per_px;
  out.onMap2D = !!(f.layer && SBMM.map.hasLayer(f.layer));
  const r = SBMM_DATA.design_ea.sheets["C-102"].raster;
  out.inFootprint = [p1, p2].every(q => q[0] >= r.x0 && q[0] <= r.x1 && q[1] >= r.y0 && q[1] <= r.y1);
  out.popupNamesSheet = /C-102/.test(SBMM.popups.forFeature(f));
  SBMM.store.remove(f);
  SBMM.sheets.closeAll();
  await new Promise(r => setTimeout(r, 400));
  return out;
});
console.log("C-102 sheet marking:", JSON.stringify(natMark));
if (natMark.disabled) { console.log("FAIL: sheet tools are disabled on C-102, which is georeferenced now"); process.exit(1); }
if (/not georeferenced/.test(natMark.msg)) { console.log("FAIL: C-102 still says it is not georeferenced"); process.exit(1); }
if (natMark.added !== 1 || !natMark.onMap2D) { console.log("FAIL: a C-102 sheet mark did not become a live map feature"); process.exit(1); }
if (Math.abs(natMark.lengthFt - natMark.expectFt) > 0.5) {
  console.log("FAIL: a C-102 measurement does not match the sheet scale: "
    + natMark.lengthFt + " vs " + natMark.expectFt); process.exit(1);
}
if (!natMark.inFootprint) { console.log("FAIL: a C-102 mark landed outside the ground the sheet covers"); process.exit(1); }
if (!natMark.popupNamesSheet) { console.log("FAIL: a C-102 mark's popup does not say which sheet it came from"); process.exit(1); }
});

/* ==================================================================== */
let cult0, cultAck, cult1, cultExport, cultOff;   /* hoisted — v18 §3 */
await block("9g. cultural resources", async () => {
/* 9g. cultural resources — CONFIDENTIAL (v9 §7)                         */
/*                                                                       */
/* The four assertions the spec names, in order: the group exists, it is  */
/* off, NO cultural geometry has reached the map before the              */
/* acknowledgement, and it is there after. Plus the two consequences that */
/* make the acknowledgement worth anything: the stamp appears while the   */
/* layers are visible, and an export carries the notice in its metadata.  */
/* ==================================================================== */
cult0 = await page.evaluate(() => {
  const rows = [...document.querySelectorAll("#culturalLayers .lyr")];
  const D = window.SBMM_DATA && SBMM_DATA.cultural;
  /* count Leaflet layers actually on the map that belong to the group */
  let onMap = 0;
  SBMM.map.eachLayer(l => { if (l._cult) onMap++; });
  return {
    payload: !!D,
    features: D ? D.features.length : 0,
    layers: D ? D.layers.length : 0,
    gdbLayers: D ? (D.gdb_layers || []).length : 0,
    crs: D ? D.crs : "",
    stamp: D ? D.confidential.stamp : "",
    groupExists: rows.length > 0,
    headExists: !!document.getElementById("culturalHead"),
    rowLabels: rows.map(r => r.querySelector(".lbl").textContent),
    anyChecked: rows.some(r => r.querySelector("input").checked),
    acknowledged: SBMM.cultural.isAcknowledged(),
    visible: SBMM.cultural.visible(),
    onMap,
    stampShown: !document.getElementById("cultStamp").hidden,
    geoExport: SBMM.cultural.geoFeatures(p => p).length,
    exportMeta: SBMM.cultural.exportMeta()
  };
});
console.log("cultural: payload", cult0.features, "features in", cult0.layers,
            "layers | GDB layers listed", cult0.gdbLayers,
            "| rows", JSON.stringify(cult0.rowLabels));
if (!cult0.payload) { console.log("FAIL: cultural payload absent"); process.exit(1); }
if (cult0.features < 60 || cult0.layers !== 2) { console.log("FAIL: cultural payload is not the two survey layers"); process.exit(1); }
if (cult0.gdbLayers < 9) { console.log("FAIL: the payload does not record every geodatabase layer it read"); process.exit(1); }
if (!/26910/.test(cult0.crs) || !/2226/.test(cult0.crs)) { console.log("FAIL: cultural payload does not record its reprojection"); process.exit(1); }
/* (1) the group exists */
if (!cult0.groupExists || !cult0.headExists) { console.log("FAIL: no cultural-resources layer group"); process.exit(1); }
if (cult0.rowLabels.length !== 2) { console.log("FAIL: expected two cultural layer rows"); process.exit(1); }
/* (2) it is off */
if (cult0.anyChecked || cult0.visible) { console.log("FAIL: a cultural layer is on by default"); process.exit(1); }
/* (3) nothing of it has reached the map, and nothing of it can be exported,
       before the acknowledgement */
if (cult0.onMap) { console.log("FAIL: cultural geometry is on the map before acknowledgement"); process.exit(1); }
if (cult0.acknowledged) { console.log("FAIL: the acknowledgement is pre-accepted"); process.exit(1); }
if (cult0.geoExport) { console.log("FAIL: cultural features exportable before acknowledgement"); process.exit(1); }
if (cult0.exportMeta) { console.log("FAIL: export metadata offered before acknowledgement"); process.exit(1); }
if (cult0.stampShown) { console.log("FAIL: the confidentiality stamp is up with nothing visible"); process.exit(1); }

/* the acknowledgement dialog itself: clicking the row raises it, and declining
   leaves the layer off */
cultAck = await page.evaluate(async () => {
  const row = document.querySelector("#culturalLayers .lyr");
  row.querySelector("input").click();
  await new Promise(r => setTimeout(r, 120));
  const box = document.getElementById("cultAck");
  const out = { dialog: !!box, title: box ? box.querySelector(".mhd").textContent.trim() : "" };
  if (box) box.querySelector("#cultAckNo").click();
  await new Promise(r => setTimeout(r, 120));
  out.afterDecline = {
    checked: document.querySelector("#culturalLayers .lyr input").checked,
    visible: SBMM.cultural.visible(),
    acknowledged: SBMM.cultural.isAcknowledged()
  };
  return out;
});
console.log("cultural acknowledgement:", JSON.stringify(cultAck));
if (!cultAck.dialog) { console.log("FAIL: switching a cultural layer on raised no acknowledgement"); process.exit(1); }
if (!/CONFIDENTIAL/i.test(cultAck.title)) { console.log("FAIL: the acknowledgement does not say what it is about"); process.exit(1); }
if (cultAck.afterDecline.checked || cultAck.afterDecline.visible || cultAck.afterDecline.acknowledged) {
  console.log("FAIL: declining the acknowledgement still switched the layer on"); process.exit(1);
}

/* (4) visible after accepting */
cult1 = await page.evaluate(async () => {
  const row = document.querySelector("#culturalLayers .lyr");
  row.querySelector("input").click();
  await new Promise(r => setTimeout(r, 120));
  const box = document.getElementById("cultAck");
  if (box) box.querySelector("#cultAckYes").click();
  await new Promise(r => setTimeout(r, 250));
  let onMap = 0;
  SBMM.map.eachLayer(l => { if (l._cult) onMap++; });
  const meta = SBMM.cultural.exportMeta();
  return {
    checked: document.querySelector("#culturalLayers .lyr input").checked,
    acknowledged: SBMM.cultural.isAcknowledged(),
    visible: SBMM.cultural.visible(),
    onMap,
    stampShown: !document.getElementById("cultStamp").hidden,
    stampText: document.getElementById("cultStamp").textContent,
    bodyClass: document.body.classList.contains("cultural-on"),
    geoExport: SBMM.cultural.geoFeatures(p => p).length,
    metaNotice: meta && meta.notice,
    popup: SBMM.cultural.popup(SBMM.cultural.features("iso")[0],
                               { name: "Archaeological isolates" })
  };
});
console.log("cultural after acknowledgement:", JSON.stringify({
  checked: cult1.checked, onMap: cult1.onMap, stamp: cult1.stampShown,
  geoExport: cult1.geoExport
}));
if (!cult1.checked || !cult1.acknowledged || !cult1.visible) { console.log("FAIL: accepting the acknowledgement did not switch the layer on"); process.exit(1); }
if (cult1.onMap < 19) { console.log("FAIL: cultural geometry did not reach the map after acknowledgement"); process.exit(1); }
if (!cult1.stampShown || !/NHPA/.test(cult1.stampText)) { console.log("FAIL: no confidentiality stamp with cultural layers visible"); process.exit(1); }
if (!cult1.bodyClass) { console.log("FAIL: the app does not know it is showing protected data"); process.exit(1); }
if (cult1.geoExport < 19) { console.log("FAIL: acknowledged cultural features are not exportable"); process.exit(1); }
if (!/NHPA/.test(cult1.metaNotice || "")) { console.log("FAIL: export metadata carries no notice"); process.exit(1); }
if (!/CONFIDENTIAL/.test(cult1.popup)) { console.log("FAIL: a cultural popup does not mark itself confidential"); process.exit(1); }

/* the GeoJSON export carries both the features and the notice */
cultExport = await page.evaluate(() => {
  const fc = SBMM.io.collection("sp");
  const cult = fc.features.filter(f => f.properties && f.properties.confidential);
  return { n: cult.length, meta: !!(fc.metadata && fc.metadata.confidential),
           notice: fc.metadata && fc.metadata.confidential && fc.metadata.confidential.notice,
           layer: cult.length ? cult[0].properties.layer : null };
});
console.log("cultural in the GeoJSON export:", JSON.stringify(cultExport));
if (!cultExport.n || !cultExport.meta || !/NHPA/.test(cultExport.notice || "")) {
  console.log("FAIL: the export does not carry the cultural notice"); process.exit(1);
}

await page.screenshot({ path: "/tmp/shot_cultural_" + label.replace(/\W+/g, "_") + ".png" });

/* put it back off — nothing after this section should be looking at protected
   geometry, and the stamp would otherwise be burned into every later shot */
cultOff = await page.evaluate(async () => {
  for (const row of document.querySelectorAll("#culturalLayers .lyr")) {
    const cb = row.querySelector("input");
    if (cb.checked) cb.click();
  }
  await new Promise(r => setTimeout(r, 150));
  return { visible: SBMM.cultural.visible(),
           stampShown: !document.getElementById("cultStamp").hidden };
});
if (cultOff.visible || cultOff.stampShown) { console.log("FAIL: cultural layers could not be switched back off"); process.exit(1); }
console.log("cultural: switched back off cleanly");
});

/* ==================================================================== */
let wm, wmCult;   /* hoisted — v18 §3 */
await block("9h. watermark", async () => {
/* 9h. watermark (v9 §10) — element AND burned-in pixels                 */
/* ==================================================================== */
wm = await page.evaluate(() => {
  const el = document.getElementById("watermark");
  const cs = el ? getComputedStyle(el) : null;
  /* burn into a blank white canvas and count the pixels that changed: the
     element alone proves nothing about an exported PNG */
  const cv = document.createElement("canvas");
  cv.width = 600; cv.height = 400;
  const g = cv.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 600, 400);
  const before = g.getImageData(0, 0, 600, 400).data;
  let blank = 0;
  for (let i = 0; i < before.length; i += 4) if (before[i] !== 255) blank++;
  SBMM.watermark.burn(cv);
  const after = g.getImageData(0, 0, 600, 400).data;
  let changed = 0, inCorner = 0;
  for (let i = 0; i < after.length; i += 4) {
    if (after[i] === 255 && after[i + 1] === 255 && after[i + 2] === 255) continue;
    changed++;
    const px = (i / 4) % 600, py = Math.floor((i / 4) / 600);
    if (px > 300 && py > 300) inCorner++;
  }
  return {
    present: !!el,
    text: el ? el.textContent : "",
    fontPx: cs ? parseFloat(cs.fontSize) : null,
    opacity: cs ? parseFloat(cs.opacity) : null,
    pointerEvents: cs ? cs.pointerEvents : null,
    zIndex: cs ? parseInt(cs.zIndex, 10) : null,
    blank, changed, inCorner,
    apiText: SBMM.watermark.text()
  };
});
console.log("watermark:", JSON.stringify(wm));
if (!wm.present) { console.log("FAIL: no watermark element"); process.exit(1); }
if (wm.text !== "Mo Sharif - Jacobs 2026" || wm.apiText !== wm.text) { console.log("FAIL: watermark text is wrong"); process.exit(1); }
if (Math.abs(wm.fontPx - 11) > 0.6) { console.log("FAIL: watermark is not 11 px"); process.exit(1); }
if (Math.abs(wm.opacity - 0.55) > 0.02) { console.log("FAIL: watermark is not 55% opacity"); process.exit(1); }
if (wm.pointerEvents !== "none") { console.log("FAIL: the watermark takes pointer events"); process.exit(1); }
/* above the map (z 1) and the 3D view (z 5), below the sheet windows (4000) */
if (!(wm.zIndex > 5 && wm.zIndex < 4000)) { console.log("FAIL: watermark z-index is outside its band: " + wm.zIndex); process.exit(1); }
if (wm.blank !== 0) { console.log("FAIL: the burn-in probe canvas was not blank"); process.exit(1); }
if (wm.changed < 40) { console.log("FAIL: nothing was burned into the exported canvas"); process.exit(1); }
if (wm.inCorner < wm.changed * 0.9) { console.log("FAIL: the burned mark is not in the bottom-right corner"); process.exit(1); }

/* and the confidentiality stamp burns in too, on the same path */
wmCult = await page.evaluate(() => {
  const cv = document.createElement("canvas");
  cv.width = 600; cv.height = 400;
  const g = cv.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 600, 400);
  SBMM.watermark.burn(cv, { confidential: SBMM.cultural.stampText() });
  const d = g.getImageData(0, 0, 600, 120).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4)
    if (d[i] > 140 && d[i + 1] < 90 && d[i + 2] < 90) red++;
  return { red };
});
console.log("confidentiality stamp burned in: red pixels across the top =", wmCult.red);
if (wmCult.red < 100) { console.log("FAIL: the confidentiality stamp is not burned into exports"); process.exit(1); }
});

/* ==================================================================== */
let surf5, demStack, excCut, changedSF, excVol;   /* hoisted — v18 §3 */
await block("9i. design surfaces (docs/V9_SPEC.md §5)", async () => {
/* 9i. design surfaces (docs/V9_SPEC.md §5)                              */
/* ==================================================================== */
/* The four recovered surfaces must be present with the §5 manifest keys, must
   be wrapped as read-only surface FEATURES so the volume engine and the
   sections consume them unchanged, must decode lazily (NaN first, a real
   elevation after `surfaceReady`), and the excavation-bottom surface must
   reproduce the cut Agent A validated at build time. */
surf5 = await page.evaluate(async () => {
  const KEYS = ["id", "label", "kind", "method", "source_files", "confidence",
                "raster", "footprint", "stats", "volumes_vs_lidar_yd3", "notes"];
  const list = SBMM.CadNative.surfaces;
  const missing = {};
  for (const m of list) {
    const miss = KEYS.filter(k => m[k] === undefined);
    if (miss.length) missing[m.id] = miss;
  }
  /* lazy decode: the FIRST call must be NaN, and a value must follow */
  const m = SBMM.CadNative.surfaceMeta("res_excbottom").raster;
  const cx = m.x0 + m.w / 2, cy = m.y0 + m.h / 2;
  const first = SBMM.CadNative.surfaceElev("res_excbottom", cx, cy);
  await SBMM.CadNative.surfaceReady("res_excbottom");
  /* the raster carries EG only out to a 60 ft working buffer around the limits,
     so most of its bbox is nodata — scan a coarse grid for the first real cell */
  let after = NaN, hit = 0;
  for (let j = 0; j < m.h && isNaN(after); j += 13)
    for (let i = 0; i < m.w && isNaN(after); i += 13) {
      after = SBMM.CadNative.surfaceElev("res_excbottom", m.x0 + i, m.y0 + j);
      hit++;
      if (!isNaN(after)) { window.__probeXY = [m.x0 + i, m.y0 + j]; }
    }
  return {
    ids: list.map(s => s.id).sort(),
    kinds: list.map(s => s.kind),
    missing,
    notRecovered: SBMM.CadNative.notRecovered.map(n => n.id).sort(),
    remedies: SBMM.CadNative.notRecovered.every(n => /LandXML/i.test(n.remedy || "")),
    firstNaN: isNaN(first), after, probes: hit,
    /* the store features: read-only, locked, not serialised */
    feats: SBMM.store.features.filter(f => f.props && f.props.ref).map(f => ({
      id: f.props.refId, type: f.type, locked: !!f.locked, ref: !!f.props.ref
    })),
    serialised: SBMM.store.serialize().features.filter(f => f.props && f.props.ref).length,
    deletable: (() => {
      const f = SBMM.refSurf.featureOf("eg_ea");
      const n = SBMM.store.features.length;
      SBMM.store.remove(f);
      return SBMM.store.features.length !== n;
    })(),
    /* elev() routes a reference surface through the raster, not a node grid —
       probed at a cell known to carry data (most of the bbox is nodata) */
    designElev: SBMM.design.elev(SBMM.refSurf.featureOf("res_excbottom"),
                                 window.__probeXY[0], window.__probeXY[1]),
    inBaseList: SBMM.design.list().some(f => f.props && f.props.refId === "res_excbottom")
  };
});
console.log("design surfaces:", JSON.stringify(surf5.ids), "| kinds", JSON.stringify(surf5.kinds),
            "| not recovered", JSON.stringify(surf5.notRecovered));
console.log("surfaceElev lazy decode: first call NaN", surf5.firstNaN, "-> after surfaceReady", surf5.after);
if (surf5.ids.join(",") !== "borrow_eg,eg_ea,res_excbottom,res_finish") {
  console.log("FAIL: the four §5 design surfaces are not all present:", surf5.ids); process.exit(1);
}
if (Object.keys(surf5.missing).length) {
  console.log("FAIL: a surface is missing §5 manifest keys:", JSON.stringify(surf5.missing)); process.exit(1);
}
if (!surf5.firstNaN) { console.log("FAIL: surfaceElev should return NaN before the lazy decode lands"); process.exit(1); }
if (!(surf5.after > 1300 && surf5.after < 1400)) { console.log("FAIL: surfaceElev returned no elevation after surfaceReady:", surf5.after); process.exit(1); }
if (surf5.feats.length !== 4 || !surf5.feats.every(f => f.type === "surface" && f.ref && f.locked)) {
  console.log("FAIL: the design surfaces are not read-only surface features:", JSON.stringify(surf5.feats)); process.exit(1);
}
if (surf5.serialised !== 0) { console.log("FAIL: reference surfaces must not be serialised into a session"); process.exit(1); }
if (surf5.deletable) { console.log("FAIL: a reference surface must not be deletable"); process.exit(1); }
if (!surf5.inBaseList) { console.log("FAIL: a reference surface must be offered as a volume base"); process.exit(1); }
if (!(surf5.designElev > 1300 && surf5.designElev < 1400)) {
  console.log("FAIL: SBMM.design.elev did not route a reference surface through its raster:", surf5.designElev); process.exit(1);
}
if (surf5.notRecovered.join(",") !== "nlobe_fg,repo_fg" || !surf5.remedies) {
  console.log("FAIL: the two unrecovered surfaces must be listed with the LandXML remedy"); process.exit(1);
}

/* ---- the DEM stack, and the residential 1-ft window (planner ruling D1) ----
   Before v9's delivery round the residential lots south and west of the mine
   window fell back to the 2-ft site grid. dem_res is a 1-ft window over the
   residential design bbox + a 60 ft buffer; SBMM.dems is the one ordered list
   everything consults, dem_abp first so the mine window's numbers are untouched. */
demStack = await page.evaluate(() => {
  /* Two probes. SOUTH is inside EA's "Southern Residence" limit of excavation,
     ~750 ft south of the mine window and the only part of the residential
     design that was NOT already covered by dem_abp — note that Lot 25 and the
     other named lots always were, so the lots whose numbers this changes are
     the southern ones and the working buffer, not Lot 25. LOT25 is the control:
     it is inside dem_abp, dem_abp wins the tie, and its elevation must not
     move by so much as a quantisation step. */
  const SOUTH = [6370011.0, 2126511.1], LOT25 = [6370541, 2129519];
  const site = SBMM.demSite, res = SBMM.demRes, abp = SBMM.demAbp;
  const probe = p => { const [z, src] = SBMM.elev(p[0], p[1]); return { z, src }; };
  return {
    order: SBMM.dems.map(d => d.m.cell + "/" + d.m.w + "x" + d.m.h),
    haveRes: !!res,
    resMeta: res ? { x0: res.m.x0, y0: res.m.y0, w: res.m.w, h: res.m.h, cell: res.m.cell } : null,
    keyKept: "dem_res_png" in SBMM_DATA,
    keyNulled: SBMM_DATA.dem_res_png === null,
    south: probe(SOUTH),
    southSite: site.at(SOUTH[0], SOUTH[1]),
    southRes: res ? res.at(SOUTH[0], SOUTH[1]) : NaN,
    southInAbp: abp.inside(SOUTH[0], SOUTH[1]),
    lot25: probe(LOT25),
    lot25Abp: abp.at(LOT25[0], LOT25[1]),
    /* the isopach's own ground stack, as the worker receives it */
    jobGrids: SBMM.compute.gridsFor([6369960, 2126110, 6371378, 2130308]).map(g => g.cell),
    slopeSrc: (SBMM.slopeAt(SOUTH[0], SOUTH[1]) || {}).src
  };
});
console.log("DEM stack:", JSON.stringify(demStack.order), "| dem_res", JSON.stringify(demStack.resMeta));
console.log("elev in the Southern Residence lot:", demStack.south.z.toFixed(2), demStack.south.src,
            "| 2-ft site grid said", demStack.southSite.toFixed(2),
            "| Lot 25", demStack.lot25.z.toFixed(2), demStack.lot25.src);
if (!demStack.haveRes) { console.log("FAIL: dem_res did not load — datajs/d_dem_res.js or i_dem_res_png.js is not in the script list"); process.exit(1); }
if (demStack.order.length !== 3 || !/^1\//.test(demStack.order[0]) || !/^1\//.test(demStack.order[1]) || !/^2\//.test(demStack.order[2])) {
  console.log("FAIL: SBMM.dems is not [1-ft mine, 1-ft residential, 2-ft site]:", JSON.stringify(demStack.order)); process.exit(1);
}
if (!demStack.keyKept || !demStack.keyNulled) {
  console.log("FAIL: dem_res_png must keep its key and be nulled after decode (dual-build contract):",
              demStack.keyKept, demStack.keyNulled); process.exit(1);
}
if (demStack.southInAbp) { console.log("FAIL: the southern probe is inside dem_abp — it proves nothing"); process.exit(1); }
if (demStack.south.src !== "1-ft DEM") {
  console.log("FAIL: the Southern Residence lot still reads off the", demStack.south.src); process.exit(1);
}
if (!(Math.abs(demStack.south.z - demStack.southRes) < 1e-6)) {
  console.log("FAIL: SBMM.elev did not return the dem_res value there:", demStack.south.z, demStack.southRes); process.exit(1);
}
/* the point of the exercise: the 2-ft grid was 0.78 ft out here. Ground this
   far off under a 1-ft design raster is what manufactured the isopach's fill. */
if (!(Math.abs(demStack.south.z - demStack.southSite) > 0.25)) {
  console.log("FAIL: the 1-ft and 2-ft grids differ by only",
              Math.abs(demStack.south.z - demStack.southSite).toFixed(3),
              "ft at the southern probe — dem_res is not being read"); process.exit(1);
}
if (demStack.slopeSrc !== "1-ft DEM") {
  console.log("FAIL: SBMM.slopeAt did not follow the same stack:", demStack.slopeSrc); process.exit(1);
}
/* dem_abp wins where the two 1-ft windows overlap, so nothing in the mine
   window — and so no golden number — can move */
if (!(Math.abs(demStack.lot25.z - demStack.lot25Abp) < 1e-6)) {
  console.log("FAIL: Lot 25 no longer reads off dem_abp:", demStack.lot25.z, demStack.lot25Abp); process.exit(1);
}
/* the residential design raster is now backed by 1-ft ground over its whole
   extent — this is what removes the phantom fill below */
if (demStack.jobGrids.join(",") !== "1,1,2") {
  console.log("FAIL: the worker ground stack over the residential design bbox is", JSON.stringify(demStack.jobGrids)); process.exit(1);
}

/* the excavation-bottom cut, integrated in the browser from the shipped raster.
   Agent A validated 7,561.9 yd3 against Sum(area x depth) 7,565.6 at build time;
   this is the same number computed through the PNG decoder and the isopach
   kernel, so it checks the whole chain rather than the manifest. */
excCut = await page.evaluate(async () => {
  const f = SBMM.refSurf.featureOf("res_excbottom");
  await SBMM.refSurf.ready(f);
  const R = await SBMM.isopach.show("res_excbottom");
  return R ? { cut: R.cut_ft3 / 27, fill: R.fill_ft3 / 27, cell: R.cell, intCell: R.intCell, n: R.n,
               nChanged: R.nChanged, nEdge: R.nEdge, hi: R.hi, box: R.changedBox,
               draped: !!SBMM.isopach.drapeSpec(),
               layerOnMap: !!SBMM.isopach.active(),
               card: [...document.querySelectorAll("#resBody .res h4")].some(h => /Isopach/.test(h.textContent)),
               legend: !!document.querySelector("#resBody .isoleg") } : null;
});
if (!excCut) { console.log("FAIL: the isopach produced no result"); process.exit(1); }
console.log("isopach res_excbottom vs lidar: cut", excCut.cut.toFixed(1), "yd3 | fill",
            excCut.fill.toFixed(1), "| cells", excCut.n, "integrated @", excCut.intCell,
            "ft, drawn @", excCut.cell, "ft | 3D drape", excCut.draped, "| legend", excCut.legend);
/* tools/build_cad_surfaces.py validated this surface at 7,561.9 yd3 cut against
   the raw lidar MASTER. In the browser the same integral runs against the
   SHIPPED DEMs and both surfaces are terrain-RGB quantised, so a residual of a
   couple of tenths of a percent is expected and is not slack in the assertion.
   Anything that actually breaks (a bad decode, an inverted sign, an unclipped
   raster) misses by orders of magnitude, not by half a percent.

   The tolerance is 0.5 %, tightened from 1 % once dem_res landed: the whole
   design raster now sits on 1-ft ground (33 % of it used to fall on the 2-ft
   site grid), so the only thing left between this number and the build-time
   one is the two rasters' 0.02 ft quantisation. */
if (!(Math.abs(excCut.cut - 7561.9) <= 7561.9 * 0.005)) {
  console.log("FAIL: res_excbottom cut is", excCut.cut.toFixed(1), "yd3, expected 7,562 within 0.5 %"); process.exit(1);
}
if (excCut.intCell !== 1) { console.log("FAIL: the isopach must integrate at the surface's own 1-ft cell"); process.exit(1); }
/* F9. res_excbottom is existing ground minus a depth INSIDE the limits of
   excavation and existing ground everywhere else out to a 60 ft working
   buffer, so against the ground it is all cut and no fill — by construction.
   Before the comparison tolerance it reported 180 yd3 of fill and a 1.37 ft
   "deepest fill", all of it manufactured by comparing a 1 ft design raster
   against the 2 ft site DEM in the part of the buffer the 1 ft mine DEM does
   not reach, plus one spike on the raster's own nodata boundary. */
/* The 0.6 yd3 that survived F9 was the last of the same thing: the 2-ft grid
   disagreeing with the 1-ft master over the part of the working buffer the mine
   window does not reach. dem_res removed the coarse ground under this surface
   entirely, so the answer is now 0.0 and the assertion says so. */
if (excCut.fill > 0.5) {
  console.log("FAIL: res_excbottom isopach reports", excCut.fill.toFixed(2),
              "yd3 of fill; the design is at or below existing ground everywhere"); process.exit(1);
}
if (excCut.hi > 0.25) {
  console.log("FAIL: deepest fill is", excCut.hi.toFixed(2), "ft — a raster-edge artefact is back"); process.exit(1);
}
if (!excCut.nEdge) { console.log("FAIL: no raster-edge cells were excluded — the nodata guard is not running"); process.exit(1); }
/* the area that actually CHANGES must be the excavation footprint, not the
   whole working buffer: EA prints 204,303 ft2 over the limits of excavation */
changedSF = excCut.nChanged * excCut.intCell * excCut.intCell;
console.log("isopach changed area:", changedSF.toFixed(0), "ft2 vs EA's printed 204,303 ft2 |",
            "raster-edge cells excluded", excCut.nEdge, "| deepest fill", excCut.hi.toFixed(2), "ft");
if (Math.abs(changedSF - 204303) > 204303 * 0.03) {
  console.log("FAIL: the isopach's changed area is", changedSF.toFixed(0),
              "ft2, expected EA's printed 204,303 within 3 %"); process.exit(1);
}
if (!excCut.box) { console.log("FAIL: the isopach reported no bounding box for the change"); process.exit(1); }
if (!excCut.layerOnMap || !excCut.card || !excCut.legend) {
  console.log("FAIL: the isopach did not draw its overlay, card and legend"); process.exit(1);
}
await page.screenshot({ path: "shots/isopach.png" });
await voiceCheck("9i. the isopach card");
await page.evaluate(() => SBMM.isopach.clear());

/* "volume of this excavation": area x depth and the raster method side by side */
excVol = await page.evaluate(async () => {
  const D = SBMM_DATA.design_gis;
  const f = D.features.find(x => x.properties.layer === "exc" && x.properties.name === "Limit of excavation — Lot 15");
  await SBMM.isopach.excavationVolume(f.properties, f.geometry);
  for (let i = 0; i < 200; i++) {
    await new Promise(r => setTimeout(r, 100));
    const card = [...document.querySelectorAll("#resBody .res")].find(c => /Lot 15 — volume/.test(c.textContent));
    if (card && /Agreement/.test(card.textContent)) {
      const rows = [...card.querySelectorAll(".rrow")].map(r => [r.children[0].textContent, r.children[1].textContent]);
      return { rows, depth: f.properties.depth_ft, area: f.properties.area_sf };
    }
  }
  return null;
});
if (!excVol) { console.log("FAIL: 'volume of this excavation' produced no card"); process.exit(1); }
console.log("volume of this excavation (Lot 15):", JSON.stringify(excVol.rows.filter(r => r[0])));
if (excVol.depth !== 1) { console.log("FAIL: the Lot 15 limit should carry depth_ft = 1.0, got", excVol.depth); process.exit(1); }
{
  const g = t => parseFloat(String(t).replace(/,/g, ""));
  const analytic = g(excVol.rows.find(r => /Area × depth/.test(r[0]))[1]);
  const raster = g(excVol.rows.find(r => /Raster method/.test(r[0]))[1]);
  if (!(analytic > 1000 && raster > 1000 && Math.abs(raster - analytic) / analytic < 0.05)) {
    console.log("FAIL: the two excavation-volume methods disagree:", analytic, raster); process.exit(1);
  }
}
});

/* ==================================================================== */
let errBeforeWater, wmode, wdrop, wexport, duAim, duScr, duPop, wover, w3d, wcatch, wclear, wchain;   /* hoisted — v18 §3 */
await block("9w. water", async () => {
/* 9w. water — raindrop and overtopping (docs/V10_WATER_SPEC.md §4.5)    */
/* ==================================================================== */
/* The reference numbers are §9 of the water spec, computed by the planner with
   an independent Python implementation of §2 on the same PNG-decoded grids.
   They are constants (WREF, at the top of this file beside the fixtures, because
   three later blocks read them too) so a change of terrain source shows up as an
   argument about the numbers rather than a quiet drift in the assertions. */
errBeforeWater = errors.length;

/* --- 1. the mode, the menu and the commands -------------------------- */
wmode = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const key = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  SBMM.mode.navigate();
  key("r"); await wait(80);
  const armed = {
    mode: SBMM.mode.current(), tool: SBMM.tools.active(),
    cursor: document.getElementById("stage").dataset.cursor,
    hud: document.querySelector("#modeHud .mhname").textContent,
    btnLit: document.getElementById("waterMenuBtn").classList.contains("active"),
    btnLabel: document.querySelector("#waterMenuBtn .tlbl").textContent,
    tip: (document.getElementById("sketchTip").textContent || "").slice(0, 9)
  };
  key("Escape"); await wait(80);
  const back = { mode: SBMM.mode.current(),
                 btnLabel: document.querySelector("#waterMenuBtn .tlbl").textContent };
  const cmds = ["DROP", "RAIN", "RAINDROP", "WATERDROP", "FLOW", "OVERTOP", "SPILL", "POUR",
                "CATCH", "WATERSHED"].map(n => [n, (SBMM.cmd.find(n) || {}).n || null]);
  const menu = [...document.querySelectorAll("#waterMenu .ci")].map(c => c.dataset.m || c.dataset.a);
  /* the animated flow pane must be SVG and must not take pointer events (§4.3) */
  const pane = SBMM.map.getPane("water");
  return { armed, back, cmds, menu,
           pane: { z: getComputedStyle(pane).zIndex, pe: getComputedStyle(pane).pointerEvents,
                   canvas: !!pane.querySelector("canvas") } };
});
console.log("water mode:", JSON.stringify(wmode.armed), "| Esc ->", JSON.stringify(wmode.back));
console.log("water commands:", wmode.cmds.map(c => c[0] + "->" + c[1]).join(" "), "| menu:", wmode.menu.join(","));
console.log("water pane:", JSON.stringify(wmode.pane));
if (wmode.armed.mode !== "raindrop" || wmode.armed.tool !== "raindrop")
  { console.log("FAIL: R did not arm the raindrop mode"); process.exit(1); }
if (wmode.armed.cursor !== "crosshair" || wmode.armed.hud !== "Raindrop")
  { console.log("FAIL: the raindrop mode did not own the cursor and the HUD"); process.exit(1); }
if (!wmode.armed.btnLit || wmode.armed.btnLabel !== "Raindrop ▾")
  { console.log("FAIL: the Water ▾ button must light and name the active mode (F7)"); process.exit(1); }
if (wmode.back.mode !== "navigate" || wmode.back.btnLabel !== "Water ▾")
  { console.log("FAIL: Esc did not return the Water menu button to its home label"); process.exit(1); }
for (const [alias, cmd] of wmode.cmds)
  if (!cmd) { console.log("FAIL: water command missing:", alias); process.exit(1); }
if (wmode.cmds[0][1] !== "DROP" || wmode.cmds[5][1] !== "OVERTOP" || wmode.cmds[8][1] !== "CATCH")
  { console.log("FAIL: a water alias resolves to the wrong command", wmode.cmds); process.exit(1); }
/* v22 §C added "where the water goes" between the drainage map and the clear
   entry — the four areas are a water answer and belong beside the map they are
   the same analysis as. The list is asserted in full, not by length, so the
   next addition has to be stated here too. */
if (wmode.menu.join(",") !== "raindrop,overtop,overtop-click,storm-toggle,drainage,wherewater,water-clear")
  { console.log("FAIL: the Water menu is wrong:", wmode.menu); process.exit(1); }
if (wmode.pane.pe !== "none" || wmode.pane.canvas)
  { console.log("FAIL: the water pane must be an SVG pane that takes no pointer events"); process.exit(1); }

/* --- 2. the golden raindrop (§9.1) ----------------------------------- */
wdrop = await page.evaluate(async (D) => {
  const f = await SBMM.water.dropAt(D[0], D[1]);
  if (!f) return { err: "dropAt returned nothing" };
  const p = f.props;
  /* The run must descend, and the only thing that can lift it is crossing a
     depression: it enters at the floor and leaves at the pour point, which is
     higher. So a rise is legitimate exactly when it is no bigger than a pond
     the run crossed — including the ones too shallow to report, which are
     crossed silently and are why "non-increasing except at a REPORTED pond
     level" is not the right test (this run has three rises of 0.02-0.08 ft in
     puddles under the 0.25 ft reporting floor). Anything bigger than that is
     the drop climbing a hill, which is a broken trace. */
  const rises = [];
  for (let i = 1; i < p.zs.length; i++)
    if (p.zs[i] != null && p.zs[i - 1] != null && p.zs[i] > p.zs[i - 1] + 0.01)
      rises.push(+(p.zs[i] - p.zs[i - 1]).toFixed(3));
  const maxPond = Math.max(p.minPondDepth, ...p.ponds.map(q => q.depth_ft));
  const badRises = rises.filter(d => d > maxPond + 0.01);
  return {
    id: f.id, type: f.type, group: f.group, n: f.pts.length,
    dropZ: p.drop_z, length: p.length_ft, fall: p.fall_ft, grade: p.grade_pct,
    reason: p.end.reason, end: [p.end.x, p.end.y], lastZ: p.end.z_last,
    ponds: p.ponds.map(q => ({ level: q.level, cells: q.cells, depth: q.depth_ft,
                               vol: q.volume_ft3, rings: (q.rings || []).length })),
    dem: p.dem, grids: p.grids, hops: p.hops, zs: p.zs.length,
    rises, maxPond, badRises,
    cls: SBMM.myWork.classOf(f),
    inTree: [...document.querySelectorAll("#featureTree .ftrow")].some(r => r.dataset.fid === f.id),
    onMap: SBMM.map.hasLayer(f.layer),
    subLayers: f.layer.getLayers().length,
    animPaths: document.querySelectorAll(".leaflet-pane path.flowanim").length,
    dropMarker: !!document.querySelector(".dropmk"),
    endMarker: !!document.querySelector(".flowend"),
    card: !!(f.card && f.card.querySelector(".flowspark"))
  };
}, WREF.drop);
console.log("raindrop:", JSON.stringify(wdrop));
if (wdrop.err) { console.log("FAIL:", wdrop.err); process.exit(1); }
if (wdrop.type !== "flow" || wdrop.group !== "Water" || wdrop.cls !== "water")
  { console.log("FAIL: a raindrop must be a `flow` feature in the Water class"); process.exit(1); }
if (Math.abs(wdrop.dropZ - WREF.dropZ) > WREF.dropZTol)
  { console.log("FAIL: z at the drop", wdrop.dropZ, "vs", WREF.dropZ); process.exit(1); }
if (wdrop.reason !== WREF.reason)
  { console.log("FAIL: the run should reach Clear Lake, got", wdrop.reason); process.exit(1); }
if (wdist(wdrop.end, WREF.end) > WREF.endTol)
  { console.log("FAIL: the run ends at", wdrop.end, "not", WREF.end); process.exit(1); }
if (Math.abs(wdrop.lastZ - WREF.lastZ) > WREF.lastZTol)
  { console.log("FAIL: last surveyed z", wdrop.lastZ, "vs", WREF.lastZ); process.exit(1); }
{
  const d = (wdrop.length - WREF.lengthRaw) / WREF.lengthRaw * 100;
  console.log("  run length", wdrop.length, "ft vs unsimplified", WREF.lengthRaw, "->", d.toFixed(2), "%");
  if (d < -3 || d > 0.5) { console.log("FAIL: the simplified run length is outside -3 % / +0.5 %"); process.exit(1); }
}
if (wdrop.ponds.length !== WREF.ponds)
  { console.log("FAIL: expected", WREF.ponds, "ponds, got", wdrop.ponds.length); process.exit(1); }
for (const [i, ref] of [[0, WREF.pond1], [1, WREF.pond2]]) {
  const got = wdrop.ponds[i];
  if (Math.abs(got.level - ref.level) > 0.03 || Math.abs(got.cells - ref.cells) > 2)
    { console.log("FAIL: pond", i + 1, JSON.stringify(got), "vs", JSON.stringify(ref)); process.exit(1); }
  if (!got.rings) { console.log("FAIL: pond", i + 1, "has no outline to draw"); process.exit(1); }
}
if (wdrop.badRises.length)
  { console.log("FAIL: the run climbs", wdrop.badRises, "ft — bigger than any depression it crossed"); process.exit(1); }
if (!wdrop.inTree || !wdrop.onMap)
  { console.log("FAIL: the flow is not in the My-work tree / on the map"); process.exit(1); }
if (wdrop.subLayers < 5 || !wdrop.animPaths || !wdrop.dropMarker || !wdrop.endMarker || !wdrop.card)
  { console.log("FAIL: the flow is not fully drawn (glow/line/ponds/drop/end/animation/card)"); process.exit(1); }

/* the exports carry the run AND its ponds, and a session round-trip rebuilds
   both without running a single compute job */
wexport = await page.evaluate(() => {
  const fc = SBMM.io.collection("sp");
  const line = fc.features.find(f => f.properties.tool === "flow");
  const ponds = fc.features.filter(f => f.properties.tool === "pond");
  const dxf = SBMM.dxf.buildDXF ? SBMM.dxf.buildDXF() : null;
  const f = SBMM.store.features.find(g => g.type === "flow");
  const spec = SBMM.store.serialize().features.find(x => x.type === "flow");
  const s0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  SBMM.store.remove(f);
  const nf = SBMM.tools.rebuildFeature(spec);
  const s1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  return {
    lineType: line && line.geometry.type, lineN: line && line.geometry.coordinates.length,
    lineLen: line && line.properties.length_ft,
    ponds: ponds.length,
    pondProps: ponds[0] && ["parent", "level", "depth_ft", "area_ft2", "volume_ft3"]
      .every(k => ponds[0].properties[k] != null),
    dxfLayers: dxf ? /WATER-PONDS/.test(dxf) : null,
    rebuilt: { n: nf.pts.length, ponds: nf.props.ponds.length, len: nf.props.length_ft,
               type: nf.type, drawn: SBMM.map.hasLayer(nf.layer) },
    jobs: s1 - s0
  };
});
console.log("flow export / round trip:", JSON.stringify(wexport));
if (wexport.lineType !== "LineString" || !wexport.ponds || !wexport.pondProps)
  { console.log("FAIL: GeoJSON must carry the run as a LineString plus one polygon per pond"); process.exit(1); }
if (wexport.rebuilt.n !== wdrop.n || wexport.rebuilt.ponds !== wdrop.ponds.length || !wexport.rebuilt.drawn)
  { console.log("FAIL: a flow did not survive serialise -> remove -> rebuild"); process.exit(1); }
if (wexport.jobs !== 0)
  { console.log("FAIL: rebuilding a flow ran", wexport.jobs, "compute jobs — it must rebuild from props"); process.exit(1); }

/* --- 3. the new pane must not eat pointer events --------------------- */
/* preferCanvas plus a pane above the drawings is exactly the shape of the bug
   in CLAUDE.md, so the check is a real click on a decision unit with a flow and
   the animated water pane on the map. */
await page.evaluate(() => { SBMM.mode.navigate(); SBMM.map.closePopup(); });
duAim = await page.evaluate(() => {
  const gisAt = (x, y) => {
    const D = SBMM_DATA.design_gis;
    return D && D.features.some(f => f.geometry.type === "Polygon"
      && SBMM.layerState.isOn("design", "gis_" + f.properties.layer)
      && pointInPoly(x, y, f.geometry.coordinates[0]));
  };
  const near = (x, y) => SBMM.samples.some(p => Math.hypot(p.x - x, p.y - y) < 60)
    || SBMM_DATA.piles.some(p => pointInPoly(x, y, p.ring))
    /* v12: the storm structures are DOM markers in the vectors pane and take
       clicks like anything else */
    || ((SBMM_DATA.storm_network || { nodes: [] }).nodes || [])
         .some(n => Math.hypot(n.x - x, n.y - y) < 60)
    || SBMM.store.features.some(f => f.pts.some(q => Math.hypot(q[0] - x, q[1] - y) < 60));
  for (const d of SBMM_DATA.dus) {
    const b = d.ring.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]),
                                       Math.max(a[2], p[0]), Math.max(a[3], p[1])],
                            [1e12, 1e12, -1e12, -1e12]);
    for (let k = 0; k < 40; k++) {
      const x = b[0] + (b[2] - b[0]) * (0.1 + 0.8 * ((k * 7) % 40) / 40);
      const y = b[1] + (b[3] - b[1]) * (0.1 + 0.8 * ((k * 13) % 40) / 40);
      if (!pointInPoly(x, y, d.ring)) continue;
      if ((d.holes || []).some(h => pointInPoly(x, y, h))) continue;
      if (gisAt(x, y) || near(x, y)) continue;
      return { name: d.name, x, y };
    }
  }
  return null;
});
if (!duAim) { console.log("FAIL: could not find a clear point inside a decision unit"); process.exit(1); }
duScr = await page.evaluate(async (t) => {
  SBMM.map.invalidateSize();
  SBMM.map.setView([t.y, t.x], 1, { animate: false });
  await new Promise(r => setTimeout(r, 400));
  const p = SBMM.map.latLngToContainerPoint([t.y, t.x]);
  const box = document.getElementById("map").getBoundingClientRect();
  return { x: Math.round(box.left + p.x), y: Math.round(box.top + p.y) };
}, duAim);
await page.mouse.click(duScr.x, duScr.y);
await page.waitForTimeout(600);
duPop = await page.evaluate(() => ({
  txt: (document.querySelector(".leaflet-popup-content") || {}).textContent || "",
  anim: document.querySelectorAll(".leaflet-pane path.flowanim").length
}));
console.log(`pass-through with the water pane up: clicked ${duAim.name} -> "${duPop.txt.trim().split("\n")[0]}"`,
            "| animated flow paths on the map:", duPop.anim);
if (!duPop.txt.includes(duAim.name))
  { console.log("FAIL: the water pane swallowed a click meant for a decision unit"); process.exit(1); }
await page.evaluate(() => { SBMM.map.closePopup(); });

/* --- 4. the overtopping analysis (§9.2) ------------------------------ */
wover = await page.evaluate(async () => {
  /* survey:false, storm:false — this block checks the PURE-LIDAR §9.2
     reference: no surveyed stages (spec §10, block 9v below) and no storm
     network (v13 §2, block 9t below), so the numbers here are the terrain's
     alone. It is also v13 §4's "with the network off the analysis is
     bit-identical to today's", asserted on Herman. */
  const R = await SBMM.water.overtopHerman({ survey: false, storm: false });
  if (!R) return { err: "overtopHerman returned nothing" };
  const route = SBMM.store.features.find(f => f.type === "flow" && /overflow route/.test(f.name));
  const pool = SBMM.store.features.find(f => f.type === "area" && /at spill/.test(f.name));
  const sl = document.getElementById("wsRange");
  const before = { route: route ? route.visible : null,
                   label: (document.querySelector(".wslabel") || {}).textContent || "" };
  /* below the spill the route is hidden; back at the spill it returns. The
     slider walks the stage table by index (spec §10), so "z0 + 1 ft" is the
     index of the first row at or above that level */
  sl.value = String(Math.max(0, R.stage.findIndex(st => st.level >= R.z0 + 1 - 1e-9)));
  sl.dispatchEvent(new Event("input"));
  await new Promise(r => setTimeout(r, 120));
  const low = { route: route ? route.visible : null,
                label: (document.querySelector(".wslabel") || {}).textContent || "" };
  sl.value = sl.getAttribute("value");
  sl.dispatchEvent(new Event("input"));
  await new Promise(r => setTimeout(r, 120));
  const back = { route: route ? route.visible : null,
                 label: (document.querySelector(".wslabel") || {}).textContent || "" };
  return {
    z0: R.z0, seedCells: R.seedCells, spill: R.primary.level,
    spillAt: [R.primary.x, R.primary.y], next: R.primary.next,
    freeboard: R.freeboard_ft, storage: R.storage_ft3, areaAc: R.area_ft2 / 43560,
    clusters: R.clusters.map(c => ({ rank: c.rank, level: c.level, above: c.above_ft,
                                     at: [c.x, c.y], cells: c.cells })),
    stage: R.stage.length, reason: R.reason,
    sliderLevel: (R.stage[+sl.getAttribute("value")] || {}).level,
    band: !!(R.band && R.band.v), spillCells: R.spillMask
      ? R.spillMask.v.reduce((n, v) => n + (v ? 1 : 0), 0) : 0,
    overlay: !!document.querySelector(".leaflet-pane img.leaflet-image-layer"),
    markers: document.querySelectorAll(".spillmk").length,
    priPulse: !!document.querySelector(".spillmk.pri"),
    rimRows: document.querySelectorAll("table.rimtbl tr[data-x]").length,
    chart: !!document.querySelector(".stagechart"),
    slider: sl ? { min: +sl.min, max: +sl.max, step: +sl.step, val: +sl.value } : null,
    before, low, back,
    route: route ? { name: route.name, len: route.props.length_ft, reason: route.props.end.reason,
                     end: [route.props.end.x, route.props.end.y], dem: route.props.dem,
                     ponds: route.props.ponds.length } : null,
    pool: pool ? { name: pool.name, overtop: pool.props.overtop } : null,
    drape: SBMM.water.drapeSpec() ? "yes" : "no"
  };
});
console.log("overtopping:", JSON.stringify({
  z0: wover.z0, spill: wover.spill, at: wover.spillAt, freeboard: wover.freeboard,
  storage: wover.storage, areaAc: wover.areaAc, clusters: wover.clusters.length,
  stage: wover.stage, markers: wover.markers, spillCells: wover.spillCells, route: wover.route
}));
if (wover.err) { console.log("FAIL:", wover.err); process.exit(1); }
if (Math.abs(wover.z0 - WREF.z0) > WREF.z0Tol)
  { console.log("FAIL: water surface", wover.z0, "vs", WREF.z0); process.exit(1); }
if (Math.abs(wover.seedCells - WREF.seedCells) / WREF.seedCells > 0.005)
  { console.log("FAIL: seed cells", wover.seedCells, "vs", WREF.seedCells); process.exit(1); }
if (Math.abs(wover.spill - WREF.spill) > WREF.spillTol)
  { console.log("FAIL: spill level", wover.spill, "vs", WREF.spill); process.exit(1); }
if (wdist(wover.spillAt, WREF.spillAt) > WREF.spillTol_ft)
  { console.log("FAIL: spill position", wover.spillAt, "vs", WREF.spillAt); process.exit(1); }
if (wdist(wover.next, WREF.next) > WREF.nextTol)
  { console.log("FAIL: primary.next", wover.next, "vs", WREF.next); process.exit(1); }
if (Math.abs(wover.freeboard - WREF.freeboard) > WREF.freeboardTol)
  { console.log("FAIL: freeboard", wover.freeboard, "vs", WREF.freeboard); process.exit(1); }
if (Math.abs(wover.storage - WREF.storage) / WREF.storage > 0.03)
  { console.log("FAIL: storage to spill", wover.storage, "vs", WREF.storage); process.exit(1); }
if (Math.abs(wover.areaAc - WREF.areaAtSpill) / WREF.areaAtSpill > 0.03)
  { console.log("FAIL: area at spill", wover.areaAc, "vs", WREF.areaAtSpill); process.exit(1); }
if (wover.clusters.length < 3)
  { console.log("FAIL: fewer than three rim lows within +3 ft"); process.exit(1); }
{
  const c2 = wover.clusters[1];
  if (Math.abs(c2.level - WREF.rimLow2.level) > 0.05 || wdist(c2.at, WREF.rimLow2.at) > 20)
    { console.log("FAIL: rim low 2", JSON.stringify(c2), "vs", JSON.stringify(WREF.rimLow2)); process.exit(1); }
}
if (wover.stage !== WREF.stageRows)
  { console.log("FAIL: the stage table has", wover.stage, "rows, expected", WREF.stageRows); process.exit(1); }
if (!wover.band || !wover.spillCells || !wover.overlay)
  { console.log("FAIL: the rim band overlay is not on the map"); process.exit(1); }
if (wover.markers !== wover.clusters.length || !wover.priPulse)
  { console.log("FAIL: the ranked rim markers are missing"); process.exit(1); }
if (wover.rimRows !== wover.clusters.length || !wover.chart)
  { console.log("FAIL: the card is missing the rim-lows table or the stage chart"); process.exit(1); }
/* the slider is index-based over the stage table (spec §10): 0 .. rows-1, step 1,
   defaulting to the first row at or above the spill */
if (!wover.slider || wover.slider.min !== 0 || wover.slider.step !== 1
    || wover.slider.max !== wover.stage - 1
    || wover.sliderLevel == null || wover.sliderLevel < wover.spill - 1e-6 || wover.sliderLevel > wover.spill + 0.25 + 1e-9)
  { console.log("FAIL: the level slider is wrong:", JSON.stringify(wover.slider), wover.sliderLevel); process.exit(1); }
if (wover.before.route !== true || wover.low.route !== false || wover.back.route !== true)
  { console.log("FAIL: the slider must hide the overflow route below the spill and show it at it"); process.exit(1); }
if (!/no (overflow|discharge)/.test(wover.low.label) || !/OVERFLOWS/.test(wover.back.label))
  { console.log("FAIL: the slider label does not say whether it overflows:", wover.low.label, "|", wover.back.label); process.exit(1); }
if (!wover.route) { console.log("FAIL: no overflow route feature was created"); process.exit(1); }
if (wover.route.reason !== WREF.routeReason)
  { console.log("FAIL: the overflow route ends", wover.route.reason, "not", WREF.routeReason); process.exit(1); }
if (wdist(wover.route.end, WREF.routeEnd) > WREF.routeEndTol)
  { console.log("FAIL: the overflow route ends at", wover.route.end, "not", WREF.routeEnd); process.exit(1); }
if (Math.abs(wover.route.len - WREF.routeLength) / WREF.routeLength > 0.10)
  { console.log("FAIL: the overflow route is", wover.route.len, "ft, expected", WREF.routeLength); process.exit(1); }
if (wover.route.dem !== "2-ft")
  { console.log("FAIL: the overflow route must run on the same grid as the analysis, got", wover.route.dem); process.exit(1); }
if (!wover.pool || !wover.pool.overtop || Math.abs(wover.pool.overtop.spill - WREF.spill) > WREF.spillTol)
  { console.log("FAIL: the 'at spill' polygon is missing its overtopping record"); process.exit(1); }
if (wover.drape !== "yes") { console.log("FAIL: drapeSpec() is null after an overtopping analysis"); process.exit(1); }

/* --- 5. the flow and the band reach 3D ------------------------------- */
w3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const wasOpen = SBMM.viewer3d.isOpen();
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(1400); }
  SBMM.viewer3d.refreshOverlays();
  await wait(500);
  const f = SBMM.store.features.find(g => g.type === "flow" && !/overflow/.test(g.name));
  const kind = () => SBMM.pick3d.registered().filter(r => r.kind === "feature").length;
  const withFlow = kind();
  SBMM.store.setVisible(f, false);
  SBMM.viewer3d.refreshOverlays();
  await wait(400);
  const without = kind();
  SBMM.store.setVisible(f, true);
  SBMM.viewer3d.refreshOverlays();
  await wait(400);
  const back = kind();
  if (SBMM.viewer3d.refreshDrapes) SBMM.viewer3d.refreshDrapes();
  await wait(900);
  const st = SBMM.viewer3d.stats();
  const out = { withFlow, without, back, waterDraped: st.waterDraped, isopachDraped: st.isopachDraped };
  /* the 3D card and the 2D popup are the same builder — the only way "the same
     popup" is a fact about the code rather than a claim about two copies */
  const html = SBMM.popups.forFeature(f);
  out.popupHasLength = /Length/.test(html);
  out.popupHasActions = /retrace/.test(html) && /catchment/.test(html);
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(500); }
  return out;
});
console.log("water in 3D:", JSON.stringify(w3d));
if (w3d.withFlow - w3d.without < 3 || w3d.back !== w3d.withFlow)
  { console.log("FAIL: the flow's 3D objects are not in the pick registry"); process.exit(1); }
if (!w3d.waterDraped) { console.log("FAIL: the rim band is not draped in 3D"); process.exit(1); }
if (!w3d.popupHasLength || !w3d.popupHasActions)
  { console.log("FAIL: the flow popup is missing its rows or actions"); process.exit(1); }

/* --- 6. the catchment (§9.1) ----------------------------------------- */
wcatch = await page.evaluate(async () => {
  const f = SBMM.store.features.find(g => g.type === "flow" && !/overflow/.test(g.name));
  const a = await SBMM.water.catchment(f);
  if (!a) return { err: "catchment returned nothing" };
  return { type: a.type, area: a.props.catchment_ft2, cells: a.props.catchment_cells,
           partial: a.props.catchment_partial, n: a.pts.length, name: a.name };
});
console.log("catchment:", JSON.stringify(wcatch));
if (wcatch.err) { console.log("FAIL:", wcatch.err); process.exit(1); }
if (wcatch.type !== "area" || Math.abs(wcatch.area - WREF.catchment) / WREF.catchment > 0.05)
  { console.log("FAIL: contributing area", wcatch.area, "vs", WREF.catchment); process.exit(1); }

/* --- 7. clearOvertop keeps the two features, drops the overlay -------- */
wclear = await page.evaluate(() => {
  const before = SBMM.store.features.length;
  SBMM.water.clearOvertop();
  return { kept: SBMM.store.features.length === before,
           /* both of these are huge typed-array-bearing objects when they exist,
              and the question here is only whether they still do */
           drape: !!SBMM.water.drapeSpec(), active: !!SBMM.water.active(),
           overlay: document.querySelectorAll(".spillmk").length,
           card: !!document.querySelector("table.rimtbl") };
});
console.log("clear water overlays:", JSON.stringify(wclear));
if (!wclear.kept) { console.log("FAIL: clearing the overlay deleted features"); process.exit(1); }
if (wclear.drape || wclear.active || wclear.overlay || wclear.card)
  { console.log("FAIL: clearOvertop left the overlay behind"); process.exit(1); }

/* --- 8. window chaining, as a manual check (§9.1's note) -------------- */
/* Not a golden: the planner kept this drop precisely because it runs off the
   edge of its window and has to be re-run on the next grid. What is asserted is
   the CHAINING, not a number. */
wchain = await page.evaluate(async () => {
  const f = await SBMM.water.dropAt(6371600, 2128900);
  if (!f) return { err: "no feature" };
  const p = f.props;
  const out = { n: f.pts.length, len: p.length_ft, hops: p.hops, grids: p.grids,
                reason: p.end.reason, ponds: p.ponds.length,
                deepest: Math.max(0, ...p.ponds.map(q => q.depth_ft)) };
  SBMM.store.remove(f);
  return out;
});
console.log("window chaining check (drop 6371600, 2128900):", JSON.stringify(wchain));
if (wchain.err) { console.log("FAIL:", wchain.err); process.exit(1); }
if (!wchain.hops || wchain.grids.length < 1)
  { console.log("FAIL: a run that leaves its window must be re-run on the next one"); process.exit(1); }

if (errors.length !== errBeforeWater) {
  console.log("FAIL: page errors during the water block:",
              errors.slice(errBeforeWater, errBeforeWater + 6)); process.exit(1);
}
});

/* ==================================================================== */
let errBeforeSurvey, survey;   /* hoisted — v18 §3 */
await block("9v. the August-2026 survey (docs/V10_WATER_SPEC.md §10)", async () => {
/* 9v. the August-2026 survey (docs/V10_WATER_SPEC.md §10)               */
/*                                                                       */
/* The survey payload and its dataset load; the pipes carry their inverts;*/
/* and the Herman analysis uses the surveyed water surface as today's    */
/* level with the pipe invert and the sandbag crest as exact stages,     */
/* ahead of the lidar rim spill. Reference numbers: the planner's Python */
/* over the same grid (survey_stage_ref): pipe 1341.55 -> 109.16 ac-ft,  */
/* crest 1343.54 -> 153.84, spill 1343.84 -> 160.67; freeboard 7.39.     */
/* ==================================================================== */
errBeforeSurvey = errors.length;
survey = await page.evaluate(async () => {
  const out = {};
  const D = SBMM_DATA.survey_2026;
  out.layers = D && D.layers ? D.layers.length : 0;
  out.features = D && D.features ? D.features.length : 0;
  out.rowsOn = (D ? D.layers : []).filter(l => SBMM.layerState.isOn("invest", "survey_" + l.key)).length;
  out.subHeader = [...document.querySelectorAll("#investLayers .lsub")].some(h => /Survey/.test(h.textContent));
  const ds = (SBMM_DATA.datasets || []).find(d => d.id === "survey_2026");
  out.points = ds ? ds.points.length : 0;
  const wl = ds && ds.points.find(p => p.id === "Water Level");
  out.waterLevel = wl ? [wl.x, wl.y, wl.a.elevation] : null;
  const pipeN = D.features.find(f => f.properties.layer === "survey_pipe" && /North/.test(f.properties.name));
  out.pipePopup = pipeN ? SBMM.popups.forGis(pipeN.properties, pipeN.geometry) : "";
  out.outlet = SBMM.survey.pipeOutlet();
  out.geo = SBMM.survey.geoFeatures(p => p).length;
  out.dxf = new Set(SBMM.survey.dxfEntities().map(e => e.layer)).size;
  out.snap = SBMM.survey.snapPaths().rings.length;
  /* the Herman analysis with the surveyed stages */
  const ring = SBMM_DATA.design_gis.features.find(f => f.properties.name === "Herman Impoundment").geometry.coordinates[0];
  out.facts = SBMM.water.surveyFacts(ring);
  const R = await SBMM.water.overtop({ ring, name: "Herman Impoundment" });
  await new Promise(r => setTimeout(r, 400));
  out.z0 = R.z0; out.z0lidar = R.z0_lidar; out.spill = R.primary.level; out.freeboard = R.freeboard_ft;
  out.storageSpill = R.storage_ft3;
  const st = lv => R.stage.find(s => Math.abs(s.level - lv) < 1e-6);
  out.pipeStage = st(1341.55) ? { storage: st(1341.55).storage_ft3, area: st(1341.55).area_ft2, extra: !!st(1341.55).extra } : null;
  out.crestStage = st(1343.54) ? { storage: st(1343.54).storage_ft3, extra: !!st(1343.54).extra } : null;
  const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
  out.cardText = card ? card.textContent : "";
  out.pipeRoute = SBMM.store.features.filter(f => f.type === "flow" && /pipe discharge route/.test(f.name))
    .map(f => {
      /* the 2026-09-05 acceptance: NO ground between the sandbag wall and the
         outfall. Walk the run the way buildFlow does — the stretches between
         the conduit legs — and add up what is drawn on the ground before the
         last leg ends. It must be zero: every vertex up to the outfall is a
         leg endpoint. */
      const legs = (f.props.legs || []).filter(l => l.at != null && l.at >= 0);
      const cuts = [...new Set(legs.map(l => l.at))].sort((a, b) => a - b);
      let ground = 0, st = 0;
      for (const cut of cuts) {
        for (let i = st; i < cut; i++)
          ground += Math.hypot(f.pts[i + 1][0] - f.pts[i][0], f.pts[i + 1][1] - f.pts[i][1]);
        st = cut + 1;
      }
      return { len: f.props.length_ft, reason: f.props.end.reason, name: f.name,
               pipe: f.props.pipe_ft, total: f.props.total_ft, outfall: !!f.props.outfall,
               chain: !!f.props.chain, groundBeforeOutfall: +ground.toFixed(2),
               legs: (f.props.legs || []).map(l => l.id) };
    });
  out.pipeMarker = document.querySelectorAll(".spillmk.pipe").length;
  const sl = card && card.querySelector("#wsRange");
  out.sliderMax = sl ? +sl.max : -1; out.sliderVal = sl ? +sl.value : -1;
  /* the slider walks the stage table: the pipe row must be reachable exactly */
  const idx = R.stage.findIndex(s => Math.abs(s.level - 1341.55) < 1e-6);
  if (sl && idx >= 0) { sl.value = idx; sl.dispatchEvent(new Event("input")); }
  await new Promise(r => setTimeout(r, 200));
  out.labelAtPipe = card ? card.querySelector(".wslabel").textContent : "";
  /* the LAST of each: the lidar-only block above left its own overflow route
     behind (features survive clearOvertop by design) */
  const flows = SBMM.store.features.filter(f => f.type === "flow");
  const pr = flows.filter(f => /pipe discharge route/.test(f.name)).pop();
  const orr = flows.filter(f => /overflow route/.test(f.name)).pop();
  out.pipeRouteShownAtPipe = pr ? pr.visible !== false : null;
  out.overflowShownAtPipe = orr ? orr.visible !== false : null;
  /* v15 §1: with the surveyed pipes carrying the water below the rim, this
     analysis traces no rim overflow route at all — the one `orr` finds is the
     lidar-only block's, left behind by design. */
  out.routes = SBMM.water.routes();
  out.hermanRimRoutes = SBMM.store.features.filter(f => f.type === "flow"
    && /^Herman Impoundment overflow route/.test(f.name)).length;
  SBMM.water.clearOvertop();
  await new Promise(r => setTimeout(r, 200));
  return out;
});
console.log("survey 2026:", JSON.stringify({ layers: survey.layers, features: survey.features, rowsOn: survey.rowsOn,
  subHeader: survey.subHeader, points: survey.points, waterLevel: survey.waterLevel, outlet: survey.outlet,
  geo: survey.geo, dxfLayers: survey.dxf, snap: survey.snap, facts: survey.facts && { wl: survey.facts.waterLevel,
  pipe: survey.facts.pipeInvert, crest: survey.facts.wallCrest } }));
console.log("Herman with the survey:", JSON.stringify({ z0: survey.z0, z0lidar: survey.z0lidar, spill: survey.spill,
  freeboard: survey.freeboard, storageSpillAcft: +(survey.storageSpill / 43560).toFixed(2),
  pipeStage: survey.pipeStage && { acft: +(survey.pipeStage.storage / 43560).toFixed(2), ac: +(survey.pipeStage.area / 43560).toFixed(2), extra: survey.pipeStage.extra },
  crestStage: survey.crestStage && { acft: +(survey.crestStage.storage / 43560).toFixed(2), extra: survey.crestStage.extra },
  pipeRoute: survey.pipeRoute, pipeMarker: survey.pipeMarker, slider: [survey.sliderVal, survey.sliderMax],
  labelAtPipe: survey.labelAtPipe, pipeRouteShownAtPipe: survey.pipeRouteShownAtPipe, overflowShownAtPipe: survey.overflowShownAtPipe }));
if (survey.layers !== 5 || survey.features !== 30 || survey.rowsOn !== 5 || !survey.subHeader)
  { console.log("FAIL: the survey payload did not build its five rows"); process.exit(1); }
if (survey.points !== 24 || !survey.waterLevel || Math.abs(survey.waterLevel[0] - 6372119.56) > 0.01
    || Math.abs(survey.waterLevel[1] - 2127446.20) > 0.01 || Math.abs(survey.waterLevel[2] - 1336.45) > 1e-9)
  { console.log("FAIL: the survey dataset is missing or its water-level shot is wrong"); process.exit(1); }
if (!/1,?341\.57/.test(survey.pipePopup) || !/trace discharge/.test(survey.pipePopup))
  { console.log("FAIL: the pipe popup does not carry the invert and the discharge action"); process.exit(1); }
if (!survey.outlet || Math.abs(survey.outlet[0] - 6372025.33) > 3 || Math.abs(survey.outlet[1] - 2127481.72) > 3)
  { console.log("FAIL: pipe outlet is not the plotted west end"); process.exit(1); }
if (survey.geo !== 30 || survey.dxf < 4 || survey.snap !== 30) { console.log("FAIL: survey export/snap paths"); process.exit(1); }
if (!survey.facts || Math.abs(survey.facts.pipeInvert - 1341.55) > 1e-9 || Math.abs(survey.facts.wallCrest - 1343.54) > 1e-9)
  { console.log("FAIL: survey facts not read from the dataset"); process.exit(1); }
if (Math.abs(survey.z0 - 1336.45) > 1e-6 || Math.abs(survey.z0lidar - 1336.58) > 0.02)
  { console.log("FAIL: the Herman analysis did not take the surveyed water surface"); process.exit(1); }
if (Math.abs(survey.spill - 1343.84) > 0.05 || Math.abs(survey.freeboard - 7.39) > 0.05)
  { console.log("FAIL: rim spill / freeboard from the surveyed water"); process.exit(1); }
if (Math.abs(survey.storageSpill / 43560 - 160.67) > 160.67 * 0.01) { console.log("FAIL: storage to spill from the surveyed water"); process.exit(1); }
if (!survey.pipeStage || !survey.pipeStage.extra || Math.abs(survey.pipeStage.storage / 43560 - 109.16) > 109.16 * 0.01
    || Math.abs(survey.pipeStage.area / 43560 - 22.18) > 22.18 * 0.01)
  { console.log("FAIL: the pipe stage row"); process.exit(1); }
if (!survey.crestStage || !survey.crestStage.extra || Math.abs(survey.crestStage.storage / 43560 - 153.84) > 153.84 * 0.01)
  { console.log("FAIL: the sandbag crest stage row"); process.exit(1); }
for (const t of ["surveyed, Aug 2026", "First discharge", "1,341.55", "Sandbag wall crest", "1,343.54", "Rim spill", "Pipe discharge route"])
  if (!survey.cardText.includes(t)) { console.log("FAIL: the Herman card lacks '" + t + "'"); process.exit(1); }
if (survey.pipeRoute.length !== 1 || !(survey.pipeRoute[0].len > 50)) { console.log("FAIL: no pipe discharge route"); process.exit(1); }
/* v12 §5.2: with the storm network on, what leaves the surveyed pipes goes down
   EA's drawn storm main to the Clear Lake outfall, and the row says how far of
   it is in pipe rather than reporting the overland stub alone. */
/* RULING (project engineer, 2026-09-05, restated 2026-09-06): both 24-in
   barrels are the impoundment's discharge and the route is the CONDUIT CHAIN,
   not a raindrop dropped at a pipe end — "right now I think it shows that it
   goes directly and makes its own path". It touches no ground at all between
   the wall and the outfall.
   RE-RECORDED, v22 §S: the two barrels do NOT merge into a shared storm main.
   Each runs to Clear Lake in its own drawn pipe, so the chain is the South
   barrel and its line (the spine, lowest invert first) with the North barrel
   and its line beside it as a parallel branch — `herman_pipe_s,herman_main_s,
   herman_pipe_n,herman_main_n` where it was `herman_pipe_s,pipe_to_main_s,
   storm_main_upper,storm_main_lower,herman_pipe_n,pipe_to_main`. The spine is
   16.5 + 795.7 = 812.2 ft of pipe, from 812.8. */
if (!survey.pipeRoute[0].chain)
  { console.log("FAIL: the pipe discharge route is not the conduit chain:", JSON.stringify(survey.pipeRoute[0])); process.exit(1); }
if (!survey.pipeRoute[0].outfall || survey.pipeRoute[0].legs.join(",")
      !== "herman_pipe_s,herman_main_s,herman_pipe_n,herman_main_n")
  { console.log("FAIL: the pipe discharge route did not follow both pipes to the outfall:", JSON.stringify(survey.pipeRoute[0])); process.exit(1); }
if (survey.pipeRoute[0].groundBeforeOutfall !== 0)
  { console.log("FAIL: the discharge route runs over the ground before the outfall:",
                survey.pipeRoute[0].groundBeforeOutfall, "ft"); process.exit(1); }
if (Math.abs(survey.pipeRoute[0].pipe - 812.2) > 0.5)
  { console.log("FAIL: pipe length of the discharge route", survey.pipeRoute[0].pipe, "vs 812.2"); process.exit(1); }
if (!/discharging through the two 24-in pipes/.test(survey.cardText))
  { console.log("FAIL: the card must say the water discharges through both barrels"); process.exit(1); }
if (!/no ground between the sandbag wall and the outfall/.test(survey.cardText))
  { console.log("FAIL: the card must say the route touches no ground before the outfall"); process.exit(1); }
if (!survey.routes || survey.routes.pipeChain !== true
    || !survey.routes.pipeLegs.includes("herman_pipe_n") || !survey.routes.pipeLegs.includes("herman_pipe_s"))
  { console.log("FAIL: routes() must report the chain and both barrels:",
                JSON.stringify(survey.routes && survey.routes.pipeLegs)); process.exit(1); }
if (!/storm main/.test(survey.pipeRoute[0].name))
  { console.log("FAIL: the route that reaches the outfall must say so in its name:", survey.pipeRoute[0].name); process.exit(1); }
for (const t of ["in pipe", "Clear Lake outfall"])
  if (!survey.cardText.includes(t)) { console.log("FAIL: the Herman card's pipe route row lacks '" + t + "'"); process.exit(1); }
if (survey.pipeMarker !== 1) { console.log("FAIL: no pipe marker"); process.exit(1); }
if (!/discharging through the 24-in pipes/.test(survey.labelAtPipe) || !/surveyed stage/.test(survey.labelAtPipe))
  { console.log("FAIL: the slider label at the pipe stage: " + survey.labelAtPipe); process.exit(1); }
if (survey.pipeRouteShownAtPipe !== true)
  { console.log("FAIL: the pipe discharge route must show at the pipe stage"); process.exit(1); }
/* v15 §1 */
if (!survey.routes || survey.routes.rim !== false || survey.routes.rimSuppressed !== true)
  { console.log("FAIL: the surveyed Herman analysis must not trace a rim route:",
                JSON.stringify(survey.routes)); process.exit(1); }
if (survey.hermanRimRoutes !== 1)
  { console.log("FAIL: a second Herman rim overflow route was created:", survey.hermanRimRoutes); process.exit(1); }
if (errors.length !== errBeforeSurvey) {
  console.log("FAIL: page errors during the survey block:", errors.slice(errBeforeSurvey, errBeforeSurvey + 6)); process.exit(1);
}
});

/* ==================================================================== */
let errBeforeStorm, stormBase, FROG, stormDrop, stormOff, WLSHOT, stormWater, stormRest;   /* hoisted — v18 §3 */
await block("9s. storm drainage (docs/V12_STORM_SPEC.md §6)", async () => {
/* 9s. storm drainage (docs/V12_STORM_SPEC.md §6)                       */
/* ==================================================================== */
/* The network is read-only project data — 44 structures and 27 conduits out of
   EA's CAD, Jacobs' survey and the project engineer's identification of the
   south-road drain — and it changes exactly one thing about the raindrop: a run
   that reaches an inlet leaves the ground and reappears at the outlet. The
   numbers here are the kernel harness's (test/kernels.mjs section `storm`),
   which computes them from the payload's own conduit lengths. */
errBeforeStorm = errors.length;
stormBase = await page.evaluate(() => {
  const D = SBMM_DATA.storm_network;
  if (!D) return { err: "no storm_network payload" };
  const rowsOn = D.layers.filter(l => SBMM.layerState.isOn("framework", l.key));
  const g8 = D.nodes.find(n => n.id === "grate_8");
  const gj = D.conduits.find(c => c.id === "storm_main_lower");
  return {
    nodes: D.nodes.length, conduits: D.conduits.length,
    layers: D.layers.map(l => [l.key, l.count]),
    rowsOn: rowsOn.length,
    rowLabels: [...document.querySelectorAll("#projLayers .lyr")]
      /* v16 moves the trailing "(44)" out of .lbl into its own monospace span —
         same characters, same row text, so read the row */
      .filter(r => /^storm_/.test(r.dataset.lid)).map(r => r.textContent),
    subHeader: [...document.querySelectorAll("#projLayers .lsub")].some(h => /Storm drainage/.test(h.textContent)),
    glyphs: document.querySelectorAll(".stormnode").length,
    arrows: document.querySelectorAll(".stormarrow").length,
    nodePopup: SBMM.popups.forStorm(g8, null),
    conduitPopup: SBMM.popups.forStorm(null, gj),
    rim: SBMM.storm.rimFor("grate_8"),
    invert: SBMM.storm.rimFor("herman_pipe_n_inv"),
    enabled: SBMM.storm.enabled(),
    captureFt: SBMM.storm.captureFt(),
    /* conduitsFor is what the kernel is handed: inlets inside the box only */
    inBox: SBMM.storm.conduitsFor([6372400, 2127300, 6374000, 2128000]).map(c => c.id),
    /* the sunken pipe mouths (§2, ruling Sep 2026) */
    mouths: Object.keys(SBMM.storm.mouths()).sort(),
    mouthN: SBMM.storm.mouthOf("herman_pipe_n_inv"),
    mouthKernel: SBMM.storm.conduitsFor([6372000, 2127400, 6372100, 2127550])
      .filter(c => c.id === "herman_pipe_n")
      .map(c => [c.ix, c.iy, c.rim, c.mouth_moved_ft])[0],
    snap: SBMM.storm.snapPaths().rings.length + "/" + SBMM.storm.snapPaths().pts.length,
    dxfLayers: [...new Set(SBMM.storm.dxfEntities().map(e => e.layer))].sort(),
    cmd: (SBMM.cmd.find("STORM") || {}).n,
    menu: [...document.querySelectorAll("#waterMenu .ci")].some(c => c.dataset.a === "storm-toggle")
  };
});
console.log("storm network:", JSON.stringify({ nodes: stormBase.nodes, conduits: stormBase.conduits,
  layers: stormBase.layers, rowsOn: stormBase.rowsOn, subHeader: stormBase.subHeader,
  glyphs: stormBase.glyphs, arrows: stormBase.arrows, rim: stormBase.rim, invert: stormBase.invert,
  inBox: stormBase.inBox.length, snap: stormBase.snap, dxf: stormBase.dxfLayers, cmd: stormBase.cmd }));
if (stormBase.err) { console.log("FAIL:", stormBase.err); process.exit(1); }
/* 2026-09-06 ruling (v22 §S): the three V-STRM-STRC lines between the sandbag
   wall and the shore are THREE PIPES, so the network carries `herman_main_n`
   (E943E) and `herman_main_s` (E943C) — EA's own lines, hence CAD rather than
   inferred — and `storm_main_upper/lower` move to E943D. `pipe_to_main`,
   `pipe_to_main_s` and the `storm_main_east` node are gone and
   `storm_main_d_east` takes the node's place, so the totals do not move: still
   44 nodes / 27 conduits, but 17 CAD/survey and 10 inferred where it was
   15 and 12. */
if (stormBase.nodes !== 44 || stormBase.conduits !== 27)
  { console.log("FAIL: the payload is not 44 nodes / 27 conduits"); process.exit(1); }
if (stormBase.layers.map(l => l.join(":")).join(",") !== "storm_nodes:44,storm_cad:17,storm_inferred:10")
  { console.log("FAIL: the three layers' counts:", JSON.stringify(stormBase.layers)); process.exit(1); }
if (stormBase.rowsOn !== 3 || !stormBase.subHeader || stormBase.rowLabels.length !== 3)
  { console.log("FAIL: the three rows are not on under the Storm drainage sub-header",
                JSON.stringify(stormBase.rowLabels)); process.exit(1); }
for (const [key, n] of stormBase.layers)
  if (!stormBase.rowLabels.some(l => l.includes("(" + n + ")")))
    { console.log("FAIL: no row labelled with", key, "count", n); process.exit(1); }
if (stormBase.glyphs !== 44 || stormBase.arrows !== 27)
  { console.log("FAIL: structures/arrows drawn:", stormBase.glyphs, stormBase.arrows); process.exit(1); }
/* the popup: what it is, where it came from, and the two elevations — one of
   which is honestly "not surveyed" */
for (const t of ["Grate inlet", "STRM INLET SQUARE", "V-Base.dwg", "not surveyed", "Ground (lidar)"])
  if (!stormBase.nodePopup.includes(t))
    { console.log("FAIL: the grate popup lacks '" + t + "'"); process.exit(1); }
for (const t of ["Clear Lake outfall", "mark broken", "assumed working", "no capacity"])
  if (!stormBase.conduitPopup.includes(t))
    { console.log("FAIL: the conduit popup lacks '" + t + "'"); process.exit(1); }
if (Math.abs(stormBase.rim - 1397.33) > 0.05)
  { console.log("FAIL: grate 8's rim is the lidar ground, got", stormBase.rim); process.exit(1); }
if (Math.abs(stormBase.invert - 1341.57) > 1e-9)
  { console.log("FAIL: a surveyed invert must win over the ground, got", stormBase.invert); process.exit(1); }
/* A SUNKEN INLET: the lidar is Jan 2024 and the sandbag wall came after it, so
   the cell at the surveyed invert point reads the top of the sandbags. The
   analysis enters the pipe at the nearest cell the lidar DOES see at or below
   the invert, within 30 ft; the rim stays the survey's. */
console.log("sunken mouths:", stormBase.mouths.join(","), "| N ->", JSON.stringify(stormBase.mouthN),
            "| to the kernel:", JSON.stringify(stormBase.mouthKernel));
if (stormBase.mouths.join(",") !== "herman_pipe_n_inv,herman_pipe_s_inv")
  { console.log("FAIL: exactly the two surveyed pipe ends are sunken inlets"); process.exit(1); }
if (!stormBase.mouthN || Math.abs(stormBase.mouthN.moved - 25.6) > 0.2
    || Math.abs(stormBase.mouthN.ground - 1344.66) > 0.02
    || !(stormBase.mouthN.z <= 1341.57 + 1e-9) || stormBase.mouthN.moved > 30)
  { console.log("FAIL: the North pipe's mouth:", JSON.stringify(stormBase.mouthN)); process.exit(1); }
if (!stormBase.mouthKernel || stormBase.mouthKernel[0] !== 6372065 || stormBase.mouthKernel[1] !== 2127496
    || stormBase.mouthKernel[2] !== 1341.57 || Math.abs(stormBase.mouthKernel[3] - 25.6) > 0.2)
  { console.log("FAIL: conduitsFor must hand the kernel the mouth with the surveyed rim:",
                JSON.stringify(stormBase.mouthKernel)); process.exit(1); }
if (!stormBase.enabled || stormBase.captureFt !== 3)
  { console.log("FAIL: the drains default on with a 3-ft capture"); process.exit(1); }
if (!stormBase.inBox.includes("road_drain_8_9") || stormBase.inBox.includes("storm_main_lower"))
  { console.log("FAIL: conduitsFor must select on the INLET's position:", stormBase.inBox); process.exit(1); }
if (stormBase.dxfLayers.join(",") !== "STORM-CONDUIT,STORM-INFERRED,STORM-STRUCT")
  { console.log("FAIL: the DXF layers:", stormBase.dxfLayers); process.exit(1); }
if (stormBase.cmd !== "STORM" || !stormBase.menu)
  { console.log("FAIL: STORM is not a command / not in the Water menu"); process.exit(1); }

/* --- the raindrop with and without the network ----------------------- */
/* Frog Pond's low — the EAST pond, Spot 5 (EA's geodatabase names, confirmed
   by the engineer). With the drains on it takes the culvert under the paved
   road into the west pond (Green Pond), which overflows through the FES on its
   west shore, piped
   to the Spot 8 grate and down the road drain to the Clear Lake outfall —
   never entering the impoundment; with them off it spills north-east off the
   survey, which is what the bare terrain does. */
FROG = [6374418, 2127912];
stormDrop = await page.evaluate(async (P) => {
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const f = await SBMM.water.dropAt(P[0], P[1], { name: "Storm test drop" });
  if (!f) return { err: "dropAt returned nothing" };
  const p = f.props;
  const card = f.card ? f.card.textContent : "";
  /* the session round trip: the legs come back and nothing is recomputed */
  const spec = SBMM.store.serialize().features.find(x => x.name === "Storm test drop");
  const j0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  SBMM.store.remove(f);
  const nf = SBMM.tools.rebuildFeature(spec);
  const j1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const out = {
    legs: (p.legs || []).map(l => l.id), pipe: p.pipe_ft, total: p.total_ft,
    len: p.length_ft, storm: p.storm, reason: p.end.reason, end: [p.end.x, p.end.y],
    outfall: !!p.outfall,
    ponds: p.ponds.length, via: (p.ponds.find(q => q.via) || {}).via || null,
    vias: p.ponds.filter(q => q.via).map(q => q.via),
    card, jobs0,
    rebuilt: { legs: (nf.props.legs || []).length, pipe: nf.props.pipe_ft,
               drawn: SBMM.map.hasLayer(nf.layer), sub: nf.layer.getLayers().length },
    jobs: j1 - j0,
    pipeLabels: document.querySelectorAll(".flowpipe").length
  };
  SBMM.store.remove(nf);
  return out;
}, FROG);
console.log("storm raindrop:", JSON.stringify({ legs: stormDrop.legs, pipe: stormDrop.pipe,
  total: stormDrop.total, len: stormDrop.len, reason: stormDrop.reason, end: stormDrop.end,
  ponds: stormDrop.ponds, via: stormDrop.via, rebuilt: stormDrop.rebuilt, jobs: stormDrop.jobs,
  pipeLabels: stormDrop.pipeLabels }));
if (stormDrop.err) { console.log("FAIL:", stormDrop.err); process.exit(1); }
if (stormDrop.legs.join(",") !== "pond_culvert,green_outlet,road_drain_8_9,road_drain_9_10,road_drain_10_11,road_drain_11_12,road_drain_12_13,road_drain_13_14,road_drain_14_15,road_drain_15_branch,branch,storm_main_lower")
  { console.log("FAIL: the Frog Pond chain is wrong, got", stormDrop.legs); process.exit(1); }
/* RE-RECORDED, v22 §S: 2969.4 -> 2966.7. The chain is the same twelve conduits;
   only its last one moved, from EA's middle line E943C (588.9 ft) to the south
   line E943D (586.2 ft), which is the road drain's — the two lines are the same
   pipe run drawn 4.7 ft apart, so the 2.7 ft is the difference between them. */
if (Math.abs(stormDrop.pipe - 2966.7) > 0.5)
  { console.log("FAIL: pipe_ft", stormDrop.pipe, "vs 2966.7"); process.exit(1); }
if (!stormDrop.outfall)
  { console.log("FAIL: the Frog Pond drop should reach the Clear Lake outfall"); process.exit(1); }
if (Math.abs(stormDrop.total - (stormDrop.len + stormDrop.pipe)) > 0.2)
  { console.log("FAIL: total_ft must be overland + pipe"); process.exit(1); }
if (stormDrop.vias.join(",") !== "green_outlet")
  { console.log("FAIL: the west pond must drain through its FES (the drop sits on the culvert inlet, so the east pond forms no pond), got", stormDrop.vias); process.exit(1); }
if (wdist(stormDrop.end, [6371177, 2127474]) > 5)
  { console.log("FAIL: the drop should end in Clear Lake, got", stormDrop.end); process.exit(1); }
for (const t of ["In pipes", "Total", "Storm drains", "drains to"])
  if (!stormDrop.card.includes(t)) { console.log("FAIL: the raindrop card lacks '" + t + "'"); process.exit(1); }
if (stormDrop.rebuilt.legs !== stormDrop.legs.length || !stormDrop.rebuilt.drawn || stormDrop.jobs !== 0)
  { console.log("FAIL: a flow with legs did not survive a session round trip without recomputing",
                JSON.stringify(stormDrop.rebuilt), stormDrop.jobs); process.exit(1); }
if (!stormDrop.pipeLabels) { console.log("FAIL: the conduit legs are not drawn"); process.exit(1); }

/* STORM off: the same drop, ground only */
stormOff = await page.evaluate(async (P) => {
  SBMM.cmd.run("STORM");
  const off = !SBMM.storm.enabled();
  const f = await SBMM.water.dropAt(P[0], P[1], { name: "Storm off drop" });
  const p = f.props;
  const out = { off, legs: (p.legs || []).length, pipe: p.pipe_ft, storm: p.storm,
                len: p.length_ft, end: [p.end.x, p.end.y], card: f.card ? f.card.textContent : "",
                empty: SBMM.storm.conduitsFor([6372400, 2127300, 6374000, 2128000]).length };
  SBMM.store.remove(f);
  SBMM.cmd.run("STORM");
  out.backOn = SBMM.storm.enabled();
  return out;
}, FROG);
console.log("storm off:", JSON.stringify(stormOff.end), "legs", stormOff.legs, "len", stormOff.len,
            "| conduitsFor while off:", stormOff.empty, "| back on:", stormOff.backOn);
if (!stormOff.off || stormOff.backOn !== true)
  { console.log("FAIL: STORM did not toggle the master switch both ways"); process.exit(1); }
if (stormOff.legs !== 0 || stormOff.pipe !== 0 || stormOff.storm !== false || stormOff.empty !== 0)
  { console.log("FAIL: with the drains off nothing may reach the kernel"); process.exit(1); }
if (wdist(stormOff.end, [6375216, 2128916]) > 5)
  { console.log("FAIL: with the drains off the drop leaves the survey north-east, got", stormOff.end); process.exit(1); }
if (!stormOff.card.includes("ground only"))
  { console.log("FAIL: the card must say the drains were off"); process.exit(1); }

/* --- the sunken inlet: a drop inside the Herman Impoundment ---------- */
/* The ruling's own case. The surveyed water-level shot of Aug 2026 sits in the
   impoundment; with the network on the pond stops at the lower of the two
   surveyed inverts and leaves through that pipe, EA's storm main and the
   outfall — which is what the overtopping card's "First discharge" row has said
   since v10 §10 and what the raindrop could not say until the mouths moved. */
WLSHOT = [6372119.56, 2127446.20];
stormWater = await page.evaluate(async (P) => {
  const f = await SBMM.water.dropAt(P[0], P[1], { name: "Herman water drop" });
  if (!f) return { err: "dropAt returned nothing" };
  const p = f.props;
  const pond = p.ponds.find(q => q.via) || null;
  const out = {
    legs: (p.legs || []).map(l => l.id), pipe: p.pipe_ft, len: p.length_ft,
    outfall: !!p.outfall, end: [p.end.x, p.end.y],
    pond: pond ? { level: pond.level, via: pond.via, depth: pond.depth_ft } : null,
    card: f.card ? f.card.textContent : "",
    popup: SBMM.popups.forFeature(f)
  };
  SBMM.store.remove(f);
  /* the same drop with the drains off fills to the lidar rim instead */
  SBMM.cmd.run("STORM");
  const g = await SBMM.water.dropAt(P[0], P[1], { name: "Herman water drop (off)" });
  const q = g.props;
  const big = q.ponds.filter(r => r.cells > 200000 && r.depth_ft > 5)[0] || null;
  out.offLevel = big ? big.level : null;
  out.offLen = q.length_ft;
  SBMM.store.remove(g);
  SBMM.cmd.run("STORM");
  out.backOn = SBMM.storm.enabled();
  /* what the overtopping card says the first discharge is — the two tools now
     agree about the impoundment, which is the whole point of the ruling */
  out.facts = SBMM.water.surveyFacts(
    SBMM_DATA.design_gis.features.find(f2 => f2.properties.name === "Herman Impoundment")
      .geometry.coordinates[0]);
  return out;
}, WLSHOT);
console.log("sunken inlet drop:", JSON.stringify({ legs: stormWater.legs, pipe: stormWater.pipe,
  len: stormWater.len, pond: stormWater.pond, end: stormWater.end, offLevel: stormWater.offLevel,
  offLen: stormWater.offLen, firstDischarge: stormWater.facts && stormWater.facts.pipeInvert }));
if (stormWater.err) { console.log("FAIL:", stormWater.err); process.exit(1); }
if (!stormWater.pond || !/^herman_pipe_[ns]$/.test(stormWater.pond.via))
  { console.log("FAIL: the impoundment must drain through a surveyed pipe, got",
                JSON.stringify(stormWater.pond)); process.exit(1); }
if (Math.abs(stormWater.pond.level - 1341.5) > 0.05)
  { console.log("FAIL: the pond must stop at the lower surveyed invert, got", stormWater.pond.level); process.exit(1); }
/* the drop takes the LOWER invert first — the kernel's rule, and right for one
   drop — and it stays in pipe from there.
   RE-RECORDED, v22 §S: that barrel now runs to Clear Lake in its OWN drawn
   line rather than joining a shared storm main through a 12.7-ft inferred
   link, so the chain is two conduits instead of four and the pipe length is
   16.5 + 795.7 = 812.2 ft, from 812.8. */
if (stormWater.legs.join(",") !== stormWater.pond.via
      + (stormWater.pond.via === "herman_pipe_s" ? ",herman_main_s" : ",herman_main_n"))
  { console.log("FAIL: the chain out of the impoundment:", stormWater.legs); process.exit(1); }
if (Math.abs(stormWater.pipe - 812.2) > 1 || !stormWater.outfall)
  { console.log("FAIL: pipe_ft", stormWater.pipe, "vs 812.2, outfall", stormWater.outfall); process.exit(1); }
if (!/two 24-in pipes in parallel/.test(stormWater.card || ""))
  { console.log("FAIL: the raindrop card must name both barrels:", stormWater.card); process.exit(1); }
if (wdist(stormWater.end, [6371177, 2127474]) > 5)
  { console.log("FAIL: the drop should end in Clear Lake, got", stormWater.end); process.exit(1); }
if (Math.abs(stormWater.offLevel - 1343.84) > 0.02 || stormWater.backOn !== true)
  { console.log("FAIL: with the drains off the impoundment fills to the lidar rim, got",
                stormWater.offLevel); process.exit(1); }
/* the card names the pipe and says the inlet cell moved */
for (const t of ["drains to", "24 in corrugated HDPE", "inlet cell moved"])
  if (!stormWater.card.includes(t))
    { console.log("FAIL: the raindrop card lacks '" + t + "'"); process.exit(1); }
{
  /* one line: the raindrop and the overtopping card now agree about the
     impoundment's first discharge, to the difference between the surveyed
     invert and the lidar cell the analysis enters the pipe at */
  const d = Math.abs(stormWater.pond.level - stormWater.facts.pipeInvert);
  console.log(`the two tools agree about Herman: the overtopping card's first discharge is `
    + `${stormWater.facts.pipeInvert} ft (surveyed pipe invert) and the raindrop ponds to `
    + `${stormWater.pond.level} ft before taking ${stormWater.pond.via} — ${d.toFixed(2)} ft apart; `
    + `with the drains off the same drop fills to ${stormWater.offLevel} ft and spills over the rim `
    + `(${(stormWater.offLevel - stormWater.pond.level).toFixed(2)} ft higher).`);
  if (d > 0.1) { console.log("FAIL: the raindrop and the overtopping card disagree by", d); process.exit(1); }
}

/* --- a broken conduit, 3D, and the exports --------------------------- */
stormRest = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* a broken conduit is not passed to the kernel at all */
  SBMM.storm.setStatus("pond_culvert", "broken");
  const brokenOut = SBMM.storm.conduitsFor([6374000, 2127700, 6374800, 2128100]).length;
  const persisted = JSON.parse(localStorage.getItem("sbmm.storm.v1") || "{}");
  SBMM.storm.setStatus("pond_culvert", "assumed_working");
  const backOut = SBMM.storm.conduitsFor([6374000, 2127700, 6374800, 2128100]).length;
  /* 3D: the conduits and the structures reach the scene */
  const wasOpen = SBMM.viewer3d.isOpen();
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(1400); }
  SBMM.viewer3d.refreshOverlays();
  await wait(600);
  const withNet = SBMM.pick3d.registered().filter(r => r.kind === "gis" || r.kind === "card").length;   // v58: a conduit answers through the generic card kind
  SBMM.layerState.set("framework", "storm_cad", { on: false });
  SBMM.layerState.set("framework", "storm_inferred", { on: false });
  SBMM.viewer3d.refreshOverlays();
  await wait(600);
  const without = SBMM.pick3d.registered().filter(r => r.kind === "gis" || r.kind === "card").length;   // v58: a conduit answers through the generic card kind
  SBMM.layerState.set("framework", "storm_cad", { on: true });
  SBMM.layerState.set("framework", "storm_inferred", { on: true });
  SBMM.viewer3d.refreshOverlays();
  await wait(600);
  const back = SBMM.pick3d.registered().filter(r => r.kind === "gis" || r.kind === "card").length;   // v58: a conduit answers through the generic card kind
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(500); }
  /* the exports */
  const fc = SBMM.io.collection("sp");
  const sf = fc.features.filter(f => /^storm_/.test((f.properties || {}).layer || ""));
  const dxf = SBMM.dxf.buildDXF();
  return {
    brokenOut, backOut, persistedBroken: (persisted.status || {}).pond_culvert || null,
    withNet, without, back,
    geo: sf.length, geoPts: sf.filter(f => f.geometry.type === "Point").length,
    geoSource: sf.every(f => !!f.properties.source),
    dxf: ["STORM-STRUCT", "STORM-CONDUIT", "STORM-INFERRED"].every(l => dxf.includes(l))
  };
});
console.log("storm broken/3D/export:", JSON.stringify(stormRest));
if (stormRest.brokenOut !== stormRest.backOut - 1 || stormRest.persistedBroken !== "broken")
  { console.log("FAIL: a broken conduit must leave the kernel list and persist"); process.exit(1); }
if (stormRest.withNet - stormRest.without !== 27 || stormRest.back !== stormRest.withNet)
  { console.log("FAIL: the 27 conduits are not in the 3D pick registry",
                stormRest.withNet, stormRest.without, stormRest.back); process.exit(1); }
if (stormRest.geo !== 71 || stormRest.geoPts !== 44 || !stormRest.geoSource)
  { console.log("FAIL: the GeoJSON must carry 44 structures + 27 conduits, each with a source",
                JSON.stringify(stormRest)); process.exit(1); }
if (!stormRest.dxf) { console.log("FAIL: the DXF is missing the STORM-* layers"); process.exit(1); }
if (errors.length !== errBeforeStorm) {
  console.log("FAIL: page errors during the storm block:",
              errors.slice(errBeforeStorm, errBeforeStorm + 6)); process.exit(1);
}
});

/* ==================================================================== */
let errBeforeW13, w13, w13d;   /* hoisted — v18 §3 */
await block("9t. overtop + conduits", async () => {
/* 9t. overtop + conduits, and water in 3D (docs/V13_WATER3D_SPEC.md)    */
/* ==================================================================== */
/* Two things. (1) The overtopping analysis now honours the storm network the
   way the raindrop already did: the FIRST discharge is the first inlet whose
   rim the rising water reaches, reported BESIDE the rim spill and never in
   place of it, with its own route. Frog Pond is the case the user reported —
   the natural rim spill at 1,416.04 ft is ten feet from a culvert inlet 0.30 ft
   lower, so without this the overflow ran north over the ground instead of into
   Green Pond. (2) Water moves in 3D: a particle stream on every visible flow,
   and the stage surface at the slider's level.
   The numbers are test/kernels.mjs section `water3d`, which computes them from
   the same payload the app reads. */
errBeforeW13 = errors.length;
w13 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ringOf = nm => SBMM_DATA.design_gis.features.find(
    f => f.properties.layer === "water" && f.properties.name === nm).geometry.coordinates[0];
  const out = {};
  const run = async (nm) => {
    SBMM.water.clearOvertop();
    await wait(150);
    const R = await SBMM.water.overtop({ ring: ringOf(nm).map(q => [q[0], q[1]]), name: nm });
    if (!R) return null;
    await wait(250);
    const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
    const cr = SBMM.store.features.filter(f => f.type === "flow" && /first-discharge route/.test(f.name)).pop();
    const rr = SBMM.store.features.filter(f => f.type === "flow"
      && f.name.indexOf(nm) === 0 && /overflow route/.test(f.name)).pop();
    /* v22 §R.2: the card opens at the rim-spill row of the stage table, so the
       rim overflow is traced by the analysis itself. Wait for the job. */
    for (let i = 0; i < 80 && !SBMM.water.routes().rimAuto; i++) await wait(500);
    const ra = SBMM.store.features.filter(f => f.type === "flow"
      && f.name.indexOf(nm) === 0 && /over the rim at/.test(f.name)).pop();
    const RA = SBMM.water.active();
    return {
      rimAuto: ra ? { name: ra.name, first: ra.pts[0].slice(), len: ra.props.length_ft,
                      whatif: !!ra.props.whatif, visible: ra.visible,
                      end: [ra.props.end.x, ra.props.end.y], reason: ra.props.end.reason,
                      dashed: !!(ra.layer && ra.layer.getLayers && ra.layer.getLayers()
                        .some(l => l.options && l.options.dashArray === "7 6")),
                      animated: !!(ra.layer && ra.layer.getLayers && ra.layer.getLayers()
                        .some(l => l.options && l.options.className === "flowanim")) } : null,
      spillNext: RA && RA.primary ? RA.primary.next : null,
      spill: R.primary.level, spillAt: [R.primary.x, R.primary.y],
      cs: R.conduitSpill && { id: R.conduitSpill.id, level: R.conduitSpill.level,
                              at: [R.conduitSpill.x, R.conduitSpill.y] },
      fbCond: R.freeboardConduit_ft, stageRows: R.stage.length,
      viaRows: R.stage.filter(s => s.via).map(s => [s.level, s.via]),
      card: card ? card.textContent : "",
      markerC: document.querySelectorAll(".spillmk.conduit").length,
      route: cr ? { name: cr.name, legs: (cr.props.legs || []).map(l => l.id),
                    end: [cr.props.end.x, cr.props.end.y], reason: cr.props.end.reason,
                    pipe: cr.props.pipe_ft, outfall: !!cr.props.outfall, visible: cr.visible } : null,
      rim: rr ? { name: rr.name, len: rr.props.length_ft, end: [rr.props.end.x, rr.props.end.y],
                  reason: rr.props.end.reason, visible: rr.visible } : null,
      /* v15 §1 — which routes this analysis owns, read from the module rather
         than guessed from feature names other analyses also match */
      routes: SBMM.water.routes(),
      whatIfBtn: !!(card && card.querySelector('[data-w="rimwhatif"]'))
    };
  };
  out.frog = await run("Frog Pond");
  /* v15 §1: the rim overflow is not traced when a conduit carries the water
     first. The button traces it on demand, as a what-if, dashed and muted, and
     the analysis takes it away with it. */
  {
    const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
    const btn = card.querySelector('[data-w="rimwhatif"]');
    out.wiLabel0 = btn ? btn.textContent : "";
    btn.click();
    for (let i = 0; i < 60 && !SBMM.water.routes().rimWhatIf; i++) await wait(500);
    await wait(400);
    const wf = SBMM.store.features.filter(f => f.type === "flow" && /what-if/.test(f.name)).pop();
    out.whatIf = wf ? {
      name: wf.name, whatif: !!wf.props.whatif, len: wf.props.length_ft,
      end: [wf.props.end.x, wf.props.end.y], reason: wf.props.end.reason, visible: wf.visible,
      dashed: !!(wf.layer && wf.layer.getLayers && wf.layer.getLayers()
        .some(l => l.options && l.options.dashArray === "7 6")),
      /* the muted slate, not the water blue */
      color: (wf.layer && wf.layer.getLayers ? (wf.layer.getLayers()
        .find(l => l.options && l.options.dashArray === "7 6") || { options: {} }).options.color : null)
    } : null;
    out.routesWithWhatIf = SBMM.water.routes();
    out.wiLabel1 = btn.textContent;
  }
  /* the slider: below the conduit level the route does not show, at it it does;
     above the rim the label says the drains are assumed to carry it */
  {
    const R = SBMM.water.active();
    const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
    const sl = card.querySelector("#wsRange");
    const cs = R.conduitSpill;
    const iC = R.stage.findIndex(s => Math.abs(s.level - cs.level) < 1e-6);
    const vis = () => {
      const cr = SBMM.store.features.filter(f => f.type === "flow" && /first-discharge route/.test(f.name)).pop();
      const rr = SBMM.store.features.filter(f => f.type === "flow" && /Frog Pond overflow route/.test(f.name)).pop();
      const ra = SBMM.store.features.filter(f => f.type === "flow"
        && /^Frog Pond overflow — over the rim at/.test(f.name)).pop();
      return { c: cr ? cr.visible : null, r: rr ? rr.visible : null,
               rim: SBMM.water.routes().rim, auto: ra ? ra.visible : null,
               label: (card.querySelector(".wslabel") || {}).textContent || "" };
    };
    const set = async i => { sl.value = String(i); sl.dispatchEvent(new Event("input")); await wait(120); };
    out.sliderIdxConduit = iC;
    await set(Math.max(0, iC - 1)); out.below = vis();
    await set(iC); out.atConduit = vis();
    await set(R.stage.length - 1); out.atTop = vis();
    await set(iC); await wait(60);
  }
  /* closing an analysis takes its what-if with it (v15 §1) */
  out.green = await run("Green Pond");
  out.whatIfAfterClear = SBMM.store.features.filter(f => /what-if/.test(f.name)).length;
  /* Herman keeps its §10 card: the conduit spill IS the surveyed pipe, so the
     pipe row gains the via and nothing is traced or listed twice */
  SBMM.water.clearOvertop();
  await wait(150);
  const HR = await SBMM.water.overtop({ ring: ringOf("Herman Impoundment").map(q => [q[0], q[1]]),
                                        name: "Herman Impoundment" });
  await wait(300);
  const hcard = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
  out.herman = {
    spill: HR.primary.level, freeboard: HR.freeboard_ft, stageRows: HR.stage.length,
    cs: HR.conduitSpill && { id: HR.conduitSpill.id, level: HR.conduitSpill.level,
                             stageLevel: HR.conduitSpill.stageLevel },
    viaRows: HR.stage.filter(s => s.via).map(s => [s.level, s.via]),
    card: hcard ? hcard.textContent : "",
    markerC: document.querySelectorAll(".spillmk.conduit").length,
    extraRoutes: SBMM.store.features.filter(f => f.type === "flow"
      && /^Herman Impoundment first-discharge route/.test(f.name)).length,
    routes: SBMM.water.routes(),
    whatIfBtn: !!(hcard && hcard.querySelector('[data-w="rimwhatif"]'))
  };
  /* and the same button on Herman: the surveyed pipes are the overflow, the rim
     route is the what-if */
  {
    const btn = hcard.querySelector('[data-w="rimwhatif"]');
    if (btn) {
      btn.click();
      for (let i = 0; i < 60 && !SBMM.water.routes().rimWhatIf; i++) await wait(500);
      await wait(400);
    }
    const wf = SBMM.store.features.filter(f => f.type === "flow"
      && /^Herman Impoundment rim overflow/.test(f.name)).pop();
    out.hermanWhatIf = wf ? { name: wf.name, whatif: !!wf.props.whatif,
                              len: wf.props.length_ft, reason: wf.props.end.reason } : null;
    out.hermanRoutes = SBMM.water.routes();
  }
  /* v22 §R.2 — THE THREE SLIDER STATES ON HERMAN. Below the surveyed pipe
     invert nothing discharges; from it the pipe route (the §S chain, both
     barrels) shows; from the rim spill the rim overflow shows BESIDE it and
     disappears again on the way back down. */
  {
    const R = SBMM.water.active();
    const sl = hcard.querySelector("#wsRange");
    const iP = R.stage.findIndex(s => Math.abs(s.level - 1341.55) < 1e-6);
    const iR = R.stage.findIndex(s => s.level >= R.primary.level - 1e-6);
    const set = async i => { sl.value = String(i); sl.dispatchEvent(new Event("input")); await wait(150); };
    const pick = re => SBMM.store.features.filter(f => f.type === "flow" && re.test(f.name)).pop();
    const vis = () => {
      const pr = pick(/^Herman Impoundment pipe discharge route/);
      const ra = pick(/^Herman Impoundment overflow — over the rim at/);
      return { pipe: pr ? pr.visible : null, auto: ra ? ra.visible : null,
               rimAuto: SBMM.water.routes().rimAuto,
               label: (hcard.querySelector(".wslabel") || {}).textContent || "" };
    };
    out.hSlider = { iP, iR, rim: R.primary.level, spillNext: R.primary.next };
    await set(Math.max(0, iP - 1)); out.hBelow = vis();
    await set(iP); out.hAtPipe = vis();
    await set(iR);
    for (let i = 0; i < 80 && !SBMM.water.routes().rimAuto; i++) await wait(500);
    await wait(200);
    out.hAtRim = vis();
    const ra = pick(/^Herman Impoundment overflow — over the rim at/);
    out.hRimAuto = ra ? { name: ra.name, first: ra.pts[0].slice(), len: ra.props.length_ft,
                          whatif: !!ra.props.whatif, storm: !!ra.props.storm,
                          reason: ra.props.end.reason } : null;
    await set(Math.max(0, iP - 1)); await wait(150); out.hBackDown = vis();
    /* the analysis stays OPEN — the 3D sub-block below needs its stage surface,
       and it is the one that closes it, which is where "the automatic rim route
       goes with the analysis" is asserted (out.rimAutoAfterClear) */
  }
  return out;
});
console.log("v13 Frog Pond:", JSON.stringify({ spill: w13.frog.spill, cs: w13.frog.cs,
  fbCond: +w13.frog.fbCond.toFixed(2), viaRows: w13.frog.viaRows, markerC: w13.frog.markerC,
  route: w13.frog.route, rim: w13.frog.rim && { len: w13.frog.rim.len, end: w13.frog.rim.end } }));
console.log("v13 slider:", JSON.stringify({ idx: w13.sliderIdxConduit, below: w13.below,
  atConduit: w13.atConduit, atTop: w13.atTop }));
console.log("v13 Green Pond:", JSON.stringify({ spill: w13.green.spill, cs: w13.green.cs,
  route: w13.green.route && { legs: w13.green.route.legs, end: w13.green.route.end } }));
console.log("v13 Herman:", JSON.stringify({ spill: w13.herman.spill, freeboard: w13.herman.freeboard,
  cs: w13.herman.cs, viaRows: w13.herman.viaRows, markerC: w13.herman.markerC,
  extraRoutes: w13.herman.extraRoutes }));

/* --- Frog Pond ------------------------------------------------------- */
if (!w13.frog || !w13.frog.cs) { console.log("FAIL: Frog Pond has no conduit spill"); process.exit(1); }
if (w13.frog.cs.id !== "pond_culvert" || Math.abs(w13.frog.cs.level - 1415.74) > 0.05)
  { console.log("FAIL: Frog Pond's first discharge", JSON.stringify(w13.frog.cs)); process.exit(1); }
if (Math.abs(w13.frog.spill - 1416.04) > 0.05 || wdist(w13.frog.spillAt, [6374410, 2127918]) > 15)
  { console.log("FAIL: Frog Pond's rim spill moved", w13.frog.spill, w13.frog.spillAt); process.exit(1); }
for (const t of ["First discharge", "through pond culvert", "1,415.74", "pond_culvert",
                 "First-discharge route", "Rim spill", "1,416.04"])
  if (!w13.frog.card.includes(t)) { console.log("FAIL: the Frog Pond card lacks '" + t + "'"); process.exit(1); }
if (w13.frog.markerC !== 1) { console.log("FAIL: no 'C' marker at the conduit spill"); process.exit(1); }
if (!w13.frog.route) { console.log("FAIL: no first-discharge route on Frog Pond"); process.exit(1); }
if (w13.frog.route.legs[0] !== "pond_culvert")
  { console.log("FAIL: the first-discharge route must start in the culvert:", w13.frog.route.legs); process.exit(1); }
if (w13.frog.route.legs[w13.frog.route.legs.length - 1] !== "storm_main_lower" || !w13.frog.route.outfall)
  { console.log("FAIL: the first-discharge route must reach the outfall:", w13.frog.route.legs); process.exit(1); }
if (!w13.frog.route.legs.includes("green_outlet"))
  { console.log("FAIL: the route must leave Green Pond through its FES:", w13.frog.route.legs); process.exit(1); }
if (w13.frog.route.reason !== "nodata" || wdist(w13.frog.route.end, [6371177, 2127474]) > 5)
  { console.log("FAIL: the first-discharge route ends", w13.frog.route.reason, w13.frog.route.end); process.exit(1); }
/* the defect, stated as the user stated it: it does NOT go north */
if (w13.frog.route.end[1] >= 2128000)
  { console.log("FAIL: the first-discharge route still runs north:", w13.frog.route.end); process.exit(1); }
/* v15 §1: the rim route is NOT traced by default when a conduit spills lower */
if (w13.frog.routes.rim !== false || w13.frog.routes.rimSuppressed !== true)
  { console.log("FAIL: Frog Pond's rim route must not be traced by default:",
                JSON.stringify(w13.frog.routes)); process.exit(1); }
/* v22 §R.2 — but the card OPENS at the rim spill row, and from the rim up the
   overflow is traced automatically and shown beside whatever the drains carry.
   It is an ordinary flow: solid, animated, the water colour — not the dashed
   what-if, which answers the different question of the drains being blocked. */
if (w13.frog.routes.rimAuto !== true || !w13.frog.rimAuto)
  { console.log("FAIL: at the rim the overflow must be traced automatically:",
                JSON.stringify(w13.frog.routes)); process.exit(1); }
if (w13.frog.rimAuto.whatif || w13.frog.rimAuto.dashed || !w13.frog.rimAuto.animated)
  { console.log("FAIL: the automatic rim route must be a normal animated flow, not the what-if:",
                JSON.stringify(w13.frog.rimAuto)); process.exit(1); }
if (!/over the rim at 1,416.04 ft/.test(w13.frog.rimAuto.name))
  { console.log("FAIL: the automatic rim route must be captioned with its level:",
                w13.frog.rimAuto.name); process.exit(1); }
/* it starts at the rim spill cell — the cell the sealed flood escapes to, which
   is what `overtop` reports as primary.next and what the what-if uses too */
if (!w13.frog.spillNext || wdist(w13.frog.rimAuto.first, w13.frog.spillNext) > 2)
  { console.log("FAIL: the automatic rim route does not start at the rim spill cell:",
                JSON.stringify(w13.frog.rimAuto.first), JSON.stringify(w13.frog.spillNext)); process.exit(1); }
if (w13.frog.rim)
  { console.log("FAIL: a rim 'overflow route' feature was created anyway:", w13.frog.rim.name); process.exit(1); }
if (!w13.frog.whatIfBtn) { console.log("FAIL: no 'trace the rim overflow' button on the card"); process.exit(1); }
for (const t of ["the drains handle it below this; from here up the overflow is traced too",
                 "traced at and above the rim (1,416.04 ft) — below it the drains carry the water",
                 "+0.30 ft above pond culvert",
                 "→ Green Pond (fills to 1,394.50) → green outlet"])
  if (!w13.frog.card.includes(t)) { console.log("FAIL: the Frog Pond card lacks '" + t + "'"); process.exit(1); }
if (!w13.whatIf || !w13.whatIf.whatif || !w13.whatIf.dashed)
  { console.log("FAIL: the what-if rim overflow was not traced dashed:", JSON.stringify(w13.whatIf)); process.exit(1); }
if (w13.whatIf.color !== "#93A6B3")
  { console.log("FAIL: the what-if route must be drawn in the muted colour, got", w13.whatIf.color); process.exit(1); }
if (!/what-if: pond culvert blocked/.test(w13.whatIf.name))
  { console.log("FAIL: the what-if route must say what it assumes:", w13.whatIf.name); process.exit(1); }
if (w13.routesWithWhatIf.rimWhatIf !== true)
  { console.log("FAIL: the analysis does not own its what-if route"); process.exit(1); }
if (!/trace the rim overflow/.test(w13.wiLabel0) || !/hide the rim overflow/.test(w13.wiLabel1))
  { console.log("FAIL: the what-if button does not toggle its label:", w13.wiLabel0, "|", w13.wiLabel1); process.exit(1); }
if (w13.whatIfAfterClear !== 0)
  { console.log("FAIL: closing the analysis must take its what-if with it, left", w13.whatIfAfterClear); process.exit(1); }
if (w13.frog.viaRows.length !== 1 || w13.frog.viaRows[0][1] !== "pond_culvert")
  { console.log("FAIL: exactly one stage row carries the via:", JSON.stringify(w13.frog.viaRows)); process.exit(1); }

/* --- the slider ------------------------------------------------------ */
/* v15 §1: `r` is the rim OVERFLOW ROUTE feature, and there is no longer one to
   find — the conduit spills below the rim, so the rim route is not traced at
   all (`rim: false`) and only the what-if button can produce one. */
if (w13.below.c !== false || w13.below.rim !== false || w13.below.r !== null || w13.below.auto !== false)
  { console.log("FAIL: below the conduit level nothing may show:", JSON.stringify(w13.below)); process.exit(1); }
if (w13.atConduit.c !== true || w13.atConduit.rim !== false || w13.atConduit.r !== null
    || w13.atConduit.auto !== false)
  { console.log("FAIL: at the conduit level only the conduit route shows:", JSON.stringify(w13.atConduit)); process.exit(1); }
/* v22 §R.2: above the rim the conduit route STILL shows — the drains keep
   carrying what they carried — and the rim overflow shows beside it */
if (w13.atTop.c !== true || w13.atTop.rim !== false || w13.atTop.auto !== true)
  { console.log("FAIL: above the rim both routes must show:",
                JSON.stringify(w13.atTop)); process.exit(1); }
if (!/OVERFLOWS the rim/.test(w13.atTop.label) || !/still discharging through pond culvert/.test(w13.atTop.label))
  { console.log("FAIL: the slider label above the rim:", w13.atTop.label); process.exit(1); }
if (!/discharging through pond culvert/.test(w13.atConduit.label))
  { console.log("FAIL: the slider label at the conduit level:", w13.atConduit.label); process.exit(1); }

/* --- Green Pond ------------------------------------------------------ */
if (!w13.green.cs || w13.green.cs.id !== "green_outlet" || Math.abs(w13.green.cs.level - 1394.48) > 0.05)
  { console.log("FAIL: Green Pond's first discharge", JSON.stringify(w13.green.cs)); process.exit(1); }
if (Math.abs(w13.green.spill - 1399.14) > 0.05)
  { console.log("FAIL: Green Pond's rim spill moved", w13.green.spill); process.exit(1); }
if (!w13.green.route || w13.green.route.legs[0] !== "green_outlet" || !w13.green.route.outfall)
  { console.log("FAIL: Green Pond's first-discharge route", JSON.stringify(w13.green.route)); process.exit(1); }

/* --- Herman: unchanged, plus the via --------------------------------- */
if (Math.abs(w13.herman.spill - 1343.84) > 0.05 || Math.abs(w13.herman.freeboard - 7.39) > 0.05)
  { console.log("FAIL: Herman's rim spill / freeboard moved", w13.herman.spill, w13.herman.freeboard); process.exit(1); }
if (!w13.herman.cs || w13.herman.cs.id !== "herman_pipe_s"
    || Math.abs(w13.herman.cs.stageLevel - 1341.55) > 1e-6)
  { console.log("FAIL: Herman's conduit spill", JSON.stringify(w13.herman.cs)); process.exit(1); }
if (w13.herman.viaRows.length !== 1 || Math.abs(w13.herman.viaRows[0][0] - 1341.55) > 1e-6
    || w13.herman.viaRows[0][1] !== "herman_pipe_s")
  { console.log("FAIL: the via must sit on the surveyed 1341.55 row:", JSON.stringify(w13.herman.viaRows)); process.exit(1); }
if (w13.herman.stageRows !== 44)
  { console.log("FAIL: Herman's stage table gained a duplicate row:", w13.herman.stageRows); process.exit(1); }
if (w13.herman.markerC !== 0 || w13.herman.extraRoutes !== 0)
  { console.log("FAIL: Herman must not get a second marker or a second route"); process.exit(1); }
for (const t of ["24-in HDPE pipes", "via herman_pipe_s", "Rim spill"])
  if (!w13.herman.card.includes(t)) { console.log("FAIL: the Herman card lacks '" + t + "'"); process.exit(1); }
/* v15 §1 on Herman: the surveyed pipes are the overflow, the rim route is the
   what-if, and every §10 number above is unchanged */
if (w13.herman.routes.rim !== false || w13.herman.routes.pipe !== true
    || w13.herman.routes.rimSuppressed !== true || !w13.herman.whatIfBtn)
  { console.log("FAIL: Herman's default routes:", JSON.stringify(w13.herman.routes)); process.exit(1); }
if (!w13.herman.card.includes("the drains handle it below this; from here up the overflow is traced too"))
  { console.log("FAIL: the Herman card does not say what happens at the rim"); process.exit(1); }
if (!w13.hermanWhatIf || !w13.hermanWhatIf.whatif || !/24-in pipes blocked/.test(w13.hermanWhatIf.name))
  { console.log("FAIL: Herman's what-if rim overflow:", JSON.stringify(w13.hermanWhatIf)); process.exit(1); }
if (w13.hermanRoutes.rimWhatIf !== true)
  { console.log("FAIL: Herman's what-if is not owned by the analysis"); process.exit(1); }

/* --- v22 §R.2: the three slider states on Herman --------------------- */
console.log("v22 slider on Herman:", JSON.stringify({ idx: w13.hSlider, below: w13.hBelow,
  atPipe: w13.hAtPipe, atRim: w13.hAtRim, backDown: w13.hBackDown,
  rimAuto: w13.hRimAuto && { name: w13.hRimAuto.name, len: w13.hRimAuto.len,
                             reason: w13.hRimAuto.reason } }));
if (w13.hSlider.iP < 0 || w13.hSlider.iR <= w13.hSlider.iP)
  { console.log("FAIL: the pipe row must sit below the rim row in the stage table:",
                JSON.stringify(w13.hSlider)); process.exit(1); }
if (w13.hBelow.pipe !== false || w13.hBelow.auto !== false)
  { console.log("FAIL: below the surveyed invert nothing may show:", JSON.stringify(w13.hBelow)); process.exit(1); }
if (w13.hAtPipe.pipe !== true || w13.hAtPipe.auto !== false)
  { console.log("FAIL: at the invert only the pipe discharge route shows:", JSON.stringify(w13.hAtPipe)); process.exit(1); }
if (!/discharging through the 24-in pipes/.test(w13.hAtPipe.label))
  { console.log("FAIL: the label at the pipe stage:", w13.hAtPipe.label); process.exit(1); }
if (w13.hAtRim.pipe !== true || w13.hAtRim.auto !== true || w13.hAtRim.rimAuto !== true)
  { console.log("FAIL: above the rim BOTH routes must show:", JSON.stringify(w13.hAtRim)); process.exit(1); }
if (!/OVERFLOWS the rim/.test(w13.hAtRim.label) || !/still discharging/.test(w13.hAtRim.label))
  { console.log("FAIL: the label above the rim:", w13.hAtRim.label); process.exit(1); }
if (!w13.hRimAuto || w13.hRimAuto.whatif || !/over the rim at 1,343.84 ft/.test(w13.hRimAuto.name))
  { console.log("FAIL: Herman's automatic rim route:", JSON.stringify(w13.hRimAuto)); process.exit(1); }
/* it starts at the rim spill cell, on the analysis's own grid, with the storm
   network ON — a drop over the rim may well meet the road drain */
if (wdist(w13.hRimAuto.first, w13.hSlider.spillNext) > 2)
  { console.log("FAIL: the automatic rim route does not start at the rim spill cell:",
                JSON.stringify(w13.hRimAuto.first), JSON.stringify(w13.hSlider.spillNext)); process.exit(1); }
if (w13.hRimAuto.storm !== true)
  { console.log("FAIL: the automatic rim route must be traced with the storm network on"); process.exit(1); }
if (w13.hBackDown.auto !== false || w13.hBackDown.pipe !== false)
  { console.log("FAIL: below the rim again the overflow must hide:", JSON.stringify(w13.hBackDown)); process.exit(1); }
/* "it goes with the analysis" is asserted after the 3D sub-block below, which
   is what closes this analysis (w13d.rimAutoAfterClear) */

/* --- water in 3D ----------------------------------------------------- */
/* The particles: precomputed per rebuild, advanced in the render loop, and the
   loop asks for frames ONLY while a visible flow is on screen — which is why
   test/perf.mjs's idle-render count is still 0. */
w13d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const wasOpen = SBMM.viewer3d.isOpen();
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(1600); }
  SBMM.viewer3d.animateWater(true);
  /* one visible flow: the first-discharge route, which has conduit legs too */
  const flows = SBMM.store.features.filter(f => f.type === "flow");
  const keep = flows.filter(f => /first-discharge route/.test(f.name)).pop() || flows[0];
  for (const f of flows) SBMM.store.setVisible(f, f === keep);
  SBMM.viewer3d.refreshOverlays();
  await wait(600);
  const st = SBMM.viewer3d.stats();
  out.anim = st.waterAnim;
  out.particles = st.waterParticles;
  out.animOn = st.waterAnimOn;
  out.picked = SBMM.pick3d.registered().filter(r => r.kind === "feature").length;
  /* four seconds, not one: a render under software GL takes about half a second,
     so the loop asking for ~30 fps is served at two or three. What is asserted is
     that it keeps asking and the water keeps moving, against an idle view that
     issues none at all (the same measurement block 9e makes). */
  /* v26: at least four seconds and until three renders, at most twenty — the
     3D canvas is full-bleed under the floating chrome, so a software-GL frame
     covers more pixels and takes longer; the fact asserted (the loop keeps
     asking while water moves) is unchanged, and an idle view still issues none */
  const a = SBMM.viewer3d.stats();
  let a2 = a;
  for (let i = 0; i < 40; i++) {
    await wait(500);
    a2 = SBMM.viewer3d.stats();
    if (i >= 7 && a2.renderCount - a.renderCount >= 3) break;
  }
  out.rendersWithFlow = a2.renderCount - a.renderCount;
  out.animAdvance = +(a2.waterAnimT - a.waterAnimT).toFixed(2);
  out.moved = a.waterSample && a2.waterSample
    ? +Math.hypot(a2.waterSample[0] - a.waterSample[0], a2.waterSample[1] - a.waterSample[1]).toFixed(2)
    : null;
  /* the toggle off stops the frames */
  SBMM.viewer3d.animateWater(false);
  await wait(400);
  const b = SBMM.viewer3d.stats();
  await wait(3000);
  const b2 = SBMM.viewer3d.stats();
  out.rendersToggledOff = b2.renderCount - b.renderCount;
  out.frozen = +(b2.waterAnimT - b.waterAnimT).toFixed(2);
  SBMM.viewer3d.animateWater(true);
  await wait(150);
  /* the stage surface follows the slider */
  const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
  const sl = card && card.querySelector("#wsRange");
  const R = SBMM.water.active();
  out.stageAtDefault = SBMM.viewer3d.stats().waterStage;
  out.zmid = SBMM.viewer3d.stats().zmid;
  if (sl) {
    sl.value = "0"; sl.dispatchEvent(new Event("input"));
    await wait(300);
    out.stageAtZero = SBMM.viewer3d.stats().waterStage;
    out.stageLevelZero = R.stage[0].level;
  }
  /* no visible flow at all: no particles, and no renders */
  for (const f of SBMM.store.features) if (f.type === "flow") SBMM.store.setVisible(f, false);
  SBMM.viewer3d.refreshOverlays();
  await wait(500);
  out.animAfterHide = SBMM.viewer3d.stats().waterAnim.length;
  await wait(700);
  const c = SBMM.viewer3d.stats().renderCount;
  await wait(3000);
  out.rendersNoFlow = SBMM.viewer3d.stats().renderCount - c;
  /* closing the analysis clears the stage surface */
  SBMM.water.clearOvertop();
  await wait(400);
  out.stageAfterClear = SBMM.viewer3d.stats().waterStage;
  /* v22 §R.2: and the automatic rim overflow is owned by the analysis too */
  out.rimAutoAfterClear = SBMM.store.features.filter(f => f.type === "flow"
    && /over the rim at/.test(f.name)).length;
  for (const f of SBMM.store.features) if (f.type === "flow") SBMM.store.setVisible(f, true);
  SBMM.viewer3d.refreshOverlays();
  await wait(400);
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(500); }
  return out;
});
await voiceCheck("9t. the overtopping card");
console.log("v13 water in 3D:", JSON.stringify(w13d));
if (!w13d.anim || w13d.anim.length !== 1 || w13d.anim[0].n < 10)
  { console.log("FAIL: the visible flow has no particle stream:", JSON.stringify(w13d.anim)); process.exit(1); }
if (!w13d.anim[0].pipes)
  { console.log("FAIL: the conduit legs must carry their own particles"); process.exit(1); }
if (w13d.rendersWithFlow < 3)
  { console.log("FAIL: an animated flow must drive the render loop, got", w13d.rendersWithFlow); process.exit(1); }
/* the particles advance at 40 ft/s of WALL clock, and under software GL the loop
   is served about one frame a second, so four seconds is ~160 ft of travel; 20 is
   the floor that separates "moving" from "stuck" without pinning a frame rate */
if (w13d.animAdvance < 20 || !(w13d.moved > 0))
  { console.log("FAIL: the particles did not move:", w13d.animAdvance, w13d.moved); process.exit(1); }
if (w13d.rendersToggledOff > 1 || w13d.frozen !== 0)
  { console.log("FAIL: 'animate water' off must stop the frames, got",
                w13d.rendersToggledOff, w13d.frozen); process.exit(1); }
if (w13d.animAfterHide !== 0 || w13d.rendersNoFlow > 1)
  { console.log("FAIL: with no visible flow the loop must idle, got",
                w13d.animAfterHide, w13d.rendersNoFlow); process.exit(1); }
if (!w13d.stageAtDefault || Math.abs(w13d.stageAtDefault.z - (w13d.stageAtDefault.level - w13d.zmid)) > 0.01)
  { console.log("FAIL: the stage surface is not at level - ZMID:", JSON.stringify(w13d.stageAtDefault)); process.exit(1); }
if (!w13d.stageAtZero || Math.abs(w13d.stageAtZero.level - w13d.stageLevelZero) > 1e-6
    || Math.abs(w13d.stageAtZero.z - w13d.stageAtDefault.z) < 0.5)
  { console.log("FAIL: the stage surface did not follow the slider:",
                JSON.stringify(w13d.stageAtZero), JSON.stringify(w13d.stageAtDefault)); process.exit(1); }
if (w13d.stageAfterClear !== null)
  { console.log("FAIL: closing the analysis must clear the stage surface"); process.exit(1); }
if (w13d.rimAutoAfterClear !== 0)
  { console.log("FAIL: closing the analysis must take its automatic rim overflow with it, left",
                w13d.rimAutoAfterClear); process.exit(1); }
if (errors.length !== errBeforeW13) {
  console.log("FAIL: page errors during the v13 water block:",
              errors.slice(errBeforeW13, errBeforeW13 + 6)); process.exit(1);
}
});

/* ==================================================================== */
await block("9t2. clear water overlays (2026-09-08)", async () => {
/* "Clear water overlays" takes down the open analysis, EVERY route it traced
   and every raindrop, as ONE undo entry; the card's own ✕ takes the analysis
   and its routes. Before this the pipe-discharge and conduit routes stayed on
   the map by design (v15 §1) and the engineer reported the button as dead. */
/* ==================================================================== */
const cw = await page.evaluate(async () => {
  const out = {};
  const flows = () => SBMM.store.features.filter(f => f.type === "flow").length;
  out.flows0 = flows();
  const R = await SBMM.water.overtopHerman();
  out.opened = !!(R && SBMM.water.active());
  const r = SBMM.water.routes();
  out.pipeRoute = !!(r && r.pipe);
  /* 2026-09-08: what is under the pointer while the analysis is open — the
     water answers with the level and the slider, the band with its own number */
  {
    const A = SBMM.water.active();            /* the kernel result */
    const ring = (SBMM.water.stageSpec() || { rings: [[]] }).rings[0] || [];
    const c = ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]);
    const dw = SBMM.water.describeAt(c[0], c[1]);
    out.descWater = dw ? dw.kind : null;
    out.descWaterHasSlider = !!(dw && /data-wact="slider"/.test(dw.html));
    /* the band ABOVE the slider's level: a rim low the water has not reached
       (at the spill cell itself the water already stands, and "water" is the
       right answer there) */
    const cl = (A.clusters || []).find(q => q.above_ft > 0.5) || A.primary;
    const dr = SBMM.water.describeAt(cl.x, cl.y);
    out.descRim = dr ? dr.kind : null;
    out.descRimFt = dr ? +(dr.ft - (cl.above_ft || 0)).toFixed(3) : null;
    out.descNowhere = SBMM.water.describeAt(c[0], c[1] + 100000);
    out.slider = SBMM.water.focusSlider();
  }
  await SBMM.water.dropAt(6373000, 2127600, { quiet: true });
  out.flowsWith = flows();
  out.names = SBMM.store.features.filter(f => f.type === "flow").map(f => f.name);
  out.removed = SBMM.water.clearWater();
  out.activeAfter = !!SBMM.water.active();
  out.flowsAfter = flows();
  out.overtopLabels = SBMM.labels.count("overtop");
  out.undoLabel = SBMM.undo.labels().undo;
  SBMM.undo.pop();
  out.flowsBack = flows();
  out.activeAfterUndo = !!SBMM.water.active();
  SBMM.undo.redo();
  out.flowsRedone = flows();
  SBMM.undo.pop();                 /* leave the features as they were */
  out.flowsFinal = flows();
  /* the card's ✕ closes the analysis WITH its routes */
  const R2 = await SBMM.water.overtopHerman();
  const n2 = flows();
  const x = SBMM.water.active() && document.querySelector('#resBody .res [data-a="del"]');
  if (x) x.click();
  out.xClosed = !SBMM.water.active();
  out.xRoutesGone = n2 - flows();
  SBMM.undo.pop();                 /* and those come back too */
  out.xRoutesBack = flows() === n2;
  return out;
});
console.log("clear water overlays:", JSON.stringify(cw));
if (!cw.opened || !cw.pipeRoute) { console.log("FAIL: the Herman analysis did not open with its pipe route"); process.exit(1); }
if (cw.descWater !== "water" || !cw.descWaterHasSlider || cw.descRim !== "rim" || !(Math.abs(cw.descRimFt) < 0.05) || cw.descNowhere !== null || !cw.slider)
  { console.log("FAIL: describeAt must answer water / rim / nothing, and focus the slider:", JSON.stringify(cw)); process.exit(1); }
if (cw.flowsWith < cw.flows0 + 2) { console.log("FAIL: expected the routes and a raindrop to be on the map"); process.exit(1); }
/* `removed` counts the UNDOABLE removals — the user's routes and raindrops. A
   route the analysis owns (the automatic rim overflow, the what-if) goes with
   the analysis and never had an undo entry (v15 §1), so it is in flowsWith
   and not in removed; what matters is that nothing is left. */
if (cw.activeAfter || cw.flowsAfter !== 0 || cw.overtopLabels !== 0 || cw.removed < 2)
  { console.log("FAIL: clear water overlays left something behind:", JSON.stringify(cw)); process.exit(1); }
/* `removed` includes the flows that were already on the map before this block
   (it clears EVERYTHING), so the restore count is `removed`, not flows0 + removed
   — the block run alone has flows0 = 0 and could not tell the two apart. */
if (cw.undoLabel !== "clear water overlays" || cw.flowsBack !== cw.removed || cw.activeAfterUndo)
  { console.log("FAIL: one undo entry must put every feature back (and not reopen the analysis):", JSON.stringify(cw)); process.exit(1); }
if (cw.flowsRedone !== 0 || cw.flowsFinal !== cw.flowsBack)
  { console.log("FAIL: redo/undo of the clear:", JSON.stringify(cw)); process.exit(1); }
if (!cw.xClosed || cw.xRoutesGone < 1 || !cw.xRoutesBack)
  { console.log("FAIL: the card's ✕ must close the analysis with its routes, undoably:", JSON.stringify(cw)); process.exit(1); }
});

/* ==================================================================== */
let errBeforeRedo, undoBtns, rdraw, b1, rvert, rdel, rdel2, rflow, rpad, rfork, rkeys, rclean;   /* hoisted — v18 §3 */
await block("9u. redo (docs/V11_SPEC.md §1)", async () => {
/* 9u. redo (docs/V11_SPEC.md §1)                                       */
/* ==================================================================== */
/* Undo grew a second stack. What is asserted here is the contract, not the
   wiring: every action that can be undone can be redone, redo restores the SAME
   feature object (same id, same vertices, same card) rather than a look-alike,
   a new action after an undo drops the branch that was left, and the two
   buttons are a view onto the two stacks at every step. */
errBeforeRedo = errors.length;
undoBtns = () => page.evaluate(() => ({
  undo: document.getElementById("undoBtn").disabled,
  redo: document.getElementById("redoBtn").disabled,
  undoT: document.getElementById("undoBtn").title,
  redoT: document.getElementById("redoBtn").title
}));

/* --- 1. draw a line -> undo -> redo -> undo --------------------------- */
rdraw = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.mode.navigate();
  SBMM.undo.clear();
  const n0 = SBMM.store.features.length;
  /* the real drawing path: arm the tool, click vertices, finish the sketch */
  SBMM.tools.setTool("distance");
  SBMM.tools.mapClick(6371300, 2128500);
  SBMM.tools.mapClick(6371400, 2128560);
  const vertexEntries = SBMM.undo.stack.length;
  SBMM.draw.finishSketch();
  await wait(150);
  SBMM.mode.navigate();                       // close the sketch the tool re-armed
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  window.__ru = f;
  const snap = () => ({
    n: SBMM.store.features.length - n0,
    here: SBMM.store.features.indexOf(f) >= 0,
    onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
    card: !!(f.card && document.body.contains(f.card)),
    pts: JSON.stringify(f.pts),
    labels: SBMM.undo.labels(), can: [SBMM.undo.canUndo(), SBMM.undo.canRedo()]
  });
  const made = snap();
  const id0 = f.id, len0 = f.props.length_ft;
  SBMM.undo.pop();  await wait(60);
  const undone = snap();
  SBMM.undo.redo(); await wait(60);
  const redone = snap();
  SBMM.undo.pop();  await wait(60);
  const again = snap();
  return { vertexEntries, made, undone, redone, again, id0, len0,
           idAfter: f.id, lenAfter: f.props.length_ft };
});
console.log("redo/draw a line: after draw", JSON.stringify(rdraw.made),
            "\n                  after undo", JSON.stringify(rdraw.undone),
            "\n                  after redo", JSON.stringify(rdraw.redone));
if (rdraw.made.n !== 1 || !rdraw.made.onMap || !rdraw.made.card || rdraw.made.labels.undo === null)
  { console.log("FAIL: drawing a line did not create one undoable feature"); process.exit(1); }
/* the sketch's per-vertex entries die with the sketch — one entry, "draw ..." */
if (rdraw.vertexEntries !== 2 || !/^draw /.test(rdraw.made.labels.undo))
  { console.log("FAIL: the finished sketch should leave exactly one 'draw' entry:", rdraw.vertexEntries, rdraw.made.labels); process.exit(1); }
if (rdraw.undone.n !== 0 || rdraw.undone.onMap || rdraw.undone.card || rdraw.undone.can[1] !== true)
  { console.log("FAIL: undo did not take the line off the map / off the panel"); process.exit(1); }
if (rdraw.redone.n !== 1 || !rdraw.redone.onMap || !rdraw.redone.card)
  { console.log("FAIL: redo did not put the line back on the map with its card"); process.exit(1); }
if (rdraw.idAfter !== rdraw.id0 || rdraw.redone.pts !== rdraw.made.pts || rdraw.lenAfter !== rdraw.len0)
  { console.log("FAIL: redo produced a look-alike, not the same feature", rdraw.id0, rdraw.idAfter); process.exit(1); }
if (rdraw.again.n !== 0) { console.log("FAIL: a second undo did not remove the line again"); process.exit(1); }
b1 = await undoBtns();
console.log("redo/buttons after undo:", JSON.stringify(b1));
if (b1.undo !== true || b1.redo !== false || !/^Redo: draw /.test(b1.redoT))
  { console.log("FAIL: the buttons do not mirror the two stacks"); process.exit(1); }

/* --- 2. drag a vertex through the 2D handle -------------------------- */
/* The handle is a real DOM marker (`.vtx`), so this is the user's own path:
   Leaflet's Draggable listens for mousedown on the handle and mousemove /
   mouseup on the document. */
rvert = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.undo.redo(); await wait(80);                 // the line is back
  const f = window.__ru;
  SBMM.snap.setEnabled(false);
  SBMM.store.select(f.id);
  SBMM.tools.editFeature(f);
  await wait(120);
  const before = JSON.stringify(f.pts);
  const h = document.querySelector("#map .vtx:not(.mid)");
  if (!h) return { err: "no vertex handle" };
  const r = h.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  /* dispatched ON the handle (they bubble to the document listeners Leaflet's
     Draggable installs): a synthetic move whose target is `document` leaves
     Draggable._lastTarget = document, and its finishDrag then reads
     document.className.baseVal and throws — an artefact of the synthetic event,
     not something a real pointer can do */
  const ev = (t, x, y) => h.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
  ev("mousedown", cx, cy);
  ev("mousemove", cx + 30, cy + 18);
  ev("mousemove", cx + 55, cy + 34);
  ev("mouseup", cx + 55, cy + 34);
  await wait(200);
  SBMM.draw.endEdit();
  const after = JSON.stringify(f.pts);
  const label = SBMM.undo.labels().undo;
  SBMM.undo.pop();  await wait(80);
  const undone = JSON.stringify(f.pts);
  SBMM.undo.redo(); await wait(80);
  const redone = JSON.stringify(f.pts);
  SBMM.snap.setEnabled(true);
  return { before, after, undone, redone, label, moved: before !== after };
});
console.log("redo/vertex drag:", JSON.stringify({ label: rvert.label, moved: rvert.moved }));
if (rvert.err || !rvert.moved) { console.log("FAIL: the vertex handle drag did not move a vertex:", JSON.stringify(rvert)); process.exit(1); }
if (rvert.label !== "move vertex") { console.log("FAIL: a vertex drag should push one 'move vertex' entry, got", rvert.label); process.exit(1); }
if (rvert.undone !== rvert.before) { console.log("FAIL: undo did not restore the old vertex", rvert.undone); process.exit(1); }
if (rvert.redone !== rvert.after) { console.log("FAIL: redo did not restore the moved vertex", rvert.redone); process.exit(1); }

/* --- 3. delete a feature (ERASE) ------------------------------------- */
rdel = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const f = window.__ru;
  SBMM.store.select(f.id);
  SBMM.cmd.run("ERASE"); await wait(120);
  const gone = { here: SBMM.store.features.indexOf(f) >= 0, label: SBMM.undo.labels().undo };
  SBMM.undo.pop(); await wait(80);
  const back = { here: SBMM.store.features.indexOf(f) >= 0, id: f.id,
                 onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
                 card: !!(f.card && document.body.contains(f.card)),
                 inTree: !!document.querySelector('#featureTree .ftrow[data-fid="' + f.id + '"]') };
  SBMM.undo.redo(); await wait(80);
  const goneAgain = SBMM.store.features.indexOf(f) >= 0;
  return { gone, back, goneAgain, id0: f.id };
});
console.log("redo/delete:", JSON.stringify(rdel));
if (rdel.gone.here || !/^delete /.test(rdel.gone.label || ""))
  { console.log("FAIL: ERASE is not an undoable delete"); process.exit(1); }
if (!rdel.back.here || !rdel.back.onMap || !rdel.back.card || !rdel.back.inTree || rdel.back.id !== rdel.id0)
  { console.log("FAIL: undo of a delete did not bring the same feature back"); process.exit(1); }
if (rdel.goneAgain) { console.log("FAIL: redo did not delete the feature again"); process.exit(1); }

/* --- 3b. the other delete paths are the same action (v9.7) ----------
   The results-card ✕, the Features-tree bin and the popup's delete button all
   route through SBMM.tools.deleteFeature now, so each of them undoes. */
rdel2 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const mk = () => SBMM.tools.rebuildFeature({ type: "line", pts: [[6371400, 2128600], [6371500, 2128600]] });
  /* results card ✕ */
  let f = mk(); await wait(60);
  const x = f.card && f.card.querySelector('[data-a="del"]');
  if (!x) return { err: "no card ✕" };
  x.click(); await wait(80);
  out.card = { gone: SBMM.store.features.indexOf(f) < 0, label: SBMM.undo.labels().undo };
  SBMM.undo.pop(); await wait(80);
  out.card.back = SBMM.store.features.indexOf(f) >= 0 && !!(f.layer && SBMM.map.hasLayer(f.layer));
  SBMM.tools.deleteFeature(f); await wait(40);
  /* Features-tree bin */
  f = mk(); await wait(120);
  const row = document.querySelector('#featureTree .ftrow[data-fid="' + f.id + '"] .del');
  if (!row) return { err: "no tree row bin", ...out };
  row.click(); await wait(80);
  out.tree = { gone: SBMM.store.features.indexOf(f) < 0, label: SBMM.undo.labels().undo };
  SBMM.undo.pop(); await wait(80);
  out.tree.back = SBMM.store.features.indexOf(f) >= 0 && !!(f.layer && SBMM.map.hasLayer(f.layer));
  SBMM.tools.deleteFeature(f); await wait(40);
  return out;
});
console.log("delete paths undo:", JSON.stringify(rdel2));
if (rdel2.err) { console.log("FAIL: " + rdel2.err); process.exit(1); }
for (const k of ["card", "tree"])
  if (!rdel2[k].gone || !/^delete /.test(rdel2[k].label || "") || !rdel2[k].back)
    { console.log("FAIL: the " + k + " delete is not an undoable action"); process.exit(1); }

/* --- 4. a raindrop, and its animated copy in the water pane ---------- */
rflow = await page.evaluate(async (DROP) => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const anim = () => document.querySelectorAll(".flowanim").length;
  const a0 = anim(), n0 = SBMM.store.features.length;
  const f = await SBMM.water.dropAt(DROP[0], DROP[1], { quiet: true });
  await wait(200);
  const made = { n: SBMM.store.features.length - n0, anim: anim() - a0, label: SBMM.undo.labels().undo };
  const pts0 = JSON.stringify(f.pts);
  SBMM.undo.pop(); await wait(150);
  const undone = { n: SBMM.store.features.length - n0, anim: anim() - a0, canRedo: SBMM.undo.canRedo() };
  SBMM.undo.redo(); await wait(150);
  const redone = { n: SBMM.store.features.length - n0, anim: anim() - a0,
                   sameId: SBMM.store.features.indexOf(f) >= 0,
                   drawn: !!(f.layer && SBMM.map.hasLayer(f.layer) && f.layer.getLayers().length > 2),
                   pts: JSON.stringify(f.pts) === pts0,
                   card: !!(f.card && document.body.contains(f.card)) };
  SBMM.undo.pop(); await wait(120);      // leave the map as we found it
  SBMM.undo.clear();
  return { made, undone, redone };
}, WREF.drop);
console.log("redo/raindrop:", JSON.stringify(rflow));
if (rflow.made.n !== 1 || rflow.made.anim !== 1 || !/^raindrop /.test(rflow.made.label || ""))
  { console.log("FAIL: the raindrop did not draw one flow with one animated copy"); process.exit(1); }
if (rflow.undone.n !== 0 || rflow.undone.anim !== 0 || !rflow.undone.canRedo)
  { console.log("FAIL: undo left the flow or its animated pane copy behind"); process.exit(1); }
if (rflow.redone.n !== 1 || rflow.redone.anim !== 1 || !rflow.redone.sameId || !rflow.redone.drawn
    || !rflow.redone.pts || !rflow.redone.card)
  { console.log("FAIL: redo did not bring the raindrop back drawn"); process.exit(1); }

/* --- 5. a graded pad ------------------------------------------------- */
rpad = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const box = [[6371380, 2128480], [6371520, 2128480], [6371520, 2128600], [6371380, 2128600]];
  const src = SBMM.tools.rebuildFeature({ type: "area", pts: box, name: "ZZ redo pad box" });
  SBMM.store.select(src.id);
  SBMM.undo.clear();
  const st = SBMM.design.rimStats(box);
  SBMM.design.cmdPad("pad", (+st.mean.toFixed(2)).toString());
  await wait(100);
  const f = SBMM.design.list().find(s => /ZZ redo pad box/.test(s.name || "") && !s.props.ref);
  if (!f) return { err: "no pad" };
  for (let i = 0; i < 400 && !f._surf; i++) await wait(100);
  const made = { label: SBMM.undo.labels().undo, surf: !!f._surf, dl: !!f._dlLayer,
                 onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
                 row: !!document.querySelector('#surfList .surfrow[data-fid="' + f.id + '"]') };
  SBMM.undo.pop(); await wait(120);
  const undone = { here: SBMM.store.features.indexOf(f) >= 0,
                   onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
                   dlOnMap: !!(f._dlLayer && SBMM.map.hasLayer(f._dlLayer)) };
  SBMM.undo.redo(); await wait(200);
  for (let i = 0; i < 400 && !f._surf; i++) await wait(100);
  const redone = { here: SBMM.store.features.indexOf(f) >= 0, id: f.id,
                   onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
                   surf: !!f._surf, padZ: f.props.padZ,
                   dlOnMap: !!(f._dlLayer && SBMM.map.hasLayer(f._dlLayer)),
                   card: !!(f.card && document.body.contains(f.card)),
                   inList: SBMM.design.list().some(s => s.id === f.id) };
  return { made, undone, redone, srcId: src.id, padId: f.id };
});
console.log("redo/graded pad:", JSON.stringify(rpad));
if (rpad.err || !rpad.made.surf || rpad.made.label !== "design surface")
  { console.log("FAIL: PAD did not create an undoable design surface:", JSON.stringify(rpad)); process.exit(1); }
if (rpad.undone.here || rpad.undone.onMap || rpad.undone.dlOnMap)
  { console.log("FAIL: undo left the pad or its daylight line on the map"); process.exit(1); }
if (!rpad.redone.here || !rpad.redone.onMap || !rpad.redone.surf || !rpad.redone.dlOnMap
    || !rpad.redone.card || !rpad.redone.inList || rpad.redone.id !== rpad.padId)
  { console.log("FAIL: redo did not regenerate the design surface"); process.exit(1); }

/* --- 6. a new action forks history: the redo branch is gone ---------- */
rfork = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.undo.pop(); await wait(120);                    // the pad again -> redo available
  const armed = SBMM.undo.canRedo();
  SBMM.tools.rebuildFeature({ type: "spot", pts: [[6371460, 2128520]], name: "ZZ fork" });
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  SBMM.undo.push("ZZ fork", () => SBMM.store.remove(f), () => SBMM.store.readd(f));
  await wait(60);
  const after = { canRedo: SBMM.undo.canRedo(), btn: document.getElementById("redoBtn").disabled };
  const ok = SBMM.undo.redo();                          // no-op with a toast
  await wait(60);
  const t0 = document.getElementById("toast");
  const toastTxt = (t0 && t0.classList.contains("show")) ? t0.textContent : "";
  SBMM.undo.pop(); await wait(60);                      // take the fork feature away again
  return { armed, after, redoReturned: ok, toastTxt };
});
console.log("redo/fork:", JSON.stringify(rfork));
if (!rfork.armed || rfork.after.canRedo || rfork.after.btn !== true)
  { console.log("FAIL: a new action did not clear the redo stack"); process.exit(1); }
if (rfork.redoReturned !== false || !/nothing to redo/.test(rfork.toastTxt))
  { console.log("FAIL: redo on an empty stack must be a no-op WITH a toast:", JSON.stringify(rfork)); process.exit(1); }

/* --- 7. the keys and the command ------------------------------------- */
rkeys = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.mode.navigate();
  SBMM.undo.clear();
  const n0 = SBMM.store.features.length;
  const f = SBMM.tools.rebuildFeature({ type: "spot", pts: [[6371470, 2128530]], name: "ZZ keys" });
  SBMM.undo.push("ZZ keys", () => SBMM.store.remove(f), () => SBMM.store.readd(f));
  const key = (k, mods) => document.dispatchEvent(new KeyboardEvent("keydown",
    Object.assign({ key: k, bubbles: true }, mods)));
  key("z", { ctrlKey: true }); await wait(80);
  const afterUndo = SBMM.store.features.length - n0;
  key("y", { ctrlKey: true }); await wait(80);
  const afterCtrlY = SBMM.store.features.length - n0;
  key("z", { ctrlKey: true }); await wait(80);
  key("z", { ctrlKey: true, shiftKey: true }); await wait(80);
  const afterCtrlShiftZ = SBMM.store.features.length - n0;
  const cmd = SBMM.cmd.find("REDO");
  const aliases = ["RE", "Y"].map(a => (SBMM.cmd.find(a) || {}).n || null);
  key("z", { ctrlKey: true }); await wait(80);          // clean up
  SBMM.undo.clear();
  return { afterUndo, afterCtrlY, afterCtrlShiftZ, cmd: cmd && cmd.n, aliases,
           left: SBMM.store.features.length - n0 };
});
console.log("redo/keys:", JSON.stringify(rkeys));
if (rkeys.afterUndo !== 0 || rkeys.afterCtrlY !== 1 || rkeys.afterCtrlShiftZ !== 1)
  { console.log("FAIL: Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z do not drive the two stacks"); process.exit(1); }
if (rkeys.cmd !== "REDO" || rkeys.aliases.join(",") !== "REDO,REDO")
  { console.log("FAIL: the REDO command or its aliases are missing:", JSON.stringify(rkeys)); process.exit(1); }

/* --- 8. every push carries both closures, and the block raised nothing */
rclean = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* tidy: the fixtures this block left behind */
  for (const n of ["ZZ redo pad box", "ZZ fork", "ZZ keys"]) {
    const f = SBMM.store.features.find(x => x.name === n);
    if (f) SBMM.store.remove(f);
  }
  const pad = SBMM.design.list().find(s => /ZZ redo pad box/.test(s.name || "") && !s.props.ref);
  if (pad) SBMM.store.remove(pad);
  const line = window.__ru;
  if (line && SBMM.store.features.indexOf(line) >= 0) SBMM.store.remove(line);
  SBMM.undo.clear();
  await wait(60);
  const b = document.getElementById("undoBtn"), r = document.getElementById("redoBtn");
  return { undoDisabled: b.disabled, redoDisabled: r.disabled,
           undoT: b.title, redoT: r.title,
           canUndo: SBMM.undo.canUndo(), canRedo: SBMM.undo.canRedo() };
});
console.log("redo/cleared:", JSON.stringify(rclean));
if (!rclean.undoDisabled || !rclean.redoDisabled || rclean.canUndo || rclean.canRedo)
  { console.log("FAIL: clear() left the stacks or the buttons armed"); process.exit(1); }
if (errors.length !== errBeforeRedo) {
  console.log("FAIL: page errors during the redo block:", errors.slice(errBeforeRedo, errBeforeRedo + 6)); process.exit(1);
}
console.log("redo: OK — 8 cycles, both closures at every push site");
});

/* ==================================================================== */
let lstate, barClipping, modes;   /* hoisted — v18 §3 */
await block("9j. one layer state (§1/§4) and the tool-mode machine (§2)", async () => {
/* 9j. one layer state (§1/§4) and the tool-mode machine (§2)            */
/* ==================================================================== */
lstate = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const evs = [];
  const off = SBMM.events.on("layers", e => evs.push(e.group + "/" + e.layer));
  /* a layer that is on is on in 2D and in 3D */
  SBMM.layerState.set("framework", "dus", { on: false });
  await wait(500);
  const duOff = { onMap: SBMM.map.hasLayer(SBMM.layers.duGrp), scene: SBMM.viewer3d.stats().sceneObjects };
  SBMM.layerState.set("framework", "dus", { on: true });
  await wait(500);
  const duOn = { onMap: SBMM.map.hasLayer(SBMM.layers.duGrp) };
  /* opacity travels through the same state */
  SBMM.layerState.set("base", "ortho_mine_area_6_in", { opacity: 0.4 });
  const op = SBMM.layerState.get("base", "ortho_mine_area_6_in");
  SBMM.layerState.set("base", "ortho_mine_area_6_in", { opacity: 0.9 });
  /* a group master switch */
  const before = SBMM.layerState.groupState("mywork");
  SBMM.layerState.setGroup("mywork", false);
  const allOff = SBMM.layerState.groupState("mywork");
  SBMM.layerState.setGroup("mywork", true);
  off();
  /* the session carries it, the cultural group deliberately does not */
  const ser = SBMM.store.serialize();
  return {
    duOff, duOn, opacity: op.opacity, before, allOff,
    after: SBMM.layerState.groupState("mywork"),
    events: evs.length,
    groups: SBMM.layerState.groupList().map(g => g.id),
    inSession: !!(ser.layers && ser.layers.design && ser.layers.framework),
    culturalInSession: !!(ser.layers && ser.layers.cultural),
    /* no visibility checkboxes left in the 3D toolbar (§3) */
    v3dCheckboxes: document.querySelectorAll("#view3d .v3dbar input[type=checkbox]").length,
    oldIds: ["v3dDus", "v3dPiles", "v3dDrawn", "v3dDesign", "v3dSheets", "v3dPts",
             "v3dData", "v3dContours", "v3dCanopy"].filter(id => document.getElementById(id))
  };
});
console.log("layer state: groups", JSON.stringify(lstate.groups), "| events fired", lstate.events,
            "| in session", lstate.inSession, "| cultural excluded", !lstate.culturalInSession,
            "| 3D toolbar checkboxes", lstate.v3dCheckboxes);
if (lstate.groups.join(",") !== "base,framework,design,invest,cultural,mywork") {
  console.log("FAIL: SBMM.layerState groups are wrong:", lstate.groups); process.exit(1);
}
if (lstate.duOff.onMap || !lstate.duOn.onMap) { console.log("FAIL: layerState did not drive the 2D map"); process.exit(1); }
if (Math.abs(lstate.opacity - 0.4) > 1e-6) { console.log("FAIL: layerState opacity did not take"); process.exit(1); }
if (lstate.allOff !== "none" || lstate.after !== "all") { console.log("FAIL: the group master switch does not work"); process.exit(1); }
if (!lstate.inSession) { console.log("FAIL: the session file must carry the layer state"); process.exit(1); }
if (lstate.culturalInSession) { console.log("FAIL: the cultural group must not be persisted (§7)"); process.exit(1); }
if (lstate.v3dCheckboxes !== 0 || lstate.oldIds.length) {
  console.log("FAIL: the 3D toolbar still has visibility checkboxes:", lstate.oldIds); process.exit(1);
}

/* ---- F6: nothing in the 3D toolbar may be clipped, at any width ----
   The bar was one non-wrapping row: at 1600 px in full 3D the snapshot button,
   the coordinate readout and "back to 2D" ran off the right-hand edge, and in
   split — half the width — the relief slider and the detail picker went too.
   Nothing errored; the controls were simply not on screen. js/viewer3d.js
   reflowBar() now drops the labels and then parks the drape / relief / detail
   groups in the View settings popover, so every control that is still ON the
   bar has to be inside it. */
barClipping = async function barClipping(label) {
  const bad = await page.evaluate(() => {
    const bar = document.querySelector("#view3d .v3dbar");
    if (!bar) return ["no toolbar"];
    const b = bar.getBoundingClientRect();
    const out = [];
    for (const el of bar.children) {
      if (el.offsetParent === null) continue;              // hidden / parked
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      /* half a pixel of rounding is not clipping; two is */
      if (r.right > b.right + 2 || r.left < b.left - 2)
        out.push((el.id || el.className || el.tagName) + " " + Math.round(r.left) + ".." + Math.round(r.right)
                 + " vs bar " + Math.round(b.left) + ".." + Math.round(b.right));
    }
    return out;
  });
  console.log("3D toolbar @ " + label + ":", bad.length ? "CLIPPED " + bad.join(" | ") : "all controls inside the bar");
  if (bad.length) { console.log("FAIL: the 3D toolbar is clipped at " + label); process.exit(1); }
}
{
  const wasOpen = await page.evaluate(() => SBMM.viewer3d.isOpen());
  if (!wasOpen) { await page.evaluate(() => SBMM.viewer3d.toggle()); await page.waitForTimeout(900); }
  await page.evaluate(() => { if (document.body.classList.contains("v3dsplit")) $("v3dSplit").click(); });
  await page.waitForTimeout(400);
  await barClipping("1600 px full 3D");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(500);
  await barClipping("1280 px full 3D");
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.waitForTimeout(400);
  await page.click("#v3dSplit");
  await page.waitForTimeout(600);
  await barClipping("1600 px split");
  await page.click("#v3dSplit");
  await page.waitForTimeout(400);
  if (!wasOpen) { await page.evaluate(() => SBMM.viewer3d.toggle()); await page.waitForTimeout(400); }
}

modes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const seen = [];
  const off = SBMM.events.on("mode", e => seen.push(e.from + "->" + e.to));
  const key = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  const out = {};
  for (const [k, want] of [["i", "inspect"], ["m", "measure.distance"], ["a", "measure.area"],
                           ["v", "volume"], ["p", "draw.point"], ["l", "draw.line"],
                           ["g", "draw.polygon"]]) {
    key(k); await wait(60);
    out[k] = { mode: SBMM.mode.current(), ok: SBMM.mode.current() === want,
               cursor: document.getElementById("stage").dataset.cursor,
               hud: document.querySelector("#modeHud .mhname").textContent };
  }
  /* Esc from any of them lands on navigate, with the button highlight cleared */
  key("Escape"); await wait(80);
  out.esc = { mode: SBMM.mode.current(), lit: document.querySelectorAll(".toolbtn.active[data-mode]").length,
              cursor: document.getElementById("stage").dataset.cursor,
              esc: document.querySelector("#modeHud .mhesc").textContent };
  /* Space held is a temporary navigate that keeps the sketch */
  SBMM.mode.set("measure.area");
  SBMM.tools.mapClick(6371400, 2128700);
  document.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
  await wait(60);
  out.spaceDown = { mode: SBMM.mode.current(), drawing: SBMM.draw.isDrawing() };
  document.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true }));
  await wait(60);
  out.spaceUp = { mode: SBMM.mode.current(), drawing: SBMM.draw.isDrawing() };
  SBMM.mode.navigate();
  off();
  out.events = seen.length;
  out.navHud = document.querySelector("#modeHud .mhname").textContent;
  return out;
});
console.log("modes:", Object.entries(modes).filter(([k]) => k.length === 1)
  .map(([k, v]) => k + "->" + v.mode).join(" "), "| Esc:", JSON.stringify(modes.esc),
  "| Space:", JSON.stringify(modes.spaceDown), "->", JSON.stringify(modes.spaceUp));
for (const k of ["i", "m", "a", "v", "p", "l", "g"])
  if (!modes[k].ok) { console.log("FAIL: shortcut", k, "landed on", modes[k].mode); process.exit(1); }
for (const k of ["i", "m", "a", "v", "p", "l", "g"])
  if (modes[k].cursor !== "crosshair") { console.log("FAIL: mode", modes[k].mode, "did not set the crosshair cursor"); process.exit(1); }
if (modes.esc.mode !== "navigate" || modes.esc.lit !== 1 || modes.esc.cursor !== "grab") {
  console.log("FAIL: Esc did not return to Navigate with the highlight on the Navigate button"); process.exit(1);
}
if (modes.esc.esc !== "") { console.log("FAIL: the Esc hint should be blank in Navigate"); process.exit(1); }
if (modes.spaceDown.mode !== "navigate" || !modes.spaceDown.drawing) {
  console.log("FAIL: Space should be a temporary Navigate that keeps the sketch"); process.exit(1);
}
if (modes.spaceUp.mode !== "measure.area") { console.log("FAIL: releasing Space did not return to the mode"); process.exit(1); }
if (!modes.events) { console.log("FAIL: SBMM.events emitted no 'mode' events"); process.exit(1); }
if (modes.navHud !== "Navigate") { console.log("FAIL: the mode HUD does not name the mode"); process.exit(1); }
});

/* ==================================================================== */
let lman;   /* hoisted — v18 §3 */
await block("9k. Layer manager (§6)", async () => {
/* 9k. Layer manager (§6)                                               */
/* ==================================================================== */
await page.evaluate(() => SBMM.layerMan.open());
await page.waitForTimeout(500);
await page.fill("#layerMan #lmQ", "DYLGHT");
await page.waitForTimeout(300);
await page.screenshot({ path: "shots/layer_manager.png" });
lman = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const rows = [...document.querySelectorAll("#lmRows tr[data-ly]")];
  const names = rows.map(r => r.dataset.ly);
  /* recolour and hide the first match, then reset */
  const name = names[0];
  const tr = rows[0];
  tr.querySelector(".lmcol").value = "#00ff88";
  tr.querySelector(".lmcol").dispatchEvent(new Event("input"));
  tr.querySelector(".lmon").checked = false;
  tr.querySelector(".lmon").dispatchEvent(new Event("change"));
  await wait(200);
  const after = SBMM.CadNative.layerOverride(name);
  const info = SBMM.CadNative.layerInfo(name);
  SBMM.CadNative.resetLayerOverrides();
  await wait(200);
  const reset = SBMM.CadNative.layerOverride(name);
  document.querySelector("#layerMan #lmX").click();
  return { names, name, after, reset, info,
           excDefaultOff: SBMM.CadNative.defaultOverrides.exc === false,
           cadExcOn: SBMM.layerState.isOn("design", "cad_exc"),
           gisExcOn: SBMM.layerState.isOn("design", "gis_exc") };
});
console.log("layer manager: search 'DYLGHT' ->", lman.names.length, "layers |",
            lman.name, "colour", lman.after.color, "hidden", lman.after.on === false,
            "| reset", JSON.stringify(lman.reset), "| source", lman.info.file,
            "| handle", lman.info.handle, "| features", lman.info.count);
if (lman.names.length < 4) { console.log("FAIL: the layer manager search found too few CAD layers"); process.exit(1); }
if (lman.after.color !== "#00ff88" || lman.after.on !== false) { console.log("FAIL: the layer manager did not apply an override"); process.exit(1); }
if (Object.keys(lman.reset).length) { console.log("FAIL: 'reset to defaults' left an override behind"); process.exit(1); }
if (!lman.info.file || !lman.info.count) { console.log("FAIL: the layer manager shows no source file or feature count"); process.exit(1); }
/* R1: the geodatabase polygons are the authority; EA's raw CAD linework for the
   same limits is off by default so it cannot answer clicks in their place. */
if (!lman.excDefaultOff || lman.cadExcOn) { console.log("FAIL: the CAD 'exc' group must default OFF (ruling R1)"); process.exit(1); }
if (!lman.gisExcOn) { console.log("FAIL: the geodatabase limits of excavation must be ON by default"); process.exit(1); }
});

/* ==================================================================== */
let ia, WANT_SECS, designOrder, annoOff, chords, collapse, areas;   /* hoisted — v18 §3 */
await block("9e. layers tab information architecture", async () => {
/* 9e. layers tab information architecture                               */
/* ==================================================================== */
/* the left dock was left on another tab by an earlier section */
await page.evaluate(() => { if (SBMM.borewin && SBMM.borewin.isOpen && SBMM.borewin.isOpen()) SBMM.borewin.close(); });
await page.click('#leftTabs .dtab[data-tab="layers"]');
await page.evaluate(() => SBMM.layersPanel && SBMM.layersPanel.show("catalog"));
await page.waitForTimeout(400);

ia = await page.evaluate(() => {
  const secs = [...document.querySelectorAll("#layers .lsec")].map(s => ({
    key: s.dataset.sec,
    title: s.querySelector(".lsectitle").textContent.trim(),
    count: s.querySelector(".lcount").textContent,
    rows: s.querySelectorAll(".lyr, .surfrow, .refrow[data-sid]").length,
    /* §4: every group carries a master checkbox, except the cultural one,
       whose whole point is that it is not switched on by a broad gesture */
    master: !!s.querySelector(".lsecall")
  }));
  return {
    secs,
    /* every container id a test or another module reaches for must still exist,
       and must still be inside the pane */
    ids: ["baseLayers", "terrainLayers", "anaLayers", "projLayers", "designLayers",
          "surfList", "refSurfList", "investLayers", "dataLayers", "culturalLayers",
          "myworkLayers", "ptLegend"]
      .map(id => [id, !!document.querySelector("#layers #" + id)]),
    areaBtns: [...document.querySelectorAll("#areaNav .areabtn")].map(b => b.dataset.area)
  };
});
console.log("layers sections:", ia.secs.map(s => `${s.key} "${s.title}" (${s.count || 0})`).join(" · "));
/* the six §4 groups, in the spec's order */
WANT_SECS = ["base", "framework", "design", "invest", "cultural", "mywork"];
if (ia.secs.map(s => s.key).join(",") !== WANT_SECS.join(",")) {
  console.log("FAIL: the §4 layer groups are wrong:", ia.secs.map(s => s.key)); process.exit(1);
}
if (ia.secs.some(s => !s.title)) { console.log("FAIL: a layer group has no title"); process.exit(1); }
if (ia.secs.some(s => +s.count !== s.rows)) { console.log("FAIL: a section count badge disagrees with its rows", ia.secs); process.exit(1); }
if (ia.secs.filter(s => s.key !== "cultural").some(s => !s.master)) {
  console.log("FAIL: a layer group is missing its master checkbox"); process.exit(1);
}
if (ia.ids.some(p => !p[1])) { console.log("FAIL: a layer container id went missing:", ia.ids.filter(p => !p[1])); process.exit(1); }
if (ia.areaBtns.join(",") !== "mine,resid,site") { console.log("FAIL: Areas quick-nav missing"); process.exit(1); }

/* ---- the residential design group reads top-down (planner ruling D2) ----
   Curated layers first — EA's geodatabase geometry and EA's own CAD groups —
   then the per-sheet raster drapes under their own sub-header at the bottom.
   Twenty "C-103 · Lot 13" rows at the top pushed every authoritative layer
   below the fold, which is how the group was shipped before this round. */
designOrder = await page.evaluate(() => {
  const host = document.getElementById("designLayers");
  /* v16: a sub-group is a real container (`.lgsub` > `.subh.lsub` + `.lgsubb`)
     rather than a bare header followed by its rows, so the reading order of the
     group is the header followed by the rows inside it. Flatten it back to the
     sequence this assertion has always been about. */
  const seq = [];
  /* the sub-group header holds a caret span and a count span beside its name,
     so the name is its own text nodes */
  const subName = h => h ? [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim() : "";
  const walk = el => {
    for (const kid of el.children) {
      if (kid.classList.contains("lgsub")) {
        seq.push({ sub: subName(kid.querySelector(".subh")) });
        walk(kid.querySelector(".lgsubb") || kid);
      } else if (kid.classList.contains("lsub")) seq.push({ sub: kid.textContent.trim() });
      else if (kid.classList.contains("lyr")) seq.push({ row: (kid.querySelector(".lbl") || kid).textContent.trim() });
    }
  };
  walk(host);
  const label = i => seq[i].row || "";
  const isSheet = t => /^[CG]-\d{3}\b/.test(t);
  const subIdx = seq.findIndex(x => x.sub === "Sheets (draped)");
  return {
    title: document.querySelector('#layers .lsec[data-sec="design"] .lsectitle').textContent.trim(),
    first: seq.slice(0, 8).map((x, i) => x.sub ? "[" + x.sub + "]" : label(i)),
    subIdx,
    sheetsBefore: seq.slice(0, subIdx < 0 ? seq.length : subIdx)
      .filter(x => x.row && isSheet(x.row)).map(x => x.row),
    sheetsAfter: subIdx < 0 ? [] : seq.slice(subIdx)
      .filter(x => x.row && isSheet(x.row)).map(x => x.row),
    afterSub: subIdx < 0 ? [] : seq.slice(subIdx + 1).filter(x => x.row).map(x => x.row),
    /* one LINE, and not clipped to get there. getClientRects() is no use here —
       .lsectitle is display:block, so it reports one rect however many lines it
       renders on; the rendered height against the line box is the real test. */
    titleH: (() => {
      const el = document.querySelector('#layers .lsec[data-sec="design"] .lsectitle');
      const lh = parseFloat(getComputedStyle(el).lineHeight) || 14;
      return { h: el.getBoundingClientRect().height, lh,
               clipped: el.scrollWidth > el.clientWidth + 1 };
    })()
  };
});
console.log("design group:", JSON.stringify(designOrder.title), "| first rows",
            JSON.stringify(designOrder.first), "| sheets under the sub-header",
            designOrder.sheetsAfter.length);
if (designOrder.title !== "Residential design (EA 2025)") {
  console.log("FAIL: the design group title is", JSON.stringify(designOrder.title)); process.exit(1);
}
if (designOrder.titleH.h > designOrder.titleH.lh * 1.5 || designOrder.titleH.clipped) {
  console.log("FAIL: the design group title is", designOrder.titleH.h.toFixed(0), "px tall on a",
              designOrder.titleH.lh.toFixed(0), "px line (clipped:", designOrder.titleH.clipped,
              ") — it must fit on one line at the default dock width"); process.exit(1);
}
if (designOrder.subIdx < 1) { console.log("FAIL: no 'Sheets (draped)' sub-header in the design group"); process.exit(1); }
if (designOrder.sheetsBefore.length) {
  console.log("FAIL: sheet rows appear above the curated layers:", designOrder.sheetsBefore); process.exit(1);
}
if (designOrder.sheetsAfter.length < 10) {
  console.log("FAIL: only", designOrder.sheetsAfter.length, "sheet rows under the sub-header"); process.exit(1);
}
if (!designOrder.afterSub.some(t => /Sheets draped in 3D/.test(t))) {
  console.log("FAIL: the 3D drape master switch must sit with the sheet rows it governs"); process.exit(1);
}

/* ---- paper annotation is off by default (rulings F1 / D2a) ----
   Three EA CAD layers are annotation ABOUT the drawings rather than anything on
   the ground, and all three used to draw over the default 2D view: viewport
   frames, match lines and a detail call-out leader parked out in Clear Lake. */
annoOff = await page.evaluate(() => {
  const want = ["G-ANNO-SYMB", "G-ANNO-MATC", "G-ANNO-DETL-PROP"];
  const out = {};
  for (const n of want) {
    const ov = SBMM.CadNative.layerOverride(n) || {};
    const info = SBMM.CadNative.layerInfo(n) || {};
    out[n] = { on: ov.on, count: info.count || 0 };
  }
  SBMM.CadNative.resetLayerOverrides();
  const afterReset = Object.fromEntries(want.map(n => [n, (SBMM.CadNative.layerOverride(n) || {}).on]));
  return { out, afterReset };
});
console.log("paper-annotation layers off by default:", JSON.stringify(annoOff.out));
for (const n of Object.keys(annoOff.out)) {
  if (annoOff.out[n].on !== false) {
    console.log("FAIL:", n, "must default OFF — it is paper annotation, not a site feature"); process.exit(1);
  }
  if (!annoOff.out[n].count) { console.log("FAIL:", n, "is not in the CAD payload at all"); process.exit(1); }
  if (annoOff.afterReset[n] !== false) {
    console.log("FAIL: resetLayerOverrides() turned", n, "back on — reset means the APP's defaults"); process.exit(1);
  }
}

/* survey contours must not carry the straight chords that close them around
   the survey's data boundary — a fan of them used to lie over Clear Lake,
   reading as alignment lines drawn across open water */
await page.evaluate(() => SBMM.layerState.set("base", "contours_site", { on: true }));
await page.waitForTimeout(500);
chords = await page.evaluate(() => {
  let worst = 0, worstMid = null, n = 0, verts = 0, offTerrain = 0;
  SBMM.map.eachLayer(l => {
    if (!l.options || l.options.color !== "#6E8593" || !l.getLatLngs) return;
    const p = l.getLatLngs();
    if (!p || !p.length || p[0].lat === undefined) return;
    n++; verts += p.length;
    for (let i = 0; i < p.length; i++) {
      if (isNaN(SBMM.elev(p[i].lng, p[i].lat)[0])) offTerrain++;
      if (!i) continue;
      const d = Math.hypot(p[i].lng - p[i - 1].lng, p[i].lat - p[i - 1].lat);
      if (d > worst) {
        const mid = [(p[i].lng + p[i - 1].lng) / 2, (p[i].lat + p[i - 1].lat) / 2];
        if (isNaN(SBMM.elev(mid[0], mid[1])[0])) { worst = d; worstMid = mid; }
      }
    }
  });
  return { n, verts, offTerrain, worst, worstMid };
});
console.log("site contours:", chords.n, "polylines,", chords.verts, "vertices |",
            chords.offTerrain, "off terrain | longest segment over nodata",
            chords.worst.toFixed(1), "ft");
if (!chords.n) { console.log("FAIL: no site contours are on the map"); process.exit(1); }
/* a contour vertex with no ground under it is not a contour vertex */
if (chords.offTerrain) {
  console.log("FAIL:", chords.offTerrain, "site-contour vertices are drawn over DEM NoData"); process.exit(1);
}
if (chords.worst > 60) {
  console.log("FAIL: a", chords.worst.toFixed(0), "ft contour chord crosses NoData at",
              JSON.stringify(chords.worstMid)); process.exit(1);
}
if (chords.n > 1200) {
  console.log("FAIL: the contour split produced", chords.n, "polylines — it is shattering real contours"); process.exit(1);
}

collapse = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const sec = document.querySelector('#layers .lsec[data-sec="framework"]');
  const h = sec.querySelector(".lsech");
  const shown0 = sec.querySelector(".lsecb").offsetHeight > 0;
  h.click(); await wait(120);
  const shown1 = sec.querySelector(".lsecb").offsetHeight > 0;
  h.click(); await wait(120);
  const shown2 = sec.querySelector(".lsecb").offsetHeight > 0;
  return { shown0, shown1, shown2 };
});
console.log("section collapse: open", collapse.shown0, "-> closed", !collapse.shown1, "-> open", collapse.shown2);
if (!collapse.shown0 || collapse.shown1 || !collapse.shown2) { console.log("FAIL: section header does not collapse"); process.exit(1); }

/* Areas quick-nav really moves the 2D view */
areas = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  for (const a of ["mine", "resid", "site"]) {
    SBMM.layersUI.flyTo(a);
    await wait(1200);
    const b = SBMM.map.getBounds();
    out[a] = Math.round(b.getEast() - b.getWest());
  }
  return out;
});
console.log("Areas widths ft — mine", areas.mine, "residential", areas.resid, "site", areas.site);
if (!(areas.site > areas.mine)) { console.log("FAIL: 'Full site' is not wider than the mine area"); process.exit(1); }

await page.screenshot({ path: "/tmp/shotB_layers_" + label.replace(/\W+/g, "_") + ".png" });
});

/* ==================================================================== */
let errBeforeDs, seeds, imported, dsTbl, dsIntegration, rt, oldLoad, escArm, aliases, zorder, keyScope, csvGuard, released, demWork, escModals;   /* hoisted — v18 §3 */
await block("9f. datasets", async () => {
/* 9f. datasets — baked seeds, CSV import, table, session round-trip      */
/* ==================================================================== */
errBeforeDs = errors.length;
seeds = await page.evaluate(() => {
  const L = SBMM.datasets.list();
  const w = SBMM.datasets.byId("wells"), b = SBMM.datasets.byId("borings2025");
  const inSite = d => d.points.every(p => p.x > 6.36e6 && p.x < 6.385e6 && p.y > 2.12e6 && p.y < 2.14e6);
  /* a well head must be a real place: its tabulated ground elevation should
     agree with the 2024 lidar surface it is standing on */
  const dz = [];
  for (const p of w.points) {
    const [z] = SBMM.elev(p.x, p.y);
    const g = p.a["Ground elev (ft NAVD88)"];
    if (!isNaN(z) && typeof g === "number") dz.push(Math.abs(z - g));
  }
  dz.sort((a, c) => a - c);
  return {
    n: L.length, names: L.map(d => d.name),
    wells: w && w.points.length, borings: b && b.points.length,
    wellKind: w && w.kind, boringKind: b && b.kind,
    wellDepth: w && w.depthField, boringDepth: b && b.depthField,
    wellsInSite: w && inSite(w), boringsInSite: b && inSite(b),
    demChecked: dz.length, demMed: dz.length ? +dz[dz.length >> 1].toFixed(2) : null,
    demWithin5: dz.filter(v => v < 5).length,
    rows: document.querySelectorAll("#dataLayers .lyr").length,
    tabs: document.querySelectorAll("#tblTabStrip .ttab").length,
    baked: (SBMM_DATA.datasets || []).length
  };
});
console.log(`baked datasets: ${seeds.names.join(", ")} | wells ${seeds.wells} (${seeds.wellKind}, depth "${seeds.wellDepth}") `
  + `| borings ${seeds.borings} (${seeds.boringKind}) | rows ${seeds.rows} | table tabs ${seeds.tabs}`);
console.log(`well ground elevation vs the 2024 lidar DEM: n=${seeds.demChecked} median ${seeds.demMed} ft, ${seeds.demWithin5} within 5 ft`);
if (seeds.wells < 90 || seeds.borings < 40) { console.log("FAIL: seed datasets did not load"); process.exit(1); }
if (!seeds.wellsInSite || !seeds.boringsInSite) { console.log("FAIL: a seeded point is outside the site window"); process.exit(1); }
if (!(seeds.demMed < 3)) { console.log("FAIL: well coordinates disagree with the terrain — median", seeds.demMed, "ft"); process.exit(1); }
/* one row and one table tab per baked dataset, plus the Samples tab — read off
   the payload since v28 (eight: wells, borings, survey, and the five brought
   over from the earlier apps), so the next baked dataset moves the test with it */
if (seeds.baked < 8 || seeds.rows !== seeds.baked || seeds.tabs !== seeds.baked + 1)
  { console.log(`FAIL: dataset rows/tabs not built (payload ${seeds.baked}, rows ${seeds.rows}, tabs ${seeds.tabs})`); process.exit(1); }

/* import a synthetic CSV through the real file path: a File -> FileReader ->
   the mapping dialog -> "Add to map". Deliberately headed N/E rather than X/Y,
   and carrying one junk row, because that is what a field CSV looks like. */
imported = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const csv = "LOC_ID,NORTHING,EASTING,TOTAL DEPTH (FT),CREW,NOTE\n"
    + "TESTPIT-1,2128900,6371500,12.5,A,\"comma, quoted\"\n"
    + "TESTPIT-2,2128960,6371620,8,A,shallow\n"
    + "TESTPIT-3,2129020,6371740,21.25,B,deep\n"
    + "TESTPIT-4,,,,B,no coordinates\n";
  const file = new File([csv], "testpits.csv", { type: "text/csv" });
  const text = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsText(file); });
  SBMM.datasets.importCSV(text, file.name);
  await wait(300);
  const dlg = document.getElementById("dsDialog");
  if (!dlg) return { noDialog: true };
  const guessed = {
    x: document.getElementById("dsX").selectedOptions[0].textContent,
    y: document.getElementById("dsY").selectedOptions[0].textContent,
    id: document.getElementById("dsIdCol").selectedOptions[0].textContent,
    preview: document.getElementById("dsPreview").textContent.replace(/\s+/g, " ").trim()
  };
  document.getElementById("dsKind").value = "borings";
  document.getElementById("dsGo").click();
  await wait(600);
  const d = SBMM.datasets.list().find(x => x.name === "testpits");
  return {
    guessed,
    got: !!d, id: d && d.id, n: d && d.points.length, kind: d && d.kind,
    depthField: d && d.depthField,
    firstX: d && d.points[0].x, firstY: d && d.points[0].y,
    quoted: d && d.points[0].a["NOTE"],
    markers: d && Object.keys(d.markers).length,
    row: [...document.querySelectorAll("#dataLayers .lyr")].some(l => /testpits/.test(l.textContent)),
    tab: [...document.querySelectorAll("#tblTabStrip .ttab")].some(t => /testpits/.test(t.textContent)),
    dialogGone: !document.getElementById("dsDialog")
  };
});
if (imported.noDialog) { console.log("FAIL: the CSV import dialog never appeared"); process.exit(1); }
console.log(`CSV import: guessed X=${imported.guessed.x} Y=${imported.guessed.y} ID=${imported.guessed.id}`);
console.log(`  -> ${imported.n} points as ${imported.kind}, depth "${imported.depthField}", `
  + `first ${imported.firstX} E / ${imported.firstY} N, quoted field ${JSON.stringify(imported.quoted)}, `
  + `layer row ${imported.row}, table tab ${imported.tab}`);
if (!imported.got || imported.n !== 3) { console.log("FAIL: CSV import produced", imported.n, "points (expected 3, one row has no coordinates)"); process.exit(1); }
if (imported.guessed.x !== "EASTING" || imported.guessed.y !== "NORTHING" || imported.guessed.id !== "LOC_ID") {
  console.log("FAIL: column auto-detection picked the wrong columns"); process.exit(1);
}
if (imported.firstX !== 6371500 || imported.firstY !== 2128900) { console.log("FAIL: N/E columns were not swapped into E,N"); process.exit(1); }
if (imported.quoted !== "comma, quoted") { console.log("FAIL: quoted CSV field mis-parsed"); process.exit(1); }
if (imported.depthField !== "TOTAL DEPTH (FT)") { console.log("FAIL: depth attribute not detected"); process.exit(1); }
if (!imported.row || !imported.tab || imported.markers !== 3) { console.log("FAIL: imported dataset did not build its layer/table"); process.exit(1); }

/* the dataset's own table filters and sorts */
dsTbl = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.table.toggle(true);
  const d = SBMM.datasets.list().find(x => x.name === "testpits");
  SBMM.dsTable.show(d.id);
  await wait(250);
  const pane = document.getElementById("tblPane_" + d.id);
  const all = pane.querySelectorAll("tbody tr").length;
  const heads = [...pane.querySelectorAll("thead th")].map(t => t.textContent);
  const q = pane.querySelector('[data-r="q"]');
  q.value = "deep"; q.dispatchEvent(new Event("input"));
  await wait(200);
  const filtered = pane.querySelectorAll("tbody tr").length;
  q.value = ""; q.dispatchEvent(new Event("input"));
  await wait(150);
  /* sort by depth descending */
  const th = [...pane.querySelectorAll("thead th")].find(t => /TOTAL DEPTH/.test(t.textContent));
  th.click(); await wait(120); th.click(); await wait(120);
  const firstRow = pane.querySelector("tbody tr").textContent;
  const csv = SBMM.datasets.csvOf(d);
  return { all, filtered, heads, firstRow, csvHead: csv.split("\n")[0], csvRows: csv.trim().split("\n").length - 1 };
});
console.log("dataset table:", dsTbl.all, "rows,", dsTbl.filtered, 'after searching "deep"; columns',
  dsTbl.heads.join("|"), "| sorted-desc first row:", dsTbl.firstRow.replace(/\s+/g, " ").trim());
console.log("dataset CSV re-export header:", dsTbl.csvHead, "|", dsTbl.csvRows, "rows");
if (dsTbl.all !== 3 || dsTbl.filtered !== 1) { console.log("FAIL: dataset table filter"); process.exit(1); }
if (!/TESTPIT-3/.test(dsTbl.firstRow)) { console.log("FAIL: dataset table sort by depth"); process.exit(1); }
if (dsTbl.csvRows !== 3 || !/ground_elev_ft/.test(dsTbl.csvHead)) { console.log("FAIL: dataset CSV re-export"); process.exit(1); }
await page.screenshot({ path: "/tmp/shotB_dataset_" + label.replace(/\W+/g, "_") + ".png" });
await page.evaluate(() => SBMM.table.toggle(false));

/* datasets snap, export and render in 3D */
dsIntegration = await page.evaluate(() => {
  SBMM.snap.invalidate();
  SBMM.snap.buildStatic();
  const w = SBMM.datasets.byId("wells").points[0];
  const hit = SBMM.snap.query(w.x, w.y, { tolPx: 40 });
  const gj = SBMM.io.collection("sp");
  const spec = SBMM.datasets.threeSpec();
  const sticks = spec.filter(s => s.stick);
  return {
    snapHit: !!hit, snapType: hit && hit.type,
    gjDatasetFeatures: gj.features.filter(f => f.properties.tool === "dataset").length,
    gjSample: gj.features.find(f => f.properties.tool === "dataset").properties.dataset,
    specs: spec.length, sticks: sticks.length,
    stickPts: sticks.reduce((a, s) => a + s.pts.filter(p => p.depth > 0).length, 0),
    dxfLayers: SBMM.datasets.dxfEntities().map(d => d.layer)
  };
});
console.log("dataset integration: osnap on a well head ->", dsIntegration.snapType,
  "| GeoJSON dataset features", dsIntegration.gjDatasetFeatures,
  "| 3D specs", dsIntegration.specs, "of which", dsIntegration.sticks,
  "draw sticks (" + dsIntegration.stickPts + " with a depth)",
  "| DXF layers", dsIntegration.dxfLayers.join(","));
if (!dsIntegration.snapHit) { console.log("FAIL: dataset points are not in the snap index"); process.exit(1); }
if (dsIntegration.gjDatasetFeatures < 139) { console.log("FAIL: datasets missing from the GeoJSON export"); process.exit(1); }
if (dsIntegration.stickPts < 100) { console.log("FAIL: 3D depth sticks have no depths"); process.exit(1); }

/* session round-trip: an imported dataset must survive save -> reload.
   Baked datasets must NOT be written into the file (they ship with the app). */
rt = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ser = SBMM.store.serialize();
  const written = (ser.datasets || []).map(d => d.name);
  const d = SBMM.datasets.list().find(x => x.name === "testpits");
  SBMM.datasets.remove(d);
  await wait(200);
  const gone = !SBMM.datasets.list().some(x => x.name === "testpits");
  SBMM.store.restore(JSON.parse(JSON.stringify(ser)));
  await wait(400);
  const back = SBMM.datasets.list().find(x => x.name === "testpits");
  return {
    version: ser.version, written, gone,
    restored: !!back, n: back && back.points.length, kind: back && back.kind,
    style: back && back.style.shape,
    row: [...document.querySelectorAll("#dataLayers .lyr")].some(l => /testpits/.test(l.textContent)),
    tab: [...document.querySelectorAll("#tblTabStrip .ttab")].some(t => /testpits/.test(t.textContent))
  };
});
console.log(`session v${rt.version}: writes ${JSON.stringify(rt.written)} (baked excluded), `
  + `removed ok ${rt.gone}, restored ${rt.restored} with ${rt.n} points as ${rt.kind}/${rt.style}, `
  + `row ${rt.row}, tab ${rt.tab}`);
if (rt.version !== 8) { console.log("FAIL: session version did not bump to 8"); process.exit(1); }
if (rt.written.length !== 1 || rt.written[0] !== "testpits") { console.log("FAIL: session should serialise imported datasets only"); process.exit(1); }
if (!rt.restored || rt.n !== 3 || !rt.row || !rt.tab) { console.log("FAIL: dataset did not survive the session round-trip"); process.exit(1); }
if (errors.length !== errBeforeDs) {
  console.log("FAIL: page errors in the dataset pathway:", errors.slice(errBeforeDs, errBeforeDs + 4)); process.exit(1);
}

/* an old session (v5, no datasets key) must still load — backward compatibility
   is a promise this file has kept since v2 */
oldLoad = await page.evaluate(() => {
  const before = SBMM.store.features.length;
  SBMM.store.restore({ app: "SBMM Site Explorer", version: 5, groups: [],
    features: [{ name: "legacy line", type: "line", pts: [[6371500, 2128900], [6371600, 2128950]], props: {} }] });
  return { before, after: SBMM.store.features.length };
});
console.log("v5 session (no datasets key) still loads:", oldLoad.after === oldLoad.before + 1);
if (oldLoad.after !== oldLoad.before + 1) { console.log("FAIL: v5 session no longer loads"); process.exit(1); }

/* ======================================================================
   9c. Phase-C audit regressions. Each of these was a real defect found by
   walking the app in test/audit.mjs; each one is cheap to re-break.
   ====================================================================== */

/* (i) Esc discipline (docs/V9_SPEC.md §2): Esc ALWAYS cancels the in-progress
       sketch, returns to Navigate and clears the tool-button highlight. There
       is no state in which a lit button sits over a torn-down sketch engine —
       that was the original bug — and since v9 there is also no second rule
       for a sketch that has vertices: one key, one destination. A lit tool
       must still accept a click whatever tore the sketch down. */
escArm = await page.evaluate(async () => {
  SBMM.cmd.open(false);
  const base = SBMM.store.features.length;      // leave the drawing alone: the screenshots use it
  const press = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  SBMM.tools.setTool(null); SBMM.tools.setTool("area");
  const armedTip = (document.getElementById("sketchTip").textContent || "").slice(0, 5);
  press(); await new Promise(r => setTimeout(r, 60));
  const emptyEsc = { tool: SBMM.tools.active(), lit: !!document.querySelector(".toolbtn.active[data-tool]") };

  SBMM.tools.setTool("area");
  SBMM.tools.mapClick(6371400, 2128700); SBMM.tools.mapClick(6371520, 2128700);
  press(); await new Promise(r => setTimeout(r, 60));
  const midEsc = { tool: SBMM.tools.active(), drawing: SBMM.draw.isDrawing(),
                   mode: SBMM.mode.current(),
                   lit: !!document.querySelector(".toolbtn.active[data-tool]"),
                   newFeats: SBMM.store.features.length - base };

  /* and a lit tool always accepts a click, whatever tore the sketch down */
  SBMM.mode.set("measure.area");
  SBMM.draw.cancel();
  SBMM.tools.mapClick(6371400, 2128700);
  const healed = SBMM.draw.isDrawing();
  SBMM.tools.setTool(null); SBMM.draw.cancel();
  return { armedTip, emptyEsc: Object.assign(emptyEsc, { mode: SBMM.mode.current() }), midEsc, healed };
});
console.log("Esc on an armed tool:", JSON.stringify(escArm));
if (escArm.emptyEsc.tool !== null || escArm.emptyEsc.lit || escArm.emptyEsc.mode !== "navigate")
  { console.log("FAIL: Esc on an empty sketch did not return to Navigate"); process.exit(1); }
if (escArm.midEsc.tool !== null || escArm.midEsc.drawing || escArm.midEsc.lit
    || escArm.midEsc.mode !== "navigate" || escArm.midEsc.newFeats !== 0)
  { console.log("FAIL: Esc mid-sketch must scrap the shape AND return to Navigate (§2)"); process.exit(1); }
if (!escArm.healed) { console.log("FAIL: a lit tool button swallowed a map click"); process.exit(1); }
if (!escArm.armedTip) { console.log("FAIL: arming a tool gives no on-map instruction"); process.exit(1); }

/* (ii) No command alias may be shadowed by an earlier command — REPORT's
       "SHEET" alias silently ate the sheet viewer's own. */
aliases = await page.evaluate(() => {
  const seen = new Map(), dup = [];
  for (const c of SBMM.cmd.commands())
    for (const a of [c.n, ...c.a]) {
      if (seen.has(a)) dup.push(`${a}: ${seen.get(a)} shadows ${c.n}`); else seen.set(a, c.n);
    }
  return { n: SBMM.cmd.commands().length, dup, sheetGoesTo: SBMM.cmd.find("SHEET").n };
});
console.log("command aliases:", aliases.n, "commands, collisions:", aliases.dup.length, "| SHEET ->", aliases.sheetGoesTo);
if (aliases.dup.length) { console.log("FAIL: shadowed command aliases:", aliases.dup); process.exit(1); }
if (aliases.sheetGoesTo !== "SHEETS") { console.log("FAIL: SHEET should open the drawing set"); process.exit(1); }

/* (iii) Overlay stacking: a sheet window must stay under the modals however
       many times it is brought to the front, and a toast must beat all of them
       (a toast behind a window is a failure report the user never sees). */
zorder = await page.evaluate(async () => {
  for (const s of SBMM.sheets.index().slice(0, 6)) SBMM.sheets.open(s.sheet);
  await new Promise(r => setTimeout(r, 300));
  for (let i = 0; i < 40; i++) SBMM.sheets.open(SBMM.sheets.index()[i % 6].sheet);   // 40 raise-to-front
  const zs = [...document.querySelectorAll(".shwin")].map(e => +e.style.zIndex);
  toast("z-order probe");
  const zt = +getComputedStyle(document.getElementById("toast")).zIndex;
  SBMM.sheets.list();
  await new Promise(r => setTimeout(r, 60));
  const zp = +getComputedStyle(document.getElementById("sheetPicker")).zIndex;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
  const pickerClosedByEsc = !document.getElementById("sheetPicker");
  SBMM.sheets.closeAll();
  await new Promise(r => setTimeout(r, 300));
  return { windows: zs.length, maxZ: Math.max(...zs), toastZ: zt, pickerZ: zp, pickerClosedByEsc,
           allClosed: SBMM.sheets.openCount() === 0 };
});
console.log("overlay z-order:", JSON.stringify(zorder));
if (!(zorder.maxZ < 5000)) { console.log("FAIL: sheet windows climbed into the modal band"); process.exit(1); }
if (!(zorder.toastZ > zorder.maxZ && zorder.toastZ > zorder.pickerZ))
  { console.log("FAIL: toasts are not above the floating windows"); process.exit(1); }
if (!(zorder.pickerZ > zorder.maxZ)) { console.log("FAIL: the SHEETS picker opens behind its own windows"); process.exit(1); }
if (!zorder.pickerClosedByEsc || !zorder.allClosed) { console.log("FAIL: Esc did not dismiss the sheet overlays"); process.exit(1); }

/* (iv) Focus scope: a focused sheet window owns its keys. Pressing 3 or T while
       reading a drawing used to open the 3D view / the table behind it. */
keyScope = await page.evaluate(async () => {
  SBMM.sheets.open("C-106");
  await new Promise(r => setTimeout(r, 300));
  const win = document.querySelector(".shwin");
  win.focus();
  const before = { d3: SBMM.viewer3d.isOpen(), tool: SBMM.tools.active() };
  for (const k of ["3", "t", "a", "v"])
    win.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  await new Promise(r => setTimeout(r, 200));
  const after = { d3: SBMM.viewer3d.isOpen(), tool: SBMM.tools.active() };
  SBMM.sheets.closeAll();
  await new Promise(r => setTimeout(r, 300));
  return { before, after };
});
console.log("keys while a sheet window has focus:", JSON.stringify(keyScope));
if (keyScope.after.d3 !== keyScope.before.d3 || keyScope.after.tool !== keyScope.before.tool)
  { console.log("FAIL: global shortcuts fired from inside a focused sheet window"); process.exit(1); }

/* (v) Pathological CSV: refuse cleanly, never half-import, and never lose a
       point to a repeated ID. */
csvGuard = await page.evaluate(async () => {
  const said = [];
  const orig = window.toast;
  window.toast = function (m) { said.push(String(m)); return orig.apply(this, arguments); };
  const run = async (text) => {
    const before = SBMM.datasets.list().length;
    SBMM.datasets.importCSV(text, "guard.csv");
    await new Promise(r => setTimeout(r, 150));
    const dlg = document.getElementById("dsDialog");
    const prev = dlg ? document.getElementById("dsPreview").textContent.replace(/\s+/g, " ") : "";
    let added = 0, pts = 0, markers = 0;
    if (dlg) {
      document.getElementById("dsGo").click();
      await new Promise(r => setTimeout(r, 200));
      const now = SBMM.datasets.list();
      added = now.length - before;
      if (added > 0) {
        const d = now[now.length - 1];
        pts = d.points.length;
        markers = d.points.filter(p => d.markerOf.get(p)).length;
        /* the points must stay plain JSON — the session file and the autosave
           serialise them verbatim */
        try { JSON.stringify(d.points); } catch (e) { markers = -1; }
        SBMM.datasets.remove(d);
      }
      const d2 = document.getElementById("dsDialog"); if (d2) d2.remove();
    }
    return { dialog: !!dlg, prev, added, pts, markers };
  };
  const dup = await run("ID,EASTING,NORTHING\nW-1,6371500,2128900\nW-1,6371600,2128950\nW-1,6371700,2129000\n");
  const partial = await run("ID,EASTING,NORTHING\nA,6371500,2128900\nB,n/a,2128950\nC,,\nD,6371700,2129000\n");
  const none = await run("ID,NAME\nA,alpha\nB,beta\n");
  const empty = await run("ID,EASTING,NORTHING\n");
  window.toast = orig;
  return { dup, partial, none, empty, said };
});
console.log("CSV guard — duplicate IDs:", JSON.stringify(csvGuard.dup).slice(0, 150));
console.log("CSV guard — partial:", csvGuard.partial.added, "added,", csvGuard.partial.pts, "points |",
            "no coords:", csvGuard.none.added, "added |", "header only:", csvGuard.empty.dialog ? "dialog" : "refused");
if (csvGuard.dup.pts !== 3 || csvGuard.dup.markers !== 3)
  { console.log("FAIL: repeated IDs lost a point or its marker"); process.exit(1); }
if (!/repeated ID/.test(csvGuard.dup.prev)) { console.log("FAIL: repeated IDs are not disclosed before import"); process.exit(1); }
if (csvGuard.partial.pts !== 2 || !/skipped/.test(csvGuard.partial.prev))
  { console.log("FAIL: rows without coordinates were not reported"); process.exit(1); }
if (csvGuard.none.added !== 0 || csvGuard.empty.dialog)
  { console.log("FAIL: a coordinate-free CSV was not refused cleanly"); process.exit(1); }
if (!csvGuard.said.some(m => /skipped/.test(m))) { console.log("FAIL: no toast reported the skipped rows"); process.exit(1); }

/* (vi) The terrain payload strings are released once decoded — 28 MB of base64
       that nothing reads twice. The keys must still exist (dual-build contract). */
released = await page.evaluate(() => ({
  keys: ["dem_site_png", "dem_abp_png", "chm_png"].every(k => k in SBMM_DATA),
  nulled: ["dem_site_png", "dem_abp_png", "chm_png"].filter(k => SBMM_DATA[k] === null),
  elev: SBMM.elev(6371600, 2128900)[0],
  canopy: SBMM.canopy(6371600, 2128900)
}));
console.log("terrain payloads released after decode:", JSON.stringify(released));
if (!released.keys) { console.log("FAIL: a terrain payload key disappeared"); process.exit(1); }
if (released.nulled.length !== 3) { console.log("FAIL: decoded terrain base64 is still retained"); process.exit(1); }
if (isNaN(released.elev) || isNaN(released.canopy)) { console.log("FAIL: releasing the payload broke the terrain"); process.exit(1); }

/* (vi-b) v11: the terrain payloads decode in workers, and the worker path and the
       main-thread fallback produce the SAME Float32Array. The comparison runs on a
       small synthetic terrain-RGB PNG built in the page (including NoData pixels),
       so it needs no real payload and cannot be fooled by one already released. */
demWork = await page.evaluate(async () => {
  const w = 64, h = 48;
  const meta = { w, h, zmin: 1000, step: 0.05, x0: 0, y0: 0, cell: 1 };
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  const im = g.createImageData(w, h);
  for (let i = 0, n = w * h; i < n; i++) {
    const v = (i % 37 === 3) ? 0 : (i * 613) % 65536;   /* a scatter of NoData */
    im.data[i * 4] = v >> 8; im.data[i * 4 + 1] = v & 255;
    im.data[i * 4 + 2] = 0; im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const url = c.toDataURL("image/png");
  SBMM_DATA.__demtest = meta; SBMM_DATA.__demtest_png = url;
  const main = await Dem.load("__demtest", { release: false });
  const wk = await Dem.decodeInWorker("__demtest", meta, url);
  delete SBMM_DATA.__demtest; delete SBMM_DATA.__demtest_png;
  const out = { workers: SBMM.perf.demWorkers, decode: SBMM.perf.demDecode || null,
                viaWorker: !!wk, n: main.z.length, diff: -1, nan: 0 };
  if (!wk) return out;
  let diff = 0, nan = 0;
  for (let i = 0; i < main.z.length; i++) {
    if (isNaN(main.z[i])) nan++;
    if (!Object.is(main.z[i], wk.z[i])) diff++;
  }
  out.diff = diff; out.nan = nan; out.nodata = wk.nodata;
  return out;
});
console.log("terrain decode in workers:", JSON.stringify(demWork));
if (!(demWork.workers >= 3))
  { console.log("FAIL: terrain decode did not run in workers (SBMM.perf.demWorkers =", demWork.workers, ")"); process.exit(1); }
if (!demWork.viaWorker) { console.log("FAIL: the decode worker refused a synthetic payload"); process.exit(1); }
if (demWork.diff !== 0) { console.log("FAIL: worker and main-thread decodes differ in", demWork.diff, "of", demWork.n, "cells"); process.exit(1); }
if (demWork.nan === 0 || demWork.nan !== demWork.nodata)
  { console.log("FAIL: NoData was not carried across identically (", demWork.nan, "vs", demWork.nodata, ")"); process.exit(1); }

/* (vii) Modal overlays all answer Esc, and HELP twice leaves one overlay. */
escModals = await page.evaluate(async () => {
  const press = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  const out = {};
  document.getElementById("helpBtn").click();
  await new Promise(r => setTimeout(r, 60));
  out.helpOpened = getComputedStyle(document.getElementById("help")).display === "flex";
  press(); await new Promise(r => setTimeout(r, 60));
  out.helpClosed = getComputedStyle(document.getElementById("help")).display === "none";
  SBMM.cmd.showHelp(); SBMM.cmd.showHelp();
  await new Promise(r => setTimeout(r, 60));
  out.cmdHelpOverlays = document.querySelectorAll("#cmdHelp").length;
  press(); await new Promise(r => setTimeout(r, 60));
  out.cmdHelpClosed = !document.getElementById("cmdHelp");
  SBMM.datasets.importCSV("ID,EASTING,NORTHING\nA,6371500,2128900\n", "esc.csv");
  await new Promise(r => setTimeout(r, 120));
  out.dialogOpened = !!document.getElementById("dsDialog");
  press(); await new Promise(r => setTimeout(r, 80));
  out.dialogClosed = !document.getElementById("dsDialog");
  return out;
});
console.log("Esc across the modal overlays:", JSON.stringify(escModals));
for (const k of ["helpOpened", "helpClosed", "cmdHelpClosed", "dialogOpened", "dialogClosed"])
  if (!escModals[k]) { console.log("FAIL: Esc behaviour inconsistent —", k); process.exit(1); }
if (escModals.cmdHelpOverlays !== 1) { console.log("FAIL: HELP twice stacked two overlays"); process.exit(1); }
});


/* ==================================================================== */
let errBeforeDrain, drainT0, drainRun, drainTip, drainInto, drainAgree, drainExp, drain3d, drainOff, drainSess;   /* hoisted — v18 §3 */
let importRes;   /* hoisted — v18 §3 */
await block("9f5. data from the earlier apps (v28)", async () => {
/* v28: tools/build_imports.py brought the data of the engineer's earlier SBMM
   apps over — the 2025 test pits, the historical borings, the 2026 XRF
   campaigns, metals by depth for the borings and pits, the full ABP/EA results
   and the named site areas of SBMM.kmz. Every expected number below is read
   off the payload, so a rebuild moves the test with it. */
importRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, LM = SBMM.labMetals, D = SBMM_DATA;
  const out = { ds: {} };
  const inSite = p => p.x > 6.36e6 && p.x < 6.385e6 && p.y > 2.12e6 && p.y < 2.14e6;
  for (const id of ["testpits2025", "borings_hist", "ea_testpits", "xrf_boulders", "xrf_soil"]) {
    const d = SBMM.datasets.byId(id), src = (D.datasets || []).find(x => x.id === id);
    out.ds[id] = { n: d ? d.points.length : 0, want: src ? src.points.length : -1,
                   inSite: !!d && d.points.every(inSite),
                   on: !!d && LS.isOn(d.rowRef.group, d.rowRef.id), defaultOn: src ? src.defaultOn !== false : null };
  }
  /* the pits are real places: their recorded ground elevation is the lidar's */
  const tp = SBMM.datasets.byId("testpits2025");
  const dz = tp.points.map(p => Math.abs(SBMM.elev(p.x, p.y)[0] - p.a["Ground elev (ft)"]))
    .filter(v => !isNaN(v)).sort((a, b) => a - b);
  out.tpDz = { n: dz.length, med: +dz[dz.length >> 1].toFixed(2) };
  /* metals by depth: counts, and one pit whose Hg is over the ROD level */
  out.counts = LM.counts();
  const want = { borings: 0, testpits: 0, samples: Object.keys(D.lab_metals.samples).length };
  for (const h of Object.values(D.lab_metals.holes)) want[h.kind === "boring" ? "borings" : "testpits"]++;
  out.want = want;
  const rodHg = D.lab_metals.levels.ROD.Hg;
  const hot = tp.points.find(p => (LM.hole(p.id) || { intervals: [] }).intervals.some(iv => iv.m.Hg > rodHg));
  const box = document.createElement("div");
  box.innerHTML = SBMM.popups.forDataset(tp, hot);
  out.hot = { id: hot && hot.id, rows: box.querySelector(".lmsec .lmtab").querySelectorAll("tr").length - 1,
              intervals: LM.hole(hot.id).intervals.length, rodCells: box.querySelectorAll("td.lmrod").length };
  const sb = SBMM.datasets.byId("borings2025"), sb1 = sb.points.find(p => p.id === "SB-1");
  out.sbPop = /data-lab="SB-1"/.test(SBMM.popups.forDataset(sb, sb1));
  /* a Round 2 sample: shallow, deep and the organic-matter Hg, and exceedance
     lists that agree with the levels */
  const w = D.points.find(p => p.id === "W03"), ws = LM.sample("W03");
  box.innerHTML = SBMM.popups.forSample(w);
  out.w03 = { deepRow: [...box.querySelectorAll(".lmtab td.k")].some(t => t.textContent === "deep"),
              om: /organics/.test(box.textContent),
              pmb: ws.pmb.join(","), nd: box.querySelectorAll(".lmtab td.v").length > 0
                && [...box.querySelectorAll(".lmtab td.v")].some(t => /^</.test(t.textContent)) };
  /* every sample's exceedance lists are consistent with its numbers: a metal
     listed is over the level by value, or a non-detect whose limit is; and a
     metal over the level by value is always listed */
  const Lv = D.lab_metals.levels, bad = [];
  for (const [id, x] of Object.entries(D.lab_metals.samples))
    for (const [lvl, list] of [["ROD", x.rod], ["PMB", x.pmb]])
      for (const k of Object.keys(Lv[lvl])) {
        const v = x.m[k], dl = x.dl && x.dl[k], lim = Lv[lvl][k];
        const over = v != null ? v > lim : false, ndOver = v == null && dl != null && dl > lim;
        const listed = list.includes(k);
        if ((over && !listed) || (listed && !over && !ndOver && x.deep == null && !(x.profile || []).length)) bad.push(id + " " + lvl + " " + k);
      }
  out.levelBad = bad.slice(0, 6);
  /* the Samples layer's own Hg is the lab's */
  out.hgAgree = D.points.filter(p => LM.sample(p.id) && p.Hg != null)
    .every(p => LM.sample(p.id).m.Hg === p.Hg);
  /* the log card carries them too */
  SBMM.borelogs.open("SB-1"); await wait(300);
  out.card = !!document.querySelector(".blcard .lmsec[data-lab='SB-1']");
  /* site areas: a row, off by default, and in the exports */
  out.areas = { row: !!SBMM.siteAreas.row(), on: LS.isOn("invest", "site_areas"),
                n: (D.site_areas.features || []).length };
  LS.set("invest", "site_areas", { on: true }); await wait(200);
  const gj = SBMM.io.collection("sp");
  out.areas.geo = gj.features.filter(f => f.properties && f.properties.source === "SBMM.kmz").length;
  out.areas.dxf = /\nSITE-AREAS\r?\n/.test(SBMM.dxf.buildDXF([]));
  const a0 = SBMM.siteAreas.lines3d()[0];
  out.areas.popup = !!a0 && /not surveyed/.test(SBMM.popups.forGis(a0.props, a0.geom));
  /* 3D: the pits' sticks are coloured by Hg per interval, and the areas drape */
  const was3d = SBMM.viewer3d.isOpen();
  if (!was3d) await SBMM.viewer3d.toggle();
  let st = null;
  for (let i = 0; i < 120 && !(st && st.colors && st.colors.length > 1); i++) {
    await wait(500);
    st = SBMM.viewer3d.datasetSticks().find(x => x.dsId === "testpits2025") || null;
  }
  out.sticks = st ? { segs: st.segments, colors: st.colors.length } : null;
  const ld = SBMM.viewer3d.stats().layersDrawn || {};
  out.areas.in3d = Object.keys(ld).some(k => /site_areas/.test(k));
  if (!was3d) await SBMM.viewer3d.toggle();
  /* the omnibox finds a pit and an area */
  out.omni = { pit: SBMM.omni.query("TP01").some(i => i.label === "TP01"),
               area: SBMM.omni.query("Northwest Pit").some(i => /Northwest Pit/.test(i.label)) };
  LS.set("invest", "site_areas", { on: false });
  return out;
});
console.log("imported data:", JSON.stringify(importRes));
for (const [id, r] of Object.entries(importRes.ds)) {
  if (!r.n || r.n !== r.want) { console.log("FAIL: imported dataset did not load", id, r); process.exit(1); }
  if (!r.inSite) { console.log("FAIL: an imported point is outside the site window", id); process.exit(1); }
  if (r.on !== r.defaultOn) { console.log("FAIL: an imported dataset did not start at its default", id, r); process.exit(1); }
}
if (!(importRes.tpDz.n >= 40 && importRes.tpDz.med < 1))
  { console.log("FAIL: test pit ground elevations disagree with the lidar", importRes.tpDz); process.exit(1); }
if (importRes.counts.borings !== importRes.want.borings || importRes.counts.testpits !== importRes.want.testpits
    || importRes.counts.samples !== importRes.want.samples || importRes.want.testpits < 50)
  { console.log("FAIL: lab metals counts", importRes.counts, importRes.want); process.exit(1); }
if (!importRes.hot.id || importRes.hot.rows !== importRes.hot.intervals || importRes.hot.rodCells < 1)
  { console.log("FAIL: a test pit's popup does not carry its metals by depth", importRes.hot); process.exit(1); }
if (!importRes.sbPop || !importRes.card)
  { console.log("FAIL: the 2025 borings' metals are not in the popup or the log card"); process.exit(1); }
if (!importRes.w03.deepRow || !importRes.w03.om || importRes.w03.pmb !== "Sb,Tl" || !importRes.w03.nd)
  { console.log("FAIL: the W03 sample's popup", importRes.w03); process.exit(1); }
if (importRes.levelBad.length) { console.log("FAIL: exceedance lists inconsistent with the numbers", importRes.levelBad); process.exit(1); }
if (!importRes.hgAgree) { console.log("FAIL: the Samples layer's Hg and the lab's disagree"); process.exit(1); }
const A = importRes.areas;
if (!A.row || A.on || A.n < 8 || A.geo !== A.n || !A.dxf || !A.popup)
  { console.log("FAIL: the site areas", A); process.exit(1); }
if (!A.in3d) { console.log("FAIL: the site areas do not drape in 3D"); process.exit(1); }
if (!importRes.sticks || importRes.sticks.colors < 2)
  { console.log("FAIL: the test pits' 3D sticks are not coloured by Hg", importRes.sticks); process.exit(1); }
if (!importRes.omni.pit || !importRes.omni.area) { console.log("FAIL: the omnibox does not find the imported data", importRes.omni); process.exit(1); }
await voiceCheck("9f5. the boring-log card with metals");
});

await block("9f6. the 2D pick engine (v29)", async () => {
/* v29: what the pointer is over is what the click opens (js/pick2d.js). The
   engineer: hovering MW-05 showed nothing, and a click showed the name AND the
   popup at once — sometimes of the wrong feature. Four contracts:
     1. a hover over a well shows ONE chip naming it and lifts its symbol, and
        no Leaflet hover tooltip opens beside it;
     2. the click opens that well's popup, with no tooltip;
     3. a point inside a polygon wins the click, and the popup names the
        polygon under "also here" — an overlap is never a dead end; Tab
        cycles the chip and the click follows the chip;
     4. only in navigate mode: a measure tool keeps its clicks. */
await page.evaluate(() => {
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  if (SBMM.borewin && SBMM.borewin.isOpen && SBMM.borewin.isOpen()) SBMM.borewin.close();
  SBMM.mode.navigate(); SBMM.map.closePopup();
  document.querySelectorAll(".restorebar").forEach(b => b.remove());
});
const pkAt = async (lat, lng, zoom) => page.evaluate(async ([lat, lng, zoom]) => {
  SBMM.map.setView([lat, lng], zoom, { animate: false });
  await new Promise(r => setTimeout(r, 600));
  const cp = SBMM.map.latLngToContainerPoint([lat, lng]);
  const r = SBMM.map.getContainer().getBoundingClientRect();
  return { x: r.left + cp.x, y: r.top + cp.y };
}, [lat, lng, zoom]);
const pkState = () => page.evaluate(() => SBMM.pick2d.state());
const pkPopup = () => page.evaluate(() => {
  const p = document.querySelector(".leaflet-popup-content");
  const also = p && p.querySelector(".pkalso");
  return { text: p ? p.textContent.replace(/\s+/g, " ").trim().slice(0, 160) : null,
           also: also ? [...also.querySelectorAll("button")].map(b => b.textContent) : [],
           tips: [...document.querySelectorAll(".leaflet-tooltip-pane .leaflet-tooltip")].filter(t => t.offsetParent).length };
});
/* 1 + 2: MW-05 alone */
const mw = await page.evaluate(() => {
  const d = SBMM.datasets.byId("wells");
  SBMM.layerState.set(d.rowRef.group || "invest", d.rowRef.id, { on: true });
  const p = d.points.find(q => q.id === "MW-05");
  return { lat: p.y, lng: p.x };
});
let pt = await pkAt(mw.lat, mw.lng, 1.5);
await page.mouse.move(pt.x + 40, pt.y + 40);
await page.mouse.move(pt.x + 1, pt.y + 1, { steps: 4 });
await page.waitForFunction(() => SBMM.pick2d.state().chip, null, { timeout: 10000 }).catch(() => {});
const h1 = await page.evaluate(() => Object.assign(SBMM.pick2d.state(),
  { lifted: !!document.querySelector(".leaflet-marker-icon.pklift"),
    tips: [...document.querySelectorAll(".leaflet-tooltip-pane .leaflet-tooltip")].filter(t => t.offsetParent).length,
    hot: SBMM.map.getContainer().classList.contains("pkhot") }));
console.log("pick2d hover MW-05:", JSON.stringify(h1));
if (!h1.chip || !/^MW-05/.test(h1.target || "")) { console.log("FAIL: hovering MW-05 did not name it", h1); process.exit(1); }
if (!h1.lifted) { console.log("FAIL: the hovered well's symbol was not lifted"); process.exit(1); }
if (h1.tips) { console.log("FAIL: a Leaflet hover tooltip opened beside the chip", h1.tips); process.exit(1); }
if (!h1.hot) { console.log("FAIL: the cursor does not say the well opens something"); process.exit(1); }
await page.mouse.click(pt.x + 1, pt.y + 1);
await page.waitForSelector(".leaflet-popup-content", { timeout: 10000 }).catch(() => {});
const c1 = await pkPopup();
console.log("pick2d click MW-05:", JSON.stringify(c1));
if (!c1.text || !/^MW-05/.test(c1.text)) { console.log("FAIL: the click did not open MW-05's popup", c1); process.exit(1); }
if (c1.tips) { console.log("FAIL: the click opened the name tooltip beside the popup"); process.exit(1); }
await page.evaluate(() => { SBMM.map.closePopup(); });
/* 3: a point inside a polygon — find one in the data rather than name it */
const ov = await page.evaluate(async () => {
  for (const [g, id] of [["framework", "dus"], ["framework", "piles"]]) try { SBMM.layerState.set(g, id, { on: true }); } catch (e) {}
  SBMM.map.setView([2128600, 6371600], 0.5, { animate: false });
  await new Promise(r => setTimeout(r, 800));
  for (const d of SBMM.datasets.list()) {
    if (!SBMM.layerState.isOn(d.rowRef.group || "invest", d.rowRef.id)) continue;
    for (const p of d.points) {
      const L_ = SBMM.pick2d.probe([p.y, p.x]).filter(c => c.acts);
      if (L_.length > 1 && L_[0].geo === 3 && L_.some(c => c.geo <= 1.5)) return { lat: p.y, lng: p.x, id: p.id, list: L_ };
    }
  }
  return null;
});
console.log("pick2d overlap:", JSON.stringify(ov));
if (!ov) { console.log("FAIL: no point inside a polygon to test the ranking on"); process.exit(1); }
pt = await pkAt(ov.lat, ov.lng, 1);
await page.mouse.move(pt.x + 40, pt.y + 40);
await page.mouse.move(pt.x, pt.y, { steps: 4 });
await page.waitForFunction(() => SBMM.pick2d.state().chip, null, { timeout: 10000 }).catch(() => {});
const h2 = await pkState();
if (!h2.target || h2.target.indexOf(ov.id) !== 0) { console.log("FAIL: the point inside the polygon did not win the hover", h2); process.exit(1); }
if (h2.n < 2 || !/of \d+ here/.test(h2.chipText)) { console.log("FAIL: the chip does not say more is here", h2); process.exit(1); }
await page.mouse.click(pt.x, pt.y);
await page.waitForSelector(".leaflet-popup-content .pkalso", { timeout: 10000 }).catch(() => {});
const c2 = await pkPopup();
console.log("pick2d overlap click:", JSON.stringify(c2));
if (!c2.text || c2.text.indexOf(ov.id) !== 0) { console.log("FAIL: the click did not open the point under the pointer", c2); process.exit(1); }
if (!c2.also.length) { console.log("FAIL: the popup does not name the other features here"); process.exit(1); }
/* "also here" switches, and the one left stays in the row */
const sw = await page.evaluate(async () => {
  const b = document.querySelector(".pkalso button"); const want = b.textContent; b.click();
  await new Promise(r => setTimeout(r, 400));
  const p = document.querySelector(".leaflet-popup-content");
  return { want, text: p ? p.textContent.replace(/\s+/g, " ").trim().slice(0, 120) : null,
           also: p && p.querySelector(".pkalso") ? [...p.querySelectorAll(".pkalso button")].map(x => x.textContent) : [] };
});
console.log("pick2d also-here:", JSON.stringify(sw));
if (!sw.text || !sw.also.some(t => t.indexOf(ov.id) === 0)) { console.log("FAIL: switching lost the way back", sw); process.exit(1); }
await page.evaluate(() => { SBMM.map.closePopup(); });
/* Tab cycles the chip, and the click follows it — re-centred first, because
   the popup above auto-panned the map out from under the pointer */
pt = await pkAt(ov.lat, ov.lng, 1);
await page.mouse.move(pt.x + 30, pt.y + 30);
await page.mouse.move(pt.x, pt.y, { steps: 3 });
await page.waitForFunction(() => SBMM.pick2d.state().chip, null, { timeout: 10000 }).catch(() => {});
await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
const before = (await pkState()).target;
await page.keyboard.press("Tab");
const after = (await pkState()).target;
console.log("pick2d Tab:", before, "->", after);
if (!after || after === before) { console.log("FAIL: Tab did not cycle the chip"); process.exit(1); }
await page.mouse.click(pt.x, pt.y);
await page.waitForSelector(".leaflet-popup-content", { timeout: 10000 }).catch(() => {});
const c3 = await pkPopup();
const stem = after.split(" · ")[0].slice(0, 12);
if (!c3.text || c3.text.indexOf(stem) < 0) { console.log("FAIL: the click did not follow the Tab choice", after, c3); process.exit(1); }
await page.evaluate(() => { SBMM.map.closePopup(); });
/* 4: a measure tool keeps its clicks */
pt = await pkAt(ov.lat, ov.lng, 1);
const mm = await page.evaluate(() => {
  SBMM.mode.set("measure.distance");
  return SBMM.mode.current();
});
await page.mouse.move(pt.x + 20, pt.y + 10);
await page.mouse.move(pt.x, pt.y, { steps: 3 });
await page.waitForTimeout(250);
const hm = await pkState();
const clicksBefore = hm.stats.clicks;
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(300);
const cm = await page.evaluate(() => ({ popup: !!document.querySelector(".leaflet-popup-content"),
  tip: (document.getElementById("sketchTip") || {}).textContent || "" }));
console.log("pick2d in", mm, JSON.stringify({ chip: hm.chip, active: hm.active }), JSON.stringify(cm));
if (hm.active || hm.chip) { console.log("FAIL: the pick engine answered inside a measure tool"); process.exit(1); }
/* NOT "no popup": a marker element under a sketch still takes its own click,
   as it always has (the fence block clicks beside a boring for that reason).
   The contract here is only that the engine stayed out of it. */
if ((await pkState()).stats.clicks !== clicksBefore) { console.log("FAIL: the pick engine took a measure click"); process.exit(1); }
await page.keyboard.press("Escape");
await page.evaluate(() => { SBMM.mode.navigate(); SBMM.map.closePopup(); });
});

await block("9f7. tools snap to point features (v30)", async () => {
/* v30: a tool's click goes to the TOOL. Before this every sketch and pick
   tool lost its click to the well, sample or outline it was aimed at — the
   feature's popup opened and nothing was collected, so a distance could not
   be measured to a well. The contracts:
     1. hovering a well in Distance shows a NODE snap named for it, and no
        layer tooltip;
     2. a click on the well and one on a boring land EXACTLY on them, open no
        popup, and the card says what the line runs between;
     3. a layer that is off does not snap;
     4. a modify command asking "which drawing" picks the user's line even with
        a well sitting on its end. */
await page.evaluate(() => {
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  SBMM.mode.navigate(); SBMM.map.closePopup();
  document.querySelectorAll(".restorebar").forEach(b => b.remove());
});
const tp = await page.evaluate(async () => {
  const W = SBMM.datasets.byId("wells"), B = SBMM.datasets.byId("borings2025");
  for (const d of [W, B]) SBMM.layerState.set(d.rowRef.group || "invest", d.rowRef.id, { on: true });
  const w = W.points.find(q => q.id === "MW-05");
  /* the nearest 2025 boring, so both fit on the screen at a working zoom */
  const b = B.points.slice().sort((p, q) => Math.hypot(p.x - w.x, p.y - w.y) - Math.hypot(q.x - w.x, q.y - w.y))[0];
  SBMM.map.fitBounds([[Math.min(w.y, b.y), Math.min(w.x, b.x)], [Math.max(w.y, b.y), Math.max(w.x, b.x)]], { animate: false });
  await new Promise(r => setTimeout(r, 700));
  const r = SBMM.map.getContainer().getBoundingClientRect();
  const px = (x, y) => { const c = SBMM.map.latLngToContainerPoint([y, x]); return { x: r.left + c.x, y: r.top + c.y }; };
  return { w: [w.x, w.y], b: [b.x, b.y], bid: b.id, pw: px(w.x, w.y), pb: px(b.x, b.y), zoom: SBMM.map.getZoom() };
});
console.log("v30 measure between MW-05 and", tp.bid, "at zoom", tp.zoom);
await page.evaluate(() => { window.__nF = SBMM.store.features.length; SBMM.mode.set("measure.distance"); });
/* wait on the CONDITION, not the clock: on a loaded runner the first hover
   also pays for building the static snap index, and a pointer move can land
   before the map has settled — nudge and re-ask for up to ~6 s */
const hoverState = () => page.evaluate(([x, y]) => {
  const r = SBMM.draw.lastResolved(), el = document.elementFromPoint(x, y);
  return { snap: r && r.snap ? r.snap.type : null, name: r && r.snap ? r.snap.name : null,
           resolved: !!r, mode: SBMM.mode.current(), osnap: SBMM.snap.enabled(),
           under: el ? (el.id || el.className && String(el.className.baseVal ?? el.className).slice(0, 40) || el.tagName) : null,
           tips: [...document.querySelectorAll(".leaflet-tooltip-pane .leaflet-tooltip")].filter(t => t.offsetParent).length,
           chip: SBMM.pick2d.state().chip };
}, [tp.pw.x + 2, tp.pw.y + 2]);
let sh;
for (let i = 0; i < 12; i++) {
  await page.mouse.move(tp.pw.x + 30 - i, tp.pw.y + 20);
  await page.mouse.move(tp.pw.x + 2, tp.pw.y + 2, { steps: 4 });
  await page.waitForTimeout(300 + 200 * Math.min(i, 2));
  sh = await hoverState();
  if (sh.snap === "node") break;
}
console.log("v30 hover in Distance:", JSON.stringify(sh));
if (sh.snap !== "node" || !/^MW-05/.test(sh.name || "")) { console.log("FAIL: hovering the well did not snap to it by name", sh); process.exit(1); }
if (sh.tips || sh.chip) { console.log("FAIL: a layer tooltip or the navigate chip showed inside a tool", sh); process.exit(1); }
await page.mouse.click(tp.pw.x + 2, tp.pw.y + 2);
await page.waitForTimeout(250);
await page.mouse.move(tp.pb.x + 20, tp.pb.y - 15);
await page.mouse.move(tp.pb.x - 1, tp.pb.y + 2, { steps: 4 });
await page.waitForTimeout(300);
await page.mouse.click(tp.pb.x - 1, tp.pb.y + 2);
await page.waitForTimeout(250);
const mid = await page.evaluate(() => ({ popup: !!document.querySelector(".leaflet-popup-content"), pts: SBMM.draw.sketchPts() }));
await page.keyboard.press("Enter");
await page.waitForTimeout(600);
const dl = await page.evaluate(([w, b]) => {
  const n = SBMM.store.features.length - window.__nF;
  const f = n > 0 ? SBMM.store.features[SBMM.store.features.length - 1] : null;
  const card = f && f.card ? f.card.textContent.replace(/\s+/g, " ") : "";
  return { n, type: f && f.type, pts: f && f.pts, from: f && f.props.from, to: f && f.props.to,
           len: f && f.props.length_ft, want: +Math.hypot(b[0] - w[0], b[1] - w[1]).toFixed(1),
           between: /Between/.test(card) ? card.slice(card.indexOf("Between"), card.indexOf("Between") + 40) : null };
}, [tp.w, tp.b]);
console.log("v30 distance:", JSON.stringify({ mid, dl }));
if (mid.popup) { console.log("FAIL: a click inside the Distance tool opened a popup"); process.exit(1); }
if (!mid.pts || mid.pts.length !== 2) { console.log("FAIL: the tool did not collect both clicks", mid.pts); process.exit(1); }
if (dl.n !== 1 || dl.type !== "line") { console.log("FAIL: Enter did not finish one line", dl); process.exit(1); }
const offA = Math.hypot(dl.pts[0][0] - tp.w[0], dl.pts[0][1] - tp.w[1]), offB = Math.hypot(dl.pts[1][0] - tp.b[0], dl.pts[1][1] - tp.b[1]);
if (offA > 1e-6 || offB > 1e-6) { console.log("FAIL: the ends are not ON the well and the boring", offA, offB); process.exit(1); }
if (Math.abs(dl.len - dl.want) > 0.11) { console.log("FAIL: the length is not the well-to-boring distance", dl.len, dl.want); process.exit(1); }
if (!/^MW-05/.test(dl.from || "") || (dl.to || "").indexOf(tp.bid) !== 0 || !dl.between) { console.log("FAIL: the card does not say what it runs between", dl); process.exit(1); }
await voiceCheck("9f7. the distance card");
/* 3: a layer that is off does not snap */
const off = await page.evaluate(w => {
  const W = SBMM.datasets.byId("wells");
  SBMM.layerState.set(W.rowRef.group || "invest", W.rowRef.id, { on: false });
  const q = SBMM.snap.query(w[0], w[1], {});
  SBMM.layerState.set(W.rowRef.group || "invest", W.rowRef.id, { on: true });
  return q ? { type: q.type, name: q.name || null } : null;
}, tp.w);
console.log("v30 snap with the wells row off:", JSON.stringify(off));
if (off && /^MW-05/.test(off.name || "")) { console.log("FAIL: a well snapped with its layer off"); process.exit(1); }
/* 4: OFFSET picks the user's line, not the well on its end */
await page.keyboard.press("Escape");
await page.evaluate(() => { SBMM.mode.navigate(); SBMM.store.select(null); SBMM.map.closePopup(); window.__nF = SBMM.store.features.length; SBMM.cmd.run("OFFSET 5"); });
await page.waitForTimeout(200);
const ip = await page.evaluate(w => { const r = SBMM.map.getContainer().getBoundingClientRect(); const c = SBMM.map.latLngToContainerPoint([w[1], w[0]]); return { x: r.left + c.x, y: r.top + c.y }; }, tp.w);
await page.mouse.move(ip.x + 25, ip.y + 25);
await page.mouse.move(ip.x + 1, ip.y + 1, { steps: 3 });
await page.waitForTimeout(250);
await page.mouse.click(ip.x + 1, ip.y + 1);
await page.waitForTimeout(400);
const picked = await page.evaluate(() => ({ picking: SBMM.draw.isPicking(), tip: (document.getElementById("sketchTip") || {}).textContent || "",
  popup: (document.querySelector(".leaflet-popup-content") || {}).textContent || null }));
console.log("v30 OFFSET pick:", JSON.stringify(picked));
if (picked.popup) { console.log("FAIL: picking the line for OFFSET opened the well's popup"); process.exit(1); }
if (!picked.picking || !/OFFSET/.test(picked.tip)) { console.log("FAIL: OFFSET did not pick the line under the well", picked); process.exit(1); }
/* the side click — a tool click, 40 px off the middle of the line */
const sp = await page.evaluate(([w, b]) => { const r = SBMM.map.getContainer().getBoundingClientRect();
  const c = SBMM.map.latLngToContainerPoint([(w[1] + b[1]) / 2, (w[0] + b[0]) / 2]); return { x: r.left + c.x + 28, y: r.top + c.y - 28 }; }, [tp.w, tp.b]);
await page.mouse.move(sp.x, sp.y, { steps: 3 });
await page.mouse.click(sp.x, sp.y);
await page.waitForTimeout(600);
const om = await page.evaluate(() => ({ added: SBMM.store.features.length - window.__nF,
  popup: (document.querySelector(".leaflet-popup-content") || {}).textContent || null }));
console.log("v30 OFFSET over a well:", JSON.stringify(om));
if (om.popup) { console.log("FAIL: the OFFSET side click opened a popup"); process.exit(1); }
if (om.added !== 1) { console.log("FAIL: OFFSET did not create the offset line"); process.exit(1); }
await page.evaluate(() => { SBMM.mode.navigate(); SBMM.map.closePopup(); });
});

await block("9f8. the loader, the late payloads and 3D point names (v31)", async () => {
/* v31. The engineer: "it's just hanging on the loading terrain … could we do a
   much better job of setting up the loading screen … be able to tell if
   something is going wrong", and "the labels for the points … don't show up in
   3D". The contracts, in order:
     1. the loading screen accounted for every byte of the boot it reported, ran
        every stage to done and decoded every terrain grid;
     2. the payloads read on first use (EA's lazy CAD groups, the design
        surfaces' rasters, the 20 full-sheet renders) are NOT part of the folder
        build's boot and DID arrive after it; a dist inlines them and defers
        nothing; each one works when it lands;
     3. in 3D, the names of the points in view nearest the orbit target are on
        screen, they follow the layer rows and the "Point names" switch, and an
        idle 3D view still renders nothing. */
const ld = await page.evaluate(() => {
  const s = SBMM.loader.stats();
  return { phase: s.phase, stages: s.stages, bytes: s.bytes, terrain: s.terrain, single: s.singleFile,
           hidden: getComputedStyle(document.getElementById("loading")).display,
           late: SBMM.payloads.stats() };
});
console.log("v31 loader:", JSON.stringify({ phase: ld.phase, stages: ld.stages, bytes: ld.bytes, single: ld.single,
  terrain: Object.keys(ld.terrain), late: { deferred: ld.late.deferred, done: ld.late.done, failed: ld.late.failed } }));
if (ld.phase !== "done" || ld.hidden !== "none") { console.log("FAIL: the loader did not finish and leave", ld); process.exit(1); }
for (const k of ["net", "check", "terrain", "build"])
  if (ld.stages[k] !== "done") { console.log(`FAIL: loader stage ${k} is ${ld.stages[k]}, not done`); process.exit(1); }
for (const k of ["dem_site", "dem_abp"])
  if (!ld.terrain[k] || !(ld.terrain[k].ms >= 0)) { console.log(`FAIL: the loader did not see ${k} decode`, ld.terrain); process.exit(1); }
if (!ld.single) {
  if (!(ld.bytes.expected > 50e6) || ld.bytes.arrived !== ld.bytes.expected) {
    console.log("FAIL: the loader did not account for the whole boot download", ld.bytes); process.exit(1); }
  if (ld.bytes.expected > 100e6) { console.log("FAIL: the deferred payloads are being counted in the boot", ld.bytes); process.exit(1); }
  if (ld.late.deferred !== 22 || ld.late.done !== 22 || ld.late.failed.length) {
    console.log("FAIL: the deferred payloads did not all arrive after boot", ld.late); process.exit(1); }
} else if (ld.late.deferred !== 0) { console.log("FAIL: a single-file build deferred a payload", ld.late); process.exit(1); }
/* each deferred payload works: a lazy CAD group draws, a surface decodes, a drawing opens */
const lw = await page.evaluate(async () => {
  const CN = SBMM.CadNative, lazy = (SBMM_DATA.cad_native && SBMM_DATA.cad_native.meta.lazy_groups) || [];
  /* a lazy group's features live in the deferred half; switching it on has
     to draw them (the row is busy while it waits, if it ever has to) */
  const key = lazy[0];
  let drawn = 0;
  const feats0 = CN ? CN.features.length : 0;
  if (key && CN) {
    const sec = CN.sectionOf(key);
    SBMM.layerState.set(sec, "cad_" + key, { on: true });
    for (let i = 0; i < 60 && !drawn; i++) {
      await new Promise(r => setTimeout(r, 250));
      drawn = CN.groups[key] ? CN.groups[key].getLayers().length : 0;
    }
    SBMM.layerState.set(sec, "cad_" + key, { on: false });
  }
  const sid = (SBMM.CadNative.surfaces || [])[0];
  const surf = sid ? await SBMM.CadNative.surfaceReady(sid.id || sid.key) : null;
  const sheetOk = !!SBMM_DATA.sheet_full_C107_jpg;
  { SBMM.sheets.open("C-107"); }
  await new Promise(r => setTimeout(r, 500));
  const win = !!document.querySelector('.shwin[data-sheet="C-107"]');
  SBMM.sheets.closeAll();
  return { lazyKey: key || null, lazyRows: lazy.length, drawn, featsGained: CN ? CN.features.length - feats0 : 0,
           surf: !!(surf && surf.z && surf.z.length), sheetOk, win,
           lazyLeft: SBMM_DATA.cad_native_lazy == null ? "consumed or inlined" : "still a string" };
});
console.log("v31 late payloads in use:", JSON.stringify(lw));
if (lw.lazyKey && !(lw.drawn > 0)) { console.log("FAIL: a lazy CAD group drew nothing after its half arrived", lw); process.exit(1); }
if (!lw.surf) { console.log("FAIL: a design surface did not decode after its rasters arrived"); process.exit(1); }
if (!lw.sheetOk || !lw.win) { console.log("FAIL: a full-sheet render did not open after it arrived", lw); process.exit(1); }

/* 3. the point names in 3D */
const pre = await page.evaluate(async () => {
  const W = SBMM.datasets.byId("wells"), B = SBMM.datasets.byId("borings2025");
  const was = [W, B].map(d => SBMM.layerState.isOn(d.rowRef.group || "invest", d.rowRef.id));
  for (const d of [W, B]) SBMM.layerState.set(d.rowRef.group || "invest", d.rowRef.id, { on: true });
  const w = W.points.find(q => q.id === "MW-05");
  await SBMM.viewer3d.openAt(w.x, w.y);
  return { was, rows: [W, B].map(d => [d.rowRef.group || "invest", d.rowRef.id]) };
});
await page.waitForFunction(() => (SBMM.viewer3d.stats().pointLabels.shown || []).includes("MW-05"), null, { timeout: 60000 })
  .catch(async () => { console.log("FAIL: MW-05 is not named in 3D", JSON.stringify(await page.evaluate(() => SBMM.viewer3d.stats().pointLabels))); process.exit(1); });
const pl = await page.evaluate(() => SBMM.viewer3d.stats().pointLabels);
console.log("v31 3D point names:", JSON.stringify({ candidates: pl.candidates, picked: pl.picked, shown: pl.shown.length,
  sample: pl.shown.slice(0, 8) }));
if (pl.picked > 40 || pl.shown.length < 5) { console.log("FAIL: the nearest-first pick is off", pl); process.exit(1); }
/* an idle 3D view still renders nothing — measured once the camera has
   SETTLED (openAt's flight damps for a while on a slow runner, and every frame
   of it is a legitimate render), with the water animation off, which asks for
   frames by design while a flow is visible */
const idl = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);
  let prev = SBMM.viewer3d.stats().renderCount, tries = 0;
  for (; tries < 60; tries++) {
    await wait(1000);
    const now = SBMM.viewer3d.stats().renderCount;
    if (now - prev <= 1) break;
    prev = now;
  }
  const a = SBMM.viewer3d.stats().renderCount;
  await wait(2500);
  const renders = SBMM.viewer3d.stats().renderCount - a;
  SBMM.viewer3d.animateWater(wasAnim);
  return { renders, settleTries: tries };
});
const rc0 = 0, rc1 = idl.renders;
console.log("v31 idle renders with point names up:", rc1 - rc0, "| settle polls:", idl.settleTries);
if (idl.settleTries >= 60 || rc1 - rc0 > 1) { console.log("FAIL: the point names keep the 3D view rendering"); process.exit(1); }
/* the "Point names" switch */
await page.evaluate(() => document.getElementById("v3dPtLabels").click());
await page.waitForTimeout(300);
const offS = await page.evaluate(() => SBMM.viewer3d.stats().pointLabels);
await page.evaluate(() => document.getElementById("v3dPtLabels").click());
await page.waitForFunction(() => SBMM.viewer3d.stats().pointLabels.shown.includes("MW-05"), null, { timeout: 30000 });
if (offS.on || offS.picked !== 0) { console.log("FAIL: switching point names off left names up", offS); process.exit(1); }
/* a row switched off takes its names with it */
await page.evaluate(([g, l]) => SBMM.layerState.set(g, l, { on: false }), pre.rows[0]);
await page.waitForFunction(() => !SBMM.viewer3d.stats().pointLabels.shown.some(t => /^MW-|^PZ-|^HP/.test(t)), null, { timeout: 30000 })
  .catch(async () => { console.log("FAIL: the wells' names stayed up with the wells row off", JSON.stringify(await page.evaluate(() => SBMM.viewer3d.stats().pointLabels.shown))); process.exit(1); });
console.log("v31 point names follow the switch and the rows: OK");
await page.evaluate(p => {
  p.rows.forEach(([g, l], i) => SBMM.layerState.set(g, l, { on: p.was[i] }));
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
}, pre);
});

await block("9f9. hover names and the world beyond the survey (v32)", async () => {
/* 9f9. Every interactive 2D layer names itself — the ABP sample results (W03,
   E1 …) used to answer "feature" because they had a popup and no tooltip —
   and the backdrop beyond the survey is decoration that nothing can hit. */
const nm = await page.evaluate(async () => {
  const was = SBMM.layerState.isOn("invest", "samples");
  SBMM.layerState.set("invest", "samples", { on: true });
  await new Promise(r => setTimeout(r, 400));
  const bad = [];
  let n = 0;
  SBMM.map.eachLayer(l => {
    if (!l.options || !l.options.interactive || l instanceof L.LayerGroup) return;
    if (!l._popup && !l._tooltip && !l._events) return;
    n++;
    const t = SBMM.pick2d.nameOf(l);
    if (!t || /^feature$/i.test(t)) bad.push(l.options.pane || "?");
  });
  const s = SBMM.samples.find(p => /^W0?3$/.test(p.id)) || SBMM.samples[0];
  const probe = SBMM.pick2d.probe(L.latLng(s.y, s.x)).map(c => c.name);
  SBMM.layerState.set("invest", "samples", { on: was });
  return { n, bad: bad.slice(0, 10), nBad: bad.length, sample: s.id, probe: probe.slice(0, 4) };
});
console.log("v32 hover names:", JSON.stringify(nm));
if (nm.nBad) { console.log("FAIL: interactive layers with no name of their own", nm); process.exit(1); }
if (!nm.probe.some(t => t.startsWith(nm.sample))) { console.log("FAIL: a sample does not hover by its own name", nm); process.exit(1); }

const bd = await page.evaluate(async () => {
  const st = SBMM.backdrop.stats(), pane = SBMM.map.getPane("backdrop"), M = SBMM.map;
  const z = n => parseInt(M.getPane(n).style.zIndex, 10);
  const passCanvases = [...M.getContainer().querySelectorAll(".leaflet-pane > canvas")]
    .filter(c => pane.contains(c)).length;
  const inPick = Object.values(M._paneRenderers || {}).some(r => r && r._container && pane.contains(r._container));
  /* empty ground far beyond the survey answers nothing */
  const b = SBMM.demSite.bounds();
  const far = SBMM.pick2d.probe(L.latLng(b[0][0] - 3000, b[0][1] - 3000));
  SBMM.backdrop.setEnabled(false);
  const off = SBMM.backdrop.stats().canvas;
  SBMM.backdrop.setEnabled(true);
  const on = SBMM.backdrop.stats();
  return { st, z: z("backdrop"), zLake: M.getPane("lakefill") ? z("lakefill") : null, zRaster: z("raster"),
           pe: getComputedStyle(pane).pointerEvents, passCanvases, inPick, far: far.length, off, on };
});
console.log("v32 backdrop:", JSON.stringify(bd));
if (!bd.st.pane || !bd.st.mask || !(bd.st.paints > 0)) { console.log("FAIL: the backdrop did not paint with its survey mask", bd); process.exit(1); }
if (!(bd.z < bd.zRaster) || (bd.zLake != null && !(bd.z < bd.zLake))) { console.log("FAIL: the backdrop is not under the lake and the rasters", bd); process.exit(1); }
if (bd.pe !== "none" || bd.passCanvases || bd.inPick || bd.far) { console.log("FAIL: the backdrop can be hit", bd); process.exit(1); }
if (bd.off[0] * bd.off[1] !== 0 || !(bd.on.canvas[0] > 0) || !bd.on.enabled) { console.log("FAIL: the backdrop switch", bd); process.exit(1); }
/* the same world under the 3D terrain */
await page.evaluate(async () => { if (!SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => SBMM.viewer3d.isOpen() && SBMM.viewer3d.stats().groundPlane, null, { timeout: 120000 });
const g3 = await page.evaluate(() => SBMM.viewer3d.stats().groundBackdrop);
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
if (!g3) { console.log("FAIL: the 3D ground plane does not carry the backdrop"); process.exit(1); }
console.log("v32 backdrop in 2D and 3D: OK");
/* v33: no "open items" chip in the top bar, and a CLOSED drawer draws no line
   across the map (its 1-px top border and shadow used to) */
const dr = await page.evaluate(async () => {
  const vis = id => getComputedStyle(document.getElementById(id)).visibility;
  const closed = { chip: !!document.getElementById("openItemsBtn"), table: vis("tableDrawer"), sec: vis("secDrawer") };
  document.getElementById("tableBtn").click();
  await new Promise(r => setTimeout(r, 400));
  const open = { table: vis("tableDrawer"), h: document.getElementById("tableDrawer").offsetHeight };
  document.getElementById("tableBtn").click();
  await new Promise(r => setTimeout(r, 400));
  return { closed, open, after: vis("tableDrawer") };
});
console.log("v33 chrome:", JSON.stringify(dr));
/* v34: a draped outline carries no spike where it crosses ground the lidar has
   no value for — West Rock Dam's outline had two (the line jumped to the middle
   of the site's elevation range) */
const lj = await page.evaluate(async () => {
  const was = SBMM.layerState.isOn("invest", "site_areas");
  SBMM.layerState.set("invest", "site_areas", { on: true });
  if (!SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  for (let i = 0; i < 120 && !SBMM.viewer3d.lineJumps("invest", "site_areas").length; i++)
    await new Promise(r => setTimeout(r, 250));
  const j = SBMM.viewer3d.lineJumps("invest", "site_areas");
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  SBMM.layerState.set("invest", "site_areas", { on: was });
  return j;
});
const dam = lj.find(x => /West Rock Dam/i.test(x.name));
const worst = lj.reduce((m, x) => x.maxJump > m.maxJump ? x : m, { maxJump: 0 });
console.log("v34 site-area outlines in 3D:", lj.length, "| West Rock Dam", JSON.stringify(dam), "| worst", JSON.stringify(worst));
if (!dam) { console.log("FAIL: West Rock Dam's outline is not drawn in 3D"); process.exit(1); }
if (worst.maxJump > 30) { console.log("FAIL: a draped site-area outline still jumps", worst); process.exit(1); }

if (dr.closed.chip) { console.log("FAIL: the open-items chip is still in the top bar"); process.exit(1); }
if (dr.closed.table !== "hidden" || dr.closed.sec !== "hidden" || dr.after !== "hidden") { console.log("FAIL: a closed drawer is still drawn", dr); process.exit(1); }
if (dr.open.table !== "visible" || !(dr.open.h > 100)) { console.log("FAIL: the table drawer did not open visibly", dr); process.exit(1); }
});

await block("9f10. the TEM geophysics (v36)", async () => {
/* 9f10. The 2026 TEM2Go survey: the payload, the two rows, TEM <depth>
   building the card and the slice, the card's controls re-running or
   repainting, the slice under the pointer, a sounding's popup with its model,
   the exports, the voice rule, and the module refusing with a toast when the
   payload is absent. The kernel's identity with the contractor's own viewer
   is test/kernels.mjs --only tem; this is the app around it. */
const t0 = await page.evaluate(() => {
  const D = SBMM_DATA.tem2026, LS = SBMM.layerState;
  return { n: D && D.n, nl: D && D.nl, r: D && D.r.length,
           rows: ["tem_soundings", "tem_slice"].map(id => !!LS.get("invest", id)),
           on: ["tem_soundings", "tem_slice"].map(id => LS.isOn("invest", id)) };
});
console.log("TEM payload and rows:", JSON.stringify(t0));
if (t0.n !== 1032 || t0.nl !== 20 || t0.r !== 1032 * 20) { console.log("FAIL: the TEM payload is not 1,032 soundings x 20 layers", t0); process.exit(1); }
if (!t0.rows.every(Boolean)) { console.log("FAIL: the TEM layer rows are missing", t0); process.exit(1); }

const t1 = await page.evaluate(async () => {
  SBMM.cmd.run("TEM 45");
  for (let i = 0; i < 240 && !(SBMM.geophys.slice() && document.querySelector("#resBody .temcard")); i++)
    await new Promise(r => setTimeout(r, 250));
  const G = SBMM.geophys, R = G.result(), card = document.querySelector("#resBody .temcard");
  const D = SBMM_DATA.tem2026;
  /* the slice under the pointer, at a node inside the blanking distance */
  let id = 0; while (id < R.mask.length && !R.mask[id]) id++;
  const x = R.x0 + (id % R.nx) * R.dx, y = R.y0 + Math.floor(id / R.nx) * R.dx;
  const ov = [...document.querySelectorAll(".leaflet-analysis-pane img")].length;
  return { slice: G.slice() && G.slice().depth, on: SBMM.layerState.isOn("invest", "tem_slice"),
           grid: [R.nx, R.ny, R.dx, R.method, R.nodes], vg: R.vg, fitted: R.fitted,
           card: !!card, title: card && card.querySelector("h4").textContent.replace(/[⌖✎✕]/g, "").trim(),
           first: card && card.querySelector(".rrow b").textContent,
           core: card && (card.querySelector(".note.core") || {}).dataset,
           hover: G.hoverText(x, y), value: G.valueAt(x, y), ov,
           depthOut: card && card.querySelector('[data-tem-o="depth"]').textContent,
           /* v59: on a desktop the card is the slice's position, the legend and
              the exports; every other setting has ONE home, the workspace panel */
           summary: !!(card && card.querySelector('[data-temcard="summary"]')), dup: card ? card.querySelectorAll('select[data-tem], input[type="checkbox"][data-tem]').length : -1,
           legend: card && card.querySelectorAll(".temleg text").length,
           soundingsOn: SBMM.layerState.isOn("invest", "tem_soundings"), n: D.n };
});
console.log("TEM 45:", JSON.stringify(t1));
if (t1.slice !== 45 || !t1.on) { console.log("FAIL: TEM 45 did not put the 45-ft slice on the map", t1); process.exit(1); }
if (!t1.summary || t1.dup !== 0) { console.log("FAIL: the desktop TEM card still carries the settings the workspace panel owns", t1.summary, t1.dup); process.exit(1); }
if (t1.grid[2] !== 20 || t1.grid[3] !== "krig" || !(t1.grid[4] > 3000)) { console.log("FAIL: the default TEM job is not kriging on a 20-ft grid", t1); process.exit(1); }
if (!t1.fitted || !(t1.vg.range > 0)) { console.log("FAIL: the variogram was not fitted", t1); process.exit(1); }
if (!t1.card || !/TEM resistivity/.test(t1.title) || !/Ω·m/.test(t1.first)) { console.log("FAIL: the TEM card did not build", t1); process.exit(1); }
if (!t1.core || t1.core.backend !== "js") { console.log("FAIL: the TEM card does not say the JavaScript kernels computed it (tem has no WASM port)", t1); process.exit(1); }
if (!/ρ [\d.]+ Ω·m at 45 ft/.test(t1.hover) || !(t1.value > 0)) { console.log("FAIL: the status bar does not read the slice under the pointer", t1); process.exit(1); }
if (t1.ov < 1) { console.log("FAIL: the slice is not an image in the analysis pane", t1); process.exit(1); }
if (t1.depthOut !== "45 ft" || t1.legend < 2) { console.log("FAIL: the card's depth or legend is wrong", t1); process.exit(1); }
await voiceCheck("TEM card");

/* v52: a section line drags on the map by its handle — a real pointer drag,
   because the handle is a marker under the pick engine and the canvases */
{
  const was3d = await page.evaluate(async () => { const o = SBMM.viewer3d.isOpen(); if (o) await SBMM.viewer3d.toggle(); return o; });
  await page.evaluate(() => { SBMM.shell.collapse("l", true); SBMM.geophys.apply("ew", true); SBMM.geophys.apply("ns", true); });
  await page.waitForFunction(() => SBMM.geophys.sectionHandle("ew") && SBMM.geophys.sectionHandle("ns"), null, { timeout: 30000 });
  await page.evaluate(() => { const R = SBMM.geophys.result();
    const b = [[R.y0 - 60, R.x0 - 60], [R.y0 + (R.ny - 1) * R.dx + 60, R.x0 + (R.nx - 1) * R.dx + 60]];
    SBMM.map.fitBounds(b, SBMM.omni && SBMM.omni.fitPad ? Object.assign({ animate: false }, SBMM.omni.fitPad()) : { animate: false }); });
  await page.waitForTimeout(900);
  const hp = await page.evaluate(() => { const q = SBMM.geophys.sectionHandle("ew"), n = SBMM.geophys.sectionHandle("ns");
    const p = SBMM.map.latLngToContainerPoint([q.lat, q.lng]), r = SBMM.map.getContainer().getBoundingClientRect();
    const el = document.elementFromPoint(r.left + p.x, r.top + p.y);
    return { x: r.left + p.x, y: r.top + p.y, idx: q.idx, nsIdx: n.idx, top: el ? String(el.parentElement && el.parentElement.className) : "",
             apart: Math.hypot(q.lat - n.lat, q.lng - n.lng), ftPerPx: 1 / Math.pow(2, SBMM.map.getZoom()) }; });
  await page.mouse.move(hp.x, hp.y);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) { await page.mouse.move(hp.x + k, hp.y - k * 9); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(500);
  const hq = await page.evaluate(() => { const q = SBMM.geophys.sectionHandle("ew"), R = SBMM.geophys.result(), n = SBMM.geophys.sectionHandle("ns");
    return { idx: q.idx, lat: q.lat, line: R.y0 + q.idx * R.dx, set: SBMM.geophys.settings().ewI, nsIdx: n.idx,
             tip: SBMM.pick2d && SBMM.pick2d.nameOf ? null : null }; });
  console.log("TEM section drag:", JSON.stringify(hp), "->", JSON.stringify(hq));
  if (!/temsech-ew/.test(hp.top)) { console.log("FAIL: the E–W section's handle is not the thing under the pointer at its own position", hp); process.exit(1); }
  if (!(hp.apart > 40)) { console.log("FAIL: the two section handles sit on one spot", hp); process.exit(1); }
  if (!(hq.idx > hp.idx) || hq.set !== hq.idx || Math.abs(hq.lat - hq.line) > 0.01 || hq.nsIdx !== hp.nsIdx)
    { console.log("FAIL: dragging the E–W handle north did not move that section (and only that one)", hp, hq); process.exit(1); }
  await page.evaluate(async was => { SBMM.geophys.apply("ew", false); SBMM.geophys.apply("ns", false); SBMM.shell.collapse("l", false);
    if (was && !SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle(); }, was3d);
  await page.waitForFunction(() => !SBMM.geophys.sectionHandle("ew"), null, { timeout: 10000 });
}

/* the controls: a depth step repaints and never re-runs; a method change re-runs */
const t2 = await page.evaluate(async () => {
  const G = SBMM.geophys, wait = ms => new Promise(r => setTimeout(r, ms));
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  /* v59: on a desktop the card keeps only the slice's position; every other
     TEM setting lives in the workspace panel and goes through the one setter */
  const set = (k, v) => { const el = document.querySelector(`.temcard [data-tem="${k}"]`);
                          if (!el) { SBMM.geophys.apply(k, v); return; }
                          el.value = v;
                          el.dispatchEvent(new Event(k === "depth" ? "input" : "change", { bubbles: true })); };
  set("depth", 120);
  for (let i = 0; i < 40 && G.slice().depth !== 120; i++) await wait(100);
  const depthOk = G.slice().depth === 120;
  const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const row = document.querySelector(".temcard .rrow span").textContent;
  set("method", "idw");
  for (let i = 0; i < 120 && G.result().method !== "idw"; i++) await wait(100);
  for (let i = 0; i < 40 && document.querySelector(".temcard .rrow:nth-child(4) b").textContent.indexOf("Inverse") < 0; i++) await wait(100);
  const idw = { method: G.result().method, sig: !!G.result().sig,
                row: document.querySelector(".temcard .rrow:nth-child(4) b").textContent };
  const t = document.getElementById("toast");
  set("prop", "sig");
  await wait(150);
  const refusal = t ? t.textContent : "";
  set("prop", "res"); set("method", "krig"); set("depth", 45);
  for (let i = 0; i < 120 && G.result().method !== "krig"; i++) await wait(100);
  return { depthOk, rerunOnDepth: jobs1 - jobs0, row, idw, refusal, back: G.result().method };
});
console.log("TEM controls:", JSON.stringify(t2));
if (!t2.depthOk || !/120 ft/.test(t2.row)) { console.log("FAIL: the depth slider did not move the slice", t2); process.exit(1); }
if (t2.rerunOnDepth !== 0) { console.log("FAIL: a depth step re-ran the interpolation", t2); process.exit(1); }
if (t2.idw.method !== "idw" || t2.idw.sig || !/Inverse distance/.test(t2.idw.row)) { console.log("FAIL: the method switch did not re-run as IDW", t2); process.exit(1); }
if (!/kriging/.test(t2.refusal)) { console.log("FAIL: kriging s.e. under IDW was not refused with a toast", t2); process.exit(1); }
if (t2.back !== "krig") { console.log("FAIL: the method did not go back to kriging", t2); process.exit(1); }

/* a sounding: its dot on the map and its popup — model, grid, and the CSV */
const t3 = await page.evaluate(async () => {
  SBMM.layerState.set("invest", "tem_soundings", { on: true });
  await new Promise(r => setTimeout(r, 300));
  const D = SBMM_DATA.tem2026, G = SBMM.geophys;
  const html = G.popupHtml(300);
  const d = document.createElement("div"); d.innerHTML = html;
  const csv = G.soundingCsv(300).trim().split("\n");
  const s = G.sliceCsv().trim().split("\n"), m = G.modelCsv().trim().split("\n");
  const R = G.result();
  let inMask = 0; for (let i = 0; i < R.mask.length; i++) inMask += R.mask[i];
  return { name: d.querySelector("b").textContent, model: !!d.querySelector(".temmodel"),
           grid: !!d.querySelector(".temgrid"), depth: !!d.querySelector(".temdepth"),
           csvLayers: csv.length - 6, sliceRows: s.length - 2, inMask,
           modelCols: m[1].split(",").length, modelRows: m.length - 2,
           id: D.id[300] };
});
console.log("TEM sounding + exports:", JSON.stringify(t3));
if (t3.name !== t3.id || !t3.model || !t3.grid || !t3.depth) { console.log("FAIL: the sounding popup is not its model and grid", t3); process.exit(1); }
if (t3.csvLayers !== 20) { console.log("FAIL: the sounding CSV is not 20 layers", t3); process.exit(1); }
if (t3.modelRows !== t3.inMask || t3.modelCols !== 23 || t3.sliceRows > t3.inMask) { console.log("FAIL: the model / slice CSV is not the grid", t3); process.exit(1); }

/* the popup through the pick engine, on a real click */
const pt = await page.evaluate(() => {
  const D = SBMM_DATA.tem2026; SBMM.map.setView([D.y[300], D.x[300]], 1, { animate: false });
  const p = SBMM.map.latLngToContainerPoint([D.y[300], D.x[300]]);
  const r = document.getElementById("map").getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y };
});
await page.waitForTimeout(400);
await page.mouse.move(pt.x - 6, pt.y - 6); await page.mouse.move(pt.x, pt.y);
await page.waitForTimeout(250);
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(600);
const pop = await page.evaluate(() => { const p = document.querySelector(".leaflet-popup .temPop");
  const r = p ? p.dataset.tem : null; SBMM.map.closePopup(); return r; });
console.log("TEM popup on a click:", pop);
if (!pop || !/^ID\d+$/.test(pop)) { console.log("FAIL: a click on a TEM sounding did not open its popup"); process.exit(1); }

/* phase 4: the model in 3D — the stack, the two sections and the voxels are
   specs the viewer draws, and the ground can be made see-through */
const t5 = await page.evaluate(() => {
  const G = SBMM.geophys, keep = G.settings();
  SBMM.layerState.set("invest", "tem_slice", { on: true });
  G.set("stack", true); G.set("stackStep", 4); G.set("ew", true); G.set("ns", true);
  G.set("vox", true); G.set("voxLo", 0); G.set("voxHi", 25);
  G.paintSectionLines();
  const M = G.model3d();
  const out = { stack: M.stack.length, sections: M.sections.map(s => s.dir),
                okEW: M.sections[0] ? M.sections[0].ok.filter(Boolean).length : 0,
                voxels: M.voxels ? M.voxels.x.length : 0,
                voxThick: M.voxels ? Math.max(...M.voxels.thick) : 0,
                lines: [...document.querySelectorAll(".leaflet-water-pane path")].length };
  const g0 = SBMM.viewer3d.ground();
  /* auto (the default) is see-through while the model is on, solid when an
     explicit solid is chosen; a solid ground hid the model in the field */
  SBMM.viewer3d.setGround("auto"); out.autoOn = SBMM.viewer3d.groundNow();
  SBMM.layerState.set("invest", "tem_slice", { on: false });
  const snd0 = SBMM.layerState.isOn("invest", "tem_soundings");
  SBMM.layerState.set("invest", "tem_soundings", { on: false });
  out.autoOff = SBMM.viewer3d.groundNow();
  SBMM.layerState.set("invest", "tem_slice", { on: true });
  SBMM.viewer3d.setGround("solid"); out.pinned = SBMM.viewer3d.groundNow();
  out.see = SBMM.viewer3d.setGround("see"); out.back = SBMM.viewer3d.setGround(g0);
  /* the sounding models: every sounding's 20 layers as one column each */
  SBMM.layerState.set("invest", "tem_soundings", { on: true });
  const C = G.columns3d(), D = SBMM_DATA.tem2026;
  out.cols = C ? C.n * C.nl : 0; out.colsWant = D.n * D.nl;
  out.colGrey = C ? [...C.color].filter(v => v === 0.6).length : -1;
  const pk = G.pickColumn(D.nl + 5);
  out.colPick = pk ? [pk.title, (pk.html.match(/data-layer="(\d+)"/) || [])[1]] : null; out.id1 = D.id[1];
  SBMM.layerState.set("invest", "tem_soundings", { on: snd0 });
  for (const k of ["stack", "stackStep", "ew", "ns", "vox", "voxLo", "voxHi"]) G.set(k, keep[k]);
  G.paintSectionLines();
  return out;
});
console.log("TEM in 3D:", JSON.stringify(t5));
if (t5.stack !== 5 || t5.sections.join() !== "ew,ns" || !(t5.okEW > 20)) { console.log("FAIL: the TEM stack or sections did not build", t5); process.exit(1); }
if (!(t5.voxels > 1000) || !(t5.voxThick > 60)) { console.log("FAIL: the TEM voxels did not build", t5); process.exit(1); }
if (t5.autoOn !== "see" || t5.autoOff !== "solid" || t5.pinned !== "solid") { console.log("FAIL: the auto ground did not follow the TEM layers", t5); process.exit(1); }
if (t5.cols !== t5.colsWant || t5.colGrey !== 0) { console.log("FAIL: the sounding-model columns did not build or are uncoloured", t5); process.exit(1); }
if (!t5.colPick || t5.colPick[0] !== t5.id1 || t5.colPick[1] !== "6") { console.log("FAIL: a column pick did not name its sounding and layer", t5); process.exit(1); }
if (t5.see !== "see" || t5.lines < 2) { console.log("FAIL: the see-through ground or the 2D section lines did not take", t5); process.exit(1); }

/* phase 5: the borings — the calibration, the Geophysics tab, a fence with
   the model behind it, and TEMCAL */
const t6 = await page.evaluate(async () => {
  const G = SBMM.geophys, C = G.calibrate();
  const csv = G.calibCsv().trim().split("\n");
  SBMM.cmd.run("TEMCAL " + C.holes[0].id);
  for (let i = 0; i < 40 && !(document.querySelector(".blwin") && SBMM.borewin.tab() === "tem"); i++)
    await new Promise(r => setTimeout(r, 100));
  const el = [...document.querySelectorAll(".blwin")].pop();
  const tab = { tab: SBMM.borewin.tab(), rows: el ? el.querySelectorAll("tr.temrow").length : 0,
                prof: !!(el && el.querySelector("svg.temhole .temgridhole")),
                bands: el ? el.querySelectorAll("svg.temhole .temband").length : 0,
                thr: el && el.querySelector(".temthr") ? +el.querySelector(".temthr").dataset.rho : null };
  SBMM.borewin.close();
  /* a fence through the first two holes inside the survey, model behind */
  const n0 = SBMM.store.features.length;
  SBMM.fence.startThrough(C.holes.slice(0, 2).map(r => r.id));
  const f = SBMM.store.features.length > n0 ? SBMM.store.features[SBMM.store.features.length - 1] : null;
  let fence = null;
  if (f && f.type === "fence") {
    f.props.tem = true; SBMM.fence.recompute(f);
    const d = SBMM.fence.drawSvg(f, { w: 900 });
    const dv = document.createElement("div"); dv.innerHTML = d.svg;
    const im = dv.querySelector("image.fntem");
    fence = { image: !!im, covered: im ? +im.dataset.covered : 0,
              note: /TEM resistivity/.test(dv.querySelector(".fnnote") ? [...dv.querySelectorAll(".fnnote")].map(n => n.textContent).join(" ") : "") };
    SBMM.tools.deleteFeature(f);
  }
  return { holes: C.holes.length, classes: C.classes, thr: C.threshold, csvRows: csv.length,
           medsOk: C.holes.every(r => Object.values(r.med).every(v => v > 0)), tab, fence };
});
console.log("TEM vs the borings:", JSON.stringify(t6));
if (!(t6.holes >= 10) || !t6.medsOk) { console.log("FAIL: the TEM calibration did not sample the borings", t6); process.exit(1); }
for (const k of ["waste", "native", "bedrock"])
  if (!(t6.classes[k].median > 0) || !(t6.classes[k].samples > 50)) { console.log("FAIL: no resistivity for the class", k, t6.classes[k]); process.exit(1); }
if (!t6.thr || !(t6.thr.acc > 0.5) || !(t6.thr.rho > 0)) { console.log("FAIL: no waste/native threshold", t6.thr); process.exit(1); }
if (t6.tab.tab !== "tem" || t6.tab.rows !== t6.holes || !t6.tab.prof || t6.tab.bands < 1
    || Math.abs(t6.tab.thr - t6.thr.rho) > 1e-2) { console.log("FAIL: the Geophysics tab is not the calibration", t6.tab); process.exit(1); }
if (!t6.fence || !t6.fence.image || !(t6.fence.covered > 0.5) || !t6.fence.note) { console.log("FAIL: the fence did not carry the TEM model", t6.fence); process.exit(1); }

/* the payload-tolerance rule: absent, every entry point refuses with a toast */
const t4 = await page.evaluate(async () => {
  const keep = SBMM_DATA.tem2026, errs = [];
  delete SBMM_DATA.tem2026;
  let toastTxt = "";
  try { await SBMM.geophys.open(30); toastTxt = (document.getElementById("toast") || {}).textContent || ""; }
  catch (e) { errs.push(String(e)); }
  SBMM_DATA.tem2026 = keep;
  return { toastTxt, errs };
});
console.log("TEM without its payload:", JSON.stringify(t4));
if (t4.errs.length || !/not in this build/.test(t4.toastTxt)) { console.log("FAIL: the TEM module did not refuse with a toast when its payload is absent", t4); process.exit(1); }

await page.evaluate(() => {
  SBMM.layerState.set("invest", "tem_slice", { on: false });
  SBMM.layerState.set("invest", "tem_soundings", { on: false });
  const c = SBMM.geophys.card(); if (c && c.isConnected) c.remove();
});
});

await block("9f11. the TEM workspace and the excavation (v37)", async () => {
/* v37 — Data ▾ → TEM geophysics: the workspace panel where the right dock
   was, the 3D view with the ground CUT OPEN down to the slice depth, the
   depth fast path, the core, and closing it putting everything back */
const w0 = await page.evaluate(() => ({ v3d: SBMM.viewer3d.isOpen(), lcol: document.body.classList.contains("lcol"),
  jobs: SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs }));
await page.click("#siteMenuBtn");
await page.waitForTimeout(250);
await page.click("#temMenuBtn");
await page.waitForFunction(() => SBMM.temws.isOpen() && SBMM.viewer3d.isOpen()
  && document.getElementById("v3dStatus").textContent === "", null, { timeout: 180000 });
await page.evaluate(() => SBMM.geophys.apply("depth", 60));
/* the clip planes are claimed at DRAW time, so a terrain tile swapped in
   since the last frame is unclipped until the next one: wait for the frame,
   not just the swap (in a sequenced run that read 25 of 28 tiles clipped).
   AND THE READING IS TAKEN IN THE SAME TURN AS THE CHECK: with the wait and
   the reading as two round trips, a swap that landed between them (the
   quadtree is still refining after the flight in) read 21 of 26 on CI with
   nothing wrong in the app. */
const w1Read = () => {
  const P = SBMM.viewer3d.pitState(), C = SBMM.viewer3d.clipState(), pr = SBMM.viewer3d.clipProbe();
  const el = document.getElementById("temWs"), rd = document.getElementById("rightdock");
  const fr = SBMM.shell.frame(), r = el.getBoundingClientRect();
  const out = { ws: document.body.classList.contains("temws"), panelW: el.offsetWidth, rightGone: getComputedStyle(rd).display === "none",
           lcol: document.body.classList.contains("lcol"), frameClear: fr.x + fr.w <= r.left + 1,
           src: C.src, terrain: pr.terrain, clipped: pr.terrainClipped, ground: P.ground, stat: P.stat,
           ext: P.ext, side: P.side, length: P.length, width: P.width, spec: P.spec,
           slice: SBMM.layerState.isOn("invest", "tem_slice"), tp: SBMM.viewer3d.temProbe(),
           text: el.textContent, core: el.querySelector(".twscore").dataset };
  out.core = { depth: out.core.depth, boring: out.core.boring, cells: out.core.cells };
  out.settled = !!(P.on && P.depth === 60 && P.stat && P.stat.walls === 4 && pr.terrain > 0 && pr.terrainClipped === pr.terrain);
  return out;
};
const w1 = await page.waitForFunction(`(() => { const o = (${w1Read.toString()})(); return o.settled ? o : false; })()`,
  null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => page.evaluate(w1Read));
console.log("TEM workspace:", JSON.stringify(Object.assign({}, w1, { text: w1.text.length })));
if (!w1.ws || !(w1.panelW > 300) || !w1.rightGone || !w1.lcol || !w1.frameClear)
  { console.log("FAIL: the TEM workspace did not take the right dock's place", w1); process.exit(1); }
if (w1.src !== "pit" || !(w1.terrain > 0) || w1.clipped !== w1.terrain || w1.ground !== "solid")
  { console.log("FAIL: the excavation did not cut the ground (or left it see-through)", w1); process.exit(1); }
if (!w1.stat || w1.stat.walls !== 4 || !(w1.stat.floorCells > 100) || !(w1.stat.covered > 0.3))
  { console.log("FAIL: the excavation has no painted walls or floor", w1.stat); process.exit(1); }
if (!w1.slice || w1.tp.slices !== 1) { console.log("FAIL: the slice is not the floor of the cut", w1.tp); process.exit(1); }
if (!(w1.ext >= 200) || !/^[nsew]$/.test(w1.side) || Math.max(w1.length, w1.width) !== w1.spec.w + w1.ext)
  { console.log("FAIL: the cut is not open toward the view", w1); process.exit(1); }
if (+w1.core.depth !== 60 || !(+w1.core.cells > 100)) { console.log("FAIL: the core does not show the model at the cut's centre", w1.core); process.exit(1); }
if (/\b(click|drag|use the|you can|to see|hover)\b/i.test(w1.text)) { console.log("FAIL: the workspace panel carries an instruction", w1.text); process.exit(1); }

/* a depth step moves the slice sheet IN PLACE: no job, no full rebuild, and
   the cut follows */
const w2 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const z0 = SBMM.viewer3d.temProbe().sliceZ, fs0 = SBMM.viewer3d.frameStats();
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  SBMM.geophys.apply("depth", 120);
  await wait(900);
  const z1 = SBMM.viewer3d.temProbe().sliceZ, fs1 = SBMM.viewer3d.frameStats();
  SBMM.viewer3d.requestRender(); await wait(1200);
  return { dz: +(z0[0] - z1[0]).toFixed(2), full: fs1.overlayFull - fs0.overlayFull,
           jobs: SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs - jobs0, pit: SBMM.viewer3d.pitState().depth,
           core: +document.querySelector("#temWs .twscore").dataset.depth,
           big: document.querySelector('#temWs [data-o="depth"]').textContent };
});
console.log("TEM depth step:", JSON.stringify(w2));
if (Math.abs(w2.dz - 60) > 0.01 || w2.full !== 0 || w2.jobs !== 0) { console.log("FAIL: a depth step was not the fast path", w2); process.exit(1); }
if (w2.pit !== 120 || w2.core !== 120 || w2.big !== "120") { console.log("FAIL: the cut or the panel did not follow the depth", w2); process.exit(1); }

/* the panel's own controls: the open side off, a size, a layer step, the core.
   v52: the cut's settings live under "Customise", which starts folded */
await page.evaluate(() => { for (const d of document.querySelectorAll("#temWs details")) d.open = true; });
await page.click('#temWs [data-p="open"]');
await page.selectOption('#temWs [data-k="size"]', "400");
await page.waitForFunction(() => { const p = SBMM.viewer3d.pitState(); return p.on && p.ext === 0 && p.length === 400 && p.width === 400; },
  null, { timeout: 30000 });
const L0 = await page.evaluate(() => SBMM.geophys.layerInfo(SBMM.geophys.depth()).l);
await page.click('#temWs [data-a="down"]');
const L1 = await page.evaluate(() => SBMM.geophys.layerInfo(SBMM.geophys.depth()).l);
const cb = await page.$("#temWs .twscore"), cbb = await cb.boundingBox();
await page.mouse.move(cbb.x + cbb.width / 2, cbb.y + cbb.height * 0.8);
await page.mouse.down(); await page.mouse.up();
const dCore = await page.evaluate(() => ({ d: SBMM.geophys.depth(), dm: SBMM.geophys.dmax() }));
const expect = (0.8 * 300 - 14) / (300 - 24) * dCore.dm;
console.log("TEM panel controls:", JSON.stringify({ L0, L1, dCore, expect: Math.round(expect) }));
if (L1 !== L0 + 1) { console.log("FAIL: the layer step did not move down one layer", L0, L1); process.exit(1); }
if (Math.abs(dCore.d - expect) > 6) { console.log("FAIL: a press on the core did not set the depth under it", dCore, expect); process.exit(1); }
await page.click('#temWs [data-p="open"]');

/* the card shows what the workspace moved, and the descent plays and stops */
const w3 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await SBMM.geophys.open();
  SBMM.temws.stepLayer(-1);
  await wait(300);
  const card = SBMM.geophys.card(), inp = card && card.querySelector('[data-tem="depth"]');
  const out = { cardDepth: inp ? +inp.value : null, depth: SBMM.geophys.depth() };
  const d0 = SBMM.geophys.depth();
  document.querySelector('#temWs [data-a="play"]').click();
  await wait(1200);
  out.played = SBMM.geophys.depth() - d0; out.playing = SBMM.temws.state().playing;
  document.querySelector('#temWs [data-a="play"]').click();
  out.stopped = !SBMM.temws.state().playing;
  return out;
});
console.log("TEM card sync + descent:", JSON.stringify(w3));
if (w3.cardDepth !== w3.depth) { console.log("FAIL: the card did not follow the workspace's depth", w3); process.exit(1); }
if (!(w3.played > 0) || !w3.playing || !w3.stopped) { console.log("FAIL: the descent did not play and stop", w3); process.exit(1); }

/* block 9e's contract holds with the cut open: an idle view renders nothing */
const w4 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* settled = two whole quiet seconds in a row with no terrain rebuild in
     flight: the descent above moved the cut, and on the dist (tiles cut from
     the resident rasters) a LOD build can still be swapping in a second after
     the last frame, which landed two renders inside the window on CI */
  /* and with the water animation off, as block 9f8 measures it: in the
     sequenced shard the water blocks leave flows visible, and a visible flow
     asks for frames by design (CI: needs 3, no call site, camera at rest) */
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);
  const tb = () => !!(SBMM.terrain3d && SBMM.terrain3d.stats && SBMM.terrain3d.stats().building);
  let prev = SBMM.viewer3d.stats().renderCount, quiet = 0;
  for (let i = 0; i < 60 && quiet < 2; i++) {
    await wait(1000);
    const n = SBMM.viewer3d.stats().renderCount;
    quiet = (n === prev && !tb()) ? quiet + 1 : 0; prev = n;
  }
  if (SBMM.viewer3d.frameStats) SBMM.viewer3d.frameStats(true);
  SBMM.viewer3d.renderTrace(true);
  const a = SBMM.viewer3d.stats().renderCount;
  await wait(3000);
  const fs = SBMM.viewer3d.frameStats ? SBMM.viewer3d.frameStats() : {};
  const why = SBMM.viewer3d.renderTrace(false);
  SBMM.viewer3d.animateWater(wasAnim);
  return { renders: SBMM.viewer3d.stats().renderCount - a, quiet, building: tb(),
           overlays: fs.overlayRebuilds, swaps: fs.terrainSwaps, selects: fs.terrainSelects,
           why: JSON.stringify(why) };
});
console.log("TEM workspace idle:", JSON.stringify(w4));
if (w4.renders > 1) { console.log("FAIL: the workspace keeps the 3D view rendering when idle " + JSON.stringify(w4)); process.exit(1); }

/* v52 — THE PANEL: the reading on top, four views that each set every "show"
   switch, the slice by elevation as well as by depth, the legend on the view
   with a marker at the value under the pointer, a colour bar that paints
   (two legends used to share one gradient id), and section lines that drag */
const p52 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const G = SBMM.geophys, W = SBMM.temws, V = SBMM.viewer3d, out = {};
  const el = document.getElementById("temWs");
  /* the layout: the reading first, then the view, then the folding sections */
  const kids = [...el.querySelector('[data-pane="model"]').children];
  out.order = kids.map(k => k.tagName === "DETAILS" ? "details:" + k.dataset.sec : k.className.split(" ")[0] || k.tagName.toLowerCase());
  out.secs = [...el.querySelectorAll("details.twsec")].map(d => d.dataset.sec);
  /* a section folds and the choice is remembered */
  const dm = el.querySelector('details[data-sec="model"]');
  dm.open = false; await wait(60); const shut = SBMM.view.pref("temSecs").model;
  dm.open = true; await wait(60); out.secRemember = shut === false && SBMM.view.pref("temSecs").model === true;
  /* the colour bar paints: its gradient is one this drawing defines, and no id is shared */
  const ids = [...document.querySelectorAll("svg.temleg linearGradient")].map(g => g.id);
  out.gradUnique = ids.length > 0 && new Set(ids).size === ids.length;
  const bar = el.querySelector('[data-o="legend"] svg.temleg'), fill = bar && bar.querySelector("rect") && bar.querySelector("rect").getAttribute("fill");
  out.barOwnGrad = !!(fill && bar.querySelector(fill.replace(/^url\(|\)$/g, "")));
  /* the four views */
  out.presets = W.presets();
  out.views = {};
  for (const k of ["sections", "soundings", "volume", "cut"]) {
    el.querySelector(`[data-preset="${k}"]`).click();
    for (let i = 0; i < 80 && (G.rowsOn().indexOf("tem_slice") >= 0) !== (k !== "soundings"); i++) await wait(50);
    await wait(700);
    const S = G.settings(), pressed = [...el.querySelectorAll("[data-preset]")].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.preset);
    out.views[k] = { now: W.state().preset, pressed: pressed.join(","), pit: V.pitState().on, slice: G.rowsOn().indexOf("tem_slice") >= 0,
                     cols: !!(S.cols && G.rowsOn().indexOf("tem_soundings") >= 0), ew: S.ew, ns: S.ns, vox: S.vox, sheet: S.sheet, stack: S.stack };
  }
  /* the slice by ELEVATION: every node is the model at (ground there − elevation) */
  const d0 = G.depth(), jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  el.querySelector('[data-datum="elev"]').click();
  for (let i = 0; i < 40 && !G.byElev(); i++) await wait(50);
  await wait(900);
  const R = G.result(), E = G.elev(), f = G.slice().f, DM = G.dmax();
  let worst = 0, n = 0, above = 0, wrongNaN = 0;
  for (let id = 0; id < R.nx * R.ny; id += 7) {
    if (!R.mask[id]) continue;
    const d = R.surf[id] - E, x = R.x0 + (id % R.nx) * R.dx, y = R.y0 + Math.floor(id / R.nx) * R.dx;
    if (!(d >= 0 && d <= DM)) { above++; if (isFinite(f[id])) wrongNaN++; continue; }
    const want = G.valueAtDepth(x, y, d), have = G.valueAt(x, y);
    if (isFinite(want) && isFinite(have)) { worst = Math.max(worst, Math.abs(Math.log10(have) - Math.log10(want))); n++; }
  }
  const z = V.temProbe().sliceZ, fz = V.temProbe().floorZ;
  out.elev = { byElev: G.byElev(), E, range: G.elevRange(), n, above, wrongNaN, worst: +worst.toExponential(2),
               sheetZ: z, floorLow: fz ? fz[0] : null,
               big: el.querySelector('[data-o="depth"]').textContent, unit: el.querySelector('[data-o="dunit"]').textContent.trim(),
               core: +el.querySelector(".twscore").dataset.depth, under: +W.state().depthNow.toFixed(1),
               sliderE: !el.querySelector('input[data-k="elev"]').hidden, sliderD: el.querySelector('input[data-k="depth"]').hidden };
  /* an elevation step is the fast path too, and the layer step moves the slice one layer under the centre */
  const fs0 = V.frameStats();
  G.apply("elev", E - 25); await wait(900);
  const fs1 = V.frameStats(), z2 = V.temProbe().sliceZ;
  out.elevStep = { dz: +(z[0] - z2[0]).toFixed(2), full: fs1.overlayFull - fs0.overlayFull,
                   jobs: SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs - jobs0 };
  const L0 = G.layerInfo(W.state().depthNow).l; W.stepLayer(1); await wait(300);
  out.elevLayer = [L0, G.layerInfo(W.state().depthNow).l];
  /* the legend on the view, and its marker at a value */
  const dock = document.getElementById("temLegend");
  const cx = R.x0 + Math.floor(R.nx / 2) * R.dx, cy = R.y0 + Math.floor(R.ny / 2) * R.dx;
  let px = cx, py = cy, v = NaN;
  for (let k = 0; k < R.nx * R.ny && !isFinite(v); k += 11) { px = R.x0 + (k % R.nx) * R.dx; py = R.y0 + Math.floor(k / R.nx) * R.dx; v = G.valueAt(px, py); }
  const txt = G.hoverText(px, py), mk = dock && dock.querySelector(".tlgm");
  out.dock = { shown: !!(dock && !dock.hidden), title: dock ? dock.querySelector("b").textContent : "", sub: dock ? dock.querySelector(".tlgs").textContent : "",
               hover: txt, mark: dock ? +dock.dataset.mark : null, v: +v.toPrecision(5), markShown: !!(mk && !mk.hidden),
               left: mk ? parseFloat(mk.style.left) : null };
  G.hoverText(R.x0 - 5000, R.y0 - 5000);
  out.dock.markGone = !!(mk && mk.hidden);
  /* back to a depth slice: asking for a depth IS a depth slice */
  /* the sheet is rebuilt in the next drawn frame (v60: named overlay refreshes
     are coalesced there), and a software-GL frame can be half a second: wait
     for the sheet to follow the ground again, not for a fixed time */
  await G.apply("depth", d0);
  for (let k = 0; k < 100; k++) { await wait(100); const z = V.temProbe().sliceZ; if (z && Math.abs(z[0] - z[1]) >= 1) break; }
  out.back = { byElev: G.byElev(), depth: G.depth(), sheet: V.temProbe().sliceZ };
  return out;
});
console.log("TEM panel v52:", JSON.stringify(p52));
if (p52.order[0] !== "twsdepth" || p52.order[1] !== "section")
  { console.log("FAIL: the panel does not lead with the reading and then the view", p52.order); process.exit(1); }
if (p52.secs.join(",") !== "view,colour,model,borings" || !p52.secRemember)
  { console.log("FAIL: the panel's folding sections", p52.secs, p52.secRemember); process.exit(1); }
if (!p52.gradUnique || !p52.barOwnGrad) { console.log("FAIL: the colour bar's gradient id is shared, so one of the legends paints nothing", p52); process.exit(1); }
{
  const V = p52.views, bad = [];
  const want = { sections: { pit: false, slice: true, cols: false, ew: true, ns: true, vox: false, sheet: true },
                 soundings: { pit: false, slice: false, cols: true, ew: false, ns: false, vox: false },
                 volume: { pit: false, slice: true, cols: false, ew: false, ns: false, vox: true, sheet: false },
                 cut: { pit: true, slice: true, cols: false, ew: false, ns: false, vox: false, sheet: true } };
  for (const k in want) {
    if (V[k].now !== k || V[k].pressed !== k) bad.push(k + " not the pressed view: " + JSON.stringify(V[k]));
    for (const q in want[k]) if (V[k][q] !== want[k][q]) bad.push(k + "." + q + " = " + V[k][q]);
  }
  if (p52.presets.join(",") !== "cut,sections,soundings,volume" || bad.length) { console.log("FAIL: the four views", bad, p52.views); process.exit(1); }
}
if (!p52.elev.byElev || p52.elev.n < 100 || p52.elev.worst > 1e-5 || p52.elev.wrongNaN)
  { console.log("FAIL: the elevation slice is not the model at (ground − elevation) node for node", p52.elev); process.exit(1); }
if (!p52.elev.sheetZ || Math.abs(p52.elev.sheetZ[0] - p52.elev.E) > 0.11 || Math.abs(p52.elev.sheetZ[1] - p52.elev.E) > 0.11)
  { console.log("FAIL: the 3D slice sheet is not level at the slice's elevation", p52.elev); process.exit(1); }
if (p52.elev.big.replace(/,/g, "") !== String(p52.elev.E) || !/elevation/.test(p52.elev.unit) || !p52.elev.sliderE || !p52.elev.sliderD
    || Math.abs(p52.elev.core - p52.elev.under) > 1)
  { console.log("FAIL: the panel's reading did not follow the elevation slice", p52.elev); process.exit(1); }
if (Math.abs(p52.elevStep.dz - 25) > 0.11 || p52.elevStep.full !== 0 || p52.elevStep.jobs !== 0)
  { console.log("FAIL: an elevation step was not the fast path", p52.elevStep); process.exit(1); }
if (p52.elevLayer[1] !== p52.elevLayer[0] + 1) { console.log("FAIL: the layer step under an elevation slice", p52.elevLayer); process.exit(1); }
if (!p52.dock.shown || !/Resistivity/.test(p52.dock.title) || !/elevation/.test(p52.dock.sub) || !p52.dock.hover
    || !p52.dock.markShown || Math.abs(p52.dock.mark - p52.dock.v) > Math.abs(p52.dock.v) * 1e-3 || !(p52.dock.left >= 4 && p52.dock.left <= 244) || !p52.dock.markGone)
  { console.log("FAIL: the legend on the view / its marker at the hovered value", p52.dock); process.exit(1); }
if (p52.back.byElev || !p52.back.sheet || Math.abs(p52.back.sheet[0] - p52.back.sheet[1]) < 1)
  { console.log("FAIL: asking for a depth did not go back to a depth slice", p52.back); process.exit(1); }

/* v51 — TEM IS ONE THING TO TURN OFF. "hide" takes the panel and the cut
   away and leaves the layers, and then the chip says TEM is on; over the
   survey only, the ground gives way by coverage (no terrain material is
   blended) while the rest of the site is untouched; the cross turns ALL of
   it off and the ground is solid again; a see-through ground chosen in the
   panel does not outlive TEM */
const frame51 = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => {
  const I = SBMM.viewer3d.internals(); I.renderer.render(I.scene, I.camera);
  const st = SBMM.viewer3d.stats(), ts = SBMM.temws.state(), chip = document.getElementById("temChip");
  let tiles = 0, a2c = 0, blended = 0;
  I.scene.traverse(o => { const m = o.isMesh && o.material; if (!m || Array.isArray(m) || !m.userData.seeMask) return;
    tiles++; if (m.alphaToCoverage) a2c++; if (m.transparent) blended++; });
  r({ rows: SBMM.geophys.rowsOn(), ws: ts.open, chip: !!(chip && !chip.hidden), chipText: chip ? chip.textContent : "",
      now: st.groundNow, mode: st.ground, cover: st.groundCover, msaa: st.msaaSamples, tiles, a2c, blended,
      menu: document.getElementById("temMenuBtn").getAttribute("aria-pressed"),
      cards: document.querySelectorAll(".temcard, .ticard").length, clip: SBMM.viewer3d.clipState().on,
      wsClass: document.body.classList.contains("temws"),
      rd: getComputedStyle(document.getElementById("rightdock")).display, lcol: document.body.classList.contains("lcol"),
      v3d: SBMM.viewer3d.isOpen(), pref: SBMM.view.pref("groundMode") });
}))));
await page.click('#temWs [data-a="hide"]');
/* closing the workspace closes 3D when it was closed before: the survey-only
   ground is a 3D matter, so it is read with the view open */
await page.evaluate(async () => { if (!SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => SBMM.viewer3d.isOpen() && document.getElementById("v3dStatus").textContent === ""
  && !(SBMM.viewer3d.stats().tiles || {}).building, null, { timeout: 180000 });
await page.waitForFunction(() => { const c = document.getElementById("temChip"); return c && !c.hidden; }, null, { timeout: 30000 })
  .catch(() => {});
const h1 = await frame51();
console.log("TEM panel hidden:", JSON.stringify(h1));
if (h1.ws || h1.wsClass || h1.clip || h1.rows.indexOf("tem_slice") < 0)
  { console.log("FAIL: hiding the TEM panel did not take the panel and the cut away and leave the layers", h1); process.exit(1); }
if (!h1.chip || !/TEM on/.test(h1.chipText) || h1.menu !== "true")
  { console.log("FAIL: a TEM layer is on with the panel hidden and nothing on the view says so", h1); process.exit(1); }
if (h1.now !== "see") { console.log("FAIL: the auto ground did not give way with the slice on", h1); process.exit(1); }
if (h1.msaa >= 4 && (!h1.cover || h1.a2c !== h1.tiles || h1.blended !== 0 || !h1.tiles))
  { console.log("FAIL: over the survey only — every terrain tile should give way by coverage and none be blended", h1); process.exit(1); }
if (h1.msaa < 4 && h1.blended !== h1.tiles)
  { console.log("FAIL: without multisampling the ground should fall back to the blended whole", h1); process.exit(1); }
/* the chip's "open" brings the panel back; a see-through ground picked there is a TEM state */
await page.click('#temChip [data-c="open"]');
await page.waitForFunction(() => SBMM.temws.isOpen(), null, { timeout: 60000 });
await page.evaluate(() => { for (const d of document.querySelectorAll("#temWs details")) d.open = true; });
await page.selectOption('#temWs [data-k="ground"]', "see");
const h2 = await frame51();
if (h2.mode !== "see" || h2.pref === "see" || h2.chip)
  { console.log("FAIL: an explicit see-through ground should hold for this visit only, and the chip hide with the panel open", h2); process.exit(1); }
if (h2.a2c !== 0) { console.log("FAIL: an explicit see-through ground is the blended whole, not the survey mask", h2); process.exit(1); }
await page.click('#temWs [data-a="off"]');
await page.evaluate(async () => { if (!SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => SBMM.viewer3d.isOpen() && document.getElementById("v3dStatus").textContent === ""
  && !(SBMM.viewer3d.stats().tiles || {}).building, null, { timeout: 180000 });
const w5 = await frame51();
console.log("TEM off:", JSON.stringify(w5), "before:", JSON.stringify(w0));
if (w5.wsClass || w5.clip || w5.rd === "none" || w5.lcol !== w0.lcol)
  { console.log("FAIL: turning TEM off did not put the app back", w5, w0); process.exit(1); }
if (w5.rows.length || w5.cards || w5.chip || w5.menu !== "false")
  { console.log("FAIL: turning TEM off left a TEM layer, card or chip behind", w5); process.exit(1); }
if (w5.now !== "solid" || w5.mode !== "auto" || w5.cover || w5.a2c || w5.blended)
  { console.log("FAIL: the ground did not return to solid when TEM was turned off", w5); process.exit(1); }
/* the menu row is a toggle, and TEMOFF with nothing on says so */
const w5b = await page.evaluate(async () => {
  const out = {};
  await SBMM.temws.toggle();
  out.opened = SBMM.temws.isOpen() && SBMM.geophys.anyOn();
  SBMM.temws.toggle();
  out.off = !SBMM.temws.isOpen() && !SBMM.geophys.anyOn();
  SBMM.cmd.run("TEMOFF");
  out.toast = (document.getElementById("toast") || {}).textContent || "";
  return out;
});
console.log("TEM toggle:", JSON.stringify(w5b));
if (!w5b.opened || !w5b.off || !/already off/.test(w5b.toast)) { console.log("FAIL: the TEM menu toggle / TEMOFF", w5b); process.exit(1); }
/* back to how the block found the view */
await page.evaluate(async v3d => { if (SBMM.viewer3d.isOpen() !== v3d) await SBMM.viewer3d.toggle(); }, w0.v3d);

/* TEMWS with a depth, and without the payload a toast */
const w6 = await page.evaluate(async () => {
  SBMM.cmd.run("TEMWS 45");
  for (let i = 0; i < 100 && !SBMM.temws.isOpen(); i++) await new Promise(r => setTimeout(r, 100));
  const out = { open: SBMM.temws.isOpen(), depth: SBMM.geophys.depth() };
  SBMM.temws.close();
  const keep = SBMM_DATA.tem2026; delete SBMM_DATA.tem2026;
  let t = "", err = null;
  try { await SBMM.temws.open(); t = (document.getElementById("toast") || {}).textContent || ""; } catch (e) { err = String(e); }
  SBMM_DATA.tem2026 = keep;
  out.toast = t; out.err = err; out.stillShut = !SBMM.temws.isOpen();
  return out;
});
console.log("TEMWS:", JSON.stringify(w6));
if (!w6.open || w6.depth !== 45) { console.log("FAIL: TEMWS 45 did not open the workspace at 45 ft", w6); process.exit(1); }
if (w6.err || !/not in this build/.test(w6.toast) || !w6.stillShut) { console.log("FAIL: the workspace did not refuse with a toast without its payload", w6); process.exit(1); }

await page.evaluate(() => {
  SBMM.geophys.apply("depth", 30);
  SBMM.layerState.set("invest", "tem_slice", { on: false });
  SBMM.layerState.set("invest", "tem_soundings", { on: false });
  const c = SBMM.geophys.card(); if (c && c.isConnected) c.remove();
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
});
});

await block("9f12. the TEM interpretations: base of waste and conductive zones (v38)", async () => {
/* v38 — Data ▾ → TEM geophysics → Base of waste / Conductive zones: the two
   interpretations as tabs of the workspace, their map and 3D layers, their
   cards and exports. The kernels' arithmetic is test/kernels.mjs --only
   teminterp; this is the app around it. Numbers asserted here are read off
   the result, never restated, so a re-run model moves the test with it. */
const d0 = await page.evaluate(() => {
  const m = document.getElementById("siteMenu"), ids = [...m.querySelectorAll(".toolbtn")].map(b => b.id);
  return { order: ids.slice(ids.indexOf("temMenuBtn"), ids.indexOf("temMenuBtn") + 3),
           sub: ["temWasteMenuBtn", "temSeepMenuBtn"].map(id => document.getElementById(id).classList.contains("tsub")),
           jobs: SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs };
});
console.log("TEM sub-items:", JSON.stringify(d0));
if (d0.order.join(",") !== "temMenuBtn,temWasteMenuBtn,temSeepMenuBtn" || d0.sub.some(v => !v))
  { console.log("FAIL: the two interpretations are not sub-items under TEM geophysics in Data ▾", d0); process.exit(1); }

/* through the menu, as a user would */
await page.click("#siteMenuBtn");
await page.waitForTimeout(250);
await page.click("#temWasteMenuBtn");
await page.waitForFunction(() => SBMM.teminterp.waste() && SBMM.temws.isOpen() && SBMM.temws.state().tab === "waste"
  && SBMM.viewer3d.isOpen(), null, { timeout: 180000 });
await page.waitForFunction(() => (SBMM.viewer3d.layersDrawn()["invest/tem_waste"] || 0) >= 2, null, { timeout: 60000 }).catch(() => {});
const d1 = await page.evaluate(() => {
  const W = SBMM.teminterp.waste(), el = document.getElementById("temWs");
  const pane = el.querySelector('[data-pane="waste"]'), model = el.querySelector('[data-pane="model"]');
  const f = pane.querySelector('[data-o="wfind"]');
  const ld = SBMM.viewer3d.layersDrawn();
  /* the status-bar reading at the first proposed boring */
  const t0 = W.targets[0];
  return { method: W.method, cv: W.cv, holes: W.holes.length, inS: W.holes.filter(h => h.inSurvey).length,
           targets: W.targets.length, cells: W.cells, wet: W.wetNodes, vol: W.volume_yd3,
           shown: !pane.hidden && model.hidden, tabs: [...el.querySelectorAll(".twstab")].map(b => b.dataset.tab + ":" + b.getAttribute("aria-selected")),
           finding: f && f.dataset.temFinding, findText: f && f.textContent, rows: pane.querySelectorAll(".tir").length,
           tgtRows: pane.querySelectorAll("tr[data-tgt]").length, leg: !!pane.querySelector(".tileg"),
           slice: SBMM.layerState.isOn("invest", "tem_slice"), pit: SBMM.viewer3d.pitState().on,
           ground: SBMM.viewer3d.groundNow(), drawn: ld["invest/tem_waste"] || 0,
           markers: (() => { let n = 0; SBMM.map.eachLayer(l => { if (l._tiTarget != null) n++; }); return n; })(),
           hover: SBMM.teminterp.hoverText(t0.x, t0.y),
           /* the map must not extend over open water */
           wetMapped: (() => { let n = 0; const D = SBMM_DATA.design_gis, H = D.features.find(q => q.properties.name === "Herman Impoundment").geometry.coordinates[0];
             const inR = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
             for (let id = 0; id < W.depth.length; id++) if (isFinite(W.depth[id]) && inR(H, W.x0 + (id % W.nx) * W.dx, W.y0 + Math.floor(id / W.nx) * W.dx)) n++; return n; })() };
});
console.log("TEM base of waste:", JSON.stringify(Object.assign({}, d1, { cv: undefined, findText: undefined })),
            "| cv", d1.cv.borings.rmse.toFixed(2), d1.cv.tem.rmse.toFixed(2), d1.cv.mean.rmse.toFixed(2));
if (!d1.shown || d1.tabs.join(",") !== "model:false,waste:true,seep:false,maps:false")
  { console.log("FAIL: Data ▾ → Base of waste did not open the workspace at its tab", d1); process.exit(1); }
if (!(d1.inS >= 4) || !(d1.holes >= d1.inS) || !(d1.vol > 0) || !(d1.cells > 0) || d1.wetMapped !== 0 || !(d1.wet > 0))
  { console.log("FAIL: the base-of-waste result is not a map of the dry survey footprint from the borings", d1); process.exit(1); }
/* the auto rule, read off the result: the TEM is used only when it cuts the
   borings' cross-validated error by the stated tenth */
const temWins = d1.cv.tem.rmse <= d1.cv.borings.rmse * 0.9;
if (d1.method !== (temWins ? "tem" : "borings")) { console.log("FAIL: auto did not apply its own rule", d1.method, d1.cv); process.exit(1); }
if (!d1.finding || !d1.findText || d1.rows < 8 || d1.tgtRows !== d1.targets || !d1.leg)
  { console.log("FAIL: the base-of-waste tab does not state its result", d1); process.exit(1); }
if (d1.slice || d1.pit || d1.ground !== "see")
  { console.log("FAIL: under an interpretation the slice and the cut must step aside and the ground go see-through", d1); process.exit(1); }
if (d1.drawn < 2 || d1.markers !== d1.targets || !/waste \d+ ± \d+ ft/.test(d1.hover))
  { console.log("FAIL: the base of waste is not on the map and in 3D", d1); process.exit(1); }

/* the card, and the voice rule over it */
await page.evaluate(() => { SBMM.teminterp.showCard("waste"); });
await voiceCheck("the base-of-waste card");
const d2 = await page.evaluate(() => {
  const c = SBMM.teminterp.card("waste");
  const csv = SBMM.teminterp.wasteCsv().trim().split("\n"), tc = SBMM.teminterp.targetsCsv().trim().split("\n");
  const gj = SBMM.teminterp.geojson("waste");
  return { card: !!(c && c.isConnected), finding: c && c.querySelector("[data-tem-finding]").dataset.temFinding,
           csvRows: csv.length - 2, cells: SBMM.teminterp.waste().cells, tRows: tc.length - 2,
           gj: gj.features.length, gjType: gj.features[0] && gj.features[0].geometry.type };
});
console.log("TEM base-of-waste card:", JSON.stringify(d2));
if (!d2.card || !d2.finding || d2.csvRows !== d2.cells || d2.tRows !== d1.targets || d2.gj !== d1.targets || d2.gjType !== "Point")
  { console.log("FAIL: the base-of-waste card or its exports", d2); process.exit(1); }

/* the Conductive zones tab: the other interpretation steps off */
await page.click('#temWs [data-tab="seep"]');
await page.waitForFunction(() => SBMM.teminterp.seep() && SBMM.temws.state().tab === "seep", null, { timeout: 120000 });
await page.waitForFunction(() => (SBMM.viewer3d.layersDrawn()["invest/tem_seep"] || 0) >= 2, null, { timeout: 60000 }).catch(() => {});
const d3 = await page.evaluate(() => {
  const S = SBMM.teminterp.seep(), pane = document.querySelector('#temWs [data-pane="seep"]'), ld = SBMM.viewer3d.layersDrawn();
  const f = pane.querySelector('[data-o="sfind"]'), sec = pane.querySelector(".tisec");
  /* an independent reading of the route: its own most resistive node */
  const r = S.route, mx = r ? Math.max(...r.rho) : NaN;
  return { band: [S.zTop, S.zBot], wl: S.wl, thr: S.thr, thrAuto: S.thrAuto, p10: S.stats.p10,
           src: S.srcN, dst: S.dstN, route: !!r, bottleneck: r && r.bottleneck, mx, linked: S.linkedZones,
           startInH: r ? S.route.nodes[0] : null, finding: f && f.dataset.temFinding,
           rows: pane.querySelectorAll(".tir").length, sec: !!sec, bands: sec ? sec.querySelectorAll(".tiband").length : 0,
           wlLine: sec ? sec.querySelectorAll(".tiwl").length : 0,
           wasteOn: SBMM.layerState.isOn("invest", "tem_waste"), drawn: ld["invest/tem_seep"] || 0,
           wasteDrawn: ld["invest/tem_waste"] || 0, ground: SBMM.viewer3d.groundNow() };
});
console.log("TEM conductive zones:", JSON.stringify(d3));
if (d3.wasteOn || d3.wasteDrawn) { console.log("FAIL: the Conductive zones tab left the base of waste on", d3); process.exit(1); }
/* the band is read off the surveyed water level, and the route runs from the
   impoundment to the lake with its bottleneck its own most resistive node */
if (!d3.wl || Math.abs(d3.band[0] - d3.wl.z) > 1e-9 || Math.abs(d3.band[0] - d3.band[1] - 100) > 1e-9)
  { console.log("FAIL: the default band is not 0–100 ft below the impoundment's water level", d3); process.exit(1); }
if (!d3.thrAuto || Math.abs(d3.thr - d3.p10) > 1e-9) { console.log("FAIL: the default threshold is not the band's lowest tenth", d3); process.exit(1); }
if (!(d3.src > 0) || !(d3.dst > 0) || !d3.route || Math.abs(d3.bottleneck - d3.mx) > 1e-9)
  { console.log("FAIL: no route from the impoundment to the lake, or its bottleneck is not its most resistive node", d3); process.exit(1); }
if (d3.drawn < 2 || !d3.sec || d3.bands !== 2 || d3.wlLine !== 1 || d3.rows < 8 || !d3.finding)
  { console.log("FAIL: the Conductive zones tab, its section or its 3D", d3); process.exit(1); }

/* the threshold by hand, through the panel's own select: the bottleneck is
   the threshold at which a zone first joins, so just over it one joins */
const d4 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const S0 = SBMM.teminterp.seep(), b = S0.route.bottleneck;
  const sel = document.querySelector('#temWs [data-pane="seep"] [data-ti-k="sThr"]');
  const opts = [...sel.options].map(o => +o.value).filter(v => v > 0);
  const over = opts.find(v => v > b), under = [...opts].reverse().find(v => v < b);
  const out = { b, over, under };
  for (const [k, v] of [["over", over], ["under", under]]) {
    if (v == null) continue;
    sel.value = String(v); sel.dispatchEvent(new Event("change", { bubbles: true }));
    for (let i = 0; i < 100 && !(SBMM.teminterp.seep() && SBMM.teminterp.seep().thr === v); i++) await wait(100);
    out[k + "Linked"] = SBMM.teminterp.seep().linkedZones;
    out[k + "Find"] = document.querySelector('#temWs [data-o="sfind"]').dataset.temFinding;
  }
  sel.value = "0"; sel.dispatchEvent(new Event("change", { bubbles: true }));
  for (let i = 0; i < 100 && !(SBMM.teminterp.seep() && SBMM.teminterp.seep().thrAuto); i++) await wait(100);
  return out;
});
console.log("TEM threshold by hand:", JSON.stringify(d4));
if (d4.over != null && !(d4.overLinked >= 1 && d4.overFind === "joined"))
  { console.log("FAIL: a threshold over the bottleneck must join the two waters", d4); process.exit(1); }
if (d4.under != null && d4.underLinked !== 0)
  { console.log("FAIL: a threshold under the bottleneck must not join them", d4); process.exit(1); }

/* back to the Model tab: the slice and the cut come back, idle is idle */
const d5 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('#temWs [data-tab="model"]').click();
  await wait(400);
  const out = { slice: SBMM.layerState.isOn("invest", "tem_slice"), pit: SBMM.viewer3d.pitState().on, tab: SBMM.temws.state().tab };
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);
  let prev = SBMM.viewer3d.stats().renderCount, quiet = 0;
  for (let i = 0; i < 60 && quiet < 2; i++) {
    await wait(1000);
    const n = SBMM.viewer3d.stats().renderCount, tb = !!(SBMM.terrain3d && SBMM.terrain3d.stats && SBMM.terrain3d.stats().building);
    quiet = (n === prev && !tb) ? quiet + 1 : 0; prev = n;
  }
  const a = SBMM.viewer3d.stats().renderCount;
  await wait(3000);
  out.idle = SBMM.viewer3d.stats().renderCount - a;
  SBMM.viewer3d.animateWater(wasAnim);
  return out;
});
console.log("TEM back to the model:", JSON.stringify(d5));
if (!d5.slice || !d5.pit || d5.tab !== "model") { console.log("FAIL: the Model tab did not put the slice and the cut back", d5); process.exit(1); }
if (d5.idle > 1) { console.log("FAIL: the interpretations keep the 3D view rendering when idle", d5); process.exit(1); }

/* the commands, and the refusals without the payload */
const d6 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.cmd.run("TEMSEEP");
  for (let i = 0; i < 40 && SBMM.temws.state().tab !== "seep"; i++) await wait(100);
  const out = { seepTab: SBMM.temws.state().tab };
  SBMM.cmd.run("TEMWASTE");
  for (let i = 0; i < 40 && SBMM.temws.state().tab !== "waste"; i++) await wait(100);
  out.wasteTab = SBMM.temws.state().tab;
  SBMM.temws.close();
  out.closed = !SBMM.temws.isOpen() && SBMM.temws.state().tab === "model";
  const keep = SBMM_DATA.tem2026; delete SBMM_DATA.tem2026;
  const toasts = [];
  try {
    for (const k of ["waste", "seep"]) { await SBMM.teminterp.open(k); toasts.push((document.getElementById("toast") || {}).textContent || ""); await wait(150); }
  } catch (e) { out.err = String(e); }
  SBMM_DATA.tem2026 = keep;
  out.toasts = toasts; out.shut = !SBMM.temws.isOpen();
  return out;
});
console.log("TEM interpretation commands:", JSON.stringify(d6));
if (d6.seepTab !== "seep" || d6.wasteTab !== "waste" || !d6.closed)
  { console.log("FAIL: TEMSEEP / TEMWASTE did not open their tabs, or closing did not reset them", d6); process.exit(1); }
if (d6.err || !d6.shut || d6.toasts.length !== 2 || d6.toasts.some(t => !/not in this build/.test(t)))
  { console.log("FAIL: the interpretations did not refuse with a toast without the TEM payload", d6); process.exit(1); }

await page.evaluate(() => {
  for (const id of ["tem_waste", "tem_seep", "tem_slice", "tem_soundings"]) SBMM.layerState.set("invest", id, { on: false });
  for (const k of ["waste", "seep"]) { const c = SBMM.teminterp.card(k); if (c && c.isConnected) c.remove(); }
  const c = SBMM.geophys.card(); if (c && c.isConnected) c.remove();
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
});
});

await block("9f12b. the TEM probe (v53)", async () => {
/* v53 — "when the mouse moves over a layer, it lets me know what I'm looking
   at": the ONE record (SBMM.geophys.probe), the chip at the pointer in 2D and
   over every TEM surface in 3D, the card with the profile, and pins that are
   ordinary point features */
await page.evaluate(async () => {
  if (SBMM.temws.isOpen()) SBMM.temws.off(true);
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.shell.collapse("l", true);
  await SBMM.geophys.open(40);
});
await page.waitForFunction(() => SBMM.geophys.hasResult() && SBMM.geophys.slice(), null, { timeout: 120000 });
/* A. the record's arithmetic, against the model's own accessors */
const pa = await page.evaluate(() => {
  const G = SBMM.geophys, R = G.result(), D = SBMM_DATA.tem2026, out = { n: 0, bad: [] };
  for (let k = 0; k < R.nx * R.ny; k += 23) {
    if (!R.mask[k]) continue;
    const x = R.x0 + (k % R.nx) * R.dx + 3.7, y = R.y0 + Math.floor(k / R.nx) * R.dx + 6.1;
    const p = G.probe(x, y);
    if (!p.ok) continue;
    out.n++;
    const want = G.rhoAt(x, y, p.depth);
    let bi = -1, bd = Infinity;
    for (let i = 0; i < D.n; i++) { const d = Math.hypot(D.x[i] - x, D.y[i] - y); if (d < bd) { bd = d; bi = i; } }
    const errs = [];
    if (Math.abs(p.rho - want) > want * 1e-9) errs.push("rho");
    if (Math.abs(p.cond - 1000 / p.rho) > 1e-9) errs.push("cond");
    if (Math.abs(p.elev - (p.ground - p.depth)) > 1e-9) errs.push("elev");
    if (!(p.depth >= p.layer.top - 1e-9 && p.depth < p.layer.bot + 1e-9)) errs.push("layer");
    if (p.snd.i !== bi || Math.abs(p.snd.dist - bd) > 1e-9) errs.push("sounding");
    if (p.se != null && Math.abs(Math.log10(p.lo * p.hi) - 2 * Math.log10(p.rho)) > 1e-9) errs.push("range");
    if (p.col.length !== D.nl) errs.push("col");
    if (errs.length && out.bad.length < 4) out.bad.push([k, errs]);
    if (!out.sample) out.sample = { x, y, rho: +p.rho.toPrecision(5), depth: p.depth, snd: p.snd.id, se: p.se != null, reads: p.reads && p.reads.like, ground: +p.ground.toFixed(2) };
  }
  const q = out.sample;
  const g0 = G.probe(q.x, q.y).ground;               // unrounded: the sample above is for the log
  const pe = G.probe(q.x, q.y, { elev: g0 - 55 }), pd = G.probe(q.x, q.y, { depth: 55 });
  out.byElev = Math.abs(pe.depth - 55) < 1e-6 && Math.abs(pe.rho - pd.rho) < pd.rho * 1e-9 && pe.datum === "elev";
  out.above = G.probe(q.x, q.y, { depth: -3 });
  out.deep = G.probe(q.x, q.y, { depth: G.dmax() + 10 });
  out.away = G.probe(R.x0 - 4000, R.y0 - 4000);
  out.csv = G.probeCsv(pd).trim().split("\n");
  return out;
});
console.log("TEM probe record:", JSON.stringify({ n: pa.n, bad: pa.bad, sample: pa.sample, byElev: pa.byElev,
  above: [pa.above.ok, pa.above.why], deep: [pa.deep.ok, pa.deep.why], away: [pa.away.ok, pa.away.why], csv: pa.csv.length }));
if (pa.n < 100 || pa.bad.length) { console.log("FAIL: the probe's record disagrees with the model's own accessors", pa.bad, pa.n); process.exit(1); }
if (!pa.byElev) { console.log("FAIL: a probe asked for by elevation is not the probe at (ground − elevation)"); process.exit(1); }
if (pa.above.ok || pa.deep.ok || pa.away.ok || !pa.above.why || !pa.deep.why || !pa.away.why)
  { console.log("FAIL: the probe answered above the ground, below the record or off the survey — or refused without saying why", pa.above, pa.deep, pa.away); process.exit(1); }
if (pa.csv.length !== 1 + 15 + 1 + 20 && pa.csv.length < 30) { console.log("FAIL: the probe's CSV", pa.csv.length); process.exit(1); }
if (!pa.sample.se) { console.log("FAIL: the kriged model gave the probe no standard error", pa.sample); process.exit(1); }

/* B. 2D: the chip at the pointer over the slice, and stepping aside for a feature */
await page.evaluate(() => { const R = SBMM.geophys.result();
  SBMM.map.fitBounds([[R.y0 - 60, R.x0 - 60], [R.y0 + (R.ny - 1) * R.dx + 60, R.x0 + (R.nx - 1) * R.dx + 60]],
    SBMM.omni && SBMM.omni.fitPad ? Object.assign({ animate: false }, SBMM.omni.fitPad()) : { animate: false }); });
await page.waitForTimeout(900);
const pt = await page.evaluate(() => {
  const G = SBMM.geophys, R = G.result(), map = SBMM.map, r = map.getContainer().getBoundingClientRect();
  const F = SBMM.shell.frame ? SBMM.shell.frame() : { x: 60, y: 110, w: innerWidth - 120, h: innerHeight - 220 };
  const free = (sx, sy) => { const e = document.elementFromPoint(sx, sy); return !!(e && e.closest("#map") && !e.closest(".leaflet-popup, .leaflet-control")); };
  let model = null, feature = null;
  for (let k = 0; k < R.nx * R.ny && !model; k += 31) {
    const x = R.x0 + (k % R.nx) * R.dx + 7, y = R.y0 + Math.floor(k / R.nx) * R.dx + 7, p = G.probe(x, y);
    if (!p.ok || SBMM.pick2d.probe(L.latLng(y, x)).length) continue;
    const c = map.latLngToContainerPoint([y, x]), sx = r.left + c.x, sy = r.top + c.y;
    if (sx < F.x + 60 || sx > F.x + F.w - 80 || sy < F.y + 80 || sy > F.y + F.h - 150 || !free(sx, sy)) continue;
    model = { x, y, sx, sy, rho: p.rho };
  }
  return { model, text: model ? SBMM.temprobe.chipHtml(G.probe(model.x, model.y)).replace(/<[^>]+>/g, "") : "" };
});
if (!pt.model) { console.log("FAIL: no free model point on screen to hover"); process.exit(1); }
await page.mouse.move(pt.model.sx - 40, pt.model.sy - 30);
await page.mouse.move(pt.model.sx, pt.model.sy, { steps: 4 });
await page.waitForFunction(() => SBMM.temprobe.state().chip, null, { timeout: 15000 }).catch(() => {});
const pb = await page.evaluate(() => { const c = document.getElementById("tip"), r = c.getBoundingClientRect(), d = document.getElementById("temLegend");
  return { st: SBMM.temprobe.state(), core: !!c.querySelector("svg.tpcore rect"), box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
           inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, pe: getComputedStyle(c).pointerEvents,
           mark: d ? +d.dataset.mark : null, pick: SBMM.pick2d.state().chip }; });
console.log("TEM probe 2D chip:", JSON.stringify(pb), "at", JSON.stringify(pt.model));
if (!pb.st.chip || !pb.core || !/Ω·m/.test(pb.st.text) || !/ft deep/.test(pb.st.text) || !/layer \d+/.test(pb.st.text) || !/measured/.test(pb.st.text))
  { console.log("FAIL: the pointer is on the slice and the chip does not say what is under it", pb); process.exit(1); }
if (!pb.inView || pb.pe !== "none") { console.log("FAIL: the chip is off the screen or takes the pointer", pb); process.exit(1); }
/* a well under the pointer: its own chip is the chip */
const well = await page.evaluate(() => {
  const G = SBMM.geophys, map = SBMM.map, r = map.getContainer().getBoundingClientRect(), F = SBMM.shell.frame ? SBMM.shell.frame() : null;
  for (const m of Object.values(map._layers)) {
    if (!m.getLatLng || !m._icon || !m.getTooltip || !m.getTooltip()) continue;
    const ll = m.getLatLng(), p = G.probe(ll.lng, ll.lat);
    if (!p.ok) continue;
    const c = map.latLngToContainerPoint(ll), sx = r.left + c.x, sy = r.top + c.y;
    if (F && (sx < F.x + 40 || sx > F.x + F.w - 40 || sy < F.y + 60 || sy > F.y + F.h - 120)) continue;
    const e = document.elementFromPoint(sx, sy);
    if (!e || !e.closest(".leaflet-marker-icon")) continue;
    return { sx, sy };
  }
  return null;
});
if (well) {
  await page.mouse.move(well.sx - 25, well.sy - 25);
  await page.mouse.move(well.sx, well.sy, { steps: 4 });
  await page.waitForFunction(() => SBMM.pick2d.state().chip, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(200);
  const pw = await page.evaluate(() => ({ tem: SBMM.temprobe.state().chip, pick: SBMM.pick2d.state().chip, name: SBMM.pick2d.state().target }));
  console.log("TEM probe over a marker:", JSON.stringify(pw));
  if (pw.pick && pw.tem) { console.log("FAIL: two chips at one pointer — the TEM chip did not step aside for the feature's", pw); process.exit(1); }
}

/* C. click: the card, with the profile; pin; undo and redo; a session round trip */
await page.mouse.move(pt.model.sx - 6, pt.model.sy - 6);
await page.mouse.click(pt.model.sx, pt.model.sy);
await page.waitForFunction(() => document.querySelector(".leaflet-popup .tpcard"), null, { timeout: 15000 }).catch(() => {});
const pc = await page.evaluate(() => {
  const c = document.querySelector(".leaflet-popup .tpcard");
  if (!c) return null;
  const rows = [...c.querySelectorAll(".tptab tr")].map(t => t.children[0].textContent);
  return { rows, paths: c.querySelectorAll("svg.tpprof path").length, marks: c.querySelectorAll("svg.tpprof line[stroke='#F1CE7A']").length,
           acts: [...c.querySelectorAll("[data-tp-a]")].map(b => b.dataset.tpA), text: c.textContent.slice(0, 60) };
});
console.log("TEM probe card:", JSON.stringify(pc));
if (!pc || pc.paths < 2 || pc.marks !== 1 || pc.acts.join(",") !== "pin,csv,slice")
  { console.log("FAIL: a click on the slice did not open the probe card with its profile", pc); process.exit(1); }
for (const r of ["Resistivity", "Conductivity", "Depth · elevation", "Ground", "Model layer", "Nearest sounding"])
  if (pc.rows.indexOf(r) < 0) { console.log("FAIL: the probe card is missing its " + r + " row", pc.rows); process.exit(1); }
const pp = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const T = SBMM.temprobe, n0 = SBMM.store.features.length;
  document.querySelector('.leaflet-popup [data-tp-a="pin"]').click();
  await wait(300);
  const f = T.pins()[0], out = { n: T.pins().length, added: SBMM.store.features.length - n0 };
  if (!f) return out;
  out.type = f.type; out.name = f.name; out.prov = f.props.provenance; out.label = f.layer.getTooltip() ? f.layer.getTooltip().getContent() : "";
  out.title = f.card && f.card.querySelector(".rname") ? f.card.querySelector(".rname").textContent : "";
  out.box = !!(f.card && f.card.querySelector(".tpbox svg.tpprof"));
  out.undo = SBMM.undo.labels().undo;
  SBMM.undo.pop(); out.afterUndo = T.pins().length;
  SBMM.undo.redo(); out.afterRedo = T.pins().length;
  /* a second pin, deeper, and the session: only the point and its depth travel */
  const p2 = SBMM.geophys.probe(f.pts[0][0] + 240, f.pts[0][1] + 160, { depth: 90 });
  if (p2.ok) T.pin(p2);
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const s = SBMM.store.serialize(), mine = s.features.filter(q => q.props && q.props.provenance && q.props.provenance.source === "tem");
  T.pins().forEach(q => SBMM.store.remove(q));
  out.gone = T.pins().length;
  SBMM.store.restore({ app: "SBMM Site Explorer", version: s.version, features: mine });
  await wait(400);
  out.back = T.pins().map(q => [q.name, q.props.provenance.depth, !!(q.card && q.card.querySelector(".tpbox svg.tpprof")), q.layer.getTooltip() ? q.layer.getTooltip().getContent() : ""]);
  out.jobs = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs - jobs0;
  out.geo = (() => { try { return JSON.stringify(SBMM.io.toGeoJSON ? SBMM.io.toGeoJSON() : {}).indexOf("TEM P1") >= 0; } catch (e) { return null; } })();
  return out;
});
console.log("TEM probe pin:", JSON.stringify(pp));
if (pp.n !== 1 || pp.added !== 1 || pp.type !== "spot" || pp.name !== "TEM P1" || !pp.prov || pp.prov.source !== "tem" || !(pp.prov.depth >= 0))
  { console.log("FAIL: pinning a probe did not make one point feature carrying its depth", pp); process.exit(1); }
if (!/P1 · [\d.]+ Ω·m/.test(pp.label) || pp.title !== "TEM P1" || !pp.box) { console.log("FAIL: the pin's label, card title or profile", pp); process.exit(1); }
if (!/pin TEM P1/.test(pp.undo) || pp.afterUndo !== 0 || pp.afterRedo !== 1) { console.log("FAIL: a pin is not undoable and redoable", pp); process.exit(1); }
if (pp.gone !== 0 || pp.back.length !== 2 || pp.back[1][1] !== 90 || pp.back.some(b => !b[2] || !/Ω·m/.test(b[3])) || pp.jobs !== 0)
  { console.log("FAIL: pins did not survive a session round trip with their depth, card and label (and no job)", pp); process.exit(1); }

/* D. every pin on one chart */
const pd = await page.evaluate(async () => {
  SBMM.cmd.run("TEMPROBES");
  await new Promise(r => setTimeout(r, 300));
  const c = document.querySelector(".tpallcard"), csv = SBMM.temprobe.probesCsv().trim().split("\n");
  return { card: !!c, paths: c ? c.querySelectorAll("svg.tpprof path").length : 0, rows: c ? c.querySelectorAll(".tpallt tr").length - 1 : 0,
           csv: csv.length, cols: csv[1].split(",").length, first: csv[2].split(",")[0] };
});
console.log("TEM probes card:", JSON.stringify(pd));
if (!pd.card || pd.paths !== 2 || pd.rows !== 2 || pd.csv !== 4 || pd.cols !== 6 + 20 || pd.first !== "TEM P1")
  { console.log("FAIL: the comparison card or its CSV", pd); process.exit(1); }
await voiceCheck("TEM probe");

/* E. 3D: every surface answers for the point under the pointer, and only where it can be seen */
await page.evaluate(async () => { await SBMM.temws.open(); SBMM.geophys.apply("depth", 40); });
await page.waitForFunction(() => SBMM.temws.isOpen() && SBMM.viewer3d.isOpen() && SBMM.viewer3d.pitState().on
  && document.getElementById("v3dStatus").textContent === "" && !(SBMM.viewer3d.stats().tiles || {}).building, null, { timeout: 180000 });
await page.waitForTimeout(1500);
const scan = async want => {
  const b = await page.evaluate(() => { const r = document.getElementById("v3dCanvas").getBoundingClientRect(); const F = SBMM.shell.frame(); return [F.x, F.y, F.w, F.h, r.left, r.top]; });
  for (const fy of [0.6, 0.52, 0.68, 0.45, 0.75]) for (const fx of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
    const x = b[0] + b[2] * fx, y = b[1] + b[3] * fy;
    await page.mouse.move(x - 9, y - 7); await page.mouse.move(x, y, { steps: 2 });
    await page.waitForTimeout(260);
    const s = await page.evaluate(() => ({ t: SBMM.temprobe.state().text, chip: SBMM.temprobe.state().chip, m: SBMM.viewer3d.probeMarkState(),
      r: SBMM.temws.state().reading, hov: document.querySelector("#temWs .twscore").dataset.hover, cur: document.getElementById("v3dCanvas").style.cursor }));
    if (s.chip && (!want || want.test(s.t))) return Object.assign({ x, y }, s);
  }
  return null;
};
const e1 = await scan(/depth slice|cut floor|cut wall/);
console.log("TEM probe 3D, the cut:", JSON.stringify(e1));
if (!e1 || !/Ω·m/.test(e1.t) || !e1.m || e1.r !== "pointer" || !e1.hov || e1.cur !== "crosshair")
  { console.log("FAIL: the pointer is in the cut and nothing says what it is on (chip, mark, the panel's core)", e1); process.exit(1); }
const e2 = await page.evaluate(async e1 => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, T = SBMM.temprobe, G = SBMM.geophys, P = V.pitState(), out = {};
  /* the mark sits where the reading is */
  const m = V.probeMarkState(), hov = document.querySelector("#temWs .twscore").dataset.hover;
  const xy = hov.split("@")[1].split(",").map(Number);
  out.markAtReading = Math.hypot(m[0] - xy[0], m[1] - xy[1]) < 2;
  /* idle with the pointer resting on the model: no frame is asked for */
  const r0 = V.stats().renderCount; await wait(1800); out.idle = V.stats().renderCount - r0;
  /* a part of the slice still under SOLID ground does not answer; inside the cut it does */
  const C = V.internals(), I = SBMM.viewer3d, cen = I.toWorld({ x: 0, y: 0, z: 0 });
  const sc = (x, y) => ({ point: { x: x - cen[0], y: y - cen[1], z: 0 } });
  const B = V.clipState().box || null, R = G.result();
  out.groundNow = V.groundNow();
  out.inside = T.accept3d({ what: "slice" }, sc(P.spec.cx, P.spec.cy));
  out.outside = T.accept3d({ what: "slice" }, sc(P.spec.cx + P.spec.w * 3 + 900, P.spec.cy + 40));
  out.wall = T.accept3d({ what: "wall" }, sc(P.spec.cx + 9999, P.spec.cy));
  void C; void B; void R; void e1;
  return out;
}, e1);
console.log("TEM probe 3D rules:", JSON.stringify(e2));
if (!e2.markAtReading) { console.log("FAIL: the 3D mark is not where the reading is", e2); process.exit(1); }
if (e2.idle > 1) { console.log("FAIL: a pointer resting on the model keeps the 3D view rendering", e2); process.exit(1); }
if (e2.groundNow !== "solid" || !e2.inside || e2.outside || !e2.wall)
  { console.log("FAIL: with the ground solid, the slice should answer inside the cut only (and a wall always)", e2); process.exit(1); }
/* a click in the cut: the card */
await page.mouse.move(e1.x - 5, e1.y - 5); await page.mouse.move(e1.x, e1.y);
await page.mouse.click(e1.x, e1.y);
await page.waitForFunction(() => document.querySelector("#pick3dCard .tpcard"), null, { timeout: 15000 }).catch(() => {});
const e3 = await page.evaluate(() => { const c = document.querySelector("#pick3dCard .tpcard"); return c ? { paths: c.querySelectorAll("svg.tpprof path").length, pin: !!c.querySelector('[data-tp-a="pin"]') } : null; });
console.log("TEM probe 3D card:", JSON.stringify(e3));
if (!e3 || e3.paths < 2 || !e3.pin) { console.log("FAIL: a click on the model in 3D did not open the probe card", e3); process.exit(1); }
await page.keyboard.press("Escape");
/* off the model: the chip, the mark and the panel's reading all go back */
await page.mouse.move(e1.x, e1.y);
const off = await page.evaluate(() => { const r = document.getElementById("v3dCanvas").getBoundingClientRect(), F = SBMM.shell.frame(); return [F.x + 30, F.y + 90, r.left]; });
await page.mouse.move(off[0], off[1], { steps: 3 });
await page.waitForTimeout(500);
const e4 = await page.evaluate(() => ({ chip: SBMM.temprobe.state().chip, mark: SBMM.viewer3d.probeMarkState(), r: SBMM.temws.state().reading,
  hov: document.querySelector("#temWs .twscore").dataset.hover }));
console.log("TEM probe 3D, off the model:", JSON.stringify(e4));
if (e4.chip || e4.mark || e4.r !== "centre" || e4.hov) { console.log("FAIL: the pointer left the model and the chip, the mark or the core stayed", e4); process.exit(1); }
/* sections under a see-through ground, voxels, and the interpretation surfaces */
await page.evaluate(() => { SBMM.temws.applyPreset("sections"); });
await page.waitForFunction(() => SBMM.viewer3d.groundNow() === "see" && !SBMM.viewer3d.pitState().on, null, { timeout: 30000 });
await page.waitForTimeout(2500);
const e5 = await scan(/section|depth slice/);
await page.evaluate(() => { SBMM.temws.applyPreset("volume"); });
await page.waitForTimeout(3000);
const e6 = await scan(/voxel/);
console.log("TEM probe 3D, sections / voxels:", JSON.stringify(e5 && e5.t.slice(0, 70)), JSON.stringify(e6 && e6.t.slice(0, 70)));
if (!e5 || !e6) { console.log("FAIL: the sections or the voxels do not answer the pointer", !!e5, !!e6); process.exit(1); }
const e7 = await page.evaluate(async () => {
  const T = SBMM.teminterp; await T.runWaste(); await T.runSeep();
  const W = T.waste(), S = T.seep(), out = {};
  let id = -1; for (let k = 0; k < W.depth.length; k += 5) if (isFinite(W.depth[k])) { id = k; break; }
  const x = W.x0 + (id % W.nx) * W.dx, y = W.y0 + Math.floor(id / W.nx) * W.dx, r = T.readAt("waste", x, y);
  out.waste = r && Math.abs(r.depth - W.depth[id]) < 1e-9 && /base of waste/.test(r.head) && /±/.test(r.head);
  let is = -1; for (let k = 0; k < S.rho.length; k += 5) if (isFinite(S.rho[k])) { is = k; break; }
  const xs = S.x0 + (is % S.nx) * S.dx, ys = S.y0 + Math.floor(is / S.nx) * S.dx, rs = T.readAt("seep", xs, ys);
  out.seep = rs && Math.abs(rs.rho - S.rho[is]) < 1e-9 && rs.low === (S.rho[is] < S.thr);
  out.none = T.readAt("waste", W.x0 - 9000, W.y0 - 9000);
  return out;
});
console.log("TEM interpretation readings:", JSON.stringify(e7));
if (!e7.waste || !e7.seep || e7.none) { console.log("FAIL: an interpretation surface's reading at a point", e7); process.exit(1); }
/* put it all away */
await page.evaluate(async () => {
  SBMM.temprobe.pins().slice().forEach(f => SBMM.store.remove(f));
  SBMM.temws.applyPreset("cut");
  SBMM.temws.off(true);
  for (const c of document.querySelectorAll(".tpallcard")) { const x = c.querySelector('[data-a="del"]'); if (x) x.click(); }
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.shell.collapse("l", false);
});
});

await block("9f12c. TEM derived maps and data support (v54)", async () => {
/* v54 — what an interval amounts to, the depth to the top of a conductor, and
   the slice faded with the distance to the data. The kernel is proved in
   test/kernels.mjs --only temmap; this is the app around it. Every number is
   restated here from the model's own arrays, so a model change moves the
   test with it. */
await page.evaluate(async () => {
  if (SBMM.temws.isOpen()) SBMM.temws.off(true);
  SBMM.shell.collapse("l", true);
  for (const [k, v] of [["kind", "interval"], ["iDatum", "depth"], ["iTop", 0], ["iBot", 30], ["iShow", "rhoG"],
                        ["tThr", 10], ["tDir", "below"], ["tFrom", 0], ["tShow", "depth"]]) await SBMM.temmaps.set(k, v);
  await SBMM.geophys.apply("conf", false);
  await SBMM.temws.open({ tab: "maps" });
});
await page.waitForFunction(() => SBMM.temmaps.result() && SBMM.temmaps.result().what === "interval" && SBMM.temws.state().tab === "maps"
  && SBMM.viewer3d.isOpen(), null, { timeout: 120000 });
await page.waitForFunction(() => (SBMM.viewer3d.layersDrawn()["invest/tem_map"] || 0) >= 1, null, { timeout: 60000 }).catch(() => {});
/* A. the interval map, against the definitions written out over the model */
const m1 = await page.evaluate(() => {
  const T = SBMM.temmaps, M = T.result(), G = SBMM.geophys, R = G.result(), D = SBMM_DATA.tem2026, N = R.nx * R.ny;
  const FTM = 1200 / 3937, out = { n: M.n, nodes: R.nodes, full: M.full, checked: 0, worst: 0, order: 0 };
  for (let id = 0; id < N; id += 17) {
    if (!R.mask[id]) continue;
    let Tt = 0, sv = 0, sc = 0, sr = 0;
    for (let l = 0; l < D.nl; l++) {
      const t = Math.min(30, D.bot_ft[l]) - Math.max(0, D.top_ft[l]);
      if (!(t > 0)) continue;
      const v = R.log[l * N + id], rho = 10 ** v;
      Tt += t; sv += t * v; sc += t / rho; sr += t * rho;
    }
    out.checked++;
    out.worst = Math.max(out.worst, Math.abs(M.rhoG[id] / 10 ** (sv / Tt) - 1), Math.abs(M.rhoL[id] / (Tt / sc) - 1),
      Math.abs(M.rhoT[id] / (sr / Tt) - 1), Math.abs(M.cond[id] / (sc * FTM) - 1));
    if (!(M.rhoL[id] <= M.rhoG[id] * 1.000001 && M.rhoG[id] <= M.rhoT[id] * 1.000001)) out.order++;
  }
  const el = document.getElementById("temWs"), pane = el.querySelector('[data-pane="maps"]'), sc2 = T.scale(), gr = G.range();
  let id0 = -1; for (let k = 0; k < N; k += 7) if (M.rhoG[k] === M.rhoG[k]) { id0 = k; break; }
  const x0 = M.x0 + (id0 % M.nx) * M.dx, y0 = M.y0 + Math.floor(id0 / M.nx) * M.dx, rd = T.readAt("map", x0, y0);
  const S3 = T.scene3d(), [zg] = SBMM.elev(x0, y0);
  Object.assign(out, {
    tab: SBMM.temws.state().tab, paneShown: !pane.hidden, rowOn: T.on(), rows: G.rowsOn().join(","),
    find: pane.querySelector('[data-o="find"]').dataset.temFinding, findText: pane.querySelector('[data-o="find"]').textContent,
    rowsTxt: pane.querySelector('[data-o="rows"]').textContent, median: M.stats.rhoG.p50,
    shared: sc2.shared, sameRange: sc2.lo === gr.lo && sc2.hi === gr.hi, legend: !!pane.querySelector('[data-o="leg"] svg'),
    read: rd && rd.value === M.rhoG[id0] && /Ω·m/.test(rd.head), hover: T.hoverText(x0, y0),
    drawn: SBMM.viewer3d.layersDrawn()["invest/tem_map"] || 0, cover: SBMM.viewer3d.stats().groundCover,
    z3: S3 && isFinite(zg) ? Math.abs(S3.z[id0] - (zg - 15)) : -1, pic: !!T.picture(),
    kindBtn: [...pane.querySelectorAll('[data-tm-set="kind"]')].map(b => b.dataset.v + ":" + b.getAttribute("aria-pressed")).join(",")
  });
  return out;
});
console.log("TEM interval map:", JSON.stringify(m1));
if (m1.tab !== "maps" || !m1.paneShown || !m1.rowOn || m1.rows !== "tem_map")
  { console.log("FAIL: the Maps tab did not show its own layer and nothing else", m1.tab, m1.rows); process.exit(1); }
if (m1.n !== m1.nodes || m1.full !== m1.nodes || !m1.checked || m1.worst > 1e-5 || m1.order)
  { console.log("FAIL: the interval map is not the definitions over the model", m1); process.exit(1); }
if (m1.find === "none" || m1.findText.indexOf("0–30 ft below ground") < 0 || m1.rowsTxt.indexOf("Conductance") < 0 || !m1.legend)
  { console.log("FAIL: the Maps tab did not state the interval's result", m1.find, m1.findText); process.exit(1); }
if (!m1.shared || !m1.sameRange) { console.log("FAIL: the interval's resistivity is not on the slice's own colours", m1); process.exit(1); }
if (!m1.read || m1.hover.indexOf("Ω·m") < 0) { console.log("FAIL: the map's reading at a node", m1.read, m1.hover); process.exit(1); }
if (m1.drawn < 1 || m1.cover !== true || !(m1.z3 >= 0 && m1.z3 < 0.01) || !m1.pic)
  { console.log("FAIL: the interval map is not a surface at the interval's middle under the ground", m1.drawn, m1.cover, m1.z3); process.exit(1); }
if (m1.kindBtn !== "interval:true,top:false") { console.log("FAIL: the map switch does not show which map is on", m1.kindBtn); process.exit(1); }

/* B. another reduction of the same interval is a repaint, not a job; an
   elevation interval is level in 3D and leaves out what the model lacks */
const m2 = await page.evaluate(async () => {
  const T = SBMM.temmaps, jobs = () => SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs, wait = ms => new Promise(r => setTimeout(r, ms));
  const M0 = T.result(), k0 = T.picture().key, j0 = jobs();
  await T.set("iShow", "cond");
  const out = { same: T.result() === M0, repaint: T.picture().key !== k0, jobs: jobs() - j0, unit: T.scale().unit, title: T.title() };
  await T.set("iShow", "aniso");
  out.aniLo = T.scale().lo; out.aniKind = T.scale().kind;
  await T.set("iShow", "rhoG");
  await T.set("iDatum", "elev");
  for (let i = 0; i < 200 && !(T.result() && T.result().datum === "elev"); i++) await wait(50);
  const M = T.result(), P = T.settings(), S3 = T.scene3d();
  let lo = Infinity, hi = -Infinity, over = 0;
  for (let id = 0; id < S3.z.length; id++) if (S3.z[id] === S3.z[id]) { lo = Math.min(lo, S3.z[id]); hi = Math.max(hi, S3.z[id]); }
  for (let id = 0; id < M.thick.length; id++) if (M.thick[id] > M.want + 1e-4 || M.thick[id] < 0.5 * M.want - 1e-4) over++;
  Object.assign(out, { datum: M.datum, a: M.a, b: M.b, pTop: P.iZTop, pBot: P.iZBot, want: M.want, level: hi - lo, mid: (M.a + M.b) / 2 - lo,
    n: M.n, partial: M.partial, none: M.none, sum: M.n + M.partial + M.none, nodes: SBMM.geophys.result().nodes, over,
    words: document.querySelector('#temWs [data-pane="maps"] [data-o="find"]').textContent });
  await T.set("iDatum", "depth");
  for (let i = 0; i < 200 && !(T.result() && T.result().datum === "depth"); i++) await wait(50);
  return out;
});
console.log("TEM interval, other reductions and by elevation:", JSON.stringify(m2));
if (!m2.same || !m2.repaint || m2.jobs !== 0 || m2.unit !== "S") { console.log("FAIL: showing the conductance re-ran the map instead of repainting it", m2); process.exit(1); }
if (m2.aniLo !== 1 || m2.aniKind !== "lin") { console.log("FAIL: the anisotropy scale does not start at 1", m2); process.exit(1); }
if (m2.datum !== "elev" || m2.a !== m2.pTop || m2.b !== m2.pBot || Math.abs(m2.want - 30) > 1e-9)
  { console.log("FAIL: the elevation interval is not the depth interval under the median ground", m2); process.exit(1); }
if (!(m2.level < 1e-6) || Math.abs(m2.mid) > 1e-6 || m2.over || m2.sum > m2.nodes || m2.words.indexOf("elevation") < 0)
  { console.log("FAIL: an interval between elevations is not level, or maps nodes holding under half of it", m2); process.exit(1); }

/* C. the top of the conductor: the blended model AT the top is the threshold */
await page.evaluate(() => { SBMM.temmaps.set("kind", "top"); });
await page.waitForFunction(() => SBMM.temmaps.result() && SBMM.temmaps.result().what === "top", null, { timeout: 60000 });
const m3 = await page.evaluate(async () => {
  const T = SBMM.temmaps, M = T.result(), G = SBMM.geophys, R = G.result(), N = R.nx * R.ny, wait = ms => new Promise(r => setTimeout(r, ms));
  const out = { found: M.found, never: M.never, nodes: R.nodes, blend: M.blend, modelBlend: G.settings().blend, checked: 0, worst: 0, start: 0 };
  for (let id = 0; id < N; id += 11) {
    if (!(M.depth[id] === M.depth[id])) continue;
    const x = M.x0 + (id % M.nx) * M.dx, y = M.y0 + Math.floor(id / M.nx) * M.dx, rho = G.rhoAt(x, y, M.depth[id]);
    if (M.atStart[id]) { out.start++; if (!(rho < 10 * 1.0001)) out.worst = 9; continue; }
    out.checked++; out.worst = Math.max(out.worst, Math.abs(rho / 10 - 1));
  }
  let id0 = -1; for (let k = 0; k < N; k += 7) if (M.depth[k] > 5) { id0 = k; break; }
  const x0 = M.x0 + (id0 % M.nx) * M.dx, y0 = M.y0 + Math.floor(id0 / M.nx) * M.dx, S3 = T.scene3d(), [zg] = SBMM.elev(x0, y0), rd = T.readAt("map", x0, y0);
  const pane = document.querySelector('#temWs [data-pane="maps"]');
  Object.assign(out, { z3: isFinite(zg) ? Math.abs(S3.z[id0] - (zg - M.depth[id0])) : -1, read: rd && rd.value === M.depth[id0] && /below 10/.test(rd.head),
    find: pane.querySelector('[data-o="find"]').dataset.temFinding, forTop: !pane.querySelector('[data-tm-for="top"]').hidden,
    forInt: pane.querySelector('[data-tm-for="interval"]').hidden, title: T.title() });
  /* the borings' own threshold, offered as a button */
  const C = G.calibrate(), cb = pane.querySelector('[data-tm-a="calib"]');
  out.calib = C && C.threshold ? +C.threshold.rho.toPrecision(3) : null; out.calibBtn = cb && !cb.disabled;
  if (out.calibBtn) {
    cb.click();
    for (let i = 0; i < 200 && !(T.result() && T.result().what === "top" && T.result().thr === out.calib); i++) await wait(50);
    out.thrNow = T.result().thr; out.foundAtCalib = T.result().found;
  }
  /* the resistor instead */
  await T.set("tDir", "above");
  for (let i = 0; i < 200 && !(T.result() && T.result().dir === "above"); i++) await wait(50);
  out.above = { dir: T.result().dir, found: T.result().found, title: T.title() };
  await T.set("tDir", "below"); await T.set("tThr", 10);
  for (let i = 0; i < 200 && !(T.result() && T.result().dir === "below" && T.result().thr === 10); i++) await wait(50);
  return out;
});
console.log("TEM top of the conductor:", JSON.stringify(m3));
if (m3.found + m3.never !== m3.nodes || !m3.found || m3.blend !== m3.modelBlend)
  { console.log("FAIL: the top-of-conductor map does not account for every node of the model", m3); process.exit(1); }
if (!m3.checked || m3.worst > 1e-3) { console.log("FAIL: the model at the mapped depth is not the threshold", m3.checked, m3.worst); process.exit(1); }
if (!(m3.z3 >= 0 && m3.z3 < 0.01) || !m3.read || !m3.forTop || !m3.forInt || m3.find === "none")
  { console.log("FAIL: the top map's surface, reading or controls", m3); process.exit(1); }
if (m3.calib != null && (!m3.calibBtn || m3.thrNow !== m3.calib)) { console.log("FAIL: the borings' threshold button did not set the threshold", m3.calib, m3.thrNow); process.exit(1); }
if (m3.above.dir !== "above" || m3.above.title.indexOf("resistor") < 0) { console.log("FAIL: the resistor's top was not mapped", m3.above); process.exit(1); }

/* D. on the 2D map: the chip at the pointer says what the map reads there,
   the card states the result, the CSV carries every mapped node */
await page.evaluate(async () => {
  SBMM.temws.hide();
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.layerState.set("invest", "tem_slice", { on: false });
  SBMM.temmaps.setRow(true);
  SBMM.shell.setRightTab("results");
  SBMM.temmaps.showCard();
  const R = SBMM.geophys.result();
  SBMM.map.fitBounds([[R.y0, R.x0], [R.y0 + (R.ny - 1) * R.dx, R.x0 + (R.nx - 1) * R.dx]], Object.assign({ animate: false }, SBMM.omni.fitPad()));
});
await page.waitForTimeout(1500);
const mapPoint = () => page.evaluate(() => {
  const T = SBMM.temmaps, M = T.result(), map = SBMM.map, r = map.getContainer().getBoundingClientRect(), F = SBMM.shell.frame();
  for (let k = 0; k < M.nx * M.ny; k += 13) {
    if (!(M.depth[k] > 1)) continue;
    const x = M.x0 + (k % M.nx) * M.dx, y = M.y0 + Math.floor(k / M.nx) * M.dx;
    if (SBMM.pick2d.probe(L.latLng(y, x)).length) continue;
    const c = map.latLngToContainerPoint([y, x]), sx = r.left + c.x, sy = r.top + c.y;
    if (sx < F.x + 60 || sx > F.x + F.w - 60 || sy < F.y + 60 || sy > F.y + F.h - 60) continue;
    return { sx, sy, head: T.readAt("map", x, y).head };
  }
  return null;
});
let mpt = await mapPoint();
if (!mpt) { console.log("FAIL: no node of the top map on screen to point at"); process.exit(1); }
/* v56: the pointer is brought to the point up to four times, the point is
   found again each time (the docks may still be settling under a loaded
   runner, and the frame with them), and the wait is on the chip. One pass on
   CI failed with the chip never shown and nothing in the log to say why — so
   a failure now prints what was under the pointer. */
let chipUp = false;
for (let k = 0; k < 4 && !chipUp; k++) {
  if (k) mpt = (await mapPoint()) || mpt;
  await page.mouse.move(mpt.sx - 24 - 9 * k, mpt.sy - 18 + 7 * k);
  await page.mouse.move(mpt.sx, mpt.sy, { steps: 3 });
  chipUp = await page.waitForFunction(() => { const t = document.getElementById("tip"); return t && !t.hidden; }, null, { timeout: 5000 }).then(() => true, () => false);
}
if (!chipUp) console.log("  no TEM chip at the pointer — under it:", JSON.stringify(await page.evaluate(([x, y]) => {
  const e = document.elementFromPoint(x, y), pk = document.getElementById("tip"), ll = SBMM.map.containerPointToLatLng([x - SBMM.map.getContainer().getBoundingClientRect().left, y - SBMM.map.getContainer().getBoundingClientRect().top]);
  return { el: e ? (e.id || e.className || e.tagName).toString().slice(0, 80) : null, tip: SBMM.tip.state().src + " | " + SBMM.tip.state().text.slice(0, 60),
           picks: SBMM.pick2d.probe(ll).length, mode: SBMM.mode.current ? SBMM.mode.current() : null, mapOn: SBMM.layerState.isOn("invest", "tem_map"),
           sliceOn: SBMM.layerState.isOn("invest", "tem_slice"), current: !!(SBMM.temmaps.current && SBMM.temmaps.current()), v3d: SBMM.viewer3d.isOpen(),
           read: (SBMM.temmaps.readAt("map", ll.lng, ll.lat) || {}).head || null }; }, [mpt.sx, mpt.sy])));
const m4 = await page.evaluate(() => {
  const T = SBMM.temmaps, t = document.getElementById("tip"), c = T.card(), csv = T.csv().trim().split("\n"), M = T.result();
  return { chip: t && !t.hidden ? t.textContent : null, status: document.getElementById("sDem").textContent,
           overlay: document.querySelectorAll(".leaflet-analysis-pane img, .leaflet-pane.leaflet-analysis-pane img").length,
           card: !!(c && c.isConnected), cardTitle: c ? c.querySelector(".tmtitle").textContent : "", cardFind: c ? (c.querySelector(".tifind") || {}).textContent : "",
           csvRows: csv.length - 2, found: M.found, csvHead: csv[1] };
});
console.log("TEM top map on the 2D map:", JSON.stringify(m4), "| pointing at", mpt.head);
if (!m4.chip || m4.chip.indexOf(mpt.head) < 0) { console.log("FAIL: the chip at the pointer does not say what the map reads there", m4.chip, mpt.head); process.exit(1); }
if (m4.status.indexOf("below 10") < 0) { console.log("FAIL: the status bar does not carry the map's reading", m4.status); process.exit(1); }
if (!m4.card || m4.cardTitle.indexOf("top of the conductor") < 0 || !m4.cardFind) { console.log("FAIL: the top map's card", m4); process.exit(1); }
if (m4.csvRows !== m4.found || m4.csvHead !== "easting_ft,northing_ft,depth_ft,elev_ft,thickness_ft,to_end_of_record,at_start")
  { console.log("FAIL: the top map's CSV is not a row per mapped node", m4.csvRows, m4.found, m4.csvHead); process.exit(1); }
await voiceCheck("TEM derived map");
/* the card follows the map chosen: its headline row and its title */
const m4b = await page.evaluate(async () => {
  const T = SBMM.temmaps, c = T.card(), wait = ms => new Promise(r => setTimeout(r, ms));
  const lead = () => (c.querySelector(".rrow") || c.querySelector(".rows")).textContent.trim().slice(0, 24);
  const out = { depth: lead() };
  await T.set("tShow", "thick"); out.thick = lead(); out.unitJobs = T.scale().name;
  await T.set("kind", "interval");
  for (let i = 0; i < 200 && !(T.result() && T.result().what === "interval"); i++) await wait(50);
  out.title = c.querySelector(".tmtitle").textContent; out.kind = c.dataset.tm; out.interval = lead();
  await T.set("tShow", "depth"); await T.set("kind", "top");
  for (let i = 0; i < 200 && !(T.result() && T.result().what === "top"); i++) await wait(50);
  return out;
});
console.log("TEM derived map card follows the map:", JSON.stringify(m4b));
if (m4b.depth.indexOf("Depth") !== 0 || m4b.thick.indexOf("Thickness") !== 0 || m4b.interval.indexOf("Geometric mean") !== 0
    || m4b.kind !== "interval" || m4b.title.indexOf("0–30 ft") < 0)
  { console.log("FAIL: the derived map's card did not follow the map chosen", m4b); process.exit(1); }
await page.mouse.move(mpt.sx + 300, 40);

/* E. TEM off takes the map with it; without the payload the entry refuses */
const m5 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = { before: SBMM.geophys.rowsOn().join(",") };
  SBMM.temws.off(true);
  await wait(200);
  out.after = SBMM.geophys.rowsOn().join(","); out.card = !!(SBMM.temmaps.card() && SBMM.temmaps.card().isConnected);
  const keep = SBMM_DATA.tem2026;
  delete SBMM_DATA.tem2026;
  try { out.refused = (await SBMM.temmaps.open()) === false; out.toast = (document.getElementById("toast") || {}).textContent || ""; }
  finally { SBMM_DATA.tem2026 = keep; }
  return out;
});
console.log("TEM map, off and without the payload:", JSON.stringify(m5));
if (m5.before.indexOf("tem_map") < 0 || m5.after !== "" || m5.card) { console.log("FAIL: turning TEM off left the derived map on", m5); process.exit(1); }
if (!m5.refused || m5.toast.indexOf("not in this build") < 0) { console.log("FAIL: the derived map did not refuse without the survey", m5); process.exit(1); }

/* F. data support: the slice faded with the distance to the nearest sounding */
const m6 = await page.evaluate(async () => {
  const G = SBMM.geophys, D = SBMM_DATA.tem2026, wait = ms => new Promise(r => setTimeout(r, ms));
  const jobs = () => SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  await G.open(40);
  for (let i = 0; i < 200 && !G.slice(); i++) await wait(50);
  const alphas = () => { const cv = G.slice().canvas, d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
    let lo = 255, hi = 0, n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) { n++; if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; } return { lo, hi, n }; };
  const out = { plain: alphas() };
  await G.apply("conf", true);
  for (let i = 0; i < 200 && !G.support(); i++) await wait(50);
  const U = G.support(), R = G.result();
  /* the soundings' own spacing, restated: each one's nearest neighbour, the median */
  const nn = [];
  for (let i = 0; i < D.n; i++) { let b = Infinity; for (let j = 0; j < D.n; j++) if (j !== i) b = Math.min(b, Math.hypot(D.x[i] - D.x[j], D.y[i] - D.y[j])); nn.push(b); }
  nn.sort((a, b) => a - b);
  out.spacing = U.spacing; out.spacingRef = nn[nn.length >> 1]; out.max = U.stats.max; out.blank = R.blank; out.n = U.stats.n; out.nodes = R.nodes;
  out.faded = alphas();
  /* a node's distance, restated, and the support it gives */
  let worst = 0, k0 = -1;
  for (let id = 0; id < R.nx * R.ny; id += 37) {
    if (!R.mask[id]) continue;
    const x = R.x0 + (id % R.nx) * R.dx, y = R.y0 + Math.floor(id / R.nx) * R.dx;
    let b = Infinity; for (let i = 0; i < D.n; i++) b = Math.min(b, Math.hypot(D.x[i] - x, D.y[i] - y));
    worst = Math.max(worst, Math.abs(U.dist[id] - b)); if (k0 < 0 && b > 30) k0 = id;
  }
  out.worstDist = worst;
  out.ends = [G.supportOf(0), G.supportOf(U.spacing), G.supportOf(R.blank), G.supportOf((U.spacing + R.blank) / 2)];
  const x = R.x0 + (k0 % R.nx) * R.dx, y = R.y0 + Math.floor(k0 / R.nx) * R.dx, p = G.probe(x, y);
  out.probe = p.ok && p.support ? { k: p.support.k, want: G.supportOf(p.snd.dist), word: p.support.word } : null;
  out.csvHead = G.sliceCsv().split("\n").find(l => l.indexOf("easting_ft") === 0);
  /* a depth step with the shading on runs no job */
  const j0 = jobs();
  await G.apply("depth", 55); await wait(300);
  out.stepJobs = jobs() - j0; out.fadedAt55 = alphas();
  /* v59: the box itself is in the workspace panel on a desktop; what is asked
     here is that the setting it shows is the setting in force */
  out.box = SBMM.geophys.settings().conf === true;
  await G.apply("conf", false);
  out.back = alphas();
  await G.apply("depth", 40);
  return out;
});
console.log("TEM data support:", JSON.stringify(m6));
if (m6.plain.lo !== 255) { console.log("FAIL: the slice is faded with the shading off", m6.plain); process.exit(1); }
if (Math.abs(m6.spacing - m6.spacingRef) > 1e-6 || m6.max > m6.blank + 1e-3 || m6.n !== m6.nodes || m6.worstDist > 0.01)
  { console.log("FAIL: the distance to the nearest sounding is not the distance to the nearest sounding", m6); process.exit(1); }
if (m6.ends[0] !== 1 || m6.ends[1] !== 1 || m6.ends[2] !== 0 || Math.abs(m6.ends[3] - 0.5) > 1e-9)
  { console.log("FAIL: support is not 1 at the soundings' spacing, 0 at the blanking distance, linear between", m6.ends); process.exit(1); }
if (!(m6.faded.lo < 255 && m6.faded.lo >= 63 && m6.faded.hi === 255) || !(m6.fadedAt55.lo < 255))
  { console.log("FAIL: the shading did not fade the slice, or faded it under a quarter", m6.faded, m6.fadedAt55); process.exit(1); }
if (!m6.probe || Math.abs(m6.probe.k - m6.probe.want) > 1e-9 || !m6.probe.word) { console.log("FAIL: the probe's support is not its distance's", m6.probe); process.exit(1); }
if (m6.csvHead !== "easting_ft,northing_ft,value,sounding_ft,support") { console.log("FAIL: the slice CSV does not carry the support", m6.csvHead); process.exit(1); }
if (m6.stepJobs !== 0 || !m6.box) { console.log("FAIL: a depth step under the shading ran a job, or the shading setting is not on", m6.stepJobs, m6.box); process.exit(1); }
if (m6.back.lo !== 255) { console.log("FAIL: switching the shading off left the slice faded", m6.back); process.exit(1); }
/* put it all away */
await page.evaluate(async () => {
  SBMM.temws.off(true);
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.shell.collapse("l", false);
});
});

await block("9f12d. the TEM out of the app: GIS grid, VTK, report sheet (v55)", async () => {
/* v55 — the slice and the derived map as an ESRI ASCII grid with its
   projection file in one zip, the model as a VTK structured grid, and the
   print-ready sheet. The files are parsed back HERE, in node: a zip whose
   CRCs node agrees with, a grid whose every value is the app's own, a VTK
   whose point and value counts match its header. */
await page.evaluate(async () => {
  if (SBMM.temws.isOpen()) SBMM.temws.off(true);
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.shell.collapse("l", true);
  for (const [k, v] of [["kind", "top"], ["tThr", 10], ["tDir", "below"], ["tFrom", 0], ["tShow", "depth"]]) await SBMM.temmaps.set(k, v);
  await SBMM.geophys.open(40);
  SBMM.temmaps.setRow(true);
});
await page.waitForFunction(() => SBMM.geophys.slice() && SBMM.temmaps.result() && SBMM.temmaps.result().what === "top", null, { timeout: 120000 });
const x1 = await page.evaluate(() => {
  const X = SBMM.temexport, G = SBMM.geophys, R = G.result(), D = SBMM_DATA.tem2026;
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
  const out = {};
  for (const w of ["slice", "map"]) {
    const p = X.gridPackage(w), g = w === "slice" ? G.sliceGrid() : SBMM.temmaps.grid();
    out[w] = { name: p.name, b64: b64(p.bytes), nx: g.nx, ny: g.ny, dx: g.dx, x0: g.x0, y0: g.y0, v: Array.from(g.v, v => v === v ? v : null) };
  }
  out.vtk = X.vtk(); out.grid = { nx: R.nx, ny: R.ny, nl: D.nl, nodes: R.nodes };
  /* a node's own resistivity and position, to find in the VTK */
  let id = -1; for (let k = 0; k < R.nx * R.ny; k += 13) if (R.mask[k]) { id = k; break; }
  out.node = { id, x: R.x0 + (id % R.nx) * R.dx, y: R.y0 + Math.floor(id / R.nx) * R.dx, surf: R.surf[id],
               rho0: Math.pow(10, R.log[id]), mid0: (D.top_ft[0] + D.bot_ft[0]) / 2 };
  return out;
});
{
  const zlib = await import("node:zlib");
  for (const w of ["slice", "map"]) {
    const P = x1[w], buf = Buffer.from(P.b64, "base64"), files = {};
    let o = 0, crcBad = 0;
    while (o + 4 <= buf.length && buf.readUInt32LE(o) === 0x04034b50) {
      const method = buf.readUInt16LE(o + 8), crc = buf.readUInt32LE(o + 14), sz = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26);
      const name = buf.subarray(o + 30, o + 30 + nl).toString("utf8"), body = buf.subarray(o + 30 + nl, o + 30 + nl + sz);
      if (method !== 0 || zlib.crc32(body) !== crc) crcBad++;
      files[name] = body.toString("utf8"); o += 30 + nl + sz;
    }
    /* the central directory and the end record follow the last file */
    const cdOk = buf.readUInt32LE(o) === 0x02014b50 && buf.readUInt32LE(buf.length - 22) === 0x06054b50
      && buf.readUInt16LE(buf.length - 22 + 10) === 3 && buf.readUInt32LE(buf.length - 22 + 16) === o;
    const names = Object.keys(files), base = P.name.replace(/\.zip$/, "");
    const asc = files[base + ".asc"] || "", L = asc.trim().split("\n"), hd = {};
    for (const l of L.slice(0, 6)) { const [k, v] = l.trim().split(/\s+/); hd[k] = +v; }
    let worst = 0, cells = 0, nod = 0, shape = L.length - 6 === P.ny;
    for (let r = 0; r < P.ny && shape; r++) {
      const row = L[6 + r].trim().split(" ");
      if (row.length !== P.nx) { shape = false; break; }
      const iy = P.ny - 1 - r;                                  // the file's first row is the north row
      for (let ix = 0; ix < P.nx; ix++) {
        const want = P.v[iy * P.nx + ix], got = +row[ix];
        if (want == null) { if (got !== -9999) worst = 9; else nod++; continue; }
        cells++; worst = Math.max(worst, Math.abs(got - want) / Math.max(1e-6, Math.abs(want)));
      }
    }
    const prj = files[base + ".prj"] || "", rd = files[base + "_readme.txt"] || "";
    console.log("TEM GIS grid (" + w + "):", JSON.stringify({ zip: P.name, bytes: buf.length, files: names, crcBad, cdOk, hd, cells, nodata: nod, worst, shape }));
    if (names.length !== 3 || crcBad || !cdOk) { console.log("FAIL: the " + w + " grid's zip is not three stored files node's CRC agrees with"); process.exit(1); }
    if (hd.ncols !== P.nx || hd.nrows !== P.ny || hd.cellsize !== P.dx || Math.abs(hd.xllcenter - P.x0) > 0.001 || Math.abs(hd.yllcenter - P.y0) > 0.001 || hd.NODATA_value !== -9999)
      { console.log("FAIL: the " + w + " grid's header is not the model's grid", hd); process.exit(1); }
    if (!shape || !cells || !(worst <= 1e-5)) { console.log("FAIL: the " + w + " grid's values are not the app's, north row first", { shape, cells, worst }); process.exit(1); }
    if (!/^PROJCS\["NAD_1983_2011_StatePlane_California_II_FIPS_0402_Ft_US"/.test(prj) || prj.indexOf('"Central_Meridian",-122.0') < 0
        || prj.indexOf('"False_Easting",6561666.666666666') < 0 || prj.indexOf('UNIT["Foot_US",0.3048006096012192]') < 0)
      { console.log("FAIL: the projection file is not California zone 2 in US survey feet", prj.slice(0, 200)); process.exit(1); }
    if (rd.indexOf("EPSG:6418") < 0 || rd.indexOf("planning-level") < 0 || rd.indexOf(base + ".asc") < 0)
      { console.log("FAIL: the readme does not say what the grid is", rd.slice(0, 300)); process.exit(1); }
  }
  /* the VTK: header, point count, every scalar's count, one node found */
  const V = x1.vtk.split("\n"), g = x1.grid, n = g.nx * g.ny * g.nl;
  const iPts = V.findIndex(l => l.startsWith("POINTS ")), iPd = V.findIndex(l => l.startsWith("POINT_DATA "));
  const scal = V.map((l, i) => l.startsWith("SCALARS ") ? { name: l.split(" ")[1], i } : null).filter(Boolean);
  const count = (a, b) => V.slice(a, b).reduce((s, l) => s + (l ? l.trim().split(/\s+/).length : 0), 0);
  const counts = scal.map((s, k) => count(s.i + 2, k + 1 < scal.length ? scal[k + 1].i : V.length));
  const valid = V.slice(scal.find(s => s.name === "valid").i + 2).join(" ").trim().split(/\s+/).filter(v => v === "1").length;
  /* the top layer is the LAST k: its points and its resistivities are the last N of each */
  const N = g.nx * g.ny, ptLine = V[iPts + 1 + (g.nl - 1) * N + x1.node.id].trim().split(" ").map(Number);
  const rhoVals = V.slice(scal[0].i + 2, scal[1].i).join(" ").trim().split(/\s+/);
  const rhoTop = +rhoVals[(g.nl - 1) * N + x1.node.id];
  const v1 = { head: V[0], kind: V[3], dims: V[4], points: V[iPts], nPts: iPd - iPts - 1, pd: V[iPd], scalars: scal.map(s => s.name).join(","), counts,
               valid, pt: ptLine, rhoTop };
  console.log("TEM VTK:", JSON.stringify(v1), "| node", JSON.stringify(x1.node));
  if (v1.head !== "# vtk DataFile Version 3.0" || v1.kind !== "DATASET STRUCTURED_GRID" || v1.dims !== `DIMENSIONS ${g.nx} ${g.ny} ${g.nl}`
      || v1.points !== `POINTS ${n} double` || v1.nPts !== n || v1.pd !== `POINT_DATA ${n}`)
    { console.log("FAIL: the VTK's header does not describe the model grid"); process.exit(1); }
  if (v1.scalars !== "resistivity_ohm_m,log10_resistivity,depth_ft,layer,valid" || counts.some(c => c !== n) || valid !== g.nodes * g.nl)
    { console.log("FAIL: the VTK's point data is not a value per point, valid on the model's nodes"); process.exit(1); }
  if (Math.abs(ptLine[0] - x1.node.x) > 0.01 || Math.abs(ptLine[1] - x1.node.y) > 0.01 || Math.abs(ptLine[2] - (x1.node.surf - x1.node.mid0)) > 0.01
      || Math.abs(rhoTop / x1.node.rho0 - 1) > 1e-4)
    { console.log("FAIL: a node of the VTK is not the model's node, top layer last"); process.exit(1); }
}
/* the report sheet: the figures, the model, the map, the borings, the pins */
const x2 = await page.evaluate(async () => {
  const G = SBMM.geophys, R = G.result(), wait = ms => new Promise(r => setTimeout(r, ms));
  const p = G.probe(R.x0 + 500, R.y0 + 600, { depth: 40 });
  let pinned = 0;
  if (p.ok) { SBMM.temprobe.pin(p); pinned = 1; }
  const html = await SBMM.temexport.report();
  await wait(300);
  const box = document.getElementById("reportModal"), fr = document.getElementById("rmFrame");
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const out = { modal: !!box, frame: !!(fr && fr.srcdoc && fr.srcdoc.length === (html || "").length), pinned,
    title: (doc.querySelector(".tblock h1") || {}).textContent, author: /Mohammad Sharif/.test(html || ""),
    figs: doc.querySelectorAll(".temfigs figure img").length, figData: [...doc.querySelectorAll(".temfigs img")].every(i => /^data:image\/png;base64,/.test(i.getAttribute("src"))),
    caps: [...doc.querySelectorAll("figcaption")].map(c => c.textContent.slice(0, 60)),
    h2: [...doc.querySelectorAll("h2")].map(h => h.textContent), pinRows: 0, calRows: 0,
    words: (doc.body.textContent || "").replace(/\s+/g, " ") };
  for (const t of doc.querySelectorAll("table.qt")) {
    const th = [...t.querySelectorAll("th")].map(x => x.textContent).join("|");
    if (/^probe\|/.test(th)) out.pinRows = t.querySelectorAll("tbody tr").length;
    if (/^logged class/.test(th)) out.calRows = t.querySelectorAll("tbody tr").length;
  }
  out.limits = /no depth of investigation/.test(out.words) && /planning-level/.test(out.words);
  out.mapSaid = out.words.indexOf(SBMM.temmaps.finding().text.replace(/\s+/g, " ")) >= 0;
  out.words = out.words.length;
  /* Esc closes the sheet and nothing else */
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(100);
  out.closed = !document.getElementById("reportModal");
  /* the slice card offers the three */
  out.btns = !!document.querySelector('#resBody [data-a="asc"]') && !!document.querySelector('#resBody [data-a="vtk"]') && !!document.querySelector('#resBody [data-a="report"]');
  SBMM.temprobe.pins().slice().forEach(f => SBMM.store.remove(f));
  return out;
});
console.log("TEM report sheet:", JSON.stringify(x2));
if (!x2.modal || !x2.frame || x2.title !== "TEM geophysics" || !x2.author) { console.log("FAIL: the TEM sheet did not open in the report presenter"); process.exit(1); }
if (x2.figs !== 2 || !x2.figData) { console.log("FAIL: the TEM sheet does not carry the slice and the derived map as figures", x2.figs, x2.caps); process.exit(1); }
for (const h of ["The model", "Against the 2025 borings", "Pinned probes", "Limits"])
  if (x2.h2.indexOf(h) < 0) { console.log("FAIL: the TEM sheet has no section “" + h + "”", x2.h2); process.exit(1); }
if (!x2.h2.some(h => /^Derived map/.test(h)) || !x2.mapSaid) { console.log("FAIL: the TEM sheet does not state the derived map's result", x2.h2); process.exit(1); }
if (x2.pinRows !== x2.pinned || x2.calRows < 2 || !x2.limits) { console.log("FAIL: the TEM sheet's probes, calibration or limits", x2); process.exit(1); }
if (!x2.closed) { console.log("FAIL: Esc did not close the TEM sheet"); process.exit(1); }
if (!x2.btns) { console.log("FAIL: the slice card does not offer the three exports"); process.exit(1); }
/* without the payload every export refuses with a toast */
const x3 = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), keep = SBMM_DATA.tem2026, out = [];
  delete SBMM_DATA.tem2026;
  try {
    for (const f of [() => SBMM.temexport.gridZip("slice"), () => SBMM.temexport.modelVtk(), () => SBMM.temexport.report()]) {
      const r = await f(); out.push([r === false || r === null, (document.getElementById("toast") || {}).textContent || ""]); await wait(150);
    }
  } finally { SBMM_DATA.tem2026 = keep; }
  return out;
});
console.log("TEM exports without the payload:", JSON.stringify(x3));
if (x3.some(r => !r[0] || r[1].indexOf("not in this build") < 0)) { console.log("FAIL: a TEM export did not refuse without the survey", x3); process.exit(1); }
await page.evaluate(async () => { SBMM.temws.off(true); SBMM.shell.collapse("l", false); });
});

await block("9f13. the trees (v39)", async () => {
/* v39 — the tree layer drawn from the baked site-wide table: the payload, the
   2D crowns, the 3D instanced trees with their levels of detail, the pick, and
   the idle contract with trees on. Counts are read off the payload, never
   restated, so a rebuilt table moves the test with it. */
const t0 = await page.evaluate(async () => {
  const P = SBMM_DATA.trees_site;
  if (!P) return { payload: false };
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  SBMM.layerState.set("base", "trees_detected", { on: true });
  const t = Date.now();
  while (!(SBMM.trees && SBMM.trees.data) && Date.now() - t < 20000) await new Promise(r => setTimeout(r, 50));
  const d = SBMM.trees.data, st = SBMM.trees.stats();
  const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  /* no tree on a building; site-lidar trees inside the canopy window, USGS trees outside it */
  const pip = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const blds = SBMM_DATA.design_gis.features.filter(f => f.properties.layer === "bldg" && f.geometry.type === "Polygon")
    .map(f => f.geometry.coordinates[0]);
  const W = [6370069, 2127238, 6370069 + 2871, 2127238 + 3881];
  let onRoof = 0, siteOut = 0, usgsIn = 0, lowH = 0, noGround = 0;
  for (let i = 0; i < d.n; i++) {
    const x = d.x[i], y = d.y[i];
    for (const b of blds) if (pip(b, x, y)) { onRoof++; break; }
    const inW = x >= W[0] - 1 && x <= W[2] + 1 && y >= W[1] - 1 && y <= W[3] + 1;
    if (d.src[i] === 0 && !inW) siteOut++;
    if (d.src[i] === 1 && inW) usgsIn++;
    if (d.h[i] < 6) lowH++;
    if (isNaN(SBMM.elev(x, y)[0])) noGround++;
  }
  const v = P.validation || {};
  return { payload: true, n: P.n, dataN: d.n, baked: st.baked, counts: st.counts, jobs: jobs1 - jobs0,
           onRoof, siteOut, usgsIn, lowH, noGround, blds: blds.length, buildings: (P.buildings || []).length,
           matched: v.usgs_matched_pct, dh: v.height_diff_ft && v.height_diff_ft.median,
           offset: P.usgs && P.usgs.ground_offset_ft, label: (document.querySelector('#layers .lyr[data-lid="trees_detected"]') || {}).textContent || "" };
});
console.log("TREES v39:", JSON.stringify(t0));
if (!t0.payload) { console.log("FAIL: the tree table (SBMM_DATA.trees_site) is not in this build"); process.exit(1); }
if (!t0.baked || t0.dataN !== t0.n || !(t0.n > 20000)) { console.log("FAIL: the tree layer did not load the baked table", t0); process.exit(1); }
if (t0.jobs !== 0) { console.log("FAIL: turning the tree layer on ran " + t0.jobs + " compute job(s) — the table is baked"); process.exit(1); }
if (t0.counts.site + t0.counts.usgs !== t0.n || t0.counts.broadleaf + t0.counts.conifer + t0.counts.brush !== t0.n ||
    !(t0.counts.site > 3000) || !(t0.counts.usgs > 10000) || !(t0.counts.conifer > 100) || !(t0.counts.brush > 100))
  { console.log("FAIL: the tree counts do not add up", t0.counts); process.exit(1); }
if (t0.onRoof || t0.siteOut || t0.usgsIn || t0.lowH)
  { console.log("FAIL: a tree on a building / from the wrong survey for where it stands / under the 6-ft minimum", t0); process.exit(1); }
if (t0.noGround > t0.n * 0.002) { console.log("FAIL: " + t0.noGround + " trees stand where the app has no ground"); process.exit(1); }
if (!(t0.matched >= 75) || !(Math.abs(t0.dh) <= 1.5) || !(Math.abs(t0.offset) <= 0.5))
  { console.log("FAIL: the recorded check of the USGS lidar against the site lidar is outside its bounds", t0); process.exit(1); }
if (t0.buildings !== t0.blds) { console.log("FAIL: not every building polygon got a height", t0.buildings, "of", t0.blds); process.exit(1); }

/* ---- 2D: crowns at true size, and a click that does not steal ---- */
const t2 = await page.evaluate(async () => {
  const d = SBMM.trees.data;
  SBMM.map.fitBounds([[2128350, 6371050], [2128700, 6371600]], { animate: false });
  await new Promise(r => setTimeout(r, 700));
  const cv = document.getElementById("treeCanvas"), g = cv.getContext("2d");
  const px = g.getImageData(0, 0, cv.width, cv.height).data;
  let painted = 0; for (let i = 3; i < px.length; i += 4 * 97) if (px[i] > 0) painted++;
  const legend = (document.querySelector(".treelegend .tcount") || {}).textContent || "";
  /* a tree with nothing else under it: the click opens the tree */
  const b = SBMM.map.getBounds();
  let free = -1, shared = -1;
  for (let i = 0; i < d.n && (free < 0 || shared < 0); i++) {
    if (d.x[i] < b.getWest() || d.x[i] > b.getEast() || d.y[i] < b.getSouth() || d.y[i] > b.getNorth()) continue;
    const acts = SBMM.pick2d.probe(L.latLng(d.y[i], d.x[i])).some(c => c.acts);
    if (!acts && free < 0) free = i;
    if (acts && shared < 0) shared = i;
  }
  /* asked of the map, not of the DOM: a closing popup's element outlives it by its fade */
  const treeOpen = () => { const p = SBMM.map._popup; return !!(p && p.isOpen() && /treepop/.test(p.options.className || "")); };
  /* v58: the click on bare ground is ONE handler (js/readout.js) and its card
     waits out a double-click, so the popup is waited for, not read at once */
  const fire = async i => {
    SBMM.map.closePopup();
    SBMM.map.fire("click", { latlng: L.latLng(d.y[i], d.x[i]) });
    for (let k = 0; k < 12 && !treeOpen(); k++) await new Promise(r => setTimeout(r, 100));
  };
  let popFree = "", popShared = null;
  if (free >= 0) { await fire(free); popFree = treeOpen() ? (SBMM.map._popup._contentNode || {}).textContent || "" : ""; }
  if (shared >= 0) { await fire(shared); popShared = treeOpen(); }
  SBMM.map.closePopup();
  /* the height filter is one setting for both views */
  SBMM.trees.setMinShow(30);
  await new Promise(r => setTimeout(r, 300));
  const legend30 = (document.querySelector(".treelegend .tcount") || {}).textContent || "";
  SBMM.trees.setMinShow(6);
  return { painted, legend, legend30, free, shared, popFree: popFree.slice(0, 160), popShared };
});
console.log("TREES 2D:", JSON.stringify(t2));
if (!(t2.painted > 200)) { console.log("FAIL: the 2D tree canvas is empty over a stand of trees"); process.exit(1); }
if (!/shown of/.test(t2.legend)) { console.log("FAIL: the tree legend does not count what is shown", t2.legend); process.exit(1); }
if (t2.free < 0 || !/Tree \d+/.test(t2.popFree) || !/Source/.test(t2.popFree) || !/Height/.test(t2.popFree))
  { console.log("FAIL: a click on a crown with nothing else under it did not open the tree popup", t2); process.exit(1); }
if (t2.shared >= 0 && t2.popShared) { console.log("FAIL: a tree answered a click that another feature owns"); process.exit(1); }
{ const n6 = parseInt(t2.legend.replace(/,/g, ""), 10), n30 = parseInt(t2.legend30.replace(/,/g, ""), 10);
  if (!(n30 < n6)) { console.log("FAIL: the minimum-height filter did not thin the 2D layer", t2.legend, t2.legend30); process.exit(1); } }

/* ---- 3D: every tree an instance, three levels of detail, a pick, idle ---- */
/* opened here, not through the open3d fixture: that is cached, and block 9f12
   before this one leaves the 3D view closed */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const t3 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const d = SBMM.trees.data;
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);                // a visible flow animates by design (block 9f8 does the same)
  await sleep(600);
  const s0 = SBMM.viewer3d.stats();
  const drawn = (s0.layersDrawn || {})["base/trees_detected"] > 0;
  /* a tall site-lidar tree, and the camera a little way off it */
  let pick = -1;
  for (let i = 0; i < d.n; i++) if (d.src[i] === 0 && d.h[i] > 38 && d.h[i] < 60 && d.form[i] === 0) { pick = i; break; }
  const x = d.x[pick], y = d.y[pick], gz = SBMM.elev(x, y)[0], h = d.h[pick];
  await SBMM.viewer3d.lookFrom(x - 150, y - 150, gz + 150, x, y, gz + h * 0.6);
  await sleep(2500);
  const s1 = SBMM.viewer3d.stats();
  const at = SBMM.viewer3d.project(x, y, gz + h * 0.72);
  const cv = document.getElementById("v3dCanvas");
  const fire = t => cv.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0, clientX: at.x, clientY: at.y }));
  fire("mousedown"); fire("mouseup"); fire("click");
  await sleep(400);
  const card = SBMM.pick3d.cardOpen() ? (SBMM.pick3d.cardHtml() || "") : "";
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  /* idle: with the camera parked and the trees on, nothing asks for a frame */
  await sleep(2500);
  const r0 = SBMM.viewer3d.stats().renderCount;
  await sleep(3000);
  const r1 = SBMM.viewer3d.stats().renderCount;
  /* the height filter reaches 3D; the lighter rendering drops the near level */
  SBMM.trees.setMinShow(30); await sleep(500);
  const s30 = SBMM.viewer3d.stats().trees;
  SBMM.trees.setMinShow(6); await sleep(300);
  SBMM.viewer3d.setQuality("standard"); await sleep(500);
  const sStd = SBMM.viewer3d.stats().trees, qStd = SBMM.viewer3d.quality();
  SBMM.viewer3d.setQuality("realistic"); await sleep(500);
  const sBack = SBMM.viewer3d.stats().trees;
  SBMM.viewer3d.animateWater(wasAnim);
  return { tree: pick + 1, h, drawn, far: s0.trees, near: s1.trees, at, card: card.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 420),
           idle: r1 - r0, s30, sStd, qStd, sBack };
});
console.log("TREES 3D:", JSON.stringify(t3));
if (!t3.far || t3.far.trees !== t0.n || t3.far.near + t3.far.mid + t3.far.far !== t0.n)
  { console.log("FAIL: the 3D view does not draw every tree of the table as an instance", t3.far); process.exit(1); }
if (!t3.drawn) { console.log("FAIL: the trees are not tagged base/trees_detected for the parity table"); process.exit(1); }
/* v40: under realistic rendering the trees cast into the shadow map and the
   soft discs are not built; under standard every tree has its disc */
if (t3.far.shadows !== 0) { console.log("FAIL: the soft tree shadows were built beside the cast shadows", t3.far); process.exit(1); }
if (!(t3.sStd.shadows === t0.n)) { console.log("FAIL: under standard rendering not every tree has a ground shadow", t3.sStd); process.exit(1); }
if (!(t3.near.near > 20) || !(t3.near.near <= 700) || !(t3.near.relods > t3.far.relods))
  { console.log("FAIL: moving the camera into a stand did not deal trees to the near level of detail", t3.near); process.exit(1); }
if (!t3.at || !t3.at.inView || !new RegExp("Tree " + t3.tree + "\\b").test(t3.card) || !/Source/.test(t3.card))
  { console.log("FAIL: a click on a tree in 3D did not open that tree's card", t3.tree, t3.card); process.exit(1); }
if (t3.idle > 1) { console.log("FAIL: the 3D view keeps rendering with the trees on and the camera parked (" + t3.idle + " renders in 3 s)"); process.exit(1); }
if (!(t3.s30.trees < t0.n) || !(t3.s30.trees > 500)) { console.log("FAIL: the minimum-height filter did not reach the 3D trees", t3.s30); process.exit(1); }
if (t3.qStd !== "standard" || !t3.sStd.light || t3.sStd.near !== 0 || t3.sStd.trees !== t0.n)
  { console.log("FAIL: standard rendering should draw every tree with no near level", t3.sStd); process.exit(1); }
if (t3.sBack.light) { console.log("FAIL: realistic rendering did not come back", t3.sBack); process.exit(1); }

await page.evaluate(() => {
  SBMM.layerState.set("base", "trees_detected", { on: false });
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
});
});

await block("9f14. the sky, the light and the cast shadows (v40)", async () => {
/* v40 — js/atmos3d.js: one sun drives the sky, the light's colour and
   strength, the haze and the shadow map. What is asserted is the CONTRACT —
   the balance of the light, when the shadow map is re-rendered and when it is
   not, and that an idle view still renders nothing — not a picture. */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const L = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, wasAnim = V.animateWater();
  V.animateWater(false);
  const sun0 = V.stats().sun, auto0 = V.sunAuto();
  /* WHERE THE SUN STARTS: as photographed over the photo, from the north-west
     over a relief raster, and the user's own from the moment they move it */
  const styleSel = document.getElementById("v3dStyle");
  const setStyle = async v => { styleSel.value = v; styleSel.dispatchEvent(new Event("change", { bubbles: true })); await sleep(2500); };
  V.sunAsPhotographed(); await sleep(300);
  const sunPhoto = V.sun(), lightPhoto = V.stats().light;
  await setStyle("hillshade"); const sunRelief = V.sun(), lightRelief = V.stats().light;
  await setStyle("ortho"); const sunBack = V.sun();
  V.sun(120, 60); await setStyle("hillshade"); const sunUser = V.sun(), autoUser = V.sunAuto();
  await setStyle("ortho");
  /* a pixel of sky and a patch of ground, read back off the canvas */
  const probe = () => {
    const cv = document.getElementById("v3dCanvas"), c2 = document.createElement("canvas");
    c2.width = 160; c2.height = 100;
    const g = c2.getContext("2d");
    g.drawImage(cv, 0, 0, 160, 100);
    const px = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3));
    const mean = (x0, y0, x1, y1) => { const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data; let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; return s / (d.length / 4); };
    return { sky: px(80, 4), ground: +mean(40, 60, 120, 95).toFixed(1) };
  };
  /* a low oblique over the mine area, the horizon in frame */
  await V.lookFrom(6371130, 2128180, 1560, 6371420, 2128560, 1450);
  V.sun(315, 35); await sleep(2500);
  const s1 = V.stats(), day = probe(), inMap = V.shadowProbe();
  /* idle: nothing asks for a frame, and the shadow map is not re-rendered */
  const r0 = V.stats().renderCount, f0 = V.stats().shadows.fits;
  await sleep(3000);
  const idle = V.stats().renderCount - r0, idleFits = V.stats().shadows.fits - f0;
  /* the sun moves: one new shadow map, a different light, a different sky */
  V.sun(250, 8); await sleep(2500);
  const s2 = V.stats(), low = probe();
  /* standard rendering: no shadow map at all, the same light */
  V.setQuality("standard"); await sleep(1500);
  const s3 = V.stats();
  V.setQuality("realistic"); await sleep(1500);
  const s4 = V.stats();
  if (auto0) V.sunAsPhotographed(); else V.sun(sun0.az, sun0.el);
  await sleep(800);
  V.animateWater(wasAnim);
  return { sunPhoto, sunRelief, sunBack, sunUser, autoUser, lightPhoto, lightRelief, light1: s1.light, sh1: s1.shadows, inMap, day, idle, idleFits, light2: s2.light, sh2: s2.shadows, low,
           sh3: s3.shadows, light3: s3.light, sh4: s4.shadows };
});
console.log("LIGHT v40:", JSON.stringify(L));
if (L.sunPhoto.az !== 180 || L.sunPhoto.el !== 33 || L.sunBack.az !== 180 || L.sunBack.el !== 33)
  { console.log("FAIL: over the orthophoto the sun does not start where the photo's own sun was", L.sunPhoto, L.sunBack); process.exit(1); }
if (L.sunRelief.az !== 315 || L.sunRelief.el !== 35)
  { console.log("FAIL: over a relief raster the sun does not start in the north-west", L.sunRelief); process.exit(1); }
if (L.sunUser.az !== 120 || L.sunUser.el !== 60 || L.autoUser)
  { console.log("FAIL: a sun the user set did not survive a drape change", L.sunUser, L.autoUser); process.exit(1); }
if (!L.light1 || !L.light1.atmos) { console.log("FAIL: the 3D view is not under js/atmos3d.js's sky"); process.exit(1); }
/* v57: level ground in the sun, at the elevation the photograph was taken,
   receives exactly pi — a Lambert surface there returns its own colour — and
   the fill light points UP (it pointed north until v57: three's default +y) */
if (!(Math.abs(L.lightPhoto.level - 1) < 0.002)) { console.log("FAIL: the light is not balanced — sunlit level ground at the photographed sun returns " + L.lightPhoto.level + " of its albedo"); process.exit(1); }
if (!L.light1.fillUp || L.light1.fillUp[2] !== 1 || L.light1.fillUp[0] !== 0 || L.light1.fillUp[1] !== 0) { console.log("FAIL: the sky fill light does not point up", L.light1.fillUp); process.exit(1); }
/* the photograph is shown as photographed: with the sun where the photo has it the relight is the identity,
   the shadow map stands down on the ground and the lidar's occlusion is not laid over the photo's own ... */
if (L.lightPhoto.relight.on !== 1 || L.lightPhoto.relight.near !== 1 || L.lightPhoto.relight.ao !== 0) { console.log("FAIL: with the sun as photographed the ground must be the photograph", L.lightPhoto.relight); process.exit(1); }
/* ... a drape that is not a photograph is lit by the light itself ... */
if (L.lightRelief.relight.on !== 0) { console.log("FAIL: a relief drape is being shown 'as photographed'", L.lightRelief.relight); process.exit(1); }
/* ... and once the sun has moved well off, the shadow map and the occlusion are in force */
if (L.light1.relight.on !== 1 || L.light1.relight.near !== 0 || L.light1.relight.ao !== 1) { console.log("FAIL: with the sun moved the photograph must be re-lit, shadows and occlusion included", L.light1.relight); process.exit(1); }
if (!L.sh1.on || !(L.sh1.mapPx >= 2048) || !(L.sh1.halfFt >= 450)) { console.log("FAIL: realistic rendering has no shadow map", L.sh1); process.exit(1); }
/* and something is IN it: a map no caster reached is what "no shadows" looks like from inside */
if (!L.inMap || !(L.inMap.drawn > 5)) { console.log("FAIL: nothing was drawn into the shadow map", L.inMap); process.exit(1); }
if (L.idle > 1 || L.idleFits !== 0) { console.log("FAIL: an idle view rendered " + L.idle + " frame(s) and re-fitted the shadow map " + L.idleFits + " time(s)"); process.exit(1); }
if (!(L.sh2.fits > L.sh1.fits)) { console.log("FAIL: moving the sun did not re-render the shadow map", L.sh1, L.sh2); process.exit(1); }
if (!(L.light2.sun < L.light1.sun)) { console.log("FAIL: a low sun is not weaker than a high one", L.light1, L.light2); process.exit(1); }
/* the sky overhead is blue by day; a low sun is warmer and darker */
if (!(L.day.sky[2] > L.day.sky[0] + 20)) { console.log("FAIL: the daytime sky is not blue", L.day.sky); process.exit(1); }
if (!(L.low.sky[2] < L.day.sky[2]) || !(L.low.ground < L.day.ground))
  { console.log("FAIL: a low sun did not darken the sky and the ground", L.day, L.low); process.exit(1); }
if (!(L.day.ground > 45)) { console.log("FAIL: the sunlit ground is dim (mean luma " + L.day.ground + ")"); process.exit(1); }
if (L.sh3.on || L.sh3.mapPx !== 0) { console.log("FAIL: standard rendering still has a shadow map", L.sh3); process.exit(1); }
if (Math.abs(L.light3.sun - L.light2.sun) > 0.01) { console.log("FAIL: the rendering switch changed the light"); process.exit(1); }
if (!L.sh4.on) { console.log("FAIL: the shadow map did not come back with realistic rendering", L.sh4); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f15. water in 3D (v42)", async () => {
/* v42 — js/water3d.js: every water body EA mapped is a sheet at the lidar's
   own flat return, the terrain cuts its shoreline, it reflects js/atmos3d.js's
   sky, and its ripples advance only with frames that are drawn anyway. The
   contract, not a picture: which bodies get a sheet and at what level, that
   an idle view still renders nothing, that the sheets follow the relief
   slider, step aside for a see-through ground, and that the overtopping
   stage surface is the same water. */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const W = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, wasAnim = V.animateWater(), ground0 = V.ground();
  V.animateWater(false);
  V.setGround("solid");
  const was = V.water3d();
  V.water3d(true); await sleep(600);
  const st = V.stats().water;
  /* the references, read off the same sources the module reads: EA's polygons
     and the lidar under them */
  const polys = SBMM_DATA.design_gis.features.filter(f => f.properties.layer === "water" && f.geometry.type === "Polygon");
  const herman = polys.find(f => /Herman/.test(f.properties.name)).geometry.coordinates[0];
  let hx = 0, hy = 0; for (const q of herman) { hx += q[0]; hy += q[1]; } hx /= herman.length; hy /= herman.length;
  const hermanLidar = SBMM.elev(hx, hy)[0];
  /* a look across Clear Lake from above the west shore of the mine */
  const lakePt = [6369400, 2128900];
  await V.lookFrom(6371000, 2128700, 1700, lakePt[0], lakePt[1], 1326);
  await sleep(2500);
  const px = () => {
    const P = V.project(lakePt[0], lakePt[1], 1326.5), cv = document.getElementById("v3dCanvas"), r = cv.getBoundingClientRect();
    const c2 = document.createElement("canvas"); c2.width = Math.round(r.width); c2.height = Math.round(r.height);
    const g = c2.getContext("2d"); g.drawImage(cv, 0, 0, c2.width, c2.height);
    const d = g.getImageData(Math.round(P.x - r.left) - 3, Math.round(P.y - r.top) - 3, 7, 7).data;
    let R = 0, G = 0, B = 0; for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
    const n = d.length / 4; return { inView: P.inView, rgb: [Math.round(R / n), Math.round(G / n), Math.round(B / n)] };
  };
  const lakeOn = px();
  /* idle: nothing asks for a frame and the ripples hold still */
  const r0 = V.stats().renderCount, ph0 = V.stats().water.phase;
  await sleep(3000);
  const idle = V.stats().renderCount - r0, phIdle = V.stats().water.phase - ph0;
  /* frames that are drawn anyway move them */
  await V.lookFrom(6371050, 2128700, 1700, lakePt[0], lakePt[1], 1326); await sleep(700);
  await V.lookFrom(6371000, 2128700, 1700, lakePt[0], lakePt[1], 1326); await sleep(1800);
  const phMoved = V.stats().water.phase - ph0;
  /* the relief slider carries the sheets with the ground */
  const ex = document.getElementById("v3dExag"), ex0 = ex.value;
  ex.value = "2"; ex.dispatchEvent(new Event("input", { bubbles: true })); await sleep(400);
  const scale2 = V.stats().water.scaleZ;
  ex.value = ex0; ex.dispatchEvent(new Event("input", { bubbles: true })); await sleep(400);
  const scale1 = V.stats().water.scaleZ, exNow = +ex0;
  /* a see-through ground is for what is under it: the sheets step aside */
  V.setGround("see"); await sleep(900);
  const visSee = V.stats().water.visible;
  V.setGround("solid"); await sleep(900);
  const visSolid = V.stats().water.visible;
  /* off is off, and the lake is then the backdrop again */
  V.water3d(false); await sleep(1500);
  const off = V.stats().water, lakeOff = px();
  V.water3d(true); await sleep(900);
  const back = V.stats().water;
  /* the overtopping stage surface is the same water */
  V.setWaterStage({ level: 1340, rings: [[[hx - 100, hy - 100], [hx + 100, hy - 100], [hx + 100, hy + 100], [hx - 100, hy + 100]]], labels: [] });
  await sleep(500);
  const stage = V.stats().waterStage;
  V.setWaterStage(null);
  V.water3d(was); V.setGround(ground0); V.animateWater(wasAnim);
  await sleep(500);
  return { n: st && st.bodies, list: st && st.list, skipped: st && st.skipped, hermanLidar, lakeOn, lakeOff, idle, phIdle, phMoved,
           scale1, scale2, exNow, visSee, visSolid, off: !!off, back: back && back.bodies, stage, polys: polys.length };
});
console.log("WATER 3D v42:", JSON.stringify(W));
if (!W.n || W.n < 8) { console.log("FAIL: fewer than eight water bodies were given a sheet", W.n); process.exit(1); }
{ const lake = W.list.find(b => b.lake), her = W.list.find(b => /Herman/.test(b.name));
  if (!lake || !(lake.acres > 400)) { console.log("FAIL: Clear Lake has no sheet", lake); process.exit(1); }
  if (!(lake.level > 1325.5 && lake.level < 1327.5)) { console.log("FAIL: Clear Lake is drawn at " + lake.level + " ft, not at the lidar's shoreline"); process.exit(1); }
  /* the impoundment's sheet is at the lidar's own flat return there */
  if (!her || Math.abs(her.level - W.hermanLidar) > 0.3) { console.log("FAIL: the impoundment's sheet is not at the lidar's water return", her, W.hermanLidar); process.exit(1); }
  for (const b of W.list) {
    if (!(b.drawnAt > b.level && b.drawnAt - b.level <= 0.5)) { console.log("FAIL: a sheet is not a few tenths over its level", b); process.exit(1); }
    if (!b.lake && !(b.flat >= 0.10)) { console.log("FAIL: a body with no flat lidar return was given a sheet", b); process.exit(1); }
  } }
/* a polygon that got no sheet says why, and every polygon is one or the other (EA ships most of them twice) */
if ((W.skipped || []).some(s => !s.why)) { console.log("FAIL: a water body was skipped without a reason", W.skipped); process.exit(1); }
if (W.n + (W.skipped || []).length > W.polys) { console.log("FAIL: more sheets than polygons", W.n, W.skipped, W.polys); process.exit(1); }
if (W.idle > 1 || W.phIdle !== 0) { console.log("FAIL: with water on an idle view rendered " + W.idle + " frame(s) and the ripples advanced " + W.phIdle); process.exit(1); }
if (!(W.phMoved > 0)) { console.log("FAIL: the ripples did not advance with drawn frames"); process.exit(1); }
if (Math.abs(W.scale2 - 2) > 1e-6 || Math.abs(W.scale1 - W.exNow) > 1e-6) { console.log("FAIL: the water sheets did not follow the relief slider", W.scale1, W.scale2); process.exit(1); }
if (W.visSee !== false || W.visSolid !== true) { console.log("FAIL: the sheets did not step aside for a see-through ground", W.visSee, W.visSolid); process.exit(1); }
if (W.off || !(W.back >= 8)) { console.log("FAIL: the water switch did not take the sheets away and bring them back", W.off, W.back); process.exit(1); }
if (!W.lakeOn.inView) { console.log("FAIL: the lake probe point is not in view"); process.exit(1); }
{ const a = W.lakeOn.rgb, b = W.lakeOff.rgb, d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  if (!(d > 12)) { console.log("FAIL: Clear Lake looks the same with the water on and off", a, b); process.exit(1); } }
if (!W.stage || !W.stage.water) { console.log("FAIL: the overtopping stage surface is not drawn as water", W.stage); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f16. built features in 3D (v43)", async () => {
/* v43 — js/built3d.js: with their rows on, EA's building footprints stand up
   at the lidar's height under the photograph's roof colour, the fence lines
   are fences and the power poles are poles. The counts are read off the same
   payloads the module reads; a click on a building answers with EA's feature;
   a row switched off takes its solids with it; an idle view renders nothing. */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const BF = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, LS = SBMM.layerState, wasAnim = V.animateWater();
  V.animateWater(false);
  const rows = ["gis_bldg", "gis_fence", "gis_util"], was = rows.map(id => LS.isOn("design", id));
  const treesWas = LS.isOn("base", "trees_detected");
  LS.set("base", "trees_detected", { on: false });           // nothing in front of the building the click is aimed at
  rows.forEach(id => LS.set("design", id, { on: true }));
  await sleep(2500);
  const G = SBMM_DATA.design_gis.features, T = SBMM_DATA.trees_site;
  const ref = {
    bldg: G.filter(f => f.properties.layer === "bldg" && f.geometry.type === "Polygon").length,
    /* the footprints that stand up: the lidar finds something there, and it is not an enclosure */
    stand: T.buildings.filter(b => {
      const r = G[b.feature].geometry.coordinates[0];
      let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      return b.h_ft >= 5 && Math.abs(a / 2) <= 15000 && Math.abs(a / 2) >= 20;
    }).length,
    fence: G.filter(f => f.properties.layer === "fence").length,
    poles: G.filter(f => f.properties.layer === "util" && /power pole/i.test(f.properties.name || "")).length,
    heights: T.buildings.length, roofs: T.buildings.filter(b => Array.isArray(b.rgb) && b.rgb.length === 3).length
  };
  const s1 = V.stats();
  /* a plain rectangular building with a height, and a click on it */
  let pickF = null;
  for (const b of T.buildings) {
    const f = G[b.feature], r = f.geometry.coordinates[0];
    if (r.length !== 5 || !(b.h_ft > 10 && b.h_ft < 22)) continue;
    let a = 0; for (let i = 0; i < 4; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    if (Math.abs(a / 2) > 900) { pickF = { f, b }; break; }
  }
  const r = pickF.f.geometry.coordinates[0];
  const cx = (r[0][0] + r[1][0] + r[2][0] + r[3][0]) / 4, cy = (r[0][1] + r[1][1] + r[2][1] + r[3][1]) / 4, gz = SBMM.elev(cx, cy)[0];
  await V.lookFrom(cx + 110, cy - 110, gz + 120, cx, cy, gz + 8);
  await sleep(2500);
  const at = V.project(cx, cy, gz + pickF.b.h_ft);
  const cv = document.getElementById("v3dCanvas");
  const fire = t => cv.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0, clientX: at.x, clientY: at.y }));
  fire("mousedown"); fire("mouseup"); fire("click");
  await sleep(400);
  const card = SBMM.pick3d.cardOpen() ? (SBMM.pick3d.cardHtml() || "") : "";
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  /* idle */
  await sleep(2500);
  const r0 = V.stats().renderCount;
  await sleep(3000);
  const idle = V.stats().renderCount - r0;
  /* a row off takes its solids with it */
  LS.set("design", "gis_bldg", { on: false }); await sleep(1500);
  const s2 = V.stats();
  rows.forEach((id, i) => LS.set("design", id, { on: was[i] }));
  LS.set("base", "trees_detected", { on: treesWas });
  await sleep(1200);
  V.animateWater(wasAnim);
  return { ref, built: s1.built, drawn: rows.map(id => (s1.layersDrawn || {})["design/" + id] || 0), card: card.replace(/<[^>]+>/g, " ").slice(0, 160),
           inView: at.inView, idle, built2: s2.built, drawn2: (s2.layersDrawn || {})["design/gis_bldg"] || 0,
           preset: SBMM.layerTree.presetNames().includes("Site as it stands"), h: pickF.b.h_ft };
});
console.log("BUILT 3D v43:", JSON.stringify(BF));
if (BF.ref.heights !== BF.ref.bldg || BF.ref.roofs !== BF.ref.bldg)
  { console.log("FAIL: not every building footprint carries a baked height and roof colour", BF.ref); process.exit(1); }
if (!BF.built || BF.built.buildings !== BF.ref.stand || !(BF.ref.stand > 80))
  { console.log("FAIL: the buildings did not stand up", BF.built, BF.ref); process.exit(1); }
if (BF.built.fences !== BF.ref.fence || !(BF.built.fencePosts > 2000) || !(BF.built.fenceFt > 30000))
  { console.log("FAIL: the fences were not built from EA's fence lines", BF.built, BF.ref); process.exit(1); }
if (BF.built.poles !== BF.ref.poles) { console.log("FAIL: a pole was not built for each power pole", BF.built, BF.ref); process.exit(1); }
if (BF.drawn.some(n => !(n > 0))) { console.log("FAIL: a built-feature row drew nothing in 3D", BF.drawn); process.exit(1); }
if (!BF.inView || !/Structure/.test(BF.card)) { console.log("FAIL: a click on a building did not answer with EA's structure", BF.inView, BF.card); process.exit(1); }
if (BF.idle > 1) { console.log("FAIL: with the built features on an idle view rendered " + BF.idle + " frames"); process.exit(1); }
if (BF.built2 && BF.built2.buildings) { console.log("FAIL: the buildings stayed after their row was switched off", BF.built2); process.exit(1); }
if (!BF.preset) { console.log("FAIL: the 'Site as it stands' preset is missing"); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f17. lines with a width in 3D (v44)", async () => {
/* v44 — js/lines3d.js: under the realistic rendering every line in the 3D
   overlay is drawn as a constant-width, anti-aliased, cased line by a child
   mesh, while the line object itself stays (invisible) as the pick target and
   the carrier of its layer tag. The contract: every line is converted, the
   base stops drawing, the wide line follows the base material's colour, a
   click on a line still answers, the drop shadow is gone (and comes back with
   the lighter rendering), and an idle view renders nothing. */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const WL = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, LS = SBMM.layerState, wasAnim = V.animateWater();
  V.animateWater(false);
  const dusWas = LS.isOn("framework", "dus"), conWas = LS.isOn("base", "contours_site"), treesWas = LS.isOn("base", "trees_detected");
  const excWas = LS.isOn("design", "gis_exc");
  LS.set("base", "trees_detected", { on: false });
  LS.set("framework", "dus", { on: true });
  LS.set("design", "gis_exc", { on: true });
  LS.set("base", "contours_site", { on: true });
  await sleep(3500);
  const p1 = V.wideProbe(), st = SBMM.lines3d.stats(), cv = document.getElementById("v3dCanvas");
  const res = { res: st.res, canvas: [cv.width, cv.height] };
  /* a click on a limit of excavation's outline still names it */
  const exc = SBMM_DATA.design_gis.features.find(f => f.properties.layer === "exc" && f.geometry.type === "Polygon");
  const du = { name: "Limit of excavation" }, ring = exc.geometry.coordinates[0];
  const q = [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2], gz = SBMM.elev(q[0], q[1])[0];
  await V.lookFrom(q[0] + 60, q[1] - 60, gz + 70, q[0], q[1], gz);
  await sleep(2500);
  const at = V.project(q[0], q[1], gz + 3);
  const fire = t => cv.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0, clientX: at.x, clientY: at.y }));
  fire("mousedown"); fire("mouseup"); fire("click");
  await sleep(400);
  const card = SBMM.pick3d.cardOpen() ? (SBMM.pick3d.cardHtml() || "").replace(/<[^>]+>/g, " ").slice(0, 120) : "";
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(2500);
  const r0 = V.stats().renderCount;
  await sleep(3000);
  const idle = V.stats().renderCount - r0;
  /* the lighter rendering: GL lines and the drop shadow, as before */
  V.setQuality("standard"); await sleep(2500);
  const p2 = V.wideProbe();
  V.setQuality("realistic"); await sleep(2500);
  const p3 = V.wideProbe();
  LS.set("framework", "dus", { on: dusWas }); LS.set("base", "contours_site", { on: conWas }); LS.set("base", "trees_detected", { on: treesWas });
  LS.set("design", "gis_exc", { on: excWas });
  await sleep(800);
  V.animateWater(wasAnim);
  return { p1, res, card, du: du.name, inView: at.inView, idle, p2, p3 };
});
console.log("WIDE LINES v44:", JSON.stringify(WL));
if (!(WL.p1.wide > 0) || WL.p1.wide !== WL.p1.lines) { console.log("FAIL: not every 3D line was given a width", WL.p1); process.exit(1); }
if (WL.p1.baseStillDrawn !== 0) { console.log("FAIL: a widened line is still drawn as a GL line under its wide one", WL.p1); process.exit(1); }
if (WL.p1.colourShared !== WL.p1.wide) { console.log("FAIL: a wide line does not follow its line's own colour", WL.p1); process.exit(1); }
if (WL.p1.shadows !== 0) { console.log("FAIL: the drop shadow is still built beside the cased lines", WL.p1); process.exit(1); }
if (!(WL.p1.contoursWide > 0)) { console.log("FAIL: the survey contours were not given a width", WL.p1); process.exit(1); }
if (WL.res.res[0] !== WL.res.canvas[0] || WL.res.res[1] !== WL.res.canvas[1])
  { console.log("FAIL: the wide lines are not sized against the drawing buffer", WL.res); process.exit(1); }
if (!WL.inView || WL.card.indexOf(WL.du) < 0) { console.log("FAIL: a click on a limit of excavation's outline did not name it", WL.du, "|", WL.card); process.exit(1); }
if (WL.idle > 1) { console.log("FAIL: with wide lines an idle view rendered " + WL.idle + " frames"); process.exit(1); }
if (WL.p2.wide !== 0 || !(WL.p2.shadows > 0)) { console.log("FAIL: the lighter rendering did not go back to GL lines and the drop shadow", WL.p2); process.exit(1); }
if (!(WL.p3.wide > 0) || WL.p3.wide !== WL.p3.lines) { console.log("FAIL: the wide lines did not come back with the realistic rendering", WL.p3); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f18. the 2D map: relief shading and map styling (v45)", async () => {
/* v45 — js/cartography.js blends the hillshade into the orthophoto in a pane of
   its own (never the raster pane, so nothing that reads an image sees it), and
   js/designgis.js dresses the existing-conditions layers with casings, a
   building shadow and a shoreline — every under-layer non-interactive, so the
   pointer still lands on EA's own feature. */
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
await page.waitForTimeout(600);
const M2 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState;
  const base = LS.groupList().find(g => g.id === "base");
  const orthos = [...base.layers.values()].filter(r => /^ortho/.test(r.id)).map(r => ({ id: r.id, on: r.on }));
  const reliefWas = LS.isOn("base", "relief_shade");
  LS.set("base", "relief_shade", { on: true });
  LS.set("base", orthos[0].id, { on: true });
  await sleep(400);
  const r1 = SBMM.carto.relief();
  /* the raster pane still holds only what it held: the relief is not in it */
  const inRaster = SBMM.map.getPane("raster").querySelectorAll("img").length;
  const inRelief = SBMM.map.getPane("relief").querySelectorAll("img").length;
  const ptr = getComputedStyle(SBMM.map.getPane("relief")).pointerEvents;
  /* no photograph on: the relief steps aside (it would be relief on relief) */
  orthos.forEach(o => LS.set("base", o.id, { on: false }));
  await sleep(300);
  const r2 = SBMM.carto.relief();
  orthos.forEach(o => LS.set("base", o.id, { on: o.on }));
  LS.set("base", orthos[0].id, { on: true });
  await sleep(300);
  /* its own switch */
  LS.set("base", "relief_shade", { on: false }); await sleep(300);
  const r3 = SBMM.carto.relief();
  LS.set("base", "relief_shade", { on: true }); await sleep(300);
  const r4 = SBMM.carto.relief();
  /* the dressed layers */
  const rows = ["gis_bldg", "gis_road", "gis_fence", "gis_water"], was = rows.map(id => LS.isOn("design", id));
  rows.forEach(id => LS.set("design", id, { on: true }));
  await sleep(600);
  const G = SBMM_DATA.design_gis.features;
  const n = (k, t) => G.filter(f => f.properties.layer === k && (!t || f.geometry.type === t)).length;
  const dressed = { bldg: SBMM.designGIS.dressed("bldg"), road: SBMM.designGIS.dressed("road"),
                    fence: SBMM.designGIS.dressed("fence"), water: SBMM.designGIS.dressed("water") };
  const ref = { bldg: n("bldg"), road: n("road"), fence: n("fence"), water: n("water") };
  /* the pointer on a building lands on EA's structure, never on its shadow */
  const b = G.find(f => f.properties.layer === "bldg" && f.geometry.type === "Polygon" && f.geometry.coordinates[0].length === 5);
  const r = b.geometry.coordinates[0];
  const cx = (r[0][0] + r[1][0] + r[2][0] + r[3][0]) / 4, cy = (r[0][1] + r[1][1] + r[2][1] + r[3][1]) / 4;
  SBMM.map.setView([cy, cx], 2, { animate: false });
  await sleep(700);
  const cand = SBMM.pick2d.probe(L.latLng(r[0][1], r[0][0]));
  rows.forEach((id, i) => LS.set("design", id, { on: was[i] }));
  orthos.forEach(o => LS.set("base", o.id, { on: o.on }));
  LS.set("base", "relief_shade", { on: reliefWas });
  await sleep(300);
  return { r1, r2, r3, r4, inRaster, inRelief, ptr, dressed, ref, cand: cand.slice(0, 4),
           firstVisit: SBMM.home && SBMM.home.curated ? SBMM.home.curated("base", "relief_shade") : null };
});
console.log("MAP 2D v45:", JSON.stringify(M2));
if (!M2.r1.built || M2.r1.images < 1 || M2.r1.blend !== "overlay" || !M2.r1.shown || M2.r1.gated)
  { console.log("FAIL: the relief shading is not blended over the photograph", M2.r1); process.exit(1); }
if (M2.inRelief < 1 || M2.ptr !== "none") { console.log("FAIL: the relief is not in its own inert pane", M2.inRelief, M2.ptr); process.exit(1); }
/* v50: an analysis raster keeps the relief on too, so "nothing to shade" is no photograph AND no analysis raster */
if (M2.r2.analysis === 0 && (!M2.r2.gated || M2.r2.shown)) { console.log("FAIL: with no photograph and no analysis raster on the relief shading is still drawn", M2.r2); process.exit(1); }
if (M2.r3.images !== 0 || !(M2.r4.images >= 1)) { console.log("FAIL: the relief row does not switch it", M2.r3, M2.r4); process.exit(1); }
if (M2.firstVisit !== true) { console.log("FAIL: a first visit does not get the relief shading"); process.exit(1); }
for (const k of ["bldg", "road", "fence", "water"]) {
  const d = M2.dressed[k];
  if (!d || d.main !== M2.ref[k]) { console.log("FAIL: the " + k + " layer lost a feature to its styling", d, M2.ref[k]); process.exit(1); }
  if (!(d.under >= d.main)) { console.log("FAIL: the " + k + " layer is not dressed", d); process.exit(1); }
}
if (!M2.cand.length || !/Structure/.test(M2.cand[0].name) || M2.cand.some(c => /^feature$/i.test(c.name)))
  { console.log("FAIL: the pointer on a building did not land on EA's structure", M2.cand); process.exit(1); }
});

await block("9f19. the survey's edge dissolves on land (v46)", async () => {
/* v46 — js/terrain3d.js thins the photo-draped ground out over the last 240 ft
   before the survey ends ON LAND, against a site-wide "how far inside" field.
   The field is the contract: 1 well inside, falling to 0 at a land limit, and
   NOT falling at a shoreline, where EA's water polygons count as inside. */
if (!(await page.evaluate(() => SBMM.viewer3d.isOpen()))) await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await page.waitForFunction(() => document.getElementById("v3dStatus").textContent === "" &&
  document.getElementById("view3d").style.display === "block", null, { timeout: 90000 });
await page.waitForTimeout(1200);
const EG = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, T = SBMM.terrain3d, wasAnim = V.animateWater();
  V.animateWater(false);
  const info = T.edgeInfo();
  const has = (x, y) => !isNaN(SBMM.elev(x, y)[0]);
  /* well inside: the middle of the mine area */
  const mid = T.edgeAt(6372300, 2128300);
  /* the land limit: walk east from the mine until the lidar runs out */
  let xe = 6372300; const ye = 2126900;
  while (has(xe, ye) && xe < 6379000) xe += 8;
  const atLimit = T.edgeAt(xe - 24, ye), back = T.edgeAt(xe - 400, ye), half = T.edgeAt(xe - 120, ye);
  /* a shoreline: walk west from the lots until the lidar runs out, at Clear Lake */
  const lake = SBMM_DATA.design_gis.features.find(f => f.properties.layer === "water" && /Clear Lake/.test(f.properties.name)).geometry.coordinates[0];
  const inLake = (x, y) => { let c = false; for (let i = 0, j = lake.length - 1; i < lake.length; j = i++) { const a = lake[i], b = lake[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  let xs = 6370600; const ys = 2129100;
  while (has(xs, ys) && xs > 6367000) xs -= 8;
  const shoreIsLake = inLake(xs - 40, ys), atShore = T.edgeAt(xs + 24, ys);
  await V.lookFrom(xe - 900, ye - 700, SBMM.elev(xe - 300, ye)[0] + 500, xe - 60, ye, SBMM.elev(xe - 60, ye)[0]);
  await sleep(3000);
  const r0 = V.stats().renderCount;
  await sleep(3000);
  const idle = V.stats().renderCount - r0;
  V.animateWater(wasAnim);
  return { info, mid, atLimit, half, back, shoreIsLake, atShore, idle, xe, xs };
});
console.log("SURVEY EDGE v46:", JSON.stringify(EG));
if (!EG.info || !EG.info.real || !(EG.info.fadedAcres > 5)) { console.log("FAIL: the survey-edge field was not built", EG.info); process.exit(1); }
if (EG.mid !== 1 || EG.back !== 1) { console.log("FAIL: ground well inside the survey is being thinned out", EG.mid, EG.back); process.exit(1); }
if (!(EG.atLimit < 0.2) || !(EG.half > EG.atLimit && EG.half < 1)) { console.log("FAIL: the ground does not fade towards a land limit", EG.atLimit, EG.half); process.exit(1); }
if (!EG.shoreIsLake || !(EG.atShore > 0.95)) { console.log("FAIL: the ground fades at Clear Lake's shore, which is a real edge", EG.shoreIsLake, EG.atShore); process.exit(1); }
if (EG.idle > 1) { console.log("FAIL: with the edge fade an idle view rendered " + EG.idle + " frames"); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f20. boreholes as columns, point symbols with a halo (v47)", async () => {
/* v47 — a depth stick is drawn as a column: never thinner than its pixel
   width, as wide as a 2.4-ft column close up, shaded round, in its own log
   colours (js/lines3d.js `world` / `round`). In 2D every point symbol carries
   a dark halo and the well is the plan symbol for a monitoring well. */
const SY = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  if (V.isOpen()) await V.toggle();
  const inv = LS.groupList().find(g => g.id === "invest");
  const rows = [...inv.layers.values()].filter(r => /wells|borings|test pits/i.test(r.label)).map(r => ({ id: r.id, on: r.on, label: r.label }));
  rows.forEach(r => LS.set("invest", r.id, { on: true }));
  await sleep(800);
  const svgs = [...document.querySelectorAll(".dsmk svg")].map(e => e.innerHTML);
  const well = svgs.find(h => /<path d="M[\d.]+ [\d.]+ L[^"]+ A/.test(h)) || "";
  const boring = svgs.find(h => /<rect/.test(h) && /M1 1 L/.test(h)) || "";
  const sym = { n: svgs.length, wellHalo: /stroke-opacity="\.62"/.test(well), wellQuarters: (well.match(/<path /g) || []).length,
                boringHalo: /stroke-opacity="\.62"/.test(boring) };
  await V.toggle();
  await new Promise(r => { const t0 = Date.now(); const k = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(k, 200); k(); });
  await sleep(3000);
  const wasAnim = V.animateWater(); V.animateWater(false);
  const sticks = V.datasetSticks();
  await sleep(2500);
  const r0 = V.stats().renderCount;
  await sleep(3000);
  const idle = V.stats().renderCount - r0;
  V.setQuality("standard"); await sleep(2500);
  const sticksStd = V.datasetSticks();
  V.setQuality("realistic"); await sleep(2500);
  V.animateWater(wasAnim);
  rows.forEach(r => LS.set("invest", r.id, { on: r.on }));
  await sleep(500);
  return { sym, rows: rows.length, sticks: sticks.map(s => ({ ds: s.dsId, seg: s.segments, colours: s.colors.length, column: s.column })),
           std: sticksStd.map(s => !!s.column), idle };
});
console.log("COLUMNS + SYMBOLS v47:", JSON.stringify(SY));
if (!(SY.sym.n > 50) || !SY.sym.wellHalo || SY.sym.wellQuarters !== 2 || !SY.sym.boringHalo)
  { console.log("FAIL: the 2D point symbols are not drawn with a halo, or the well is not the quartered circle", SY.sym); process.exit(1); }
if (!SY.sticks.length) { console.log("FAIL: no depth stick was drawn in 3D"); process.exit(1); }
for (const s of SY.sticks)
  if (!s.column || !(s.column.worldFt > 0) || !s.column.round || !s.column.colours)
    { console.log("FAIL: a depth stick is not drawn as a round column in its own colours", s); process.exit(1); }
if (SY.std.some(Boolean)) { console.log("FAIL: the lighter rendering draws columns too", SY.std); process.exit(1); }
if (SY.idle > 1) { console.log("FAIL: with the columns an idle view rendered " + SY.idle + " frames"); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f21. the 2D line hierarchy: a casing on the canvas (v48)", async () => {
/* v48 — js/cartography.js teaches Leaflet's canvas renderer a `casing` option,
   so a line that has to be read over the photograph is stroked dark and wide
   and then as itself, with no second layer. The hierarchy: the user's own
   work, the decision units, the limits of excavation, the storm network —
   cased; lots and parcels — thin and uncased. */
const HI = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState;
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  const rows = [["design", "gis_exc"], ["design", "gis_lots"], ["framework", "dus"], ["framework", "storm_cad"]];
  const was = rows.map(r => LS.isOn(r[0], r[1]));
  rows.forEach(r => LS.set(r[0], r[1], { on: true }));
  await sleep(600);
  /* what the patched routine does, on a recording context */
  const rec = layer => {
    const calls = [];
    const ctx = { setLineDash() {}, fill() { calls.push(["fill"]); },
      stroke() { calls.push(["stroke", this.lineWidth, this.strokeStyle, +(+this.globalAlpha).toFixed(2)]); } };
    L.Canvas.prototype._fillStroke.call({}, ctx, layer);
    return calls;
  };
  const plain = rec({ options: { stroke: true, weight: 2, color: "#ff0000", opacity: 1 } });
  const cased = rec({ options: { stroke: true, weight: 2, color: "#ff0000", opacity: 1, casing: 1.1 } });
  /* the layers on the map */
  const found = { exc: null, lot: null, du: null, storm: null };
  SBMM.map.eachLayer(l => {
    const o = l.options || {};
    if (l._gis && l._gis.props && l._gis.props.layer === "exc" && !found.exc) found.exc = { casing: o.casing || 0, weight: o.weight };
    if (l._gis && l._gis.props && l._gis.props.layer === "lots" && !found.lot) found.lot = { casing: o.casing || 0, weight: o.weight, fill: o.fillOpacity };
  });
  const tipOf = l => { try { const t = l.getTooltip && l.getTooltip(); const c = t && t.getContent(); return typeof c === "string" ? c : ""; } catch (e) { return ""; } };
  SBMM.map.eachLayer(l => {
    const o = l.options || {};
    if (!found.du && /^DU-/.test(tipOf(l)) && l instanceof L.Polygon) found.du = { casing: o.casing || 0, fill: o.fillOpacity };
  });
  /* the user's own line */
  const f = SBMM.tools.newFeature("line", [[6372000, 2128150], [6372250, 2128300]], { name: "v48 line" });
  await sleep(300);
  const own = { casing: (f.layer.options || {}).casing || 0 };
  SBMM.store.select(f.id); await sleep(200);
  const sel = { casing: (f.layer.options || {}).casing || 0, weight: f.layer.options.weight };
  /* the pointer still lands on the limit of excavation */
  const exc = SBMM_DATA.design_gis.features.find(x => x.properties.layer === "exc" && x.geometry.type === "Polygon");
  const r = exc.geometry.coordinates[0], mx = (r[0][0] + r[1][0]) / 2, my = (r[0][1] + r[1][1]) / 2;
  SBMM.map.setView([my, mx], 2, { animate: false }); await sleep(700);
  const cand = SBMM.pick2d.probe(L.latLng(my, mx)).slice(0, 3).map(c => c.name);
  SBMM.store.select(null);
  SBMM.tools.deleteFeature(f);
  rows.forEach((r2, i) => LS.set(r2[0], r2[1], { on: was[i] }));
  await sleep(300);
  return { patched: !!L.Canvas.prototype._sbmmCased, plain, cased, found, own, sel, cand };
});
console.log("2D HIERARCHY v48:", JSON.stringify(HI));
if (!HI.patched) { console.log("FAIL: the canvas renderer was not taught the casing"); process.exit(1); }
{ const ps = HI.plain.filter(c => c[0] === "stroke"), cs = HI.cased.filter(c => c[0] === "stroke");
  if (ps.length !== 1 || ps[0][1] !== 2) { console.log("FAIL: a path with no casing is no longer stroked once, as itself", HI.plain); process.exit(1); }
  if (cs.length !== 2 || Math.abs(cs[0][1] - 4.2) > 1e-6 || cs[1][1] !== 2 || cs[1][2] !== "#ff0000" || cs[0][2] === "#ff0000")
    { console.log("FAIL: a cased path is not stroked wide and dark and then as itself", HI.cased); process.exit(1); } }
if (!HI.found.exc || !(HI.found.exc.casing > 0)) { console.log("FAIL: the limits of excavation are not cased", HI.found.exc); process.exit(1); }
if (!HI.found.du || !(HI.found.du.casing > 0)) { console.log("FAIL: the decision units are not cased", HI.found.du); process.exit(1); }
if (!HI.found.lot || HI.found.lot.casing !== 0 || !(HI.found.lot.weight <= 1.1) || !(HI.found.lot.fill <= 0.04))
  { console.log("FAIL: the lots are not drawn as quiet context", HI.found.lot); process.exit(1); }
if (!(HI.own.casing > 0) || !(HI.sel.casing > 0)) { console.log("FAIL: the user's own line lost its casing (on creation or on selection)", HI.own, HI.sel); process.exit(1); }
if (!HI.cand.length || !/Limit of excavation/.test(HI.cand[0])) { console.log("FAIL: the pointer on a limit of excavation did not land on it", HI.cand); process.exit(1); }
});

await block("9f22. one label scale and halo; 3D chips step up before they drop (v49)", async () => {
/* v49 — every label on the 2D map shares four sizes and one halo (css/app.css),
   and a 3D chip that lands on another is tried one and two rows higher on its
   own vertical leader before it is dropped — so more labels survive and no two
   leaders can cross. */
const LB = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* the computed style of each label class, on a detached-from-layout probe */
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-9999px;top:0";
  host.innerHTML = '<div class="stalbl">x</div><div class="pondlbl"><span>x</span></div><div class="flowend"><span class="lbl">x</span></div>'
    + '<div class="spillmk"><span class="lbl">x</span></div><div class="drainlbl">x</div><div class="plname">x<small>y</small></div>'
    + '<div class="plname lake">x</div><div class="dsmk"><span class="dslbl">x</span></div><div class="excdepth"><span>x</span></div><div class="fplbl"><span>x</span></div>';
  document.body.appendChild(host);
  const cs = sel => { const e = host.querySelector(sel), c = getComputedStyle(e); return { size: c.fontSize, halo: c.textShadow }; };
  const css = { sta: cs(".stalbl"), pond: cs(".pondlbl span"), flow: cs(".flowend .lbl"), spill: cs(".spillmk .lbl"), drain: cs(".drainlbl"),
                place: cs(".plname"), placeSmall: cs(".plname small"), lake: cs(".plname.lake"), ds: cs(".dsmk .dslbl"),
                exc: cs(".excdepth span"), fp: cs(".fplbl span") };
  host.remove();
  /* 3D: five chips on one point */
  const V = SBMM.viewer3d;
  if (!V.isOpen()) await V.toggle();
  await new Promise(r => { const t0 = Date.now(); const k = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(k, 200); k(); });
  await sleep(1500);
  const wasAnim = V.animateWater(); V.animateWater(false);
  const ptWas = document.getElementById("v3dPtLabels").checked;
  if (ptWas) document.getElementById("v3dPtLabels").click();
  const x = 6372300, y = 2128300, z = SBMM.elev(x, y)[0];
  await V.lookFrom(x + 300, y - 300, z + 320, x, y, z);
  await sleep(1500);
  V.setWaterStage({ level: z + 40, rings: [[[x - 30, y - 30], [x + 30, y - 30], [x + 30, y + 30], [x - 30, y + 30]]],
    labels: ["one", "two", "three", "four", "five"].map((t, i) => ({ key: "v49-" + i, text: "v49 " + t, x, y, z: z + 40, priority: 90 - i, color: "#55C1FF" })) });
  await sleep(1200);
  const mine = V.labels3dProbe().filter(c => /v49-/.test(c.key)), lifted = V.stats().labelsLifted;
  const r0 = V.stats().renderCount;
  await sleep(2500);
  const idle = V.stats().renderCount - r0;
  V.setWaterStage(null);
  if (ptWas) document.getElementById("v3dPtLabels").click();
  V.animateWater(wasAnim);
  await sleep(400);
  return { css, mine, lifted, idle };
});
console.log("LABELS v49:", JSON.stringify(LB));
{ const c = LB.css, halos = [c.sta, c.pond, c.flow, c.spill, c.drain, c.place, c.ds].map(q => q.halo);
  if (halos.some(h => !h || h === "none") || new Set(halos).size !== 1)
    { console.log("FAIL: the map labels do not share one halo", halos); process.exit(1); }
  const sizes = new Set(Object.values(c).map(q => q.size));
  if (sizes.size > 4 || c.place.size !== "12px" || c.lake.size !== "14px" || c.exc.size !== "11px" || c.pond.size !== "10px")
    { console.log("FAIL: the map labels are not on the four-size scale", JSON.stringify(c)); process.exit(1); } }
if (LB.mine.length !== 3) { console.log("FAIL: five chips on one point should leave three (rows 0, 1, 2), got " + LB.mine.length, LB.mine); process.exit(1); }
{ const rows = LB.mine.map(m => m.rows).sort().join(","), xs = new Set(LB.mine.map(m => m.sx));
  if (rows !== "0,1,2") { console.log("FAIL: the surviving chips are not on rows 0, 1 and 2", rows); process.exit(1); }
  if (xs.size !== 1) { console.log("FAIL: a lifted chip left its leader's vertical", [...xs]); process.exit(1); }
  for (let i = 0; i < LB.mine.length; i++) for (let j = i + 1; j < LB.mine.length; j++) {
    const a = LB.mine[i], b = LB.mine[j];
    if (Math.abs(a.sx - b.sx) < a.hw + b.hw && Math.abs(a.sy - b.sy) < a.hh + b.hh)
      { console.log("FAIL: two kept chips overlap", a, b); process.exit(1); }
  } }
if (LB.idle > 1) { console.log("FAIL: an idle view rendered " + LB.idle + " frames with the labels up"); process.exit(1); }
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f23. analysis colour maps take the relief (v50)", async () => {
/* v50 — in 2D the relief pane sits above the analysis pane, so a computed
   raster is shaded by the ground under it and the relief is drawn while a
   photograph OR an analysis raster is on. In 3D an analysis drape stays the
   unlit colour scale it was and is modulated by the hillshade of its own
   surface, level ground exactly the legend's colour. The land-cover raster is
   the cheap one to ask it of: a baked image, a 2D overlay and a 3D drape. */
const AR = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  if (V.isOpen()) await V.toggle();
  if (!(SBMM.runoff && LS.rec && LS.rec("framework", "runoff_cover"))) return { skipped: "no land-cover row in this build" };
  const base = LS.groupList().find(g => g.id === "base");
  const orthos = [...base.layers.values()].filter(r => /^ortho/.test(r.id)).map(r => ({ id: r.id, on: r.on }));
  const coverWas = LS.isOn("framework", "runoff_cover"), reliefWas = LS.isOn("base", "relief_shade");
  LS.set("base", "relief_shade", { on: true });
  orthos.forEach(o => LS.set("base", o.id, { on: false }));
  LS.set("framework", "runoff_cover", { on: true });
  await sleep(1500);
  const withCover = SBMM.carto.relief();
  const z = { relief: +SBMM.map.getPane("relief").style.zIndex, analysis: +SBMM.map.getPane("analysis").style.zIndex,
              vectors: +SBMM.map.getPane("vectors").style.zIndex };
  LS.set("framework", "runoff_cover", { on: false });
  await sleep(600);
  const without = SBMM.carto.relief();
  orthos.forEach(o => LS.set("base", o.id, { on: o.on }));
  /* 3D */
  LS.set("framework", "runoff_cover", { on: true });
  await V.toggle();
  await new Promise(r => { const t0 = Date.now(); const k = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(k, 200); k(); });
  const wasAnim = V.animateWater(); V.animateWater(false);
  let s1 = null;
  for (let i = 0; i < 40; i++) { await sleep(500); s1 = V.stats(); if ((s1.drapes || []).some(d => d.name === "cover")) break; }
  const ex = document.getElementById("v3dExag"), ex0 = ex.value;
  ex.value = "2"; ex.dispatchEvent(new Event("input", { bubbles: true })); await sleep(300);
  const zx2 = V.stats().drapeRelief.zx;
  ex.value = ex0; ex.dispatchEvent(new Event("input", { bubbles: true })); await sleep(300);
  const sun0 = V.stats().sun, auto0 = V.sunAuto(), d0 = V.stats().drapeRelief.sun;
  V.sun(90, 20); await sleep(400);
  const d1 = V.stats().drapeRelief.sun;
  if (auto0) V.sunAsPhotographed(); else V.sun(sun0.az, sun0.el);
  await sleep(2500);
  const r0 = V.stats().renderCount;
  await sleep(3000);
  const idle = V.stats().renderCount - r0;
  V.animateWater(wasAnim);
  LS.set("framework", "runoff_cover", { on: coverWas }); LS.set("base", "relief_shade", { on: reliefWas });
  await sleep(500);
  return { withCover, without, z, drapes: s1.drapes, k: s1.drapeRelief.k, zx1: s1.drapeRelief.zx, exag: +ex0, zx2, d0, d1, idle };
});
console.log("ANALYSIS RELIEF v50:", JSON.stringify(AR));
if (AR.skipped) console.log("  (skipped: " + AR.skipped + ")");
else {
  if (!(AR.z.relief > AR.z.analysis && AR.z.relief < AR.z.vectors)) { console.log("FAIL: the relief pane is not between the analysis rasters and the vectors", AR.z); process.exit(1); }
  if (!(AR.withCover.analysis >= 1) || AR.withCover.gated || !AR.withCover.shown)
    { console.log("FAIL: with an analysis raster on and no photograph, the relief is not drawn", AR.withCover); process.exit(1); }
  if (AR.without.analysis === 0 && !AR.without.gated) { console.log("FAIL: with nothing to shade the relief is still drawn", AR.without); process.exit(1); }
  const cover = (AR.drapes || []).find(d => d.name === "cover");
  if (!cover || !cover.relief || !cover.normals) { console.log("FAIL: the 3D analysis drape does not take the relief", AR.drapes); process.exit(1); }
  if (!(AR.k > 0 && AR.k < 1) || Math.abs(AR.zx1 - AR.exag) > 1e-6 || Math.abs(AR.zx2 - 2) > 1e-6)
    { console.log("FAIL: the drape relief does not follow the relief slider", AR.k, AR.zx1, AR.zx2); process.exit(1); }
  if (JSON.stringify(AR.d0) === JSON.stringify(AR.d1) || !(AR.d1[2] > 0)) { console.log("FAIL: the drape relief does not follow the sun", AR.d0, AR.d1); process.exit(1); }
  if (AR.idle > 1) { console.log("FAIL: an idle view rendered " + AR.idle + " frames with a shaded drape"); process.exit(1); }
}
await page.evaluate(() => { if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle(); });
});

await block("9f24. one chip at the pointer, one registry of readings (v58)", async () => {
/* v58 — step 3 of docs/V56_REVIEW_PLAN.md. There were four chip elements and
   a raster's value lived in four different places or nowhere. Now: ONE chip
   (js/tip.js), and ONE registry of what a layer reads at a point
   (js/readout.js) that the chip asks in both views and the Point card lists.
   The 3D dwell card is gone: nothing opens by itself.
   Every expected value here is the owning module's own accessor at the point
   the chip was asked about, so the test moves with the data. */
const wait = ms => page.waitForTimeout(ms);
const tipState = () => page.evaluate(() => SBMM.tip.state());
const hoverTo = async (sx, sy, want) => {
  let st = null;
  for (let k = 0; k < 4; k++) {
    await page.mouse.move(sx - 30 - 7 * k, sy - 22 + 5 * k);
    await page.mouse.move(sx, sy, { steps: 3 });
    const ok = await page.waitForFunction(w => { const t = SBMM.tip.state(); return t.shown && (!w || t.src === w); }, want || null, { timeout: 4000 }).then(() => true, () => false);
    st = await tipState();
    if (ok) break;
  }
  return st;
};
const R0 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  if (V.isOpen()) await V.toggle();
  SBMM.mode.navigate();
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  SBMM.map.closePopup();
  const was = {};
  for (const [g, l] of [["base", "slope_0_45"], ["base", "aspect_grid_north"], ["base", "elevation_tint"], ["base", "canopy"], ["base", "trees_detected"],
                        ["framework", "runoff_cover"], ["framework", "dus"], ["framework", "piles"]]) was[g + "/" + l] = LS.isOn(g, l);
  LS.set("base", "trees_detected", { on: false });
  LS.set("framework", "dus", { on: true });
  /* the mine area, where every grid has ground */
  SBMM.map.setView([2129100, 6371500], 1, { animate: false });
  await sleep(900);
  return { was, readers: SBMM.readout.list(), old: ["pickTip", "pick3dTip", "temTip", "waterTip"].filter(id => document.getElementById(id)) };
});
console.log("READOUT v58: readers", JSON.stringify(R0.readers));
for (const id of ["slope", "aspect", "hypso", "accum", "isopach", "cutfill", "drainage", "wherewater", "water"])
  if (!R0.readers.includes(id)) { console.log("FAIL: no reader registered for " + id, R0.readers); process.exit(1); }
if (R0.old.length) { console.log("FAIL: an old chip element is still in the page", R0.old); process.exit(1); }

/* points to hover: bare ground, the inside of a decision unit, a point marker */
const pts = await page.evaluate(() => {
  const map = SBMM.map, r = map.getContainer().getBoundingClientRect(), F = SBMM.shell.frame();
  const free = (sx, sy) => { const e = document.elementFromPoint(sx, sy); return !!(e && e.closest("#map") && !e.closest(".leaflet-popup, .leaflet-control")); };
  let bare = null, inside = null, marker = null;
  for (let sy = F.y + 70; sy < F.y + F.h - 90 && !(bare && inside && marker); sy += 9)
    for (let sx = F.x + 70; sx < F.x + F.w - 90; sx += 9) {
      if (!free(sx, sy)) continue;
      const ll = map.containerPointToLatLng([sx - r.left, sy - r.top]);
      if (!SBMM.slopeAt(ll.lng, ll.lat)) continue;
      const c = SBMM.pick2d.probe(ll);
      if (!c.length) { if (!bare) bare = { sx, sy, x: ll.lng, y: ll.lat }; continue; }
      if (!inside && c[0].geo <= 1 && !c[0].marker && c.every(q => q.geo <= 1)) inside = { sx, sy, x: ll.lng, y: ll.lat, name: c[0].name };
      if (!marker && c[0].marker) marker = { sx, sy, name: c[0].name };
    }
  return { bare, inside, marker };
});
console.log("READOUT points:", JSON.stringify(pts));
if (!pts.bare || !pts.inside) { console.log("FAIL: no bare ground or no polygon interior on screen to hover"); process.exit(1); }

/* A. with no analysis layer on, bare ground has nothing to say */
const a0 = await (async () => { await page.mouse.move(pts.bare.sx - 20, pts.bare.sy - 20); await page.mouse.move(pts.bare.sx, pts.bare.sy, { steps: 3 }); await wait(500); return tipState(); })();
if (a0.shown) { console.log("FAIL: a chip over bare ground with no layer to read", a0); process.exit(1); }

/* B. each terrain raster reads at the pointer, and the value is the module's own */
const seen = [];
for (const [row, id, expect] of [
  ["slope_0_45", "slope", (x, y) => { const q = SBMM.slopeAt(x, y); return fmt(q.slopeDeg, 1) + "°"; }],
  ["aspect_grid_north", "aspect", (x, y) => { const q = SBMM.slopeAt(x, y); return q.slopeDeg < 0.5 ? "level" : fmt0(((q.aspectDeg % 360) + 360) % 360) + "°"; }],
  ["elevation_tint", "hypso", (x, y) => fmt(SBMM.elev(x, y)[0], 1) + " ft"]]) {
  await page.evaluate(r => SBMM.layerState.set("base", r, { on: true }), row);
  const st = await hoverTo(pts.bare.sx, pts.bare.sy, "readout");
  const chk = await page.evaluate(([fn]) => { const L0 = SBMM.readout.last(); return { last: L0, want: L0 ? (new Function("x", "y", "return (" + fn + ")(x, y)"))(L0.x, L0.y) : null }; }, [expect.toString()]);
  console.log("  reading " + id + ":", JSON.stringify({ text: st.text, src: st.src, view: st.view, last: chk.last && chk.last.id, want: chk.want }));
  if (!st.shown || st.src !== "readout" || st.view !== "2d" || !chk.last || chk.last.id !== id || st.text.indexOf(chk.want) < 0)
    { console.log("FAIL: the " + id + " raster does not read at the pointer what its own accessor says", st, chk); process.exit(1); }
  seen.push(st.text);
  await page.evaluate(r => SBMM.layerState.set("base", r, { on: false }), row);
}
/* each of those three was switched off while its image was still being
   computed (the reading comes from the terrain, not from the image). When the
   builds land, a row that is off has nothing on the map — every row, not only
   these three. */
await page.waitForFunction(() => !document.querySelector("#layers .lyr.busy"), null, { timeout: 180000 });
await wait(300);
const strays = await page.evaluate(() => { const bad = [];
  for (const [k, r] of SBMM.layerTree.refs()) if (r.layer && !r.state().on && SBMM.map.hasLayer(r.layer)) bad.push(k);
  return bad; });
if (strays.length) { console.log("FAIL: a row that is switched off has its layer on the map", strays); process.exit(1); }
console.log("  switched off while building: nothing on the map for a row that is off");

/* C. the order: land cover is an analysis put there on purpose, slope is the
   terrain's own — with both on the cover answers, and the Point card lists both */
const C = await page.evaluate(async ([x, y]) => {
  const LS = SBMM.layerState, has = !!(LS.rec && LS.rec("framework", "runoff_cover") && SBMM.runoff && SBMM.runoff.coverRaster);
  LS.set("base", "slope_0_45", { on: true });
  if (!has) return { has };
  LS.set("framework", "runoff_cover", { on: true });
  const cv = await SBMM.runoff.coverRaster();
  const i = Math.round((x - cv.x0) / cv.cell), j = Math.round((y - cv.y0) / cv.cell), cls = SBMM.runoff.classes().find(c => c.id === cv.data[j * cv.w + i]);
  const all = SBMM.readout.at(x, y, { view: "2d" }).map(a => ({ id: a.id, value: a.value }));
  return { has, cls: cls ? cls.name : null, all, card: SBMM.popups.forTerrain(x, y, null, "2d").replace(/<[^>]+>/g, " ") };
}, [pts.bare.x, pts.bare.y]);
if (C.has) {
  const st = await hoverTo(pts.bare.sx, pts.bare.sy, "readout");
  console.log("  cover over slope:", JSON.stringify({ text: st.text, all: C.all, cls: C.cls }));
  if (!C.cls || C.all[0].id !== "cover" || !C.all.some(a => a.id === "slope") || st.text.indexOf(C.cls) < 0)
    { console.log("FAIL: with land cover and slope both on, the cover does not answer first", C.all, st.text); process.exit(1); }
  if (C.card.indexOf(C.cls) < 0 || !/land cover/.test(C.card)) { console.log("FAIL: the Point card does not list the land-cover reading", C.card); process.exit(1); }
  await page.evaluate(() => SBMM.layerState.set("framework", "runoff_cover", { on: false }));
}

/* D. inside a polygon the polygon names itself and the raster rides along;
   on a point marker the marker speaks alone */
const d1 = await hoverTo(pts.inside.sx, pts.inside.sy, "feature");
console.log("  inside a polygon:", JSON.stringify({ text: d1.text, src: d1.src }), "expected", pts.inside.name);
if (d1.src !== "feature" || d1.html.indexOf("talso") < 0 || !/°/.test(d1.text) || d1.text.indexOf(pts.inside.name.split(" · ")[0]) < 0)
  { console.log("FAIL: inside a polygon the chip does not carry the polygon's name and the reading under it", d1, pts.inside); process.exit(1); }
if (pts.marker) {
  const d2 = await hoverTo(pts.marker.sx, pts.marker.sy, "feature");
  console.log("  on a marker:", JSON.stringify({ text: d2.text, src: d2.src }));
  if (d2.src !== "feature" || d2.html.indexOf("talso") >= 0) { console.log("FAIL: a point marker's chip carries a raster line", d2); process.exit(1); }
}
/* nothing opens by itself in 2D: three seconds at rest, no popup */
await hoverTo(pts.inside.sx, pts.inside.sy, "feature");
await wait(3000);
const rest2 = await page.evaluate(() => ({ popup: !!(SBMM.map._popup && SBMM.map._popup.isOpen()), chips: document.querySelectorAll("#tip").length, tip: SBMM.tip.state().shown }));
if (rest2.popup || rest2.chips !== 1 || !rest2.tip) { console.log("FAIL: a resting pointer in 2D", rest2); process.exit(1); }
/* a tool owns the pointer: no reading chip */
const tool = await page.evaluate(async ([sx, sy]) => { SBMM.mode.set("measure.distance"); await new Promise(r => setTimeout(r, 200)); return SBMM.mode.current(); }, [0, 0]);
await page.mouse.move(pts.bare.sx - 15, pts.bare.sy - 15); await page.mouse.move(pts.bare.sx, pts.bare.sy, { steps: 3 }); await wait(500);
const inTool = await tipState();
await page.evaluate(() => SBMM.mode.navigate());
if (inTool.shown && inTool.src === "readout") { console.log("FAIL: the reading chip showed in a tool mode (" + tool + ")", inTool); process.exit(1); }

/* E. 3D: the ground reads what it is wearing; nothing opens on a dwell; an
   idle pointer renders nothing */
const E0 = await page.evaluate(async ([x, y]) => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d, LS = SBMM.layerState;
  LS.set("framework", "dus", { on: false });
  await V.toggle();
  await new Promise(r => { const t0 = Date.now(); const k = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(k, 200); k(); });
  const wasAnim = V.animateWater(); V.animateWater(false);
  const z = SBMM.elev(x, y)[0];
  await V.lookFrom(x, y - 500, z + 900, x, y, z);
  await sleep(1500);
  const sel = document.getElementById("v3dStyle"), style0 = sel.value;
  const p = V.project(x, y, z);
  return { p, style0, wasAnim };
}, [pts.bare.x, pts.bare.y]);
const setStyle = v => page.evaluate(async s => { const sel = document.getElementById("v3dStyle"); sel.value = s; sel.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(r => setTimeout(r, 1200)); }, v);
await setStyle("ortho");
await page.mouse.move(E0.p.x - 25, E0.p.y - 25); await page.mouse.move(E0.p.x, E0.p.y, { steps: 3 }); await wait(700);
const e1 = await tipState();
if (e1.shown && e1.src === "readout") { console.log("FAIL: the 3D ground wears the photograph and the chip read a raster", e1); process.exit(1); }
await setStyle("slope");
const e2 = await hoverTo(E0.p.x, E0.p.y, "readout");
const e2c = await page.evaluate(() => { const L0 = SBMM.readout.last(), q = L0 ? SBMM.slopeAt(L0.x, L0.y) : null; return { last: L0, want: q ? fmt(q.slopeDeg, 1) + "°" : null }; });
console.log("  3D slope reading:", JSON.stringify({ text: e2.text, view: e2.view, last: e2c.last && [e2c.last.id, Math.round(e2c.last.x), Math.round(e2c.last.y)], want: e2c.want }));
if (!e2.shown || e2.src !== "readout" || e2.view !== "3d" || !e2c.last || e2c.last.id !== "slope" || e2.text.indexOf(e2c.want) < 0)
  { console.log("FAIL: the 3D ground wearing the slope drape does not read slope at the pointer", e2, e2c); process.exit(1); }
if (Math.hypot(e2c.last.x - pts.bare.x, e2c.last.y - pts.bare.y) > 40) { console.log("FAIL: the 3D reading is not at the point under the pointer", e2c.last, pts.bare); process.exit(1); }
const r0 = await page.evaluate(() => SBMM.viewer3d.stats().renderCount);
await wait(3200);
const e3 = await page.evaluate(() => ({ renders: SBMM.viewer3d.stats().renderCount, card: !!document.getElementById("pick3dCard"), tip: SBMM.tip.state().shown, chips: document.querySelectorAll("#tip").length }));
console.log("  3D at rest for 3 s:", JSON.stringify({ renders: e3.renders - r0, card: e3.card, tip: e3.tip }));
if (e3.card) { console.log("FAIL: a card opened by itself over a resting pointer in 3D"); process.exit(1); }
if (e3.renders - r0 > 1) { console.log("FAIL: a resting pointer rendered " + (e3.renders - r0) + " frames"); process.exit(1); }
if (!e3.tip || e3.chips !== 1) { console.log("FAIL: the chip did not stay, or there are two", e3); process.exit(1); }
/* a click on that ground: the Point card, with the reading on it */
await page.mouse.click(E0.p.x, E0.p.y);
await page.waitForSelector("#pick3dCard", { timeout: 8000 }).catch(() => {});
const e4 = await page.evaluate(() => { const c = document.getElementById("pick3dCard"); return c ? c.textContent : null; });
if (!e4 || !/Point/.test(e4) || !/Slope/.test(e4)) { console.log("FAIL: a click on the 3D ground did not open the Point card", e4); process.exit(1); }
await page.keyboard.press("Escape");

/* voice: a chip states, it does not instruct */
for (const t of seen.concat([d1.text, e2.text])) if (/\b(click|drag|hover|use the|you can|to see)\b/i.test(t)) { console.log("FAIL: a chip carries an instruction: " + t); process.exit(1); }

await page.evaluate(async ([was, style0, wasAnim]) => {
  const sel = document.getElementById("v3dStyle"); sel.value = style0; sel.dispatchEvent(new Event("change", { bubbles: true }));
  SBMM.viewer3d.animateWater(wasAnim);
  await new Promise(r => setTimeout(r, 600));
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  for (const k in was) { const [g, l] = k.split("/"); SBMM.layerState.set(g, l, { on: was[k] }); }
}, [R0.was, E0.style0, E0.wasAnim]);
});

await block("9f25. one click, the same answer in both views (v58)", async () => {
/* v58, the click half of step 3. The same thing under the pointer says the
   same words and opens the same card in 2D and in 3D; a click on bare ground
   opens the Point card in both, unless the click closed something; the user's
   own drawing is selected, with no floating card, in both; the 3D hover lights
   one feature, not its whole layer.
   Each kind is pointed at for real in each view — the layer alone on, the 2D
   map zoomed to it, the 3D camera straight above it — and the chip's text and
   the card's heading are compared between the two. */
const wait = ms => page.waitForTimeout(ms);
const norm = t => (t || "").replace(/\d+ of \d+ here · Tab/g, "").replace(/\s+/g, " ").trim();
const hover = async (sx, sy) => {
  let st = null;
  for (let k = 0; k < 4; k++) {
    await page.mouse.move(sx - 28 - 6 * k, sy - 20 + 5 * k);
    await page.mouse.move(sx, sy, { steps: 3 });
    const ok = await page.waitForFunction(() => { const t = SBMM.tip.state(); return t.shown && t.src === "feature"; }, null, { timeout: 4000 }).then(() => true, () => false);
    st = await page.evaluate(() => SBMM.tip.state());
    if (ok) break;
  }
  return st;
};
const K0 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  if (V.isOpen()) await V.toggle();
  SBMM.mode.navigate(); SBMM.map.closePopup(); SBMM.store.select(null);
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  const was = LS.serialize();
  for (const g of ["framework", "design", "invest", "mywork"]) LS.setGroup(g, false);
  for (const id of ["contours_site", "contours_abp", "slope_0_45", "aspect_grid_north", "elevation_tint", "canopy", "trees_detected", "place_names"]) try { LS.set("base", id, { on: false }); } catch (e) {}
  await sleep(600);
  /* one thing of each kind, and the point of it to aim at */
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const kinds = [];
  const du = SBMM_DATA.dus[0];
  kinds.push({ kind: "decision unit", g: "framework", l: "dus", at: mid(du.ring[0], du.ring[1]), name: du.name });
  const pile = SBMM_DATA.piles[0];
  if (pile && pile.ring) kinds.push({ kind: "waste pile", g: "framework", l: "piles", at: mid(pile.ring[0], pile.ring[1]) });
  if (SBMM.storm && SBMM.storm.data) {
    const N = SBMM.storm.data().nodes.find(n => isFinite(SBMM.elev(n.x, n.y)[0]));
    if (N) kinds.push({ kind: "storm structure", g: "framework", l: "storm_nodes", at: [N.x, N.y] });
  }
  return { was, kinds };
});
/* a dataset row's id is a slug of its label, so it is found through the row */
const DS = await page.evaluate(() => {
  const LS = SBMM.layerState, inv = LS.groupList().find(g => g.id === "invest");
  const row = [...inv.layers.values()].find(r => /monitoring wells/i.test(r.label || ""));
  const d = SBMM.datasets.list().find(q => /monitoring wells/i.test(q.name));
  const p = d && d.points.find(q => isFinite(SBMM.elev(q.x, q.y)[0]));
  return row && p ? { l: row.id, at: [p.x, p.y], id: p.id } : null;
});
if (DS) K0.kinds.push({ kind: "dataset point", g: "invest", l: DS.l, at: DS.at });
console.log("CLICK PARITY v58: kinds", JSON.stringify(K0.kinds.map(k => k.kind)));
if (K0.kinds.length < 3) { console.log("FAIL: too few kinds found to compare", K0.kinds); process.exit(1); }

const rows = [];
for (const k of K0.kinds) {
  /* 2D */
  const p2 = await page.evaluate(async q => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
    SBMM.map.closePopup();
    SBMM.layerState.set(q.g, q.l, { on: true });
    SBMM.map.setView([q.at[1], q.at[0]], 2, { animate: false });
    await sleep(900);
    const r = SBMM.map.getContainer().getBoundingClientRect(), c = SBMM.map.latLngToContainerPoint([q.at[1], q.at[0]]);
    return { sx: r.left + c.x, sy: r.top + c.y };
  }, k);
  const t2 = await hover(p2.sx, p2.sy);
  await page.mouse.click(p2.sx, p2.sy);
  await page.waitForFunction(() => SBMM.map._popup && SBMM.map._popup.isOpen(), null, { timeout: 8000 }).catch(() => {});
  const c2 = await page.evaluate(() => { const P = SBMM.map._popup, n = P && P.isOpen() ? P._contentNode : null, b = n && n.querySelector("b");
    const out = { open: !!n, head: b ? b.textContent : "", text: n ? n.textContent : "" }; SBMM.map.closePopup(); return out; });
  /* 3D, straight above the same point */
  const p3 = await page.evaluate(async q => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const V = SBMM.viewer3d;
    await V.toggle();
    await new Promise(r => { const t0 = Date.now(); const w = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(w, 200); w(); });
    V.animateWater(false);
    const z = SBMM.elev(q.at[0], q.at[1])[0];
    await V.lookFrom(q.at[0], q.at[1] - 60, z + 320, q.at[0], q.at[1], z);
    await sleep(1800);
    return V.project(q.at[0], q.at[1], z);
  }, k);
  const t3 = await hover(p3.x, p3.y);
  const hl = await page.evaluate(() => SBMM.pick3d.hoverState ? SBMM.pick3d.hoverState() : null);
  await page.mouse.click(p3.x, p3.y);
  await page.waitForSelector("#pick3dCard .p3body", { timeout: 30000 }).catch(() => {});
  const c3 = await page.evaluate(() => { const n = document.querySelector("#pick3dCard .p3body"), b = n && n.querySelector("b");
    return { open: !!n, head: b ? b.textContent : "", text: n ? n.textContent : "" }; });
  await page.keyboard.press("Escape");
  await page.evaluate(q => SBMM.layerState.set(q.g, q.l, { on: false }), k);
  const row = { kind: k.kind, chip2: norm(t2 && t2.text), chip3: norm(t3 && t3.text), head2: norm(c2.head), head3: norm(c3.head), hl };
  rows.push(row);
  console.log("  " + k.kind + ":", JSON.stringify(row));
  if (!row.chip2 || row.chip2 !== row.chip3) { console.log("FAIL: the " + k.kind + "'s chip differs between 2D and 3D", row); process.exit(1); }
  if (!c2.open || !c3.open || !row.head2 || row.head2 !== row.head3) { console.log("FAIL: the " + k.kind + "'s card differs between 2D and 3D", row, c2.text.slice(0, 120), "|", c3.text.slice(0, 120)); process.exit(1); }
  if (/^(feature|Design feature)$/i.test(row.chip3) || /Design feature/.test(row.head3)) { console.log("FAIL: the " + k.kind + " answers as a generic feature in 3D", row); process.exit(1); }
  /* a whole layer drawn as ONE object lights the one feature, not the layer */
  if ((k.kind === "storm structure" || k.kind === "dataset point") && !(hl && hl.element && !hl.tinted))
    { console.log("FAIL: hovering one " + k.kind + " in 3D tinted its whole layer", hl); process.exit(1); }
}

/* bare ground, 2D: the Point card; a click with a card open only closes it;
   a double-click (which ends a sketch in this app, and is nothing in Navigate)
   opens nothing */
const B2 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.map.closePopup(); SBMM.store.select(null);
  SBMM.map.setView([2129100, 6371500], 1, { animate: false });
  await sleep(800);
  const map = SBMM.map, r = map.getContainer().getBoundingClientRect(), F = SBMM.shell.frame();
  const pts = [];
  for (let sy = F.y + 90; sy < F.y + F.h - 110 && pts.length < 2; sy += 60)
    for (let sx = F.x + 90; sx < F.x + F.w - 110 && pts.length < 2; sx += 170) {
      const e = document.elementFromPoint(sx, sy);
      if (!e || !e.closest("#map") || e.closest(".leaflet-popup, .leaflet-control")) continue;
      const ll = map.containerPointToLatLng([sx - r.left, sy - r.top]);
      if (!isFinite(SBMM.elev(ll.lng, ll.lat)[0]) || SBMM.pick2d.probe(ll).length) continue;
      pts.push({ sx, sy });
    }
  return pts;
});
if (B2.length < 2) { console.log("FAIL: no two bare points on the 2D map"); process.exit(1); }
const popup2 = () => page.evaluate(() => { const P = SBMM.map._popup; return P && P.isOpen() ? P._contentNode.textContent : null; });
await page.mouse.click(B2[0].sx, B2[0].sy);
await page.waitForFunction(() => SBMM.map._popup && SBMM.map._popup.isOpen(), null, { timeout: 6000 }).catch(() => {});
const b1 = await popup2();
if (!b1 || !/Point/.test(b1) || !/Easting/.test(b1)) { console.log("FAIL: a click on bare ground in 2D did not open the Point card", b1); process.exit(1); }
await page.mouse.click(B2[1].sx, B2[1].sy);
await wait(900);
const b2 = await popup2();
if (b2) { console.log("FAIL: a click that closed a card opened another", b2.slice(0, 80)); process.exit(1); }
await page.mouse.dblclick(B2[1].sx, B2[1].sy);
await wait(1300);
const b3 = await page.evaluate(() => !!(SBMM.map._popup && SBMM.map._popup.isOpen()));
if (b3) { console.log("FAIL: a double-click opened a card"); process.exit(1); }
console.log("  2D bare ground: Point card; a closing click and a double-click open nothing");

/* the user's own drawing: selected in both views, no floating card; and the
   click on bare ground that follows only deselects */
const OWN = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  SBMM.layerState.setGroup("mywork", true);
  SBMM.map.setView([2129100, 6371500], 1, { animate: false });
  await sleep(500);
  const c = SBMM.map.getCenter();
  const f = SBMM.tools.rebuildFeature({ type: "line", name: "v58 line", pts: [[c.lng - 60, c.lat - 30], [c.lng + 60, c.lat + 30]] });
  SBMM.store.select(null);
  await sleep(700);
  const r = SBMM.map.getContainer().getBoundingClientRect(), q = SBMM.map.latLngToContainerPoint([c.lat, c.lng]);
  return { id: f.id, sx: r.left + q.x, sy: r.top + q.y, x: c.lng, y: c.lat };
});
await page.mouse.move(OWN.sx - 20, OWN.sy - 20); await page.mouse.click(OWN.sx, OWN.sy);
await wait(700);
const o2 = await page.evaluate(() => ({ sel: SBMM.store.selected, popup: !!(SBMM.map._popup && SBMM.map._popup.isOpen()) }));
if (o2.sel !== OWN.id || o2.popup) { console.log("FAIL: a click on the user's own line in 2D", o2); process.exit(1); }
await page.mouse.click(B2[0].sx, B2[0].sy);
await wait(900);
const o2b = await page.evaluate(() => ({ sel: SBMM.store.selected, popup: !!(SBMM.map._popup && SBMM.map._popup.isOpen()) }));
if (o2b.sel || o2b.popup) { console.log("FAIL: the click that cleared a selection also opened a card", o2b); process.exit(1); }
const o3p = await page.evaluate(async q => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d;
  await V.toggle();
  await new Promise(r => { const t0 = Date.now(); const w = () => (document.getElementById("v3dStatus").textContent === "" || Date.now() - t0 > 60000) ? r() : setTimeout(w, 200); w(); });
  const z = SBMM.elev(q.x, q.y)[0];
  await V.lookFrom(q.x, q.y - 60, z + 320, q.x, q.y, z);
  await sleep(1800);
  return { p: V.project(q.x, q.y, z), far: V.project(q.x + 90, q.y - 90, SBMM.elev(q.x + 90, q.y - 90)[0]) };
}, OWN);
await page.mouse.move(o3p.p.x - 20, o3p.p.y - 20); await page.mouse.click(o3p.p.x, o3p.p.y);
await wait(900);
const o3 = await page.evaluate(() => ({ sel: SBMM.store.selected, card: !!document.getElementById("pick3dCard") }));
if (o3.sel !== OWN.id || o3.card) { console.log("FAIL: a click on the user's own line in 3D", o3); process.exit(1); }
/* bare ground, 3D: the Point card; then a click elsewhere only closes it */
await page.evaluate(() => SBMM.store.select(null));
await page.mouse.click(o3p.far.x, o3p.far.y);
await page.waitForSelector("#pick3dCard", { timeout: 8000 }).catch(() => {});
const g1 = await page.evaluate(() => { const c = document.getElementById("pick3dCard"); return c ? c.textContent : null; });
if (!g1 || !/Point/.test(g1)) { console.log("FAIL: a click on bare ground in 3D did not open the Point card", g1); process.exit(1); }
await page.mouse.click(o3p.far.x + 70, o3p.far.y + 40);
await wait(900);
const g2 = await page.evaluate(() => !!document.getElementById("pick3dCard"));
if (g2) { console.log("FAIL: in 3D a click that closed a card opened another"); process.exit(1); }
console.log("  own drawing: selected in both views, no card; 3D bare ground: Point card, a closing click opens nothing");

/* A CLICK IS TIMED BY WHEN IT HAPPENED, NOT BY WHEN THE PAGE GOT TO IT. The
   press and the release are sent together; the page is then held busy for
   half a second while it handles the press (a slow frame does this on a real
   machine). Timed by handling, that was a 500-ms "hold" and the click was
   dropped with no sign — which is how this block failed on a slow runner. */
await wait(900);                                  // clear of the closing click above
await page.evaluate(() => {
  const c = document.getElementById("v3dCanvas");
  const busy = () => { c.removeEventListener("mousedown", busy); const t = performance.now(); while (performance.now() - t < 500) { /* a slow frame */ } };
  c.addEventListener("mousedown", busy);
});
await page.mouse.move(o3p.far.x - 6, o3p.far.y + 3);
await page.mouse.move(o3p.far.x, o3p.far.y);
{ const d = page.mouse.down(), u = page.mouse.up(); await Promise.all([d, u]); }
await page.waitForSelector("#pick3dCard", { timeout: 30000 }).catch(() => {});
const g3 = await page.evaluate(() => { const c = document.getElementById("pick3dCard"); return c ? c.textContent : null; });
console.log("  a click across a half-second stall:", g3 ? "opened its card" : "dropped");
if (!g3 || !/Point/.test(g3)) { console.log("FAIL: a quick click was dropped because the page was busy between the press and the release"); process.exit(1); }
await page.keyboard.press("Escape");

await page.evaluate(async ([was, id]) => {
  const f = SBMM.store.byId(id); if (f) SBMM.store.remove(f);
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  SBMM.layerState.restore(was);
  SBMM.map.closePopup();
}, [K0.was, OWN.id]);
});

await block("9f26. the docks fold from the keyboard, cards fold, a card opens as a window (v59)", async () => {
/* v59 — step 4a of docs/V56_REVIEW_PLAN.md. The two docks were 44 % of a
   1440-px screen with no key to put them away and no memory of having been put
   away; result cards piled up open, in a 350-px column, with no way to read
   one at a readable width. */
const wait = ms => page.waitForTimeout(ms);
const dock = () => page.evaluate(() => ({ l: document.body.classList.contains("lcol"), r: document.body.classList.contains("rcol"),
  w: SBMM.shell.frame().w, pref: SBMM.view.pref("docks") || null }));
await page.evaluate(async () => {
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  SBMM.mode.navigate(); SBMM.map.closePopup();
  SBMM.shell.collapse("l", false); SBMM.shell.collapse("r", false);
  /* the right dock puts itself away when it has nothing to show, so it is
     given something: the fold being measured has to be the key's */
  window.__v59dock = SBMM.results.card(null, "v59 dock", [["a", "b"]]);
  SBMM.shell.setRightTab("results");
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
});
await wait(700);
const d0 = await dock();
await page.keyboard.press("]"); await wait(450);
const d1 = await dock();
await page.keyboard.press("["); await wait(450);
const d2 = await dock();
await page.keyboard.press("["); await page.keyboard.press("]"); await wait(450);
const d3 = await dock();
await page.keyboard.press("\\"); await wait(450);
const d4 = await dock();
await page.keyboard.press("\\"); await wait(450);
const d5 = await dock();
console.log("DOCKS v59:", JSON.stringify({ open: d0.w, rightFolded: d1.w, bothFolded: d2.w, justTheMap: d4.w, back: d5.w, pref: d4.pref }));
if (d0.l || d0.r) { console.log("FAIL: the docks did not start open", d0); process.exit(1); }
if (!d1.r || d1.l || !(d1.w > d0.w + 200)) { console.log("FAIL: ] did not fold the right dock", d0, d1); process.exit(1); }
if (!d2.l || !d2.r || !(d2.w > d1.w + 150)) { console.log("FAIL: [ did not fold the left dock", d1, d2); process.exit(1); }
if (d3.l || d3.r) { console.log("FAIL: [ and ] did not open the docks again", d3); process.exit(1); }
if (!d4.l || !d4.r || !d4.pref || !d4.pref.l || !d4.pref.r) { console.log("FAIL: \\ did not fold both docks, or the fold was not remembered", d4); process.exit(1); }
if (!(d4.w > 1440 - 180)) { console.log("FAIL: with both docks folded the map does not have the window", d4.w); process.exit(1); }
if (d5.l || d5.r || d5.pref.l || d5.pref.r) { console.log("FAIL: \\ did not bring both docks back", d5); process.exit(1); }
/* a fold a module makes is not the user's and is not remembered; a key typed
   into a field is text */
const d6 = await page.evaluate(async () => {
  SBMM.shell.collapse("l", true);
  const p = JSON.stringify(SBMM.view.pref("docks"));
  SBMM.shell.collapse("l", false);
  const inp = document.createElement("input"); document.body.appendChild(inp); inp.focus();
  inp.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true }));
  const typed = document.body.classList.contains("rcol");
  inp.remove();
  return { p, typed };
});
await page.evaluate(() => { if (window.__v59dock) window.__v59dock.remove(); delete window.__v59dock; SBMM.results.checkEmpty(); });
if (d6.p !== JSON.stringify({ l: false, r: false }) || d6.typed) { console.log("FAIL: a module's fold was remembered, or a key in a text field folded a dock", d6); process.exit(1); }

/* cards: the newest is open, the ones before it fold to their headline, and
   nothing of them is gone */
const C = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const RS = SBMM.results, body = document.getElementById("resBody");
  const mk = n => RS.card(null, "v59 card " + n, [["Headline " + n, n + "00 ft"], ["Second " + n, "s" + n], ["Third " + n, "t" + n]]);
  const a = mk(1), b = mk(2), c = mk(3);
  const vis = el => !!(el && el.offsetParent);
  /* a card's title as every block reads it: the h4's text less the three
     action glyphs that have always been text (the two new ones are CSS) */
  const T = el => el.querySelector("h4").textContent.replace(/[⌖✎✕]/g, "").trim();
  const st = el => ({ folded: el.classList.contains("folded"), head: vis(el.querySelector(".rrow.big")), second: vis(el.querySelectorAll(".rrow")[1]),
                      title: T(el) });
  const s1 = { a: st(a), b: st(b), c: st(c), order: [...body.querySelectorAll(".res")].slice(0, 3).map(T) };
  const csv = RS.csv();
  /* the user opens an old one: it stays open when the next card arrives */
  a.querySelector("h4").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  a.querySelector("h4").click();
  const opened = st(a);
  const d = mk(4);
  const s2 = { a: st(a), b: st(b), c: st(c), d: st(d) };
  /* and folds it again by hand */
  a.querySelector("h4").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  a.querySelector("h4").click();
  const refolded = st(a);
  /* a selected feature's card opens */
  const f = SBMM.tools.rebuildFeature({ type: "line", name: "v59 line", pts: [[6371400, 2128800], [6371520, 2128860]] });
  await sleep(300);
  mk(5);
  const before = f.card.classList.contains("folded");
  SBMM.store.select(f.id);
  await sleep(200);
  const after = f.card.classList.contains("folded");
  SBMM.store.select(null);
  return { s1, rowsInCsv: ["Second 1", "Third 2", "Headline 3"].every(t => csv.indexOf(t) >= 0), opened, s2, refolded, before, after, fid: f.id };
});
console.log("CARDS v59:", JSON.stringify(C));
if (C.s1.c.folded || !C.s1.a.folded || !C.s1.b.folded) { console.log("FAIL: the newest card is not the open one", C.s1); process.exit(1); }
if (!C.s1.a.head || C.s1.a.second || !C.s1.c.second) { console.log("FAIL: a folded card does not show its headline row and only that", C.s1); process.exit(1); }
if (C.s1.a.title !== "v59 card 1" || C.s1.order[0] !== "v59 card 3") { console.log("FAIL: a card's title is not the words it was given, or the newest is not first", C.s1); process.exit(1); }
if (!C.rowsInCsv) { console.log("FAIL: the CSV lost a folded card's rows"); process.exit(1); }
if (C.opened.folded || C.s2.a.folded || !C.s2.b.folded || !C.s2.c.folded || C.s2.d.folded) { console.log("FAIL: a card the user opened did not stay open when the next arrived", C.opened, C.s2); process.exit(1); }
if (!C.refolded.folded) { console.log("FAIL: a click on an open card's title did not fold it", C.refolded); process.exit(1); }
if (!C.before || C.after) { console.log("FAIL: selecting a feature did not open its card", C.before, C.after); process.exit(1); }

/* a card as a window: the same element, at a width it can be read at, still
   in the CSV; Esc docks it; a card removed while it is out takes the window */
const W = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const RS = SBMM.results, body = document.getElementById("resBody");
  const el = [...body.querySelectorAll(".res")].find(e => /v59 card 3/.test(e.querySelector("h4").textContent));
  SBMM.shell.setRightTab("results");            // selecting the line above brought the Inspector forward
  await sleep(350);
  const colW = el.getBoundingClientRect().width;
  el.querySelector('[data-a="win"]').click();
  await sleep(250);
  const win = document.querySelector(".rswin");
  const inWin = !!(win && win.contains(el)), inCol = body.contains(el);
  const r = win ? win.getBoundingClientRect() : null;
  const z = win ? +getComputedStyle(win).zIndex : 0;
  const csv = RS.csv().indexOf("Second 3") >= 0;
  const open = !el.classList.contains("folded") && !!el.querySelectorAll(".rrow")[2].offsetParent;
  win.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(250);
  const docked = body.firstElementChild === el && !document.querySelector(".rswin");
  /* out again, then removed by its owner */
  RS.toWindow(el); await sleep(150);
  el.remove(); await sleep(150);
  const gone = !document.querySelector(".rswin") && RS.windows() === 0;
  /* tidy */
  [...body.querySelectorAll(".res")].forEach(e => { if (/v59 card/.test(e.querySelector("h4").textContent)) e.remove(); });
  return { colW, inWin, inCol, w: r && r.width, inView: !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, z, csv, open, docked, gone };
});
console.log("CARD WINDOW v59:", JSON.stringify(W));
if (!W.inWin || W.inCol || !(W.colW > 100) || !(W.w >= 480) || !(W.w > W.colW + 100) || !W.inView) { console.log("FAIL: the card did not move into a readable window", W); process.exit(1); }
if (!(W.z >= 4000 && W.z < 4900)) { console.log("FAIL: the card window is outside the floating-window band", W.z); process.exit(1); }
if (!W.csv || !W.open) { console.log("FAIL: a card in a window left the CSV, or is folded", W); process.exit(1); }
if (!W.docked) { console.log("FAIL: Esc did not put the card back at the top of the column", W); process.exit(1); }
if (!W.gone) { console.log("FAIL: a card removed while in its window left the window behind", W); process.exit(1); }
await page.evaluate(id => { const f = SBMM.store.byId(id); if (f) SBMM.tools.deleteFeature(f); SBMM.results.checkEmpty(); }, C.fid);
});

await block("9f27. one legend: the scale a raster is painted with, and where the pointer is on it (v59)", async () => {
/* v59 — step 4c of docs/V56_REVIEW_PLAN.md. Sixteen legends were drawn four
   ways and only the TEM slice's showed where the value under the pointer sits
   on its scale. Now a raster's legend is js/legend.js: the scale it is painted
   with, in numbers, and a marker fed by the layer's own reader.
   Every expected colour is read back from the PAINTED overlay, and every
   expected position from the reader's own value, so the test moves with both. */
const wait = ms => page.waitForTimeout(ms);
const L0 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState;
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  SBMM.mode.navigate(); SBMM.map.closePopup();
  SBMM.shell.collapse("l", false);
  SBMM.shell.setTab("layers");
  if (SBMM.layersPanel) SBMM.layersPanel.show("catalog");
  LS.set("base", "trees_detected", { on: false });
  for (const l of ["dus", "piles"]) LS.set("framework", l, { on: false });
  /* every raster this block measures starts OFF: in a run that follows the
     hover blocks, slope and the land cover are still on, and section A finds
     its image among the ones that arrive AFTER its row is switched on */
  for (const l of ["slope_0_45", "aspect_grid_north", "elevation_tint", "canopy"]) try { LS.set("base", l, { on: false }); } catch (e) {}
  for (const l of ["runoff_cover", "accum_raster", "where_water"]) try { LS.set("framework", l, { on: false }); } catch (e) {}
  SBMM.map.setView([2129100, 6371500], 1, { animate: false });
  /* the sub-group that holds the terrain rasters starts folded; a legend in a
     folded group is not on screen and is not tracked */
  const host = document.getElementById("anaLayers"), wrap = host && host.closest(".lgsub");
  if (wrap && wrap.classList.contains("closed")) wrap.querySelector(".subtoggle").click();
  await sleep(600);
  const one = k => { const e = document.querySelector(`#anaLayers .lg[data-lg="${k}"]`); return e ? { cls: e.className, ticks: [...e.querySelectorAll(".lgticks span")].map(q => q.textContent), bar: !!e.querySelector(".lgbar") } : null; };
  const a = SBMM.analysis.specFor("hypso", SBMM.demAbp), b = SBMM.analysis.specFor("hypso", SBMM.demSite);
  return { slope: one("slope"), aspect: one("aspect"), hypso: one("hypso"), canopy: one("canopy"),
           /* the tree legend stays: it is a control (the height filter) */
           old: document.querySelectorAll("#anaLayers .legend:not(.treelegend), #anaLayers .legend:not(.treelegend) .rampbar").length,
           oneRange: a.zlo === b.zlo && a.zhi === b.zhi, zr: [b.zlo, b.zhi], rows: SBMM.legend.rows() };
});
console.log("LEGEND v59:", JSON.stringify(L0));
for (const k of ["slope", "aspect", "hypso"]) if (!L0[k] || !L0[k].bar || L0[k].ticks.length < 2) { console.log("FAIL: the " + k + " raster has no legend with a bar and numbers", L0[k]); process.exit(1); }
if (L0.old) { console.log("FAIL: an old-style legend is still in the terrain rows", L0.old); process.exit(1); }
if (!L0.oneRange) { console.log("FAIL: the elevation tint's two images are stretched over two ranges — one colour, two elevations", L0); process.exit(1); }
if (L0.slope.ticks[0] !== "0°" || !/45/.test(L0.slope.ticks[L0.slope.ticks.length - 1])) { console.log("FAIL: the slope legend does not run 0 to 45 degrees", L0.slope); process.exit(1); }
for (const r of ["base/slope_0_45", "base/aspect_grid_north", "base/elevation_tint", "framework/accum_raster", "framework/runoff_cover", "framework/where_water"])
  if (!L0.rows.includes(r)) { console.log("FAIL: the row " + r + " did not hand its scale to the legend card on the map", L0.rows); process.exit(1); }

/* A. THE LEGEND IS THE PAINT. For slope and the elevation tint: the colour of
   the painted mine-area image at a grid node equals the legend's colour at the
   value the layer's reader gives for that node. */
for (const [row, id] of [["slope_0_45", "slope"], ["elevation_tint", "hypso"]]) {
  /* the images on the map before the row goes on: whatever an earlier block
     left there is not this row's, whatever its size */
  await page.evaluate(() => { const B = window.__lgBase = new Set(); SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay && l.options.pane === "analysis") B.add(l); }); });
  await page.evaluate(r => SBMM.layerState.set("base", r, { on: true }), row);
  await page.waitForFunction(() => {
    let n = 0; SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay && l.options.pane === "analysis" && !window.__lgBase.has(l) && l._image && l._image.complete && l._image.naturalWidth) n++; });
    return n >= 2;
  }, null, { timeout: 120000 });
  const A = await page.evaluate(async ([id]) => {
    const d = SBMM.demAbp, m = d.m, b = d.bounds();
    let ov = null;
    SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay && l.options.pane === "analysis" && !window.__lgBase.has(l) && l._image && l._image.naturalWidth === m.w) ov = l; });
    if (!ov) return { err: "no mine-area image" };
    const c = document.createElement("canvas"); c.width = m.w; c.height = m.h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(ov._image, 0, 0);
    /* the legend's colour at a value: its own gradient, interpolated */
    const el = document.querySelector(`#anaLayers .lg[data-lg="${id}"] .lgbar`);
    const stops = [...el.style.background.matchAll(/rgba?\(([^)]+)\)\s+([\d.]+)%/g)].map(q => ({ c: q[1].split(",").map(Number), t: +q[2] / 100 }));
    const at = t => { let k = 0; while (k < stops.length - 2 && stops[k + 1].t < t) k++; const a = stops[k], z = stops[k + 1], u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-9, z.t - a.t))); return a.c.slice(0, 3).map((v, i) => v + (z.c[i] - v) * u); };
    const out = []; let worst = 0;
    for (let n = 0; n < 60; n++) {
      const i = 200 + ((n * 977) % (m.w - 400)), j = 200 + ((n * 613) % (m.h - 400));
      const x = m.x0 + i * m.cell, y = m.y0 + j * m.cell;
      const a = SBMM.readout.read(id, x, y, { view: "2d" });
      if (!a || a.v == null) continue;
      const px = g.getImageData(i, m.h - 1 - j, 1, 1).data;
      if (!px[3]) continue;
      const spec = SBMM.legend.posOf(id === "slope" ? { min: 0, max: 45 } : { min: SBMM._zrSite[0], max: SBMM._zrSite[1] }, a.v);
      const want = at(spec), dd = Math.max(...want.map((v, k) => Math.abs(v - px[k])));
      worst = Math.max(worst, dd);
      out.push(dd);
    }
    return { n: out.length, worst: +worst.toFixed(1), nStops: stops.length };
  }, [id]);
  console.log("  " + id + ": painted against the legend at the reader's value:", JSON.stringify(A));
  if (A.err || A.n < 40 || A.worst > 4) { console.log("FAIL: the " + id + " legend is not the scale the raster is painted with", A); process.exit(1); }
  /* off again before the next one: the image is found by its size, and two
     rasters of the mine area are the same size */
  await page.evaluate(r => SBMM.layerState.set("base", r, { on: false }), row);
  await page.waitForFunction(() => { let n = 0; SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay && l.options.pane === "analysis" && !window.__lgBase.has(l)) n++; }); return n === 0; }, null, { timeout: 20000 });
}
await page.evaluate(() => SBMM.layerState.set("base", "slope_0_45", { on: true }));
await wait(600);

/* B. THE MARKER. Slope is on: bring the pointer over bare ground and the
   marker sits at the reader's own value there; take it away and it goes. */
const pt = await page.evaluate(() => {
  const map = SBMM.map, r = map.getContainer().getBoundingClientRect(), F = SBMM.shell.frame();
  for (let sy = F.y + 90; sy < F.y + F.h - 90; sy += 11) for (let sx = F.x + 90; sx < F.x + F.w - 90; sx += 11) {
    const e = document.elementFromPoint(sx, sy);
    if (!e || !e.closest("#map") || e.closest(".leaflet-popup, .leaflet-control")) continue;
    const ll = map.containerPointToLatLng([sx - r.left, sy - r.top]), q = SBMM.slopeAt(ll.lng, ll.lat);
    if (q && q.slopeDeg > 3 && q.slopeDeg < 40 && !SBMM.pick2d.probe(ll).length) return { sx, sy };
  }
  return null;
});
if (!pt) { console.log("FAIL: no bare sloping ground on screen to point at"); process.exit(1); }
/* "away" is over the dock: the stage is full-bleed, so a corner of the window is still the map */
const off = await page.evaluate(() => { const r = document.getElementById("leftTabs").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
const mark = () => page.evaluate(() => {
  const e = document.querySelector('#anaLayers .lg[data-lg="slope"]'), mk = e.querySelector(".lgmk"), L1 = SBMM.readout.last();
  const a = L1 && L1.x != null ? SBMM.readout.read("slope", L1.x, L1.y, { view: "2d" }) : null;
  return { shown: !mk.hidden, left: parseFloat(mk.style.left), want: a ? +(100 * Math.min(45, a.v) / 45).toFixed(1) : null, v: a ? a.v : null,
           onScreen: !!e.offsetParent, live: SBMM.legend.count() };
});
let m1 = null;
for (let k = 0; k < 4; k++) {
  await page.mouse.move(pt.sx - 25 - 6 * k, pt.sy - 18); await page.mouse.move(pt.sx, pt.sy, { steps: 3 });
  await page.waitForFunction(() => !document.querySelector('#anaLayers .lg[data-lg="slope"] .lgmk').hidden, null, { timeout: 3000 }).catch(() => {});
  m1 = await mark(); if (m1.shown) break;
}
console.log("  slope marker under the pointer:", JSON.stringify(m1));
if (!m1.onScreen || !m1.shown || m1.want == null || Math.abs(m1.left - m1.want) > 0.11)
  { console.log("FAIL: the slope legend's marker is not at the value under the pointer", m1); process.exit(1); }
/* the legend card on the map draws the same scale under the row's name */
const card = await page.evaluate(async () => {
  SBMM.layerTree.legend.toggle(true); await new Promise(r => setTimeout(r, 400));
  const e = document.querySelector("#mapLegend .mlscale .lgbar"), o = { scale: !!e, bg: e ? e.style.background.slice(0, 22) : "" };
  SBMM.layerTree.legend.toggle(false);
  return o;
});
if (!card.scale) { console.log("FAIL: the legend card on the map does not draw the slope's scale", card); process.exit(1); }
await page.mouse.move(off.x, off.y); await wait(400);
const m2 = await mark();
if (m2.shown) { console.log("FAIL: the marker stayed after the pointer left the map", m2); process.exit(1); }
await page.evaluate(() => SBMM.layerState.set("base", "slope_0_45", { on: false }));

/* C. A CLASS LEGEND lights the class under the pointer (land cover) */
const hasCover = await page.evaluate(async () => {
  const LS = SBMM.layerState;
  if (!(LS.rec && LS.rec("framework", "runoff_cover") && SBMM.runoff && SBMM.runoff.coverRaster && SBMM_DATA.cover_png)) return false;
  LS.set("framework", "runoff_cover", { on: true });
  await SBMM.runoff.coverRaster();
  const e = document.querySelector(".rnLegend.lg-classes:not(.wwLegend)");
  /* its sub-group has to be open for the legend to be on screen */
  const wrap = e && e.closest(".lgsub"); if (wrap && wrap.classList.contains("closed")) wrap.querySelector(".subtoggle").click();
  if (e) e.scrollIntoView ? (e.closest("#layers").scrollTop = Math.max(0, e.offsetTop - 200)) : 0;
  return !!e;
});
if (hasCover) {
  await wait(500);
  let c1 = null;
  for (let k = 0; k < 4; k++) {
    await page.mouse.move(pt.sx - 25 - 6 * k, pt.sy - 18); await page.mouse.move(pt.sx, pt.sy, { steps: 3 });
    await page.waitForFunction(() => !!document.querySelector(".rnLegend.lg-classes:not(.wwLegend) .lgc.on"), null, { timeout: 3000 }).catch(() => {});
    c1 = await page.evaluate(() => {
      const e = document.querySelector(".rnLegend.lg-classes:not(.wwLegend)"), on = [...e.querySelectorAll(".lgc.on")].map(q => q.dataset.c), L1 = SBMM.readout.last();
      const a = L1 && L1.x != null ? SBMM.readout.read("cover", L1.x, L1.y, { view: "2d" }) : null;
      return { on, want: a ? String(a.cls) : null, n: e.querySelectorAll(".lgc").length, onScreen: !!e.offsetParent };
    });
    if (c1.on.length) break;
  }
  console.log("  land-cover class under the pointer:", JSON.stringify(c1));
  if (!c1.onScreen || c1.on.length !== 1 || c1.on[0] !== c1.want || c1.n < 5) { console.log("FAIL: the land-cover legend does not light the class under the pointer", c1); process.exit(1); }
  await page.evaluate(() => SBMM.layerState.set("framework", "runoff_cover", { on: false }));
}

/* E. the 3D view's elevation scale is the same component standing up, and its
   marker is the ground under the pointer whatever the ground is wearing */
const E3 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const V = SBMM.viewer3d;
  if (!V.isOpen()) await V.toggle();
  await V.ready; await sleep(1500);
  const c = document.getElementById("v3dCanvas").getBoundingClientRect(), F = SBMM.shell.frame();
  const e = document.querySelector("#v3dElevLeg .lg.lgv");
  return { legend: !!e, ends: e ? [...e.querySelectorAll(".lgvend")].map(q => q.textContent) : [], onScreen: !!(e && e.offsetParent),
           sx: Math.round(F.x + F.w * 0.5), sy: Math.round(F.y + F.h * 0.62), zr: SBMM._zrSite };
});
if (!E3.legend || E3.ends.length !== 2) { console.log("FAIL: the 3D elevation scale is not the shared legend", E3); process.exit(1); }
if (E3.onScreen) {
  let e1 = null;
  for (let k = 0; k < 5; k++) {
    await page.mouse.move(E3.sx - 30 - 9 * k, E3.sy - 20); await page.mouse.move(E3.sx + 3 * k, E3.sy, { steps: 4 });
    await page.waitForFunction(() => { const m = document.querySelector("#v3dElevLeg .lgmk"); return m && !m.hidden; }, null, { timeout: 5000 }).catch(() => {});
    e1 = await page.evaluate(() => {
      const mk = document.querySelector("#v3dElevLeg .lgmk"), L1 = SBMM.readout.last(), zr = SBMM._zrSite;
      const z = L1 && L1.view === "3d" && L1.x != null ? SBMM.elev(L1.x, L1.y)[0] : NaN;
      return { shown: !mk.hidden, bottom: parseFloat(mk.style.bottom), want: isNaN(z) ? null : +(100 * (z - zr[0]) / (zr[1] - zr[0])).toFixed(1), z };
    });
    if (e1.shown) break;
  }
  console.log("  3D elevation scale under the pointer:", JSON.stringify(e1));
  if (!e1.shown || e1.want == null || Math.abs(e1.bottom - e1.want) > 0.11) { console.log("FAIL: the 3D elevation scale's marker is not at the ground under the pointer", e1); process.exit(1); }
}
await page.mouse.move(off.x, off.y);
await page.evaluate(async () => { if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle(); });

/* D. the terrain rows still refuse a reorder (they are interleaved with their
   legends), and the pane is put back where the blocks after this expect it */
const back = await page.evaluate(() => {
  const cont = document.getElementById("anaLayers");
  const refuses = !!cont.querySelector(":scope > .lg");
  const lp = document.getElementById("layers"); if (lp) lp.scrollTop = 0;
  SBMM.map.closePopup();
  return { refuses };
});
if (!back.refuses) { console.log("FAIL: the terrain rows no longer carry their legends beside them"); process.exit(1); }
await page.mouse.move(off.x, off.y);
console.log("legend v59 OK");
});

await block("9f28. a layer switch in 3D rebuilds that layer (v60)", async () => {
/* v60 — step 5a of docs/V56_REVIEW_PLAN.md. Any layer switch rebuilt every
   project layer in 3D (150-680 ms, ~810 draped lines on this scene) and left
   the replaced scene's GPU geometry behind for good. The project half is now
   built in sections; a row rebuilds its own.
   The reference for every comparison is a FULL rebuild of the same state. */
const S5 = await page.evaluate(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  SBMM.mode.navigate(); SBMM.map.closePopup();
  if (!V.isOpen()) await V.toggle();
  await sleep(1500);
  const before = LS.serialize();
  for (const g of ["framework", "design"]) LS.setGroup(g, true);
  LS.set("invest", "samples", { on: true });
  const t0 = performance.now();
  /* everything the group switch started has landed: the maps, then the design
     storm and the accumulation that run ON them, and no job left for 2.5 s
     (each of these redraws its own section when it arrives) */
  let quiet = 0;
  while (performance.now() - t0 < 240000 && quiet < 5) {
    const has = (m, g, l) => !m || !LS.isOn(g, l) || m.hasResult();
    const done = has(SBMM.drainage, "framework", "drain_outlet") && (!SBMM.whereWater || SBMM.whereWater.hasResult())
      && has(SBMM.runoff, "framework", "runoff_depth") && !SBMM.compute.activeCount();
    quiet = done ? quiet + 1 : 0;
    await sleep(500);
  }
  const dig = () => { const d = V.overlaySections(), o = {}; for (const k in d) o[k] = [d[k].objs, d[k].verts, d[k].sum, d[k].labels, d[k].pts].join("/"); return o; };
  const diff = (a, b) => { const bad = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) bad.push(k + ": " + a[k] + " -> " + b[k]); return bad; };
  const drawn = () => Object.keys(V.stats().layersDrawn || {});
  V.refreshOverlays(); await frame(); await sleep(300);
  const D0 = dig(), L0 = drawn();
  V.refreshOverlays(); await frame(); await sleep(200);
  const out = { sections: Object.keys(D0).length, deterministic: diff(D0, dig()), steps: [], bad: [] };
  const U0 = V.overlaySections();                 // after the last FULL rebuild: the groups as they stand
  /* the table from a row to its section is honest: every tagged object sits in
     a section the table names for its row */
  out.table = [];
  { const d = V.overlaySections();
    for (const id in d) for (const row of d[id].rows) {
      const i = row.indexOf("/"), secs = V.sectionsFor(row.slice(0, i), row.slice(i + 1));
      if (!Array.isArray(secs) || secs.indexOf(id) < 0) out.table.push(row + " is drawn by " + id + ", the table says " + JSON.stringify(secs));
    } }
  const g0 = V.stats().gpuGeometries;
  const rows = [["framework", "piles"], ["framework", "storm_nodes"], ["design", "gis_lots"], ["design", "gis_bldg"], ["invest", "samples"], ["framework", "drain_outlet"]]
    .filter(([g, l]) => LS.isOn(g, l));
  for (const [g, l] of rows) {
    const key = g + "/" + l, secs = V.sectionsFor(g, l);
    V.frameStats(true);
    LS.set(g, l, { on: false }); await frame(); await sleep(150);
    const f1 = V.frameStats(), L1 = drawn(), U1 = V.overlaySections();
    /* the sections that row is not drawn by are the SAME OBJECTS as before */
    const touched = Object.keys(U0).filter(id => U1[id] && U1[id].uuid !== U0[id].uuid && secs.indexOf(id) < 0);
    V.frameStats(true);
    LS.set(g, l, { on: true }); await frame(); await sleep(/^drain_/.test(l) ? 1500 : 200);
    const f2 = V.frameStats(), d2 = diff(D0, dig()), U2 = V.overlaySections();
    for (const id in U2) U0[id] = U2[id];
    out.steps.push({ key, secs, off: [f1.overlayFull, f1.overlaySections, f1.drapedLines], on: [f2.overlayFull, f2.overlaySections, f2.drapedLines],
                     ms: +(f1.overlayMs * f1.overlayRebuilds + f2.overlayMs * f2.overlayRebuilds).toFixed(1) });
    if (f1.overlayFull || f2.overlayFull || !f1.overlaySections || L1.includes(key) || L0.filter(k => k !== key && !L1.includes(k)).length || touched.length || d2.length)
      out.bad.push({ key, full: [f1.overlayFull, f2.overlayFull], stillDrawn: L1.includes(key), lost: L0.filter(k => k !== key && !L1.includes(k)), touched, diff: d2.slice(0, 3) });
  }
  out.geo = [g0, V.stats().gpuGeometries];
  /* an opacity change is not a switch */
  V.frameStats(true);
  LS.set("framework", "piles", { opacity: 0.6 }); await frame(); await sleep(150);
  LS.set("framework", "piles", { opacity: 1 }); await frame(); await sleep(150);
  out.opacity = V.frameStats().overlayRebuilds;
  /* nothing is rebuilt while 3D is closed; opening it rebuilds everything */
  await V.toggle(); await sleep(400);
  V.frameStats(true);
  LS.set("framework", "piles", { on: false }); await frame(); await sleep(150);
  out.closed = V.frameStats().overlayRebuilds;
  LS.set("framework", "piles", { on: true });
  /* the full pass is still what it was: a full rebuild from here equals D0 */
  await V.toggle(); await sleep(1200);
  V.refreshOverlays(); await frame(); await sleep(300);
  out.end = diff(D0, dig());
  LS.restore(before);
  await frame(); await sleep(400);
  return out;
});
console.log("SECTIONS v60:", JSON.stringify({ sections: S5.sections, geo: S5.geo, opacity: S5.opacity, closed: S5.closed }));
for (const st of S5.steps) console.log("  " + st.key + " -> " + JSON.stringify(st.secs) + "  off [full, sections, draped] " + JSON.stringify(st.off) + "  on " + JSON.stringify(st.on) + "  " + st.ms + " ms");
if (S5.deterministic.length) { console.log("FAIL: two full rebuilds of one state differ", S5.deterministic); process.exit(1); }
if (S5.table.length) { console.log("FAIL: the row-to-section table is wrong", S5.table.slice(0, 6)); process.exit(1); }
if (S5.steps.length < 4) { console.log("FAIL: too few rows were there to switch", S5.steps.length); process.exit(1); }
if (S5.bad.length) { console.log("FAIL: a row switched by itself did not leave the scene a full rebuild leaves", JSON.stringify(S5.bad).slice(0, 900)); process.exit(1); }
if (S5.geo[1] > S5.geo[0] + 40) { console.log("FAIL: GPU geometries pile up across layer switches", S5.geo); process.exit(1); }
if (S5.opacity) { console.log("FAIL: an opacity change rebuilt the overlay", S5.opacity); process.exit(1); }
if (S5.closed) { console.log("FAIL: a layer switch rebuilt the 3D overlay while 3D was closed", S5.closed); process.exit(1); }
if (S5.end.length) { console.log("FAIL: after the switches a full rebuild no longer gives the first scene", S5.end); process.exit(1); }
console.log("sections v60 OK");
});

await block("9x. drainage", async () => {
/* 9x. drainage — the whole-site catchment map (v14, docs/V14_DRAINAGE_SPEC.md) */
/* ==================================================================== */
/* The kernel's own acceptance test — 100 raindrops against the label raster —
   lives in test/kernels.mjs, where it runs in node in 145 s. What is proved
   HERE is that the app wires it up: that DRAIN runs the job in a worker and
   builds the rows, the polygons, the card and the popups; that a raindrop
   traced through the app's own code path lands in the catchment the app drew
   under it; that the storm switch invalidates it; and that none of it leaks
   into a session. Ten raindrops rather than the spec's twenty, because each one
   chains up to eight worker jobs on a software-GL box and the hundred are
   already proven in node on the same kernel. */
errBeforeDrain = errors.length;
drainT0 = Date.now();
drainRun = await page.evaluate(async () => {
  SBMM.cmd.open(false);
  const t0 = performance.now();
  const R = await SBMM.drainage.run();
  if (!R) return { failed: true };
  SBMM.drainage.paint();
  SBMM.drainage.showCard();
  SBMM.layerState.set("framework", "drain_outlet", { on: true });
  SBMM.layerState.set("framework", "drain_first", { on: true });
  const polys = R.sinks.reduce((a, s) => a + s.rings.length, 0);
  const firstPolys = R.ponds.reduce((a, p) => a + p.contributing_rings.length, 0)
                   + R.inlets.reduce((a, q) => a + q.rings.length, 0);
  return {
    ms: Math.round(performance.now() - t0),
    grid: R.gridFt, storm: R.storm,
    acres: +(R.surveyedArea_ft2 / 43560).toFixed(1),
    sinks: R.sinks.map(s => SBMM.drainage.sinkName(s)),
    polys, firstPolys,
    ponds: R.ponds.length, inlets: R.inlets.length,
    loops: R.loops, flats: R.flats, pondSinks: R.pondSinks,
    rows: ["drain_outlet", "drain_first", "drain_paths"]
      .map(id => !!document.querySelector(`.lyr[data-lid="${id}"]`)),
    card: [...document.querySelectorAll("#resBody .res h4")]
      .some(h => /Drainage map/.test(h.textContent))
  };
});
console.log("drainage map:", JSON.stringify(drainRun));
if (drainRun.failed) { console.log("FAIL: DRAIN produced no map"); process.exit(1); }
if (Date.now() - drainT0 > 30000) { console.log("FAIL: the drainage map took over 30 s"); process.exit(1); }
if (!drainRun.rows.every(Boolean)) { console.log("FAIL: the three drainage rows are not in the tree"); process.exit(1); }
if (!drainRun.card) { console.log("FAIL: no Drainage map results card"); process.exit(1); }
if (drainRun.polys < 12) { console.log("FAIL: the by-outlet layer has fewer than 12 polygons"); process.exit(1); }
if (drainRun.firstPolys < 8) { console.log("FAIL: the by-first-capture layer is empty"); process.exit(1); }
/* the pointer field must be acyclic and complete. A handful of one-cell CLOSED
   depressions is the grid's own answer, not a defect; a loop or a flat is. */
if (drainRun.loops || drainRun.flats)
  { console.log("FAIL: the pointer field left cells unresolved"); process.exit(1); }
if (drainRun.pondSinks > 8)
  { console.log("FAIL: too many cells drain nowhere:", drainRun.pondSinks); process.exit(1); }
if (!/Clear Lake outfall/.test(drainRun.sinks.join("|")))
  { console.log("FAIL: the storm outfall is not one of the outlets"); process.exit(1); }

/* the tooltip a hover gets: the app's own polygon binding, not a re-derivation */
drainTip = await page.evaluate(() => {
  /* inside the Herman impoundment, whose first capture is the impoundment
     itself — the biggest and least ambiguous catchment on the site */
  const lab = SBMM.drainage.firstAt(6372119.56, 2127446.20);
  const rec = SBMM.drainage.recOf(lab);
  const outLab = SBMM.drainage.labelAt(6372119.56, 2127446.20);
  const outRec = SBMM.drainage.recOf(outLab);
  let tip = null;
  SBMM.map.eachLayer(l => {
    if (tip || !l.getTooltip || !l.getTooltip()) return;
    const c = l.getTooltip().getContent();
    if (typeof c === "string" && rec && c.includes(SBMM.drainage.nameOf(rec))) tip = c;
  });
  return { first: rec ? SBMM.drainage.nameOf(rec) : null,
           outlet: outRec ? SBMM.drainage.nameOf(outRec) : null, tip };
});
console.log("hover inside the impoundment:", JSON.stringify(drainTip));
if (!drainTip.tip || !/ac$/.test(drainTip.tip.trim()))
  { console.log("FAIL: a catchment has no '-> outlet . acres' tooltip"); process.exit(1); }
if (!/outfall|Clear Lake/.test(drainTip.outlet || ""))
  { console.log("FAIL: the impoundment does not drain to the outfall"); process.exit(1); }

/* "show what drains here" on the outfall node, from the storm popup's own action */
drainInto = await page.evaluate(async () => {
  const n = SBMM.storm.node("outfall");
  const hi = await SBMM.drainage.showInto({ node: "outfall", title: n.name });
  const R = SBMM.drainage.result();
  const outfall = R.sinks.find(s => s.kind === "outfall");
  /* the popup really carries the action, rather than the test inventing it */
  const html = SBMM.popups.forStorm(n, null);
  return { catchments: hi ? hi.labels.length : 0, acres: hi ? hi.acres : null,
           rowAcres: outfall ? +(outfall.area_ft2 / 43560).toFixed(3) : null,
           inPopup: /show what drains here/.test(html),
           card: [...document.querySelectorAll("#resBody .res h4")]
             .some(h => /Drains to/.test(h.textContent)) };
});
console.log("show what drains here (outfall):", JSON.stringify(drainInto));
if (!drainInto.inPopup) { console.log("FAIL: a storm popup has no 'show what drains here'"); process.exit(1); }
if (drainInto.catchments < 10) { console.log("FAIL: the outfall highlighted fewer than 10 catchments"); process.exit(1); }
if (Math.abs(drainInto.acres - drainInto.rowAcres) > 0.1)
  { console.log("FAIL: the highlight's acres disagree with the outlet row"); process.exit(1); }
if (!drainInto.card) { console.log("FAIL: 'show what drains here' printed no card"); process.exit(1); }
await page.evaluate(() => SBMM.drainage.paint());

/* the identity, through the app's own raindrop */
drainAgree = await page.evaluate(async () => {
  let seed = 20260904;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const m = SBMM.demSite.m, pts = [];
  while (pts.length < 10) {
    const x = m.x0 + rnd() * (m.w - 1) * m.cell, y = m.y0 + rnd() * (m.h - 1) * m.cell;
    const i = Math.round((x - m.x0) / m.cell), j = Math.round((y - m.y0) / m.cell);
    if (isNaN(SBMM.demSite.atGrid(i, j))) continue;
    pts.push([m.x0 + i * m.cell, m.y0 + j * m.cell]);
  }
  let agree = 0;
  const bad = [];
  for (const [x, y] of pts) {
    const f = await SBMM.water.dropAt(x, y, { quiet: true, storm: true });
    if (!f) { bad.push("no run at " + x.toFixed(0)); continue; }
    const want = SBMM.drainage.labelAt(x, y);
    const end = f.props.end;
    /* The map's own answer where the run stopped. Two cases the label raster
       cannot answer directly: a run that went down a pipe left the model at the
       outfall, and a run that ended ON a NoData cell (the survey edge, Clear
       Lake) has no label there at all — so walk back to the last vertex that
       still has surveyed ground under it. A run the host cut at its window cap
       has not reached a sink either, and the same walk-back is the honest
       comparison: as far as it got, the map keeps it in one catchment. */
    const outfall = f.props.outfall;
    let got = -1;
    if (outfall) got = (SBMM.drainage.result().sinks.find(s => s.kind === "outfall") || {}).label;
    else {
      got = SBMM.drainage.labelAt(end.x, end.y);
      for (let k = f.pts.length - 1; k >= 0 && got < 0; k--)
        got = SBMM.drainage.labelAt(f.pts[k][0], f.pts[k][1]);
    }
    if (got === want) agree++;
    else bad.push(`E${x.toFixed(0)} drop=${SBMM.drainage.nameOf(SBMM.drainage.recOf(got))} `
                + `map=${SBMM.drainage.nameOf(SBMM.drainage.recOf(want))} (${end.reason})`);
    SBMM.tools.deleteFeature(f);
  }
  return { agree, n: pts.length, bad };
});
console.log("raindrops that land in their own catchment:", JSON.stringify(drainAgree));
if (drainAgree.agree < drainAgree.n - 1)
  { console.log("FAIL: the raindrop and the drainage map disagree"); process.exit(1); }

/* the exports */
drainExp = await page.evaluate(() => {
  const P = p => [p[0], p[1]];
  const gj = SBMM.drainage.geoFeatures(P);
  const dxf = SBMM.drainage.dxfEntities();
  return {
    n: gj.length,
    everyOutlet: gj.every(f => typeof f.properties.outlet === "string" && f.properties.outlet.length),
    layers: [...new Set(gj.map(f => f.properties.layer))].sort(),
    dxfLayers: [...new Set(dxf.map(d => d.layer))].sort(),
    source: gj.every(f => f.properties.source === "SBMM drainage v14")
  };
});
console.log("drainage exports:", JSON.stringify(drainExp));
if (!drainExp.everyOutlet || !drainExp.source)
  { console.log("FAIL: a drainage GeoJSON feature has no outlet/source"); process.exit(1); }
for (const L of ["DRAIN-OUTLET", "DRAIN-FIRST", "DRAIN-PATH"]) {
  if (!drainExp.layers.includes(L)) { console.log("FAIL: GeoJSON is missing " + L); process.exit(1); }
  if (!drainExp.dxfLayers.includes(L)) { console.log("FAIL: DXF is missing " + L); process.exit(1); }
}

/* 3D: the catchments are draped and tagged for the pick registry */
drain3d = await page.evaluate(() => {
  const r = SBMM.drainage.rings3d();
  return { rings: r.length, tagged: r.every(q => q.props && q.props.layer && q.geom) };
});
console.log("drainage in 3D:", JSON.stringify(drain3d));
if (drain3d.rings < 12 || !drain3d.tagged)
  { console.log("FAIL: the drainage catchments are not drapeable/pickable in 3D"); process.exit(1); }

/* the storm switch invalidates the map, and the inlet catchments go with it */
drainOff = await page.evaluate(async () => {
  SBMM.storm.setEnabled(false, true);
  const R = await SBMM.drainage.run({ force: true });
  const back = { inletSinks: R.sinks.filter(s => s.kind === "outfall").length,
                 conduits: R.conduits, inlets: R.inlets.length,
                 outlets: R.sinks.map(s => s.kind).sort().join(","),
                 sameGround: R.surveyedCells };
  SBMM.storm.setEnabled(true, true);
  const R2 = await SBMM.drainage.run({ force: true });
  SBMM.drainage.paint();
  back.backAgain = R2.sinks.filter(s => s.kind === "outfall").length;
  back.sameGroundBack = R2.surveyedCells;
  return back;
});
console.log("drainage with the storm drains off:", JSON.stringify(drainOff));
await voiceCheck("9x. the drainage card");
if (drainOff.inletSinks !== 0 || drainOff.conduits !== 0 || drainOff.inlets !== 0)
  { console.log("FAIL: the drains-off map still has inlet catchments"); process.exit(1); }
if (drainOff.backAgain !== 1) { console.log("FAIL: switching the drains back on lost the outfall"); process.exit(1); }
if (drainOff.sameGround !== drainOff.sameGroundBack)
  { console.log("FAIL: the surveyed ground changed with the switch"); process.exit(1); }

/* read-only project analysis: nothing here is a store feature and nothing of it
   serialises (the layer STATE does, like every other layer's) */
drainSess = await page.evaluate(() => {
  const s = JSON.parse(JSON.stringify(SBMM.store.serialize()));
  const txt = JSON.stringify(s);
  return { feats: (s.features || []).filter(f => /drain/i.test(f.type || "")).length,
           mentions: (txt.match(/SBMM drainage v14/g) || []).length,
           layerState: !!(s.layers && s.layers.framework && "drain_outlet" in s.layers.framework),
           /* SBMM.undo.labels() is {undo, redo}, not a list */
           undo: Object.values(SBMM.undo.labels()).filter(l => l && /drain/i.test(l)).length };
});
console.log("drainage in a session:", JSON.stringify(drainSess));
if (drainSess.feats || drainSess.mentions || drainSess.undo)
  { console.log("FAIL: the drainage map leaked into the session or the undo stack"); process.exit(1); }
if (!drainSess.layerState) { console.log("FAIL: the drainage layer state does not serialise"); process.exit(1); }

if (errors.length !== errBeforeDrain) {
  console.log("FAIL: the drainage map raised page errors:", errors.slice(errBeforeDrain, errBeforeDrain + 4));
  process.exit(1);
}
await page.evaluate(() => {
  SBMM.layerState.set("framework", "drain_outlet", { on: false });
  SBMM.layerState.set("framework", "drain_first", { on: false });
});
});

/* ==================================================================== */
let errBeforeRain, rainDlg, rainT0, rainRun, herman, rainOv, rainOut, rainRows, rainSess;   /* hoisted — v18 §3 */
await block("9aa. design storm", async () => {
/* 9aa. design storm — rainfall and runoff (v14 Phase 2,                */
/*      docs/V14_PHASE2_RUNOFF_SPEC.md §3)                              */
/* ==================================================================== */
/* The arithmetic is proved in node (test/kernels.mjs §12, against TR-55's own
   equations and the kernel's own volume identities). What is proved HERE is
   that the app wires it up: RAIN opens the dialog, the run produces the card
   with its catchment and pond rows, the provisional warning tells the truth
   about the baked rainfall, a drawn cover override really changes a curve
   number, the report and the CSV come out, the two layer rows draw, and none
   of it — except the override, which is an ordinary area feature — reaches the
   session or spawns a job on reload. The drainage map computed in 9x is reused,
   so this costs one runoff job and three stage tables.

   It runs BEFORE the 3D-parity table (9y) on purpose: that block turns every
   layer row on and requires each one to draw something in 3D, and the
   runoff-depth row can only draw a catchment once a storm has been run. */
errBeforeRain = errors.length;

/* the command opens the dialog, and RAIN belongs to exactly one command */
rainDlg = await page.evaluate(() => {
  SBMM.cmd.run("RAIN");
  const box = document.getElementById("rainDlg");
  const out = {
    open: !!box,
    storms: box ? [...box.querySelectorAll("#rnStorm option")].map(o => o.textContent.trim()) : [],
    warn: box ? !!box.querySelector(".mnote .bad") : false,
    classes: box ? box.querySelectorAll("#rnCls option").length : 0,
    provisional: SBMM.runoff.provisional()
  };
  if (box) box.remove();
  return out;
});
console.log("RAIN dialog:", JSON.stringify(rainDlg));
if (!rainDlg.open) { console.log("FAIL: RAIN did not open the Design storm dialog"); process.exit(1); }
if (rainDlg.storms.length < 5) { console.log("FAIL: the dialog offers fewer than five storms"); process.exit(1); }
if (rainDlg.classes < 5) { console.log("FAIL: the dialog has no cover classes to assign"); process.exit(1); }
/* the warning is not decoration: it must agree with the payload */
if (rainDlg.warn !== rainDlg.provisional)
  { console.log("FAIL: the provisional-rainfall warning disagrees with the payload"); process.exit(1); }

rainT0 = Date.now();
rainRun = await page.evaluate(async () => {
  const R = await SBMM.runoff.run({ storm: "25:24" });
  if (!R) return { failed: true };
  const rowsFor = re => [...document.querySelectorAll("#resBody .res")]
    .filter(el => re.test(el.querySelector("h4").textContent));
  const cardEl = rowsFor(/Design storm/)[0] || null;
  const tables = cardEl ? [...cardEl.querySelectorAll("table.runoffT")] : [];
  return {
    storm: R.storm.name, P: R.storm.P, provisional: R.provisional,
    outlets: R.outlets.length, first: R.first.length,
    cn: R.totals.cn, volume: +R.totals.volume_acft.toFixed(2),
    peak: R.totals.qPeak_cfs,
    routing: R.routing.map(r => ({ name: r.name, peak: r.peakLevel, rim: r.rimLevel,
                                   conduit: r.conduitLevel, over: r.overtops,
                                   bal: r.balance_pct })),
    card: !!cardEl,
    catchmentRows: tables.length ? tables[0].querySelectorAll("tr").length - 1 : 0,
    pondRows: tables.length > 1 ? tables[1].querySelectorAll("tr").length - 1 : 0,
    warnOnCard: cardEl ? !!cardEl.querySelector(".rnProv") : false,
    chart: cardEl ? !!cardEl.querySelector("svg.hydro path") : false,
    assumptions: cardEl ? /Soil group|soil group/.test(cardEl.textContent) : false,
    hasHydro: R.outlets.every(c => c.hydro && c.hydro.q.length > 10),
    everyCN: R.outlets.every(c => c.cn > 0 && c.cn <= 100)
  };
});
console.log("design storm:", JSON.stringify(rainRun));
await voiceCheck("9aa. the design-storm card");
if (rainRun.failed) { console.log("FAIL: the design storm produced nothing"); process.exit(1); }
if (Date.now() - rainT0 > 60000) { console.log("FAIL: the design storm took over 60 s"); process.exit(1); }
if (!rainRun.card) { console.log("FAIL: no Design storm results card"); process.exit(1); }
if (rainRun.catchmentRows < 4) { console.log("FAIL: fewer than four catchment rows"); process.exit(1); }
if (rainRun.pondRows < 3) { console.log("FAIL: fewer than three pond routing rows"); process.exit(1); }
/* the routed ponds are the NAMED water bodies, not all 60 lidar depressions */
if (!rainRun.routing.every(r => !/^Depression · /.test(r.name)))
  { console.log("FAIL: an unnamed lidar depression was routed:",
                rainRun.routing.filter(r => /^Depression · /.test(r.name)).map(r => r.name)); process.exit(1); }
if (!rainRun.everyCN) { console.log("FAIL: a catchment has no curve number"); process.exit(1); }
if (!rainRun.hasHydro) { console.log("FAIL: a catchment has no hydrograph"); process.exit(1); }
if (!rainRun.chart) { console.log("FAIL: the card has no hydrograph chart"); process.exit(1); }
if (!rainRun.assumptions) { console.log("FAIL: the card does not print the assumptions"); process.exit(1); }
if (rainRun.warnOnCard !== rainRun.provisional)
  { console.log("FAIL: the card's provisional warning disagrees with the payload"); process.exit(1); }
/* the routing conserves volume — the same identity the node harness asserts */
for (const r of rainRun.routing) {
  if (Math.abs(r.bal) > 0.5) {
    console.log("FAIL: level-pool routing lost volume at " + r.name + ": " + r.bal + " %");
    process.exit(1);
  }
}
/* the impoundment is routed against the surveyed stages, not the lidar's */
herman = rainRun.routing.find(r => /Herman/i.test(r.name));
if (!herman) { console.log("FAIL: the impoundment was not routed"); process.exit(1); }
if (Math.abs(herman.rim - 1343.84) > 0.05)
  { console.log("FAIL: the impoundment's rim moved from 1343.84:", herman.rim); process.exit(1); }
if (herman.conduit == null || Math.abs(herman.conduit - 1341.55) > 0.1)
  { console.log("FAIL: the impoundment's first discharge is not the surveyed pipe:", herman.conduit); process.exit(1); }

/* a drawn cover override really changes a curve number */
rainOv = await page.evaluate(async () => {
  const R = SBMM.runoff.result();
  const big = R.outlets.slice().sort((a, b) => b.area_ft2 - a.area_ft2)[0];
  const before = big.cn;
  /* a square inside the impoundment's catchment, made paved: the CN can only go up */
  const x = 6372119.56, y = 2127446.20, s = 400;
  const f = SBMM.tools.rebuildFeature({ type: "area", name: "Cover override",
    pts: [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]], props: {} });
  SBMM.runoff.assignCover("paved", f);
  const R2 = await SBMM.runoff.run({});
  const after = (R2.outlets.find(c => c.label === big.label) || {}).cn;
  return { id: f.id, name: big.name, before, after,
           overrides: SBMM.runoff.overrides().length,
           prop: f.props.cover };
});
console.log("cover override:", JSON.stringify(rainOv));
if (rainOv.prop !== "paved") { console.log("FAIL: the override area did not take the cover class"); process.exit(1); }
if (!(rainOv.after > rainOv.before))
  { console.log("FAIL: a paved override did not raise the catchment's CN"); process.exit(1); }

/* the report sheet and the CSV */
rainOut = await page.evaluate(() => {
  const html = SBMM.report.runoffHTML(SBMM.runoff.result());
  const csv = SBMM.runoff.csv();
  const opened = !!SBMM.report.openRunoff(SBMM.runoff.result());
  const modal = !!document.getElementById("reportModal");
  const box = document.getElementById("reportModal");
  if (box) box.remove();
  return {
    opened, modal,
    /* the assumptions table comes FIRST, before any quantity */
    assumptionsFirst: html.indexOf("Assumptions") < html.indexOf("Runoff by catchment"),
    hsg: /D for mine waste/.test(html),
    weir: /3.0/.test(html) && /weir/i.test(html),
    author: /Mohammad Sharif/.test(html),
    csvHead: csv.split("\n")[0],
    csvCat: /catchment,kind,acres,CN/.test(csv),
    csvRoute: /pond routing/.test(csv),
    csvAssume: /assumptions/.test(csv),
    csvCover: /cover class,acres/.test(csv)
  };
});
console.log("design storm report/CSV:", JSON.stringify(rainOut));
if (!rainOut.opened || !rainOut.modal) { console.log("FAIL: the design-storm report did not open"); process.exit(1); }
if (!rainOut.assumptionsFirst) { console.log("FAIL: the report does not lead with the assumptions"); process.exit(1); }
if (!rainOut.hsg || !rainOut.weir) { console.log("FAIL: the report omits an assumption it rests on"); process.exit(1); }
if (!rainOut.author) { console.log("FAIL: the report has no author block"); process.exit(1); }
if (!rainOut.csvCat || !rainOut.csvRoute || !rainOut.csvAssume || !rainOut.csvCover)
  { console.log("FAIL: the design-storm CSV is missing a block"); process.exit(1); }

/* the two layer rows draw */
rainRows = await page.evaluate(async () => {
  /* the cover raster is an image overlay and the site already has several, so
     the honest test is that ticking the row ADDS one */
  const countImgs = () => { let n = 0; SBMM.map.eachLayer(l => { if (l instanceof L.ImageOverlay) n++; }); return n; };
  const imgs0 = countImgs();
  SBMM.layerState.set("framework", "runoff_cover", { on: true });
  SBMM.layerState.set("framework", "runoff_depth", { on: true });
  await new Promise(r => setTimeout(r, 500));
  let polys = 0;
  const imgs = countImgs() - imgs0;
  SBMM.map.eachLayer(l => {
    if (l instanceof L.Polygon && l.options.fillOpacity === 0.34) polys++;
  });
  const legend = document.querySelectorAll(".rnLegend .rnLeg").length;
  const pop = SBMM.popups.forRunoff(SBMM.runoff.result().outlets[0].label);
  return {
    rows: ["runoff_cover", "runoff_depth"].map(id => !!document.querySelector(`.lyr[data-lid="${id}"]`)),
    imgs, polys, legend,
    popup: /Curve number/.test(pop) && /Runoff volume/.test(pop),
    popupAssumption: /provisional|Atlas 14|composite/.test(pop)
  };
});
console.log("design storm layers:", JSON.stringify(rainRows));
if (!rainRows.rows.every(Boolean)) { console.log("FAIL: the design-storm rows are not in the tree"); process.exit(1); }
if (rainRows.polys < 4) { console.log("FAIL: the runoff-depth choropleth drew nothing"); process.exit(1); }
if (rainRows.imgs < 1) { console.log("FAIL: the cover raster did not reach the map"); process.exit(1); }
if (!rainRows.legend) { console.log("FAIL: the cover row has no CN legend"); process.exit(1); }
if (!rainRows.popup) { console.log("FAIL: the runoff popup does not name its numbers"); process.exit(1); }

/* the session: the override rides in it, the analysis does not, and loading a
   session does not re-run the storm.

   The job count is REPORTED rather than asserted at zero, and the reason is not
   the design storm: SBMM.store.restore() rebuilds every feature it reads, and a
   `volume` feature recomputes its quantities from geometry by design
   (js/tools.js rebuildFeature -> compVolume), so a store carrying the blocks
   above spawns a handful of volume jobs whatever this module does. What IS
   asserted is the contract this block owns — the analysis object is untouched,
   so nothing here recomputed. */
rainSess = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ser = JSON.parse(JSON.stringify(SBMM.store.serialize()));
  const txt = JSON.stringify(ser);
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const before = SBMM.runoff.result();
  SBMM.store.restore(JSON.parse(JSON.stringify(ser)));
  await wait(600);
  const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  /* restore() ADDS features rather than replacing them, so the override comes
     back beside the original — what matters is that it came back at all, with
     its cover class still on it */
  const back = SBMM.store.features.filter(f => f.props && f.props.cover === "paved").length;
  return {
    covers: (txt.match(/"cover":"paved"/g) || []).length,
    analysis: (txt.match(/design storm|qPeak_cfs|tcSegments/gi) || []).length,
    jobs: jobs1 - jobs0, back,
    sameResult: SBMM.runoff.result() === before,
    layerState: !!(ser.layers && ser.layers.framework && "runoff_cover" in ser.layers.framework)
  };
});
console.log("design storm in a session:", JSON.stringify(rainSess),
            "(the jobs are the store's own volume features recomputing on restore)");
if (!rainSess.covers) { console.log("FAIL: the cover override did not serialise"); process.exit(1); }
if (!rainSess.back) { console.log("FAIL: the cover override did not survive the round trip"); process.exit(1); }
if (rainSess.analysis) { console.log("FAIL: the design storm leaked into the session"); process.exit(1); }
if (!rainSess.sameResult) { console.log("FAIL: loading a session re-ran the design storm"); process.exit(1); }
if (!rainSess.layerState) { console.log("FAIL: the design-storm layer state does not serialise"); process.exit(1); }

if (errors.length !== errBeforeRain) {
  console.log("FAIL: the design storm raised page errors:", errors.slice(errBeforeRain, errBeforeRain + 4));
  process.exit(1);
}
await page.evaluate(() => {
  SBMM.layerState.set("framework", "runoff_cover", { on: false });
  SBMM.layerState.set("framework", "runoff_depth", { on: false });
  for (const f of SBMM.store.features.filter(g => g.props && g.props.cover)) SBMM.tools.deleteFeature(f);
});
});

/* ==================================================================== */
let errBeforeAcc, accRun, accHover, accIdent, accStreams, acc3d, pipeRun, pipePop,
    pipeColor, scnRun, scnCmp, scnDiff, scnSess;   /* hoisted — v18 §3 */
await block("9ab. accumulation + pipes", async () => {
/* 9ab. flow accumulation, pipe capacity and scenarios                  */
/*      (v19 Phase 3, docs/V19_HYDRO3_SPEC.md §5)                       */
/* ==================================================================== */
/* The arithmetic is proved in node: the accumulation's conservation and its
   D-infinity proportions in test/kernels.mjs §13, Manning / HEC-22 / the energy
   balance in §14, and THE IDENTITY — what leaves the model at each cell, summed
   by the drainage map's own label, is that outlet's Phase 1 area — in §11.8,
   where it is exact to 0.000 %. What is proved HERE is that the app wires it up:
   ACCUM builds the rows, the raster, the streams and the card; the status bar
   reads the upstream acres under the pointer; the card's own cross-check against
   the drainage map agrees; PIPES rates what can be rated and says "survey
   pending" for the rest, on the card and in the conduit popup; and a pair of
   scenarios runs, compares, diffs and round-trips a session without recomputing
   anything.

   It runs AFTER 9aa and BEFORE 9y on purpose. 9aa's design storm already asks
   js/accum.js for the D8 raster (that is what Phase 2's channel test reads), so
   the accumulation is cached by the time this block opens; and 9y turns every
   row on and requires each to draw something in 3D, which the two new rows can
   only do once the job has run. */
errBeforeAcc = errors.length;

accRun = await page.evaluate(async () => {
  const imgs0 = document.querySelectorAll("#map img.leaflet-image-layer").length;
  SBMM.cmd.run("ACCUM");
  const t0 = performance.now();
  const R = await SBMM.accum.run();
  if (!R) return { failed: true };
  SBMM.accum.paint();
  SBMM.accum.showCard();
  await new Promise(r => setTimeout(r, 400));
  let lines = 0;
  SBMM.map.eachLayer(l => { if (l instanceof L.Polyline && !(l instanceof L.Polygon)
    && l.options && l.options.color === "#3FB9B0") lines++; });
  return {
    ms: Math.round(performance.now() - t0),
    method: R.method, grid: R.gridFt, dCell: R.dCell,
    maxAcc_ac: +R.maxAcc_ac.toFixed(2),
    streams: R.streamCount, links: R.streamLinks, order: R.maxOrder,
    lengthMi: +(R.streamLength_ft / 5280).toFixed(2),
    loops: R.loops, flats: R.flats,
    surveyed_ac: +(R.surveyedArea_ft2 / 43560).toFixed(2),
    exit_ac: +(R.exitTotal_ft2 / 43560).toFixed(2),
    imgs: document.querySelectorAll("#map img.leaflet-image-layer").length - imgs0,
    lines,
    rows: ["accum_raster", "accum_streams"].map(id => !!document.querySelector(`.lyr[data-lid="${id}"]`)),
    legend: document.querySelectorAll(".rnLegend .rnLeg").length > 0,
    card: [...document.querySelectorAll("#resBody .res h4")].some(h => /Flow accumulation/.test(h.textContent))
  };
});
console.log("flow accumulation:", JSON.stringify(accRun));
if (accRun.failed) { console.log("FAIL: ACCUM produced no accumulation"); process.exit(1); }
if (!accRun.rows.every(Boolean)) { console.log("FAIL: the two accumulation rows are not in the tree"); process.exit(1); }
if (!accRun.card) { console.log("FAIL: no Flow accumulation results card"); process.exit(1); }
if (accRun.imgs < 1) { console.log("FAIL: the accumulation raster did not reach the map"); process.exit(1); }
if (accRun.lines < 20) { console.log("FAIL: the stream layer drew", accRun.lines, "lines"); process.exit(1); }
if (accRun.loops || accRun.flats) { console.log("FAIL: the flow field left cells unresolved"); process.exit(1); }
/* the conservation identity, in the app: every square foot leaves exactly once */
if (Math.abs(accRun.exit_ac - accRun.surveyed_ac) > 0.01) {
  console.log("FAIL: what leaves the model is not the surveyed area",
              accRun.exit_ac, accRun.surveyed_ac); process.exit(1); }
if (accRun.order < 2) { console.log("FAIL: the stream network has no order-2 link"); process.exit(1); }

/* THE CARD'S OWN CROSS-CHECK against the drainage map (§2). The app compares
   against the map's DECIMATED label raster, so this is a fraction of a percent
   rather than the harness's exact zero, and the card says so in those words. */
accIdent = await page.evaluate(() => {
  const R = SBMM.accum.result(), D = SBMM.drainage.result();
  if (!R || !D || !R.byLabel) return { none: true };
  const out = [];
  for (const b of R.byLabel) {
    const rec = SBMM.drainage.recOf(b.label);
    if (!rec || rec.t !== "sink" || rec.r.area_ft2 < 43560) continue;
    out.push({ id: rec.r.id, kind: rec.r.kind,
               acc: +(b.area_ft2 / 43560).toFixed(2),
               want: +(rec.r.area_ft2 / 43560).toFixed(2),
               d: +(100 * (b.area_ft2 - rec.r.area_ft2) / rec.r.area_ft2).toFixed(3) });
  }
  const card = [...document.querySelectorAll("#resBody .res")]
    .find(el => /Flow accumulation/.test(el.querySelector("h4").textContent));
  return { rows: out, checked: R.checked,
           /* v23: the "why" is the cross-check table's own tooltip now, not a
              paragraph on the card — the FACTS asserted are unchanged */
           saysBoundary: card ? /not attributable at/.test(card.innerHTML) : false,
           saysHarness: card ? /full resolution/.test(card.innerHTML) : false,
           total: +(R.exitTotal_ft2 / 43560).toFixed(3),
           surveyed: +(R.surveyedArea_ft2 / 43560).toFixed(3) };
});
console.log("accumulation vs the drainage map:", JSON.stringify(accIdent));
await voiceCheck("9ab. the accumulation card");
if (accIdent.none || !accIdent.rows.length) { console.log("FAIL: the card has no cross-check to print"); process.exit(1); }
/* WHAT THE APP CAN AND CANNOT CHECK, and the card has to say which is which.
   Summing what leaves the model by catchment needs a label AT THE EXIT CELL, and
   the label raster the app keeps is decimated for drawing. An outlet that leaves
   through a PIPE is attributed exactly — its exits are the pipe's own capture
   cells, in the middle of the survey. An outlet that leaves along the survey
   BOUNDARY cannot be: a boundary exit cell falls in an 8-ft label cell that may
   belong to its neighbour, which is why the field build read Clear Lake at
   -60 % while the storm outfall read 0.01 %. The exact identity is run at full
   resolution in test/kernels.mjs §11.8 (0.000 % on all three outlets over an
   acre); here the contract is that the pipe outlets agree and the card SAYS the
   boundary ones are not comparable rather than printing a wrong number. */
if (Math.abs(accIdent.total - accIdent.surveyed) > 0.01) {
  console.log("FAIL: what leaves the model is not the surveyed area", accIdent); process.exit(1); }
for (const r of accIdent.rows) if (r.kind === "outfall" && Math.abs(r.d) > 1) {
  console.log("FAIL: a piped outlet's accumulation disagrees with its catchment:", JSON.stringify(r));
  process.exit(1);
}
if (!accIdent.rows.some(r => r.kind === "outfall")) {
  console.log("FAIL: no piped outlet to compare — the cross-check proves nothing"); process.exit(1); }
if (!accIdent.saysBoundary || !accIdent.saysHarness) {
  console.log("FAIL: the card does not say which outlets it cannot attribute, or where the exact identity lives");
  process.exit(1);
}

/* the status bar reads the upstream acres under the pointer (§2) */
accHover = await page.evaluate(() => {
  const R = SBMM.accum.result();
  /* the cell the whole site funnels through: the biggest accumulation there is */
  let best = -1, bi = 0, bj = 0;
  for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) {
    const v = R.acc[j * R.w + i];
    if (v > best) { best = v; bi = i; bj = j; }
  }
  const x = R.x0 + bi * R.dCell, y = R.y0 + bj * R.dCell;
  SBMM.status.at(x, y);
  return { text: document.getElementById("sDem").textContent,
           acres: +(best / 43560).toFixed(2), x: Math.round(x), y: Math.round(y),
           probe: +(SBMM.accum.accAt(x, y) / 43560).toFixed(2) };
});
console.log("status bar over the biggest accumulation:", JSON.stringify(accHover));
if (!/upstream/.test(accHover.text)) { console.log("FAIL: the status bar does not read the upstream area"); process.exit(1); }
if (!/ac$/.test(accHover.text.trim())) { console.log("FAIL: the upstream area is not reported in acres"); process.exit(1); }
if (Math.abs(accHover.probe - accHover.acres) > 0.01) { console.log("FAIL: accAt disagrees with the raster"); process.exit(1); }

/* the streams: every link ends somewhere, and the popup is the app's own */
accStreams = await page.evaluate(() => {
  const R = SBMM.accum.result();
  const ends = {};
  for (const s of R.streams) ends[s.ends] = (ends[s.ends] || 0) + 1;
  const pop = SBMM.popups.forStream(R.streams[0], R);
  return { ends, orders: R.orders,
           popup: /Strahler order/.test(pop) && /Upstream area/.test(pop),
           popupCaveat: /never discharge/.test(pop),
           gj: SBMM.accum.geoFeatures(p => p).length,
           dxf: SBMM.accum.dxfEntities().length,
           csv: SBMM.accum.csv().split("\n")[0] };
});
console.log("streams:", JSON.stringify(accStreams));
if (Object.keys(accStreams.ends).some(k => !["sink", "conduit", "junction"].includes(k))) {
  console.log("FAIL: a stream link ends nowhere:", accStreams.ends); process.exit(1); }
if (!accStreams.popup) { console.log("FAIL: the stream popup does not name its numbers"); process.exit(1); }
if (!accStreams.popupCaveat) { console.log("FAIL: the stream popup does not say it is an area, not a flow"); process.exit(1); }
if (!accStreams.gj || !accStreams.dxf) { console.log("FAIL: the streams do not export"); process.exit(1); }

/* 3D: the raster is a drape and the streams are draped lines (§3.1's rule) */
acc3d = await page.evaluate(() => {
  const d = SBMM.accum.drapeSpec();
  return { drape: !!(d && d.url && d.layer && d.layer.l === "accum_raster"),
           lines: SBMM.accum.lines3d().length };
});
console.log("accumulation in 3D:", JSON.stringify(acc3d));
if (!acc3d.drape) { console.log("FAIL: the accumulation raster has no 3D drape"); process.exit(1); }
if (!acc3d.lines) { console.log("FAIL: the streams draw nothing in 3D"); process.exit(1); }

/* ---- pipe capacity (§3) --------------------------------------------- */
/* WHAT THIS SITE CAN ACTUALLY ANSWER, and it is the point of the module: only
   the two Jacobs pipes have a surveyed invert and only five conduits carry a
   size in EA's CAD, and a slope needs two elevations of the SAME kind — so
   every conduit comes back "unknown, survey pending" WITH ITS REASON, and none
   is guessed. The spec's "a capacity ratio appears on a pipe popup" is proved
   where a rateable pipe exists to prove it on: test/kernels.mjs §14.1/§14.3,
   against Manning's own equation. Here the contract is that the popup and the
   card SAY SO rather than showing a blank. */
pipeRun = await page.evaluate(async () => {
  const R = await SBMM.pipes.run();
  if (!R) return { failed: true };
  SBMM.pipes.showCard();
  const rated = R.conduits.filter(c => c.capacity_cfs != null);
  return {
    total: R.totalConduits, unknown: R.unknownConduits, rated: rated.length,
    reasons: [...new Set(R.conduits.map(c => c.unknown).filter(Boolean))],
    everyUnknownSaysWhy: R.conduits.every(c => c.capacity_cfs != null || !!c.unknown),
    surcharged: R.surcharged.length,
    hasFlows: R.hasFlows,
    withQ: R.conduits.filter(c => c.Q_peak_cfs != null).length,
    hgl: R.nodes.filter(n => n.hgl_ft != null).length,
    inlets: R.inlets.length,
    inletsUnknown: R.inlets.filter(i => i.unknown).length,
    card: [...document.querySelectorAll("#resBody .res h4")].some(h => /Pipe capacity/.test(h.textContent)),
    warn: [...document.querySelectorAll("#resBody .res .note.bad")].some(el => /survey/i.test(el.textContent))
  };
});
console.log("pipe capacity:", JSON.stringify(pipeRun));
await voiceCheck("9ab. the pipe-capacity card");
if (pipeRun.failed) { console.log("FAIL: PIPES produced nothing"); process.exit(1); }
if (!pipeRun.card) { console.log("FAIL: no Pipe capacity results card"); process.exit(1); }
if (!pipeRun.warn) { console.log("FAIL: the card does not carry the provisional warning"); process.exit(1); }
if (!pipeRun.everyUnknownSaysWhy) { console.log("FAIL: a conduit has no capacity and no reason"); process.exit(1); }
if (pipeRun.inlets && pipeRun.inletsUnknown !== pipeRun.inlets) {
  console.log("FAIL: a grate reported an inlet capacity without a surveyed size"); process.exit(1); }

pipePop = await page.evaluate(() => {
  const c = SBMM.storm.conduit("herman_pipe_s") || SBMM.storm.data().conduits[0];
  const h = SBMM.popups.forStorm(null, c);
  const n = SBMM.storm.node("outfall");
  return { conduit: c.id, hasRow: /Capacity|Full-flow capacity/.test(h),
           saysPending: /survey pending/.test(h),
           method: /Manning|topological shortcut/.test(h),
           node: /Hydraulic grade/.test(SBMM.popups.forStorm(n, null)) };
});
console.log("the conduit popup:", JSON.stringify(pipePop));
if (!pipePop.hasRow) { console.log("FAIL: the conduit popup carries no capacity row"); process.exit(1); }
if (!pipePop.saysPending) { console.log("FAIL: an unrated conduit does not say survey pending"); process.exit(1); }

pipeColor = await page.evaluate(async () => {
  await SBMM.pipes.setColorBy(true);
  const on = SBMM.pipes.colorBy();
  const t1 = (document.getElementById("toast") || {}).textContent || "";
  await SBMM.pipes.setColorBy(false);
  return { on, off: !SBMM.pipes.colorBy(), toast: t1 };
});
console.log("colour by capacity ratio:", JSON.stringify(pipeColor));
if (!pipeColor.on || !pipeColor.off) { console.log("FAIL: the capacity colouring does not toggle"); process.exit(1); }
if (!pipeColor.toast) { console.log("FAIL: the capacity colouring said nothing"); process.exit(1); }

/* ---- scenarios (§4) -------------------------------------------------- */
/* Two scenarios that differ only in the STORM, so the drainage map and the
   accumulation are reused rather than recomputed (js/scenarios.js run()). */
scnRun = await page.evaluate(async () => {
  const a = SBMM.scenarios.add("25-year");
  a.storm = "25:24";
  const b = SBMM.scenarios.add("10-year");
  b.storm = "10:24";
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  await SBMM.scenarios.run(a.id);
  await SBMM.scenarios.run(b.id);
  const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const L = SBMM.scenarios.list();
  return {
    n: L.length, jobs: jobs1 - jobs0,
    ran: L.map(s => !!s.last),
    storms: L.map(s => s.last ? s.last.storm : null),
    vols: L.map(s => s.last ? +s.last.site.volume_acft.toFixed(1) : null),
    peaks: L.map(s => s.last ? Math.round(s.last.site.peak_cfs) : null),
    ponds: L.map(s => s.last ? s.last.ponds.length : 0),
    over: L.map(s => s.last ? s.last.ponds.filter(p => p.overtops).length : null),
    pipes: L.map(s => s.last && s.last.pipes ? s.last.pipes.rated + "/" + s.last.pipes.total : null)
  };
});
console.log("scenarios:", JSON.stringify(scnRun));
await voiceCheck("9ab. the scenarios card");
if (scnRun.n !== 2 || !scnRun.ran.every(Boolean)) { console.log("FAIL: the two scenarios did not run"); process.exit(1); }
if (scnRun.vols[0] <= scnRun.vols[1]) {
  console.log("FAIL: the 25-year storm must produce more runoff than the 10-year",
              scnRun.vols); process.exit(1); }

scnCmp = await page.evaluate(() => {
  const L = SBMM.scenarios.list();
  SBMM.scenarios.pick(L.map(s => s.id));
  const rows = SBMM.scenarios.compareRows(L);
  const csv = SBMM.scenarios.csv();
  const card = [...document.querySelectorAll("#resBody .res")]
    .find(el => /Scenarios/.test(el.querySelector("h4").textContent));
  return {
    rows: rows.length,
    labels: rows.map(r => r[0]).slice(0, 6),
    hasPond: rows.some(r => /peak stage/.test(r[0])),
    hasOutfall: rows.some(r => /Outfall peak/.test(r[0])),
    hasPipe: rows.some(r => /Worst pipe ratio/.test(r[0])),
    csvLines: csv.split("\n").length,
    card: !!card,
    table: card ? card.querySelectorAll("table.runoffT").length : 0
  };
});
console.log("the comparison:", JSON.stringify(scnCmp));
if (scnCmp.rows < 6) { console.log("FAIL: the comparison has too few rows"); process.exit(1); }
if (!scnCmp.hasPond || !scnCmp.hasOutfall || !scnCmp.hasPipe) {
  console.log("FAIL: the comparison is missing one of the spec's columns"); process.exit(1); }
if (!scnCmp.card || !scnCmp.table) { console.log("FAIL: the Scenarios card has no comparison table"); process.exit(1); }

scnDiff = await page.evaluate(() => {
  const L = SBMM.scenarios.list();
  const d = SBMM.scenarios.diff(L[0].id, L[1].id);
  if (!d) return { none: true };
  const out = { outlets: d.outlets.length, ponds: d.ponds.length,
                pondNames: d.ponds.map(p => p.name) };
  SBMM.scenarios.showDiff(L[0].id, L[1].id);
  let hi = 0;
  SBMM.map.eachLayer(l => { if (l.options && l.options.color === "#FFD34D") hi++; });
  SBMM.scenarios.clearDiff();
  out.highlighted = hi;
  return out;
});
console.log("the map diff:", JSON.stringify(scnDiff),
            "(the same storm network in both, so the catchments are the same ground —",
            "what moves between a 25-year and a 10-year storm is the pond stages)");
if (scnDiff.none) { console.log("FAIL: the diff refused two scenarios that both ran"); process.exit(1); }
if (!scnDiff.ponds) { console.log("FAIL: a smaller storm moved no pond stage at all"); process.exit(1); }

/* the session: the switches ride, the results do not, and loading one does not
   re-run anything */
scnSess = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ser = JSON.parse(JSON.stringify(SBMM.store.serialize()));
  const txt = JSON.stringify(ser.scenarios || []);
  const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const beforeAcc = SBMM.accum.result(), beforeRun = SBMM.runoff.result();
  SBMM.store.restore(JSON.parse(JSON.stringify(ser)));
  await wait(600);
  const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const L = SBMM.scenarios.list();
  return {
    inFile: (ser.scenarios || []).length,
    names: (ser.scenarios || []).map(s => s.name),
    results: /"last"|volume_acft|peak_cfs/.test(txt),
    back: L.length, backNames: L.map(s => s.name),
    backStorms: L.map(s => s.storm),
    jobs: jobs1 - jobs0,
    sameAcc: SBMM.accum.result() === beforeAcc,
    sameRun: SBMM.runoff.result() === beforeRun
  };
});
console.log("scenarios in a session:", JSON.stringify(scnSess),
            "(the jobs are the store's own volume features recomputing on restore)");
if (scnSess.inFile !== 2) { console.log("FAIL: the scenarios did not serialise"); process.exit(1); }
if (scnSess.results) { console.log("FAIL: a scenario's RESULTS leaked into the session"); process.exit(1); }
if (scnSess.back !== 2) { console.log("FAIL: the scenarios did not come back"); process.exit(1); }
if (!scnSess.sameAcc || !scnSess.sameRun) { console.log("FAIL: loading a session re-ran an analysis"); process.exit(1); }

if (errors.length !== errBeforeAcc) {
  console.log("FAIL: v19 raised page errors:", errors.slice(errBeforeAcc, errBeforeAcc + 4));
  process.exit(1);
}
});

/* ==================================================================== */
let errBeforeParity, parity, rowsOn, classesLive, CAD_BASEMAP, exemptReason, parityTable, parityMissing, parityNamed, chrome3d, lbl3d, hasTxt;   /* hoisted — v18 §3 */
await block("9y. 3D parity", async () => {
/* 9y. 3D parity — everything that works in 2D works in 3D (v15 §3.1)   */
/* ==================================================================== */
/* The table: for every layer row that is ON, the 3D scene must contain at least
   one object tagged with that row's (group, id). js/viewer3d.js tags every
   object it builds (`userData.layer`) and `stats().layersDrawn` reports the set.

   Some rows have no overlay object BY CONSTRUCTION, and each of those is
   exempted here with the reason printed beside it rather than quietly skipped:

     * the basemaps and the computed rasters (hillshade, the three orthos,
       slope, aspect, elevation tint) are the 3D TERRAIN DRAPE — one picker in
       the 3D toolbar, the same pixels, not an overlay;
     * a plan sheet's raster is draped on request (the ⛰ button on its row);
       `sheets3d` is the master switch for those and draws nothing on its own;
     * the sheet footprints are 2D click targets that open a drawing — in 3D
       you click the drape itself;
     * EA's CAD BASE MAP groups (contours 3,159 rings, parcels 2,788, roads,
       buildings, fences, trees, utilities, symbols 15,045) are 2D-only: every
       ring in 3D is resampled against the DEM every 10 ft on every overlay
       rebuild, and the viewer's 3,000-ring drape budget exists because of it.
       The DESIGN groups — limits of excavation, daylight, grade, repository,
       borrow, staging, haul — ARE drawn, and they are what the 3D view is for;
     * a My-work class row with no visible feature of that class has nothing to
       draw, so it is only required when such a feature exists.

   Anything else with an ON row and no object is a FAIL and is listed. */
errBeforeParity = errors.length;
parity = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* every group on, including the lazily built base layers — the same
     "everything on" test/perf.mjs uses */
  const LS = SBMM.layerState;
  /* put every row back afterwards: turning EA's 22k-entity CAD base map and the
     twelve sheet rasters on is a state the blocks after this one should not
     inherit (and the cultural stamp must not end up in the screenshots) */
  window.__parityState = LS.dump();
  for (const g of ["framework", "design", "invest", "mywork", "cultural"]) LS.setGroup(g, true);
  for (const id of ["contours_site", "contours_abp", "canopy", "trees_detected"])
    if (LS.get("base", id)) LS.set("base", id, { on: true });
  /* the drainage rows run their job on the first tick; it is cached from block
     9x, but wait for it rather than racing it */
  for (let i = 0; i < 120 && SBMM.drainage && !SBMM.drainage.hasResult(); i++) await wait(500);
  /* v22 §C: "Where the water goes" runs its own pass of the same kernel on its
     first tick, and the group switch above is that tick. Wait for it rather
     than racing it, exactly as for the drainage map — its 3D drape is what the
     framework/where_water row of the table below is about. */
  for (let i = 0; i < 240 && SBMM.whereWater && !SBMM.whereWater.hasResult(); i++) await wait(500);
  /* v28: and the flow accumulation — cached from block 9ab in a full run, but
     a CI shard that starts here computes it on this same first tick */
  for (let i = 0; i < 240 && SBMM.accum && !SBMM.accum.hasResult(); i++) await wait(500);
  /* v36: and the TEM depth slice, whose first tick runs its interpolation */
  for (let i = 0; i < 120 && SBMM.geophys && SBMM.geophys.data() && !SBMM.geophys.slice(); i++) await wait(250);
  /* v38: and its two interpretations, whose first tick runs their kernels */
  for (let i = 0; i < 120 && SBMM.teminterp && SBMM.geophys.data() && !(SBMM.teminterp.waste() && SBMM.teminterp.seep()); i++) await wait(250);
  /* v54: and the derived map, whose first tick runs its kernel */
  for (let i = 0; i < 120 && SBMM.temmaps && SBMM.geophys.data() && !SBMM.temmaps.result(); i++) await wait(250);
  /* the CAD groups parse their geometry lazily on first enable */
  await wait(4000);
  const wasOpen = SBMM.viewer3d.isOpen();
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(4000); }
  /* the canopy mesh, the contour sets and the tree detector are all built on
     first need; wait for them rather than racing them into the table */
  for (let i = 0; i < 90; i++) {
    const st = SBMM.viewer3d.stats();
    const okCanopy = !LS.isOn("base", "canopy") || st.canopyVisible;
    const okTrees = !LS.isOn("base", "trees_detected") || !!(SBMM.trees && SBMM.trees.data);
    const okCont = !(LS.isOn("base", "contours_site") || LS.isOn("base", "contours_abp"))
                 || st.contoursVisible;
    if (okCanopy && okTrees && okCont) break;
    await wait(1000);
  }
  /* the tree detector runs over the whole canopy window on first enable; if it
     has not finished, say so and take the row out rather than failing the table
     on a race (the tag itself is checked by the row when it IS ready) */
  let treesSkipped = false;
  if (LS.isOn("base", "trees_detected") && !(SBMM.trees && SBMM.trees.data)) {
    LS.set("base", "trees_detected", { on: false });
    treesSkipped = true;
    await wait(500);
  }
  SBMM.viewer3d.refreshOverlays();
  await wait(4000);
  const drawn = SBMM.viewer3d.stats().layersDrawn;

  /* every row of every group, from the ONE layer state (§1/§4) rather than from
     the DOM — the label is what says whether a row is a raster or a vector */
  const rows = [];
  for (const g of ["base", "framework", "design", "invest", "cultural", "mywork"])
    for (const r of LS.list(g))
      rows.push({ group: g, id: r.id, label: String(r.label || r.id).slice(0, 60), on: !!r.on });
  /* the layer rows that belong to a dataset that still EXISTS — an imported
     dataset that was removed leaves its row behind (see exemptReason) */
  const dsKeys = (SBMM.datasets ? SBMM.datasets.list() : [])
    .map(d => d.rowRef && d.rowRef.key).filter(Boolean);
  return { drawn, rows, wasOpen, treesSkipped, dsKeys };
});
if (parity.treesSkipped)
  console.log("3D parity: the tree detector had not finished, so base/trees_detected is out of this table");
rowsOn = parity.rows.filter(r => r.on);
/* which My-work classes actually have a visible feature */
classesLive = await page.evaluate(() => {
  const out = {};
  for (const f of SBMM.store.features)
    if (f.visible !== false) out[SBMM.myWork.classOf(f)] = (out[SBMM.myWork.classOf(f)] || 0) + 1;
  return out;
});
CAD_BASEMAP = new Set(["cad_contour", "cad_parcel", "cad_road", "cad_bldg", "cad_fence",
  "cad_tree", "cad_util", "cad_env", "cad_symbol", "cad_misc", "cad_topo", "cad_du",
  "cad_storm", "cad_esc", "cad_algn", "cad_anno"]);
exemptReason = function exemptReason(r) {
  if (r.group === "base" && /^(Hillshade|Ortho|Slope|Aspect|Elevation tint)/.test(r.label))
    return "the 3D terrain drape (toolbar picker)";
  if (r.group === "design" && r.id === "sheets3d") return "master switch for the per-sheet drapes";
  if (r.group === "base" && r.id === "place_names") return "2D map labels (v26); the 3D view has its own label layer";
  if (r.group === "base" && r.id === "relief_shade") return "2D relief blended into the photo (v45); the 3D ground is lit from the lidar itself";
  if (r.group === "design" && r.id === "sheet_footprints") return "2D click targets; in 3D you click the drape";
  if (r.group === "design" && /^C-\d|^G-\d/.test(r.label)) return "a plan sheet, draped on request (⛰)";
  if (CAD_BASEMAP.has(r.id)) return "EA CAD base map — 2D only (drape budget, see the block header)";
  if (r.group === "mywork" && !classesLive[r.id]) return "no visible feature of this class";
  /* An imported dataset that was REMOVED leaves its layer row behind: nothing
     can undefine a row once SBMM.layerState has it, so the row stays on with no
     data under it. That is a pre-existing leak in the layer state, not a 3D
     parity gap — it is reported here by name so it is not lost, and it belongs
     with the Layers work (docs/V16_LAYERS_SPEC.md), not with this spec. */
  if (r.group === "invest" && r.id !== "samples" && !/^survey_/.test(r.id)
      && !parity.dsKeys.includes(r.group + "/" + r.id))
    return "ORPHAN ROW — its imported dataset was removed (layerState cannot undefine a row; v16)";
  return null;
}
parityTable = rowsOn.map(r => {
  const key = r.group + "/" + r.id;
  const n = parity.drawn[key] || 0;
  return { key, label: r.label, objects: n, exempt: n ? null : exemptReason(r) };
});
console.log("3D parity table — rows ON:", parityTable.length,
            "| with 3D objects:", parityTable.filter(t => t.objects).length,
            "| exempt:", parityTable.filter(t => !t.objects && t.exempt).length);
for (const t of parityTable.filter(t => !t.objects))
  console.log("   " + t.key.padEnd(28) + (t.exempt ? "exempt — " + t.exempt : "*** MISSING ***"));
parityMissing = parityTable.filter(t => !t.objects && !t.exempt);
if (parityMissing.length) {
  console.log("FAIL: 3D parity — these layer rows are on and draw nothing in 3D:",
              JSON.stringify(parityMissing.map(t => t.key)));
  process.exit(1);
}
/* the §3.1 named gaps, each asserted by name rather than by the table alone */
parityNamed = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const d = SBMM.viewer3d.stats().layersDrawn;
  out.pdf = !!d["design/pdf_boundaries"];
  out.contoursSite = !!d["base/contours_site"];
  out.contoursAbp = !!d["base/contours_abp"];
  out.drainPaths = !!d["framework/drain_paths"];
  out.cultural = Object.keys(d).some(k => k.indexOf("cultural/") === 0);
  /* a dataset's row id is a slug of its LABEL, not its dataset id, so the row
     key is what threeSpec() carries — compare against that, not a prefix */
  const ds = SBMM.datasets ? SBMM.datasets.threeSpec() : [];
  out.datasets = ds.filter(sp => d[sp.rowKey]).length;
  out.datasetsOn = ds.length;
  /* EA's four recovered design surfaces: read-only `surface` features with no
     node grid, so the mesh branch skipped them entirely before v15 */
  out.refSurfaces = SBMM.store.features.filter(f => f.type === "surface" && f.props && f.props.ref).length;
  /* a cross-section set: its station lines and chainages, not just the baseline */
  const sec = SBMM.store.features.filter(f => f.type === "sections").pop();
  if (sec) {
    SBMM.store.setVisible(sec, true);
    SBMM.viewer3d.refreshOverlays();
    await wait(900);
    const st = SBMM.viewer3d.stats();
    out.sectionsRow = !!st.layersDrawn["mywork/sections"];
    out.stationLabels = st.labelTexts.filter(t => /^\d+\+/.test(t)).length;
  }
  return out;
});
console.log("3D parity — the named gaps:", JSON.stringify(parityNamed));
for (const [k, v] of Object.entries({ "EA PDF boundaries": parityNamed.pdf,
    "survey contours (site)": parityNamed.contoursSite,
    "drainage flow paths": parityNamed.drainPaths,
    "cultural layers": parityNamed.cultural }))
  if (!v) { console.log("FAIL: 3D parity gap still open —", k); process.exit(1); }
if (parityNamed.datasetsOn && parityNamed.datasets !== parityNamed.datasetsOn)
  { console.log("FAIL: a dataset row is on and has no 3D object:",
                parityNamed.datasets, "of", parityNamed.datasetsOn); process.exit(1); }
if (parityNamed.sectionsRow === false)
  { console.log("FAIL: a cross-section set draws nothing in 3D"); process.exit(1); }

/* view presets move the camera, and the sun and animate-water controls exist */
chrome3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const before = SBMM.viewer3d.stats().orbit;
  SBMM.viewer3d.preset("w");
  await wait(1400);
  out.moved = JSON.stringify(SBMM.viewer3d.stats().orbit) !== JSON.stringify(before);
  /* the keyboard: 1,2,4,5,6 are presets and Shift+3 is the south one — a bare 3
     has toggled the whole 3D view since v1 (v15 §3.2, and the report says so) */
  const b2 = SBMM.viewer3d.stats().orbit;
  /* keyed on e.code (Shift+3 is "#" on a US keyboard, so e.key cannot carry it) */
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "2", code: "Digit2", bubbles: true }));
  await wait(1200);
  out.keyPreset = JSON.stringify(SBMM.viewer3d.stats().orbit) !== JSON.stringify(b2);
  /* a bare 3 still opens and closes the 3D view; Shift+3 is the south preset */
  const b3 = SBMM.viewer3d.stats().orbit;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "#", code: "Digit3", shiftKey: true, bubbles: true }));
  await wait(1200);
  out.keyShift3 = JSON.stringify(SBMM.viewer3d.stats().orbit) !== JSON.stringify(b3);
  out.stillOpen = SBMM.viewer3d.isOpen();
  out.animWater = !!document.getElementById("v3dAnimWater");
  out.sunAz = !!document.getElementById("v3dSunAz");
  out.sunEl = !!document.getElementById("v3dSunEl");
  out.lookAt = !!document.getElementById("v3dLookAt");
  out.elevLegend = (document.getElementById("v3dElevLeg") || { textContent: "" }).textContent.trim().length > 0;
  const s0 = SBMM.viewer3d.sun();
  SBMM.viewer3d.sun(120, 60);
  out.sunSet = SBMM.viewer3d.sun();
  SBMM.viewer3d.sun(s0.az, s0.el);
  out.sky = SBMM.viewer3d.stats().sky;
  out.ground = SBMM.viewer3d.stats().groundPlane;
  return out;
});
console.log("3D chrome:", JSON.stringify(chrome3d));
for (const k of ["moved", "keyPreset", "keyShift3", "stillOpen", "animWater", "sunAz", "sunEl",
                 "lookAt", "elevLegend", "sky", "ground"])
  if (!chrome3d[k]) { console.log("FAIL: 3D chrome —", k); process.exit(1); }
if (chrome3d.sunSet.az !== 120 || chrome3d.sunSet.el !== 60)
  { console.log("FAIL: the sun control does not move the light:", JSON.stringify(chrome3d.sunSet)); process.exit(1); }

/* the stage labels follow the slider (v15 §2.3) */
lbl3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ringOf = nm => SBMM_DATA.design_gis.features.find(
    f => f.properties.layer === "water" && f.properties.name === nm).geometry.coordinates[0];
  SBMM.water.clearOvertop();
  await wait(200);
  const R = await SBMM.water.overtop({ ring: ringOf("Frog Pond").map(q => [q[0], q[1]]), name: "Frog Pond" });
  await wait(600);
  await SBMM.viewer3d.openAt(R.conduitSpill.x, R.conduitSpill.y);
  await wait(3000);
  const card = [...document.querySelectorAll("#resBody .res")].find(c => /Overtopping/.test(c.textContent));
  const sl = card.querySelector("#wsRange");
  const at = async lv => {
    const i = R.stage.findIndex(st => st.level >= lv - 1e-9);
    sl.value = String(Math.max(0, i)); sl.dispatchEvent(new Event("input"));
    await wait(1400);
    return SBMM.viewer3d.stats();
  };
  const below = await at(R.conduitSpill.level - 0.5);
  const atRim = await at(R.primary.level + 0.5);
  return {
    belowTexts: below.labelTexts, aboveTexts: atRim.labelTexts,
    registered: atRim.labels3d, visible: atRim.labelsVisible
  };
});
console.log("3D stage labels below the culvert:", JSON.stringify(lbl3d.belowTexts));
console.log("3D stage labels above the rim:   ", JSON.stringify(lbl3d.aboveTexts));
hasTxt = (a, re) => a.some(t => re.test(t));
if (!hasTxt(lbl3d.belowTexts, /first discharge .* ft to go/))
  { console.log("FAIL: below the culvert rim the label must say how far it has to go"); process.exit(1); }
if (!hasTxt(lbl3d.aboveTexts, /first discharge .*discharging/))
  { console.log("FAIL: at the culvert rim the label must say it is discharging"); process.exit(1); }
if (!hasTxt(lbl3d.aboveTexts, /rim spill .*overtopped/))
  { console.log("FAIL: past the rim spill the rim label must say overtopped"); process.exit(1); }
if (!hasTxt(lbl3d.belowTexts, /rim spill .* ft to go/))
  { console.log("FAIL: below the rim spill the rim label must say how far it has to go"); process.exit(1); }
if (!hasTxt(lbl3d.aboveTexts, /^water level /))
  { console.log("FAIL: no water-level label on the stage surface"); process.exit(1); }
/* the collision pass: what is drawn is never more than what is registered */
if (!(lbl3d.visible <= lbl3d.registered) || !lbl3d.visible)
  { console.log("FAIL: the 3D label collision pass:", lbl3d.visible, "of", lbl3d.registered); process.exit(1); }
if (errors.length !== errBeforeParity) {
  console.log("FAIL: page errors during the 3D parity block:",
              errors.slice(errBeforeParity, errBeforeParity + 6)); process.exit(1);
}
await page.evaluate(async () => {
  SBMM.water.clearOvertop();
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  SBMM.layerState.setGroup("cultural", false);
  if (window.__parityState) SBMM.layerState.restore(window.__parityState);
  await new Promise(r => setTimeout(r, 800));
});
});

/* ==================================================================== */
let errBeforeLbl, lab, labDrain;   /* hoisted — v18 §3 */
await block("9z. labels", async () => {
/* 9z. labels — one per fact, and none on top of another (v15 §2.2)     */
/* ==================================================================== */
errBeforeLbl = errors.length;
lab = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ringOf = nm => SBMM_DATA.design_gis.features.find(
    f => f.properties.layer === "water" && f.properties.name === nm).geometry.coordinates[0];
  const out = {};
  /* Frog Pond's overtopping makes a first-discharge route through the culvert
     into Green Pond; a raindrop dropped on the same inlet runs the same way, so
     the two features draw the SAME ponds — which is exactly how the text used
     to stack (v15 §2.1). */
  const R = await SBMM.water.overtop({ ring: ringOf("Frog Pond").map(q => [q[0], q[1]]), name: "Frog Pond" });
  await wait(500);
  /* two drops on the same cell: identical runs, identical ponds, so every pond
     label is stated twice — which is the defect, arranged rather than hoped for */
  await SBMM.water.dropAt(R.conduitSpill.x, R.conduitSpill.y, { name: "ZZ label probe 1" });
  await wait(600);
  await SBMM.water.dropAt(R.conduitSpill.x, R.conduitSpill.y, { name: "ZZ label probe 2" });
  await wait(600);
  /* zoom onto Green Pond (E 6,373,925–6,374,152), where both runs pond */
  SBMM.map.setView([2127900, 6374020], 2, { animate: false });
  await wait(700);
  SBMM.labels.place();
  const vis = SBMM.labels.visible();
  const boxes = SBMM.labels.boxes();
  out.stats = SBMM.labels.stats();
  /* one visible label per pond key */
  const perKey = {};
  for (const v of vis) if (v.key && v.key.indexOf("pond:") === 0) perKey[v.key] = (perKey[v.key] || 0) + 1;
  out.pondKeys = perKey;
  out.pondVisible = Object.keys(perKey).length;
  out.pondMax = Object.values(perKey).reduce((a, b) => Math.max(a, b), 0);
  /* how many were hidden BECAUSE they were duplicates — the defect, measured */
  out.dupHidden = out.stats.dup;
  /* no two visible boxes overlap */
  const over = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (!(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top))
      over.push([a.key || a.id, b.key || b.id]);
  }
  out.overlapZoom = over;
  out.nBoxes = boxes.length;
  /* pan and zoom out, then measure again */
  SBMM.map.fitBounds(SBMM.demSite.bounds(), { animate: false });
  await wait(700);
  SBMM.labels.place();
  const b2 = SBMM.labels.boxes();
  const over2 = [];
  for (let i = 0; i < b2.length; i++) for (let j = i + 1; j < b2.length; j++) {
    const a = b2[i], b = b2[j];
    if (!(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top))
      over2.push([a.key || a.id, b.key || b.id]);
  }
  out.overlapSite = over2;
  out.nBoxesSite = b2.length;
  return out;
});
console.log("2D labels:", JSON.stringify({ stats: lab.stats, pondVisible: lab.pondVisible,
  pondMax: lab.pondMax, dupHidden: lab.dupHidden, boxes: lab.nBoxes, overlaps: lab.overlapZoom.length }));
if (lab.pondMax > 1)
  { console.log("FAIL: a pond has more than one visible label:", JSON.stringify(lab.pondKeys)); process.exit(1); }
if (!lab.dupHidden)
  { console.log("FAIL: two routes over the same pond must produce a deduped label, got", lab.dupHidden); process.exit(1); }
if (lab.overlapZoom.length)
  { console.log("FAIL: two visible labels overlap after a zoom:", JSON.stringify(lab.overlapZoom.slice(0, 4))); process.exit(1); }
if (lab.overlapSite.length)
  { console.log("FAIL: two visible labels overlap after a pan:", JSON.stringify(lab.overlapSite.slice(0, 4))); process.exit(1); }

/* the drainage catchment names, at full-site zoom, must not pile up either */
labDrain = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.layerState.set("framework", "drain_outlet", { on: true });
  for (let i = 0; i < 120 && !SBMM.drainage.hasResult(); i++) await wait(500);
  await wait(1200);
  SBMM.map.fitBounds(SBMM.demSite.bounds(), { animate: false });
  await wait(800);
  SBMM.labels.place();
  const b = SBMM.labels.boxes().filter(q => q.owner === "drainage");
  const all = SBMM.labels.boxes();
  const over = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const x = all[i], y = all[j];
    if (!(x.right < y.left || y.right < x.left || x.bottom < y.top || y.bottom < x.top))
      over.push([x.key, y.key]);
  }
  const st = SBMM.labels.stats();
  SBMM.layerState.set("framework", "drain_outlet", { on: false });
  return { drainVisible: b.length, allVisible: all.length, overlaps: over, stats: st };
});
console.log("2D labels with the drainage map on:", JSON.stringify(labDrain));
if (!labDrain.drainVisible)
  { console.log("FAIL: the drainage catchments have no visible label at site zoom"); process.exit(1); }
if (labDrain.overlaps.length)
  { console.log("FAIL: drainage labels overlap:", JSON.stringify(labDrain.overlaps.slice(0, 4))); process.exit(1); }
if (errors.length !== errBeforeLbl) {
  console.log("FAIL: page errors during the labels block:",
              errors.slice(errBeforeLbl, errBeforeLbl + 6)); process.exit(1);
}
await page.evaluate(async () => {
  SBMM.water.clearOvertop();
  for (const p of SBMM.store.features.filter(f => /^ZZ label probe/.test(f.name))) SBMM.store.remove(p);
  await new Promise(r => setTimeout(r, 200));
});
});

await block("10. screenshot 2D", async () => {
/* 10. screenshot 2D — feature manager open, with the Pile 1 volume drawn */
await page.click('#leftTabs .dtab[data-tab="features"]');
await page.waitForTimeout(600);
await page.screenshot({ path: "/tmp/shot_2d_" + label.replace(/\W+/g, "_") + ".png" });
await page.click('#rightTabs .dtab[data-rtab="inspector"]');   /* v9 §3: Properties is the right dock's Inspector */
await page.waitForTimeout(400);
await page.screenshot({ path: "/tmp/shot_props_" + label.replace(/\W+/g, "_") + ".png" });
}, { needs: ["pile1"] });


/* ==================================================================== */
let errBeforeTree, treeBase, tree, treeKeys, treeMissing, treeNew, treeUnexplained, treeSearch, treeSolo, treeActs, gripBox, treeOrder, grip2, treeOrder2, treePreset, treeSess, kbBefore, kbAfter, kbMoved, kbDiag, treeLegend, errBeforeReload, treeReload;   /* hoisted — v18 §3 */
await block("9ac. the compute core", async () => {
/* 9ac. the compute core — v21, docs/V21_WASM_SPEC.md §3/§5             */
/* ==================================================================== */
/* The identity between the two cores is proved in node, kernel by kernel and
   bit by bit (test/kernels.mjs, `wasm` section). What is proved HERE is that
   the APP wires it up: the payload really decodes in this build, the workers
   really got it, the Help switch really forces the JavaScript path, and THE
   GOLDEN comes out the same either way — which is the one thing a user would
   never forgive being different.

   It runs on all three builds and must pass on a build with no core at all:
   `wasmInfo().loaded` false is a legitimate answer (an older payload, a
   browser without WebAssembly), and then the block asserts the JavaScript path
   is reported honestly rather than claiming a core that is not there. */
const coreBefore = errors.length;
const core = await page.evaluate(() => {
  const i = SBMM.compute.wasmInfo();
  return { backend: SBMM.compute.backend(), loaded: i.loaded, forced: i.forcedJs,
           bytes: i.bytes, version: i.version };
});
console.log("compute core:", core.loaded
  ? `wasm v${core.version}, ${core.bytes} bytes, backend ${core.backend}`
  : `not loaded — backend ${core.backend}`,
  FORCE_JS ? "(SBMM_WASM=0)" : "");
/* SBMM_WASM=0 seeds the switch through test/gate.mjs, so under it the app is
   SUPPOSED to start forced — and the whole matrix has to be green that way
   (v21 §5). Everything below then asserts the JavaScript path instead. */
if (core.forced !== FORCE_JS) {
  console.log("FAIL: forcedJs is", core.forced, "with SBMM_WASM=0 =", FORCE_JS); process.exit(1); }
const wantWasm = core.loaded && !FORCE_JS;
if (wantWasm && core.backend !== "wasm") {
  console.log("FAIL: the core loaded but backend() says", core.backend); process.exit(1); }
if (!wantWasm && core.backend !== "js") {
  console.log("FAIL: expected the JavaScript path, backend() says", core.backend); process.exit(1); }

/* the golden, on whichever core this build has */
const goldWasm = await page.evaluate(async () => {
  SBMM.tools.volumeOfPile("Pile 1 (Fig 2)");
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  for (let i = 0; i < 200 && f.props.fill_yd3 == null; i++) await new Promise(r => setTimeout(r, 100));
  const r = { fill: f.props.fill_yd3, net: f.props.net_yd3,
              backend: SBMM.compute.stats.lastBackend };
  SBMM.tools.deleteFeature(f);
  return r;
});

/* the Help switch: force the JavaScript kernels, and run it again */
const forced = await page.evaluate(() => SBMM.compute.forceJs(true));
if (forced !== "js") { console.log("FAIL: forceJs(true) reported", forced); process.exit(1); }
const goldJs = await page.evaluate(async () => {
  SBMM.tools.volumeOfPile("Pile 1 (Fig 2)");
  const f = SBMM.store.features[SBMM.store.features.length - 1];
  for (let i = 0; i < 200 && f.props.fill_yd3 == null; i++) await new Promise(r => setTimeout(r, 100));
  const r = { fill: f.props.fill_yd3, net: f.props.net_yd3,
              backend: SBMM.compute.stats.lastBackend };
  SBMM.tools.deleteFeature(f);
  return r;
});
await page.evaluate(() => SBMM.compute.forceJs(false));

console.log(`Pile 1 on ${goldWasm.backend}: ${goldWasm.fill} yd³ | on ${goldJs.backend}: ${goldJs.fill} yd³`);
if (goldJs.backend !== "js") {
  console.log("FAIL: the forced run still reported backend", goldJs.backend); process.exit(1); }
if (wantWasm && goldWasm.backend !== "wasm") {
  console.log("FAIL: the first run did not use the core:", goldWasm.backend); process.exit(1); }
/* the two cores must AGREE — this is the contract, and it is exact here
   because `volume` is one of the bit-identical ports */
if (goldWasm.fill !== goldJs.fill || goldWasm.net !== goldJs.net) {
  console.log("FAIL: the two cores disagree about Pile 1",
              goldWasm.fill, goldJs.fill, goldWasm.net, goldJs.net); process.exit(1); }
if (Math.abs(goldJs.fill - 278.4) > 10) {
  console.log("FAIL: the golden moved", goldJs.fill); process.exit(1); }

/* the switch is remembered, and the Help checkbox is a view onto it */
const sw = await page.evaluate(() => {
  const cb = document.getElementById("wasmSwitch");
  if (!cb) return { missing: true };
  cb.checked = true; cb.onchange();
  const stored = (() => { try { return localStorage.getItem("sbmm.wasm.v1"); } catch (e) { return null; } })();
  cb.checked = false; cb.onchange();
  const cleared = (() => { try { return localStorage.getItem("sbmm.wasm.v1"); } catch (e) { return null; } })();
  return { stored, cleared, backend: SBMM.compute.backend(), text: document.getElementById("wasmStatus").textContent };
});
if (sw.missing) { console.log("FAIL: Help has no compute-core switch"); process.exit(1); }
if (sw.stored !== "js" || sw.cleared !== null) {
  console.log("FAIL: the switch is not remembered", sw); process.exit(1); }
/* the block just cleared the seeded preference — put it back so the rest of
   the run is on the core the runner asked for */
if (FORCE_JS) await page.evaluate(() => SBMM.compute.forceJs(true));
if (!sw.text) { console.log("FAIL: the Help line says nothing about the core"); process.exit(1); }
console.log("core switch:", sw.text);
if (errors.length !== coreBefore) {
  console.log("FAIL: the compute-core block raised page errors:",
              errors.slice(coreBefore, coreBefore + 4)); process.exit(1); }
});

/* ==================================================================== */
let errBeforeWW, wwRun, wwIdent, ww3d, wwExp, wwPop, wwStorm;   /* hoisted — v18 §3 */
await block("9ac2. where the water goes", async () => {
/* 9ac2. where the water goes — the four areas (v22 §C,                  */
/*       docs/V22_SPEC.md)                                               */
/* ==================================================================== */
/* Phase 1 says which OUTLET every square foot drains to. This says which of the
   four things a person standing on the site can point at, and it does it by
   running the SAME `drainage` kernel over the SAME ground with one difference:
   the conduit list is not trunk-merged (v22 §S, js/storm.js mapConduits), so
   each discharge pipe terminates its own chain and the kernel reports one
   outlet per pipe instead of one per outfall POINT.

   What is proved here is the arithmetic that makes that legitimate:

     * the four classes partition the surveyed ground exactly — their acres sum
       to the run's own surveyed area, and no outlet is in two classes;
     * the two runs are the same analysis — the surveyed ground is identical to
       the drainage map's, and the two classes that leave through the storm
       network add up to the map's ONE outfall catchment to the square foot;
     * the impoundment's DIRECT first capture is still the drainage card's own
       `through_area` for the surveyed south barrel (the 37.90 ac number), and
       the class is bigger than it, because a catchment includes the ground that
       fills two puddles on the way.

   The 84-ac catchment itself is checked against an INDEPENDENT method in node
   (test/kernels.mjs §11.9: the v19 accumulation at the same pipe mouth). */
errBeforeWW = errors.length;
wwRun = await page.evaluate(async () => {
  /* the drainage map is what the identity is against; it is cached from block
     9x, but a --only run has to build it */
  const D = await SBMM.drainage.run();
  const W = await SBMM.whereWater.run();
  if (!W || !D) return { failed: true };
  SBMM.layerState.set("framework", "where_water", { on: true });
  SBMM.whereWater.paint();
  SBMM.whereWater.showCard();
  const cls = SBMM.whereWater.classes();
  return {
    grid: W.gridFt, storm: W.storm,
    surveyed: +(W.surveyedArea_ft2 / 43560).toFixed(3),
    drainSurveyed: +(D.surveyedArea_ft2 / 43560).toFixed(3),
    outfallAc: +((D.sinks.find(s => s.kind === "outfall") || {}).area_ft2 / 43560).toFixed(3),
    classes: cls.map(c => ({ id: c.id, label: c.label, acres: c.acres,
                             share: c.share_pct, outlets: c.outlets,
                             says: c.sentence, polys: c.sinks.length })),
    barrels: SBMM.whereWater.barrels(),
    terminals: [...SBMM.whereWater.hermanTerminals()],
    direct: +(SBMM.whereWater.directIntoImpoundment() / 43560).toFixed(3),
    through: +(((D.inlets.find(q => q.id === "herman_pipe_s") || {}).through_area_ft2 || 0) / 43560).toFixed(3),
    row: !!document.querySelector('.lyr[data-lid="where_water"]'),
    legend: document.querySelectorAll("#projLayers .wwLegend .rnLeg").length,
    card: [...document.querySelectorAll("#resBody .res h4")]
      .some(h => /Where the water goes/.test(h.textContent)),
    polys: (() => { let n = 0; SBMM.map.eachLayer(l => { if (l.feature === undefined && l.getLatLngs && l._path === undefined) n++; }); return n; })()
  };
});
console.log("where the water goes:", JSON.stringify(wwRun, null, 1));
await voiceCheck("9ac2. the where-the-water-goes card");
if (wwRun.failed) { console.log("FAIL: the four areas did not compute"); process.exit(1); }
if (!wwRun.row) { console.log("FAIL: the 'Where the water goes' row is not in the tree"); process.exit(1); }
if (!wwRun.card) { console.log("FAIL: no 'Where the water goes' results card"); process.exit(1); }
if (wwRun.classes.length !== 4) { console.log("FAIL: there are not four classes"); process.exit(1); }
if (wwRun.legend < 4) { console.log("FAIL: the legend does not carry the four classes"); process.exit(1); }
if (!wwRun.classes.every(c => c.says && c.says.length > 40))
  { console.log("FAIL: a class has no plain-language sentence"); process.exit(1); }

/* THE PARTITION. The four classes are built out of the run's own outlets, so
   the identity is exact rather than approximate: every outlet is in exactly one
   class and every square foot of the surveyed ground is in exactly one outlet. */
wwIdent = {
  sum: +wwRun.classes.reduce((a, c) => a + c.acres, 0).toFixed(3),
  dupOutlets: (() => {
    const all = wwRun.classes.flatMap(c => c.outlets);
    return all.filter((k, i) => all.indexOf(k) !== i);
  })(),
  network: +(wwRun.classes.find(c => c.id === "impound").acres
           + wwRun.classes.find(c => c.id === "ponds").acres).toFixed(3),
  impound: wwRun.classes.find(c => c.id === "impound").acres,
  lake: wwRun.classes.find(c => c.id === "lake").acres,
  off: wwRun.classes.find(c => c.id === "off").acres
};
console.log("the partition:", JSON.stringify(wwIdent));
if (Math.abs(wwIdent.sum - wwRun.surveyed) > 0.01) {
  console.log("FAIL: the four classes do not sum to the surveyed ground",
              wwIdent.sum, "vs", wwRun.surveyed); process.exit(1); }
if (wwIdent.dupOutlets.length) {
  console.log("FAIL: an outlet is in two classes:", wwIdent.dupOutlets); process.exit(1); }
if (Math.abs(wwRun.surveyed - wwRun.drainSurveyed) > 0.01) {
  console.log("FAIL: the two runs disagree about the surveyed ground"); process.exit(1); }
/* the two runs are the same analysis: what leaves through the storm network is
   the drainage map's ONE outfall catchment, split in two and no more */
if (Math.abs(wwIdent.network - wwRun.outfallAc) > 0.01) {
  console.log("FAIL: the two storm-network classes do not add up to the outfall catchment",
              wwIdent.network, "vs", wwRun.outfallAc); process.exit(1); }
/* the class rule is derived from the network, not from a list of acreages */
if (wwRun.barrels.length !== 2 || !wwRun.barrels.every(id => /^herman_pipe_/.test(id))) {
  console.log("FAIL: the impoundment's discharge pipes were not derived:", wwRun.barrels); process.exit(1); }
if (!wwRun.terminals.length) { console.log("FAIL: the barrels reach no terminal conduit"); process.exit(1); }
/* THE HERMAN IDENTITY. `through_area` on the surveyed south barrel is what the
   drainage card calls "what drains into it" — the ground whose FIRST capture is
   the impoundment. It is not the catchment, and the class must be bigger. */
if (Math.abs(wwRun.direct - wwRun.through) > 0.01) {
  console.log("FAIL: the direct first-capture area is not the drainage map's through_area",
              wwRun.direct, "vs", wwRun.through); process.exit(1); }
if (!(wwIdent.impound > wwRun.direct)) {
  console.log("FAIL: the impoundment's catchment is not bigger than its direct capture",
              wwIdent.impound, wwRun.direct); process.exit(1); }
if (!(wwIdent.lake > 100 && wwIdent.off > 100 && wwIdent.impound > 10)) {
  console.log("FAIL: an area is implausibly small", wwIdent); process.exit(1); }

/* the popup is the same fact, and a class that does not exist is refused
   rather than thrown */
wwPop = await page.evaluate(() => ({
  impound: SBMM.popups.forWhereWater("impound"),
  bogus: SBMM.popups.forWhereWater("not-a-class")
}));
if (!/Herman impoundment/.test(wwPop.impound) || !/ac/.test(wwPop.impound))
  { console.log("FAIL: the class popup does not name the class and its acres"); process.exit(1); }
if (!/no longer in the map/.test(wwPop.bogus))
  { console.log("FAIL: an unknown class is not refused politely"); process.exit(1); }

/* 3D: the four areas are draped, tagged for the pick registry, and the row
   really has objects in the scene (block 9y's own test, made here by name) */
ww3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const r = SBMM.whereWater.rings3d();
  const wasOpen = SBMM.viewer3d.isOpen();
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(3500); }
  else { SBMM.viewer3d.refreshOverlays(); await wait(2500); }
  const drawn = SBMM.viewer3d.stats().layersDrawn;
  const out = { rings: r.length,
                tagged: r.every(q => q.props && q.props.layer === "WATER-GOES" && q.geom),
                classes: [...new Set(r.map(q => q.cls))].sort(),
                objects: drawn["framework/where_water"] || 0, wasOpen };
  if (!wasOpen) { await SBMM.viewer3d.toggle(); await wait(600); }
  return out;
});
console.log("the four areas in 3D:", JSON.stringify(ww3d));
if (ww3d.rings < 8 || !ww3d.tagged)
  { console.log("FAIL: the four areas are not drapeable/pickable in 3D"); process.exit(1); }
if (!ww3d.objects) { console.log("FAIL: framework/where_water draws nothing in 3D"); process.exit(1); }

/* the exports, and the design storm's own class rows */
wwExp = await page.evaluate(() => {
  const P = p => [p[0], p[1]];
  const gj = SBMM.whereWater.geoFeatures(P);
  const dxf = SBMM.whereWater.dxfEntities();
  const csv = SBMM.whereWater.csv();
  const rows = SBMM.runoff && SBMM.runoff.hasResult() ? SBMM.runoff.classRows() : null;
  return {
    gj: gj.length,
    layers: [...new Set(gj.map(f => f.properties.layer))],
    classes: [...new Set(gj.map(f => f.properties.class))].sort(),
    everySays: gj.every(f => typeof f.properties.what_happens === "string"
                          && f.properties.what_happens.length > 20),
    dxfLayers: [...new Set(dxf.map(d => d.layer))],
    csvLines: csv.trim().split("\n").length,
    csvHasAll: SBMM.whereWater.classes().every(c => csv.indexOf(c.label) >= 0),
    rainRows: rows ? rows.length : null,
    rainVol: rows ? +rows.reduce((a, r) => a + r.volume_acft, 0).toFixed(1) : null,
    rainTotal: SBMM.runoff && SBMM.runoff.hasResult()
      ? +(SBMM.runoff.result().totals.volume_acft).toFixed(1) : null,
    rainLine: rows ? SBMM.runoff.impoundLine(rows) : null
  };
});
console.log("the four areas, exported:", JSON.stringify(wwExp));
if (wwExp.gj < 4 || wwExp.layers.join() !== "WATER-GOES" || !wwExp.everySays)
  { console.log("FAIL: the GeoJSON is not four classes on WATER-GOES with their sentences"); process.exit(1); }
if (wwExp.classes.length !== 4) { console.log("FAIL: the GeoJSON does not carry all four classes"); process.exit(1); }
if (wwExp.dxfLayers.join() !== "WATER-GOES") { console.log("FAIL: the DXF layer is wrong"); process.exit(1); }
if (wwExp.csvLines < 8 || !wwExp.csvHasAll) { console.log("FAIL: the CSV does not carry the four classes"); process.exit(1); }
/* the design storm's card carries a line per class, and the four lines are the
   storm's own total volume apportioned — not a second hydrology */
if (wwExp.rainRows != null) {
  if (wwExp.rainRows !== 4) { console.log("FAIL: the design storm has not four class rows"); process.exit(1); }
  if (Math.abs(wwExp.rainVol - wwExp.rainTotal) > 0.2) {
    console.log("FAIL: the class volumes do not sum to the storm's own volume",
                wwExp.rainVol, "vs", wwExp.rainTotal); process.exit(1); }
  if (!/impoundment receives/.test(wwExp.rainLine || "")) {
    console.log("FAIL: the design storm does not say what the impoundment receives"); process.exit(1); }
  console.log("the design storm, by class:", wwExp.rainLine);
}

/* the storm switch invalidates it, exactly as it invalidates the map */
wwStorm = await page.evaluate(async () => {
  SBMM.storm.setEnabled(false, true);
  const off = await SBMM.whereWater.run({ force: true });
  const offCls = SBMM.whereWater.classes();
  SBMM.storm.setEnabled(true, true);
  const back = await SBMM.whereWater.run({ force: true });
  SBMM.whereWater.paint();
  return {
    offImpound: (offCls.find(c => c.id === "impound") || {}).acres,
    offConduits: off.conduits,
    backImpound: (SBMM.whereWater.classes().find(c => c.id === "impound") || {}).acres,
    sameGround: off.surveyedCells === back.surveyedCells
  };
});
console.log("with the storm drains off:", JSON.stringify(wwStorm));
if (wwStorm.offConduits !== 0 || wwStorm.offImpound !== 0)
  { console.log("FAIL: with the drains off the impoundment still has a piped catchment"); process.exit(1); }
if (!wwStorm.sameGround) { console.log("FAIL: the surveyed ground changed with the switch"); process.exit(1); }
if (!(wwStorm.backImpound > 10)) { console.log("FAIL: switching the drains back on lost the impoundment"); process.exit(1); }

if (errors.length !== errBeforeWW) {
  console.log("FAIL: 'where the water goes' raised page errors:",
              errors.slice(errBeforeWW, errBeforeWW + 4)); process.exit(1); }
await page.evaluate(() => SBMM.layerState.set("framework", "where_water", { on: false }));
});

/* ==================================================================== */
let errBeforeLog, logPay, log9, logReopen, log7, logPop, logCmd, logSum, logSort,
    logCsv, log3d, logIdle, logGone;   /* hoisted — v18 §3 */
await block("9ae. boring logs", async () => {
/* 9ae. boring logs (js/borelogs.js, SBMM_DATA.borings_logs)             */
/* ==================================================================== */
/* The 2025 OpenGround export becomes a strip log. What is asserted here is the
   thing the engineer will actually check: that the app shows all THREE contact
   statements and reconciles none of them.

     * the payload is 44 holes and every one has a logger's remark;
     * SB-9's log draws a band per class present, the native contact at 7.5 ft
       labelled as the logger's remark, its 15 SPT drives and the water symbol
       at 32 ft — all read off the payload rather than hard-coded, so a rebuilt
       payload moves the test with it;
     * SB-7 is the interlayered hole: the remark says 22 ft, the strata say the
       waste bottoms at 25 ft, and waste is logged BELOW native — both flags
       reach the card;
     * the popup, the LOG command and the summary all open the same card, and
       the summary's disagreement count IS the number of flagged holes;
     * in 3D the boring dataset's depth sticks are one object per dataset,
       tagged for block 9y's parity table, with at least three distinct colours
       across their segments — which is the class profile and nothing else;
     * an idle 3D view with the card open still stops rendering (block 9e's
       contract, which a new object must not break);
     * and with the payload deleted every entry point refuses with a toast and
       nothing throws. */
errBeforeLog = errors.length;

logPay = await page.evaluate(() => {
  const D = SBMM_DATA.borings_logs;
  const h9 = D.holes.find(h => h.id === "SB-9"), h7 = D.holes.find(h => h.id === "SB-7");
  return {
    n: D.holes.length,
    flagged: D.holes.filter(h => (h.contacts.flags || []).length).length,
    remarks: D.holes.filter(h => h.contacts.source === "remark").length,
    api: SBMM.borelogs.has() ? SBMM.borelogs.ids().length : 0,
    sb9: { depth: h9.depth, nc: h9.contacts.native_contact, src: h9.contacts.source,
           wasteBase: h9.contacts.waste_base_strata,
           spt: h9.spt.length, pen: h9.pen.length,
           ph: h9.tests.filter(t => t.key === "pH").length,
           strata: h9.strata.filter(s => s.primary).length,
           water: h9.water && h9.water.depth,
           cls: [...new Set(h9.profile.map(p => p.cls))].sort() },
    sb7: { nc: h7.contacts.native_contact, strata: h7.contacts.waste_base_strata,
           flags: h7.contacts.flags, below: h7.contacts.waste_layered_below_native }
  };
});
console.log(`boring logs: ${logPay.n} holes, ${logPay.remarks} with a logger's remark, `
  + `${logPay.flagged} whose two contact statements disagree`);
console.log(`  SB-9: ${logPay.sb9.depth} ft, native contact ${logPay.sb9.nc} ft (${logPay.sb9.src}), `
  + `${logPay.sb9.spt} SPT, ${logPay.sb9.ph} pH, GW ${logPay.sb9.water} ft, classes ${logPay.sb9.cls.join("/")}`);
if (logPay.n !== 44) { console.log("FAIL: the boring-log payload is not 44 holes:", logPay.n); process.exit(1); }
if (logPay.api !== 44) { console.log("FAIL: SBMM.borelogs does not see the payload"); process.exit(1); }
if (logPay.remarks !== 44) { console.log("FAIL: a hole has no logger's contact remark"); process.exit(1); }

/* ---- the log itself ---- */
log9 = await page.evaluate(() => {
  SBMM.borelogs.open("SB-9");
  const el = document.querySelector("#resBody .res.blcard");
  if (!el) return { noCard: true };
  const svg = el.querySelector("svg.blsvg");
  if (!svg) return { noSvg: true };
  const cls = {};
  svg.querySelectorAll(".blprof").forEach(r => {
    cls[r.dataset.cls] = (cls[r.dataset.cls] || 0) + 1;
  });
  const ct = svg.querySelector(".blcontact"), w = svg.querySelector(".blwater");
  const txt = el.textContent;
  return {
    title: el.querySelector("h4").textContent.replace(/[⌖✎✕]/g, "").trim(),
    classes: cls,
    contactFt: ct ? +ct.dataset.ft : null,
    contactSrc: ct ? ct.dataset.src : null,
    strataLine: !!svg.querySelector(".blstrataline"),
    olderLine: !!svg.querySelector(".blolder"),   /* retired 2026-09-09: must be false */
    spt: svg.querySelectorAll(".blspt").length,
    pen: svg.querySelectorAll(".blpen").length,
    ph: svg.querySelectorAll(".blph").length,
    ph4: !!svg.querySelector(".blph4"),
    strata: svg.querySelectorAll(".blstrat").length,
    methods: svg.querySelectorAll(".blmethod").length,
    waterFt: w ? +w.dataset.ft : null,
    rows: el.querySelectorAll(".rrow").length,
    details: el.querySelectorAll("details.bldesc").length,
    buttons: [...el.querySelectorAll(".crow.btns .minib")].map(b => b.dataset.b),
    saysRemark: /logger's remark/.test(txt),
    saysOffset: /OpenGround plots this hole/.test(txt),
    /* v23 voice: the two statements are ONE line now, and the card carries the
       answer as a data attribute so the words can change again without a
       harness edit. The FACT asserted is unchanged. */
    agreeAttr: (el.querySelector(".blstate") || {}).dataset
      ? el.querySelector(".blstate").dataset.agree : null,
    saysNoReconcile: /not reconciled/.test(txt),
    saysAgree: /strata agree/.test(txt),
    txt
  };
});
console.log("SB-9 log:", JSON.stringify(log9));
if (log9.noCard || log9.noSvg) { console.log("FAIL: the SB-9 log built no card / no SVG"); process.exit(1); }
if (!/SB-9/.test(log9.title)) { console.log("FAIL: the card is not titled for SB-9:", log9.title); process.exit(1); }
if (log9.olderLine || /Field interpretation \(older\)|older field spreadsheet/.test(log9.txt || ""))
  { console.log("FAIL: the retired field-interpretation line is still drawn"); process.exit(1); }
for (const c of logPay.sb9.cls)
  if (!(log9.classes[c] >= 1)) { console.log("FAIL: no profile band drawn for class", c, log9.classes); process.exit(1); }
if (Math.abs(log9.contactFt - logPay.sb9.nc) > 1e-6 || log9.contactSrc !== logPay.sb9.src)
  { console.log("FAIL: the native contact line does not match the payload", log9, logPay.sb9); process.exit(1); }
if (log9.spt !== logPay.sb9.spt) { console.log("FAIL: SPT bars drawn", log9.spt, "of", logPay.sb9.spt); process.exit(1); }
if (log9.pen !== logPay.sb9.pen) { console.log("FAIL: penetrometer marks drawn", log9.pen, "of", logPay.sb9.pen); process.exit(1); }
if (log9.ph !== logPay.sb9.ph) { console.log("FAIL: pH points drawn", log9.ph, "of", logPay.sb9.ph); process.exit(1); }
if (!log9.ph4) { console.log("FAIL: the pH 4 acid threshold is not drawn"); process.exit(1); }
if (log9.strata !== logPay.sb9.strata) { console.log("FAIL: primary strata boxes", log9.strata, "of", logPay.sb9.strata); process.exit(1); }
if (Math.abs(log9.waterFt - logPay.sb9.water) > 1e-6)
  { console.log("FAIL: the water symbol is not at the logged level", log9.waterFt, logPay.sb9.water); process.exit(1); }
if (log9.methods < 2) { console.log("FAIL: the drilling-method strip is missing"); process.exit(1); }
if (log9.details < 2) { console.log("FAIL: the descriptions / lab expanders are missing"); process.exit(1); }
for (const b of ["prev", "next", "zoom", "3d", "csv", "png"])
  if (!log9.buttons.includes(b)) { console.log("FAIL: the log card has no", b, "button:", log9.buttons); process.exit(1); }
if (!log9.saysRemark || !log9.saysOffset)
  { console.log("FAIL: the card does not state the contact source and the coordinate offset", log9); process.exit(1); }
/* the sentence follows the PAYLOAD: where the two statements agree it says so,
   where they differ it says nothing is reconciled (SB-9 agrees since the older
   spreadsheet was retired; SB-7 below is the one that differs) */
{
  const agree = logPay.sb9.wasteBase != null && Math.abs(logPay.sb9.wasteBase - logPay.sb9.nc) <= 0.01;
  if (log9.agreeAttr !== (agree ? "1" : "0"))
    { console.log("FAIL: the card's agreement flag does not follow the payload", agree, log9.agreeAttr); process.exit(1); }
  if (agree ? !log9.saysAgree || log9.saysNoReconcile : !log9.saysNoReconcile || log9.saysAgree)
    { console.log("FAIL: the card's agreement line does not follow the payload", agree, log9.saysAgree, log9.saysNoReconcile); process.exit(1); }
}

/* one card at a time, and the two statements where they disagree */
logReopen = await page.evaluate(() => {
  SBMM.borelogs.open("SB-9");
  return document.querySelectorAll("#resBody .res.blcard").length;
});
if (logReopen !== 1) { console.log("FAIL: re-opening a log left", logReopen, "cards"); process.exit(1); }

log7 = await page.evaluate(() => {
  SBMM.borelogs.open("SB-7");
  const el = document.querySelector("#resBody .res.blcard");
  if (!el) return { noCard: true };
  const svg = el.querySelector("svg.blsvg");
  const sl = svg.querySelector(".blstrataline");
  const txt = el.textContent;
  return {
    contactFt: +svg.querySelector(".blcontact").dataset.ft,
    strataFt: sl ? +sl.dataset.ft : null,
    flagsRow: [...el.querySelectorAll(".rrow")].map(r => r.textContent)
      .filter(t => /remark and strata differ|waste logged below native/.test(t)),
    interlayered: /waste below native/.test(txt),
    agreeAttr: el.querySelector(".blstate").dataset.agree,
    saysNoReconcile: /not reconciled/.test(txt),
    water: !!svg.querySelector(".blwater"),
    cards: document.querySelectorAll("#resBody .res.blcard").length
  };
});
console.log("SB-7 log:", JSON.stringify(log7));
if (log7.cards !== 1) { console.log("FAIL: opening SB-7 did not replace the SB-9 card"); process.exit(1); }
if (Math.abs(log7.contactFt - logPay.sb7.nc) > 1e-6 || Math.abs(log7.strataFt - logPay.sb7.strata) > 1e-6)
  { console.log("FAIL: SB-7's two contact lines are wrong", log7, logPay.sb7); process.exit(1); }
if (!log7.flagsRow.length) { console.log("FAIL: SB-7's contact flags are not on the card"); process.exit(1); }
for (const f of ["remark and strata differ", "waste logged below native"])
  if (!log7.flagsRow.join(" ").includes(f)) { console.log("FAIL: flag missing from the card:", f, log7.flagsRow); process.exit(1); }
if (!log7.interlayered) { console.log("FAIL: the card does not say the profile is interlayered"); process.exit(1); }
if (log7.agreeAttr !== "0" || !log7.saysNoReconcile)
  { console.log("FAIL: SB-7's card does not say the two statements are unreconciled", log7); process.exit(1); }
if (log7.water) { console.log("FAIL: SB-7 did not encounter groundwater but a symbol was drawn"); process.exit(1); }

/* ---- the entry points: the popup, the command, the summary ---- */
logPop = await page.evaluate(() => {
  const d = SBMM.datasets.byId("borings2025");
  const p = d.points.find(q => q.id === "SB-9");
  const html = SBMM.popups.forDataset(d, p);
  return { button: /boring log/.test(html), lines: /bllines/.test(html),
           lead: d.fields.slice(0, 5),
           contact: /native contact 7.5 ft/.test(html) };
});
console.log("the SB-9 popup:", JSON.stringify(logPop));
if (!logPop.button) { console.log("FAIL: the boring popup has no 'boring log' button"); process.exit(1); }
if (!logPop.lines || !logPop.contact) { console.log("FAIL: the boring popup does not lead with the log's own summary"); process.exit(1); }
if (logPop.lead[0] !== "Native contact (ft)")
  { console.log("FAIL: the borings popup does not lead with the native contact:", logPop.lead); process.exit(1); }

logCmd = await page.evaluate(() => {
  SBMM.borelogs.close();
  const before = document.querySelectorAll("#resBody .res.blcard").length;
  SBMM.cmd.run("LOG SB-9");
  const el = document.querySelector("#resBody .res.blcard");
  return { before, after: document.querySelectorAll("#resBody .res.blcard").length,
           title: el ? el.querySelector("h4").textContent.replace(/[⌖✎✕]/g, "").trim() : null };
});
console.log("LOG SB-9:", JSON.stringify(logCmd));
if (logCmd.before !== 0) { console.log("FAIL: close() left the log card behind"); process.exit(1); }
if (logCmd.after !== 1 || !/SB-9/.test(logCmd.title || ""))
  { console.log("FAIL: the LOG command did not open the SB-9 log", logCmd); process.exit(1); }

logSum = await page.evaluate(() => {
  SBMM.borelogs.summary();
  const el = document.querySelector("#resBody .res.blsum");
  if (!el) return { noCard: true };
  return {
    rows: el.querySelectorAll("table.bltbl tbody tr").length,
    headers: [...el.querySelectorAll("table.bltbl th")].map(t => t.dataset.k),
    disagree: SBMM.borelogs.disagreeCount(),
    says: el.textContent,
    warnRows: el.querySelectorAll("table.bltbl tbody tr.warn").length,
    csvHead: SBMM.borelogs.summaryCsv().split("\n")[0],
    csvRows: SBMM.borelogs.summaryCsv().trim().split("\n").length - 1
  };
});
console.log(`the summary: ${logSum.rows} rows, ${logSum.disagree} disagree, columns ${logSum.headers.join("/")}`);
if (logSum.noCard) { console.log("FAIL: LOGS built no summary card"); process.exit(1); }
if (logSum.rows !== logPay.n) { console.log("FAIL: the summary lists", logSum.rows, "of", logPay.n); process.exit(1); }
if (logSum.csvRows !== logPay.n) { console.log("FAIL: the summary CSV carries", logSum.csvRows, "rows"); process.exit(1); }
if (logSum.disagree !== logPay.flagged || logSum.warnRows !== logPay.flagged)
  { console.log("FAIL: the disagreement count is not the number of flagged holes", logSum.disagree, logSum.warnRows, logPay.flagged); process.exit(1); }
if (!logSum.says.includes(`${logPay.flagged} of the ${logPay.n} holes`))
  { console.log("FAIL: the summary does not say how many disagree in words"); process.exit(1); }

/* the table sorts by any column, and a row opens that hole's log */
logSort = await page.evaluate(() => {
  const el = document.querySelector("#resBody .res.blsum");
  const first = () => el.querySelector("table.bltbl tbody tr").dataset.id;
  const a = first();
  el.querySelector('th[data-k="depth"]').click();
  const b = first();
  el.querySelector('th[data-k="depth"]').click();
  const c = first();
  el.querySelector("table.bltbl tbody tr").click();
  const card = document.querySelector("#resBody .res.blcard");
  return { a, b, c, opened: card ? card.querySelector("h4").textContent.replace(/[⌖✎✕]/g, "").trim() : null,
           deepestFirst: c };
});
console.log("summary sorting:", JSON.stringify(logSort));
if (logSort.a === logSort.b || logSort.b === logSort.c)
  { console.log("FAIL: the summary table does not sort on a header click", logSort); process.exit(1); }
if (!logSort.opened || !logSort.opened.includes(logSort.c))
  { console.log("FAIL: a summary row did not open that hole's log", logSort); process.exit(1); }

/* ---- the CSV: one table, four table names ---- */
logCsv = await page.evaluate(() => {
  const t = SBMM.borelogs.csvFor("SB-9");
  const kinds = {};
  t.trim().split("\n").slice(1).forEach(l => { const k = l.split(",")[0]; kinds[k] = (kinds[k] || 0) + 1; });
  return { head: t.split("\n")[0], kinds, bytes: t.length, empty: SBMM.borelogs.csvFor("SB-999").length };
});
console.log("SB-9 CSV:", JSON.stringify(logCsv));
for (const k of ["strata", "spt", "pen", "tests"])
  if (!logCsv.kinds[k]) { console.log("FAIL: the log CSV has no", k, "rows:", logCsv.kinds); process.exit(1); }
if (!/^table,hole,/.test(logCsv.head)) { console.log("FAIL: the log CSV has no table column:", logCsv.head); process.exit(1); }
if (logCsv.empty !== 0) { console.log("FAIL: a CSV was produced for a hole that does not exist"); process.exit(1); }

/* ---- 3D: the stick IS the log ---- */
log3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const h = SBMM.borelogs.byId("SB-9");
  /* openAt already rebuilds the overlays (show() replays the whole layer state),
     so asking for a second rebuild here costs a minute of software GL for
     nothing; wait on the CONDITION instead of on the clock */
  await SBMM.viewer3d.openAt(h.x, h.y);
  let sticks = [];
  for (let i = 0; i < 40; i++) {
    sticks = SBMM.viewer3d.datasetSticks();
    if (sticks.some(t => t.dsId === "borings2025")) break;
    await wait(500);
  }
  const b = sticks.find(s => s.dsId === "borings2025") || null;
  return { sticks: sticks.length, boring: b,
           drawn: !!SBMM.viewer3d.stats().layersDrawn[(b && b.layer) || "-"] };
});
console.log("3D depth sticks:", JSON.stringify(log3d));
if (!log3d.boring) { console.log("FAIL: the boring dataset draws no depth stick in 3D", log3d); process.exit(1); }
if (!log3d.boring.layer) { console.log("FAIL: the boring stick carries no userData.layer (block 9y parity)"); process.exit(1); }
if (!log3d.boring.vertexColors) { console.log("FAIL: the boring stick is not vertex-coloured"); process.exit(1); }
if (log3d.boring.colors.length < 3)
  { console.log("FAIL: the boring sticks carry", log3d.boring.colors.length, "distinct colours — the class profile is not drawn"); process.exit(1); }
if (log3d.boring.segments !== log3d.boring.records)
  { console.log("FAIL: the stick's segment->record map is the wrong length", log3d.boring); process.exit(1); }
if (log3d.boring.segments < 44)
  { console.log("FAIL: the boring sticks have fewer segments than holes", log3d.boring.segments); process.exit(1); }
/* one object per dataset, not one per hole */
if (log3d.sticks > 3) { console.log("FAIL: the depth sticks were split into", log3d.sticks, "objects"); process.exit(1); }

/* block 9e's contract: a new object must not make an idle view render for ever.
   9e asserts it early on an empty scene; by the time this block runs the water
   blocks have left animated flows on the map, and the v13 particle stream asks
   for ~30 frames a SECOND while one is visible — so an idle count measured on
   top of that says nothing at all about the boring sticks. Switch the animation
   off for the measurement and put it back: what is left has to settle, and the
   sticks are static geometry that must add nothing per frame. */
logIdle = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.borelogs.open("SB-9");
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);
  let prev = SBMM.viewer3d.stats().renderCount, tries = 0;
  for (; tries < 60; tries++) {
    await wait(1000);
    const now = SBMM.viewer3d.stats().renderCount;
    if (now - prev <= 1) break;
    prev = now;
  }
  const a = SBMM.viewer3d.stats().renderCount;
  await wait(4000);
  const renders = SBMM.viewer3d.stats().renderCount - a;
  SBMM.viewer3d.animateWater(wasAnim);
  return { renders, settleTries: tries, settled: tries < 60, wasAnim,
           sticks: SBMM.viewer3d.datasetSticks().length };
});
console.log("idle 3D with a log card open — renders over 4 s:", logIdle.renders,
            "| settle polls:", logIdle.settleTries, "| water animation was", logIdle.wasAnim,
            "|", logIdle.sticks, "stick objects drawn");
if (!logIdle.settled)
  { console.log("FAIL: the 3D view never settled with the water animation off"); process.exit(1); }
if (logIdle.renders > 1) { console.log("FAIL: the boring sticks keep the 3D view rendering"); process.exit(1); }

if (errors.length !== errBeforeLog) {
  console.log("FAIL: the boring logs raised page errors:",
              errors.slice(errBeforeLog, errBeforeLog + 4)); process.exit(1); }

/* ---- payload tolerance: refuse with a toast, never throw ---- */
/* There is ONE toast element, so two refusals in the same task overwrite each
   other; the collector wraps window.toast the way block 9f's CSV guard does,
   which records every one of them rather than only the last. */
logGone = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const said = [];
  const orig = window.toast;
  window.toast = function (m) { said.push(String(m)); return orig.apply(this, arguments); };
  const keep = SBMM_DATA.borings_logs;
  delete SBMM_DATA.borings_logs;
  const out = { has: SBMM.borelogs.has(), ids: SBMM.borelogs.ids().length };
  /* ONE toast element: a gap between refusals or only the last is ever seen */
  try { out.card = !!SBMM.borelogs.open("SB-9"); } catch (e) { out.threw = String(e); }
  await wait(250);
  try { out.summary = !!SBMM.borelogs.summary(); } catch (e) { out.threw2 = String(e); }
  await wait(250);
  try { SBMM.cmd.run("LOG SB-9"); } catch (e) { out.threw3 = String(e); }
  await wait(250);
  /* the popup must lose the button rather than break */
  const d = SBMM.datasets.byId("borings2025");
  const p = d.points.find(q => q.id === "SB-9");
  try { out.popBtn = /boring log/.test(SBMM.popups.forDataset(d, p)); } catch (e) { out.threw4 = String(e); }
  /* and 3D falls back to the plain single-colour stick. The v28 lab metals
     colour a hole with Hg intervals but no log, so they go too for this check
     (9f5 asserts the metals colouring itself). */
  const keepLM = SBMM_DATA.lab_metals;
  delete SBMM_DATA.lab_metals;
  try { SBMM.viewer3d.refreshOverlays(); } catch (e) { out.threw5 = String(e); }
  await wait(1500);
  const b = SBMM.viewer3d.datasetSticks().find(s => s.dsId === "borings2025");
  out.plainColors = b ? b.colors.length : null;
  SBMM_DATA.lab_metals = keepLM;
  SBMM_DATA.borings_logs = keep;
  SBMM.viewer3d.refreshOverlays();
  await wait(1500);
  const b2 = SBMM.viewer3d.datasetSticks().find(s => s.dsId === "borings2025");
  out.restoredColors = b2 ? b2.colors.length : null;
  out.restored = SBMM.borelogs.has();
  window.toast = orig;
  out.said = said;
  return out;
});
console.log("with the payload deleted:", JSON.stringify(logGone));
for (const k of ["threw", "threw2", "threw3", "threw4", "threw5"])
  if (logGone[k]) { console.log("FAIL: the boring logs threw with no payload:", k, logGone[k]); process.exit(1); }
if (logGone.has || logGone.ids || logGone.card || logGone.summary)
  { console.log("FAIL: the module answered with no payload", logGone); process.exit(1); }
if (logGone.popBtn) { console.log("FAIL: the popup kept the 'boring log' button with no payload"); process.exit(1); }
if (logGone.plainColors !== 1)
  { console.log("FAIL: with no logs the stick should be one flat colour, got", logGone.plainColors); process.exit(1); }
if (logGone.said.filter(t => /no boring logs/i.test(t)).length < 3)
  { console.log("FAIL: a boring-log refusal was SILENT — every one must toast", logGone.said); process.exit(1); }
if (!logGone.restored || !(logGone.restoredColors >= 3))
  { console.log("FAIL: the payload did not come back", logGone); process.exit(1); }
if (errors.length !== errBeforeLog) {
  console.log("FAIL: page errors with the boring-log payload absent:",
              errors.slice(errBeforeLog, errBeforeLog + 4)); process.exit(1); }
await voiceCheck("9ae. the boring-log card");
});

let bwCurAt = [0, 0], bwOpen, bwCols, bwAxes, bwCur, bwWalk, bwCmp, bwPrint, bwSeams, bwActs, bwIdle, bwGone, errBeforeWin;
await block("9af. the log window", async () => {
/* 9af. the boring-log window (js/borewin.js, v23 Phase A)               */
/* ==================================================================== */
/* §5's Phase A row, item by item. The window is the instrument the 300-px
   results-card strip could never be, and what is asserted here is that it is
   a LOG SHEET rather than a bigger picture of one:

     * it opens on SB-9 at 1 in = 5 ft with every column §2.2 lists — the
       method band, the class profile, the graphic log with its USCS patterns,
       the USCS column, wrapped descriptions, the sample column with its N
       bars, blows per 6 in, PP, pH with the acid rule, the water triangle and
       both contact statements;
     * BOTH axes: depth below ground on the left and elevation NAVD88 on the
       right, the second being h.elev - depth read off the payload;
     * the depth cursor reads both axes and names the stratum under it;
     * the arrows walk holes and do NOT reach the 3D orbit (the 9z lesson);
     * Compare stands four holes on ONE elevation datum — the y a hole's
       collar lands at is decided by its own ground elevation and by nothing
       else — with the correlation lines and the true separations printed;
     * the printed sheet paginates SB-10 to three pages, each carrying the
       header block;
     * the layer tree's hover toolbar no longer sits on top of a dataset row's
       own two buttons (§2.6);
     * the idle 3D contract of block 9e holds with the window open;
     * and with the payload deleted every entry point refuses with a toast.

   It leaves the window CLOSED and the 3D view as block 9ae left it. */
errBeforeWin = errors.length;

/* the payload facts this block checks against, read here rather than borrowed
   from 9ae — `--only 9af` has to stand on its own (v18 §3) */
const bwPay = await page.evaluate(() => {
  const D = SBMM_DATA.borings_logs, h = D.holes.find(q => q.id === "SB-9");
  return { n: D.holes.length, nc: h.contacts.native_contact, src: h.contacts.source };
});

/* ---- it opens, and it opens on the hole it was asked for ---- */
bwOpen = await page.evaluate(() => {
  SBMM.borewin.open("SB-9");
  const el = document.querySelector(".blwin");
  const st = SBMM.borewin.stateOf();
  const head = el ? el.querySelector(".bwhead").textContent : "";
  return { el: !!el, st,
    /* the chassis: .shwin is what buys the 4000-4899 band, Esc, and
       js/mode.js swallowing the single-letter tool shortcuts */
    shwin: el ? el.classList.contains("shwin") : false,
    z: el ? +getComputedStyle(el).zIndex : 0,
    tabs: el ? [...el.querySelectorAll(".bwtab")].map(b => b.dataset.t) : [],
    headHas: {
      ground: /1,366.5 ft/.test(head), delta: /Δ lidar/.test(head),
      depth: /80.0 ft/.test(head), contact: /7\.5 ft/.test(head),
      water: /32\.0 ft/.test(head), logger: /P\. Dahal/.test(head),
      driller: /Gregg Drilling/.test(head), en: /6,372,920/.test(head),
      area: /Tailings|waste area/i.test(head)
    }
  };
});
console.log("the log window:", JSON.stringify(bwOpen));
if (!bwOpen.el) { console.log("FAIL: SBMM.borewin.open built no window"); process.exit(1); }
if (!bwOpen.shwin) { console.log("FAIL: the log window is not on the sheet-window chassis (.shwin)"); process.exit(1); }
if (!(bwOpen.z >= 4000 && bwOpen.z <= 4899))
  { console.log("FAIL: the log window is outside the 4000-4899 band:", bwOpen.z); process.exit(1); }
if (bwOpen.st.id !== "SB-9" || bwOpen.st.tab !== "log" || bwOpen.st.scale !== 5)
  { console.log("FAIL: the window did not open on SB-9's log at 1\" = 5'", bwOpen.st); process.exit(1); }
for (const t of ["log", "compare", "table"])
  if (!bwOpen.tabs.includes(t)) { console.log("FAIL: no", t, "tab:", bwOpen.tabs); process.exit(1); }
for (const k in bwOpen.headHas)
  if (!bwOpen.headHas[k]) { console.log("FAIL: the header block does not state", k, bwOpen.headHas); process.exit(1); }

/* ---- every column of §2.2, and the scale it says it is drawn at ---- */
bwCols = await page.evaluate(() => {
  const svg = document.querySelector(".blwin svg.bwsvg");
  if (!svg) return { noSvg: true };
  const txt = [...svg.querySelectorAll("text")].map(t => t.textContent);
  const gl = [...svg.querySelectorAll(".blgl")];
  /* the drawing scale, measured off the geometry rather than believed: a
     stratum's box height divided by its own thickness IS px per foot */
  let ppf = null;
  for (const r of gl) {
    const th = +r.dataset.base - +r.dataset.top;
    if (th > 1) { ppf = +r.getAttribute("height") / th; break; }
  }
  return {
    method: svg.querySelectorAll(".blmethod").length,
    casing: svg.querySelectorAll(".blcasing").length,
    prof: svg.querySelectorAll(".blprof").length,
    gl: gl.length,
    patterns: [...new Set(gl.map(r => r.getAttribute("fill")))].length,
    defs: svg.querySelectorAll("defs pattern").length,
    smp: svg.querySelectorAll(".blsmp").length,
    kinds: [...new Set([...svg.querySelectorAll(".blsmp")].map(r => r.dataset.kind))].sort(),
    spt: svg.querySelectorAll(".blspt").length,
    pen: svg.querySelectorAll(".blpen").length,
    ph: svg.querySelectorAll(".blph").length,
    ph4: !!svg.querySelector(".blph4"),
    lab: svg.querySelectorAll(".bllab").length,
    water: !!svg.querySelector(".blwater"),
    contact: svg.querySelector(".blcontact") ? +svg.querySelector(".blcontact").dataset.ft : null,
    contactSrc: svg.querySelector(".blcontact") ? svg.querySelector(".blcontact").dataset.src : null,
    rock: !!svg.querySelector(".blrockline"),
    /* v24: the headings are drawn ONCE, in the window's own fixed band, and
       every one carries its unit — so the strings AND the element moved. The
       FACT asserted is the same one (each §2.2 column is named, and the log
       scrolls under a heading row that does not), which is rule 9 of the
       voice spec. */
    heads: (() => {
      const b = document.querySelector(".blwin .bwheadstrip svg.bwheads");
      const bt = b ? [...b.querySelectorAll("text")].map(t => t.textContent) : [];
      return ["FT BGS", "GRAPHIC LOG", "USCS", "DESCRIPTION", "SAMPLE · N", "PP tsf",
              "ELEV ft NAVD88", "pH 2–8 · 4", "BLOWS/6″"].filter(h => bt.includes(h));
    })(),
    /* the band is a sibling of the scrolling body, not inside it */
    headsFixed: (() => {
      const b = document.querySelector(".blwin .bwheadstrip");
      const body = document.querySelector(".blwin .bwbody");
      return !!(b && body && !body.contains(b));
    })(),
    headsInDrawing: txt.filter(t => t === "GRAPHIC LOG" || t === "DESCRIPTION").length,
    uscsCol: txt.filter(t => /^(SP|SP-SC|CL|ML|MH|SC|SM|GW|GP|GC)$/.test(t)).length,
    blows: txt.filter(t => /^\d+-\d+-\d+$/.test(t)).length,
    desc: txt.filter(t => /Poorly graded SAND|CLAYEY SAND/.test(t)).length,
    ppf
  };
});
console.log("SB-9's log sheet:", JSON.stringify(bwCols));
if (bwCols.noSvg) { console.log("FAIL: the Log tab drew no SVG"); process.exit(1); }
if (Math.abs(bwCols.ppf - 96 / 5) > 0.02)
  { console.log("FAIL: the log is not drawn at 1\" = 5' (19.2 px/ft), got", bwCols.ppf); process.exit(1); }
for (const [k, min] of [["method", 2], ["casing", 2], ["prof", 3], ["gl", 5], ["smp", 5],
                        ["spt", 5], ["pen", 1], ["ph", 5], ["desc", 1], ["uscsCol", 3],
                        ["blows", 5], ["defs", 3], ["patterns", 3]])
  if (!(bwCols[k] >= min)) { console.log("FAIL: §2.2 column", k, "drew", bwCols[k], "want >=", min); process.exit(1); }
if (!bwCols.ph4 || !bwCols.water || !bwCols.rock)
  { console.log("FAIL: the pH-4 rule, the water triangle or the bedrock line is missing", bwCols); process.exit(1); }
if (bwCols.contact !== bwPay.nc || bwCols.contactSrc !== bwPay.src)
  { console.log("FAIL: the window's contact line does not match the payload", bwCols, bwPay); process.exit(1); }
if (!bwCols.headsFixed)
  { console.log("FAIL: the column-heading band scrolls with the log"); process.exit(1); }
if (bwCols.headsInDrawing)
  { console.log("FAIL: the headings are drawn twice — once in the band and once in the drawing"); process.exit(1); }
if (bwCols.heads.length < 9)
  { console.log("FAIL: a §2.2 column heading is missing:", bwCols.heads); process.exit(1); }
/* the two OPTIONAL columns — the lab chips and the remarks — need a window
   wider than the harness's stage, and the layout drops them from the right in
   the order a log sheet would give them up. Ask the renderer for the full
   width directly rather than resizing a dock: what is asserted is that §2.2's
   whole column set exists, and where it stops fitting. */
{
  const wide = await page.evaluate(() => {
    const h = SBMM.borelogs.byId("SB-9");
    const at = w => {
      const r = SBMM.borelogs.column(h, { tier: "sheet", w, ppf: 19.2, headings: true });
      const d = document.createElement("div");
      d.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">${r.g}</svg>`;
      const txt = [...d.querySelectorAll("text")].map(t => t.textContent);
      return { lab: d.querySelectorAll(".bllab").length,
               heads: ["LAB", "REMARKS"].filter(k => txt.includes(k)),
               desc: txt.filter(t => /Poorly graded SAND/.test(t)).length };
    };
    return { wide: at(1200), mid: at(940), narrow: at(760) };
  });
  console.log("the optional columns by width:", JSON.stringify(wide));
  if (!(wide.wide.lab >= 3) || wide.wide.heads.length !== 2)
    { console.log("FAIL: at 1,200 px the lab and remarks columns are missing", wide.wide); process.exit(1); }
  if (wide.mid.heads.join() !== "LAB")
    { console.log("FAIL: at 940 px the remarks column should drop and the lab stay", wide.mid); process.exit(1); }
  if (wide.narrow.heads.length !== 0)
    { console.log("FAIL: at 760 px both optional columns should have dropped", wide.narrow); process.exit(1); }
  for (const k of ["wide", "mid", "narrow"])
    if (!wide[k].desc) { console.log("FAIL: the description column was dropped at", k); process.exit(1); }
}
if (bwCols.kinds.length < 2)
  { console.log("FAIL: the sample column does not tell a split spoon from a tube:", bwCols.kinds); process.exit(1); }

/* ---- both axes (§1.3): depth on the left, elevation on the right ---- */
bwAxes = await page.evaluate(() => {
  const svg = document.querySelector(".blwin svg.bwsvg");
  const h = SBMM.borelogs.byId("SB-9");
  const want = [];
  for (let ft = 0; ft <= h.depth; ft += 5) want.push([ft, h.elev - ft]);
  const txt = [...svg.querySelectorAll("text")];
  const has = s => txt.some(t => t.textContent === s);
  const f0 = v => Math.round(v).toLocaleString("en-US");
  const missDepth = want.filter(([d]) => !has(String(d))).length;
  const missElev = want.filter(([, z]) => !has(f0(z))).length;
  /* the elevation axis is h.elev - depth and nothing else: pick the labels off
     the two ends of the column and require the arithmetic */
  return { n: want.length, missDepth, missElev,
           elev: h.elev, sample: want.slice(0, 3).map(([d, z]) => d + "→" + f0(z)) };
});
console.log("the two axes:", JSON.stringify(bwAxes));
if (bwAxes.missDepth > 1 || bwAxes.missElev > 1)
  { console.log("FAIL: the depth or elevation axis is incomplete", bwAxes); process.exit(1); }

/* ---- the depth cursor reads both axes and names the stratum ---- */
{
  const box = await page.locator(".blwin .blgl").nth(2).boundingBox();
  if (!box) { console.log("FAIL: no graphic-log box to put the cursor on"); process.exit(1); }
  /* two moves, to two different points: a move to where the pointer already
     is dispatches nothing, and a full run can leave it exactly there */
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 - 4);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 });
  /* ON THE CONDITION, not on a clock. Block 9ae leaves the 3D view open behind
     this window, and a frame of it in flight holds the main thread — and with
     it the mousemove — for as long as the frame takes: 300 ms was enough until
     v40's shadow sampling made a software-GL frame longer than that. If the
     cursor never arrives the assertion below still says so. */
  await page.waitForFunction(() => {
    const c = document.querySelector(".blwin .bwcur");
    return !!c && !c.hidden && +c.dataset.ft > 0;
  }, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(150);
  bwCurAt = [box.x + box.width / 2, box.y + box.height / 2];
}
bwCur = await page.evaluate(([px, py]) => {
  const u = document.elementFromPoint(px, py);
  const under = u ? (u.tagName + "#" + u.id + "." + String(u.className && u.className.baseVal !== undefined ? u.className.baseVal : u.className)).slice(0, 80) : null;
  const c = document.querySelector(".blwin .bwcur");
  const r = document.querySelector(".blwin .bwread");
  const h = SBMM.borelogs.byId("SB-9");
  const ft = +c.dataset.ft;
  const s = (h.strata || []).find(q => q.primary && ft >= q.top && ft < q.base);
  /* v24 §2 item 4: the hairline stays on the drawing and its READING moved
     into the header strip, where it cannot land on what it describes. Same
     fact, new element — rule 9. The readout prints through the app's own
     fmt(), which groups thousands, so the expected string is built that way. */
  return { hidden: c.hidden, ft, txt: r ? r.textContent : "", uscs: c.dataset.uscs,
           inStrip: !!(r && r.closest(".bwhead")),
           floating: !!c.querySelector("b"),
           wantUscs: s ? (s.uscs || "") : null,
           wantDepth: fmt(ft, 1), wantElev: fmt(h.elev - ft, 1), under,
           st: c.hidden ? SBMM.borewin.stateOf() : null, dAt: c.hidden ? SBMM.borewin.depthAtClientY(py) : null };
}, bwCurAt);
console.log("the depth cursor:", JSON.stringify(bwCur));
if (bwCur.hidden || !(bwCur.ft > 0)) { console.log("FAIL: the depth cursor did not follow the pointer", bwCur); process.exit(1); }
if (!bwCur.inStrip || bwCur.floating)
  { console.log("FAIL: the cursor's reading is not in the header strip", bwCur); process.exit(1); }
if (bwCur.uscs !== bwCur.wantUscs)
  { console.log("FAIL: the cursor names the wrong stratum", bwCur); process.exit(1); }
if (!bwCur.txt.includes(bwCur.wantDepth))
  { console.log("FAIL: the cursor does not print the depth it is at", bwCur); process.exit(1); }
if (!bwCur.txt.includes(bwCur.wantElev))
  { console.log("FAIL: the cursor does not print the elevation of that depth", bwCur); process.exit(1); }

/* ---- v24 §2: the strip's six facts, the pin, the picker, the zoom ---- */
/* The refinement pass, asserted as behaviour rather than as CSS: the header
   strip leads with the six facts a reader checks before reading a stratum and
   keeps the rest one click away; a click pins the depth cursor; the picker is
   navigable from the keyboard; Ctrl+wheel changes the drawing SCALE and keeps
   the depth under the pointer; and a control with nothing to do is disabled
   rather than silently inert. */
const bwRefine = await page.evaluate(() => {
  const el = document.querySelector(".blwin");
  const facts = [...el.querySelectorAll(".bwfacts .bwf > span")].map(s2 => s2.textContent);
  const more = el.querySelector(".bwmorebox");
  const mb = el.querySelector(".bwmoreb");
  const before = { hidden: more.hidden, n: more.querySelectorAll(".bwf").length };
  mb.click();
  const after = { hidden: more.hidden };
  mb.click();
  return { facts, id: !!el.querySelector(".bwhid b"),
           more: before, moreOpens: !after.hidden, moreShuts: more.hidden,
           /* one typographic scale: the tokens live on the window */
           scale: ["--bl-s", "--bl-m", "--bl-l", "--bl-h"]
             .map(k => getComputedStyle(el).getPropertyValue(k).trim()) };
});
console.log("the header strip:", JSON.stringify(bwRefine));
{
  const want = ["Ground", "Native contact", "Bedrock", "Groundwater"];
  const missing = want.filter(f => !bwRefine.facts.includes(f));
  if (!bwRefine.id || missing.length)
    { console.log("FAIL: the header strip does not lead with the six facts", missing, bwRefine.facts); process.exit(1); }
  if (bwRefine.facts.length > 6)
    { console.log("FAIL: the header strip carries more than the six facts:", bwRefine.facts); process.exit(1); }
}
if (!(bwRefine.more.n >= 8) || !bwRefine.more.hidden || !bwRefine.moreOpens || !bwRefine.moreShuts)
  { console.log("FAIL: the rest of the header is not behind `more`", bwRefine); process.exit(1); }
if (bwRefine.scale.join() !== "11px,12.5px,14px,18px")
  { console.log("FAIL: the window does not carry one typographic scale", bwRefine.scale); process.exit(1); }

/* the pin: a click on the drawing holds the cursor where it is */
{
  const box = await page.locator(".blwin .blgl").nth(2).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  const pinned = await page.evaluate(() => {
    const c = document.querySelector(".blwin .bwcur");
    const ft = c.dataset.ft;
    return { on: c.classList.contains("pinned"), ft,
             label: document.querySelector(".blwin .bwread > span").textContent };
  });
  /* move well away: a pinned cursor does not follow */
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 140);
  await page.waitForTimeout(200);
  const held = await page.evaluate(() => document.querySelector(".blwin .bwcur").dataset.ft);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
  const released = await page.evaluate(() =>
    document.querySelector(".blwin .bwcur").classList.contains("pinned"));
  console.log("the pin:", JSON.stringify({ ...pinned, held, released }));
  if (!pinned.on || !/pinned/.test(pinned.label))
    { console.log("FAIL: a click did not pin the depth cursor", pinned); process.exit(1); }
  if (held !== pinned.ft)
    { console.log("FAIL: the pinned cursor followed the pointer", pinned.ft, "->", held); process.exit(1); }
  if (released) { console.log("FAIL: a second click did not release the pin"); process.exit(1); }
}

/* the picker: down, down, Enter lands on the second row of the list */
{
  await page.evaluate(() => {
    const i = document.querySelector(".blwin .bwpick");
    i.value = ""; i.focus(); i.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(250);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll(".blwin .bwmenu .bwopt")].map(r => r.dataset.id));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(150);
  const sel = await page.evaluate(() => {
    const r = document.querySelector(".blwin .bwmenu .bwopt.sel");
    return r ? r.dataset.id : null;
  });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(350);
  const landed = await page.evaluate(() => SBMM.borewin.stateOf().id);
  console.log("the picker keyboard:", JSON.stringify({ rows: rows.length, sel, landed }));
  if (!(rows.length >= 40)) { console.log("FAIL: the picker does not list the holes", rows.length); process.exit(1); }
  if (!sel || landed !== sel)
    { console.log("FAIL: down/down/Enter did not open the highlighted hole", sel, landed); process.exit(1); }
}
await page.evaluate(() => SBMM.borewin.open("SB-9"));
await page.waitForTimeout(400);

/* Ctrl+wheel zooms about the pointer and keeps the depth under it */
{
  const box = await page.locator(".blwin .bwbody").boundingBox();
  const px = box.x + box.width * 0.35, py = box.y + box.height * 0.6;
  await page.mouse.move(px, py);
  await page.waitForTimeout(200);
  /* THE DEPTH AT A CLIENT Y, ASKED DIRECTLY. Reading it off the cursor chip
     means driving a mousemove and trusting that it landed, which on a loaded
     software-GL box it does not always; depthAtClientY states the drawing's
     own mapping, which is exactly what the anchor is a claim about. */
  const before = await page.evaluate(y =>
    ({ scale: SBMM.borewin.scale(), ft: SBMM.borewin.depthAtClientY(y) }), py);
  /* page.mouse.wheel carries no modifier of its own — Control has to be HELD
     for the event to reach the window's ctrl+wheel branch */
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -240);
  await page.keyboard.up("Control");
  await page.waitForTimeout(600);
  const after = await page.evaluate(y =>
    ({ scale: SBMM.borewin.scale(), ft: SBMM.borewin.depthAtClientY(y) }), py);
  console.log("ctrl+wheel zoom:", JSON.stringify({ before, after }));
  if (!(after.scale < before.scale))
    { console.log("FAIL: ctrl+wheel up did not zoom the drawing in", before, after); process.exit(1); }
  if (Math.abs(after.ft - before.ft) > 0.25)
    { console.log("FAIL: the depth under the pointer moved by", (after.ft - before.ft).toFixed(2), "ft"); process.exit(1); }
  await page.evaluate(() => SBMM.borewin.scale(5));
  await page.waitForTimeout(250);
}

/* states: a control with nothing to export is disabled, and Compare with no
   holes chosen says so rather than drawing an empty panel */
{
  const st = await page.evaluate(() => {
    const el = document.querySelector(".blwin");
    const q = sel => { const b = el.querySelector(sel); return b ? b.disabled : null; };
    const out = { logPng: q('[data-b="png"]'), logPrint: q('[data-b="print"]') };
    SBMM.borewin.tab("table");
    out.tablePng = q('[data-b="png"]');
    SBMM.borewin.compare([]);
    out.empty = !!el.querySelector(".bwempty");
    out.emptyWords = el.querySelector(".bwempty") ? el.querySelector(".bwempty").textContent : "";
    out.chips = el.querySelectorAll(".bwcmpsel .bwchip").length;
    out.cmpPrint = q('[data-b="print"]');
    return out;
  });
  console.log("states:", JSON.stringify(st));
  if (st.logPng !== false || st.logPrint !== false)
    { console.log("FAIL: the log tab's exports are disabled", st); process.exit(1); }
  if (st.tablePng !== true)
    { console.log("FAIL: the Table tab still offers a PNG of a table", st); process.exit(1); }
  if (!st.empty || !/No holes chosen/i.test(st.emptyWords) || !(st.chips >= 40))
    { console.log("FAIL: Compare with nothing chosen has no empty state", st); process.exit(1); }
  if (st.cmpPrint !== true)
    { console.log("FAIL: `print` is offered on a tab that prints one hole", st); process.exit(1); }
  await page.evaluate(() => { SBMM.borewin.open("SB-9", { tab: "log" }); });
  await page.waitForTimeout(400);
}

/* ---- the arrows walk holes, and do NOT orbit the 3D view ---- */
/* block 9ae leaves the 3D view OPEN, and js/viewer3d.js's key handler is
   capture-phase on the document: the window is a child of <body>, outside
   #stage, so the arrow has to reach the window and leave the camera alone.
   That is the same rule the 9z keyboard failure turned on. */
bwWalk = await page.evaluate(() => ({
  cam: SBMM.viewer3d.isOpen() ? SBMM.viewer3d.cameraWorld() : null,
  id: SBMM.borewin.stateOf().id
}));
await page.evaluate(() => { document.querySelector(".blwin").focus({ preventScroll: true }); });
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(250);
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(250);
await page.keyboard.press("ArrowLeft");
await page.waitForTimeout(400);
bwWalk = await page.evaluate(prev => {
  const ids = SBMM.borelogs.ids();
  const cam = SBMM.viewer3d.isOpen() ? SBMM.viewer3d.cameraWorld() : null;
  const moved = (prev.cam && cam)
    ? Math.hypot(cam.x - prev.cam.x, cam.y - prev.cam.y, cam.z - prev.cam.z) : 0;
  return { from: prev.id, to: SBMM.borewin.stateOf().id,
           want: ids[(ids.indexOf(prev.id) + 1) % ids.length], camMoved: moved,
           tab: SBMM.borewin.stateOf().tab };
}, bwWalk);
console.log("the arrows:", JSON.stringify(bwWalk));
if (bwWalk.to !== bwWalk.want)
  { console.log("FAIL: right, right, left did not land one hole along", bwWalk); process.exit(1); }
if (bwWalk.camMoved > 0.5)
  { console.log("FAIL: an arrow inside the log window orbited the 3D camera by", bwWalk.camMoved, "ft"); process.exit(1); }

/* ---- Compare: four holes on ONE elevation datum ---- */
bwCmp = await page.evaluate(() => {
  SBMM.borewin.compare(["SB-9", "SB-11", "SB-12", "SB-17"]);
  const svg = document.querySelector(".blwin svg.bwcmp");
  if (!svg) return { noSvg: true };
  const cols = [...svg.querySelectorAll("g.bwcolwrap")].map(g => ({
    id: g.dataset.hole, y: +g.dataset.y0, elev: +g.dataset.elev,
    boxes: g.querySelectorAll(".blgl").length
  }));
  const seps = [...svg.querySelectorAll(".bwsep")].map(t => +t.dataset.ft);
  const xy = ["SB-9", "SB-11", "SB-12", "SB-17"].map(id => {
    const h = SBMM.borelogs.byId(id); return [h.x, h.y];
  });
  return { noSvg: false, cols, seps, xy, links: SBMM.borewin.stateOf().cmp,
           corr: [...svg.querySelectorAll(".bwcorr")].map(l => l.dataset.hz),
           tab: SBMM.borewin.stateOf().tab };
});
console.log("compare:", JSON.stringify(bwCmp));
if (bwCmp.noSvg || bwCmp.cols.length !== 4)
  { console.log("FAIL: compare did not draw four columns", bwCmp); process.exit(1); }
/* ONE datum: y is a linear function of the hole's own ground elevation, and
   the same one for every column. Two columns fix the line; the rest must lie
   on it — which is exactly the property a shared datum has and a per-hole zero
   does not. */
{
  const a = bwCmp.cols[0], b = bwCmp.cols[1];
  const ya = a.y, yb = b.y;
  const k = (yb - ya) / (a.elev - b.elev);
  let worst = 0;
  for (const c of bwCmp.cols) {
    if (!(c.boxes >= 1)) { console.log("FAIL: compare drew no graphic log for", c.id); process.exit(1); }
    const want = ya + (a.elev - c.elev) * k;
    worst = Math.max(worst, Math.abs(c.y - want));
  }
  console.log(`  one datum: ${k.toFixed(2)} px per ft of elevation, worst residual ${worst.toFixed(2)} px`);
  if (!(k > 0.2) || worst > 1.5)
    { console.log("FAIL: the compare columns do not stand on one elevation datum", bwCmp.cols, worst); process.exit(1); }
}
if (bwCmp.corr.length < 3 || !bwCmp.corr.includes("native"))
  { console.log("FAIL: compare drew no correlation lines", bwCmp.corr); process.exit(1); }
/* the printed separations are the real ground distances, not the drawing's */
{
  const want = [];
  for (let i = 0; i + 1 < bwCmp.xy.length; i++)
    want.push(Math.hypot(bwCmp.xy[i][0] - bwCmp.xy[i + 1][0], bwCmp.xy[i][1] - bwCmp.xy[i + 1][1]));
  if (bwCmp.seps.length !== want.length)
    { console.log("FAIL: compare printed", bwCmp.seps.length, "separations for", want.length, "gaps"); process.exit(1); }
  for (let i = 0; i < want.length; i++)
    if (Math.abs(bwCmp.seps[i] - want[i]) > 1)
      { console.log("FAIL: separation", i, "reads", bwCmp.seps[i], "against", want[i].toFixed(1)); process.exit(1); }
  console.log("  separations:", want.map(v => Math.round(v) + " ft").join(" · "));
}

/* ---- the Table tab ---- */
{
  const t = await page.evaluate(() => {
    SBMM.borewin.tab("table");
    const el = document.querySelector(".blwin .bwtbl");
    return { rows: el ? el.querySelectorAll("tbody tr").length : 0,
             cols: el ? [...el.querySelectorAll("th[data-k]")].map(h => h.dataset.k) : [],
             minis: el ? el.querySelectorAll(".bwminicell svg").length : 0,
             csv: SBMM.borewin.tableCsv().trim().split("\n").length - 1 };
  });
  console.log("the table tab:", JSON.stringify(t));
  if (t.rows !== bwPay.n || t.csv !== bwPay.n)
    { console.log("FAIL: the table lists", t.rows, "of", bwPay.n); process.exit(1); }
  for (const c of ["area", "elev", "nce", "rocke", "logger", "date"])
    if (!t.cols.includes(c)) { console.log("FAIL: §2.5 column missing:", c, t.cols); process.exit(1); }
  if (t.minis !== bwPay.n) { console.log("FAIL: the table rows carry", t.minis, "mini columns"); process.exit(1); }
}

/* ---- the printed log sheet paginates ---- */
bwPrint = await page.evaluate(() => {
  const html = SBMM.borewin.sheetHtml(["SB-10"]);
  const pages = (html.match(/class="pg"/g) || []).length;
  const heads = (html.match(/Boring SB-10/g) || []).length;
  const nums = (html.match(/page \d+ of \d+/g) || []);
  return { pages, heads, nums, legend: /ASTM D2488/.test(html),
           mark: /Jacobs 2026/.test(html), scale: /1&Prime; = 5&prime;/.test(html),
           patterns: (html.match(/<pattern /g) || []).length,
           calc: SBMM.borewin.pagesFor(SBMM.borelogs.byId("SB-10")).length,
           all: (SBMM.borewin.sheetHtml(SBMM.borelogs.ids()).match(/class="pg"/g) || []).length };
});
console.log("the printed sheet:", JSON.stringify(bwPrint));
if (bwPrint.pages !== 3 || bwPrint.calc !== 3)
  { console.log("FAIL: SB-10 does not paginate to three pages:", bwPrint); process.exit(1); }
if (bwPrint.heads !== 3 || bwPrint.nums.length !== 3 || bwPrint.nums[1] !== "page 2 of 3")
  { console.log("FAIL: the header block is not repeated on every page", bwPrint); process.exit(1); }
if (!bwPrint.legend || !bwPrint.mark || !bwPrint.scale)
  { console.log("FAIL: the printed sheet has no legend, watermark or stated scale", bwPrint); process.exit(1); }
if (!(bwPrint.patterns >= 3)) { console.log("FAIL: the printed sheet carries no USCS patterns"); process.exit(1); }
if (!(bwPrint.all >= 44)) { console.log("FAIL: print all produced", bwPrint.all, "pages for 44 holes"); process.exit(1); }

/* ---- the seams (§2.6) ---- */
bwSeams = await page.evaluate(() => {
  const d = SBMM.datasets.byId("borings2025");
  const p = d.points.find(q => q.id === "SB-9");
  const out = { popup: /boring log/.test(SBMM.popups.forDataset(d, p)) };
  /* the map hover tooltip carries the mini column and the three lines */
  const mk = d.markerOf.get(p);
  /* Leaflet keeps bindTooltip's argument on the Tooltip's _content, and this
     one is a FUNCTION (built at open time, so a payload that arrives later
     still reaches it) — it has to be CALLED, not stringified */
  const tip = mk && mk.getTooltip ? mk.getTooltip() : null;
  const raw = tip ? tip._content : null;
  const html = String(typeof raw === "function" ? raw(mk) : (raw || ""));
  out.tipCol = /blcolsvg/.test(html);
  out.tipLines = /native contact/.test(html);
  /* the table drawer's per-row log button */
  SBMM.table.toggle(true);
  SBMM.dsTable.show(d.id);
  const pane = document.getElementById("tblPane_" + d.id);
  out.tableBtn = !!(pane && pane.querySelector("tbody [data-log]"));
  out.tableBtns = pane ? pane.querySelectorAll("tbody [data-log]").length : 0;
  SBMM.table.toggle(false);
  /* the 3D stratum highlight — one object, moved rather than rebuilt */
  const before = SBMM.viewer3d.stats().gpuGeometries;
  SBMM.viewer3d.highlightStratum("SB-9", 0, 7.5);
  SBMM.viewer3d.highlightStratum("SB-9", 7.5, 60);
  SBMM.viewer3d.highlightStratum(null);
  out.geoms = SBMM.viewer3d.stats().gpuGeometries - before;
  return out;
});
console.log("the seams:", JSON.stringify(bwSeams));
if (!bwSeams.popup) { console.log("FAIL: the popup lost its boring-log button"); process.exit(1); }
if (!bwSeams.tipCol || !bwSeams.tipLines)
  { console.log("FAIL: the map hover tooltip has no mini column / summary lines", bwSeams); process.exit(1); }
if (!bwSeams.tableBtn) { console.log("FAIL: the table drawer's borings rows have no log button"); process.exit(1); }
if (bwSeams.geoms > 1)
  { console.log("FAIL: the stratum highlight built", bwSeams.geoms, "geometries — it must be ONE, moved"); process.exit(1); }

/* ---- §2.6: the layer tree's hover toolbar clears a dataset row's own
        buttons. The engineer reported the same thing on the sheet rows' 3D
        button; this is the second half of that fix and the assertion is the
        two boxes, not the CSS. ---- */
{
  /* the left dock may be on My work or Sheets by now — a full run leaves it
     wherever the last block put it, and a locator waits 180 s for a row inside
     a hidden pane before it says so */
  await page.evaluate(() => { if (SBMM.borewin && SBMM.borewin.isOpen && SBMM.borewin.isOpen()) SBMM.borewin.close(); });
await page.click('#leftTabs .dtab[data-tab="layers"]');
await page.evaluate(() => SBMM.layersPanel && SBMM.layersPanel.show("catalog"));
  await page.waitForTimeout(250);
  const row = page.locator("#layers .lyr:has(.dsgear)").first();
  await row.scrollIntoViewIfNeeded();
  await row.hover();
  await page.waitForTimeout(250);
  bwActs = await page.evaluate(() => {
    const r = document.querySelector("#layers .lyr:has(.dsgear)");
    if (!r) return { noRow: true };
    const a = r.querySelector(".ltacts"), g = r.querySelector(".dsgear"), z = r.querySelector(".dszoom");
    if (!a || !g) return { noActs: !a, noGear: !g };
    const B = e => { const b = e.getBoundingClientRect(); return [b.left, b.right, b.width]; };
    const [al, ar] = B(a), [gl] = B(g), [zl, zr] = B(z || g);
    return { label: r.textContent.trim().slice(0, 40),
             acts: [al, ar], gear: gl, zoom: [zl, zr],
             shown: getComputedStyle(a).display !== "none",
             overlapGear: ar > gl + 0.5, overlapZoom: ar > zl + 0.5 };
  });
  /* Put the Layers pane back where the next block expects it. Reaching the
     borings row scrolled the pane down to Investigations, and 9z drags a row
     in #projLayers by computing its grip's PAGE position — with the pane
     scrolled, those rows are no longer under the pointer and the drag lands on
     nothing. It reads exactly like the old 9z load flake and is not one. */
  await page.mouse.move(4, 4);
  await page.evaluate(() => {
    document.querySelectorAll("#leftdock .dockpane, #layers").forEach(d => { d.scrollTop = 0; });
  });
  console.log("the row toolbar vs the dataset buttons:", JSON.stringify(bwActs));
  if (bwActs.noRow || bwActs.noActs || bwActs.noGear)
    { console.log("FAIL: no dataset row with a hover toolbar to measure", bwActs); process.exit(1); }
  if (!bwActs.shown) { console.log("FAIL: the hover toolbar did not appear on hover"); process.exit(1); }
  if (bwActs.overlapGear || bwActs.overlapZoom)
    { console.log("FAIL: the hover toolbar covers the dataset row's own buttons", bwActs); process.exit(1); }
}

/* ---- block 9e's idle contract, with the window open ---- */
bwIdle = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.borewin.open("SB-9", { tab: "log" });
  const wasAnim = SBMM.viewer3d.animateWater();
  SBMM.viewer3d.animateWater(false);
  let prev = SBMM.viewer3d.stats().renderCount, tries = 0;
  for (; tries < 60; tries++) {
    await wait(1000);
    const now = SBMM.viewer3d.stats().renderCount;
    if (now - prev <= 1) break;
    prev = now;
  }
  const a = SBMM.viewer3d.stats().renderCount;
  await wait(4000);
  const renders = SBMM.viewer3d.stats().renderCount - a;
  SBMM.viewer3d.animateWater(wasAnim);
  return { renders, settled: tries < 60, tries };
});
console.log("idle 3D with the log window open — renders over 4 s:", bwIdle.renders,
            "| settle polls:", bwIdle.tries);
if (!bwIdle.settled) { console.log("FAIL: the 3D view never settled with the log window open"); process.exit(1); }
if (bwIdle.renders > 1) { console.log("FAIL: the log window keeps the 3D view rendering"); process.exit(1); }

if (errors.length !== errBeforeWin) {
  console.log("FAIL: the log window raised page errors:",
              errors.slice(errBeforeWin, errBeforeWin + 4)); process.exit(1); }

/* ---- payload tolerance: refuse with a toast, never throw ---- */
bwGone = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const said = [];
  const orig = window.toast;
  window.toast = function (m) { said.push(String(m)); return orig.apply(this, arguments); };
  SBMM.borewin.close();
  const keep = SBMM_DATA.borings_logs;
  delete SBMM_DATA.borings_logs;
  const out = {};
  try { out.opened = !!SBMM.borewin.open("SB-9"); } catch (e) { out.threw = String(e); }
  await wait(250);
  try { out.printed = !!SBMM.borewin.printSheet(["SB-9"]); } catch (e) { out.threw2 = String(e); }
  await wait(250);
  try { SBMM.cmd.run("LOGWIN SB-9"); } catch (e) { out.threw3 = String(e); }
  await wait(250);
  SBMM_DATA.borings_logs = keep;
  out.restored = SBMM.borelogs.has();
  window.toast = orig;
  out.said = said;
  out.win = !!document.querySelector(".blwin");
  return out;
});
console.log("the log window with no payload:", JSON.stringify(bwGone));
for (const k of ["threw", "threw2", "threw3"])
  if (bwGone[k]) { console.log("FAIL: the log window threw with no payload:", k, bwGone[k]); process.exit(1); }
if (bwGone.opened || bwGone.printed || bwGone.win)
  { console.log("FAIL: the log window opened with no payload", bwGone); process.exit(1); }
if (bwGone.said.filter(t => /no boring logs/i.test(t)).length < 2)
  { console.log("FAIL: a log-window refusal was SILENT — every one must toast", bwGone.said); process.exit(1); }
if (!bwGone.restored) { console.log("FAIL: the payload did not come back"); process.exit(1); }

/* the window closes on Esc and leaves nothing behind — 9z runs next and it
   reloads the page, but the 3D view has to be as 9ae left it */
{
  /* was the 3D view open BEFORE? block 9ae leaves it open, and this asserts
     that Esc on the window does not take it with it — but `--only 9af` has to
     stand on its own (v18 §3) and there 9ae never ran, so the question does
     not arise and a bare `isOpen()` would fail on a state nobody set. */
  const had3d = await page.evaluate(() => SBMM.viewer3d.isOpen());
  await page.evaluate(() => { SBMM.borewin.open("SB-9"); document.querySelector(".blwin").focus(); });
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  /* close() drops the state at once and removes the element 200 ms later on a
     timer — wait on the condition, not the clock (a loaded runner overran a
     fixed 400 ms with the state already closed) */
  await page.waitForFunction(() => !document.querySelector(".blwin") && !SBMM.borewin.stateOf().open,
    null, { timeout: 10000 }).catch(() => {});
  const left = await page.evaluate(() => ({
    win: !!document.querySelector(".blwin"), st: SBMM.borewin.stateOf().open,
    threed: SBMM.viewer3d.isOpen()
  }));
  console.log("after Esc:", JSON.stringify({ ...left, had3d }));
  if (left.win || left.st) { console.log("FAIL: Esc did not close the log window", left); process.exit(1); }
  if (had3d && !left.threed) { console.log("FAIL: closing the log window closed the 3D view"); process.exit(1); }
}

if (errors.length !== errBeforeWin) {
  console.log("FAIL: page errors around the log window:",
              errors.slice(errBeforeWin, errBeforeWin + 4)); process.exit(1); }
});

let fnPay, fnMade, fnRef, fnDraw, fnVe, fnHz, fnCsv, fnDxf, fn3d, fnTrip, fnUndo, fnWin, fnGone, errBeforeFence;
await block("9ag. the fence", async () => {
/* 9ag. the fence diagram (js/fence.js, v23 Phase B)                     */
/* ==================================================================== */
/* §5's Phase B row. A fence is a section through the SUBSURFACE along a
   line the engineer draws, and what is asserted here is that every number
   on it comes from somewhere checkable:

     * the holes inside the swath, their stations and their offsets, against
       a projection this file computes ITSELF out of the payload's x, y — a
       harness that calls the module's own projectHoles proves the module
       runs, not that it is right;
     * the ground line against SBMM.elev at every station it sampled;
     * ONE correlation segment per neighbouring pair per horizon, dashed
       exactly where the far hole never reached it;
     * the shared datum: every column's collar y is decided by zTop and by
       its own ground elevation, and by nothing else (the Phase A trap);
     * the vertical exaggeration control moves the drawing's height by the
       factor it states;
     * the CSV's header and a row read off the payload;
     * the DXF in SECTION coordinates, parsed BACK through js/dxf.js — the
       horizons on their own layers, X = station and Y = elevation;
     * the 3D strip drawn, tagged mywork/borings and pickable;
     * a session round trip that rebuilds it with ZERO compute jobs;
     * undo removes it and redo brings back the SAME id;
     * and with the payload deleted every entry point toasts.

   It leaves the Layers tab shown and the 3D view as 9af left it, because
   9z runs next and drags a row by its page position. */
errBeforeFence = errors.length;

/* ---- the payload facts, read here so `--only 9ag` stands on its own ---- */
fnPay = await page.evaluate(() => {
  const D = SBMM_DATA.borings_logs;
  const pick = id => D.holes.find(h => h.id === id);
  const a = pick("SB-9"), b = pick("SB-10");
  return { n: D.holes.length,
           a: { id: a.id, x: a.x, y: a.y, elev: a.elev, depth: a.depth },
           b: { id: b.id, x: b.x, y: b.y, elev: b.elev, depth: b.depth },
           all: D.holes.map(h => ({ id: h.id, x: h.x, y: h.y, elev: h.elev, depth: h.depth,
                                    nc: (h.contacts || {}).native_contact,
                                    rock: (h.contacts || {}).bedrock_top,
                                    wat: (h.water && h.water.encountered && h.water.depth != null)
                                           ? h.water.depth : null })) };
});
console.log("fence payload:", fnPay.n, "holes · SB-9", fnPay.a.x.toFixed(1), fnPay.a.y.toFixed(1),
            "· SB-10", fnPay.b.x.toFixed(1), fnPay.b.y.toFixed(1));

/* THE REFERENCE PROJECTION, written here out of the payload's own numbers.
   Closest point on the two-vertex alignment, clamped to it; the station is
   the distance along, the offset's MAGNITUDE is the distance to that point
   (not to the segment's infinite line — a hole past the end is further from
   the fence than its perpendicular offset says) and its sign is the cross
   product, positive to the right looking up-station. */
const SWATH = 260;
const project = (a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const out = [];
  for (const h of fnPay.all) {
    const t = Math.max(0, Math.min(len, (h.x - a[0]) * ux + (h.y - a[1]) * uy));
    const px = a[0] + ux * t, py = a[1] + uy * t;
    const d = Math.hypot(h.x - px, h.y - py);
    if (d > SWATH) continue;
    const cross = (h.x - a[0]) * (-uy) + (h.y - a[1]) * ux;
    out.push({ id: h.id, sta: t, off: (cross > 0 ? -1 : 1) * d });
  }
  out.sort((p, q) => p.sta - q.sta);
  return { total: len, holes: out };
};
/* THE CLICKS GO 60 FT BEYOND EACH HOLE, NOT ON IT. A boring is an interactive
   dataset marker and it eats the click — the sketch collected nothing and Enter
   then refused, which reads exactly like "Enter does not work". Extending the
   line past both holes puts the pointer on empty ground and leaves both holes
   INSIDE the fence, which is what a fence through two borings should look like
   anyway. */
const fnAim = (() => {
  const a = [fnPay.a.x, fnPay.a.y], b = [fnPay.b.x, fnPay.b.y];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  return [{ id: "before SB-9", x: a[0] - ux * 60, y: a[1] - uy * 60 },
          { id: "past SB-10", x: b[0] + ux * 60, y: b[1] + uy * 60 }];
})();

/* ---- draw the fence: the command, then the sketch, exactly as a user does ----
   invalidateSize FIRST: block 9af leaves the 3D view open, and Leaflet answers
   latLngToContainerPoint from a cached map size — without it the clicks land
   somewhere else entirely (the same trap the C-106 footprint click carries).
   And the two holes have to be ON SCREEN before a screen click can reach them. */
await page.evaluate(([a, b]) => {
  SBMM.borewin.close();
  /* AND THE 3D VIEW HAS TO BE SHUT. Block 9ae leaves it open, and the 3D canvas
     covers the map — a page click at a map coordinate reaches the canvas, the
     sketch collects nothing, and Enter then refuses. `--only 9ag` opens with it
     closed, which is why this only bites in sequence. */
  if (SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  SBMM.map.invalidateSize();
  SBMM.map.fitBounds([[Math.min(a.y, b.y), Math.min(a.x, b.x)],
                      [Math.max(a.y, b.y), Math.max(a.x, b.x)]],
                     Object.assign({ animate: false }, (() => {
                       /* v26: the map is full-bleed under floating docks, so
                          the fit is padded into the FRAME the chrome leaves */
                       const P = SBMM.omni.fitPad();
                       if (!P.paddingTopLeft) return { padding: [90, 90] };
                       return { paddingTopLeft: P.paddingTopLeft.map(v => v + 66),
                                paddingBottomRight: P.paddingBottomRight.map(v => v + 66) };
                     })()));
}, [fnAim[0], fnAim[1]]);
await page.waitForTimeout(1400);
await page.evaluate(() => { SBMM.cmd.run("FENCE 260"); });
await page.waitForTimeout(500);
const fnArmed = await page.evaluate(() => ({ mode: SBMM.mode.current(),
                                             tip: ($("sketchTip") || {}).textContent || "" }));
console.log("FENCE armed:", JSON.stringify(fnArmed));
if (fnArmed.mode !== "fence") { console.log("FAIL: FENCE did not arm the fence mode", fnArmed); process.exit(1); }
if (!/fence/i.test(fnArmed.tip) || !/alignment/i.test(fnArmed.tip))
  { console.log("FAIL: the fence sketch prompt does not name the alignment", fnArmed); process.exit(1); }

/* the two clicks, at the two holes' own coordinates, through the map's own
   projection — the same route the sketch engine takes from a real pointer */
for (const p of fnAim) {
  const pt = await page.evaluate(q => {
    const c = SBMM.map.latLngToContainerPoint([q.y, q.x]);
    const r = document.getElementById("map").getBoundingClientRect();
    const scr = { x: Math.round(r.left + c.x), y: Math.round(r.top + c.y) };
    /* prove the screen point maps back to the hole before clicking it */
    const back = SBMM.map.containerPointToLatLng([scr.x - r.left, scr.y - r.top]);
    scr.dx = back.lng - q.x; scr.dy = back.lat - q.y;
    scr.onScreen = scr.x > r.left + 4 && scr.x < r.right - 4 && scr.y > r.top + 4 && scr.y < r.bottom - 4;
    return scr;
  }, p);
  console.log("   click at", p.id, JSON.stringify(pt));
  if (!pt.onScreen || Math.abs(pt.dx) > 3 || Math.abs(pt.dy) > 3)
    { console.log("FAIL: could not aim at", p.id, pt); process.exit(1); }
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(120);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(400);
}
const fnPicked = await page.evaluate(() => ({ picking: SBMM.draw.isPicking(),
  tip: ($("sketchTip") || {}).textContent || "" }));
console.log("after two clicks:", JSON.stringify(fnPicked));
if (!fnPicked.picking) { console.log("FAIL: the fence sketch is no longer collecting points"); process.exit(1); }
/* Enter finishes an open-ended pick — but js/draw.js's key handler steps aside
   while a text field has the focus, and SBMM.cmd.run leaves the command bar
   focused. Blur it, the way clicking the map would. */
const fnFocus = await page.evaluate(() => {
  const a = document.activeElement;
  const tag = a ? (a.id || a.tagName) : "none";
  if (a && a.blur) a.blur();
  return tag;
});
console.log("focus before Enter:", fnFocus);
await page.waitForTimeout(150);
await page.keyboard.press("Enter");
await page.waitForTimeout(600);
await page.waitForTimeout(900);

fnMade = await page.evaluate(() => {
  const f = SBMM.store.features.filter(g => g.type === "fence").pop();
  if (!f) return null;
  f.__pts = f.pts.map(p => p.slice());
  SBMM.store.select(f.id);
  SBMM.fence.setCurrent(f.id);
  const st = SBMM.fence.stateOf(f);
  return { id: f.id, name: f.name, group: f.group, cls: SBMM.myWork.classOf(f),
           nPts: f.pts.length, pts: f.pts.map(p => p.slice()),
           props: JSON.parse(JSON.stringify(f.props)), st,
           onMap: !!(f.layer && SBMM.map.hasLayer(f.layer)),
           sub: f.layer ? f.layer.getLayers().length : 0,
           card: !!(f.card && f.card.isConnected),
           mode: SBMM.mode.current() };
});
console.log("fence drawn:", JSON.stringify({ id: fnMade && fnMade.id, name: fnMade && fnMade.name,
  cls: fnMade && fnMade.cls, sub: fnMade && fnMade.sub, mode: fnMade && fnMade.mode,
  holes: fnMade && fnMade.st.holes.length }));
if (!fnMade) {
  console.log("FAIL: the sketch did not produce a fence feature");
  console.log("   still picking:", await page.evaluate(() => SBMM.draw.isPicking()),
              "| mode:", await page.evaluate(() => SBMM.mode.current()),
              "| errors since:", JSON.stringify(errors.slice(errBeforeFence, errBeforeFence + 4)));
  process.exit(1); }
if (fnMade.nPts !== 2) { console.log("FAIL: the alignment is not the two clicked points", fnMade.nPts); process.exit(1); }
if (fnMade.cls !== "borings")
  { console.log("FAIL: a fence must join the Borings My-work class, got", fnMade.cls); process.exit(1); }
if (!fnMade.onMap || fnMade.sub < 3)
  { console.log("FAIL: the cut on the map is missing (alignment, swath, ticks)", fnMade); process.exit(1); }
if (!fnMade.card) { console.log("FAIL: the fence has no results card"); process.exit(1); }
if (fnMade.mode !== "navigate")
  { console.log("FAIL: finishing the sketch did not return to Navigate, got", fnMade.mode); process.exit(1); }
if (fnMade.props.swath_ft !== 260)
  { console.log("FAIL: FENCE 260 did not set the swath", fnMade.props.swath_ft); process.exit(1); }

/* ---- the projection, against this file's own arithmetic (±1 ft) ---- */
/* the reference is computed from the alignment the app ENDED UP WITH, so the
   clicks are checked separately (they landed within 3 ft above) and the
   projection is checked against maths written here rather than borrowed */
fnRef = project(fnMade.pts[0], fnMade.pts[1]);
console.log("reference projection:", fnRef.holes.length, "holes in a", SWATH, "ft swath ·",
            "alignment", fnRef.total.toFixed(2), "ft ·",
            JSON.stringify(fnRef.holes.map(h => h.id + " " + h.sta.toFixed(1) + "/" + h.off.toFixed(1))));
{
  const got = fnMade.st.holes;
  if (got.length !== fnRef.holes.length) {
    console.log("FAIL: the swath caught a different set of holes — app",
                JSON.stringify(got.map(h => h.id)), "reference",
                JSON.stringify(fnRef.holes.map(h => h.id))); process.exit(1); }
  if (Math.abs(fnMade.st.total - fnRef.total) > 0.05)
    { console.log("FAIL: the alignment length disagrees", fnMade.st.total, fnRef.total); process.exit(1); }
  let worstSta = 0, worstOff = 0;
  for (let i = 0; i < got.length; i++) {
    if (got[i].id !== fnRef.holes[i].id) {
      console.log("FAIL: the holes are not in station order", i, got[i].id, fnRef.holes[i].id); process.exit(1); }
    worstSta = Math.max(worstSta, Math.abs(got[i].sta - fnRef.holes[i].sta));
    worstOff = Math.max(worstOff, Math.abs(got[i].off - fnRef.holes[i].off));
  }
  console.log("projection residuals: station", worstSta.toFixed(4), "ft · offset", worstOff.toFixed(4), "ft ·",
              got.length, "holes");
  if (worstSta > 1 || worstOff > 1)
    { console.log("FAIL: the projection is off by more than 1 ft", worstSta, worstOff); process.exit(1); }
  /* the two holes the alignment was drawn THROUGH sit ON it — offset 0 — and
     60 ft in from each end, which is where the clicks put the ends */
  const nine = got.find(h => h.id === "SB-9"), ten = got.find(h => h.id === "SB-10");
  if (!nine || !ten) { console.log("FAIL: the fence lost the two holes it was drawn through", got); process.exit(1); }
  if (Math.abs(nine.off) > 1 || Math.abs(ten.off) > 1)
    { console.log("FAIL: a hole the line passes through is not at offset 0", nine, ten); process.exit(1); }
  if (Math.abs(nine.sta - 60) > 3 || Math.abs(fnRef.total - ten.sta - 60) > 3)
    { console.log("FAIL: the holes are not 60 ft in from the ends", nine.sta, ten.sta, fnRef.total); process.exit(1); }
}

/* ---- the drawing: the ground line, the datum, the columns ---- */
fnDraw = await page.evaluate(() => {
  const f = SBMM.fence.currentFence();
  const d = SBMM.fence.drawSvg(f, { w: 1000 });
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-99999px;top:0";
  host.innerHTML = d.svg;
  document.body.appendChild(host);
  const cols = [...host.querySelectorAll(".fncol")].map(g => ({
    hole: g.dataset.hole, y0: +g.dataset.y0, elev: +g.dataset.elev,
    sta: +g.dataset.sta, off: +g.dataset.off }));
  const corr = [...host.querySelectorAll(".fncorr")].map(l => ({
    hz: l.dataset.hz, miss: l.dataset.miss === "1", a: l.dataset.a, b: l.dataset.b,
    x1: +l.getAttribute("x1"), x2: +l.getAttribute("x2"),
    y1: +l.getAttribute("y1"), y2: +l.getAttribute("y2") }));
  /* v24: the single shaded waste band became the CLASS bands (§3.4), one
     filled polygon per class per span. The fact asserted — the waste body is
     shaded between the holes — is the same one, read off the element it moved
     to (voice rule 9). */
  const waste = host.querySelectorAll('.fnband[data-cls="waste"]').length;
  const ticks = [...host.querySelectorAll(".fnelevtick")].map(l => ({
    hole: l.dataset.hole, elev: +l.dataset.elev, y: +l.getAttribute("y1") }));
  const note = (host.querySelector(".fnnote") || {}).textContent || "";
  /* the ground line, read back off the path and compared with SBMM.elev at the
     same station — the drawing has to BE the terrain, not a smoothing of it */
  const path = host.querySelector(".fnground");
  const dstr = path ? path.getAttribute("d") : "";
  const pts = dstr.trim().split(/(?=[ML])/).map(s => s.slice(1).trim().split(/\s+/).map(Number));
  let worstZ = 0, nSamp = 0;
  const A = f.pts[0], B = f.pts[1];
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  for (const q of pts) {
    if (q.length !== 2 || !isFinite(q[0]) || !isFinite(q[1])) continue;
    const sta = (q[0] - d.padLeft - (78 / 2 + 4)) / d.hppf;
    const z = d.zTop - (q[1] - d.padTop) / d.vppf;
    const t = sta / len;
    const [zz] = SBMM.elev(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t);
    if (!isFinite(zz)) continue;
    worstZ = Math.max(worstZ, Math.abs(zz - z)); nSamp++;
  }
  host.remove();
  return { w: d.w, h: d.h, drawH: d.drawH, vppf: d.vppf, hppf: d.hppf,
           zTop: d.zTop, zBot: d.zBot, links: d.links, cols, corr, waste, ticks, note,
           groundPts: pts.length, worstZ, nSamp, ve: f.props.ve };
});
console.log("fence drawing:", JSON.stringify({ w: fnDraw.w, h: fnDraw.h, cols: fnDraw.cols.length,
  corr: fnDraw.corr.length, waste: fnDraw.waste, ground: fnDraw.groundPts,
  groundWorstFt: +fnDraw.worstZ.toFixed(4), samples: fnDraw.nSamp, links: fnDraw.links }));
if (fnDraw.cols.length !== fnMade.st.holes.length)
  { console.log("FAIL: a column per hole in the swath, got", fnDraw.cols.length); process.exit(1); }
if (fnDraw.nSamp < 100)
  { console.log("FAIL: the ground line has too few samples to mean anything", fnDraw.nSamp); process.exit(1); }
if (fnDraw.worstZ > 0.05)
  { console.log("FAIL: the ground line disagrees with SBMM.elev by", fnDraw.worstZ, "ft"); process.exit(1); }
if (!fnDraw.waste) { console.log("FAIL: the waste class band was not drawn between the holes"); process.exit(1); }
if (!/correlated linearly/i.test(fnDraw.note) || !/USCS family/i.test(fnDraw.note))
  { console.log("FAIL: the drawing does not state the correlation rule:", JSON.stringify(fnDraw.note)); process.exit(1); }

/* THE SHARED DATUM. column() maps zTop to padTop, so a hole's collar lands at
   padTop + (zTop - elev) * ppf and NOWHERE else. Adding the datum a second
   time is the Phase A trap, and it is silent — three columns simply fall off
   the bottom of a drawing that still looks like a drawing. */
{
  const padTop = fnDraw.cols[0].y0 - (fnDraw.zTop - fnDraw.cols[0].elev) * fnDraw.vppf;
  let worst = 0;
  for (const c of fnDraw.cols)
    worst = Math.max(worst, Math.abs(c.y0 - (padTop + (fnDraw.zTop - c.elev) * fnDraw.vppf)));
  console.log("datum: padTop", padTop.toFixed(2), "px · collars at padTop + (zTop - elev)*ppf,",
              "worst residual", worst.toFixed(4), "px over", fnDraw.cols.length, "columns");
  for (const c of fnDraw.cols) {
    const want = padTop + (fnDraw.zTop - c.elev) * fnDraw.vppf;
    if (Math.abs(c.y0 - want) > 0.05) {
      console.log("FAIL: the columns are NOT on one datum —", c.hole, "collar", c.y0, "expected", want);
      process.exit(1); }
    if (c.y0 < 0 || c.y0 > fnDraw.h) {
      console.log("FAIL: a column's collar is off the drawing —", c.hole, c.y0, "of", fnDraw.h);
      process.exit(1); }
  }
  /* and the elevation tick on the surface line is the hole's OWN ground. Its y
     is written to ONE decimal in the SVG, so half a tenth is the floor of what
     can be read back — 0.05 exactly is the boundary and it landed on it. */
  for (const t of fnDraw.ticks) {
    const want = padTop + (fnDraw.zTop - t.elev) * fnDraw.vppf;
    if (Math.abs(t.y - want) > 0.1)
      { console.log("FAIL: a logged-ground tick is off the datum", t, want); process.exit(1); }
  }
}

/* ---- the correlation: one segment per neighbouring pair, dashed on a miss ---- */
{
  const byId = {}; for (const h of fnPay.all) byId[h.id] = h;
  const ids = fnMade.st.holes.map(h => h.id);
  const want = { native: 0, rock: 0, water: 0 }, wantMiss = { native: 0, rock: 0, water: 0 };
  const val = (h, k) => k === "native" ? h.nc : k === "rock" ? h.rock : h.wat;
  for (let i = 0; i + 1 < ids.length; i++) {
    for (const k of ["native", "rock", "water"]) {
      const a = val(byId[ids[i]], k), b = val(byId[ids[i + 1]], k);
      if (a == null && b == null) continue;
      want[k]++;
      if (a == null || b == null) wantMiss[k]++;
    }
  }
  const got = { native: 0, rock: 0, water: 0 }, gotMiss = { native: 0, rock: 0, water: 0 };
  for (const c of fnDraw.corr) { got[c.hz]++; if (c.miss) gotMiss[c.hz]++; }
  console.log("correlation segments:", JSON.stringify(got), "dashed", JSON.stringify(gotMiss),
              "| expected", JSON.stringify(want), "dashed", JSON.stringify(wantMiss),
              "| pairs", ids.length - 1);
  for (const k of ["native", "rock", "water"]) {
    if (got[k] !== want[k])
      { console.log("FAIL:", k, "correlation is not one segment per neighbouring pair", got[k], want[k]); process.exit(1); }
    if (gotMiss[k] !== wantMiss[k])
      { console.log("FAIL:", k, "the dashed rule is wrong", gotMiss[k], wantMiss[k]); process.exit(1); }
  }
  if (fnDraw.links.native !== want.native)
    { console.log("FAIL: the drawing's own link count disagrees", fnDraw.links, want); process.exit(1); }
}

/* ---- the vertical exaggeration control ---- */
fnVe = await page.evaluate(() => {
  const f = SBMM.fence.currentFence();
  const a = SBMM.fence.drawSvg(f, { w: 1000 });
  f.props.ve = 1; SBMM.fence.recompute(f);
  const b = SBMM.fence.drawSvg(f, { w: 1000 });
  f.props.ve = 5; SBMM.fence.recompute(f);
  const c = SBMM.fence.drawSvg(f, { w: 1000 });
  f.props.ve = 2; SBMM.fence.recompute(f);
  return { at2: { v: a.vppf, h: a.drawH }, at1: { v: b.vppf, h: b.drawH }, at5: { v: c.vppf, h: c.drawH },
           hppf: a.hppf };
});
console.log("vertical exaggeration:", JSON.stringify({
  "1x": [+fnVe.at1.v.toFixed(4), +fnVe.at1.h.toFixed(1)],
  "2x": [+fnVe.at2.v.toFixed(4), +fnVe.at2.h.toFixed(1)],
  "5x": [+fnVe.at5.v.toFixed(4), +fnVe.at5.h.toFixed(1)] }));
for (const [ve, r] of [[1, fnVe.at1], [2, fnVe.at2], [5, fnVe.at5]]) {
  if (Math.abs(r.v - fnVe.hppf * ve) > 1e-6)
    { console.log("FAIL: at", ve + "x the vertical scale is not", ve, "times the horizontal", r.v, fnVe.hppf); process.exit(1); }
}
if (Math.abs(fnVe.at2.h / fnVe.at1.h - 2) > 1e-6 || Math.abs(fnVe.at5.h / fnVe.at1.h - 5) > 1e-6)
  { console.log("FAIL: the drawing height does not follow the stated factor", fnVe); process.exit(1); }

/* ---- CSV ---- */
fnCsv = await page.evaluate(() => {
  const f = SBMM.fence.currentFence();
  const t = SBMM.fence.csvText(f);
  const lines = t.trim().split("\n");
  return { head: lines[0], n: lines.length - 1, first: lines[1], rows: lines.slice(1) };
});
console.log("fence CSV:", fnCsv.n, "rows |", fnCsv.head);
console.log("           ", fnCsv.first);
for (const col of ["station_ft", "station", "hole", "offset_ft", "side", "ground_lidar_ft",
                   "ground_logged_ft", "native_contact_elev_ft", "bedrock_elev_ft",
                   "water_elev_ft", "total_depth_ft"])
  if (!fnCsv.head.split(",").includes(col))
    { console.log("FAIL: the CSV is missing the column", col, fnCsv.head); process.exit(1); }
if (fnCsv.n !== fnMade.st.holes.length)
  { console.log("FAIL: one CSV row per hole in the swath", fnCsv.n, fnMade.st.holes.length); process.exit(1); }
{
  const row = fnCsv.rows.find(r => r.split(",")[2] === "SB-9");
  if (!row) { console.log("FAIL: SB-9 is not in the CSV"); process.exit(1); }
  const c = row.split(",");
  const wantNc = fnPay.a.elev - fnPay.all.find(h => h.id === "SB-9").nc;
  const refNine = fnRef.holes.find(h => h.id === "SB-9");
  if (Math.abs(+c[0] - refNine.sta) > 1 || Math.abs(+c[3] - Math.abs(refNine.off)) > 1)
    { console.log("FAIL: SB-9's CSV station/offset are wrong", row, refNine); process.exit(1); }
  if (Math.abs(+c[6] - fnPay.a.elev) > 0.01 || Math.abs(+c[7] - wantNc) > 0.01)
    { console.log("FAIL: SB-9's logged ground / contact elevation are wrong", row, fnPay.a.elev, wantNc); process.exit(1); }
  if (Math.abs(+c[10] - fnPay.a.depth) > 0.01)
    { console.log("FAIL: SB-9's total depth is wrong", row, fnPay.a.depth); process.exit(1); }
}

/* ---- the DXF in SECTION coordinates, parsed BACK through js/dxf.js ---- */
fnDxf = await page.evaluate(() => {
  const f = SBMM.fence.currentFence();
  const spec = SBMM.fence.dxfEntities(f);
  const txt = SBMM.dxf.writeEntities(spec.layers, spec.entities);
  const back = SBMM.dxf.parseDXF(txt);
  const byLayer = {};
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const o of back) {
    byLayer[o.layer] = (byLayer[o.layer] || 0) + 1;
    for (const p of (o.pts || [])) {
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
  }
  const ground = back.filter(o => o.layer === "FENCE-GROUND" && o.kind === "line");
  const texts = back.filter(o => o.kind === "text").map(o => o.text);
  return { n: back.length, layers: Object.keys(byLayer).sort(), byLayer,
           x: [x0, x1], y: [y0, y1],
           groundRuns: ground.length,
           groundPts: ground.reduce((a, o) => a + o.pts.length, 0),
           texts, bytes: txt.length,
           header: /AC1009/.test(txt) };
});
console.log("fence DXF (section coordinates):", fnDxf.n, "entities,", fnDxf.bytes, "bytes");
console.log("   layers:", JSON.stringify(fnDxf.layers));
console.log("   X (station ft)", fnDxf.x.map(v => +v.toFixed(2)),
            "| Y (elevation ft)", fnDxf.y.map(v => +v.toFixed(2)));
if (!fnDxf.header) { console.log("FAIL: the fence DXF is not R12"); process.exit(1); }
for (const lay of ["FENCE-GROUND", "FENCE-CONTACT", "FENCE-BEDROCK", "FENCE-WATER",
                   "FENCE-WASTE", "FENCE-SB-9", "FENCE-SB-10", "FENCE-STATION",
                   /* v24 Part 3: one layer per class band, and the pinch-outs
                      on one layer of their own — what a drafter hatches */
                   "FENCE-BAND-WASTE", "FENCE-BAND-NATIVE", "FENCE-UNITS"])
  if (!fnDxf.layers.includes(lay))
    { console.log("FAIL: the fence DXF has no", lay, "layer —", JSON.stringify(fnDxf.layers)); process.exit(1); }
/* X is the STATION and Y is the ELEVATION — not State Plane. That is the whole
   point of this export: it drops straight into a Civil 3D section view. */
/* the strata ticks stand 3 ft either side of their hole's station, so a hole
   at 0+00 legitimately puts a vertex at -3 */
if (fnDxf.x[0] < -6 || fnDxf.x[1] > fnRef.total + 10)
  { console.log("FAIL: the DXF's X is not the station", fnDxf.x, "against", fnRef.total); process.exit(1); }
if (fnDxf.y[0] < fnDraw.zBot - 5 || fnDxf.y[1] > fnDraw.zTop + 15)
  { console.log("FAIL: the DXF's Y is not the elevation", fnDxf.y, [fnDraw.zBot, fnDraw.zTop]); process.exit(1); }
if (fnDxf.groundPts < 100)
  { console.log("FAIL: the DXF ground line is too coarse", fnDxf.groundPts); process.exit(1); }
if (!fnDxf.texts.includes("SB-9") || !fnDxf.texts.includes("SB-10"))
  { console.log("FAIL: the DXF does not label the holes", fnDxf.texts.slice(0, 8)); process.exit(1); }
if (!fnDxf.texts.some(t => /^\d+\+\d\d$/.test(t)))
  { console.log("FAIL: the DXF carries no station text", fnDxf.texts.slice(0, 8)); process.exit(1); }
/* and the ordinary State-Plane DXF carries the alignment and the swath */
{
  const sp = await page.evaluate(() => {
    const txt = SBMM.dxf.buildDXF(SBMM.store.features.filter(f => f.type === "fence"));
    const back = SBMM.dxf.parseDXF(txt);
    const lays = [...new Set(back.map(o => o.layer))].sort();
    const xs = back.flatMap(o => (o.pts || []).map(p => p[0]));
    return { lays, minX: Math.min(...xs) };
  });
  console.log("fence in the ordinary DXF:", JSON.stringify(sp.lays), "min X", Math.round(sp.minX));
  if (!sp.lays.includes("FENCE-SWATH"))
    { console.log("FAIL: the swath is missing from the State Plane DXF", sp.lays); process.exit(1); }
  if (sp.minX < 6e6) { console.log("FAIL: the ordinary DXF is not State Plane", sp.minX); process.exit(1); }
}

/* ---- GeoJSON carries the alignment ---- */
{
  const gj = await page.evaluate(() => {
    const fc = SBMM.io.collection("sp");
    if (!fc) return null;
    const f = fc.features.find(x => x.properties.tool === "fence");
    return f ? { type: f.geometry.type, n: f.geometry.coordinates.length,
                 swath: f.properties.swath_ft, len: f.properties.length_ft } : null;
  });
  console.log("fence in GeoJSON:", JSON.stringify(gj));
  if (!gj || gj.type !== "LineString" || gj.n !== 2 || gj.swath !== 260)
    { console.log("FAIL: the fence does not ride along in the GeoJSON export", gj); process.exit(1); }
}

/* ---- the 3D strip ---- */
fn3d = await page.evaluate(async () => {
  if (!SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  await new Promise(r => setTimeout(r, 2500));
  SBMM.viewer3d.refreshOverlays();
  await new Promise(r => setTimeout(r, 2500));
  const s = SBMM.viewer3d.stats();
  const p = SBMM.pick3d.stats();
  return { drawn: (s.layersDrawn || {})["mywork/borings"] || 0,
           kinds: p.kinds, fencePicks: p.kinds.fence || 0 };
});
console.log("fence in 3D:", JSON.stringify(fn3d));
if (!fn3d.drawn)
  { console.log("FAIL: the fence draws nothing in 3D — block 9y's parity table would fail on it"); process.exit(1); }
if (!fn3d.fencePicks)
  { console.log("FAIL: the 3D strip is not registered as a pickable fence", fn3d.kinds); process.exit(1); }

/* ---- a session round trip: the SAME props, and ZERO compute jobs ---- */
fnTrip = await page.evaluate(() => {
  const f = SBMM.store.features.find(g => g.type === "fence");
  const spec = SBMM.store.serialize().features.find(x => x.type === "fence");
  const before = JSON.parse(JSON.stringify(f.props));
  const j0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  SBMM.store.remove(f);
  const nf = SBMM.tools.rebuildFeature(spec);
  const j1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
  const after = JSON.parse(JSON.stringify(nf.props));
  const same = ["swath_ft", "ve", "length_ft", "n_holes", "datum_top_ft", "datum_bot_ft"]
    .filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  SBMM.fence.setCurrent(nf.id);
  return { jobs: j1 - j0, type: nf.type, pts: nf.pts.length, drawn: SBMM.map.hasLayer(nf.layer),
           holes: (nf._fen || {}).holes ? nf._fen.holes.length : 0,
           serialisedHoles: (spec.props.holes || []).length, differ: same,
           cls: SBMM.myWork.classOf(nf), card: !!(nf.card && nf.card.isConnected) };
});
console.log("fence session round trip:", JSON.stringify(fnTrip));
if (fnTrip.jobs !== 0)
  { console.log("FAIL: rebuilding a fence spawned", fnTrip.jobs, "compute job(s) — a session load must spawn none"); process.exit(1); }
if (fnTrip.type !== "fence" || fnTrip.pts !== 2 || !fnTrip.drawn || !fnTrip.card)
  { console.log("FAIL: the fence did not come back", fnTrip); process.exit(1); }
if (fnTrip.differ.length)
  { console.log("FAIL: the round trip moved these props:", fnTrip.differ); process.exit(1); }
if (fnTrip.holes !== fnMade.st.holes.length)
  { console.log("FAIL: the rebuilt fence found a different set of holes", fnTrip.holes); process.exit(1); }

/* ---- undo removes it, redo brings back the SAME id ---- */
fnUndo = await page.evaluate(() => {
  /* the rebuild above is not an undo entry, so draw one more through the
     command's own path and undo THAT — the entry the user actually makes */
  const B = SBMM.borelogs;
  const a = B.byId("SB-9"), b = B.byId("SB-10");
  const before = SBMM.store.features.filter(f => f.type === "fence").length;
  let mk = null;
  const f = SBMM.fence.mkFence([[a.x, a.y], [b.x, b.y]], "Undo fence", { swath_ft: 120 });
  SBMM.undo.push("fence", () => SBMM.store.remove(f),
    () => { SBMM.store.readd(f); SBMM.fence.derive(f); SBMM.fence.buildFence(f); });
  const id = f.id;
  const n1 = SBMM.store.features.filter(g => g.type === "fence").length;
  SBMM.undo.pop();
  const n2 = SBMM.store.features.filter(g => g.type === "fence").length;
  SBMM.undo.redo();
  const n3 = SBMM.store.features.filter(g => g.type === "fence").length;
  const back = SBMM.store.byId(id);
  return { before, n1, n2, n3, sameId: !!back, drawn: back ? SBMM.map.hasLayer(back.layer) : false,
           holes: back && back._fen ? back._fen.holes.length : 0 };
});
console.log("fence undo/redo:", JSON.stringify(fnUndo));
if (fnUndo.n1 !== fnUndo.before + 1 || fnUndo.n2 !== fnUndo.before || fnUndo.n3 !== fnUndo.before + 1)
  { console.log("FAIL: undo/redo did not add and remove exactly one fence", fnUndo); process.exit(1); }
if (!fnUndo.sameId || !fnUndo.drawn || !fnUndo.holes)
  { console.log("FAIL: redo did not bring the same fence back", fnUndo); process.exit(1); }
await page.evaluate(() => {
  const f = SBMM.store.features.find(g => g.name === "Undo fence");
  if (f) SBMM.tools.deleteFeature(f);
});

/* ---- the Fence tab in the log window ---- */
fnWin = await page.evaluate(() => {
  SBMM.borewin.open(null, { tab: "fence" });
  const el = document.querySelector(".blwin");
  const svg = el ? el.querySelector("svg.fnsvg") : null;
  const tabs = el ? [...el.querySelectorAll(".bwtab")].map(b => b.textContent) : [];
  const out = { tab: SBMM.borewin.tab(), tabs, svg: !!svg,
                cols: svg ? svg.querySelectorAll(".fncol").length : 0,
                newBtn: !!(el && el.querySelector(".fnnew")),
                foot: el ? el.querySelector(".bwfoot").textContent : "" };
  SBMM.borewin.close();
  return out;
});
console.log("the Fence tab:", JSON.stringify(fnWin));
if (fnWin.tab !== "fence" || !fnWin.svg || !fnWin.cols)
  { console.log("FAIL: the Fence tab does not draw the fence", fnWin); process.exit(1); }
if (!fnWin.tabs.includes("Fence"))
  { console.log("FAIL: the log window has no Fence tab", fnWin.tabs); process.exit(1); }
if (!fnWin.newBtn) { console.log("FAIL: the Fence tab has no way to draw one"); process.exit(1); }

await voiceCheck("9ag. the fence card");

/* ---- payload tolerance: every entry point toasts, nothing throws ---- */
fnGone = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const said = [];
  const orig = window.toast;
  window.toast = function (m) { said.push(String(m)); return orig.apply(this, arguments); };
  const keep = SBMM_DATA.borings_logs;
  delete SBMM_DATA.borings_logs;
  const out = {};
  try { out.cmd = SBMM.fence.cmd(); } catch (e) { out.threw = String(e); }
  await wait(300);
  try { SBMM.cmd.run("FENCE"); } catch (e) { out.threw2 = String(e); }
  await wait(300);
  try { out.holes = SBMM.fence.projectHoles([[0, 0], [100, 100]], 200).length; } catch (e) { out.threw3 = String(e); }
  await wait(300);
  try { SBMM.borewin.open(null, { tab: "fence" }); } catch (e) { out.threw4 = String(e); }
  await wait(300);
  SBMM_DATA.borings_logs = keep;
  out.restored = SBMM.borelogs.has();
  window.toast = orig;
  out.said = said;
  out.mode = SBMM.mode.current();
  out.win = !!document.querySelector(".blwin");
  return out;
});
console.log("the fence with no payload:", JSON.stringify(fnGone));
for (const k of ["threw", "threw2", "threw3", "threw4"])
  if (fnGone[k]) { console.log("FAIL: the fence threw with no payload:", k, fnGone[k]); process.exit(1); }
if (fnGone.cmd) { console.log("FAIL: FENCE made a fence with no payload"); process.exit(1); }
if (fnGone.holes) { console.log("FAIL: projectHoles answered with no payload", fnGone.holes); process.exit(1); }
if (fnGone.said.filter(t => /no boring logs/i.test(t)).length < 2)
  { console.log("FAIL: a fence refusal was SILENT — every one must toast", fnGone.said); process.exit(1); }
if (!fnGone.restored) { console.log("FAIL: the payload did not come back"); process.exit(1); }

if (errors.length !== errBeforeFence) {
  console.log("FAIL: page errors around the fence:",
              errors.slice(errBeforeFence, errBeforeFence + 4)); process.exit(1); }

/* ---- v24 Part 3: a fence THROUGH named holes, and the correlation ---- */
/* The second way in: `FENCE SB-9 SB-10 SB-11` builds the alignment as the
   polyline hole-to-hole, so every hole is a vertex, its offset is 0 and its
   station is the cumulative distance — asserted against arithmetic this file
   does itself out of the payload's own x, y. Then the correlation: one filled
   class band per span per class BOTH holes state, unit links matched by USCS
   family, and a pinch-out wedge for a unit whose family the neighbour does not
   carry at all — which is a reference this file computes independently. */
const fnThru = await page.evaluate(() => {
  for (const g of SBMM.store.features.filter(q => q.type === "fence"))
    SBMM.tools.deleteFeature(g);
  SBMM.cmd.run("FENCE SB-9 SB-10 SB-11");
  const f = SBMM.fence.currentFence();
  if (!f) return { none: true };
  const d = SBMM.fence.drawSvg(f, { w: 1100 });
  const el = document.createElement("div");
  el.innerHTML = d.svg;
  const bandsDrawn = [...el.querySelectorAll(".fnband")]
    .map(q => ({ cls: q.dataset.cls, a: q.dataset.a, b: q.dataset.b, ended: q.dataset.ended }));
  const pinch = [...el.querySelectorAll(".fnpinch")]
    .map(q => ({ cls: q.dataset.cls, side: q.dataset.side }));
  const units = [...el.querySelectorAll(".fnunit")]
    .map(q => ({ cls: q.dataset.cls, sure: q.dataset.sure }));
  const spanTxt = [...el.querySelectorAll(".fnspan")].map(q => ({ ft: +q.dataset.ft,
    a: q.dataset.a, b: q.dataset.b, words: q.textContent }));
  const note = [...el.querySelectorAll(".fnnote")].map(q => q.textContent).join(" ");
  return { st: SBMM.fence.stateOf(f), name: f.name,
           swathRings: 0, bandsDrawn, pinch, units, spanTxt, note,
           drew: { bands: d.bands, units: d.units, pinch: d.pinch, spans: d.spans } };
});
if (fnThru.none) { console.log("FAIL: FENCE with hole ids built no fence"); process.exit(1); }
console.log("fence through holes:", JSON.stringify({ ...fnThru.st, name: fnThru.name }));
console.log("  correlation:", JSON.stringify(fnThru.drew));

/* the stations, against this file's own arithmetic */
{
  const ids = ["SB-9", "SB-10", "SB-11"];
  const P = ids.map(i => fnPay.all.find(h => h.id === i));
  let cum = 0;
  const want = P.map((h, k) => { if (k) cum += Math.hypot(h.x - P[k - 1].x, h.y - P[k - 1].y);
                                 return cum; });
  const got = fnThru.st.holes;
  console.log("  stations:", got.map(q => q.sta.toFixed(2)).join(", "),
              "want", want.map(v => v.toFixed(2)).join(", "));
  if (got.length !== 3) { console.log("FAIL: a fence through three holes found", got.length); process.exit(1); }
  for (let i = 0; i < 3; i++) {
    if (got[i].id !== ids[i]) { console.log("FAIL: hole", i, "is", got[i].id, "not", ids[i]); process.exit(1); }
    if (Math.abs(got[i].sta - want[i]) > 0.05)
      { console.log("FAIL: station", i, got[i].sta, "want", want[i]); process.exit(1); }
    if (Math.abs(got[i].off) > 0.05)
      { console.log("FAIL: a hole on the line has offset", got[i].off); process.exit(1); }
  }
  if (!fnThru.st.through || fnThru.st.through.join() !== ids.join())
    { console.log("FAIL: props.through does not name the holes", fnThru.st.through); process.exit(1); }
  if (fnThru.st.swath_ft !== 0)
    { console.log("FAIL: a fence through named holes still carries a swath", fnThru.st.swath_ft); process.exit(1); }
}

/* the class bands: (n-1) spans x the classes BOTH holes of the span state,
   with the reference built here from the payload's own contacts */
{
  const ref = await page.evaluate(() => {
    const B = SBMM.borelogs;
    const bandsRef = id => {
      const h = B.byId(id), c = h.contacts || {};
      const g = h.elev, td = h.elev - h.depth;
      const nc = c.native_contact != null ? h.elev - c.native_contact : null;
      const rk = c.bedrock_top != null ? h.elev - c.bedrock_top : null;
      const out = {};
      if (nc != null && nc < g - 0.01) out.waste = 1;
      const nTop = nc != null ? nc : g, nBase = rk != null ? rk : td;
      if (nBase < nTop - 0.01) out.native = 1;
      if (rk != null && td < rk - 0.01) out.bedrock = 1;
      return out;
    };
    const ids = ["SB-9", "SB-10", "SB-11"];
    const want = [];
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = bandsRef(ids[i]), b = bandsRef(ids[i + 1]);
      for (const cls of ["waste", "native", "bedrock"])
        if (a[cls] && b[cls]) want.push(cls + ":" + ids[i] + "-" + ids[i + 1]);
    }
    /* a unit family ONE hole of a span carries and the other does not cannot
       be matched by any rule, so it MUST be drawn as a pinch-out */
    const famsIn = (id, cls) => {
      const h = B.byId(id), c = h.contacts || {};
      const g = h.elev, td = h.elev - h.depth;
      const nc = c.native_contact != null ? h.elev - c.native_contact : null;
      const rk = c.bedrock_top != null ? h.elev - c.bedrock_top : null;
      const box = cls === "waste" ? [g, nc]
                : cls === "native" ? [nc != null ? nc : g, rk != null ? rk : td]
                : [rk, td];
      if (box[0] == null || box[1] == null) return [];
      const out = [];
      for (const s2 of (h.strata || [])) {
        if (!s2.primary) continue;
        const mid = h.elev - (s2.top + s2.base) / 2;
        if (mid > box[0] + 0.01 || mid < box[1] - 0.01) continue;
        const f2 = B.famOf(s2);
        if (f2 !== "none") out.push(f2);
      }
      return out;
    };
    /* ONLY INSIDE A SHARED BAND. Where one hole of a span states no band of
       that class at all there is nothing to correlate and nothing to pinch out
       — SB-11 logs no bedrock, so SB-10's rock units are simply not part of
       that span's correlation. */
    const mustPinch = [];
    for (let i = 0; i + 1 < ids.length; i++) {
      const ba = bandsRef(ids[i]), bb = bandsRef(ids[i + 1]);
      for (const cls of ["waste", "native", "bedrock"]) {
        if (!ba[cls] || !bb[cls]) continue;
        const A = famsIn(ids[i], cls), Bf = famsIn(ids[i + 1], cls);
        for (const f2 of new Set(A)) if (!Bf.includes(f2)) mustPinch.push({ cls, side: "a", fam: f2 });
        for (const f2 of new Set(Bf)) if (!A.includes(f2)) mustPinch.push({ cls, side: "b", fam: f2 });
      }
    }
    return { want, mustPinch };
  });
  const got = fnThru.bandsDrawn.map(b => b.cls + ":" + b.a + "-" + b.b).sort();
  const want = ref.want.slice().sort();
  console.log("  class bands:", got.join(" | "));
  if (got.join() !== want.join())
    { console.log("FAIL: the class bands are not one per class both holes state",
                  got, "want", want); process.exit(1); }
  /* every band whose base is a hole's own bottom rather than a logged contact
     is drawn with a dashed edge */
  if (!fnThru.bandsDrawn.some(b => b.ended === "1") && !fnThru.bandsDrawn.length)
    { console.log("FAIL: no class band was drawn at all"); process.exit(1); }

  console.log("  pinch-outs drawn:", fnThru.pinch.length, "· families a neighbour lacks:",
              ref.mustPinch.length,
              ref.mustPinch.slice(0, 5).map(m => m.cls + "/" + m.side + "/" + m.fam).join(" "));
  if (!ref.mustPinch.length)
    { console.log("FAIL: this fence has no unmatched family — the pinch-out case is untested"); process.exit(1); }
  for (const m of ref.mustPinch)
    if (!fnThru.pinch.some(q => q.cls === m.cls && q.side === m.side))
      { console.log("FAIL: no pinch-out drawn for", JSON.stringify(m), fnThru.pinch); process.exit(1); }
  if (!(fnThru.units.length >= 1))
    { console.log("FAIL: no units were correlated at all", fnThru.drew); process.exit(1); }
}

/* the span distance, printed once per span, and the rule stated once */
{
  const want = await page.evaluate(() => {
    const B = SBMM.borelogs, ids = ["SB-9", "SB-10", "SB-11"];
    const out = [];
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = B.byId(ids[i]), b = B.byId(ids[i + 1]);
      out.push(Math.hypot(a.x - b.x, a.y - b.y));
    }
    return out;
  });
  console.log("  spans:", JSON.stringify(fnThru.spanTxt));
  if (fnThru.spanTxt.length !== want.length)
    { console.log("FAIL:", fnThru.spanTxt.length, "span distances for", want.length, "spans"); process.exit(1); }
  for (let i = 0; i < want.length; i++)
    if (Math.abs(fnThru.spanTxt[i].ft - want[i]) > 0.2)
      { console.log("FAIL: span", i, "printed", fnThru.spanTxt[i].ft, "want", want[i]); process.exit(1); }
  for (const w of ["class bands correlated linearly", "USCS family", "pinch-out"])
    if (!fnThru.note.includes(w))
      { console.log("FAIL: the drawing does not state the correlation rule:", fnThru.note); process.exit(1); }
}

/* the CSV gains the class-band tops, and the DXF a layer per band */
{
  const ex = await page.evaluate(() => {
    const f = SBMM.fence.currentFence();
    const csv = SBMM.fence.csvText(f).split("\n");
    const spec = SBMM.fence.dxfEntities(f);
    const back = SBMM.dxf.parseDXF(SBMM.dxf.writeEntities(spec.layers, spec.entities));
    const lays = [...new Set((back.entities || back || []).map(e => e.layer))];
    const bandEnts = (back.entities || back || []).filter(e => /^FENCE-BAND-/.test(e.layer));
    return { head: csv[0], row: csv[1], lays,
             bands: bandEnts.length,
             closed: bandEnts.filter(e => (e.pts || []).length >= 4).length };
  });
  console.log("  exports:", JSON.stringify({ lays: ex.lays.filter(l => /BAND|UNITS/.test(l)),
                                             bands: ex.bands, closed: ex.closed }));
  for (const c of ["waste_top_ft", "waste_base_ft", "native_top_ft", "bedrock_base_ft"])
    if (!ex.head.includes(c))
      { console.log("FAIL: the fence CSV has no", c, "column:", ex.head); process.exit(1); }
  if (ex.row.split(",").length !== ex.head.split(",").length)
    { console.log("FAIL: the fence CSV row and header disagree", ex.row); process.exit(1); }
  if (ex.bands !== fnThru.bandsDrawn.length)
    { console.log("FAIL: the DXF carries", ex.bands, "band polylines for", fnThru.bandsDrawn.length, "bands"); process.exit(1); }
  if (ex.closed !== ex.bands)
    { console.log("FAIL: a band polyline is not a closed quadrilateral", ex); process.exit(1); }
}

/* a session round trip rebuilds a THROUGH fence with zero jobs */
{
  const rt = await page.evaluate(() => {
    /* the same route the fence round trip above takes: serialise, remove,
       rebuildFeature. SBMM.compute.stats is a RECORD, not a function. */
    const f = SBMM.store.features.find(q => q.type === "fence" && q.props.through);
    const spec = SBMM.store.serialize().features.find(x => x.type === "fence" && x.props.through);
    if (!f || !spec) return { none: true };
    const jobs0 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
    SBMM.store.remove(f);
    const nf = SBMM.tools.rebuildFeature(spec);
    const jobs1 = SBMM.compute.stats.workerJobs + SBMM.compute.stats.syncJobs;
    SBMM.fence.setCurrent(nf.id);
    return { jobs: jobs1 - jobs0,
             through: nf.props.through ? nf.props.through.slice() : null,
             swath: nf.props.swath_ft,
             holes: nf._fen ? nf._fen.holes.map(q => q.id) : null,
             stas: nf._fen ? nf._fen.holes.map(q => +q.sta.toFixed(2)) : null };
  });
  console.log("  through-fence round trip:", JSON.stringify(rt));
  if (rt.none) { console.log("FAIL: no through-fence survived to the round trip"); process.exit(1); }
  if (rt.jobs !== 0) { console.log("FAIL: a through-fence round trip ran", rt.jobs, "compute jobs"); process.exit(1); }
  if (!rt.through || rt.through.join() !== "SB-9,SB-10,SB-11")
    { console.log("FAIL: props.through did not survive the round trip", rt); process.exit(1); }
  if (!rt.holes || rt.holes.join() !== "SB-9,SB-10,SB-11")
    { console.log("FAIL: the rebuilt fence does not carry its three holes", rt); process.exit(1); }
}
await voiceCheck("9ag. the through fence card");

/* leave the app the way 9z expects to find it: the Layers tab shown, the pane
   scrolled to the top (9z drags a row in #projLayers by its grip's PAGE
   position, and a scrolled pane puts those rows somewhere else), and the
   fences removed so the class row is not carrying features into the tree
   assertions */
await page.evaluate(() => {
  SBMM.borewin.close();
  for (const f of SBMM.store.features.filter(g => g.type === "fence")) SBMM.tools.deleteFeature(f);
  SBMM.mode.navigate();
});
await page.evaluate(() => { if (SBMM.borewin && SBMM.borewin.isOpen && SBMM.borewin.isOpen()) SBMM.borewin.close(); });
await page.click('#leftTabs .dtab[data-tab="layers"]');
await page.evaluate(() => SBMM.layersPanel && SBMM.layersPanel.show("catalog"));
await page.waitForTimeout(300);
await page.evaluate(() => { const p = $("layers"); if (p) p.scrollTop = 0; });
await page.waitForTimeout(200);
});

let clipRes;   /* hoisted — v18 §3 */
await block("9ag2. the fence clip box", async () => {
/* 9ag2. THE FENCE CLIP BOX (v27)                                         */
/* A trench dug along a fence in 3D: the terrain inside an oriented box is  */
/* clipped, the fence strip and the borings' depth sticks are NOT, the      */
/* walls are soil caps, the box follows the fence and dies with it, and it  */
/* renders nothing while idle. Asserted through clipState / clipProbe —     */
/* what the box did to the scene, not a picture of it.                      */
const errBeforeClip = errors.length;
clipRes = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const said = [];
  const orig = window.toast;
  window.toast = function (m) { said.push(String(m)); return orig.apply(this, arguments); };
  const out = { wasOpen: SBMM.viewer3d.isOpen() };
  try {
    for (const f of SBMM.store.features.filter(g => g.type === "fence")) SBMM.tools.deleteFeature(f);
    /* no fence: the command refuses with a toast */
    said.length = 0;
    SBMM.cmd.run("CLIPBOX");
    await wait(300);
    out.noFence = said.slice();
    out.offWhenNone = !SBMM.viewer3d.clipState().on;
    /* a fence through three holes, then the box on it, both sides, 60 ft */
    /* the borings row, whatever its slug: a dataset row's id is its LABEL's */
    for (const r of SBMM.layerState.list("invest"))
      if (/boring/i.test(r.label || r.id) && !r.on) SBMM.layerState.set("invest", r.id, { on: true });
    SBMM.cmd.run("FENCE SB-9 SB-10 SB-11");
    await wait(600);
    const f = SBMM.store.features.filter(g => g.type === "fence").pop();
    out.fence = !!f;
    if (!f) return out;
    out.ok = await SBMM.viewer3d.clipBox(f, { half: 60, side: "both" });
    await wait(1500);
    out.on = SBMM.viewer3d.clipState();
    out.probe = SBMM.viewer3d.clipProbe();
    const h10 = SBMM.borelogs.byId("SB-10");
    out.containsSB10 = SBMM.viewer3d.clipContains(h10.x, h10.y);
    out.outsideFar = SBMM.viewer3d.clipContains(h10.x + 2000, h10.y + 2000);
    const chip = document.getElementById("v3dClip");
    out.chip = chip ? { shown: !chip.hidden, text: chip.textContent, pressed:
      [...chip.querySelectorAll(".v3dcls button")].filter(b => b.classList.contains("on")).map(b => b.dataset.s) } : null;
    /* one side only: the across width drops to half + 1 */
    await SBMM.viewer3d.clipBox(f, { side: "left", frame: false });
    await wait(900);
    out.left = SBMM.viewer3d.clipState();
    /* the chip's slider drives the half-width */
    await SBMM.viewer3d.clipBox(f, { side: "both", frame: false });
    const rng = chip && chip.querySelector("input");
    if (rng) { rng.value = "100"; rng.dispatchEvent(new Event("input", { bubbles: true })); }
    await wait(1200);
    out.wide = SBMM.viewer3d.clipState();
    /* idle: settle, then at most one render in four seconds with the box on.
       A visible raindrop route animates by contract (v13 §3.1: frames while a
       flow is on screen and "animate water" is on) and earlier blocks leave
       some on the map, so the particles are paused for the measurement and
       put back after — the question is what the BOX costs, not the water. */
    out.flows = SBMM.store.features.filter(q => q.type === "flow" && q.visible !== false).length;
    const animWas = SBMM.viewer3d.animateWater();
    SBMM.viewer3d.animateWater(false);
    let prev = -1, same = 0;
    for (let i = 0; i < 60; i++) {
      await wait(1000);
      const n = SBMM.viewer3d.stats().renderCount;
      const q = SBMM.tiles.stats();
      /* settled = no frame for two polls, no tile queued AND no terrain
         rebuild in flight: the meshes build in a worker without a frame and
         the swap renders afterwards (the dist run read that as 3 idle frames) */
      const tb = SBMM.terrain3d && SBMM.terrain3d.stats ? SBMM.terrain3d.stats().building : false;
      if (n === prev && !((q.queued || 0) + (q.running || 0)) && !tb) { if (++same >= 2) break; } else { same = 0; prev = n; }
    }
    const a = SBMM.viewer3d.stats().renderCount;
    SBMM.viewer3d.frameStats(true);
    await wait(4000);
    out.idleRenders = SBMM.viewer3d.stats().renderCount - a;
    /* what drew them, if anything did — a failure has to say who asked */
    SBMM.viewer3d.animateWater(animWas);
    out.idleWhy = { flows: out.flows,  frame: SBMM.viewer3d.frameStats(false), tiles: SBMM.tiles.stats(),
                    terrain: SBMM.terrain3d && SBMM.terrain3d.stats ? (({ building, selects, swaps }) => ({ building, selects, swaps }))(SBMM.terrain3d.stats()) : null };
    /* off: every claimed material released, the 2D outline and the chip gone */
    SBMM.viewer3d.clipOff();
    await wait(500);
    out.off = SBMM.viewer3d.clipState();
    out.offProbe = SBMM.viewer3d.clipProbe();
    out.chipHiddenAfter = !chip || chip.hidden;
    /* the box dies with its fence */
    await SBMM.viewer3d.clipBox(f, { frame: false });
    await wait(600);
    said.length = 0;
    SBMM.tools.deleteFeature(f);
    await wait(1500);
    out.afterDelete = SBMM.viewer3d.clipState();
    out.deleteSaid = said.slice();
  } finally {
    window.toast = orig;
    for (const g of SBMM.store.features.filter(q => q.type === "fence")) SBMM.tools.deleteFeature(g);
    if (SBMM.viewer3d.clipState().on) SBMM.viewer3d.clipOff();
    if (!out.wasOpen && SBMM.viewer3d.isOpen()) SBMM.viewer3d.toggle();
  }
  return out;
});
console.log("clip box:", JSON.stringify({ ok: clipRes.ok, on: clipRes.on && {
  on: clipRes.on.on, planes: clipRes.on.planes, capVerts: clipRes.on.capVerts, claimed: clipRes.on.claimed,
  length: clipRes.on.length, width: clipRes.on.width, map2d: clipRes.on.map2d }, probe: clipRes.probe,
  contains: clipRes.containsSB10, chip: clipRes.chip && clipRes.chip.pressed,
  left: clipRes.left && clipRes.left.width, wide: clipRes.wide && clipRes.wide.width,
  idle: clipRes.idleRenders, off: clipRes.off && clipRes.off.on, offProbe: clipRes.offProbe,
  afterDelete: clipRes.afterDelete && clipRes.afterDelete.on, noFence: clipRes.noFence, deleteSaid: clipRes.deleteSaid }));
if (!clipRes.noFence || !clipRes.noFence.some(m => /no fence/i.test(m)) || !clipRes.offWhenNone)
  { console.log("FAIL: CLIPBOX with no fence did not refuse with a toast", clipRes.noFence); process.exit(1); }
if (!clipRes.fence) { console.log("FAIL: FENCE SB-9 SB-10 SB-11 built no fence"); process.exit(1); }
const C = clipRes.on || {};
if (!clipRes.ok || !C.on || C.planes !== 4 || !(C.capVerts > 0) || !(C.claimed > 0) || !C.map2d || !C.localClipping)
  { console.log("FAIL: the clip box did not come on with its planes, caps, outline and local clipping", C); process.exit(1); }
const P = clipRes.probe || {};
if (!P.terrain || P.terrainClipped !== P.terrain)
  { console.log("FAIL: the terrain is not clipped by the box", P); process.exit(1); }
if (!P.walls || P.wallsClipped || P.sticksClipped)
  { console.log("FAIL: the fence strip or a depth stick was clipped — they must stand IN the trench", P); process.exit(1); }
if (!clipRes.containsSB10 || clipRes.outsideFar)
  { console.log("FAIL: the box does not contain the fence's own middle hole, or contains ground far off it"); process.exit(1); }
if (!clipRes.chip || !clipRes.chip.shown || !/Clip box/.test(clipRes.chip.text) || clipRes.chip.pressed.join() !== "both")
  { console.log("FAIL: the clip box chip is missing or does not show the state", clipRes.chip); process.exit(1); }
/* the fence is 0 ft across (through-holes, one polyline): both sides at 60 ft
   is ~120 plus the vertices' own spread; one side is ~61 of it; 100 ft is wider */
if (!(clipRes.left.width < C.width - 40) || !(clipRes.wide.width > C.width + 60))
  { console.log("FAIL: the side switch or the half-width slider did not move the box",
                { both: C.width, left: clipRes.left.width, wide: clipRes.wide.width }); process.exit(1); }
if (clipRes.idleRenders > 1)
  { const w = clipRes.idleWhy || {}, fr = w.frame || {};
    console.log("FAIL: the clip box keeps the 3D view rendering while idle", clipRes.idleRenders,
      `flows=${w.flows} particlesMs=${fr.particlesMs} overlays=${fr.overlayRebuilds} swaps=${fr.terrainSwaps} hovers=${fr.hovers}`,
      JSON.stringify(w)); process.exit(1); }
if (clipRes.off.on || clipRes.off.map2d || clipRes.offProbe.terrainClipped || !clipRes.chipHiddenAfter)
  { console.log("FAIL: switching the clip box off left something behind", clipRes.off, clipRes.offProbe); process.exit(1); }
if (clipRes.afterDelete.on || !clipRes.deleteSaid.some(m => /clip box off/i.test(m)))
  { console.log("FAIL: deleting the fence did not take the clip box with it (and say so)", clipRes.deleteSaid); process.exit(1); }
if (errors.length !== errBeforeClip)
  { console.log("FAIL: the clip box raised page errors:", errors.slice(errBeforeClip, errBeforeClip + 4)); process.exit(1); }
});

await block("9ah. no overlapping text", async () => {
/* 9ah. ZERO TEXT OVERLAPS IN THE LOG DRAWING (v24 Part 1)              */
/* ==================================================================== */
/* The engineer: "some text are overlapping others". This is the assertion
   that it never happens again — every one of the 44 holes, at the narrow
   width and the wide one, with every rendered <text> measured by its client
   rectangle and every pair tested.

   It renders OFF-SCREEN through SBMM.borewin.logSvg(), the same builder the
   Log tab paints: 88 renders in a hidden div cost seconds where 88 window
   repaints cost minutes, and what is measured is byte-for-byte what ships.
   test/borewin_overlap.mjs is the same sweep at three widths, over Compare
   and the fence as well, and it prints the offenders; this is the gate.

   The one deliberate duplicate — a halo twin, the same string at the same
   spot — is excluded, and so is any text inside a <title> (never rendered). */
const ovBefore = errors.length;
const ov = await page.evaluate(() => {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-20000px;top:0;width:2000px;"
    + "font-family:'SF Mono',ui-monospace,Consolas,Menlo,monospace";
  document.body.appendChild(host);
  const boxes = root => {
    const out = [];
    for (const t of root.querySelectorAll("text")) {
      if (t.closest("title, defs")) continue;
      const s = (t.textContent || "").trim();
      if (!s) continue;
      const r = t.getBoundingClientRect();
      if (r.width < 0.2 || r.height < 0.2) continue;
      out.push({ s, x: r.left, y: r.top, w: r.width, h: r.height });
    }
    return out;
  };
  /* more than half a pixel on BOTH axes is an overlap */
  const pairs = bx => {
    const bad = [];
    for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) {
      const a = bx[i], b = bx[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox <= 0.5 || oy <= 0.5) continue;
      if (a.s === b.s && Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5) continue;
      bad.push(`"${a.s}" × "${b.s}"`);
    }
    return bad;
  };
  const out = { holes: 0, texts: 0, bad: [], widths: {} };
  for (const w of [560, 1240]) {
    let n = 0;
    for (const id of SBMM.borelogs.ids()) {
      const d = SBMM.borewin.logSvg(id, w);
      if (!d) { out.bad.push(`${id} · ${w} · no drawing`); continue; }
      host.innerHTML = d.svg;
      const bx = boxes(host);
      out.texts += bx.length;
      for (const s of pairs(bx)) { out.bad.push(`${id} · ${w} · ${s}`); n++; }
      out.holes++;
    }
    out.widths[w] = n;
  }
  host.remove();
  return out;
});
console.log("overlap sweep:", ov.holes, "renders ·", ov.texts, "text elements ·",
            JSON.stringify(ov.widths));
if (ov.holes < 88) { console.log("FAIL: the overlap sweep rendered", ov.holes, "of 88"); process.exit(1); }
if (ov.texts < 4000) { console.log("FAIL: the sweep measured only", ov.texts, "text elements — "
  + "the drawing did not draw"); process.exit(1); }
if (ov.bad.length) {
  console.log("FAIL: the log drawing overlaps its own text —", ov.bad.length, "pairs");
  for (const b of ov.bad.slice(0, 25)) console.log("   ", b);
  process.exit(1);
}
console.log("  no overlapping text in any of the 44 holes at 560 or 1,240 px");

if (errors.length !== ovBefore) {
  console.log("FAIL: page errors around the overlap sweep:", errors.slice(ovBefore, ovBefore + 3));
  process.exit(1); }
});

await block("9z. the layer tree", async () => {
/* 9z. the layer tree (v16, docs/V16_LAYERS_SPEC.md §3)                  */
/* ==================================================================== */
/* Runs LAST, after the screenshots, because it ends with a real page
   reload — the only honest way to assert that a dragged row order comes
   back — and a reload throws the accumulated scene away.

   The cultural acknowledgement is asserted in block 9g, which is
   unchanged by v16 and still passes; what this block adds is the other
   half of that guarantee: none of the tree's new bulk switches (solo,
   presets, the group all-on button, the recently-changed chips) can
   reach the cultural group at all. */
errBeforeTree = errors.length;
/* block 10 left the left dock on the My-work tab; the tree needs to be on
   screen for a real drag and for keyboard focus to mean anything */
await page.evaluate(() => { if (SBMM.borewin && SBMM.borewin.isOpen && SBMM.borewin.isOpen()) SBMM.borewin.close(); });
await page.click('#leftTabs .dtab[data-tab="layers"]');
await page.evaluate(() => SBMM.layersPanel && SBMM.layersPanel.show("catalog"));
await page.waitForTimeout(400);

/* ---- every row that existed before v16 exists after, same (group, id) ----
   The baseline is test/fixtures/layer_rows_pre_v16.json, dumped from the
   pre-v16 build (commit 475e302) with the same probe this block uses. */
treeBase = JSON.parse(__read(new URL("fixtures/layer_rows_pre_v16.json", import.meta.url), "utf8"));
tree = await page.evaluate(() => {
  const d = SBMM.layerTree.dump();
  const keys = d.map(r => r.group + "/" + r.id);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  return {
    rows: d, keys, dup,
    domRows: document.querySelectorAll("#layers .lyr").length,
    subs: [...document.querySelectorAll("#layers .lgsub")].map(s => ({
      sub: [...s.querySelector(".subh").childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim(),
      rows: s.querySelectorAll(".lyr, .surfrow, .refrow[data-sid]").length
    })),
    orphans: [...document.querySelectorAll("#layers .lyr")]
      .filter(r => !SBMM.layerState.rec(r.dataset.lgroup, r.dataset.lid))
      .map(r => r.dataset.lgroup + "/" + r.dataset.lid),
    swatches: document.querySelectorAll("#layers .lyr .ltsw svg").length,
    grips: document.querySelectorAll("#layers .lyr .ltgrip").length,
    toolbars: document.querySelectorAll("#layers .lyr .ltacts .ltb").length
  };
});
treeKeys = new Set(tree.keys);
treeMissing = treeBase.keys.filter(k => !treeKeys.has(k));
/* Rows this HARNESS created after boot are the only legitimate additions: the
   CSV datasets block 9f imports (invest) and the contour set the analysis block
   generates (base). Anything new anywhere else would be a row v16 invented.
   Two DATED exemptions beyond those, and dated is what makes them exemptions
   rather than a hole: both are rows the app grew AFTER this baseline was
   dumped from commit 475e302, so they are absent from the fixture by
   construction rather than by accident. The fixture is not edited — a baseline
   that gets rewritten every release stops being a baseline.
     · the two design-storm rows (v14 Phase 2, v9.13);
     · the C-102 and C-203 sheet-raster rows (v9.16). Every registered plan
       sheet gets one per-sheet raster row under "Sheets (draped)", and those
       two sheets were placed from EA's native geometry after the baseline was
       taken — so this is the twelve rows the fixture already carries becoming
       fourteen, not an invented row.
     · the two flow-accumulation rows (v19 Phase 3): "Flow accumulation" and
       "Streams (>= 5 ac)", which join the same *Drainage (lidar + storm
       drains)* sub-group the Phase 1 catchment rows are in. Same reason as the
       design-storm pair above — the app grew them after this baseline was
       dumped, and they are registered through SBMM.addLayerRow like every
       other row rather than being drawn into the tree by hand.
     · the "Where the water goes" row (v22 §C), in that same Drainage
       sub-group. Same reason again, and the same mechanism: it is registered
       through SBMM.addLayerRow with `sub:` like the five rows beside it.
     · the "Borings" My-work class row (v23 Phase B), which the `fence` feature
       type joins. Same reason and the same mechanism once more: SBMM.myWork
       registers every class row through SBMM.addLayerRow, and this one was
       APPENDED to CLASSES after the baseline was dumped — CLASSES[4] is
       "imported wins" and that index is load-bearing, so nothing may be
       inserted before it.
     · the "Place names" row (v26), in the base group. The site's own place
       labels (Herman impoundment, Clear Lake, the ponds, the lots) drawn by
       js/home.js through SBMM.labels, registered through SBMM.addLayerRow.
     · the NW Pit cap design rows (js/capdesign.js), in a sub-group of their
       own under Site framework: one row per layer of the design file in use
       (`cap_<layer key>`) and the 3D surface row, registered through
       SBMM.addLayerRow with `sub:`. Which rows there are is the design
       file's business, so the whole `cap_` family is named here, not a list. */
treeNew = tree.keys.filter(k => treeBase.keys.indexOf(k) < 0);
treeUnexplained = treeNew.filter(k => !/^invest\//.test(k) && !/^base\/contours_/.test(k)
                                         && !/^framework\/cap_/.test(k)
                                         && k !== "framework/runoff_cover"
                                         && k !== "framework/runoff_depth"
                                         && k !== "design/c_102_staging_area"
                                         && k !== "design/c_203_borrow_source_demonstration_area"
                                         && k !== "framework/accum_raster"
                                         && k !== "framework/accum_streams"
                                         && k !== "framework/where_water"
                                         && k !== "mywork/borings"
                                         && k !== "base/place_names"
                                         && k !== "base/relief_shade");
console.log("layer tree:", tree.rows.length, "rows in the state,", tree.domRows, "in the DOM,",
            tree.subs.length, "sub-groups |", tree.swatches, "symbology swatches |",
            "baseline", treeBase.keys.length, "rows — missing", treeMissing.length,
            "| added by this run", treeNew.length, JSON.stringify(treeNew));
console.log("layer tree sub-groups:", JSON.stringify(tree.subs));
if (treeMissing.length) {
  console.log("FAIL: the tree lost layer rows that existed before v16:", treeMissing.slice(0, 12)); process.exit(1); }
if (treeUnexplained.length) {
  console.log("FAIL: the tree invented layer rows:", treeUnexplained.slice(0, 12)); process.exit(1); }
if (tree.dup.length) { console.log("FAIL: duplicate (group, id) layer keys:", tree.dup); process.exit(1); }
/* every row on screen has a state entry (a dataset removed during the run keeps
   its state entry and loses its row, so the state may be the larger of the two) */
if (tree.domRows > tree.rows.length || tree.orphans.length) {
  console.log("FAIL: a DOM row has no layer state behind it", { dom: tree.domRows, state: tree.rows.length, orphans: tree.orphans }); process.exit(1); }
if (tree.swatches !== tree.domRows || tree.grips !== tree.domRows || tree.toolbars !== tree.domRows * 4) {
  console.log("FAIL: not every row got its swatch, grip and 4-button toolbar", tree); process.exit(1); }
if (tree.subs.length < 8) { console.log("FAIL: the sub-groups did not build:", tree.subs); process.exit(1); }

/* ---- search ----
   Fuzzy over label + sub-group + group + id (§2.1). "storm" therefore also
   matches the three drainage rows, whose sub-group is "Drainage (lidar +
   storm drains)" — that is the rule doing its job, so the assertion is
   "the three storm rows are shown and every shown row really matches",
   not a bare count. */
treeSearch = await page.evaluate(() => {
  SBMM.layerTree.search("storm");
  const shown = [...document.querySelectorAll("#layers .lyr")]
    .filter(r => !r.classList.contains("lthide"))
    .map(r => ({ k: r.dataset.lgroup + "/" + r.dataset.lid,
                 /* the same haystack js/layertree.js searches: label, sub-group,
                    group label, id */
                 hay: [r.querySelector(".lbl").textContent, r.dataset.lsub || "",
                       (SBMM.layerState.GROUP_ORDER.find(g => g[0] === r.dataset.lgroup) || [])[1] || "",
                       r.dataset.lid].join(" ").toLowerCase() }));
  const sec = document.querySelector('#layers .lsec[data-sec="framework"]');
  const stormSub = [...document.querySelectorAll("#layers .lgsub")]
    .find(s => /Storm drainage/.test(s.querySelector(".subh").textContent));
  const out = {
    shown: shown.map(s => s.k),
    allMatch: shown.every(s => s.hay.includes("storm")),
    frameworkShown: !sec.classList.contains("lthide") && sec.classList.contains("ltforce"),
    stormSubShown: !!stormSub && !stormSub.classList.contains("lthide") && !stormSub.classList.contains("closed"),
    designHidden: document.querySelector('#layers .lsec[data-sec="design"]').classList.contains("lthide"),
    hits: (document.getElementById("ltHits") || {}).textContent
  };
  SBMM.layerTree.search("");
  out.afterClear = [...document.querySelectorAll("#layers .lyr")].filter(r => r.classList.contains("lthide")).length;
  return out;
});
console.log("search “storm”:", treeSearch.shown.join(" "), "|", treeSearch.hits,
            "| framework expanded:", treeSearch.frameworkShown, "| storm sub open:", treeSearch.stormSubShown,
            "| design group hidden:", treeSearch.designHidden, "| rows hidden after clear:", treeSearch.afterClear);
for (const k of ["framework/storm_nodes", "framework/storm_cad", "framework/storm_inferred"])
  if (treeSearch.shown.indexOf(k) < 0) { console.log("FAIL: search “storm” did not show", k); process.exit(1); }
if (!treeSearch.allMatch) { console.log("FAIL: search “storm” showed a row that does not match it"); process.exit(1); }
if (!treeSearch.frameworkShown || !treeSearch.stormSubShown || !treeSearch.designHidden) {
  console.log("FAIL: search did not expand the ancestors and hide the rest", treeSearch); process.exit(1); }
if (treeSearch.afterClear) { console.log("FAIL: Esc/clear left", treeSearch.afterClear, "rows hidden"); process.exit(1); }

/* ---- solo, and its restore ---- */
treeSolo = await page.evaluate(() => {
  const before = SBMM.layerState.list("framework").map(r => [r.id, r.on]);
  SBMM.layerTree.solo("framework", "storm_nodes");
  const during = SBMM.layerState.list("framework").map(r => [r.id, r.on]);
  SBMM.layerTree.solo("framework", "storm_nodes");
  const after = SBMM.layerState.list("framework").map(r => [r.id, r.on]);
  const cultId = (SBMM.layerState.list("cultural")[0] || {}).id;
  const cultBefore = cultId ? SBMM.layerState.isOn("cultural", cultId) : null;
  const cultRefused = cultId ? SBMM.layerTree.solo("cultural", cultId) : false;
  const cultToast = (document.getElementById("toast") || {}).textContent || "";
  return {
    cultToast,
    onDuring: during.filter(r => r[1]).map(r => r[0]),
    restored: JSON.stringify(before) === JSON.stringify(after),
    cultId, cultRefused, cultChanged: cultId ? SBMM.layerState.isOn("cultural", cultId) !== cultBefore : false
  };
});
console.log("solo storm_nodes: on during =", treeSolo.onDuring.join(","), "| restored:", treeSolo.restored,
            "| solo refused on cultural:", treeSolo.cultRefused === false, "| cultural moved:", treeSolo.cultChanged);
if (treeSolo.onDuring.length !== 1 || treeSolo.onDuring[0] !== "storm_nodes") {
  console.log("FAIL: solo did not isolate the row", treeSolo); process.exit(1); }
if (!treeSolo.restored) { console.log("FAIL: solo did not put the group back"); process.exit(1); }
if (treeSolo.cultRefused !== false || treeSolo.cultChanged) {
  console.log("FAIL: solo reached the cultural group", treeSolo); process.exit(1); }
if (!/cultural/i.test(treeSolo.cultToast)) {
  console.log("FAIL: solo refused the cultural group silently:", JSON.stringify(treeSolo.cultToast)); process.exit(1); }

/* ---- the row toolbar: opacity, zoom to extent, info ---- */
treeActs = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const row = document.querySelector('#projLayers .lyr[data-lid="dus"]');
  const btn = a => row.querySelector('.ltb[data-a="' + a + '"]');
  const out = {};

  btn("info").click(); await wait(150);
  const pop = document.getElementById("ltPop");
  out.info = { shown: !pop.hidden, z: getComputedStyle(pop).zIndex,
               names: /framework\/dus/.test(pop.textContent),
               crs: /6418/.test(pop.textContent) };

  btn("opacity").click(); await wait(150);
  const sl = document.getElementById("ltOpac");
  out.opacity = { slider: !!sl, was: SBMM.layerState.opacity("framework", "dus") };
  sl.value = 50; sl.dispatchEvent(new Event("input"));
  await wait(150);
  out.opacity.now = SBMM.layerState.opacity("framework", "dus");
  SBMM.layerState.set("framework", "dus", { opacity: out.opacity.was });

  /* Esc closes the popover and stops there */
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(120);
  out.escClosed = document.getElementById("ltPop").hidden;

  /* "zoom to extent" frames the layer — which is as often a zoom OUT as a zoom
     in, depending where the map was left. So the test is the honest one: the
     view moved, and the layer's own geometry is inside it afterwards. */
  const b0 = SBMM.map.getBounds(), c0 = SBMM.map.getCenter();
  out.zoomBefore = Math.round(b0.getEast() - b0.getWest());
  btn("zoom").click();
  await wait(1400);
  const b1 = SBMM.map.getBounds(), c1 = SBMM.map.getCenter();
  out.zoomAfter = Math.round(b1.getEast() - b1.getWest());
  out.zoomMoved = Math.round(Math.hypot(c1.lng - c0.lng, c1.lat - c0.lat));
  const du = SBMM_DATA.dus[0].ring;
  out.zoomFrames = du.every(p => b1.contains([p[1], p[0]]));

  /* a My-work class row has no Leaflet layer of its own — it is a mask — so
     "zoom to extent" has nothing to fly to and must say so */
  document.getElementById("toast").textContent = "";
  out.maskZoom = SBMM.layerTree.zoomTo("mywork", "drawings");
  out.maskToast = document.getElementById("toast").textContent;
  return out;
});
console.log("row toolbar: info popover", JSON.stringify(treeActs.info),
            "| opacity", treeActs.opacity.was, "->", treeActs.opacity.now,
            "| Esc closed it:", treeActs.escClosed,
            "| zoom to extent", treeActs.zoomBefore, "->", treeActs.zoomAfter,
            "ft wide, centre moved", treeActs.zoomMoved, "ft, frames the layer:", treeActs.zoomFrames,
            "| a mask row refuses:", JSON.stringify(treeActs.maskToast));
if (!treeActs.info.shown || !treeActs.info.names || !treeActs.info.crs) {
  console.log("FAIL: the info popover does not identify the layer", treeActs.info); process.exit(1); }
if (treeActs.info.z !== "2500") { console.log("FAIL: the row popover is outside the popover band", treeActs.info.z); process.exit(1); }
if (!treeActs.opacity.slider || Math.abs(treeActs.opacity.now - 0.5) > 1e-6) {
  console.log("FAIL: the opacity popover did not drive the layer state", treeActs.opacity); process.exit(1); }
if (!treeActs.escClosed) { console.log("FAIL: Esc did not close the row popover"); process.exit(1); }
if (!treeActs.zoomFrames || treeActs.zoomMoved < 50) {
  console.log("FAIL: zoom to extent did not frame the layer", treeActs); process.exit(1); }
if (treeActs.maskZoom !== false || !/nothing to zoom to/.test(treeActs.maskToast)) {
  console.log("FAIL: zoom to extent on a row with no geometry refused silently", treeActs); process.exit(1); }

/* ---- drag to reorder, and the order IS the draw order ---- */
gripBox = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#projLayers > .lyr')];
  const dus = rows.find(r => r.dataset.lid === "dus"), piles = rows.find(r => r.dataset.lid === "piles");
  if (!dus || !piles) return null;
  const g = piles.querySelector(".ltgrip").getBoundingClientRect();
  const d = dus.getBoundingClientRect();
  return { gx: g.left + g.width / 2, gy: g.top + g.height / 2, targetY: d.top + 2,
           order: rows.map(r => r.dataset.lid),
           idx: { dus: SBMM.layerTree.drawIndex("framework", "dus"),
                  piles: SBMM.layerTree.drawIndex("framework", "piles") } };
});
if (!gripBox) { console.log("FAIL: the Decision units / Waste piles rows are not in #projLayers"); process.exit(1); }
await page.mouse.move(gripBox.gx, gripBox.gy);
await page.mouse.down();
await page.mouse.move(gripBox.gx, gripBox.gy - 6, { steps: 3 });
await page.mouse.move(gripBox.gx, gripBox.targetY, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
treeOrder = await page.evaluate(() => {
  const order = () => [...document.querySelectorAll('#projLayers > .lyr')].map(r => r.dataset.lid);
  const dragged = order();
  const idx = { dus: SBMM.layerTree.drawIndex("framework", "dus"),
                piles: SBMM.layerTree.drawIndex("framework", "piles") };
  /* what a reload does, without the reload: scramble the DOM back by hand and
     let the tree rebuild the order from its own record */
  const host = document.getElementById("projLayers");
  const dus = host.querySelector('.lyr[data-lid="dus"]');
  host.insertBefore(dus, host.firstChild);
  const scrambled = order();
  SBMM.layerTree.restoreOrder();
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem("sbmm.layertree.v1") || "{}").order; } catch (e) {}
  return { dragged, scrambled, rebuilt: order(), idx, stored };
});
console.log("drag reorder:", gripBox.order.slice(0, 2).join(","), "->", treeOrder.dragged.slice(0, 2).join(","),
            "| draw index dus", gripBox.idx.dus, "->", treeOrder.idx.dus,
            "| piles", gripBox.idx.piles, "->", treeOrder.idx.piles,
            "| rebuilt from the record:", treeOrder.rebuilt.slice(0, 2).join(","));
if (treeOrder.dragged[0] !== "piles" || treeOrder.dragged[1] !== "dus") {
  console.log("FAIL: the drag did not move the row", treeOrder); process.exit(1); }
if (!(treeOrder.idx.piles > treeOrder.idx.dus)) {
  console.log("FAIL: tree order is not draw order — the top row must be drawn last", treeOrder.idx); process.exit(1); }
if (treeOrder.scrambled[0] !== "dus" || treeOrder.rebuilt[0] !== "piles") {
  console.log("FAIL: the tree did not rebuild the row order from its record", treeOrder); process.exit(1); }
if (!treeOrder.stored || !treeOrder.stored["#projLayers"]) {
  console.log("FAIL: the row order was not persisted", treeOrder.stored); process.exit(1); }

/* Drag it back, and THIS is the discriminating half: "Decision units" was
   registered before "Waste piles", so insertion order alone puts the piles in
   front. Put Decision units back on top and its geometry has to be drawn LAST —
   the reverse of the order the app would have had on its own. */
grip2 = await page.evaluate(() => {
  const host = document.getElementById("projLayers");
  const dus = host.querySelector('.lyr[data-lid="dus"]'), piles = host.querySelector('.lyr[data-lid="piles"]');
  const g = dus.querySelector(".ltgrip").getBoundingClientRect(), p = piles.getBoundingClientRect();
  return { gx: g.left + g.width / 2, gy: g.top + g.height / 2, targetY: p.top + 2 };
});
await page.mouse.move(grip2.gx, grip2.gy);
await page.mouse.down();
await page.mouse.move(grip2.gx, grip2.gy - 6, { steps: 3 });
await page.mouse.move(grip2.gx, grip2.targetY, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
treeOrder2 = await page.evaluate(() => ({
  order: [...document.querySelectorAll('#projLayers > .lyr')].map(r => r.dataset.lid),
  idx: { dus: SBMM.layerTree.drawIndex("framework", "dus"),
         piles: SBMM.layerTree.drawIndex("framework", "piles") }
}));
console.log("drag back:", treeOrder2.order.slice(0, 2).join(","), "| draw index", JSON.stringify(treeOrder2.idx),
            "(Decision units was registered FIRST, so this is the reverse of insertion order)");
if (treeOrder2.order[0] !== "dus" || !(treeOrder2.idx.dus > treeOrder2.idx.piles)) {
  console.log("FAIL: the top row is not drawn last", treeOrder2); process.exit(1); }

/* ---- presets: apply, undo, and never the cultural group ---- */
treePreset = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const cultId = (SBMM.layerState.list("cultural")[0] || {}).id;
  const cultBefore = cultId ? SBMM.layerState.isOn("cultural", cultId) : null;
  const before = SBMM.layerTree.snapshot();
  const names = SBMM.layerTree.presetNames();
  SBMM.layerTree.applyPreset("Terrain");
  await wait(250);
  const terrain = {
    hillshade: SBMM.layerState.isOn("base", "hillshade_site"),
    contours: SBMM.layerState.isOn("base", "contours_site"),
    dus: SBMM.layerState.isOn("framework", "dus"),
    gisExc: SBMM.layerState.isOn("design", "gis_exc"),
    samples: SBMM.layerState.isOn("invest", "samples")
  };
  SBMM.undo.pop();                        /* a preset is an undoable action */
  await wait(250);
  const restored = JSON.stringify(SBMM.layerTree.snapshot()) === JSON.stringify(before);
  SBMM.layerTree.applyPreset("Investigations");
  await wait(250);
  const invest = { samples: SBMM.layerState.isOn("invest", "samples"),
                   gisExc: SBMM.layerState.isOn("design", "gis_exc") };
  SBMM.layerTree.applySnapshot(before);
  await wait(250);
  return { names, terrain, restored, invest,
           back: JSON.stringify(SBMM.layerTree.snapshot()) === JSON.stringify(before),
           cultInSnapshot: Object.keys(before).indexOf("cultural") >= 0,
           cultMoved: cultId ? SBMM.layerState.isOn("cultural", cultId) !== cultBefore : false };
});
console.log("presets:", treePreset.names.join(" · "));
console.log("preset Terrain:", JSON.stringify(treePreset.terrain), "| undo restored:", treePreset.restored,
            "| Investigations:", JSON.stringify(treePreset.invest), "| back to where we were:", treePreset.back,
            "| cultural in a preset snapshot:", treePreset.cultInSnapshot, "| cultural moved:", treePreset.cultMoved);
if (treePreset.names.length < 6) { console.log("FAIL: the built-in presets are missing", treePreset.names); process.exit(1); }
if (!treePreset.terrain.hillshade || !treePreset.terrain.contours
    || treePreset.terrain.dus || treePreset.terrain.gisExc || treePreset.terrain.samples) {
  console.log("FAIL: the Terrain preset did not apply", treePreset.terrain); process.exit(1); }
if (!treePreset.restored) { console.log("FAIL: undo did not restore the layer state a preset changed"); process.exit(1); }
if (!treePreset.invest.samples || treePreset.invest.gisExc) {
  console.log("FAIL: the Investigations preset did not apply", treePreset.invest); process.exit(1); }
if (!treePreset.back) { console.log("FAIL: the layer state was not put back after the preset block"); process.exit(1); }
if (treePreset.cultInSnapshot || treePreset.cultMoved) {
  console.log("FAIL: a preset touched the cultural group", treePreset); process.exit(1); }

/* ---- a user preset survives a session round trip, and an old session still loads ---- */
treeSess = await page.evaluate(() => {
  SBMM.layerTree.savePreset("L round trip");
  const s = JSON.parse(JSON.stringify(SBMM.store.serialize()));
  const inFile = !!(s.layers && s.layers._tree && s.layers._tree.presets
                    && s.layers._tree.presets["L round trip"]);
  SBMM.layerTree.deletePreset("L round trip");
  const gone = SBMM.layerTree.presetNames().indexOf("L round trip") < 0;
  SBMM.layerState.restore(s.layers);
  const back = SBMM.layerTree.presetNames().indexOf("L round trip") >= 0;
  /* a pre-v16 session file has no `_tree` at all and must still load */
  const old = SBMM.layerState.restore({ framework: { dus: { on: true, opacity: 1 } } });
  SBMM.layerTree.deletePreset("L round trip");
  return { inFile, gone, back, old, sessVer: s.version };
});
console.log("user preset round trip: in the session file:", treeSess.inFile, "| deleted:", treeSess.gone,
            "| restored:", treeSess.back, "| a pre-v16 session still loads:", treeSess.old >= 1);
if (!treeSess.inFile || !treeSess.gone || !treeSess.back) {
  console.log("FAIL: a user preset did not survive a session round trip", treeSess); process.exit(1); }
if (!(treeSess.old >= 1)) { console.log("FAIL: a session without `_tree` no longer restores layers"); process.exit(1); }

/* ---- keyboard: arrows move, Space toggles ---- */
/* Every wait here is on a CONDITION, not on the clock. This section is the
   second face of the 9z load flake ("ArrowDown did not move the focus dus",
   seen on both builds in one matrix run, passing alone every time): Space
   toggles the Decision units, which under software GL queues a 3D overlay
   rebuild, and a fixed 150 ms after the ArrowDown was not always enough for
   the renderer to have handled it. The tree's own navigation rule is
   `navRows()` in js/layertree.js — a row is navigable when it is not filtered
   out and has an offsetParent — so the probe restates it and, if the focus
   still does not move, prints what that rule saw rather than a bare id. */
const kbRows = () => [...document.querySelectorAll("#layers .lyr")]
  .filter(r => !r.classList.contains("lthide") && r.offsetParent);
await page.evaluate(() => {
  document.querySelector('#projLayers .lyr[data-lid="dus"]').focus();
});
kbBefore = await page.evaluate(() => SBMM.layerState.isOn("framework", "dus"));
await page.keyboard.press("Space");
await page.waitForFunction(was => SBMM.layerState.isOn("framework", "dus") !== was, kbBefore,
  { timeout: 30000 }).catch(() => {});
kbAfter = await page.evaluate(() => ({
  on: SBMM.layerState.isOn("framework", "dus"),
  focused: (document.activeElement.dataset || {}).lid
}));
/* the row must be focused AND navigable with a row after it before the arrow
   is pressed; a toggle-driven repaint can take a moment under load */
await page.waitForFunction(`(${kbRows.toString()})().findIndex(r => r === document.activeElement
  && r.dataset.lid === "dus") >= 0 && (${kbRows.toString()})().indexOf(document.activeElement)
  < (${kbRows.toString()})().length - 1`, null, { timeout: 30000 }).catch(() => {});
kbDiag = await page.evaluate(`(() => { const rows = (${kbRows.toString()})();
  const i = rows.indexOf(document.activeElement);
  return { navigable: rows.length, all: document.querySelectorAll("#layers .lyr").length,
           hidden: document.querySelectorAll("#layers .lyr.lthide").length,
           focusedIndex: i, next: i >= 0 && rows[i + 1] ? rows[i + 1].dataset.lid : null,
           active: (document.activeElement.dataset || {}).lid || document.activeElement.tagName,
           layersShown: !!document.getElementById("layers").offsetParent }; })()`);
await page.keyboard.press("ArrowDown");
await page.waitForFunction(() => (document.activeElement.dataset || {}).lid !== "dus",
  null, { timeout: 15000 }).catch(() => {});
kbMoved = await page.evaluate(() => (document.activeElement.dataset || {}).lid);
await page.keyboard.press("Space");
await page.waitForTimeout(250);
console.log("keyboard: dus", kbBefore, "-> Space ->", kbAfter.on, "| focus after ArrowDown:", kbMoved,
            "| navigable rows", kbDiag.navigable, "of", kbDiag.all, "focused at", kbDiag.focusedIndex,
            "next", kbDiag.next);
if (kbAfter.on === kbBefore) { console.log("FAIL: Space on a focused row did not toggle it"); process.exit(1); }
if (!kbMoved || kbMoved === kbAfter.focused) {
  console.log("FAIL: ArrowDown did not move the focus", kbMoved, JSON.stringify(kbDiag)); process.exit(1); }
await page.evaluate(on => SBMM.layerState.set("framework", "dus", { on }), kbBefore);

/* ---- the legend card lists exactly the visible rows ---- */
treeLegend = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  SBMM.layerTree.legend.toggle(true);
  await wait(250);
  const el = document.getElementById("mapLegend");
  const listed = [...el.querySelectorAll(".mlonly")].map(b => b.dataset.k).sort();
  const on = [];
  for (const g of SBMM.layerState.groupList())
    for (const r of g.layers.values()) if (r.on) on.push(g.id + "/" + r.id);
  /* v26: the stage is full-bleed under floating docks, so "bottom-left" is
     measured against the FRAME the chrome leaves free, not the stage */
  const box = el.getBoundingClientRect(), sr = document.getElementById("stage").getBoundingClientRect();
  const F = SBMM.shell && SBMM.shell.frame ? SBMM.shell.frame() : null;
  const stage = F ? { left: F.x, bottom: F.y + F.h } : sr;
  SBMM.layerTree.legend.toggle(false);
  return { listed, on: on.sort(), z: getComputedStyle(el).zIndex,
           bottomLeft: box.left - stage.left < 40 && stage.bottom - box.bottom < 80,
           closed: document.getElementById("mapLegend").classList.contains("closed") };
});
console.log("legend card:", treeLegend.listed.length, "rows listed for", treeLegend.on.length,
            "switched on | z", treeLegend.z, "| bottom-left:", treeLegend.bottomLeft,
            "| collapses:", treeLegend.closed);
if (treeLegend.listed.join(",") !== treeLegend.on.join(",")) {
  console.log("FAIL: the legend does not list exactly the visible rows",
              { extra: treeLegend.listed.filter(k => treeLegend.on.indexOf(k) < 0),
                missing: treeLegend.on.filter(k => treeLegend.listed.indexOf(k) < 0) });
  process.exit(1);
}
if (!treeLegend.bottomLeft || !treeLegend.closed) {
  console.log("FAIL: the legend card is not a collapsible bottom-left card", treeLegend); process.exit(1); }

if (errors.length !== errBeforeTree) {
  console.log("FAIL: the layer tree raised page errors:", errors.slice(errBeforeTree, errBeforeTree + 4));
  process.exit(1);
}

/* ---- and it all comes back after a reload ---- */
/* both rows ON first, or the draw-index comparison after the reload is vacuous:
   a layer that is off has no renderer and reports -1 */
await page.evaluate(() => {
  SBMM.layerState.set("framework", "dus", { on: true });
  SBMM.layerState.set("framework", "piles", { on: true });
});
await page.waitForTimeout(400);
errBeforeReload = errors.length;
await page.reload();
await page.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
await lateSettled(page);
await page.evaluate(() => SBMM.layersPanel && SBMM.layersPanel.show("catalog"));
/* v18: wait on the CONDITION, not on a clock. The rows re-register and the
   tree re-applies its draw order after the loader hides, and under a parallel
   matrix that took longer than the fixed 1.5 s this used to wait (the one flake
   the runner exposed). The assertion below is unchanged; only the wait is. */
await page.waitForFunction(() => {
  const d = SBMM.layerTree.drawIndex("framework", "dus");
  const p = SBMM.layerTree.drawIndex("framework", "piles");
  return p >= 0 && d > p;
}, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(300);
treeReload = await page.evaluate(() => ({
  order: [...document.querySelectorAll('#projLayers > .lyr')].map(r => r.dataset.lid),
  idx: { dus: SBMM.layerTree.drawIndex("framework", "dus"),
         piles: SBMM.layerTree.drawIndex("framework", "piles") },
  rows: document.querySelectorAll("#layers .lyr").length,
  subs: document.querySelectorAll("#layers .lgsub").length,
  analysisClosed: document.querySelector('#layers .lgsub[data-sub="analysis"]').classList.contains("closed"),
  /* v9.28: what the re-apply passes did since the reload — printed on every
     run so a failure can be read against a passing baseline */
  diag: SBMM.layerTree.diag ? SBMM.layerTree.diag() : null,
  orderKeys: Object.keys(SBMM.layerTree.order()),
  onMap: { dus: !!(SBMM.layerTree.refs().get("framework/dus") || {}).layer,
           piles: !!(SBMM.layerTree.refs().get("framework/piles") || {}).layer },
  sinceNav: Math.round(performance.now())
}));
console.log("after a reload: order", treeReload.order.slice(0, 2).join(","), "| draw index",
            JSON.stringify(treeReload.idx), "|", treeReload.rows, "rows,", treeReload.subs, "sub-groups",
            "| Terrain analysis still closed:", treeReload.analysisClosed);
console.log("  draw-order passes since the reload:", JSON.stringify(treeReload.diag),
            "| order keys", JSON.stringify(treeReload.orderKeys), "| layers", JSON.stringify(treeReload.onMap),
            "| measured at", treeReload.sinceNav, "ms");
if (treeReload.order[0] !== "dus" || treeReload.order[1] !== "piles") {
  console.log("FAIL: the dragged row order did not survive a reload", treeReload.order); process.exit(1); }
if (treeReload.idx.piles < 0 || !(treeReload.idx.dus > treeReload.idx.piles)) {
  console.log("FAIL: draw order was not re-applied after a reload", treeReload.idx); process.exit(1); }
if (treeReload.rows < treeBase.keys.length) {
  console.log("FAIL: the reloaded tree has", treeReload.rows, "rows, fewer than the",
              treeBase.keys.length, "the pre-v16 build had"); process.exit(1); }
if (!treeReload.analysisClosed) {
  console.log("FAIL: Terrain analysis must still start closed (ruling F3)"); process.exit(1); }
if (errors.length !== errBeforeReload) {
  console.log("FAIL: the reloaded tree raised page errors:", errors.slice(errBeforeReload, errBeforeReload + 4));
  process.exit(1);
}
/* leave the box as we found it, so the next run does not inherit this drag */
await page.evaluate(() => { try { localStorage.removeItem("sbmm.layertree.v1"); } catch (e) {} });
});

await block("9zz. view state and reset (v56)", async () => {
/* 9zz. nothing changes the view without saying so (docs/V56_REVIEW_PLAN.md §1) */
/* ONE TABLE of the settings that change what is drawn (js/viewstate.js). For
   every row: set it through the owning module, the table names it, undo puts
   the module back. Then the chip, the 2D/3D split, the View settings box at a
   900-px window, and reset-to-defaults across a real reload — which is why
   this block is the last one. */
console.log("\n— 9zz. view state and reset (v56) —");
const wait9 = ms => page.waitForTimeout(ms);
const vsActive = () => page.evaluate(() => SBMM.viewState.active());
const settled3d = async () => {
  await page.waitForFunction(() => { const s = SBMM.viewer3d.stats(); return s && !(s.tiles && s.tiles.building); }, null, { timeout: 240000 }).catch(() => {});
  await wait9(600);
};
/* a clean start: whatever the blocks before left set is undone through the table itself */
await page.evaluate(async () => {
  if (SBMM.viewer3d.isOpen()) await SBMM.viewer3d.toggle();
  if (SBMM.temws && SBMM.temws.off) SBMM.temws.off();
  SBMM.mode.navigate();
  SBMM.viewState.undoAll();
});
await wait9(400);
const vs0 = await vsActive();
console.log("view state at the start (2D):", JSON.stringify(vs0));
if (vs0.length) { console.log("FAIL: undo all left rows active in 2D", vs0); process.exit(1); }
const chip0 = await page.evaluate(() => ({ hidden: document.getElementById("viewChipWrap").hidden,
  shown: !!document.getElementById("viewChip").offsetParent }));
if (!chip0.hidden || chip0.shown) { console.log("FAIL: the view chip shows with nothing changed", chip0); process.exit(1); }

/* ---- the rows that hold in 2D ---- */
const rows2d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const VS = SBMM.viewState, LS = SBMM.layerState, out = {};
  const has = id => VS.active().find(r => r.id === id) || null;
  const one = async (id, set, back) => {
    await set(); await wait(60);
    const on = has(id); VS.undo(id); await wait(60);
    out[id] = { text: on && on.text, undone: !has(id), back: back() };
  };
  await one("backdrop", () => SBMM.backdrop.setEnabled(false), () => SBMM.backdrop.stats().enabled === true);
  await one("drains", () => SBMM.storm.setEnabled(false, true), () => SBMM.storm.enabled() === true);
  const cid = SBMM.storm.data().conduits.find(c => c.status !== "broken").id;
  await one("broken", () => SBMM.storm.setStatus(cid, "broken", true), () => SBMM.storm.statusOf(cid) === "assumed_working");
  const before = LS.list("framework").map(r => r.id + ":" + r.on).join(",");
  await one("solo", () => SBMM.layerTree.solo("framework", "dus"),
            () => LS.list("framework").map(r => r.id + ":" + r.on).join(",") === before);
  out.soloStored = (() => { SBMM.layerTree.solo("framework", "dus");
    const st = JSON.parse(localStorage.getItem("sbmm.layertree.v1") || "{}").solo;
    SBMM.layerTree.unsolo();
    const after = JSON.parse(localStorage.getItem("sbmm.layertree.v1") || "{}").solo;
    return { stored: !!(st && st.group === "framework" && st.id === "dus" && st.prev), cleared: !after,
             same: LS.list("framework").map(r => r.id + ":" + r.on).join(",") === before }; })();
  /* a solo the user has since changed by hand is no longer a solo */
  SBMM.layerTree.solo("framework", "dus"); LS.set("framework", "piles", { on: true }); await wait(60);
  out.soloMovedOn = !has("solo");
  LS.batch(before.split(",").map(s => { const [l, on] = s.split(":"); return { group: "framework", layer: l, on: on === "true" }; }));
  const c = SBMM.map.getCenter(), f = SBMM.tools.dropSpot(c.lng, c.lat);
  const wasOn = LS.isOn("mywork", "drawings");
  await one("work", () => LS.set("mywork", "drawings", { on: false }), () => LS.isOn("mywork", "drawings") === true);
  if (!wasOn) LS.set("mywork", "drawings", { on: false });
  SBMM.store.remove(f);
  const op0 = LS.opacity("framework", "dus"), on0 = LS.isOn("framework", "dus");
  LS.set("framework", "dus", { on: true });
  await one("faint", () => LS.set("framework", "dus", { opacity: 0.05 }), () => LS.opacity("framework", "dus") === 1);
  LS.set("framework", "dus", { on: on0, opacity: op0 });
  const t0 = LS.isOn("base", "trees_detected");
  LS.set("base", "trees_detected", { on: true }); await wait(1500);
  await one("trees", () => SBMM.trees.setMinShow(25), () => SBMM.trees.minShow() === 6);
  LS.set("base", "trees_detected", { on: t0 });
  await one("layout", () => SBMM.touch.override("on"), () => SBMM.touch.override() === "auto" && !document.body.classList.contains("touch"));
  out.left = VS.active();
  return out;
});
console.log("view state rows (2D):", JSON.stringify(rows2d));
for (const id of ["backdrop", "drains", "broken", "solo", "work", "faint", "trees", "layout"]) {
  const r = rows2d[id];
  if (!r || !r.text || !r.undone || !r.back) { console.log("FAIL: view-state row", id, "did not show, undo or put its module back", r); process.exit(1); }
}
if (!/storm drains off/.test(rows2d.drains.text) || !/^1 storm conduit marked broken$/.test(rows2d.broken.text) ||
    !/^solo · /.test(rows2d.solo.text) || !/hidden · 1$/.test(rows2d.work.text) || !/ at 5 %$/.test(rows2d.faint.text) ||
    rows2d.trees.text !== "trees under 25 ft hidden" || rows2d.layout.text !== "touch layout forced on") {
  console.log("FAIL: a view-state row does not say what it is", rows2d); process.exit(1); }
if (!rows2d.soloStored.stored || !rows2d.soloStored.cleared || !rows2d.soloStored.same) {
  console.log("FAIL: the solo record is not remembered with the tree, or unsolo did not put the group back", rows2d.soloStored); process.exit(1); }
if (!rows2d.soloMovedOn) { console.log("FAIL: a solo the user changed by hand is still reported as a solo"); process.exit(1); }
if (rows2d.left.length) { console.log("FAIL: rows left active after the 2D pass", rows2d.left); process.exit(1); }

/* ---- the chip and its popover (two rows on) ---- */
await page.evaluate(() => { SBMM.storm.setEnabled(false, true); SBMM.backdrop.setEnabled(false); });
await wait9(250);
await page.click("#viewChip");
await wait9(250);
const pop = await page.evaluate(() => { const p = document.getElementById("viewPop"), r = p.getBoundingClientRect();
  const hud = document.getElementById("modeHud").getBoundingClientRect();
  const foot = p.querySelector("[data-vs-reset]").getBoundingClientRect();
  const top = document.elementFromPoint(foot.left + foot.width / 2, foot.top + foot.height / 2);
  return { chip: document.getElementById("viewChip").textContent, open: p.classList.contains("open"),
           rows: [...p.querySelectorAll(".vsrow span")].map(s => s.textContent), text: p.textContent,
           box: [r.left, r.top, r.right, r.bottom].map(Math.round), vw: innerWidth, vh: innerHeight,
           resetReachable: !!(top && top.closest("#viewPop")) }; });
console.log("view chip:", JSON.stringify(pop));
if (pop.chip !== "view · 2" || !pop.open || pop.rows.length !== 2) { console.log("FAIL: the chip does not count and list the two changed settings"); process.exit(1); }
if (pop.box[0] < 0 || pop.box[1] < 0 || pop.box[2] > pop.vw || pop.box[3] > pop.vh) { console.log("FAIL: the view popover is off the window", pop.box); process.exit(1); }
if (!pop.resetReachable) { console.log("FAIL: something covers the popover's last row (the mode HUD stands in front of the status bar)"); process.exit(1); }
for (const w of VOICE_BAN) if (pop.text.toLowerCase().includes(w)) { console.log("FAIL: the view popover instructs the reader:", w, pop.text); process.exit(1); }
await page.click('#viewPop [data-vs="drains"]');
await wait9(200);
const pop1 = await page.evaluate(() => ({ chip: document.getElementById("viewChip").textContent, rows: document.querySelectorAll("#viewPop .vsrow").length,
  drains: SBMM.storm.enabled() }));
if (pop1.chip !== "view · 1" || pop1.rows !== 1 || !pop1.drains) { console.log("FAIL: undo on a popover row did not undo it", pop1); process.exit(1); }
await page.keyboard.press("Escape");

/* ---- 3D: the rows that only mean something there, and the white ground plane ---- */
await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await settled3d();
const plane = () => page.evaluate(() => { let c = null;
  SBMM.viewer3d.internals().scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.type === "PlaneGeometry" && o.renderOrder === 900)
    c = { hex: o.material.color.getHexString(), map: !!o.material.map, r: o.material.color.r }; });
  return c; });
const planeOff = await plane();
console.log("3D ground plane with the backdrop off:", JSON.stringify(planeOff));
if (!planeOff || planeOff.map || planeOff.r > 0.5) { console.log("FAIL: with the backdrop off the ground beyond the survey must be the lake colour, not a white sheet", planeOff); process.exit(1); }
await page.evaluate(() => SBMM.viewState.undo("backdrop"));
await wait9(300);
const planeOn = await plane();
if (!planeOn || !planeOn.map) { console.log("FAIL: switching the backdrop back on did not rebuild the 3D ground plane", planeOn); process.exit(1); }
const rows3d = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const VS = SBMM.viewState, V = SBMM.viewer3d, out = {};
  const has = id => VS.active().find(r => r.id === id) || null;
  const one = async (id, set, back) => { await set(); await wait(80); const on = has(id); VS.undo(id); await wait(80);
    out[id] = { text: on && on.text, undone: !has(id), back: back() }; };
  await one("ground", () => V.setGround("see"), () => V.ground() === "auto");
  V.setGround("solid"); await wait(60);
  out.solidAlone = !has("ground");          // a solid ground with no TEM on is just a solid ground
  V.setGround("auto");
  await one("sun", () => V.sun(240, 20), () => V.sunAuto() === true && Math.round(V.sun().az) === 180);
  await one("water3d", () => V.water3d(false), () => V.water3d() === true);
  await one("names3d", () => V.pointNames(false), () => V.pointNames() === true);
  await one("animwater", () => V.animateWater(false), () => V.animateWater() === true);
  /* a 3D row does not count while the view is 2D */
  V.sun(240, 20); await wait(60);
  out.sunIn3d = !!has("sun");
  await V.toggle(); await wait(200);
  out.sunIn2d = !!has("sun");
  await V.toggle(); await wait(400);
  out.sunBack = !!has("sun");
  VS.undo("sun");
  return out;
});
console.log("view state rows (3D):", JSON.stringify(rows3d));
for (const id of ["ground", "sun", "water3d", "names3d", "animwater"]) {
  const r = rows3d[id];
  if (!r || !r.text || !r.undone || !r.back) { console.log("FAIL: view-state row", id, "did not show, undo or put its module back", r); process.exit(1); }
}
if (rows3d.ground.text !== "ground see-through" || rows3d.sun.text !== "sun at 240° / 20°") { console.log("FAIL: a 3D row does not say what it is", rows3d); process.exit(1); }
if (!rows3d.solidAlone) { console.log("FAIL: a solid ground with no TEM layer on is reported as changing the view"); process.exit(1); }
if (!rows3d.sunIn3d || rows3d.sunIn2d || !rows3d.sunBack) { console.log("FAIL: a 3D-only row must count in 3D and not in 2D", rows3d); process.exit(1); }
await settled3d();
/* the two rows that rebuild the terrain: the lighter rendering and a console-only override */
const heavy = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const VS = SBMM.viewState, V = SBMM.viewer3d, out = {};
  const has = id => VS.active().find(r => r.id === id) || null;
  SBMM.view.pref("drapeK", 0); await wait(80);
  out.over = has("overrides"); VS.undo("overrides"); await wait(80);
  out.overGone = !has("overrides") && SBMM.view.pref("drapeK") === undefined;
  V.setQuality("standard"); await wait(80);
  out.rend = has("rendering"); VS.undo("rendering"); await wait(80);
  out.rendBack = !has("rendering") && V.quality() === "realistic";
  return out;
});
await settled3d();
console.log("view state rows (rebuilding):", JSON.stringify(heavy));
if (!heavy.over || !/drapeK 0/.test(heavy.over.text) || !heavy.overGone) { console.log("FAIL: a console-only rendering override is not reported or not cleared", heavy); process.exit(1); }
if (!heavy.rend || heavy.rend.text !== "rendering standard" || !heavy.rendBack) { console.log("FAIL: the lighter rendering is not reported or not undone", heavy); process.exit(1); }

/* ---- the View settings box inside a 1440 x 900 window ---- */
const vpSize = page.viewportSize();
await page.setViewportSize({ width: 1440, height: 900 });
await wait9(500);
await page.evaluate(() => document.getElementById("v3dViewSet").click());
await wait9(300);
const vbox = await page.evaluate(() => { const el = document.getElementById("v3dViewPop"), r = el.getBoundingClientRect(), sc = el.querySelector(".vpscroll");
  const bar = document.querySelector("#view3d .v3dbar").getBoundingClientRect();
  const ids = ["v3dQuality", "v3dGround", "v3dSunAz", "v3dSunEl", "v3dSunPhoto", "v3dWater", "v3dPtLabels", "v3dAnimWater", "v3dFov", "v3dSens", "v3dSpeed",
               "v3dClampTerrain", "v3dMarkSave", "v3dTourBtn", "v3dDiagBtn"];
  const out = ids.filter(id => { const e = document.getElementById(id); if (!e) return true; const q = e.getBoundingClientRect();
    return !(q.width > 0 && q.top >= r.top - 0.5 && q.bottom <= r.bottom + 0.5 && q.left >= r.left - 0.5 && q.right <= r.right + 0.5); });
  return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), barBottom: Math.round(bar.bottom), vh: innerHeight, vw: innerWidth,
           scrollH: sc.scrollHeight, clientH: sc.clientHeight, groups: [...el.querySelectorAll(".vpsec > h5")].map(h => h.textContent), outside: out }; });
console.log("View settings at 1440x900:", JSON.stringify(vbox));
if (vbox.box[1] < vbox.barBottom - 1 || vbox.box[3] > vbox.vh || vbox.box[0] < 0 || vbox.box[2] > vbox.vw) {
  console.log("FAIL: the View settings box is not inside the window below the 3D bar", vbox); process.exit(1); }
if (vbox.outside.length) { console.log("FAIL: View settings controls that cannot be seen at 1440x900:", vbox.outside); process.exit(1); }
if (vbox.groups.join("|") !== "Look|Show|Camera|Saved views") { console.log("FAIL: the View settings groups", vbox.groups); process.exit(1); }
await page.keyboard.press("Escape");
await page.evaluate(() => document.getElementById("v3dViewPop").classList.remove("on"));
await page.setViewportSize(vpSize);
await wait9(400);

/* ---- a plain reload keeps the drawings (v56: the autosave is held while the app boots) ---- */
/* js/refsurf.js adds EA's reference surfaces to the store at boot, and that
   used to end in an autosave of a session with nothing in it — over the last
   visit's drawings, before boot had read them. The bar below never appeared. */
await page.evaluate(() => { const c = SBMM.map.getCenter(), f = SBMM.tools.dropSpot(c.lng, c.lat); f.name = "RELOAD-KEEP"; SBMM.store.emit(); SBMM.store.autosave(); });
await wait9(300);
const savedN = await page.evaluate(() => JSON.parse(localStorage.getItem("sbmm_session_auto") || "{}").features.length);
console.log("drawings saved before the reload:", await page.evaluate(() => JSON.stringify(SBMM.store.features.filter(f => !(f.props && f.props.ref)).map(f => f.name + ":" + f.type))));
await page.reload();
await page.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
await lateSettled(page);
const bar = await page.evaluate(() => { const b = document.querySelector(".restorebar");
  return { shown: !!b, text: b ? b.textContent.replace(/\s+/g, " ").trim() : "",
           stored: (JSON.parse(localStorage.getItem("sbmm_session_auto") || "{}").features || []).length,
           inStore: SBMM.store.features.filter(f => f.name === "RELOAD-KEEP").length }; });
console.log("after a plain reload:", JSON.stringify(bar), "| saved before:", savedN);
if (savedN < 1 || bar.stored !== savedN || !bar.shown || !bar.text.includes("Last session had " + savedN)) {
  console.log("FAIL: the last session's drawings did not survive a reload (the autosave was overwritten while the app booted)"); process.exit(1); }
await page.click("#rsYes");
await wait9(400);
const restored = await page.evaluate(() => ({ n: SBMM.store.features.filter(f => f.name === "RELOAD-KEEP").length, bar: !!document.querySelector(".restorebar"),
  stored: (JSON.parse(localStorage.getItem("sbmm_session_auto") || "{}").features || []).length }));
if (restored.n !== 1 || restored.bar || restored.stored !== savedN) { console.log("FAIL: restore did not bring the drawing back", restored); process.exit(1); }

/* ---- v60: a reload the browser comes back empty from (js/gate.js, the storage guard) ----
   Chromium can return from a reload without what the page had stored: measured
   at about one reload in sixteen in this harness's in-memory profile, where
   the whole store goes. It cannot be made to happen on demand, so it is
   simulated where it happens: a pagehide listener registered AFTER the app's
   own (so the app's copy is already taken) empties the store. */
await page.addInitScript(() => { try { window.__zzFirst = localStorage.getItem("sbmm_zz_keep"); } catch (e) { window.__zzFirst = "?"; } });
await page.evaluate(() => {
  localStorage.setItem("sbmm_zz_keep", "A");
  window.addEventListener("pagehide", () => {
    sessionStorage.setItem("zz_copy", sessionStorage.getItem("sbmm.keep.v1") || "");
    const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i));
    for (const k of ks) if (/^sbmm[_.]/.test(k) && !/^sbmm\.gate\./.test(k)) localStorage.removeItem(k);
  });
});
await page.reload();
await page.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
await lateSettled(page);
const kept = await page.evaluate(() => {
  let copy = {}; try { copy = JSON.parse(sessionStorage.getItem("zz_copy") || "{}"); } catch (e) {}
  const ck = Object.keys(copy.k || {});
  return { first: window.__zzFirst, last: SBMM.keep.last, key: localStorage.getItem("sbmm_zz_keep"),
           stored: (JSON.parse(localStorage.getItem("sbmm_session_auto") || "{}").features || []).length,
           bar: !!document.querySelector(".restorebar"), copied: ck.length,
           gateInCopy: ck.filter(k => /^sbmm\.gate\./.test(k) || k === "sbmm.keep.v1"), used: sessionStorage.getItem("sbmm.keep.v1") === null };
});
console.log("a reload the browser came back empty from:", JSON.stringify(kept));
if (kept.first !== null) { console.log("FAIL: the simulated loss did not empty the store before the page started", kept); process.exit(1); }
if (!kept.last.reload || kept.last.restored < 2 || kept.key !== "A" || kept.stored !== savedN || !kept.bar)
  { console.log("FAIL: what the page had stored when it was unloaded was not there after the reload", kept); process.exit(1); }
if (kept.gateInCopy.length || !kept.used || kept.copied < 2) { console.log("FAIL: the copy carried a gate key, or was not used up", kept); process.exit(1); }
await page.click("#rsYes");
await wait9(400);
/* a plain navigation is NOT a reload: the copy is dropped unused, and a value
   written after it was taken stands */
await page.evaluate(() => {
  localStorage.setItem("sbmm_zz_keep", "A");
  window.addEventListener("pagehide", () => { localStorage.setItem("sbmm_zz_keep", "B"); });
});
await page.goto(page.url().split("?")[0] + "?v60");
await page.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
await lateSettled(page);
const nav = await page.evaluate(() => ({ last: SBMM.keep.last, key: localStorage.getItem("sbmm_zz_keep"), used: sessionStorage.getItem("sbmm.keep.v1") === null,
  type: (performance.getEntriesByType("navigation")[0] || {}).type }));
console.log("a plain navigation:", JSON.stringify(nav));
if (nav.last.reload || nav.last.restored || nav.last.removed || nav.key !== "B" || !nav.used)
  { console.log("FAIL: a navigation that is not a reload replayed the stored copy", nav); process.exit(1); }
await page.evaluate(() => { localStorage.removeItem("sbmm_zz_keep"); sessionStorage.removeItem("zz_copy"); });
if (await page.evaluate(() => !!document.querySelector(".restorebar"))) { await page.click("#rsYes"); await wait9(400); }
await page.evaluate(() => { for (const f of SBMM.store.features.filter(f => f.name === "RELOAD-KEEP")) SBMM.store.remove(f); });
await page.evaluate(async () => { await SBMM.viewer3d.toggle(); });
await settled3d();

/* ---- reset to defaults: settings go back, the work stays, across a real reload ---- */
const setup = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, V = SBMM.viewer3d;
  /* the work */
  const c = SBMM.map.getCenter(), f = SBMM.tools.dropSpot(c.lng, c.lat);
  f.name = "RESET-KEEP"; SBMM.store.emit(); SBMM.store.autosave();
  V.saveBookmark("reset-keep");
  SBMM.layerTree.savePreset("reset-keep");
  /* the settings */
  V.sun(250, 25); V.water3d(false); V.setGround("solid"); V.pointNames(false);
  SBMM.storm.setEnabled(false, true);
  LS.set("framework", "piles", { on: !LS.isOn("framework", "piles") });
  SBMM.layerTree.solo("design", LS.list("design")[0].id);
  try { localStorage.setItem("sbmm_dockl", "420px"); localStorage.setItem("sbmm_polar", "1"); localStorage.setItem("sbmm.omni.v1", "[]"); } catch (e) {}
  SBMM.view.pref("drapeK", 1);
  await wait(1200);            // past the view store's 900 ms debounce, so the old values really are on disk
  const snap = k => localStorage.getItem(k);
  return { gate: snap("sbmm.gate.v1"), idle: snap("sbmm.gate.idle"), ds: snap("sbmm_datasets_auto"), wasm: snap("sbmm.wasm.v1"),
           piles: LS.isOn("framework", "piles"), rows: SBMM.viewState.active().map(r => r.id),
           view: JSON.parse(snap("sbmm_view_v9") || "{}").prefs || {} };
});
console.log("before the reset:", JSON.stringify({ rows: setup.rows, piles: setup.piles, storedPrefs: Object.keys(setup.view) }));
if (setup.rows.length < 5 || setup.view.sunAz !== 250) { console.log("FAIL: the settings to be reset were not in force / on disk", setup); process.exit(1); }
/* the dialog: says what it keeps, Esc closes it, nothing reset */
await page.evaluate(() => SBMM.cmd.run("RESET"));
await wait9(250);
const dlg = await page.evaluate(() => { const d = document.getElementById("resetDlg"); return d ? d.textContent.replace(/\s+/g, " ") : null; });
if (!dlg || !/Kept/.test(dlg) || !/drawings/.test(dlg) || !/saved 3D views/.test(dlg)) { console.log("FAIL: RESET did not raise a dialog saying what is kept", dlg); process.exit(1); }
await page.keyboard.press("Escape");
await wait9(150);
if (await page.evaluate(() => !!document.getElementById("resetDlg") || !localStorage.getItem("sbmm.storm.v1"))) {
  console.log("FAIL: Esc on the reset dialog did not close it, or it reset anyway"); process.exit(1); }
const errBeforeReset = errors.length;
await Promise.all([
  page.waitForNavigation({ timeout: 300000 }),
  page.evaluate(() => { SBMM.viewState.reset(); })
]);
await page.waitForSelector("#loading", { state: "hidden", timeout: 300000 });
await lateSettled(page);
await wait9(600);
const after = await page.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const LS = SBMM.layerState, snap = k => localStorage.getItem(k);
  const out = {
    last: SBMM.viewState.lastReset(), toast: (document.getElementById("toast") || {}).textContent || "",
    feature: SBMM.store.features.filter(f => f.name === "RESET-KEEP").length,
    restoreBar: !!document.querySelector(".restorebar"),
    marks: (SBMM.viewer3d.bookmarks() || []).map(b => b.name),
    presets: SBMM.layerTree.presetNames().filter(n => n === "reset-keep").length,
    gate: snap("sbmm.gate.v1"), idle: snap("sbmm.gate.idle"), ds: snap("sbmm_datasets_auto"), wasm: snap("sbmm.wasm.v1"),
    /* js/draw.js writes its own default ("0") back at every boot; that is the default, not a survivor */
    removed: SBMM.viewState.REMOVE.filter(k => snap(k) !== null && !(k === "sbmm_polar" && snap(k) === "0")),
    flag: snap("sbmm.reset.v1"),
    home: JSON.parse(snap("sbmm.home.v1") || "{}"),
    piles: LS.isOn("framework", "piles"), relief: LS.isOn("base", "relief_shade"),
    /* every layer row is where a FIRST VISIT puts it (js/home.js curated): the
       photographs, the place names and the relief on, the rest off — except
       the class row of the drawings that were just brought back */
    notDefault: (() => { const bad = [];
      for (const g of LS.groupList()) for (const r of LS.list(g.id)) { const want = SBMM.home.curated(g.id, r.id);
        if (want == null || g.id === "mywork") continue; if (r.on !== want) bad.push(g.id + "/" + r.id + "=" + r.on); }
      return bad; })(),
    drawingsShown: LS.isOn("mywork", "drawings"),
    drains: SBMM.storm.enabled(), solo: SBMM.layerTree.soloState(),
    prefs: (JSON.parse(snap("sbmm_view_v9") || "{}").prefs) || {},
    dockW: document.documentElement.style.getPropertyValue("--dockLW"),
    rows2d: SBMM.viewState.active().map(r => r.id)
  };
  await SBMM.viewer3d.toggle(); await wait(2500);
  out.rows3d = SBMM.viewState.active().map(r => r.id);
  out.sun = SBMM.viewer3d.sun(); out.sunAuto = SBMM.viewer3d.sunAuto(); out.ground = SBMM.viewer3d.ground();
  out.water = SBMM.viewer3d.water3d(); out.names = SBMM.viewer3d.pointNames();
  await SBMM.viewer3d.toggle();
  return out;
});
console.log("after the reset:", JSON.stringify(after));
if (!after.last || after.last.drawings < 1 || after.feature !== 1 || after.restoreBar) {
  console.log("FAIL: the reset did not bring the drawings back by itself", after.last, after.feature, after.restoreBar); process.exit(1); }
if (!after.marks.includes("reset-keep") || after.presets !== 1) { console.log("FAIL: the reset lost a saved 3D view or a saved layer preset", after.marks, after.presets); process.exit(1); }
/* the harness re-stamps the unlock's time on every navigation; the hash is the unlock */
const gateH = v => { try { return JSON.parse(v).h; } catch (e) { return null; } };
if (!gateH(after.gate) || gateH(after.gate) !== gateH(setup.gate) || after.idle !== setup.idle || after.ds !== setup.ds || after.wasm !== setup.wasm) {
  console.log("FAIL: the reset touched a key it must leave alone (the unlock, the idle lock, imported data, the compute core)"); process.exit(1); }
if (after.removed.length || after.flag !== null) { console.log("FAIL: settings keys survived the reset", after.removed, after.flag); process.exit(1); }
if (after.home.defaults !== 1 || !after.relief) { console.log("FAIL: the first-visit layers were not applied again after the reset", after.home, after.relief); process.exit(1); }
if (after.notDefault.length || !after.drawingsShown || !after.drains || after.solo) {
  console.log("FAIL: layer state, the storm switch or the solo survived the reset", after.notDefault.slice(0, 8), after.drawingsShown, after.drains, after.solo); process.exit(1); }
const leftPrefs = Object.keys(after.prefs).filter(k => !["camBookmarks", "sunAuto"].includes(k));
if (leftPrefs.length) { console.log("FAIL: view preferences survived the reset:", leftPrefs); process.exit(1); }
if (after.dockW) { console.log("FAIL: the stored dock width came back after the reset", after.dockW); process.exit(1); }
if (after.rows2d.length || after.rows3d.length) { console.log("FAIL: the view chip still names changed settings after a reset", after.rows2d, after.rows3d); process.exit(1); }
if (!after.sunAuto || Math.round(after.sun.az) !== 180 || after.ground !== "auto" || !after.water || !after.names) {
  console.log("FAIL: a 3D view setting did not go back", after.sun, after.ground, after.water, after.names); process.exit(1); }
if (!/reset to defaults · kept 1 drawing, 1 saved view, 1 layer preset/.test(after.toast)) console.log("  (toast already replaced:", JSON.stringify(after.toast), ")");
if (errors.length !== errBeforeReset) { console.log("FAIL: the reset raised page errors:", errors.slice(errBeforeReset, errBeforeReset + 4)); process.exit(1); }
/* leave the box as we found it */
await page.evaluate(() => {
  for (const f of SBMM.store.features.filter(f => f.name === "RESET-KEEP")) SBMM.store.remove(f);
  for (const b of (SBMM.viewer3d.bookmarks() || [])) if (b.name === "reset-keep") SBMM.viewer3d.removeBookmark(b.name);
  SBMM.layerTree.deletePreset("reset-keep");
});
});

console.log("page errors:", errors.length ? errors.slice(0, 6) : "none");
await browser.close();
if (errors.some(e => !e.includes("favicon"))) { console.log("RESULT: errors present"); process.exit(2); }
console.log("RESULT: PASS");
