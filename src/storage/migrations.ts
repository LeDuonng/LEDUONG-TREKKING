export const DB_NAME = 'LeDuongTrekkingV3DB';
export const DB_VERSION = 4;

export interface SchemaMigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
}

export const STORE_NAMES = {
  migrations: 'schema_migrations',
  mountains: 'mountains',
  trails: 'trails',
  trips: 'trips',
  completedTracks: 'completedTracks',
  gpsRawSamples: 'gpsRawSamples',
  journalEntries: 'journalEntries',
  settings: 'settings',
  backups: 'backups',
  regionPacks: 'regionPacks',
  regionPackBlobs: 'regionPackBlobs',
  customMapLayers: 'customMapLayers',
  activeTrackingSession: 'activeTrackingSession',
  medicalCard: 'medicalCard',
  incidentLog: 'incidentLog',
  safetyTimer: 'safetyTimer',
  weatherCache: 'weatherCache',
  storyTemplates: 'storyTemplates'
} as const;

export function applyIndexedDbMigrations(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    if (!db.objectStoreNames.contains(STORE_NAMES.migrations)) {
      db.createObjectStore(STORE_NAMES.migrations, { keyPath: 'version' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.mountains)) {
      db.createObjectStore(STORE_NAMES.mountains, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.trails)) {
      const s = db.createObjectStore(STORE_NAMES.trails, { keyPath: 'id' });
      s.createIndex('byMountain', 'mountainId', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.trips)) {
      const s = db.createObjectStore(STORE_NAMES.trips, { keyPath: 'id' });
      s.createIndex('byMountain', 'mountainId', { unique: false });
      s.createIndex('byTrail', 'trailId', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.completedTracks)) {
      const s = db.createObjectStore(STORE_NAMES.completedTracks, { keyPath: 'id' });
      s.createIndex('byTrip', 'tripId', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.gpsRawSamples)) {
      const s = db.createObjectStore(STORE_NAMES.gpsRawSamples, { keyPath: 'id', autoIncrement: true });
      s.createIndex('bySessionTs', ['sessionId', 'timestampMs'], { unique: true });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.journalEntries)) {
      const s = db.createObjectStore(STORE_NAMES.journalEntries, { keyPath: 'id' });
      s.createIndex('byTrip', 'tripId', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.settings)) {
      db.createObjectStore(STORE_NAMES.settings, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.backups)) {
      db.createObjectStore(STORE_NAMES.backups, { keyPath: 'key' });
    }
  }
  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains(STORE_NAMES.regionPacks)) {
      db.createObjectStore(STORE_NAMES.regionPacks, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.regionPackBlobs)) {
      db.createObjectStore(STORE_NAMES.regionPackBlobs, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.customMapLayers)) {
      db.createObjectStore(STORE_NAMES.customMapLayers, { keyPath: 'id' });
    }
  }
  if (oldVersion < 3) {
    if (!db.objectStoreNames.contains(STORE_NAMES.activeTrackingSession)) {
      db.createObjectStore(STORE_NAMES.activeTrackingSession, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.medicalCard)) {
      db.createObjectStore(STORE_NAMES.medicalCard, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.incidentLog)) {
      db.createObjectStore(STORE_NAMES.incidentLog, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.safetyTimer)) {
      db.createObjectStore(STORE_NAMES.safetyTimer, { keyPath: 'key' });
    }
  }
  if (oldVersion < 4) {
    if (!db.objectStoreNames.contains(STORE_NAMES.weatherCache)) {
      db.createObjectStore(STORE_NAMES.weatherCache, { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains(STORE_NAMES.storyTemplates)) {
      db.createObjectStore(STORE_NAMES.storyTemplates, { keyPath: 'id' });
    }
  }
}
