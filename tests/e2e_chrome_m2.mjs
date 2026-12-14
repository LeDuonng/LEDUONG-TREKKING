import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const DIST_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/dist';
const M0_DATA_DIR = 'd:/PROJECT/LEDUONG TREKKING/m0-poc/offline-map-poc/data';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/.tmp_chrome_m2';
const REPORT_OUT = 'd:/PROJECT/LEDUONG TREKKING/v3/m2_chrome_offline_bench.json';

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.png': 'image/png',
  '.pmtiles': 'application/octet-stream'
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (reqPath === '/') reqPath = '/index.html';
      // Expose M0 PoC PMTiles cleanly for local offline upload/install simulation
      if (reqPath.startsWith('/_poc_pmtiles/')) {
        const fname = path.basename(reqPath);
        const fpath = path.join(M0_DATA_DIR, fname);
        if (!fs.existsSync(fpath)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        fs.createReadStream(fpath).pipe(res);
        return;
      }
      const filePath = path.join(DIST_DIR, path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, ''));
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  on(m, fn) {
    if (!this.listeners.has(m)) this.listeners.set(m, []);
    this.listeners.get(m).push(fn);
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text + ' ' + JSON.stringify(res.exceptionDetails.exception));
    }
    return res.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const { server, port } = await startStaticServer();
const baseUrl = `http://127.0.0.1:${port}`;
const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--remote-debugging-port=9233',
  `--user-data-dir=${PROFILE_DIR}`,
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1280,800',
  'about:blank'
], { stdio: 'ignore' });

async function waitForTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9233/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await delay(150);
  }
  throw new Error('Chrome CDP did not start');
}

try {
  const wsUrl = await waitForTarget();
  const cdp = new CdpClient(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  // Truly simulate Airplane Mode (navigator.onLine === false + external hosts blocked)
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(navigator, 'onLine', { get: () => false });"
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

  const externalAttempts = [];
  const runtimeErrors = [];
  cdp.on('Runtime.consoleAPICalled', (ev) => console.error('[chrome-console]', ev.type, ev.args.map(a => a.value ?? a.description).join(' ')));
  cdp.on('Runtime.exceptionThrown', (ev) => {
    const txt = ev.exceptionDetails?.text + ' ' + (ev.exceptionDetails?.exception?.description || '');
    console.error('[chrome-exception]', txt);
    runtimeErrors.push(txt);
  });
  cdp.on('Fetch.requestPaused', async (ev) => {
    const u = ev.request.url;
    if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
      await cdp.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => {});
    } else {
      console.error('[e2e] BLOCKED EXTERNAL:', u);
      externalAttempts.push(u);
      await cdp.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
    }
  });

  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('#main-view h2'))`)) break;
    await delay(150);
  }

  console.error('[e2e] opening Map tab...');
  await cdp.eval(`Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('Bản đồ')).click()`);
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`Boolean(window.__LDT_MAP__ && window.__LDT_MAP__.engine.getMapInstance())`)) break;
    await delay(150);
  }
  console.error('[e2e] map mounted, installing packs...');

  // Install local PMTiles raster + DEM packs offline using RegionPackManager & verify SHA-256
  const packResult = await cdp.eval(`(async () => {
    const ctrl = window.__LDT_MAP__;
    const resGrid = await fetch('/_poc_pmtiles/baden_poc_grid.pmtiles');
    const bufGrid = await resGrid.arrayBuffer();
    const p1 = await ctrl.packManager.installLocalPmtilesFile({
      file: { name: 'baden_poc_grid.pmtiles', size: bufGrid.byteLength, arrayBuffer: async () => bufGrid },
      name: 'Núi Bà Đen PoC Grid',
      kind: 'raster',
      bbox: [106.14, 11.35, 106.20, 11.40],
      source: 'M0 PoC Format Container',
      license: 'Test Fixture',
      attribution: 'PoC'
    });
    const resDem = await fetch('/_poc_pmtiles/baden_poc_dem.pmtiles');
    const bufDem = await resDem.arrayBuffer();
    const p2 = await ctrl.packManager.installLocalPmtilesFile({
      file: { name: 'baden_poc_dem.pmtiles', size: bufDem.byteLength, arrayBuffer: async () => bufDem },
      name: 'Núi Bà Đen PoC DEM',
      kind: 'dem',
      bbox: [106.14, 11.35, 106.20, 11.40],
      source: 'M0 PoC Format Container',
      license: 'Test Fixture',
      attribution: 'PoC'
    });
    await ctrl.engine.setQualityMode('balanced');
    ctrl.engine.toggle3D(true);
    ctrl.engine.setVerticalExaggeration(1.6);
    ctrl.engine.updateRealGps({
      lat: 11.3723, lon: 106.1666, altitude: 405, accuracy: 6, heading: 25, speedMs: 1.1,
      timestamp: Date.now(), sourceLabel: 'gnss'
    });
    const demRead = await ctrl.engine.readLocalDemAt(11.3723, 106.1666);
    const verified1 = await ctrl.packManager.verifyPackIntegrity(p1.manifest.id);
    const verified2 = await ctrl.packManager.verifyPackIntegrity(p2.manifest.id);
    return {
      gridShaOk: verified1.verifiedSha256,
      demShaOk: verified2.verifiedSha256,
      demReadEle: demRead.demEleM,
      demSlopeDeg: demRead.slopeDegrees,
      terrainEnabled: Boolean(ctrl.engine.getMapInstance().getTerrain()),
      exaggeration: ctrl.engine.exaggeration
    };
  })()`);
  console.error('[e2e] packs installed & dem verified:', JSON.stringify(packResult));

  assert.equal(packResult.gridShaOk, true);
  assert.equal(packResult.demShaOk, true);
  assert.equal(packResult.terrainEnabled, true);
  assert.equal(packResult.demReadEle, 0);

  // Run 3D Flythrough at 8x speed and collect real WebGL FPS / p95 / heap / HUD update counts
  await cdp.eval(`(() => {
    const ctrl = window.__LDT_MAP__;
    window.__M2_HEAP_BEFORE__ = performance.memory ? performance.memory.usedJSHeapSize : null;
    ctrl.engine.setFlythroughSpeed(8, 120);
    ctrl.engine.startFlythrough();
  })()`);
  await delay(3200);

  const flyBench = await cdp.eval(`(() => {
    const ctrl = window.__LDT_MAP__;
    ctrl.engine.stopFlythrough();
    const m = ctrl.engine.perf.getMetricsSummary();
    const heapAfter = performance.memory ? performance.memory.usedJSHeapSize : null;
    return {
      ...m,
      setDataCountDuringFly: ctrl.engine.setDataCountDuringFly,
      hudUpdateCountDuringFly: ctrl.engine.hudUpdateCountDuringFly,
      contextLostCount: ctrl.engine.contextLostCount,
      heapBeforeMB: window.__M2_HEAP_BEFORE__ ? Number((window.__M2_HEAP_BEFORE__ / 1048576).toFixed(2)) : null,
      heapAfterMB: heapAfter ? Number((heapAfter / 1048576).toFixed(2)) : null
    };
  })()`);

  assert.equal(externalAttempts.length, 0, 'Must have 0 external network requests');
  assert.equal(runtimeErrors.length, 0, `Runtime errors: ${runtimeErrors.join('; ')}`);
  assert.equal(flyBench.setDataCountDuringFly, 0);
  assert.equal(flyBench.contextLostCount, 0);
  assert.ok(flyBench.frames > 30);

  const finalReport = {
    executedAt: new Date().toISOString(),
    environment: 'Windows Desktop Headless Chrome WebGL (NOT real Android device)',
    status: 'PASS',
    externalRequests: externalAttempts.length,
    runtimeErrors: runtimeErrors.length,
    offline3dAndDemCheck: packResult,
    flythroughBenchmark: flyBench
  };
  fs.writeFileSync(REPORT_OUT, JSON.stringify(finalReport, null, 2), 'utf8');
  console.log(JSON.stringify(finalReport, null, 2));

  cdp.close();
} finally {
  chrome.kill();
  server.close();
  await delay(400);
  try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
