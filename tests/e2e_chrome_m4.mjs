import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const DIST_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/dist';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE_DIR = 'd:/PROJECT/LEDUONG TREKKING/v3/.tmp_chrome_m4';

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
  '--remote-debugging-port=9236',
  `--user-data-dir=${PROFILE_DIR}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' });

async function waitForTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9236/json/list')).json();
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
    if (await cdp.eval(`Boolean(document.getElementById('desktop-nav')?.children.length)`)) break;
    await delay(150);
  }

  // 1. Open Trip Planner ('5. Chuyến đi'), test Offline Weather notice, Smart Packing -> Checklist, Team + QR canvas
  const tripChecks = await cdp.eval(`(async () => {
    const navBtn = Array.from(document.querySelectorAll('#desktop-nav button')).find((b) => b.textContent.includes('Chuyến đi'));
    navBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    const txt = document.getElementById('main-view').innerText;

    // Open Smart Packing modal and apply suggested items
    const smartBtn = Array.from(document.querySelectorAll('#main-view button')).find((b) => b.textContent.includes('Smart Packing'));
    smartBtn.click();
    await new Promise((r) => setTimeout(r, 150));
    const modalText = document.getElementById('app-modal').innerText;
    const applyBtn = Array.from(document.querySelectorAll('#app-modal button')).find((b) => b.textContent.includes('Áp dụng'));
    applyBtn.click();
    await new Promise((r) => setTimeout(r, 200));

    // Open QR Team Share modal
    const qrBtn = Array.from(document.querySelectorAll('#main-view button')).find((b) => b.textContent.includes('Chia sẻ QR'));
    qrBtn.click();
    await new Promise((r) => setTimeout(r, 300));
    const qrCanvas = document.querySelector('#app-modal canvas');
    const qrPixels = qrCanvas ? Array.from(qrCanvas.getContext('2d').getImageData(0, 0, qrCanvas.width, qrCanvas.height).data).filter((v, idx) => idx % 4 === 0 && v < 100).length : 0;
    const closeQr = Array.from(document.querySelectorAll('#app-modal button')).find((b) => b.textContent === 'Đóng');
    closeQr?.click();

    return {
      hasWeatherOffline: txt.includes('Đang Offline') || txt.includes('Thời tiết'),
      hasBudgetField: txt.includes('Ngân sách') || txt.includes('Leader'),
      smartModalFormula: modalText.includes('Công thức') && modalText.includes('y tế'),
      qrWidth: qrCanvas?.width || 0,
      qrDarkPixels: qrPixels
    };
  })()`);

  assert.equal(tripChecks.hasWeatherOffline, true);
  assert.equal(tripChecks.hasBudgetField, true);
  assert.equal(tripChecks.smartModalFormula, true);
  assert.equal(tripChecks.qrWidth, 240);
  assert.ok(tripChecks.qrDarkPixels > 1000, `Expected real QR dark modules, got ${tripChecks.qrDarkPixels}`);

  // 2. Open Journal & Story Maker tab ('6. Nhật ký & Story')
  const journalChecks = await cdp.eval(`(async () => {
    const navBtn = Array.from(document.querySelectorAll('#desktop-nav button')).find((b) => b.textContent.includes('Nhật ký'));
    navBtn.click();
    await new Promise((r) => setTimeout(r, 300));
    const main = document.getElementById('main-view');

    // Test Offline Search
    const searchInput = Array.from(main.querySelectorAll('input')).find((i) => i.placeholder.includes('Tìm kiếm Offline'));
    searchInput.value = 'Bà Đen';
    searchInput.dispatchEvent(new Event('input'));
    const searchResultsCount = searchInput.nextElementSibling?.children.length || 0;

    // Test Story Maker 9:16 -> 1:1 -> 16:9 canvas dims & PNG blob
    const ratioSelect = main.querySelector('select');
    const storyCanvas = main.querySelector('canvas');
    const dim916 = storyCanvas.width + 'x' + storyCanvas.height;
    ratioSelect.value = '1:1';
    ratioSelect.dispatchEvent(new Event('change'));
    const dim11 = storyCanvas.width + 'x' + storyCanvas.height;
    ratioSelect.value = '16:9';
    ratioSelect.dispatchEvent(new Event('change'));
    const dim169 = storyCanvas.width + 'x' + storyCanvas.height;

    const blobSize = await new Promise((res) => storyCanvas.toBlob((b) => res(b ? b.size : 0), 'image/png'));

    // Save a Journal entry
    const jTitle = Array.from(main.querySelectorAll('input')).find((i) => i.placeholder.includes('Tiêu đề nhật ký'));
    const jNote = main.querySelector('textarea');
    jTitle.value = 'Ghi chú thực địa M4';
    jNote.value = 'Chạy offline 100%, đã lưu dữ liệu.';
    const saveJBtn = Array.from(main.querySelectorAll('button')).find((b) => b.textContent === 'Lưu Nhật ký');
    saveJBtn.click();
    await new Promise((r) => setTimeout(r, 250));

    return {
      searchResultsCount,
      dim916,
      dim11,
      dim169,
      blobSize,
      journalSavedVisible: document.getElementById('main-view').innerText.includes('Ghi chú thực địa M4'),
      hasComparisonCard: document.getElementById('main-view').innerText.includes('So sánh Tuyến')
    };
  })()`);

  assert.ok(journalChecks.searchResultsCount >= 1);
  assert.equal(journalChecks.dim916, '1080x1920');
  assert.equal(journalChecks.dim11, '1080x1080');
  assert.equal(journalChecks.dim169, '1920x1080');
  assert.ok(journalChecks.blobSize > 2000, `Expected valid PNG blob >2KB, got ${journalChecks.blobSize}`);
  assert.equal(journalChecks.journalSavedVisible, true);
  assert.equal(journalChecks.hasComparisonCard, true);

  // 3. Reload offline and confirm Journal entry & Checklist edits survived in IndexedDB
  await cdp.send('Page.reload', {});
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`Boolean(document.getElementById('desktop-nav')?.children.length)`)) break;
    await delay(150);
  }
  const afterReload = await cdp.eval(`(async () => {
    const navBtn = Array.from(document.querySelectorAll('#desktop-nav button')).find((b) => b.textContent.includes('Nhật ký'));
    navBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    return document.getElementById('main-view').innerText.includes('Ghi chú thực địa M4');
  })()`);
  assert.equal(afterReload, true);

  assert.equal(externalAttempts.length, 0, `Unexpected external network calls: ${externalAttempts.join(', ')}`);
  assert.equal(runtimeErrors.length, 0, `Runtime errors: ${runtimeErrors.join('; ')}`);

  console.log('CHROME M4 OFFLINE E2E PASS', { tripChecks, journalChecks, afterReload });
  cdp.close();
} finally {
  chrome.kill();
  server.close();
  await delay(400);
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
}
