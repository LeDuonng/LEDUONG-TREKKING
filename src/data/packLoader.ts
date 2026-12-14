import type { Mountain, Trail, Trip } from '../core/types';
import { parseGpxText } from '../geo/parsers';
import type { DatabaseService } from '../storage/database';

export interface DataPackManifest {
  packId: string;
  version: string;
  mountain: Mountain;
  trailFiles: Array<{
    id: string;
    file: string;
    name: string;
    difficulty: string;
    estimatedDurationMin: number | null;
    notes: string;
    source: string;
    verifiedAt: string | null;
  }>;
  starterTrip?: Partial<Trip>;
}

/**
 * Installs an external Mountain/Trail data pack (e.g. data/baden_pack.json)
 * instead of hardcoding destination data inside UI code.
 */
export async function installDataPackFromUrl(db: DatabaseService, packUrl = './data/baden_pack.json'): Promise<{
  mountain: Mountain;
  trails: Trail[];
  trip: Trip | null;
}> {
  const res = await fetch(packUrl);
  if (!res.ok) throw new Error(`Không tải được gói dữ liệu khu vực (${res.status}).`);
  const pack = (await res.json()) as DataPackManifest;

  await db.saveMountain(pack.mountain);

  const installedTrails: Trail[] = [];
  for (const tf of pack.trailFiles) {
    const gpxRes = await fetch(tf.file);
    if (!gpxRes.ok) continue;
    const gpxText = await gpxRes.text();
    const parsed = parseGpxText(gpxText, tf.file);
    const now = new Date().toISOString();
    const trail: Trail = {
      id: tf.id,
      mountainId: pack.mountain.id,
      name: tf.name || parsed.name,
      difficulty: tf.difficulty || 'Chưa xác minh',
      estimatedDurationMin: tf.estimatedDurationMin,
      distanceMeters: parsed.distance2dMeters,
      distance2dMeters: parsed.distance2dMeters,
      distance3dMeters: parsed.distance3dMeters,
      hasElevation: parsed.hasElevation,
      elevationQuality: parsed.elevationQuality,
      elevationSource: parsed.elevationSource,
      eleGain: parsed.eleGain,
      eleLoss: parsed.eleLoss,
      minEle: parsed.minEle,
      maxEle: parsed.maxEle,
      segments: parsed.segments,
      waypoints: parsed.waypoints,
      notes: tf.notes || parsed.notes,
      source: tf.source,
      verifiedAt: tf.verifiedAt,
      sourceFormat: 'gpx',
      createdAt: now,
      updatedAt: now
    };
    await db.saveTrail(trail);
    installedTrails.push(trail);
  }

  let createdTrip: Trip | null = null;
  if (pack.starterTrip) {
    const now = new Date().toISOString();
    createdTrip = {
      id: pack.starterTrip.id ?? `trip-${pack.packId}`,
      mountainId: pack.mountain.id,
      trailId: installedTrails[0]?.id ?? null,
      name: pack.starterTrip.name ?? pack.mountain.name,
      location: pack.starterTrip.location ?? pack.mountain.location,
      date: pack.starterTrip.date ?? '',
      daysCount: pack.starterTrip.daysCount ?? 1,
      targetElevation: pack.mountain.elevationM,
      audience: pack.starterTrip.audience ?? '',
      status: pack.starterTrip.status ?? 'Đang chuẩn bị',
      meetingPoint: pack.starterTrip.meetingPoint ?? '',
      leaderName: pack.starterTrip.leaderName ?? '',
      emergencyContact: pack.starterTrip.emergencyContact ?? '',
      rangerPhone: pack.starterTrip.rangerPhone ?? '',
      estimatedBudgetVnd: pack.starterTrip.estimatedBudgetVnd ?? null,
      notes: pack.starterTrip.notes ?? '',
      schedule: pack.starterTrip.schedule ?? [],
      checklist: pack.starterTrip.checklist ?? [],
      basePackWeightGrams: pack.starterTrip.basePackWeightGrams ?? 0,
      targetPackGrams: pack.starterTrip.targetPackGrams ?? 3000,
      teamMembers: pack.starterTrip.teamMembers ?? [],
      createdAt: now,
      updatedAt: now
    };
    await db.saveTrip(createdTrip);
  }

  const settings = await db.getSettings();
  const packIds = Array.from(new Set([...settings.installedPackIds, pack.packId]));
  await db.saveSettings({
    ...settings,
    installedPackIds: packIds,
    activeMountainId: settings.activeMountainId ?? pack.mountain.id,
    activeTrailId: settings.activeTrailId ?? (installedTrails[0]?.id ?? null),
    activeTripId: settings.activeTripId ?? (createdTrip?.id ?? null)
  });

  return { mountain: pack.mountain, trails: installedTrails, trip: createdTrip };
}
