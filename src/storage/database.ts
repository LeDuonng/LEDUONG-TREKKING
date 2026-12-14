import type {
  AppSettings,
  CompletedTrack,
  JournalEntry,
  Mountain,
  RawGpsSampleRecord,
  StoryTemplateRecord,
  Trail,
  Trip,
  WeatherCacheRecord
} from '../core/types';
import type { InstalledRegionPack } from '../map/regionPackTypes';
import {
  applyIndexedDbMigrations,
  DB_NAME,
  DB_VERSION,
  STORE_NAMES,
  type SchemaMigrationRecord
} from './migrations';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  language: 'vi',
  offRouteThresholdMeters: 50,
  activeMountainId: null,
  activeTrailId: null,
  activeTripId: null,
  lastBackupAt: null,
  installedPackIds: []
};

export interface StorageStats {
  dbVersion: number;
  migrationsCount: number;
  mountainsCount: number;
  trailsCount: number;
  tripsCount: number;
  completedTracksCount: number;
  gpsRawSamplesCount: number;
  journalEntriesCount: number;
  estimatedBytes: number | null;
}

export class DatabaseService {
  private db: IDBDatabase | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDB không khả dụng trên môi trường này.');
    }

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        applyIndexedDbMigrations(db, event.oldVersion);
      };
      req.onsuccess = (event) => {
        this.db = (event.target as IDBOpenDBRequest).result;
        this.db.onversionchange = () => {
          this.db?.close();
          this.db = null;
        };
        resolve();
      };
      req.onerror = () => reject(req.error ?? new Error('Không thể mở cơ sở dữ liệu cục bộ.'));
      req.onblocked = () => reject(new Error('Cơ sở dữ liệu đang bị khóa bởi tab khác.'));
    });

    // Record migrations up to current DB_VERSION
    const existingV1 = await this.get<SchemaMigrationRecord>(STORE_NAMES.migrations, 1);
    if (!existingV1) {
      await this.put(STORE_NAMES.migrations, {
        version: 1,
        name: 'v3_m1_multi_trail_schema',
        appliedAt: new Date().toISOString()
      });
    }
    const existingV2 = await this.get<SchemaMigrationRecord>(STORE_NAMES.migrations, 2);
    if (!existingV2) {
      await this.put(STORE_NAMES.migrations, {
        version: 2,
        name: 'v3_m2_offline_region_packs',
        appliedAt: new Date().toISOString()
      });
    }
    const existingV3 = await this.get<SchemaMigrationRecord>(STORE_NAMES.migrations, 3);
    if (!existingV3) {
      await this.put(STORE_NAMES.migrations, {
        version: 3,
        name: 'v3_m3_native_gps_and_safety',
        appliedAt: new Date().toISOString()
      });
    }
    const existingV4 = await this.get<SchemaMigrationRecord>(STORE_NAMES.migrations, 4);
    if (!existingV4) {
      await this.put(STORE_NAMES.migrations, {
        version: 4,
        name: 'v3_m4_planning_weather_journal',
        appliedAt: new Date().toISOString()
      });
    }
  }

  private ensureDb(): IDBDatabase {
    if (!this.db) throw new Error('Database chưa khởi tạo.');
    return this.db;
  }

  private async get<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error(`Read failed on ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Transaction aborted on ${storeName}`));
    });
  }

  private async getAll<T>(storeName: string): Promise<T[]> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error(`GetAll failed on ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Transaction aborted on ${storeName}`));
    });
  }

  private async put<T>(storeName: string, value: T): Promise<void> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Write failed on ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Write aborted on ${storeName}`));
    });
  }

  private async del(storeName: string, key: IDBValidKey): Promise<void> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Delete failed on ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Delete aborted on ${storeName}`));
    });
  }

  async getSettings(): Promise<AppSettings> {
    const row = await this.get<{ key: string; value: AppSettings }>(STORE_NAMES.settings, 'appSettings');
    return row ? { ...DEFAULT_SETTINGS, ...row.value } : { ...DEFAULT_SETTINGS };
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.put(STORE_NAMES.settings, { key: 'appSettings', value: settings });
  }

  async getAllMountains(): Promise<Mountain[]> {
    return this.getAll<Mountain>(STORE_NAMES.mountains);
  }
  async saveMountain(mountain: Mountain): Promise<void> {
    await this.put(STORE_NAMES.mountains, mountain);
  }
  async deleteMountainCascade(mountainId: string): Promise<void> {
    const trails = (await this.getAllTrails()).filter((t) => t.mountainId === mountainId);
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAMES.mountains, STORE_NAMES.trails], 'readwrite');
      tx.objectStore(STORE_NAMES.mountains).delete(mountainId);
      const trailStore = tx.objectStore(STORE_NAMES.trails);
      for (const t of trails) trailStore.delete(t.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Không thể xóa núi.'));
      tx.onabort = () => reject(tx.error ?? new Error('Giao dịch xóa núi đã bị hủy.'));
    });
  }

  async getAllTrails(): Promise<Trail[]> {
    return this.getAll<Trail>(STORE_NAMES.trails);
  }
  async saveTrail(trail: Trail): Promise<void> {
    await this.put(STORE_NAMES.trails, trail);
  }
  async deleteTrail(trailId: string): Promise<void> {
    await this.del(STORE_NAMES.trails, trailId);
  }

  async getAllTrips(): Promise<Trip[]> {
    return this.getAll<Trip>(STORE_NAMES.trips);
  }
  async saveTrip(trip: Trip): Promise<void> {
    await this.put(STORE_NAMES.trips, trip);
  }
  async deleteTrip(tripId: string): Promise<void> {
    await this.del(STORE_NAMES.trips, tripId);
  }

  async getAllCompletedTracks(): Promise<CompletedTrack[]> {
    return this.getAll<CompletedTrack>(STORE_NAMES.completedTracks);
  }
  async saveCompletedTrack(track: CompletedTrack): Promise<void> {
    await this.put(STORE_NAMES.completedTracks, track);
  }

  async getAllJournalEntries(): Promise<JournalEntry[]> {
    return this.getAll<JournalEntry>(STORE_NAMES.journalEntries);
  }
  async saveJournalEntry(entry: JournalEntry): Promise<void> {
    await this.put(STORE_NAMES.journalEntries, entry);
  }

  async appendRawGpsSample(sample: RawGpsSampleRecord): Promise<boolean> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAMES.gpsRawSamples, 'readwrite');
      const req = tx.objectStore(STORE_NAMES.gpsRawSamples).add(sample);
      req.onsuccess = () => resolve(true);
      req.onerror = (ev) => {
        // Ignore duplicate (sessionId, timestampMs) constraint error safely
        if (req.error?.name === 'ConstraintError') {
          ev.preventDefault();
          resolve(false);
        } else {
          reject(req.error ?? new Error('Failed to append GPS sample'));
        }
      };
      tx.onabort = () => reject(tx.error ?? new Error('GPS append aborted'));
    });
  }

  async getSettingFlag(key: string): Promise<unknown> {
    const row = await this.get<{ key: string; value: unknown }>(STORE_NAMES.settings, key);
    return row?.value ?? null;
  }

  async setSettingFlag(key: string, value: unknown): Promise<void> {
    await this.put(STORE_NAMES.settings, { key, value });
  }

  async saveBackupSnapshot(key: string, payload: unknown): Promise<void> {
    await this.put(STORE_NAMES.backups, { key, savedAt: new Date().toISOString(), payload });
  }

  async getBackupSnapshot<T>(key: string): Promise<{ key: string; savedAt: string; payload: T } | null> {
    return this.get<{ key: string; savedAt: string; payload: T }>(STORE_NAMES.backups, key);
  }

  async getAllRegionPacks(): Promise<InstalledRegionPack[]> {
    return this.getAll<InstalledRegionPack>(STORE_NAMES.regionPacks);
  }
  async saveRegionPack(pack: InstalledRegionPack): Promise<void> {
    await this.put(STORE_NAMES.regionPacks, { ...pack, id: pack.manifest.id });
  }
  async deleteRegionPack(packId: string): Promise<void> {
    await this.del(STORE_NAMES.regionPacks, packId);
  }

  async saveRegionPackBlob(key: string, data: Uint8Array): Promise<void> {
    await this.put(STORE_NAMES.regionPackBlobs, { key, data });
  }
  async getRegionPackBlob(key: string): Promise<Uint8Array | null> {
    const row = await this.get<{ key: string; data: Uint8Array }>(STORE_NAMES.regionPackBlobs, key);
    return row?.data ?? null;
  }
  async deleteRegionPackBlob(key: string): Promise<void> {
    await this.del(STORE_NAMES.regionPackBlobs, key);
  }

  async getAllCustomLayers(): Promise<Array<{ id: string; name: string; geojson: unknown; color: string; createdAt: string }>> {
    return this.getAll(STORE_NAMES.customMapLayers);
  }
  async saveCustomLayer(layer: { id: string; name: string; geojson: unknown; color: string; createdAt: string }): Promise<void> {
    await this.put(STORE_NAMES.customMapLayers, layer);
  }
  async deleteCustomLayer(id: string): Promise<void> {
    await this.del(STORE_NAMES.customMapLayers, id);
  }

  async saveActiveTrackingSession(session: unknown): Promise<void> {
    await this.put(STORE_NAMES.activeTrackingSession, { key: 'current', value: session, updatedAt: Date.now() });
  }

  async getActiveTrackingSession<T>(): Promise<T | null> {
    const row = await this.get<{ key: string; value: T }>(STORE_NAMES.activeTrackingSession, 'current');
    return row?.value ?? null;
  }

  async queryRawGpsSamples(sessionId: string, afterTimestampMs = 0): Promise<RawGpsSampleRecord[]> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAMES.gpsRawSamples, 'readonly');
      const index = tx.objectStore(STORE_NAMES.gpsRawSamples).index('bySessionTs');
      const range = IDBKeyRange.bound([sessionId, afterTimestampMs], [sessionId, Number.MAX_SAFE_INTEGER], afterTimestampMs > 0, false);
      const req = index.getAll(range);
      req.onsuccess = () => resolve((req.result as RawGpsSampleRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Query raw GPS samples failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Query raw GPS samples aborted'));
    });
  }

  async completeTrackAtomically(report: CompletedTrack): Promise<void> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAMES.completedTracks, STORE_NAMES.activeTrackingSession], 'readwrite');
      tx.objectStore(STORE_NAMES.completedTracks).put(report);
      tx.objectStore(STORE_NAMES.activeTrackingSession).put({ key: 'current', value: null, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Không thể lưu báo cáo hành trình.'));
      tx.onabort = () => reject(tx.error ?? new Error('Giao dịch lưu báo cáo đã bị hủy.'));
    });
  }

  async getMedicalCard<T>(): Promise<T | null> {
    const row = await this.get<{ key: string; value: T }>(STORE_NAMES.medicalCard, 'card');
    return row?.value ?? null;
  }
  async saveMedicalCard<T>(card: T): Promise<void> {
    await this.put(STORE_NAMES.medicalCard, { key: 'card', value: card, updatedAt: Date.now() });
  }

  async getAllIncidents<T>(): Promise<T[]> {
    return this.getAll<T>(STORE_NAMES.incidentLog);
  }
  async saveIncident<T>(entry: T): Promise<void> {
    await this.put(STORE_NAMES.incidentLog, entry);
  }

  async getSafetyTimer<T>(): Promise<T | null> {
    const row = await this.get<{ key: string; value: T }>(STORE_NAMES.safetyTimer, 'timer');
    return row?.value ?? null;
  }
  async saveSafetyTimer<T>(timer: T): Promise<void> {
    await this.put(STORE_NAMES.safetyTimer, { key: 'timer', value: timer, updatedAt: Date.now() });
  }

  async getWeatherCache(key: string): Promise<WeatherCacheRecord | null> {
    return this.get<WeatherCacheRecord>(STORE_NAMES.weatherCache, key);
  }
  async saveWeatherCache(record: WeatherCacheRecord): Promise<void> {
    await this.put(STORE_NAMES.weatherCache, record);
  }

  async getAllStoryTemplates(): Promise<StoryTemplateRecord[]> {
    return this.getAll<StoryTemplateRecord>(STORE_NAMES.storyTemplates);
  }
  async saveStoryTemplate(tpl: StoryTemplateRecord): Promise<void> {
    await this.put(STORE_NAMES.storyTemplates, tpl);
  }
  async deleteStoryTemplate(id: string): Promise<void> {
    await this.del(STORE_NAMES.storyTemplates, id);
  }

  /**
   * Atomic import transaction: saves rollback snapshot BEFORE replacing domain entities.
   */
  async applyBackupAtomically(data: {
    mountains: Mountain[];
    trails: Trail[];
    trips: Trip[];
    completedTracks: CompletedTrack[];
    journalEntries: JournalEntry[];
    settings: AppSettings;
    replaceExisting: boolean;
    rollbackSnapshotKey?: string;
    rollbackPayload?: unknown;
  }): Promise<void> {
    const db = this.ensureDb();
    return new Promise((resolve, reject) => {
      const stores = [
        STORE_NAMES.mountains,
        STORE_NAMES.trails,
        STORE_NAMES.trips,
        STORE_NAMES.completedTracks,
        STORE_NAMES.journalEntries,
        STORE_NAMES.settings,
        STORE_NAMES.backups
      ];
      const tx = db.transaction(stores, 'readwrite');
      if (data.rollbackSnapshotKey && data.rollbackPayload) {
        tx.objectStore(STORE_NAMES.backups).put({
          key: data.rollbackSnapshotKey,
          savedAt: new Date().toISOString(),
          payload: data.rollbackPayload
        });
      }
      if (data.replaceExisting) {
        tx.objectStore(STORE_NAMES.mountains).clear();
        tx.objectStore(STORE_NAMES.trails).clear();
        tx.objectStore(STORE_NAMES.trips).clear();
        tx.objectStore(STORE_NAMES.completedTracks).clear();
        tx.objectStore(STORE_NAMES.journalEntries).clear();
      }
      const mStore = tx.objectStore(STORE_NAMES.mountains);
      for (const m of data.mountains) mStore.put(m);
      const tStore = tx.objectStore(STORE_NAMES.trails);
      for (const t of data.trails) tStore.put(t);
      const trStore = tx.objectStore(STORE_NAMES.trips);
      for (const tr of data.trips) trStore.put(tr);
      const cStore = tx.objectStore(STORE_NAMES.completedTracks);
      for (const c of data.completedTracks) cStore.put(c);
      const jStore = tx.objectStore(STORE_NAMES.journalEntries);
      for (const j of data.journalEntries) jStore.put(j);

      tx.objectStore(STORE_NAMES.settings).put({ key: 'appSettings', value: data.settings });

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Không thể lưu dữ liệu nhập vào cơ sở dữ liệu.'));
      tx.onabort = () => reject(tx.error ?? new Error('Giao dịch nhập dữ liệu đã bị hủy và tự động rollback.'));
    });
  }

  async getStats(): Promise<StorageStats> {
    const [migrations, mountains, trails, trips, completedTracks, samples, journals] = await Promise.all([
      this.getAll(STORE_NAMES.migrations),
      this.getAll(STORE_NAMES.mountains),
      this.getAll(STORE_NAMES.trails),
      this.getAll(STORE_NAMES.trips),
      this.getAll(STORE_NAMES.completedTracks),
      this.getAll(STORE_NAMES.gpsRawSamples),
      this.getAll(STORE_NAMES.journalEntries)
    ]);
    let estimatedBytes: number | null = null;
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        estimatedBytes = est.usage ?? null;
      } catch {
        estimatedBytes = null;
      }
    }
    return {
      dbVersion: DB_VERSION,
      migrationsCount: migrations.length,
      mountainsCount: mountains.length,
      trailsCount: trails.length,
      tripsCount: trips.length,
      completedTracksCount: completedTracks.length,
      gpsRawSamplesCount: samples.length,
      journalEntriesCount: journals.length,
      estimatedBytes
    };
  }
}
