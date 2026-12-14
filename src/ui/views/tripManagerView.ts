import type { AppStore } from '../../core/appStore';
import { cleanPhone, cleanText, createEl } from '../../core/sanitize';
import type { ChecklistPriority, ScheduleItem, Trip, TripStatus } from '../../core/types';
import { generateSmartPackingPlan } from '../../planning/smartPacking';
import { buildTripQrPayload, buildTripShareSummaryText, renderQrToCanvas } from '../../planning/qrSharing';
import { fetchAndCacheWeather } from '../../weather/weatherCache';
import { openModal, showToast } from '../feedback';
import { createIconSvg } from '../icons';

const CATEGORIES = [
  'Trang phục',
  'Giày và phụ kiện',
  'Nước uống và thực phẩm',
  'Thiết bị điện tử',
  'Y tế và sơ cứu',
  'Giấy tờ và tài chính',
  'Dụng cụ an toàn',
  'Vật dụng cá nhân'
];

const TEAM_STATUSES = ['Đang chuẩn bị', 'Đã tập trung', 'Đang leo', 'Đã lên đỉnh', 'Đã xuống chân núi'];

function openCreateOrEditTripModal(store: AppStore, existing?: Trip): void {
  let nameIn!: HTMLInputElement;
  let mtnSel!: HTMLSelectElement;
  let trailSel!: HTMLSelectElement;
  let dateIn!: HTMLInputElement;
  let daysIn!: HTMLInputElement;
  let meetIn!: HTMLInputElement;
  let leaderIn!: HTMLInputElement;
  let emergIn!: HTMLInputElement;
  let rangerIn!: HTMLInputElement;
  let budgetIn!: HTMLInputElement;

  openModal({
    title: existing ? `Chỉnh sửa: ${existing.name}` : 'Tạo Chuyến đi mới (Multi-day)',
    buildBody: (body) => {
      const wrap = createEl('div', 'space-y-2.5 text-xs');
      const addInput = (label: string, placeholder: string, val = '', type = 'text') => {
        const g = createEl('div');
        g.appendChild(createEl('label', 'block font-bold mb-1', label));
        const i = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm');
        i.type = type;
        i.placeholder = placeholder;
        i.value = val;
        g.appendChild(i);
        wrap.appendChild(g);
        return i;
      };
      nameIn = addInput('Tên chuyến đi *', 'VD: Tà Năng – Phan Dũng 2N1Đ', existing?.name ?? '');

      const mg = createEl('div');
      mg.appendChild(createEl('label', 'block font-bold mb-1', 'Khu vực Núi'));
      mtnSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs');
      const noneOpt = createEl('option', '', '-- Chưa gắn núi --');
      noneOpt.value = '';
      mtnSel.appendChild(noneOpt);
      for (const m of store.mountains) {
        const opt = createEl('option', '', m.name);
        opt.value = m.id;
        if (m.id === (existing?.mountainId ?? store.getActiveMountain()?.id)) opt.selected = true;
        mtnSel.appendChild(opt);
      }
      mg.appendChild(mtnSel);
      wrap.appendChild(mg);

      const tg = createEl('div');
      tg.appendChild(createEl('label', 'block font-bold mb-1', 'Tuyến đường GPX/KML'));
      trailSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs');
      const tNone = createEl('option', '', '-- Chưa chọn tuyến --');
      tNone.value = '';
      trailSel.appendChild(tNone);
      for (const t of store.trails) {
        const opt = createEl('option', '', `${t.name} (${(t.distance2dMeters / 1000).toFixed(2)} km)`);
        opt.value = t.id;
        if (t.id === (existing?.trailId ?? store.getActiveTrail()?.id)) opt.selected = true;
        trailSel.appendChild(opt);
      }
      tg.appendChild(trailSel);
      wrap.appendChild(tg);

      dateIn = addInput('Ngày khởi hành', 'VD: 20/12/2026', existing?.date ?? '');
      daysIn = addInput('Số ngày (Multi-day)', '1', String(existing?.daysCount ?? 1), 'number');
      meetIn = addInput('Điểm tập trung (Meeting Point)', 'VD: Cổng chốt kiểm soát', existing?.meetingPoint ?? '');
      leaderIn = addInput('Trưởng đoàn (Leader)', 'Họ tên Leader', existing?.leaderName ?? '');
      emergIn = addInput('Liên hệ khẩn cấp', 'SĐT người thân / đội trưởng', existing?.emergencyContact ?? '');
      rangerIn = addInput('SĐT Chốt / BQL (nếu có)', 'Để trống nếu chưa xác minh', existing?.rangerPhone ?? '');
      budgetIn = addInput('Ngân sách dự kiến (VNĐ)', 'VD: 1500000', existing?.estimatedBudgetVnd != null ? String(existing.estimatedBudgetVnd) : '', 'number');
      body.appendChild(wrap);
    },
    buttons: [
      { text: 'Hủy' },
      {
        text: existing ? 'Lưu cập nhật' : 'Tạo chuyến đi',
        className: 'px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white',
        closeAfter: false,
        onClick: async () => {
          const name = nameIn.value.trim();
          if (!name) {
            showToast('Vui lòng nhập tên chuyến đi.', 'warning');
            return;
          }
          const daysCount = Math.max(1, Math.min(30, Math.round(Number(daysIn.value) || 1)));
          const budget = budgetIn.value.trim() !== '' ? Number(budgetIn.value) : null;
          if (existing) {
            const mtn = store.mountains.find((m) => m.id === mtnSel.value);
            await store.updateTrip({
              ...existing,
              name: cleanText(name, 120),
              mountainId: mtnSel.value || null,
              trailId: trailSel.value || null,
              location: mtn?.location || existing.location,
              date: cleanText(dateIn.value, 80),
              daysCount,
              meetingPoint: cleanText(meetIn.value, 160),
              leaderName: cleanText(leaderIn.value, 100),
              emergencyContact: cleanPhone(emergIn.value),
              rangerPhone: cleanPhone(rangerIn.value),
              estimatedBudgetVnd: budget !== null && Number.isFinite(budget) ? budget : null
            });
            showToast('Đã cập nhật thông tin chuyến đi.', 'success');
          } else {
            const created = await store.createTrip({
              name,
              mountainId: mtnSel.value || null,
              trailId: trailSel.value || null,
              date: dateIn.value.trim(),
              daysCount,
              audience: '',
              meetingPoint: meetIn.value.trim(),
              rangerPhone: rangerIn.value.trim()
            });
            await store.updateTrip({
              ...created,
              leaderName: cleanText(leaderIn.value, 100),
              emergencyContact: cleanPhone(emergIn.value),
              estimatedBudgetVnd: budget !== null && Number.isFinite(budget) ? budget : null
            });
            showToast(`Đã tạo chuyến đi "${name}".`, 'success');
          }
          document.getElementById('app-modal')?.classList.add('hidden');
        }
      }
    ]
  });
}


const SUGGESTED_GEAR_STORAGE_KEY = 'ldt_suggested_gear_v1';

const SUGGESTED_ESSENTIAL_GEAR: Array<{ group: string; items: string[] }> = [
  {
    group: 'Nước uống & Dinh dưỡng',
    items: [
      'Nước lọc (tối thiểu 1.5L – 2.5L cho cung 1 ngày)',
      'Nước điện giải / Viên sủi bù khoáng (Oresol)',
      'Thanh năng lượng, gel, kẹo gừng hoặc trái cây khô',
      'Bữa ăn gọn nhẹ (cơm nắm, bánh mì, xúc xích)'
    ]
  },
  {
    group: 'Trang phục & Bảo vệ',
    items: [
      'Giày trekking bám tốt (đế gai, đã đi quen chân)',
      'Áo mưa bộ gọn nhẹ hoặc áo khoác chống nước',
      'Áo giữ nhiệt / Áo gió nhẹ khi lên đỉnh hoặc nghỉ',
      'Găng tay bám đá, mũ rộng vành & kính râm',
      'Vớ (tất) trekking dự phòng 1 đôi'
    ]
  },
  {
    group: 'Chiếu sáng & An toàn',
    items: [
      'Đèn pin đội đầu (Headlamp) + pin dự phòng',
      'Còi cứu hộ 3 tiếng & Chăn giữ nhiệt khẩn cấp',
      'Bật lửa chống gió & Dao gấp đa năng nhỏ',
      'Bọc balo chống mưa & Túi zip chống nước cho điện thoại'
    ]
  },
  {
    group: 'Y tế cá nhân & Thiết bị',
    items: [
      'Băng cá nhân, băng thun, gạc vô trùng & cồn sát khuẩn',
      'Thuốc giảm đau, chống dị ứng, dầu gió, xịt chống vắt/muỗi',
      'Sạc dự phòng 10.000mAh+ & cáp sạc ngắn',
      'CCCD / Giấy tờ tùy thân & một ít tiền mặt'
    ]
  }
];

function renderSuggestedGearSection(container: HTMLElement): void {
  let checkedSet = new Set<string>();
  try {
    const raw = localStorage.getItem(SUGGESTED_GEAR_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) checkedSet = new Set(arr.map(String));
    }
  } catch {
    // ignore storage errors
  }

  const saveChecked = () => {
    try {
      localStorage.setItem(SUGGESTED_GEAR_STORAGE_KEY, JSON.stringify([...checkedSet]));
    } catch {
      // ignore
    }
  };

  const card = createEl(
    'section',
    'surface-card mt-4 rounded-2xl bg-white dark:bg-[#111A17] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3'
  );
  const head = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
  const titleWrap = createEl('div');
  titleWrap.appendChild(createEl('h3', 'font-bold text-base', 'Món đồ cần thiết gợi ý có thể đem theo'));
  titleWrap.appendChild(
    createEl(
      'p',
      'text-xs muted-text text-slate-500 dark:text-slate-400 mt-0.5',
      'Danh sách gợi ý tham khảo độc lập, không ảnh hưởng đến cân nặng balo hay các tính năng khác.'
    )
  );
  head.appendChild(titleWrap);

  const resetBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold', 'Bỏ chọn tất cả');
  resetBtn.type = 'button';
  head.appendChild(resetBtn);
  card.appendChild(head);

  const grid = createEl('div', 'grid grid-cols-1 md:grid-cols-2 gap-3');
  const checkboxes: HTMLInputElement[] = [];

  for (const grp of SUGGESTED_ESSENTIAL_GEAR) {
    const box = createEl('div', 'rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2');
    box.appendChild(createEl('h4', 'text-xs font-bold text-[#0B3B2E] dark:text-emerald-400', grp.group));
    for (const item of grp.items) {
      const row = createEl('label', 'flex items-start gap-2 text-xs leading-snug cursor-pointer select-none');
      const cb = createEl('input', 'mt-0.5 h-4 w-4 accent-[#0B3B2E] dark:accent-emerald-500 shrink-0');
      cb.type = 'checkbox';
      cb.checked = checkedSet.has(item);
      cb.onchange = () => {
        if (cb.checked) checkedSet.add(item);
        else checkedSet.delete(item);
        saveChecked();
      };
      checkboxes.push(cb);
      row.append(cb, createEl('span', '', item));
      box.appendChild(row);
    }
    grid.appendChild(box);
  }

  resetBtn.onclick = () => {
    checkedSet.clear();
    saveChecked();
    for (const cb of checkboxes) cb.checked = false;
  };

  card.appendChild(grid);
  container.appendChild(card);
}

export function renderTripManagerView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const header = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
  const hLeft = createEl('div');
  hLeft.appendChild(createEl('p', 'text-xs font-bold text-emerald-700 dark:text-emerald-400', 'MULTI-DAY TRIP PLANNER, TEAM & SMART PACKING'));
  hLeft.appendChild(createEl('h2', 'text-xl font-extrabold', 'Lập kế hoạch Chuyến đi, Hành trang & Đội nhóm'));
  header.appendChild(hLeft);

  const newBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5');
  newBtn.type = 'button';
  newBtn.appendChild(createIconSvg('plus', 'w-4 h-4'));
  newBtn.appendChild(createEl('span', '', 'Tạo chuyến đi mới'));
  newBtn.onclick = () => openCreateOrEditTripModal(store);
  header.appendChild(newBtn);
  container.appendChild(header);

  // Trip switcher pills
  const tripBar = createEl('div', 'flex flex-wrap gap-2');
  const activeTrip = store.getActiveTrip();
  for (const trip of store.trips) {
    const isSel = trip.id === activeTrip?.id;
    const btn = createEl(
      'button',
      `px-3 py-2 rounded-xl border text-xs font-bold transition ${
        isSel ? 'bg-emerald-600 text-white border-emerald-600' : 'surface-card bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`,
      `${trip.name} (${trip.daysCount}N)`
    );
    btn.type = 'button';
    btn.onclick = () => void store.selectTrip(trip.id);
    tripBar.appendChild(btn);
  }
  container.appendChild(tripBar);

  if (!activeTrip) {
    container.appendChild(createEl('p', 'text-xs muted-text text-slate-500 py-4', 'Chưa có chuyến đi nào. Nhấn "Tạo chuyến đi mới" để bắt đầu.'));
    renderSuggestedGearSection(container);
    return;
  }

  // Active Trip Meta + Weather Cache Panel
  const topGrid = createEl('div', 'grid grid-cols-1 lg:grid-cols-3 gap-4');
  const metaCard = createEl('div', 'lg:col-span-2 surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs');
  const mHead = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
  mHead.appendChild(createEl('h3', 'font-bold text-base', activeTrip.name));
  const mActs = createEl('div', 'flex flex-wrap gap-1.5');
  const editTripBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold', 'Sửa chuyến đi');
  editTripBtn.type = 'button';
  editTripBtn.onclick = () => openCreateOrEditTripModal(store, activeTrip);

  const statusSel = createEl('select', 'px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 font-bold');
  for (const st of ['Chưa bắt đầu', 'Đang chuẩn bị', 'Đang trekking', 'Đang nghỉ', 'Đã lên đỉnh', 'Đang xuống núi', 'Đã hoàn thành'] as TripStatus[]) {
    const o = createEl('option', '', st);
    o.value = st;
    if (st === activeTrip.status) o.selected = true;
    statusSel.appendChild(o);
  }
  statusSel.onchange = () => void store.updateTrip({ ...activeTrip, status: statusSel.value as TripStatus });

  mActs.append(editTripBtn, statusSel);
  mHead.appendChild(mActs);
  metaCard.appendChild(mHead);
  metaCard.appendChild(
    createEl(
      'div',
      'text-slate-600 dark:text-slate-300',
      `Địa điểm: ${activeTrip.location} • Ngày: ${activeTrip.date || 'Chưa định'} • ${activeTrip.daysCount} ngày • Điểm hẹn: ${activeTrip.meetingPoint || 'Chưa định'}`
    )
  );
  metaCard.appendChild(
    createEl(
      'div',
      'font-mono text-[11px] text-slate-500',
      `Leader: ${activeTrip.leaderName || 'Chưa rõ'} • Khẩn cấp: ${activeTrip.emergencyContact || activeTrip.rangerPhone || 'Chưa có'} • Ngân sách dự kiến: ${activeTrip.estimatedBudgetVnd != null ? `${activeTrip.estimatedBudgetVnd.toLocaleString('vi-VN')} đ` : 'Chưa nhập'}`
    )
  );
  topGrid.appendChild(metaCard);

  // Weather Online + Offline Cache Card (honest age + stale warning)
  const wCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs');
  const wHead = createEl('div', 'flex items-center justify-between');
  wHead.appendChild(createEl('h3', 'font-bold text-sm', 'Thời tiết (Online / Offline Cache)'));
  const wRefresh = createEl('button', 'text-emerald-700 dark:text-emerald-400 font-bold', 'Cập nhật');
  wRefresh.type = 'button';
  wRefresh.disabled = false;
  const wBody = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1', 'Đang kiểm tra cache thời tiết...');
  wHead.appendChild(wRefresh);
  wCard.append(wHead, wBody);

  const mtn = store.mountains.find((m) => m.id === activeTrip.mountainId) ?? store.getActiveMountain();
  const trail = store.trails.find((t) => t.id === activeTrip.trailId) ?? store.getActiveTrail();
  const wLat = mtn?.lat ?? trail?.segments[0]?.[0]?.lat ?? null;
  const wLon = mtn?.lon ?? trail?.segments[0]?.[0]?.lon ?? null;
  const hasWeatherCoords = wLat !== null && wLon !== null && Number.isFinite(wLat) && Number.isFinite(wLon);
  const wKey = `wx:${mtn?.id ?? activeTrip.mountainId ?? activeTrip.location}`;
  let cachedWeatherTempMax: number | null = null;
  let cachedWeatherRain: number | null = null;

  const loadWeather = async () => {
    if (!hasWeatherCoords) {
      wBody.textContent = 'Chưa có tọa độ xác thực cho địa điểm này. Hãy chọn một núi hoặc cung đường có tọa độ trước khi xem thời tiết.';
      return;
    }
    const res = await fetchAndCacheWeather(store.db, {
      key: wKey,
      locationName: mtn?.name ?? activeTrip.location,
      lat: wLat as number,
      lon: wLon as number
    });
    wBody.textContent = '';
    if (res.record) {
      cachedWeatherTempMax = res.record.dailyMaxC;
      cachedWeatherRain = res.record.rainProbPct;
      wBody.appendChild(
        createEl(
          'div',
          'font-mono text-base font-extrabold',
          `${res.record.currentTempC}°C (${res.record.dailyMinC}°–${res.record.dailyMaxC}°C) • Mưa ${res.record.rainProbPct}%`
        )
      );
      wBody.appendChild(
        createEl('div', '', `Độ ẩm ${res.record.humidityPct}% • Gió ${res.record.windKmh} km/h${res.record.hasThunderstormRisk ? ' • ⚠️ CẢNH BÁO DÔNG SÉT' : ''}`)
      );
      wBody.appendChild(createEl('div', `text-[11px] ${res.isStale ? 'text-amber-600 font-bold' : 'text-slate-500'}`, `${res.message} (${res.record.source})`));
    } else {
      wBody.appendChild(createEl('div', 'text-amber-700 dark:text-amber-300', res.message));
    }
  };
  wRefresh.onclick = () => void loadWeather();
  void loadWeather();
  topGrid.appendChild(wCard);
  container.appendChild(topGrid);

  // Smart Packing + Checklist + Multi-day Schedule + Team & QR Sharing
  const grid = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

  // Left: Smart Packing & Checklist
  const chkCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3');
  const chkHead = createEl('div', 'flex items-center justify-between');
  const packedGrams = activeTrip.checklist.reduce((s, c) => s + (c.packed ? c.qty * c.unitWeight : 0), 0);
  chkHead.appendChild(createEl('h3', 'font-bold text-sm', `Hành trang & Smart Packing (${((activeTrip.basePackWeightGrams + packedGrams) / 1000).toFixed(2)} kg)`));

  const smartBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-orange-600 text-white text-[11px] font-bold', 'Gợi ý Smart Packing');
  smartBtn.type = 'button';
  smartBtn.onclick = () => {
    const plan = generateSmartPackingPlan({
      distanceKm: trail ? trail.distance2dMeters / 1000 : 8,
      elevationGainM: trail?.eleGain ?? 500,
      daysCount: activeTrip.daysCount,
      overnightStay: activeTrip.daysCount > 1,
      memberCount: Math.max(1, activeTrip.teamMembers.length),
      weatherMaxTempC: cachedWeatherTempMax,
      rainProbPct: cachedWeatherRain
    });
    openModal({
      title: 'Smart Packing (Công thức minh bạch)',
      buildBody: (b) => {
        b.appendChild(createEl('p', 'text-xs font-mono bg-slate-100 dark:bg-slate-800 p-2.5 rounded-xl', plan.formulaExplanation));
        b.appendChild(createEl('p', 'text-[11px] text-amber-700 dark:text-amber-300 font-semibold', plan.disclaimer));
        const ul = createEl('ul', 'text-xs space-y-1 max-h-56 overflow-y-auto');
        for (const it of plan.suggestedItems) {
          ul.appendChild(createEl('li', '', `• [${it.category}] ${it.name} (SL: ${it.qty}, ~${it.qty * it.unitWeight}g)`));
        }
        b.appendChild(ul);
      },
      buttons: [
        { text: 'Đóng' },
        {
          text: 'Áp dụng vào Checklist',
          className: 'px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white',
          onClick: async () => {
            const added = await store.applyChecklistSuggestions(activeTrip.id, plan.suggestedItems);
            showToast(`Đã bổ sung ${added} vật dụng gợi ý vào Checklist.`, 'success');
          }
        }
      ]
    });
  };

  const addChkBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold', '+ Thêm đồ');
  addChkBtn.type = 'button';
  addChkBtn.onclick = () => {
    let nIn!: HTMLInputElement;
    let cSel!: HTMLSelectElement;
    let pSel!: HTMLSelectElement;
    let wIn!: HTMLInputElement;
    openModal({
      title: 'Thêm vật dụng',
      buildBody: (b) => {
        const w = createEl('div', 'space-y-2 text-xs');
        nIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm');
        nIn.placeholder = 'Tên vật dụng...';
        cSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        for (const cat of CATEGORIES) { const o = createEl('option', '', cat); o.value = cat; cSel.appendChild(o); }
        pSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        for (const pr of ['Bắt buộc', 'Khuyến nghị', 'Tùy chọn']) { const o = createEl('option', '', pr); o.value = pr; pSel.appendChild(o); }
        wIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
        wIn.type = 'number'; wIn.value = '200';
        w.append(nIn, cSel, pSel, wIn);
        b.appendChild(w);
      },
      buttons: [
        { text: 'Hủy' },
        {
          text: 'Lưu',
          className: 'px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white',
          onClick: async () => {
            if (!nIn.value.trim()) return;
            await store.addChecklistItem(activeTrip.id, {
              category: cSel.value,
              name: nIn.value.trim(),
              qty: 1,
              unitWeight: Math.max(0, Number(wIn.value) || 0),
              priority: pSel.value as ChecklistPriority,
              checked: false,
              packed: false,
              isWaterOrFood: cSel.value === 'Nước uống và thực phẩm'
            });
          }
        }
      ]
    });
  };
  const chkBtns = createEl('div', 'flex gap-1.5');
  chkBtns.append(smartBtn, addChkBtn);
  chkHead.appendChild(chkBtns);
  chkCard.appendChild(chkHead);

  if (!activeTrip.checklist.length) {
    chkCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Chưa có vật dụng. Bấm "Gợi ý Smart Packing" hoặc "+ Thêm đồ".'));
  } else {
    for (const item of activeTrip.checklist) {
      const row = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs');
      const left = createEl('label', 'flex items-center gap-2 min-w-0 flex-1 cursor-pointer');
      const cb = createEl('input', 'w-4 h-4 accent-emerald-600');
      cb.type = 'checkbox'; cb.checked = item.checked;
      cb.onchange = () => void store.toggleChecklistField(activeTrip.id, item.id, 'checked');
      left.append(cb, createEl('span', item.checked ? 'line-through text-slate-400 truncate' : 'font-semibold truncate', `${item.name} (${item.qty}×${item.unitWeight}g)`));

      const packLabel = createEl('label', 'flex items-center gap-1 text-[10px] shrink-0 cursor-pointer');
      const pb = createEl('input', 'w-4 h-4 accent-sky-600');
      pb.type = 'checkbox'; pb.checked = item.packed;
      pb.onchange = () => void store.toggleChecklistField(activeTrip.id, item.id, 'packed');
      packLabel.append(pb, createEl('span', '', 'Trong balo'));

      const rm = createEl('button', 'text-slate-400 hover:text-red-500 p-1');
      rm.type = 'button'; rm.appendChild(createIconSvg('trash', 'w-3.5 h-3.5'));
      rm.onclick = () => void store.removeChecklistItem(activeTrip.id, item.id);
      row.append(left, packLabel, rm);
      chkCard.appendChild(row);
    }
  }
  grid.appendChild(chkCard);

  // Right: Multi-day Itinerary + Team & QR Sharing
  const rightCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4');

  const schHead = createEl('div', 'flex items-center justify-between');
  schHead.appendChild(createEl('h3', 'font-bold text-sm', `Lịch trình Multi-day (${activeTrip.schedule.length} mốc)`));
  const addSchBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold', '+ Mốc lịch trình');
  addSchBtn.type = 'button';
  addSchBtn.onclick = () => {
    let dayIn!: HTMLInputElement;
    let kindSel!: HTMLSelectElement;
    let tIn!: HTMLInputElement;
    let ttlIn!: HTMLInputElement;
    openModal({
      title: 'Thêm mốc lịch trình',
      buildBody: (b) => {
        const w = createEl('div', 'space-y-2 text-xs');
        dayIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
        dayIn.type = 'number'; dayIn.min = '1'; dayIn.max = String(activeTrip.daysCount); dayIn.value = '1';
        kindSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        for (const [v, l] of [['general', 'Di chuyển'], ['checkpoint', 'Checkpoint'], ['rest', 'Điểm nghỉ'], ['camping', 'Cắm trại qua đêm']] as const) {
          const o = createEl('option', '', l); o.value = v; kindSel.appendChild(o);
        }
        tIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
        tIn.placeholder = 'VD: 06:00';
        ttlIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        ttlIn.placeholder = 'Hoạt động...';
        w.append(createEl('div', 'font-bold', 'Ngày thứ'), dayIn, createEl('div', 'font-bold', 'Loại mốc'), kindSel, createEl('div', 'font-bold', 'Giờ'), tIn, createEl('div', 'font-bold', 'Nội dung'), ttlIn);
        b.appendChild(w);
      },
      buttons: [
        { text: 'Hủy' },
        {
          text: 'Thêm',
          className: 'px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white',
          onClick: async () => {
            if (!ttlIn.value.trim()) return;
            await store.addScheduleItem(activeTrip.id, {
              day: Math.max(1, Number(dayIn.value) || 1),
              kind: kindSel.value as ScheduleItem['kind'],
              time: tIn.value.trim() || 'Tùy chỉnh',
              title: ttlIn.value.trim(),
              note: ''
            });
          }
        }
      ]
    });
  };
  schHead.appendChild(addSchBtn);
  rightCard.appendChild(schHead);

  for (const s of activeTrip.schedule) {
    const r = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2 text-xs');
    r.appendChild(createEl('span', 'px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono text-[10px] font-bold shrink-0', `N${s.day ?? 1}`));
    r.appendChild(createEl('span', 'font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0', s.time));
    r.appendChild(createEl('span', 'flex-1 truncate', s.title));
    const rm = createEl('button', 'text-slate-400 hover:text-red-500 p-1');
    rm.type = 'button'; rm.appendChild(createIconSvg('trash', 'w-3.5 h-3.5'));
    rm.onclick = () => void store.removeScheduleItem(activeTrip.id, s.id);
    r.appendChild(rm);
    rightCard.appendChild(r);
  }

  // Team Section + QR + Share Sheet
  const memHead = createEl('div', 'flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800');
  memHead.appendChild(createEl('h3', 'font-bold text-sm', `Đoàn (${activeTrip.teamMembers.length} người · Offline local)`));
  const memBtns = createEl('div', 'flex flex-wrap gap-1.5');

  const qrBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold', 'Chia sẻ QR');
  qrBtn.type = 'button';
  qrBtn.onclick = () => {
    openModal({
      title: `Mã QR Chuyến đi: ${activeTrip.name}`,
      buildBody: (b) => {
        const canvas = createEl('canvas', 'mx-auto rounded-xl border border-slate-200');
        b.appendChild(canvas);
        b.appendChild(createEl('p', 'text-[11px] text-slate-500 text-center', 'Quét mã QR để xem nhanh tóm tắt chuyến đi & danh sách đoàn offline.'));
        void renderQrToCanvas(canvas, buildTripQrPayload(activeTrip));
      },
      buttons: [{ text: 'Đóng' }]
    });
  };

  const shareBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-bold', 'Share Sheet');
  shareBtn.type = 'button';
  shareBtn.onclick = async () => {
    const txt = buildTripShareSummaryText(activeTrip);
    if (navigator.share) {
      try { await navigator.share({ title: activeTrip.name, text: txt }); return; } catch {}
    }
    try { await navigator.clipboard.writeText(txt); showToast('Đã sao chép tóm tắt chuyến đi!', 'success'); } catch {}
  };

  const addMemBtn = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold', '+ Thành viên');
  addMemBtn.type = 'button';
  addMemBtn.onclick = () => {
    let mName!: HTMLInputElement;
    let mRole!: HTMLSelectElement;
    let mPhone!: HTMLInputElement;
    let mTask!: HTMLInputElement;
    openModal({
      title: 'Thêm thành viên đoàn',
      buildBody: (b) => {
        const w = createEl('div', 'space-y-2 text-xs');
        mName = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        mName.placeholder = 'Họ tên *';
        mRole = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        for (const r of ['Thành viên', 'Leader / Dẫn đoàn', 'Chốt đoàn (Sweeper)', 'Y tế & Hậu cần']) {
          const o = createEl('option', '', r); o.value = r; mRole.appendChild(o);
        }
        mPhone = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
        mPhone.placeholder = 'Số điện thoại';
        mTask = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
        mTask.placeholder = 'Phân công nhiệm vụ (VD: Mang bộ đàm, giữ túi y tế)';
        w.append(mName, mRole, mPhone, mTask);
        b.appendChild(w);
      },
      buttons: [
        { text: 'Hủy' },
        {
          text: 'Lưu',
          className: 'px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white',
          onClick: async () => {
            if (!mName.value.trim()) return;
            await store.addTeamMember(activeTrip.id, {
              name: mName.value.trim(),
              role: mRole.value,
              phone: mPhone.value.trim(),
              emergencyContact: '',
              healthNote: '',
              taskAssignment: mTask.value.trim(),
              status: 'Đang chuẩn bị'
            });
          }
        }
      ]
    });
  };
  memBtns.append(qrBtn, shareBtn, addMemBtn);
  memHead.appendChild(memBtns);
  rightCard.appendChild(memHead);

  for (const m of activeTrip.teamMembers) {
    const r = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs');
    const info = createEl('div', 'min-w-0 flex-1');
    info.appendChild(createEl('div', 'font-bold truncate', `${m.name} • ${m.role}`));
    if (m.taskAssignment || m.phone) {
      info.appendChild(createEl('div', 'text-[11px] text-slate-500 truncate', `${m.phone ? `SĐT: ${m.phone}` : ''}${m.taskAssignment ? ` • Nhiệm vụ: ${m.taskAssignment}` : ''}`));
    }
    const stSel = createEl('select', 'rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-bold');
    for (const st of TEAM_STATUSES) {
      const o = createEl('option', '', st); o.value = st; if (m.status === st) o.selected = true; stSel.appendChild(o);
    }
    stSel.onchange = () => void store.updateMemberStatus(activeTrip.id, m.id, stSel.value);

    const rm = createEl('button', 'text-slate-400 hover:text-red-500 p-1');
    rm.type = 'button'; rm.appendChild(createIconSvg('trash', 'w-3.5 h-3.5'));
    rm.onclick = () => void store.removeTeamMember(activeTrip.id, m.id);
    r.append(info, stSel, rm);
    rightCard.appendChild(r);
  }

  grid.append(chkCard, rightCard);
  container.appendChild(grid);
  renderSuggestedGearSection(container);
}
