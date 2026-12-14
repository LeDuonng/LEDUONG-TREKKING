import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const DIST_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/dist';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/.tmp_chrome_m1';

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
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
  '--remote-debugging-port=9231',
  `--user-data-dir=${PROFILE_DIR}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' });

async function waitForTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9231/json/list')).json();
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

  // 1. Cold start offline (external blocked)
  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  for (let i = 0; i < 30; i++) {
    const ready = await cdp.eval(`Boolean(document.querySelector('#main-view h2'))`);
    if (ready) break;
    await delay(150);
  }

  const coldStart = await cdp.eval(`(() => ({
    title: document.title,
    h2: document.querySelector('#main-view h2')?.textContent,
    bodyLen: document.body.innerText.length
  }))()`);
  assert.equal(coldStart.title, '▲ LE DUONG TREKKING');
  assert.ok(coldStart.bodyLen > 100);
  assert.equal(externalAttempts.length, 0, 'V3 must make ZERO external CDN requests on cold start');

  // 2. Navigate to Trail Hub & verify starter mountain + create second mountain ("Núi Dinh")
  await cdp.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('Trail Hub'));
    btn.click();
  })()`);
  await delay(200);
  await cdp.eval(`(() => {
    const addBtn = Array.from(document.querySelectorAll('#main-view button')).find(b => b.textContent.includes('Thêm Khu vực'));
    addBtn.click();
  })()`);
  await delay(150);
  await cdp.eval(`(() => {
    const inputs = document.querySelectorAll('#modal-body input');
    inputs[0].value = 'Núi Dinh';
    inputs[1].value = 'Tân Thành, Bà Rịa – Vũng Tàu';
    inputs[2].value = 'Bà Rịa – Vũng Tàu';
    inputs[3].value = '504';
    const saveBtn = Array.from(document.querySelectorAll('#modal-footer button')).find(b => b.textContent.includes('Tạo khu vực'));
    saveBtn.click();
  })()`);
  await delay(300);

  // 3. Switch to Settings and verify 4 themes
  await cdp.eval(`(() => {
    Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('Cài đặt')).click();
  })()`);
  await delay(200);
  await cdp.eval(`(() => {
    Array.from(document.querySelectorAll('#main-view button')).find(b => b.textContent.includes('OLED Battery Saver')).click();
  })()`);
  await delay(200);
  const oledActive = await cdp.eval(`document.documentElement.classList.contains('theme-oled')`);
  assert.equal(oledActive, true, 'OLED theme class must be applied');

  // 4. Reload offline and confirm persistence of Núi Dinh + OLED theme + starter Núi Bà Đen
  await cdp.send('Page.reload');
  await delay(600);
  await cdp.eval(`(() => {
    Array.from(document.querySelectorAll('#desktop-nav button')).find(b => b.textContent.includes('Trail Hub')).click();
  })()`);
  await delay(250);
  const persistedText = await cdp.eval(`document.getElementById('main-view').innerText`);
  assert.ok(persistedText.includes('Núi Bà Đen'), 'Starter mountain Núi Bà Đen must persist');
  assert.ok(persistedText.includes('Núi Dinh'), 'Created mountain Núi Dinh must persist after reload');
  assert.equal(await cdp.eval(`document.documentElement.classList.contains('theme-oled')`), true, 'Theme must persist after reload');
  assert.equal(runtimeErrors.length, 0, `Unexpected runtime errors: ${runtimeErrors.join('; ')}`);

  console.log(JSON.stringify({
    status: 'PASS',
    externalCdnRequests: externalAttempts.length,
    runtimeErrors: runtimeErrors.length,
    coldStartTitle: coldStart.title,
    persistedMountainsVerified: ['Núi Bà Đen', 'Núi Dinh'],
    oledThemePersisted: true
  }, null, 2));

  cdp.close();
} finally {
  chrome.kill();
  server.close();
  await delay(400);
  try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
