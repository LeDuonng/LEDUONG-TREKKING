import type { CompletedTrack, Mountain, Trail } from '../core/types';

export interface PersonalRecordsSummary {
  totalCompletedTrips: number;
  totalDistanceM: number;
  totalMovingTimeMs: number;
  totalEleGainM: number;
  longestTrack: { name: string; distanceM: number; date: string } | null;
  highestEleTrack: { name: string; maxEleM: number; date: string } | null;
  biggestClimbTrack: { name: string; eleGainM: number; date: string } | null;
  fastestPaceTrack: { name: string; paceMinKm: number; date: string } | null;
}

export function computePersonalRecords(tracks: CompletedTrack[]): PersonalRecordsSummary {
  let totalDistanceM = 0;
  let totalMovingTimeMs = 0;
  let totalEleGainM = 0;

  let longestTrack: PersonalRecordsSummary['longestTrack'] = null;
  let highestEleTrack: PersonalRecordsSummary['highestEleTrack'] = null;
  let biggestClimbTrack: PersonalRecordsSummary['biggestClimbTrack'] = null;
  let fastestPaceTrack: PersonalRecordsSummary['fastestPaceTrack'] = null;

  for (const t of tracks) {
    totalDistanceM += t.distanceMeters || 0;
    totalMovingTimeMs += t.movingTimeMs || 0;
    totalEleGainM += t.eleGain || 0;

    if (!longestTrack || t.distanceMeters > longestTrack.distanceM) {
      longestTrack = { name: t.tripName, distanceM: t.distanceMeters, date: t.finishedAt };
    }
    if (t.maxEle !== null && (!highestEleTrack || t.maxEle > highestEleTrack.maxEleM)) {
      highestEleTrack = { name: t.tripName, maxEleM: t.maxEle, date: t.finishedAt };
    }
    if (t.eleGain !== null && (!biggestClimbTrack || t.eleGain > biggestClimbTrack.eleGainM)) {
      biggestClimbTrack = { name: t.tripName, eleGainM: t.eleGain, date: t.finishedAt };
    }
    if (t.distanceMeters >= 500 && t.movingTimeMs >= 60_000) {
      const pace = t.movingTimeMs / 60000 / (t.distanceMeters / 1000);
      if (!fastestPaceTrack || pace < fastestPaceTrack.paceMinKm) {
        fastestPaceTrack = { name: t.tripName, paceMinKm: Number(pace.toFixed(2)), date: t.finishedAt };
      }
    }
  }

  return {
    totalCompletedTrips: tracks.length,
    totalDistanceM,
    totalMovingTimeMs,
    totalEleGainM,
    longestTrack,
    highestEleTrack,
    biggestClimbTrack,
    fastestPaceTrack
  };
}

export interface OfflineSearchResult {
  kind: 'mountain' | 'trail' | 'waypoint' | 'poi';
  title: string;
  subtitle: string;
  mountainId?: string;
  trailId?: string;
}

export function searchOfflineCatalog(
  query: string,
  mountains: Mountain[],
  trails: Trail[]
): OfflineSearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results: OfflineSearchResult[] = [];

  for (const m of mountains) {
    if (m.name.toLowerCase().includes(q) || m.province.toLowerCase().includes(q) || m.location.toLowerCase().includes(q)) {
      results.push({
        kind: 'mountain',
        title: m.name,
        subtitle: `${m.province}${m.elevationM ? ` • ${m.elevationM}m` : ''}`,
        mountainId: m.id
      });
    }
    for (const poi of m.pois) {
      if (poi.name.toLowerCase().includes(q) || poi.note.toLowerCase().includes(q)) {
        results.push({
          kind: 'poi',
          title: poi.name,
          subtitle: `POI (${poi.category}) • ${m.name}`,
          mountainId: m.id
        });
      }
    }
  }

  for (const t of trails) {
    if (t.name.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q)) {
      results.push({
        kind: 'trail',
        title: t.name,
        subtitle: `${(t.distance2dMeters / 1000).toFixed(2)} km • ${t.segments.length} đoạn`,
        mountainId: t.mountainId,
        trailId: t.id
      });
    }
    for (const wp of t.waypoints) {
      if (wp.name.toLowerCase().includes(q) || wp.desc.toLowerCase().includes(q)) {
        results.push({
          kind: 'waypoint',
          title: wp.name,
          subtitle: `Waypoint trên ${t.name}`,
          mountainId: t.mountainId,
          trailId: t.id
        });
      }
    }
  }

  return results.slice(0, 50);
}
