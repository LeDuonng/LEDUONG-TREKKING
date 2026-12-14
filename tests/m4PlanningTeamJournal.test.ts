import { describe, expect, it } from 'vitest';
import { computePersonalRecords, searchOfflineCatalog } from '../src/journal/analytics';
import { buildTripQrPayload, buildTripShareSummaryText } from '../src/planning/qrSharing';
import { generateSmartPackingPlan } from '../src/planning/smartPacking';
import { buildV3BackupPayload, parseBackupJson } from '../src/storage/backupV263';
import { DEFAULT_SETTINGS } from '../src/storage/database';
import type { CompletedTrack, JournalEntry, Mountain, Trail, Trip } from '../src/core/types';
import { describeWeatherAge } from '../src/weather/weatherCache';

describe('M4 Planning, Weather, Team & Journal', () => {
  it('computes transparent Smart Packing suggestions scaled by days, overnight, heat and rain', () => {
    const shortTrip = generateSmartPackingPlan({
      distanceKm: 6,
      elevationGainM: 400,
      daysCount: 1,
      overnightStay: false,
      memberCount: 2,
      weatherMaxTempC: 26,
      rainProbPct: 10
    });
    const hardOvernight = generateSmartPackingPlan({
      distanceKm: 24,
      elevationGainM: 1200,
      daysCount: 2,
      overnightStay: true,
      memberCount: 4,
      weatherMaxTempC: 34,
      rainProbPct: 75
    });

    expect(shortTrip.recommendedWaterLitersPerPerson).toBeGreaterThanOrEqual(1.8);
    expect(hardOvernight.recommendedWaterLitersPerPerson).toBeGreaterThan(shortTrip.recommendedWaterLitersPerPerson * 2);
    expect(hardOvernight.recommendedMealsPerPerson).toBe(5);
    expect(hardOvernight.recommendedPowerBankMah).toBe(20000);
    expect(hardOvernight.suggestedItems.some((x) => x.name.includes('Lều / Tarp'))).toBe(true);
    expect(hardOvernight.suggestedItems.some((x) => x.name.includes('xác suất mưa cao'))).toBe(true);
    expect(hardOvernight.disclaimer).toContain('tư vấn y tế');
  });

  it('classifies offline weather cache age honestly (fresh vs stale > 180 min)', () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    const fresh = describeWeatherAge('2026-12-14T11:15:00Z', now);
    expect(fresh.ageMinutes).toBe(45);
    expect(fresh.isStale).toBe(false);

    const stale = describeWeatherAge('2026-12-14T06:00:00Z', now);
    expect(stale.ageMinutes).toBe(360);
    expect(stale.isStale).toBe(true);
  });

  it('computes Personal Records and Offline Search results across mountains, POIs, trails and waypoints', () => {
    const tracks: CompletedTrack[] = [
      {
        id: 'trk-1',
        tripId: null,
        trailId: null,
        tripName: 'Cột Điện Bà Đen',
        location: 'Tây Ninh',
        finishedAt: '2026-01-01T10:00:00Z',
        movingTimeMs: 3 * 3600_000,
        restTimeMs: 3600_000,
        gpsGapTimeMs: 0,
        totalElapsedMs: 4 * 3600_000,
        restCount: 2,
        distanceMeters: 6200,
        eleGain: 880,
        maxEle: 986,
        segments: [],
        checkpoints: []
      },
      {
        id: 'trk-2',
        tripId: null,
        trailId: null,
        tripName: 'Tà Năng - Phan Dũng',
        location: 'Lâm Đồng - Bình Thuận',
        finishedAt: '2026-02-11T16:00:00Z',
        movingTimeMs: 8 * 3600_000,
        restTimeMs: 26 * 3600_000,
        gpsGapTimeMs: 0,
        totalElapsedMs: 34 * 3600_000,
        restCount: 6,
        distanceMeters: 35000,
        eleGain: 1450,
        maxEle: 1120,
        segments: [],
        checkpoints: []
      }
    ];

    const pr = computePersonalRecords(tracks);
    expect(pr.totalCompletedTrips).toBe(2);
    expect(pr.totalDistanceM).toBe(41200);
    expect(pr.longestTrack?.name).toBe('Tà Năng - Phan Dũng');
    expect(pr.highestEleTrack?.maxEleM).toBe(1120);
    expect(pr.biggestClimbTrack?.eleGainM).toBe(1450);
    expect(pr.fastestPaceTrack?.name).toBe('Tà Năng - Phan Dũng');

    const mountains: Mountain[] = [
      {
        id: 'm1',
        name: 'Núi Bà Đen',
        location: 'Tây Ninh',
        province: 'Tây Ninh',
        country: 'Việt Nam',
        lat: 11.3727,
        lon: 106.1676,
        elevationM: 986,
        description: '',
        difficulty: 'Trung bình',
        season: '11-4',
        accessInfo: '',
        safetyNotes: '',
        emergencyNotes: '',
        source: 'OSM',
        verifiedAt: null,
        pois: [{ id: 'p1', name: 'Suối Ma Thiên Lãnh', category: 'water', lat: 11.37, lon: 106.17, note: 'Kiểm tra mùa khô', verifiedAt: null }],
        references: [],
        createdAt: '',
        updatedAt: ''
      }
    ];
    const trails: Trail[] = [
      {
        id: 't1',
        mountainId: 'm1',
        name: 'Đường Cột Điện',
        difficulty: 'Trung bình',
        estimatedDurationMin: 240,
        segments: [],
        waypoints: [{ id: 'w1', name: 'Cột số 54', category: 'general', lat: 11.368, lon: 106.168, ele: 450, desc: 'Điểm nghỉ' }],
        distanceMeters: 6200,
        distance2dMeters: 6200,
        distance3dMeters: 6300,
        hasElevation: true,
        elevationQuality: 'provided',
        elevationSource: 'GPX',
        eleGain: 880,
        eleLoss: 870,
        minEle: 60,
        maxEle: 986,
        notes: '',
        source: 'GPX',
        verifiedAt: null,
        sourceFormat: 'gpx',
        createdAt: '',
        updatedAt: ''
      }
    ];

    expect(searchOfflineCatalog('Thiên Lãnh', mountains, trails).some((r) => r.kind === 'poi')).toBe(true);
    expect(searchOfflineCatalog('Cột số 54', mountains, trails).some((r) => r.kind === 'waypoint')).toBe(true);
    expect(searchOfflineCatalog('Cột Điện', mountains, trails).some((r) => r.kind === 'trail')).toBe(true);
  });

  it('builds valid compact Trip QR payload and preserves M4 trip/journal fields through V3 Backup', () => {
    const trip: Trip = {
      id: 'trip-m4',
      mountainId: 'mtn-1',
      trailId: 'trl-1',
      name: 'Chuyến M4 2N1Đ',
      location: 'Núi Chứa Chan',
      date: '2026-12-20',
      daysCount: 2,
      targetElevation: 837,
      audience: 'Nhóm Trekking',
      meetingPoint: 'Cổng chùa Gia Lào 05:30',
      leaderName: 'Lê Dương',
      emergencyContact: '0909123456',
      estimatedBudgetVnd: 1500000,
      status: 'Đang chuẩn bị',
      rangerPhone: '112',
      notes: 'Mang áo ấm',
      schedule: [
        { id: 's1', day: 1, time: '06:00', title: 'Xuất phát', kind: 'checkpoint', note: '' },
        { id: 's2', day: 2, time: '05:30', title: 'Đón bình minh đỉnh', kind: 'camping', note: '' }
      ],
      checklist: [],
      basePackWeightGrams: 1500,
      targetPackGrams: 6000,
      teamMembers: [
        { id: 'tm1', name: 'An', role: 'Leader', phone: '090111222', emergencyContact: '', healthNote: '', taskAssignment: 'Dẫn đoàn & bộ đàm', status: 'Đang chuẩn bị' }
      ],
      createdAt: '2026-12-14T00:00:00Z',
      updatedAt: '2026-12-14T00:00:00Z'
    };

    const journal: JournalEntry = {
      id: 'j1',
      tripId: 'trip-m4',
      title: 'Cắm trại đỉnh',
      notes: 'Gió nhẹ, trời trong',
      photoRefs: ['data:image/png;base64,iVBORw0KGgo='],
      videoRefs: [],
      incidents: '',
      createdAt: '2026-12-14T12:00:00Z'
    };

    const qrJson = JSON.parse(buildTripQrPayload(trip)) as { v: number; days: number; members: Array<{ n: string }> };
    expect(qrJson.v).toBe(3);
    expect(qrJson.days).toBe(2);
    expect(qrJson.members[0]?.n).toBe('An');
    expect(buildTripShareSummaryText(trip)).toContain('2 ngày');

    const payload = buildV3BackupPayload({
      settings: DEFAULT_SETTINGS,
      mountains: [],
      trails: [],
      trips: [trip],
      completedTracks: [],
      journalEntries: [journal]
    });
    const parsed = parseBackupJson(JSON.stringify(payload), DEFAULT_SETTINGS);
    expect(parsed.format).toBe('v3');
    expect(parsed.trips[0]?.daysCount).toBe(2);
    expect(parsed.trips[0]?.estimatedBudgetVnd).toBe(1500000);
    expect(parsed.trips[0]?.schedule[1]?.kind).toBe('camping');
    expect(parsed.trips[0]?.teamMembers[0]?.taskAssignment).toBe('Dẫn đoàn & bộ đàm');
    expect(parsed.journalEntries[0]?.photoRefs[0]).toContain('data:image/png');
  });
});
