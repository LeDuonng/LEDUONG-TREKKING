import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const DIST_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/dist';
const ANDROID_ASSETS_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/android/app/src/main/assets/public';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/.tmp_chrome_m5';

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

function dirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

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
  '--remote-debugging-port=9237',
  `--user-data-dir=${PROFILE_DIR}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' });

async function waitForTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9237/json/list')).json();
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
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false
  });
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

  // 1. Cold start offline timing (Desktop 1440x900)
  const navStart = Date.now();
  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  for (let i = 0; i < 60; i++) {
    if (await cdp.eval(`Boolean(document.getElementById('desktop-nav')?.children.length === 10)`)) break;
    await delay(50);
  }
  const coldStartMs = Date.now() - navStart;
  assert.ok(coldStartMs < 2500, `Cold start took ${coldStartMs}ms (>= 2500ms budget)`);

  // 2. Verify all 10 tabs render cleanly on Desktop + test 4 theme modes in Settings
  const themeAndTabsCheck = await cdp.eval(`(async () => {
    const navButtons = Array.from(document.querySelectorAll('#desktop-nav button'));
    const visited = [];
    for (const btn of navButtons) {
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      visited.push(btn.textContent.trim());
    }
    // Now on Settings (tab 10): test Light -> Dark -> Outdoor High Contrast -> OLED
    const themeResults = [];
    for (const label of ['Light (Sáng chuẩn)', 'Dark (Tối dịu mắt)', 'Outdoor High Contrast', 'OLED Battery Saver']) {
      const b = Array.from(document.querySelectorAll('#main-view button')).find((x) => x.textContent.includes(label));
      b.click();
      await new Promise((r) => setTimeout(r, 60));
      themeResults.push(document.documentElement.className);
    }
    return { visitedCount: visited.length, themeResults };
  })()`);
  assert.equal(themeAndTabsCheck.visitedCount, 10);
  assert.equal(themeAndTabsCheck.themeResults.length, 4);

  // 3. Switch to Mobile viewport (390x844, Android mid/high portrait layout check)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true
  });
  await delay(150);
  const mobileCheck = await cdp.eval(`(async () => {
    const mobileBtns = Array.from(document.querySelectorAll('#mobile-nav button'));
    const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    mobileBtns[0].click();
    await new Promise((r) => setTimeout(r, 120));
    return {
      mobileTabCount: mobileBtns.length,
      noHorizontalOverflow: !overflowX,
      bodyTextLen: document.getElementById('main-view').innerText.length
    };
  })()`);
  assert.equal(mobileCheck.mobileTabCount, 10);
  assert.equal(mobileCheck.noHorizontalOverflow, true);
  assert.ok(mobileCheck.bodyTextLen > 50);

  // 4. Web Assets budget check (<= 50 MB base bundle)
  const distSizeMB = Number((dirSizeBytes(DIST_DIR) / (1024 * 1024)).toFixed(2));
  assert.ok(distSizeMB < 50, `dist size ${distSizeMB}MB exceeds 50MB budget`);

  assert.equal(externalAttempts.length, 0, `Unexpected external network calls: ${externalAttempts.join(', ')}`);
  assert.equal(runtimeErrors.length, 0, `Runtime errors: ${runtimeErrors.join('; ')}`);

  console.log('CHROME M5 FULL QA PASS', {
    coldStartMs,
    distSizeMB,
    androidAssetsSyncedExists: fs.existsSync(ANDROID_ASSETS_DIR),
    themeAndTabsCheck,
    mobileCheck
  });
  cdp.close();
} finally {
  chrome.kill();
  server.close();
  await delay(400);
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
}
