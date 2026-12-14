import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const DIST_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/dist';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/.tmp_chrome_m3';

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
  '.png': 'image/png'
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (reqPath === '/') reqPath = '/index.html';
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
  '--remote-debugging-port=9235',
  `--user-data-dir=${PROFILE_DIR}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' });

async function waitForTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9235/json/list')).json();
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
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(navigator, 'onLine', { get: () => false });"
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

  const externalAttempts = [];
  const runtimeErrors = [];
  cdp.on('Runtime.exceptionThrown', (ev) => runtimeErrors.push(ev.exceptionDetails?.text || 'exception'));
  cdp.on('Fetch.requestPaused', async (ev) => {
    const u = ev.request.url;
    if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
      await cdp.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => {});
    } else {
      externalAttempts.push(u);
      await cdp.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
    }
  });

  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`Boolean(window.__LDT_TRACKER__)`)) break;
    await delay(150);
  }

  // 1. Simulate GPS recording + gap + poor accuracy + duplicate timestamp -> reload recovery -> atomic finish
  const preReload = await cdp.eval(`(async () => {
    const trk = window.__LDT_TRACKER__;
    trk.autoPauseEnabled = false;
    await trk.startTracking('HIGH_ACCURACY');
    const sid = trk.session.sessionId;
    const t0 = 1765700000000;
    // Segment 1: 600m walk
    for (let i = 0; i < 60; i++) {
      await trk.processRawSample({
        sessionId: sid, segmentId: 1,
        lat: 11.3636 + i * 0.0001, lon: 106.1665, altitude: 50 + i * 2,
        accuracy: 5, verticalAccuracy: null, speed: 1.1, bearing: 0,
        timestampMs: t0 + i * 10000, provider: 'test-replay', syncedToJs: true
      });
    }
    // Duplicate timestamp & poor accuracy (>45m)
    await trk.processRawSample({
      sessionId: sid, segmentId: 1,
      lat: 11.3636, lon: 106.1665, altitude: 50, accuracy: 5,
      verticalAccuracy: null, speed: 1, bearing: 0,
      timestampMs: t0, provider: 'test-replay', syncedToJs: true
    });
    await trk.processRawSample({
      sessionId: sid, segmentId: 1,
      lat: 11.9999, lon: 106.9999, altitude: 50, accuracy: 80,
      verticalAccuracy: null, speed: 0, bearing: 0,
      timestampMs: t0 + 600000, provider: 'test-replay', syncedToJs: true
    });
    // 60s gap -> Segment 2: ~500m
    for (let i = 0; i < 50; i++) {
      await trk.processRawSample({
        sessionId: sid, segmentId: 2,
        lat: 11.3700 + i * 0.0001, lon: 106.1665, altitude: 170 + i * 2,
        accuracy: 5, verticalAccuracy: null, speed: 1.1, bearing: 0,
        timestampMs: t0 + 665000 + i * 10000, provider: 'test-replay', syncedToJs: true
      });
    }
    const snap = trk.getSnapshot();
    return {
      sessionId: sid,
      distanceMeters: Number(snap.stats.totalDistanceM.toFixed(2)),
      segments: snap.segments.length,
      splitsCount: snap.stats.splits.length
    };
  })()`);

  assert.equal(preReload.segments, 2);
  assert.ok(preReload.distanceMeters > 1000);

  // 2. Reload page offline (simulating WebView process restart) & verify exact DB recovery
  await cdp.send('Page.reload');
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`Boolean(window.__LDT_TRACKER__ && window.__LDT_TRACKER__.session.isRecording)`)) break;
    await delay(150);
  }

  const postReload = await cdp.eval(`(async () => {
    const trk = window.__LDT_TRACKER__;
    const snap = trk.getSnapshot();
    const rep = await trk.finishTracking();
    return {
      recoveredDistanceMeters: Number(snap.stats.totalDistanceM.toFixed(2)),
      recoveredSegments: snap.segments.length,
      completedReportId: rep.id,
      sessionClearedAfterFinish: !trk.session.isRecording
    };
  })()`);

  assert.equal(postReload.recoveredDistanceMeters, preReload.distanceMeters, 'Recovered distance must match pre-reload exactly');
  assert.equal(postReload.recoveredSegments, 2);
  assert.equal(postReload.sessionClearedAfterFinish, true);

  // 3. Visit Safety Center & Outdoor Tools tabs offline
  await cdp.eval(`Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('An toàn')).click()`);
  await delay(250);
  const safetyText = await cdp.eval(`document.getElementById('main-view').innerText`);
  assert.ok(safetyText.includes('Xiaomi / Redmi / POCO'));
  assert.ok(safetyText.includes('Kiểm tra Sẵn sàng Xuất phát'));

  await cdp.eval(`Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('Outdoor Tools')).click()`);
  await delay(250);
  const toolsText = await cdp.eval(`document.getElementById('main-view').innerText`);
  assert.ok(toolsText.includes('UTM (WGS84)'));
  assert.ok(toolsText.includes('Mặt trời mọc'));

  assert.equal(externalAttempts.length, 0, 'Must have 0 external network requests');
  assert.equal(runtimeErrors.length, 0, `Runtime errors: ${runtimeErrors.join('; ')}`);

  console.log(JSON.stringify({
    status: 'PASS',
    externalRequests: externalAttempts.length,
    runtimeErrors: runtimeErrors.length,
    preReloadDistanceM: preReload.distanceMeters,
    postReloadDistanceM: postReload.recoveredDistanceMeters,
    parityDeltaM: Math.abs(postReload.recoveredDistanceMeters - preReload.distanceMeters),
    segments: postReload.recoveredSegments,
    atomicFinishClearedSession: postReload.sessionClearedAfterFinish,
    safetyAndToolsVerified: true
  }, null, 2));

  cdp.close();
} finally {
  chrome.kill();
  server.close();
  await delay(400);
  try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
