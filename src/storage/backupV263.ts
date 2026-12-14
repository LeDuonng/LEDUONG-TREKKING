import { clampNumber, cleanPhone, cleanText, isValidLatLon, safeId } from '../core/sanitize';
import type {
  AppSettings,
  ChecklistItem,
  CompletedTrack,
  GeoPoint,
  JournalEntry,
  Mountain,
  ScheduleItem,
  TeamMember,
  TrackCheckpoint,
  Trail,
  Trip,
  TripStatus,
  V3BackupPayload
} from '../core/types';
import { computeSegmentsMetrics } from '../geo/geoMath';
import { MAX_ROUTE_POINTS } from '../geo/parsers';
import { DEFAULT_SETTINGS } from './database';

export const MAX_BACKUP_BYTES = 80 * 1024 * 1024;

const ALLOWED_CHECKLIST_CATEGORIES = [
  'Trang phục',
  'Giày và phụ kiện',
  'Nước uống và thực phẩm',
  'Thiết bị điện tử',
  'Y tế và sơ cứu',
  'Giấy tờ và tài chính',
  'Dụng cụ an toàn',
  'Vật dụng cá nhân'
];

const ALLOWED_TEAM_STATUSES = [
  'Đang chuẩn bị',
  'Đã tập trung',
  'Đang leo',
  'Đã lên đỉnh',
  'Đã xuống chân núi'
];

const ALLOWED_TRIP_STATUSES: TripStatus[] = [
  'Chưa bắt đầu',
  'Đang chuẩn bị',
  'Đang trekking',
  'Đang nghỉ',
  'Đã lên đỉnh',
  'Đang xuống núi',
  'Đã hoàn thành'
];

function sanitizeSegments(rawSegmentsInput: unknown, rawPointsInput: unknown, maxPoints = MAX_ROUTE_POINTS): GeoPoint[][] {
  const rawSegments: unknown[] = Array.isArray(rawSegmentsInput) && rawSegmentsInput.length
    ? rawSegmentsInput
    : (Array.isArray(rawPointsInput) ? [rawPointsInput] : []);

  let pointBudget = 0;
  const out: GeoPoint[][] = [];
  for (const rawSeg of rawSegments.slice(0, 2000)) {
    if (!Array.isArray(rawSeg) || pointBudget >= maxPoints) continue;
    const seg: GeoPoint[] = [];
    for (const rawPt of rawSeg) {
      if (pointBudget >= maxPoints) break;
      if (!rawPt || typeof rawPt !== 'object') continue;
      const pt = rawPt as Record<string, unknown>;
      if (!isValidLatLon(pt.lat, pt.lon)) continue;
      const lat = Number(pt.lat);
      const lon = Number(pt.lon);
      const ele = pt.ele !== null && pt.ele !== undefined && pt.ele !== '' && Number.isFinite(Number(pt.ele))
        ? Number(pt.ele)
        : null;
      const ts = pt.timestamp !== null && pt.timestamp !== undefined && pt.timestamp !== '' && Number.isFinite(Number(pt.timestamp))
        ? Number(pt.timestamp)
        : null;
      const acc = pt.accuracy !== null && pt.accuracy !== undefined && pt.accuracy !== '' && Number.isFinite(Number(pt.accuracy))
        ? Number(pt.accuracy)
        : null;
      const spd = pt.speedKmh !== null && pt.speedKmh !== undefined && pt.speedKmh !== '' && Number.isFinite(Number(pt.speedKmh))
        ? Number(pt.speedKmh)
        : null;
      seg.push({ lat, lon, ele, timestamp: ts, accuracy: acc, speedKmh: spd });
      pointBudget++;
    }
    if (seg.length) out.push(seg);
  }
  return out;
}

export function buildV3BackupPayload(input: {
  settings: AppSettings;
  mountains: Mountain[];
  trails: Trail[];
  trips: Trip[];
  completedTracks: CompletedTrack[];
  journalEntries: JournalEntry[];
}): V3BackupPayload {
  return {
    schema: 'le-duong-trekking-v3',
    backupVersion: '3.0.0-m1',
    dbVersion: 1,
    exportedAt: new Date().toISOString(),
    settings: input.settings,
    mountains: input.mountains,
    trails: input.trails,
    trips: input.trips,
    completedTracks: input.completedTracks,
    journalEntries: input.journalEntries
  };
}

export interface ParsedBackupImportResult {
  format: 'v3' | 'v263';
  mountains: Mountain[];
  trails: Trail[];
  trips: Trip[];
  completedTracks: CompletedTrack[];
  journalEntries: JournalEntry[];
  settings: AppSettings;
}

export function parseBackupJson(jsonText: string, currentSettings: AppSettings): ParsedBackupImportResult {
  if (new Blob([jsonText]).size > MAX_BACKUP_BYTES) {
    throw new Error('Tệp sao lưu vượt quá giới hạn 80MB.');
  }
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Cấu trúc tệp sao lưu JSON không hợp lệ.');
  }

  // Case 1: Native V3 Backup
  if (parsed.schema === 'le-duong-trekking-v3') {
    const mountains = Array.isArray(parsed.mountains) ? (parsed.mountains as Mountain[]) : [];
    const trails = Array.isArray(parsed.trails) ? (parsed.trails as Trail[]) : [];
    const trips = Array.isArray(parsed.trips) ? (parsed.trips as Trip[]) : [];
    const completedTracks = Array.isArray(parsed.completedTracks) ? (parsed.completedTracks as CompletedTrack[]) : [];
    const journalEntries = Array.isArray(parsed.journalEntries) ? (parsed.journalEntries as JournalEntry[]) : [];
    const incomingSettings = (parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}) as Partial<AppSettings>;

    // Re-sanitize all segments & strings safely
    const safeMountains: Mountain[] = mountains.slice(0, 500).map((m) => ({
      ...m,
      id: safeId(m.id, 'mtn'),
      name: cleanText(m.name, 120) || 'Núi chưa đặt tên',
      location: cleanText(m.location, 160),
      province: cleanText(m.province, 80),
      country: cleanText(m.country, 80) || 'Việt Nam',
      description: cleanText(m.description, 1000),
      difficulty: cleanText(m.difficulty, 60) || 'Chưa xác minh',
      season: cleanText(m.season, 120) || 'Chưa xác minh',
      accessInfo: cleanText(m.accessInfo, 500) || 'Chưa xác minh',
      safetyNotes: cleanText(m.safetyNotes, 1000),
      emergencyNotes: cleanText(m.emergencyNotes, 500),
      source: cleanText(m.source, 200) || 'Người dùng nhập',
      verifiedAt: m.verifiedAt ? cleanText(m.verifiedAt, 40) : null,
      pois: Array.isArray(m.pois) ? m.pois.slice(0, 500) : [],
      references: Array.isArray(m.references) ? m.references.slice(0, 50) : [],
      createdAt: cleanText(m.createdAt, 40) || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    const safeTrails: Trail[] = trails.slice(0, 2000).map((t) => {
      const segments = sanitizeSegments(t.segments, (t as unknown as { points?: unknown }).points);
      const metrics = computeSegmentsMetrics(segments);
      return {
        ...t,
        id: safeId(t.id, 'trl'),
        mountainId: safeId(t.mountainId, 'mtn'),
        name: cleanText(t.name, 140) || 'Tuyến đường',
        difficulty: cleanText(t.difficulty, 60) || 'Chưa xác minh',
        segments,
        waypoints: Array.isArray(t.waypoints) ? t.waypoints.slice(0, 5000) : [],
        distanceMeters: metrics.distance2dMeters,
        distance2dMeters: metrics.distance2dMeters,
        distance3dMeters: metrics.distance3dMeters,
        hasElevation: metrics.hasElevation,
        eleGain: metrics.eleGain,
        eleLoss: metrics.eleLoss,
        minEle: metrics.minEle,
        maxEle: metrics.maxEle,
        notes: cleanText(t.notes, 1000),
        source: cleanText(t.source, 200) || 'Người dùng nhập',
        verifiedAt: t.verifiedAt ? cleanText(t.verifiedAt, 40) : null,
        createdAt: cleanText(t.createdAt, 40) || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    });

    return {
      format: 'v3',
      mountains: safeMountains,
      trails: safeTrails,
      trips: trips.slice(0, 1000),
      completedTracks: completedTracks.slice(0, 1000),
      journalEntries: journalEntries.slice(0, 2000),
      settings: {
        ...DEFAULT_SETTINGS,
        ...currentSettings,
        ...incomingSettings
      }
    };
  }

  // Case 2: Legacy V2.6.3 (or V2.x) JSON Backup
  const recognizedLegacy = ['tripInfo', 'schedule', 'checklist', 'teamMembers', 'gpxRoutes', 'completedTracks'].some((k) =>
    Object.prototype.hasOwnProperty.call(parsed, k)
  );
  if (!recognizedLegacy) {
    throw new Error('Không nhận diện được định dạng sao lưu V2.6.3 hoặc V3 hợp lệ.');
  }

  const nowIso = new Date().toISOString();
  const tripInfoRaw = (parsed.tripInfo && typeof parsed.tripInfo === 'object' && !Array.isArray(parsed.tripInfo)
    ? parsed.tripInfo
    : {}) as Record<string, unknown>;

  const tripLocation = cleanText(tripInfoRaw.location, 160) || 'Khu vực nhập từ V2.6.3';
  const inferredMtnName = tripLocation.split(',')[0]?.trim() || cleanText(tripInfoRaw.name, 100) || 'Khu vực V2.6.3';
  const mountainId = `mtn-v263-${Date.now()}`;

  const importedMountain: Mountain = {
    id: mountainId,
    name: inferredMtnName,
    location: tripLocation,
    province: cleanText(tripLocation.split(',')[1] ?? '', 80) || 'Chưa xác minh',
    country: 'Việt Nam',
    lat: null,
    lon: null,
    elevationM: Number.isFinite(Number(tripInfoRaw.targetElevation))
      ? clampNumber(tripInfoRaw.targetElevation, 0, 10000, 0)
      : null,
    description: `Nhập từ bản sao lưu V2.6.3 (${cleanText(parsed.backupVersion, 20) || '2.x'}).`,
    difficulty: 'Chưa xác minh',
    season: 'Chưa xác minh',
    accessInfo: 'Chưa xác minh',
    safetyNotes: '',
    emergencyNotes: cleanPhone(tripInfoRaw.rangerPhone) ? `Số liên hệ từ backup V2.6.3: ${cleanPhone(tripInfoRaw.rangerPhone)}` : '',
    references: [],
    pois: [],
    source: 'Backup JSON V2.6.3',
    verifiedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  const importedTrails: Trail[] = [];
  const routeIdMap = new Map<string, string>();
  if (Array.isArray(parsed.gpxRoutes)) {
    for (const [idx, rawItem] of parsed.gpxRoutes.slice(0, 50).entries()) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const r = rawItem as Record<string, unknown>;
      const segments = sanitizeSegments(r.segments, r.points);
      const ptsCount = segments.reduce((s, seg) => s + seg.length, 0);
      if (ptsCount < 1 && (!Array.isArray(r.waypoints) || r.waypoints.length === 0)) continue;

      const metrics = computeSegmentsMetrics(segments);
      const trailId = `trl-v263-${Date.now()}-${idx}`;
      const oldId = cleanText(r.id, 100);
      if (oldId) routeIdMap.set(oldId, trailId);

      // Update mountain center from first trail point if missing
      const firstPt = segments[0]?.[0];
      if (firstPt && importedMountain.lat === null) {
        importedMountain.lat = firstPt.lat;
        importedMountain.lon = firstPt.lon;
      }

      const waypoints = Array.isArray(r.waypoints)
        ? r.waypoints.slice(0, 2000).map((w) => {
            const wo = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>;
            if (!isValidLatLon(wo.lat, wo.lon)) return null;
            return {
              lat: Number(wo.lat),
              lon: Number(wo.lon),
              ele: wo.ele != null && Number.isFinite(Number(wo.ele)) ? Number(wo.ele) : null,
              name: cleanText(wo.name, 120) || 'Điểm mốc',
              desc: cleanText(wo.desc, 300)
            };
          }).filter((x): x is NonNullable<typeof x> => x !== null)
        : [];

      const rawMetaDesc = cleanText(r.metadataDesc, 500);
      const rawEleSrc = cleanText(r.elevationSource, 240);
      const isRef = r.elevationQuality === 'reference' || /OpenTopoMap|đường đồng mức|enriched/i.test(`${rawEleSrc} ${rawMetaDesc}`);

      importedTrails.push({
        id: trailId,
        mountainId,
        name: cleanText(r.name, 140) || `Tuyến GPX V2.6.3 #${idx + 1}`,
        difficulty: 'Chưa xác minh',
        estimatedDurationMin: null,
        distanceMeters: metrics.distance2dMeters,
        distance2dMeters: metrics.distance2dMeters,
        distance3dMeters: metrics.distance3dMeters,
        hasElevation: metrics.hasElevation,
        elevationQuality: !metrics.hasElevation ? 'unknown' : (isRef ? 'reference' : 'provided'),
        elevationSource: rawEleSrc || (metrics.hasElevation ? 'Từ backup V2.6.3 (nguồn chưa xác minh)' : 'Không có dữ liệu độ cao'),
        eleGain: metrics.eleGain,
        eleLoss: metrics.eleLoss,
        minEle: metrics.minEle,
        maxEle: metrics.maxEle,
        segments,
        waypoints,
        notes: rawMetaDesc,
        source: 'Backup JSON V2.6.3',
        verifiedAt: null,
        sourceFormat: 'v263-import',
        createdAt: cleanText(r.createdAt, 40) || nowIso,
        updatedAt: nowIso
      });
    }
  }

  const activeOldGpxId = typeof parsed.activeGpxId === 'string' ? parsed.activeGpxId : '';
  const mappedActiveTrailId = routeIdMap.get(activeOldGpxId) ?? importedTrails[0]?.id ?? null;

  const schedule: ScheduleItem[] = Array.isArray(parsed.schedule)
    ? parsed.schedule.slice(0, 200).map((raw, i) => {
        const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        return {
          id: `sch-v263-${Date.now()}-${i}`,
          day: 1,
          time: cleanText(s.time, 40),
          title: cleanText(s.title, 120),
          note: cleanText(s.note, 500)
        };
      }).filter((x) => x.title.length > 0)
    : [];

  const checklist: ChecklistItem[] = Array.isArray(parsed.checklist)
    ? parsed.checklist.slice(0, 500).map((raw, i) => {
        const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const category = ALLOWED_CHECKLIST_CATEGORIES.includes(String(c.category))
          ? String(c.category)
          : 'Vật dụng cá nhân';
        const priority = (['Bắt buộc', 'Khuyến nghị', 'Tùy chọn'] as const).includes(c.priority as 'Bắt buộc')
          ? (c.priority as 'Bắt buộc' | 'Khuyến nghị' | 'Tùy chọn')
          : 'Tùy chọn';
        return {
          id: `chk-v263-${Date.now()}-${i}`,
          category,
          name: cleanText(c.name, 140) || 'Vật dụng chưa đặt tên',
          qty: Math.round(clampNumber(c.qty, 1, 999, 1)),
          unitWeight: Math.round(clampNumber(c.unitWeight, 0, 100000, 0)),
          priority,
          checked: Boolean(c.checked),
          packed: Boolean(c.packed),
          isWaterOrFood: Boolean(c.isWaterOrFood) || category === 'Nước uống và thực phẩm'
        };
      })
    : [];

  const teamMembers: TeamMember[] = Array.isArray(parsed.teamMembers)
    ? parsed.teamMembers.slice(0, 100).map((raw, i) => {
        const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        return {
          id: `mem-v263-${Date.now()}-${i}`,
          name: cleanText(m.name, 100) || 'Thành viên',
          role: cleanText(m.role, 60) || 'Thành viên',
          phone: cleanPhone(m.phone),
          emergencyContact: cleanPhone(m.emergencyContact),
          healthNote: cleanText(m.healthNote, 300),
          status: ALLOWED_TEAM_STATUSES.includes(String(m.status)) ? String(m.status) : 'Đang chuẩn bị'
        };
      })
    : [];

  let basePackWeightGrams = 0;
  let targetPackGrams = 3000;
  if (typeof parsed.basePackWeightGrams === 'number') {
    if (typeof parsed.targetPackGrams === 'number') {
      basePackWeightGrams = Math.round(clampNumber(parsed.basePackWeightGrams, 0, 30000, 0));
      targetPackGrams = Math.round(clampNumber(parsed.targetPackGrams, 0, 50000, 3000));
    } else {
      targetPackGrams = Math.round(clampNumber(parsed.basePackWeightGrams, 0, 50000, 3000));
      basePackWeightGrams = 0;
    }
  }

  const tripStatus = ALLOWED_TRIP_STATUSES.includes(tripInfoRaw.status as TripStatus)
    ? (tripInfoRaw.status as TripStatus)
    : 'Đang chuẩn bị';

  const tripId = `trip-v263-${Date.now()}`;
  const importedTrip: Trip = {
    id: tripId,
    mountainId,
    trailId: mappedActiveTrailId,
    name: cleanText(tripInfoRaw.name, 120) || 'Chuyến đi nhập từ V2.6.3',
    location: tripLocation,
    date: cleanText(tripInfoRaw.date, 80) || '',
    daysCount: 1,
    targetElevation: Number.isFinite(Number(tripInfoRaw.targetElevation))
      ? clampNumber(tripInfoRaw.targetElevation, 0, 10000, 0)
      : null,
    audience: cleanText(tripInfoRaw.audience, 120),
    status: tripStatus,
    meetingPoint: '',
    leaderName: teamMembers.find((m) => /leader/i.test(m.role))?.name ?? '',
    emergencyContact: '',
    rangerPhone: cleanPhone(tripInfoRaw.rangerPhone),
    estimatedBudgetVnd: null,
    notes: 'Được nhập tự động từ bản sao lưu JSON V2.6.3.',
    schedule,
    checklist,
    basePackWeightGrams,
    targetPackGrams,
    teamMembers,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  const completedTracks: CompletedTrack[] = Array.isArray(parsed.completedTracks)
    ? parsed.completedTracks.slice(0, 500).map((raw, idx) => {
        const rep = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const segments = sanitizeSegments(rep.segments, rep.points);
        const checkpoints: TrackCheckpoint[] = Array.isArray(rep.checkpoints)
          ? rep.checkpoints.slice(0, 2000).map((cpRaw, ci) => {
              const cp = (cpRaw && typeof cpRaw === 'object' ? cpRaw : {}) as Record<string, unknown>;
              const validType = (['rest', 'photo', 'hazard', 'checkpoint', 'waypoint', 'note'] as const).includes(cp.type as 'note')
                ? (cp.type as TrackCheckpoint['type'])
                : 'note';
              return {
                id: safeId(cp.id, `cp-${ci}`),
                type: validType,
                label: cleanText(cp.label, 120) || 'Mốc hành trình',
                note: cleanText(cp.note, 500),
                lat: isValidLatLon(cp.lat, cp.lon) ? Number(cp.lat) : null,
                lon: isValidLatLon(cp.lat, cp.lon) ? Number(cp.lon) : null,
                ele: cp.ele != null && Number.isFinite(Number(cp.ele)) ? Number(cp.ele) : null,
                timestamp: cp.timestamp != null && Number.isFinite(Number(cp.timestamp)) ? Number(cp.timestamp) : Date.now()
              };
            })
          : [];
        return {
          id: safeId(rep.id, `rep-v263-${idx}`),
          tripId,
          trailId: mappedActiveTrailId,
          tripName: cleanText(rep.tripName, 120) || importedTrip.name,
          location: cleanText(rep.location, 160) || tripLocation,
          finishedAt: cleanText(rep.finishedAt, 40) || nowIso,
          movingTimeMs: clampNumber(rep.movingTimeMs, 0, 1_000_000_000, 0),
          restTimeMs: clampNumber(rep.restTimeMs, 0, 1_000_000_000, 0),
          gpsGapTimeMs: clampNumber(rep.gpsGapTimeMs, 0, 1_000_000_000, 0),
          totalElapsedMs: clampNumber(rep.totalElapsedMs, 0, 1_000_000_000, 0),
          restCount: Math.round(clampNumber(rep.restCount, 0, 10000, 0)),
          distanceMeters: clampNumber(rep.distanceMeters, 0, 10_000_000, 0),
          maxEle: rep.maxEle != null && Number.isFinite(Number(rep.maxEle)) ? clampNumber(rep.maxEle, -500, 10000, 0) : null,
          eleGain: rep.eleGain != null && Number.isFinite(Number(rep.eleGain)) ? clampNumber(rep.eleGain, 0, 100000, 0) : null,
          segments,
          checkpoints
        };
      })
    : [];

  return {
    format: 'v263',
    mountains: [importedMountain],
    trails: importedTrails,
    trips: [importedTrip],
    completedTracks,
    journalEntries: [],
    settings: {
      ...currentSettings,
      activeMountainId: mountainId,
      activeTrailId: mappedActiveTrailId,
      activeTripId: tripId
    }
  };
}
