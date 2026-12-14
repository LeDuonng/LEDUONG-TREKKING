import './styles/app.css';
import { Capacitor } from '@capacitor/core';
import { AppStore, type AppTab } from './core/appStore';
import { createEl } from './core/sanitize';
import { initAndroidFileIntentHandler } from './native/androidIntentBridge';
import { TrackerController } from './tracker/trackerEngine';
import { showToast } from './ui/feedback';
import { createIconSvg, type IconName } from './ui/icons';
import { renderDashboardView } from './ui/views/dashboardView';
import { renderDataManagerView } from './ui/views/dataManagerView';
import { JournalAndStoryController } from './ui/views/journalView';
import type { MapWorkspaceController } from './ui/views/mapView';
import { SafetyViewController } from './ui/views/safetyView';
import { renderSettingsView } from './ui/views/settingsView';
import { OutdoorToolsController } from './ui/views/toolsView';
import { TrackerViewRenderer } from './ui/views/trackerView';
import { renderTrailHubView } from './ui/views/trailHubView';
import { renderTripManagerView } from './ui/views/tripManagerView';

const TABS: Array<{ id: AppTab; label: string; shortLabel: string; icon: IconName }> = [
  { id: 'dashboard', label: 'Tổng quan', shortLabel: 'Tổng quan', icon: 'compass' },
  { id: 'map', label: 'Bản đồ 2D/3D', shortLabel: 'Bản đồ', icon: 'map' },
  { id: 'tracker', label: 'Ghi hành trình', shortLabel: 'Tracker', icon: 'activity' },
  { id: 'trails', label: 'Cung đường', shortLabel: 'Cung đường', icon: 'mountain' },
  { id: 'trips', label: 'Lên kế hoạch', shortLabel: 'Chuyến đi', icon: 'trips' },
  { id: 'journal', label: 'Nhật ký', shortLabel: 'Nhật ký', icon: 'journal' },
  { id: 'safety', label: 'An toàn & SOS', shortLabel: 'SOS', icon: 'shield' },
  { id: 'tools', label: 'Công cụ thực địa', shortLabel: 'Công cụ', icon: 'wrench' },
  { id: 'data', label: 'Dữ liệu & Nhập file', shortLabel: 'Dữ liệu', icon: 'database' },
  { id: 'settings', label: 'Cài đặt & HyperOS', shortLabel: 'Cài đặt', icon: 'settings' }
];

const store = new AppStore();
const tracker = new TrackerController(store);
const trackerView = new TrackerViewRenderer(store, tracker);
const safetyView = new SafetyViewController(store, tracker);
const toolsView = new OutdoorToolsController(store, tracker);
(window as unknown as { __LDT_TRACKER__?: TrackerController }).__LDT_TRACKER__ = tracker;
let mapController: MapWorkspaceController | null = null;
const journalView = new JournalAndStoryController(store, async () =>
  mapController ? mapController.engine.captureSnapshotDataUrl() : null
);
let lastRenderedTab: AppTab | null = null;

async function getMapController(): Promise<MapWorkspaceController> {
  if (!mapController) {
    const mod = await import('./ui/views/mapView');
    mapController = new mod.MapWorkspaceController(store);
    (window as unknown as { __LDT_MAP__?: MapWorkspaceController }).__LDT_MAP__ = mapController;
  }
  return mapController;
}

function updateNetworkBadge(): void {
  const el = document.getElementById('net-badge');
  if (!el) return;
  const online = navigator.onLine;
  el.textContent = online ? 'Trực tuyến' : 'Offline (Lưu máy)';
  el.className = online
    ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
    : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
}

function renderNav(activeTab: AppTab): void {
  const sidebar = document.getElementById('desktop-nav');
  const mobileNav = document.getElementById('mobile-nav');
  if (sidebar) {
    sidebar.innerHTML = '';
    for (const tab of TABS) {
      const active = tab.id === activeTab;
      const btn = createEl(
        'button',
        `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition text-left ${
          active
            ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`
      );
      btn.type = 'button';
      btn.appendChild(createIconSvg(tab.icon, 'w-4 h-4 shrink-0'));
      btn.appendChild(createEl('span', '', tab.label));
      btn.onclick = () => store.setTab(tab.id);
      sidebar.appendChild(btn);
    }
  }
  if (mobileNav) {
    mobileNav.innerHTML = '';
    const primaryIds: AppTab[] = ['dashboard', 'map', 'tracker', 'trails', 'tools'];
    const mobileTabs = TABS.filter((tab) => primaryIds.includes(tab.id));
    for (const tab of mobileTabs) {
      const active = tab.id === activeTab;
      const btn = createEl(
        'button',
        `shrink-0 min-w-[62px] flex flex-col items-center justify-center py-1.5 px-1.5 rounded-xl text-[10px] font-bold transition ${
          active
            ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
            : 'text-slate-500 dark:text-slate-400'
        }`
      );
      btn.type = 'button';
      btn.appendChild(createIconSvg(tab.icon, 'w-4 h-4 mb-0.5'));
      btn.appendChild(createEl('span', 'truncate max-w-full', tab.shortLabel));
      btn.onclick = () => store.setTab(tab.id);
      mobileNav.appendChild(btn);
    }
    const moreActive = !primaryIds.includes(activeTab);
    const more = createEl(
      'button',
      `shrink-0 min-w-[50px] flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[10px] font-bold ${moreActive ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`
    );
    more.type = 'button';
    more.appendChild(createIconSvg('layers', 'w-5 h-5 mb-0.5'));
    more.appendChild(createEl('span', '', 'Thêm'));
    more.setAttribute('aria-label', 'Mở các chức năng khác');
    more.onclick = () => openMoreSheet(activeTab);
    mobileNav.appendChild(more);
  }
}

function openMoreSheet(activeTab: AppTab): void {
  const backdrop = document.getElementById('mobile-more-sheet');
  const items = document.getElementById('more-sheet-items');
  if (!backdrop || !items) return;
  items.innerHTML = '';
  const primary = new Set<AppTab>(['dashboard', 'map', 'tracker', 'trails', 'tools']);
  for (const tab of TABS.filter((item) => !primary.has(item.id))) {
    const button = createEl(`button`, `more-sheet-item ${tab.id === activeTab ? 'active' : ''}`);
    button.type = 'button';
    button.appendChild(createIconSvg(tab.icon, 'w-5 h-5 shrink-0'));
    button.appendChild(createEl('span', '', tab.shortLabel));
    button.onclick = () => {
      backdrop.classList.add('hidden');
      backdrop.setAttribute('aria-hidden', 'true');
      store.setTab(tab.id);
    };
    items.appendChild(button);
  }
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
}

function closeMoreSheet(): void {
  const backdrop = document.getElementById('mobile-more-sheet');
  backdrop?.classList.add('hidden');
  backdrop?.setAttribute('aria-hidden', 'true');
}

function renderActiveView(): void {
  renderNav(store.activeTab);
  const main = document.getElementById('main-view');
  if (!main) return;

  if (lastRenderedTab === 'map' && store.activeTab !== 'map') {
    mapController?.onLeaveMapTab();
  }
  if (lastRenderedTab === 'tracker' && store.activeTab !== 'tracker') {
    trackerView.unmount();
  }
  if (lastRenderedTab === 'tools' && store.activeTab !== 'tools') {
    toolsView.unmount();
  }
  if (lastRenderedTab === 'safety' && store.activeTab !== 'safety') {
    safetyView.unmount();
  }
  const stayOnMap = lastRenderedTab === 'map' && store.activeTab === 'map';
  lastRenderedTab = store.activeTab;

  switch (store.activeTab) {
    case 'dashboard':
      renderDashboardView(main, store);
      break;
    case 'map':
      void getMapController().then((ctrl) => {
        if (store.activeTab !== 'map') return;
        if (!stayOnMap || !document.getElementById('v3-map-canvas')) {
          ctrl.render(main);
        } else {
          ctrl.engine.setActiveData(store.getActiveTrail(), store.getActiveMountain());
        }
        ctrl.engine.setRecordedSegments(tracker.getSnapshot().segments);
      });
      break;
    case 'tracker':
      trackerView.mount(main);
      break;
    case 'trails':
      renderTrailHubView(main, store);
      break;
    case 'trips':
      renderTripManagerView(main, store);
      break;
    case 'journal':
      void journalView.render(main);
      break;
    case 'safety':
      void safetyView.render(main);
      break;
    case 'tools':
      toolsView.render(main);
      break;
    case 'data':
      renderDataManagerView(main, store);
      break;
    case 'settings':
      renderSettingsView(main, store);
      break;
  }
}

async function bootstrap(): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    document.documentElement.classList.add('native-android');
  }
  document.getElementById('close-more-sheet')?.addEventListener('click', closeMoreSheet);
  document.getElementById('mobile-more-sheet')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeMoreSheet();
  });
  document.getElementById('modal-close')?.addEventListener('click', () => {
    const modal = document.getElementById('app-modal');
    modal?.classList.add('hidden');
    modal?.setAttribute('aria-hidden', 'true');
  });
  store.subscribe(renderActiveView);
  window.addEventListener('online', updateNetworkBadge);
  window.addEventListener('offline', updateNetworkBadge);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && store.activeTab === 'map') {
      mapController?.engine.pauseFlythrough();
    }
  });
  updateNetworkBadge();

  try {
    await store.init();
    await tracker.restoreSession();
    const islandBar = document.getElementById('hyper-island-bar');
    const islandPill = document.getElementById('hyper-island-pill');
    const islandTag = document.getElementById('island-mode-tag');
    const islandDist = document.getElementById('island-dist');
    const islandTime = document.getElementById('island-time');
    const islandEle = document.getElementById('island-ele');
    islandPill?.addEventListener('click', () => store.setTab('tracker'));

    tracker.subscribe((snap) => {
      if (islandBar && islandPill) {
        if (snap.session.isRecording) {
          islandBar.classList.remove('hidden');
          const dot = islandPill.querySelector('.island-dot');
          if (dot) {
            dot.className = `island-dot ${snap.session.isPaused ? 'paused' : snap.session.isSimulated ? 'sim' : ''}`;
          }
          if (islandTag) islandTag.textContent = snap.session.isSimulated ? 'GIẢ LẬP' : snap.session.isPaused ? 'TẠM DỪNG' : 'GPS';
          if (islandDist) islandDist.textContent = `${(snap.stats.totalDistanceM / 1000).toFixed(2)} km`;
          if (islandTime) {
            const mins = Math.floor(snap.stats.movingTimeMs / 60000);
            const secs = Math.floor((snap.stats.movingTimeMs % 60000) / 1000);
            islandTime.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
          }
          if (islandEle) islandEle.textContent = snap.lastFix?.ele != null ? `${Math.round(snap.lastFix.ele)}m` : '--m';
        } else {
          islandBar.classList.add('hidden');
        }
      }
      if (store.activeTab === 'map' && mapController) {
        mapController.engine.setRecordedSegments(snap.segments);
        if (snap.lastFix) {
          mapController.engine.updateRealGps({
            lat: snap.lastFix.lat,
            lon: snap.lastFix.lon,
            altitude: snap.lastFix.ele,
            accuracy: snap.lastFix.accuracy,
            heading: snap.lastFix.heading,
            speedMs: snap.currentSpeedKmh / 3.6,
            timestamp: snap.lastFix.timestamp,
            sourceLabel: 'gnss'
          });
        }
      }
    });
    if (store.legacyMigrated) {
      showToast('Đã tự động chuyển dữ liệu từ V2.6.3 sang cấu trúc V3.', 'success');
    }
  } catch (err) {
    const main = document.getElementById('main-view');
    if (main) {
      main.innerHTML = '';
      const errBox = createEl('div', 'p-5 rounded-2xl bg-red-50 border border-red-300 text-red-900 text-sm');
      errBox.textContent = `Không thể khởi tạo cơ sở dữ liệu cục bộ: ${(err as Error).message}`;
      main.appendChild(errBox);
    }
    return;
  }

  // Handle Android Intent files opened from Zalo / Drive / Files / Share Sheet
  await initAndroidFileIntentHandler(async ({ name, bytes }) => {
    try {
      const lower = name.toLowerCase();
      if (lower.endsWith('.json') && !lower.endsWith('.geojson')) {
        const text = new TextDecoder('utf-8').decode(bytes);
        try {
          const res = await store.importBackupJsonText(text, false);
          store.setTab('data');
          showToast(`Đã nhập backup (${res.format.toUpperCase()}) từ tệp ${name}.`, 'success');
          return;
        } catch {
          // Fall through to GeoJSON if JSON is GeoJSON rather than backup
        }
      }
      const trail = await store.importRouteIntoMountain(
        {
          name,
          size: bytes.byteLength,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        },
        store.getActiveMountain()?.id ?? null
      );
      store.setTab('trails');
      showToast(`Đã mở tuyến "${trail.name}" từ ứng dụng ngoài.`, 'success');
    } catch (err) {
      showToast((err as Error).message || `Không thể mở tệp ${name}.`, 'error');
    }
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker registration failed:', err);
    });
  }
}

void bootstrap();
