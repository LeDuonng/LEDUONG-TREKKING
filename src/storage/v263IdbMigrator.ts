import type { DatabaseService } from './database';
import { parseBackupJson } from './backupV263';

/**
 * Non-destructive same-origin migration from legacy PWA IndexedDB (`TrekkingCompanionDB` v1).
 * Never deletes the legacy DB; only imports once into V3 and records a flag.
 */
export async function migrateLegacyV263IndexedDbIfPresent(v3Db: DatabaseService): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  const alreadyMigrated = await v3Db.getSettingFlag('v263IdbMigrated');
  if (alreadyMigrated) return false;

  // Check if TrekkingCompanionDB exists without creating an empty one
  if (typeof indexedDB.databases === 'function') {
    const dbs = await indexedDB.databases();
    const hasLegacy = dbs.some((d) => d.name === 'TrekkingCompanionDB');
    if (!hasLegacy) return false;
  } else {
    return false;
  }

  const legacyData = await new Promise<Record<string, unknown> | null>((resolve) => {
    const req = indexedDB.open('TrekkingCompanionDB');
    req.onerror = () => resolve(null);
    req.onupgradeneeded = () => {
      // Do not create legacy stores if missing
      req.transaction?.abort();
      resolve(null);
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('state')) {
        db.close();
        resolve(null);
        return;
      }
      const stores = ['state', 'gpxRoutes', 'completedTracks'].filter((s) => db.objectStoreNames.contains(s));
      const tx = db.transaction(stores, 'readonly');
      const stateEntries: Record<string, unknown> = {};
      let gpxRoutes: unknown[] = [];
      let completedTracks: unknown[] = [];

      const stReq = tx.objectStore('state').getAll();
      stReq.onsuccess = () => {
        for (const row of (stReq.result as Array<{ key: string; value: unknown }>) ?? []) {
          stateEntries[row.key] = row.value;
        }
      };
      if (db.objectStoreNames.contains('gpxRoutes')) {
        const gReq = tx.objectStore('gpxRoutes').getAll();
        gReq.onsuccess = () => { gpxRoutes = gReq.result ?? []; };
      }
      if (db.objectStoreNames.contains('completedTracks')) {
        const cReq = tx.objectStore('completedTracks').getAll();
        cReq.onsuccess = () => { completedTracks = cReq.result ?? []; };
      }
      tx.oncomplete = () => {
        db.close();
        resolve({ ...stateEntries, gpxRoutes, completedTracks });
      };
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    };
  });

  if (!legacyData || (!legacyData.tripInfo && !(legacyData.gpxRoutes as unknown[])?.length)) {
    return false;
  }

  const settings = await v3Db.getSettings();
  const parsed = parseBackupJson(JSON.stringify(legacyData), settings);
  await v3Db.applyBackupAtomically({
    ...parsed,
    replaceExisting: false
  });
  await v3Db.setSettingFlag('v263IdbMigrated', true);
  return true;
}
