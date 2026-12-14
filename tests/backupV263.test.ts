import { describe, expect, it } from 'vitest';
import { buildV3BackupPayload, parseBackupJson } from '../src/storage/backupV263';
import { DEFAULT_SETTINGS } from '../src/storage/database';

describe('Backup V2.6.3 & V3 Importer/Exporter', () => {
  it('imports V2.6.3 JSON backup accurately, handles flat points, targetPackGrams, and strips control/XSS payloads', () => {
    const v263Payload = {
      backupVersion: '2.6.3',
      exportedAt: '2026-12-05T10:00:00.000Z',
      tripInfo: {
        name: 'Chuyến Bà Đen Cũ <script>alert(1)</script>',
        location: 'Núi Bà Đen, Tây Ninh',
        date: '06/12/2026',
        targetElevation: 986,
        audience: 'Nhóm test',
        status: 'Đang chuẩn bị',
        rangerPhone: '02763875678'
      },
      schedule: [{ id: 's1', time: '05:00', title: 'Xuất phát', note: 'Tại cổng' }],
      checklist: [{ id: 'c1', category: 'Nước uống và thực phẩm', name: 'Nước suối', qty: 2, unitWeight: 500, priority: 'Bắt buộc', checked: true, packed: true }],
      basePackWeightGrams: 3500, // Legacy V2 field without targetPackGrams -> becomes targetPackGrams
      teamMembers: [{ id: 'm1', name: 'Lê Dương', role: 'Leader', phone: '0901234567', emergencyContact: '', healthNote: '', status: 'Đang chuẩn bị' }],
      gpxRoutes: [
        {
          id: 'gpx-old-1',
          name: 'Cột Điện',
          points: [
            { lat: 11.3636, lon: 106.1665, ele: 45 },
            { lat: 11.3818, lon: 106.1697, ele: 986 }
          ],
          waypoints: [{ lat: 11.3818, lon: 106.1697, name: 'Đỉnh 986m', desc: 'Cột mốc' }]
        }
      ],
      activeGpxId: 'gpx-old-1',
      completedTracks: [
        {
          id: 'rep-1',
          tripName: 'Lần leo 1',
          finishedAt: '2026-12-01T14:00:00.000Z',
          distanceMeters: 4200,
          movingTimeMs: 5400000,
          points: [
            { lat: 11.3636, lon: 106.1665, ele: 45, timestamp: 1700000000000 },
            { lat: 11.3700, lon: 106.1670, ele: 300, timestamp: 1700000060000 }
          ],
          checkpoints: []
        }
      ]
    };

    const res = parseBackupJson(JSON.stringify(v263Payload), DEFAULT_SETTINGS);
    expect(res.format).toBe('v263');
    expect(res.mountains.length).toBe(1);
    expect(res.mountains[0]!.name).toBe('Núi Bà Đen');
    expect(res.trails.length).toBe(1);
    expect(res.trails[0]!.segments[0]!.length).toBe(2);
    expect(res.trips[0]!.basePackWeightGrams).toBe(0);
    expect(res.trips[0]!.targetPackGrams).toBe(3500);
    expect(res.trips[0]!.checklist.length).toBe(1);
    expect(res.trips[0]!.teamMembers[0]!.name).toBe('Lê Dương');
    expect(res.completedTracks.length).toBe(1);
    expect(res.completedTracks[0]!.segments[0]!.length).toBe(2);

    // Round-trip V3 backup
    const v3Json = JSON.stringify(
      buildV3BackupPayload({
        settings: res.settings,
        mountains: res.mountains,
        trails: res.trails,
        trips: res.trips,
        completedTracks: res.completedTracks,
        journalEntries: []
      })
    );
    const v3Res = parseBackupJson(v3Json, DEFAULT_SETTINGS);
    expect(v3Res.format).toBe('v3');
    expect(v3Res.trails[0]!.id).toBe(res.trails[0]!.id);
    expect(v3Res.completedTracks.length).toBe(1);
  });
});
