import { cleanPhone, cleanText } from '../core/sanitize';
import type {
  AppSettings,
  ChecklistItem,
  CompletedTrack,
  JournalEntry,
  Mountain,
  ScheduleItem,
  TeamMember,
  ThemeMode,
  Trail,
  Trip
} from '../core/types';
import { installDataPackFromUrl } from '../data/packLoader';
import { parseRouteFile } from '../geo/parsers';
import { buildV3BackupPayload, parseBackupJson } from '../storage/backupV263';
import { DatabaseService, DEFAULT_SETTINGS, type StorageStats } from '../storage/database';
import { migrateLegacyV263IndexedDbIfPresent } from '../storage/v263IdbMigrator';

export type AppTab = 'dashboard' | 'map' | 'tracker' | 'trails' | 'trips' | 'journal' | 'safety' | 'tools' | 'data' | 'settings';

export class AppStore {
  readonly db = new DatabaseService();

  settings: AppSettings = { ...DEFAULT_SETTINGS };
  mountains: Mountain[] = [];
  trails: Trail[] = [];
  trips: Trip[] = [];
  completedTracks: CompletedTrack[] = [];
  journalEntries: JournalEntry[] = [];
  activeTab: AppTab = 'dashboard';
  legacyMigrated = false;

  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  async init(): Promise<void> {
    await this.db.init();
    this.legacyMigrated = await migrateLegacyV263IndexedDbIfPresent(this.db);
    await this.reloadAll();

    // First-run seeding from external pack (NOT hardcoded inside UI)
    const seededFlag = await this.db.getSettingFlag('initialPackPromptedV1');
    if (!seededFlag && this.mountains.length === 0 && this.trails.length === 0) {
      try {
        await installDataPackFromUrl(this.db, './data/baden_pack.json');
      } catch (err) {
        console.warn('Starter data pack load skipped:', err);
      }
      await this.db.setSettingFlag('initialPackPromptedV1', true);
      await this.reloadAll();
    }

    this.applyTheme(this.settings.theme);
    this.notify();
  }

  async reloadAll(): Promise<void> {
    const [settings, mountains, trails, trips, completedTracks, journalEntries] = await Promise.all([
      this.db.getSettings(),
      this.db.getAllMountains(),
      this.db.getAllTrails(),
      this.db.getAllTrips(),
      this.db.getAllCompletedTracks(),
      this.db.getAllJournalEntries()
    ]);
    this.settings = settings;
    this.mountains = mountains.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    this.trails = trails.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    this.trips = trips.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    this.completedTracks = completedTracks.sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
    this.journalEntries = journalEntries;
  }

  setTab(tab: AppTab): void {
    this.activeTab = tab;
    this.notify();
  }

  applyTheme(theme: ThemeMode): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.remove('dark', 'theme-outdoor', 'theme-oled');
    if (theme === 'dark') root.classList.add('dark');
    else if (theme === 'outdoor') root.classList.add('theme-outdoor');
    else if (theme === 'oled') root.classList.add('dark', 'theme-oled');
  }

  async setTheme(theme: ThemeMode): Promise<void> {
    this.settings = { ...this.settings, theme };
    this.applyTheme(theme);
    await this.db.saveSettings(this.settings);
    this.notify();
  }

  async setOffRouteThreshold(meters: number): Promise<void> {
    this.settings = { ...this.settings, offRouteThresholdMeters: meters };
    await this.db.saveSettings(this.settings);
    this.notify();
  }

  getActiveMountain(): Mountain | null {
    return this.mountains.find((m) => m.id === this.settings.activeMountainId) ?? this.mountains[0] ?? null;
  }

  getActiveTrail(): Trail | null {
    return this.trails.find((t) => t.id === this.settings.activeTrailId) ?? this.trails[0] ?? null;
  }

  getActiveTrip(): Trip | null {
    return this.trips.find((t) => t.id === this.settings.activeTripId) ?? this.trips[0] ?? null;
  }

  async selectMountain(mountainId: string): Promise<void> {
    const firstTrail = this.trails.find((t) => t.mountainId === mountainId);
    this.settings = {
      ...this.settings,
      activeMountainId: mountainId,
      activeTrailId: firstTrail?.id ?? this.settings.activeTrailId
    };
    await this.db.saveSettings(this.settings);
    this.notify();
  }

  async selectTrail(trailId: string): Promise<void> {
    const trail = this.trails.find((t) => t.id === trailId);
    if (!trail) return;
    this.settings = {
      ...this.settings,
      activeTrailId: trailId,
      activeMountainId: trail.mountainId
    };
    await this.db.saveSettings(this.settings);
    this.notify();
  }

  async selectTrip(tripId: string): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    this.settings = {
      ...this.settings,
      activeTripId: tripId,
      activeMountainId: trip.mountainId ?? this.settings.activeMountainId,
      activeTrailId: trip.trailId ?? this.settings.activeTrailId
    };
    await this.db.saveSettings(this.settings);
    this.notify();
  }

  async upsertMountain(input: {
    id?: string;
    name: string;
    location: string;
    province: string;
    elevationM: number | null;
    lat: number | null;
    lon: number | null;
    difficulty: string;
    season: string;
    accessInfo: string;
    description: string;
    safetyNotes: string;
    emergencyNotes: string;
    source: string;
  }): Promise<Mountain> {
    const now = new Date().toISOString();
    const existing = input.id ? this.mountains.find((m) => m.id === input.id) : null;
    const mountain: Mountain = {
      id: existing?.id ?? `mtn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanText(input.name, 120),
      location: cleanText(input.location, 160),
      province: cleanText(input.province, 80) || 'Chưa xác minh',
      country: existing?.country ?? 'Việt Nam',
      lat: input.lat,
      lon: input.lon,
      elevationM: input.elevationM,
      description: cleanText(input.description, 1000),
      difficulty: cleanText(input.difficulty, 60) || 'Chưa xác minh',
      season: cleanText(input.season, 120) || 'Chưa xác minh',
      accessInfo: cleanText(input.accessInfo, 500) || 'Chưa xác minh',
      safetyNotes: cleanText(input.safetyNotes, 1000),
      emergencyNotes: cleanText(input.emergencyNotes, 500),
      references: existing?.references ?? [],
      pois: existing?.pois ?? [],
      source: cleanText(input.source, 200) || 'Người dùng tạo',
      verifiedAt: existing?.verifiedAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    await this.db.saveMountain(mountain);
    this.settings = { ...this.settings, activeMountainId: mountain.id };
    await this.db.saveSettings(this.settings);
    await this.reloadAll();
    this.notify();
    return mountain;
  }

  async deleteMountain(mountainId: string): Promise<void> {
    await this.db.deleteMountainCascade(mountainId);
    if (this.settings.activeMountainId === mountainId) {
      this.settings.activeMountainId = null;
      this.settings.activeTrailId = null;
    }
    await this.db.saveSettings(this.settings);
    await this.reloadAll();
    this.notify();
  }

  async importRouteIntoMountain(
    file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
    targetMountainId?: string | null
  ): Promise<Trail> {
    const parsed = await parseRouteFile(file);
    let mountainId = targetMountainId ?? this.getActiveMountain()?.id ?? null;

    if (!mountainId) {
      const firstPt = parsed.segments[0]?.[0];
      const mtn = await this.upsertMountain({
        name: parsed.name,
        location: 'Chưa xác minh',
        province: 'Chưa xác minh',
        elevationM: parsed.maxEle,
        lat: firstPt?.lat ?? null,
        lon: firstPt?.lon ?? null,
        difficulty: 'Chưa xác minh',
        season: 'Chưa xác minh',
        accessInfo: 'Chưa xác minh',
        description: `Khu vực tạo tự động khi nhập tệp ${file.name}.`,
        safetyNotes: '',
        emergencyNotes: '',
        source: `Tệp ${file.name}`
      });
      mountainId = mtn.id;
    }

    const now = new Date().toISOString();
    const trail: Trail = {
      id: `trl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mountainId,
      name: parsed.name,
      difficulty: 'Chưa xác minh',
      estimatedDurationMin: null,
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
      notes: parsed.notes,
      source: `Tệp ${cleanText(file.name, 120)}`,
      verifiedAt: null,
      sourceFormat: parsed.sourceFormat,
      createdAt: now,
      updatedAt: now
    };
    await this.db.saveTrail(trail);
    this.settings = { ...this.settings, activeMountainId: mountainId, activeTrailId: trail.id };
    await this.db.saveSettings(this.settings);
    await this.reloadAll();
    this.notify();
    return trail;
  }

  async deleteTrail(trailId: string): Promise<void> {
    await this.db.deleteTrail(trailId);
    if (this.settings.activeTrailId === trailId) {
      this.settings.activeTrailId = null;
      await this.db.saveSettings(this.settings);
    }
    await this.reloadAll();
    this.notify();
  }

  async createTrip(input: {
    name: string;
    mountainId: string | null;
    trailId: string | null;
    date: string;
    daysCount: number;
    audience: string;
    meetingPoint: string;
    rangerPhone: string;
  }): Promise<Trip> {
    const now = new Date().toISOString();
    const mtn = this.mountains.find((m) => m.id === input.mountainId);
    const trip: Trip = {
      id: `trip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mountainId: input.mountainId,
      trailId: input.trailId,
      name: cleanText(input.name, 120) || 'Chuyến đi mới',
      location: mtn?.location || 'Chưa xác minh',
      date: cleanText(input.date, 80),
      daysCount: Math.max(1, Math.min(30, Math.round(input.daysCount || 1))),
      targetElevation: mtn?.elevationM ?? null,
      audience: cleanText(input.audience, 120),
      status: 'Đang chuẩn bị',
      meetingPoint: cleanText(input.meetingPoint, 160),
      leaderName: '',
      emergencyContact: '',
      rangerPhone: cleanPhone(input.rangerPhone),
      estimatedBudgetVnd: null,
      notes: '',
      schedule: [],
      checklist: [],
      basePackWeightGrams: 0,
      targetPackGrams: 3000,
      teamMembers: [],
      createdAt: now,
      updatedAt: now
    };
    await this.db.saveTrip(trip);
    this.settings = {
      ...this.settings,
      activeTripId: trip.id,
      activeMountainId: input.mountainId ?? this.settings.activeMountainId,
      activeTrailId: input.trailId ?? this.settings.activeTrailId
    };
    await this.db.saveSettings(this.settings);
    await this.reloadAll();
    this.notify();
    return trip;
  }

  async updateTrip(trip: Trip): Promise<void> {
    trip.updatedAt = new Date().toISOString();
    await this.db.saveTrip(trip);
    await this.reloadAll();
    this.notify();
  }

  async deleteTrip(tripId: string): Promise<void> {
    await this.db.deleteTrip(tripId);
    if (this.settings.activeTripId === tripId) {
      this.settings.activeTripId = null;
      await this.db.saveSettings(this.settings);
    }
    await this.reloadAll();
    this.notify();
  }

  async addScheduleItem(tripId: string, item: Omit<ScheduleItem, 'id'>): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.schedule.push({ id: `sch-${Date.now()}`, ...item });
    await this.updateTrip(trip);
  }

  async removeScheduleItem(tripId: string, itemId: string): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.schedule = trip.schedule.filter((s) => s.id !== itemId);
    await this.updateTrip(trip);
  }

  async addChecklistItem(tripId: string, item: Omit<ChecklistItem, 'id'>): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.checklist.push({ id: `chk-${Date.now()}`, ...item });
    await this.updateTrip(trip);
  }

  async toggleChecklistField(tripId: string, itemId: string, field: 'checked' | 'packed'): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    const target = trip.checklist.find((c) => c.id === itemId);
    if (!target) return;
    target[field] = !target[field];
    await this.updateTrip(trip);
  }

  async removeChecklistItem(tripId: string, itemId: string): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.checklist = trip.checklist.filter((c) => c.id !== itemId);
    await this.updateTrip(trip);
  }

  async addTeamMember(tripId: string, member: Omit<TeamMember, 'id'>): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.teamMembers.push({ id: `mem-${Date.now()}`, ...member });
    await this.updateTrip(trip);
  }

  async updateMemberStatus(tripId: string, memberId: string, status: string): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    const m = trip.teamMembers.find((x) => x.id === memberId);
    if (!m) return;
    m.status = status;
    await this.updateTrip(trip);
  }

  async removeTeamMember(tripId: string, memberId: string): Promise<void> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return;
    trip.teamMembers = trip.teamMembers.filter((x) => x.id !== memberId);
    await this.updateTrip(trip);
  }

  exportBackupJson(): string {
    const payload = buildV3BackupPayload({
      settings: this.settings,
      mountains: this.mountains,
      trails: this.trails,
      trips: this.trips,
      completedTracks: this.completedTracks,
      journalEntries: this.journalEntries
    });
    return JSON.stringify(payload);
  }

  async importBackupJsonText(jsonText: string, replaceExisting: boolean): Promise<{ format: 'v3' | 'v263'; trailsCount: number; tripsCount: number; tracksCount: number }> {
    const parsed = parseBackupJson(jsonText, this.settings);
    const currentSnapshot = buildV3BackupPayload({
      settings: this.settings,
      mountains: this.mountains,
      trails: this.trails,
      trips: this.trips,
      completedTracks: this.completedTracks,
      journalEntries: this.journalEntries
    });

    await this.db.applyBackupAtomically({
      ...parsed,
      replaceExisting,
      rollbackSnapshotKey: 'backupBeforeImport',
      rollbackPayload: currentSnapshot
    });

    await this.reloadAll();
    this.applyTheme(this.settings.theme);
    this.notify();
    return {
      format: parsed.format,
      trailsCount: parsed.trails.length,
      tripsCount: parsed.trips.length,
      tracksCount: parsed.completedTracks.length
    };
  }

  async restoreLastRollback(): Promise<boolean> {
    const snap = await this.db.getBackupSnapshot<ReturnType<typeof buildV3BackupPayload>>('backupBeforeImport');
    if (!snap?.payload) return false;
    await this.db.applyBackupAtomically({
      mountains: snap.payload.mountains ?? [],
      trails: snap.payload.trails ?? [],
      trips: snap.payload.trips ?? [],
      completedTracks: snap.payload.completedTracks ?? [],
      journalEntries: snap.payload.journalEntries ?? [],
      settings: snap.payload.settings ?? this.settings,
      replaceExisting: true
    });
    await this.reloadAll();
    this.applyTheme(this.settings.theme);
    this.notify();
    return true;
  }

  async reinstallBadenStarterPack(): Promise<void> {
    await installDataPackFromUrl(this.db, './data/baden_pack.json');
    await this.reloadAll();
    this.notify();
  }

  async getStorageStats(): Promise<StorageStats> {
    return this.db.getStats();
  }

  async addWaypointToActiveTrail(lat: number, lon: number, ele: number | null, name: string, category: 'general' | 'danger' = 'general'): Promise<void> {
    const trail = this.getActiveTrail();
    if (!trail) return;
    trail.waypoints.push({ lat, lon, ele, name, desc: category === 'danger' ? 'Điểm nguy hiểm đánh dấu trên bản đồ' : '', category });
    trail.updatedAt = new Date().toISOString();
    await this.db.saveTrail(trail);
    await this.reloadAll();
    this.notify();
  }

  async applyChecklistSuggestions(tripId: string, items: Array<Omit<ChecklistItem, 'id'>>): Promise<number> {
    const trip = this.trips.find((t) => t.id === tripId);
    if (!trip) return 0;
    const existingNames = new Set(trip.checklist.map((c) => c.name.toLowerCase()));
    let added = 0;
    for (const item of items) {
      if (existingNames.has(item.name.toLowerCase())) continue;
      trip.checklist.push({ id: `chk-sp-${Date.now()}-${added}`, ...item });
      added++;
    }
    await this.updateTrip(trip);
    return added;
  }

  async addJournalEntry(entry: Omit<JournalEntry, 'id' | 'createdAt'>): Promise<JournalEntry> {
    const record: JournalEntry = {
      id: `jrn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      ...entry
    };
    await this.db.saveJournalEntry(record);
    await this.reloadAll();
    this.notify();
    return record;
  }
}
