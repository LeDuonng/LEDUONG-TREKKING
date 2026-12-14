export type ThemeMode = 'light' | 'dark' | 'outdoor' | 'oled';

export type ElevationQuality = 'unknown' | 'provided' | 'reference' | 'dem' | 'gnss';

export interface GeoPoint {
  lat: number;
  lon: number;
  ele: number | null;
  timestamp: number | null;
  accuracy?: number | null;
  speedKmh?: number | null;
}

export interface Waypoint {
  id?: string;
  lat: number;
  lon: number;
  ele?: number | null;
  name: string;
  desc: string;
  category?: 'general' | 'water' | 'campsite' | 'parking' | 'emergency' | 'danger' | 'summit';
}

export interface MountainPoi {
  id: string;
  name: string;
  category: 'water' | 'campsite' | 'parking' | 'emergency' | 'poi';
  lat: number | null;
  lon: number | null;
  note: string;
  verifiedAt: string | null;
}

export interface Mountain {
  id: string;
  name: string;
  location: string;
  province: string;
  country: string;
  lat: number | null;
  lon: number | null;
  elevationM: number | null;
  description: string;
  difficulty: string;
  season: string;
  accessInfo: string;
  safetyNotes: string;
  emergencyNotes: string;
  references: Array<{ label: string; url: string; verifiedAt?: string | null }>;
  pois: MountainPoi[];
  source: string;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Trail {
  id: string;
  mountainId: string;
  name: string;
  difficulty: string;
  estimatedDurationMin: number | null;
  distanceMeters: number;
  distance2dMeters: number;
  distance3dMeters: number;
  hasElevation: boolean;
  elevationQuality: ElevationQuality;
  elevationSource: string;
  eleGain: number | null;
  eleLoss: number | null;
  minEle: number | null;
  maxEle: number | null;
  segments: GeoPoint[][];
  waypoints: Waypoint[];
  notes: string;
  source: string;
  verifiedAt: string | null;
  sourceFormat: 'gpx' | 'kml' | 'kmz' | 'geojson' | 'v263-import' | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleItem {
  id: string;
  day?: number;
  time: string;
  title: string;
  note: string;
  kind?: 'general' | 'checkpoint' | 'rest' | 'camping';
}

export type ChecklistPriority = 'Bắt buộc' | 'Khuyến nghị' | 'Tùy chọn';

export interface ChecklistItem {
  id: string;
  category: string;
  name: string;
  qty: number;
  unitWeight: number;
  priority: ChecklistPriority;
  checked: boolean;
  packed: boolean;
  isWaterOrFood?: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  phone: string;
  emergencyContact: string;
  healthNote: string;
  taskAssignment?: string;
  status: string;
}

export type TripStatus =
  | 'Chưa bắt đầu'
  | 'Đang chuẩn bị'
  | 'Đang trekking'
  | 'Đang nghỉ'
  | 'Đã lên đỉnh'
  | 'Đang xuống núi'
  | 'Đã hoàn thành';

export interface Trip {
  id: string;
  mountainId: string | null;
  trailId: string | null;
  name: string;
  location: string;
  date: string;
  daysCount: number;
  targetElevation: number | null;
  audience: string;
  status: TripStatus;
  meetingPoint: string;
  leaderName: string;
  emergencyContact: string;
  rangerPhone: string;
  estimatedBudgetVnd: number | null;
  notes: string;
  schedule: ScheduleItem[];
  checklist: ChecklistItem[];
  basePackWeightGrams: number;
  targetPackGrams: number;
  teamMembers: TeamMember[];
  createdAt: string;
  updatedAt: string;
}

export interface TrackCheckpoint {
  id: string;
  type: 'rest' | 'photo' | 'hazard' | 'checkpoint' | 'waypoint' | 'note';
  label: string;
  note: string;
  lat: number | null;
  lon: number | null;
  ele: number | null;
  timestamp: number;
}

export interface CompletedTrack {
  id: string;
  tripId: string | null;
  trailId: string | null;
  tripName: string;
  location: string;
  finishedAt: string;
  movingTimeMs: number;
  restTimeMs: number;
  gpsGapTimeMs: number;
  totalElapsedMs: number;
  restCount: number;
  distanceMeters: number;
  maxEle: number | null;
  eleGain: number | null;
  segments: GeoPoint[][];
  checkpoints: TrackCheckpoint[];
}

export interface RawGpsSampleRecord {
  id?: number;
  sessionId: string;
  segmentId: number;
  lat: number;
  lon: number;
  altitude: number | null;
  accuracy: number | null;
  verticalAccuracy: number | null;
  speed: number | null;
  bearing: number | null;
  timestampMs: number;
  provider: string;
  syncedToJs: boolean;
}

export interface JournalEntry {
  id: string;
  tripId: string | null;
  title: string;
  notes: string;
  photoRefs: string[];
  videoRefs: string[];
  incidents: string;
  createdAt: string;
}

export interface AppSettings {
  theme: ThemeMode;
  language: 'vi' | 'en';
  offRouteThresholdMeters: number;
  activeMountainId: string | null;
  activeTrailId: string | null;
  activeTripId: string | null;
  lastBackupAt: string | null;
  installedPackIds: string[];
}

export interface WeatherCacheRecord {
  key: string;
  locationName: string;
  lat: number;
  lon: number;
  fetchedAt: string;
  currentTempC: number;
  humidityPct: number;
  windKmh: number;
  weatherCode: number;
  dailyMinC: number;
  dailyMaxC: number;
  rainProbPct: number;
  hasThunderstormRisk: boolean;
  source: string;
}

export interface StoryTemplateRecord {
  id: string;
  name: string;
  snapshotJson: string;
  createdAt: string;
}

export interface V3BackupPayload {
  schema: 'le-duong-trekking-v3';
  backupVersion: string;
  dbVersion: number;
  exportedAt: string;
  settings: AppSettings;
  mountains: Mountain[];
  trails: Trail[];
  trips: Trip[];
  completedTracks: CompletedTrack[];
  journalEntries: JournalEntry[];
}
