import type { AppStore } from '../core/appStore';
import type { CompletedTrack, GeoPoint, RawGpsSampleRecord, TrackCheckpoint } from '../core/types';
import { UnifiedKalmanTracker } from '../geo/geoMath';
import { isAndroidNative, NativeTracking } from '../native/nativeTrackingBridge';
import { OffRouteDetector, evaluateRouteProgress, type OffRouteEvaluation, type RouteProgressSnapshot } from './navigationEngine';
import { computeTrackerDetailedStats, type TrackerDetailedStats } from './trackerStats';

export type GpsMode = 'HIGH_ACCURACY' | 'BALANCED' | 'BATTERY_SAVER';

export interface ActiveTrackerSession {
  sessionId: string;
  isRecording: boolean;
  isPaused: boolean;
  autoPaused: boolean;
  mode: GpsMode;
  startTimeMs: number | null;
  lastAccountingAtMs: number | null;
  lastSyncedNativeTs: number;
  restTimeMs: number;
  restCount: number;
  checkpoints: TrackCheckpoint[];
  isSimulated?: boolean;
}

export interface TrackerUiSnapshot {
  session: ActiveTrackerSession;
  stats: TrackerDetailedStats;
  currentSpeedKmh: number;
  lastFix: { lat: number; lon: number; ele: number | null; accuracy: number | null; heading: number | null; timestamp: number } | null;
  routeProgress: RouteProgressSnapshot | null;
  offRoute: OffRouteEvaluation | null;
  segments: GeoPoint[][];
  isNativeAndroidService: boolean;
}

export class TrackerController {
  private readonly store: AppStore;
  private kalman = new UnifiedKalmanTracker();
  private offRouteDetector = new OffRouteDetector();
  private webWatchId: number | null = null;
  private timerHandle: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(snap: TrackerUiSnapshot) => void>();

  // Auto-pause state
  autoPauseEnabled = true;
  private idleSinceMs: number | null = null;
  private activeSinceResumeMs: number | null = null;

  private finishing = false;
  private lastFix: TrackerUiSnapshot['lastFix'] = null;
  private lastRouteProgress: RouteProgressSnapshot | null = null;
  private lastOffRoute: OffRouteEvaluation | null = null;
  private lastNativeMetricsPushMs = 0;

  // Virtual Trek Simulator (Home Testing)
  private virtualTimer: ReturnType<typeof setInterval> | null = null;
  private virtualPoints: GeoPoint[] = [];
  private virtualIdx = 0;
  private virtualSimTimeMs = 0;
  virtualSpeedMultiplier = 5;
  virtualOffRouteEnabled = false;

  session: ActiveTrackerSession = this.emptySession();

  constructor(store: AppStore) {
    this.store = store;
  }

  private emptySession(): ActiveTrackerSession {
    return {
      sessionId: '',
      isRecording: false,
      isPaused: false,
      autoPaused: false,
      mode: 'HIGH_ACCURACY',
      startTimeMs: null,
      lastAccountingAtMs: null,
      lastSyncedNativeTs: 0,
      restTimeMs: 0,
      restCount: 0,
      checkpoints: []
    };
  }

  subscribe(fn: (snap: TrackerUiSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    if (isAndroidNative() && snap.session.isRecording && !snap.session.isSimulated) {
      const now = Date.now();
      if (now - this.lastNativeMetricsPushMs >= 4000) {
        this.lastNativeMetricsPushMs = now;
        const mins = Math.floor(snap.stats.movingTimeMs / 60000);
        const secs = Math.floor((snap.stats.movingTimeMs % 60000) / 1000);
        const durText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        const pace = snap.stats.avgPaceMinKm ? `${snap.stats.avgPaceMinKm.toFixed(1)}p/km` : '--/km';
        void NativeTracking.updateLiveMetrics({
          distanceText: `${(snap.stats.totalDistanceM / 1000).toFixed(2)} km`,
          durationText: durText,
          elevationText: snap.lastFix?.ele != null ? `${Math.round(snap.lastFix.ele)}m` : '--m',
          paceText: pace,
          isSimulated: false
        }).catch(() => {});
      }
    }
    for (const fn of this.listeners) fn(snap);
  }

  getSnapshot(): TrackerUiSnapshot {
    const now = Date.now();
    const elapsed = this.session.startTimeMs ? Math.max(0, now - this.session.startTimeMs) : 0;
    const stats = computeTrackerDetailedStats({
      segments: this.kalman.segments,
      distanceMeters: this.kalman.distanceMeters,
      movingTimeMs: this.kalman.movingTimeMs,
      elapsedTimeMs: elapsed,
      restTimeMs: this.session.restTimeMs,
      gpsGapTimeMs: this.kalman.gpsGapTimeMs
    });
    const lastSeg = this.kalman.segments[this.kalman.segments.length - 1];
    const lastPt = lastSeg?.[lastSeg.length - 1];
    return {
      session: { ...this.session, checkpoints: [...this.session.checkpoints] },
      stats,
      currentSpeedKmh: lastPt?.speedKmh ?? 0,
      lastFix: this.lastFix,
      routeProgress: this.lastRouteProgress,
      offRoute: this.lastOffRoute,
      segments: this.kalman.segments,
      isNativeAndroidService: isAndroidNative()
    };
  }

  async restoreSession(): Promise<void> {
    const saved = await this.store.db.getActiveTrackingSession<ActiveTrackerSession>();
    if (saved && saved.isRecording && saved.sessionId) {
      this.session = saved;
      this.kalman = new UnifiedKalmanTracker();
      // Replay all persisted raw samples from IndexedDB or Native SQLite in strict timestamp order
      const localSamples = await this.store.db.queryRawGpsSamples(saved.sessionId, 0);
      for (const s of localSamples) {
        this.kalman.ingest({
          lat: s.lat,
          lon: s.lon,
          ele: s.altitude,
          accuracy: s.accuracy,
          speed: s.speed,
          timestampMs: s.timestampMs,
          segmentId: s.segmentId
        });
      }
      if (isAndroidNative()) {
        const nativeState = await NativeTracking.getServiceState();
        if (!nativeState.serviceRunning) {
          // A persisted SQLite session can outlive the Android service after process/force-stop.
          // Keep the session recoverable, but require a visible user action to start its FGS again.
          this.session.isPaused = true;
          this.session.autoPaused = false;
          await this.persistSessionMeta();
        }
        await this.syncFromNativeSqlite();
      }
      if (!this.session.isPaused) {
        this.startTimersAndWatchers();
      }
      this.emit();
    }
  }

  async syncFromNativeSqlite(strict = false): Promise<number> {
    if (!isAndroidNative() || !this.session.sessionId) return 0;
    let totalProcessed = 0;
    try {
      // Drain the native queue in bounded pages. This is important when the WebView
      // was suspended for a long time and finishTracking is called before the next timer tick.
      for (let page = 0; page < 100; page++) {
        const res = await NativeTracking.getUnsyncedSamples({
          sessionId: this.session.sessionId,
          afterTimestampMs: this.session.lastSyncedNativeTs,
          limit: 5000
        });
        if (!res.samples.length) break;
        for (const sample of res.samples) {
          // Keep a second durable copy in IndexedDB. If syncing is interrupted, replay is
          // deduplicated by (sessionId, timestampMs) instead of losing a partially handled batch.
          await this.processRawSample(sample, true);
        }
        const maxTs = res.samples[res.samples.length - 1]!.timestampMs;
        await NativeTracking.markSamplesSynced({ sessionId: this.session.sessionId, upToTimestampMs: maxTs });
        this.session.lastSyncedNativeTs = maxTs;
        totalProcessed += res.samples.length;
        await this.persistSessionMeta();
        if (res.samples.length < 5000) break;
      }
      this.emit();
      return totalProcessed;
    } catch (err) {
      console.warn('Native SQLite sync failed:', err);
      if (strict) throw err;
      return totalProcessed;
    }
  }

  async startTracking(mode: GpsMode = 'HIGH_ACCURACY'): Promise<void> {
    if (this.session.isRecording) return;
    const sid = `trk-${Date.now()}`;
    const now = Date.now();
    this.kalman = new UnifiedKalmanTracker();
    this.offRouteDetector.reset();
    this.idleSinceMs = null;
    this.session = {
      sessionId: sid,
      isRecording: true,
      isPaused: false,
      autoPaused: false,
      mode,
      startTimeMs: now,
      lastAccountingAtMs: now,
      lastSyncedNativeTs: 0,
      restTimeMs: 0,
      restCount: 0,
      checkpoints: []
    };
    await this.persistSessionMeta();

    if (isAndroidNative()) {
      try {
        // Native bridge requests runtime location/notification permissions before starting the FGS.
        await NativeTracking.startSession({ sessionId: sid, mode });
      } catch (error) {
        this.session = this.emptySession();
        this.kalman = new UnifiedKalmanTracker();
        await this.persistSessionMeta();
        this.emit();
        throw error;
      }
    }
    this.startTimersAndWatchers();
    this.emit();
  }

  async pauseTracking(autoPaused = false): Promise<void> {
    if (!this.session.isRecording || this.session.isPaused) return;
    this.syncRestAccounting();
    // Ask Android to pause first. If native pause fails, preserve the active UI state.
    if (isAndroidNative()) {
      if (autoPaused) await NativeTracking.setTrackingMode({ mode: 'BATTERY_SAVER' });
      else await NativeTracking.pauseSession();
    }
    this.session.isPaused = true;
    this.session.autoPaused = autoPaused;
    this.session.restCount += 1;
    this.stopWatchersOnly();
    await this.persistSessionMeta();
    this.emit();
  }

  async resumeTracking(): Promise<void> {
    if (!this.session.isRecording || !this.session.isPaused) return;
    this.syncRestAccounting();
    const wasAutoPaused = this.session.autoPaused;
    // Auto-pause deliberately leaves the native FGS collecting low-rate samples
    // so it can detect movement. Do not start a second native location request.
    if (isAndroidNative()) {
      if (wasAutoPaused) await NativeTracking.setTrackingMode({ mode: this.session.mode });
      else await NativeTracking.resumeSession();
    }
    this.session.isPaused = false;
    this.session.autoPaused = false;
    this.idleSinceMs = null;
    this.activeSinceResumeMs = Date.now();
    this.startTimersAndWatchers();
    await this.persistSessionMeta();
    this.emit();
  }

  /**
   * Atomic completion: writes CompletedTrack and clears active session in one transaction.
   * Preserves active session on failure.
   */
  async finishTracking(): Promise<CompletedTrack> {
    if (this.finishing || !this.session.isRecording) {
      throw new Error('Không có phiên ghi nào đang hoạt động.');
    }
    this.finishing = true;
    this.syncRestAccounting();
    this.stopWatchersOnly();
    if (this.timerHandle) {
      clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
    if (isAndroidNative()) {
      await this.syncFromNativeSqlite(true);
    }

    const snap = this.getSnapshot();
    const trip = this.store.getActiveTrip();
    const trail = this.store.getActiveTrail();
    const report: CompletedTrack = {
      id: `rep-${Date.now()}`,
      tripId: trip?.id ?? null,
      trailId: trail?.id ?? null,
      tripName: trip?.name ?? trail?.name ?? 'Chuyến trekking',
      location: trip?.location ?? 'Chưa xác minh',
      finishedAt: new Date().toISOString(),
      movingTimeMs: snap.stats.movingTimeMs,
      restTimeMs: snap.stats.restTimeMs,
      gpsGapTimeMs: snap.stats.gpsGapTimeMs,
      totalElapsedMs: snap.stats.elapsedTimeMs,
      restCount: this.session.restCount,
      distanceMeters: snap.stats.totalDistanceM,
      maxEle: snap.stats.maxEleM,
      eleGain: snap.stats.totalAscentM,
      segments: structuredClone(this.kalman.segments),
      checkpoints: structuredClone(this.session.checkpoints)
    };

    try {
      await this.store.db.completeTrackAtomically(report);
    } catch (err) {
      this.finishing = false;
      // Keep collecting/syncing if the atomic report write failed.
      if (this.session.isRecording && !this.session.isPaused) this.startTimersAndWatchers();
      throw err;
    }

    if (isAndroidNative()) {
      try { await NativeTracking.stopSession(); }
      catch (err) { console.error('Native GPS stop after saved track failed:', err); }
    }
    this.session = this.emptySession();
    this.kalman = new UnifiedKalmanTracker();
    this.finishing = false;
    await this.store.reloadAll();
    this.emit();
    return report;
  }

  async addQuickCheckpoint(
    type: TrackCheckpoint['type'],
    label: string,
    note = '',
    fallbackLat?: number | null,
    fallbackLon?: number | null
  ): Promise<TrackCheckpoint> {
    const cp: TrackCheckpoint = {
      id: `cp-${Date.now()}`,
      type,
      label,
      note,
      lat: this.lastFix?.lat ?? fallbackLat ?? null,
      lon: this.lastFix?.lon ?? fallbackLon ?? null,
      ele: this.lastFix?.ele ?? null,
      timestamp: Date.now()
    };
    this.session.checkpoints.unshift(cp);
    await this.persistSessionMeta();
    this.emit();
    return cp;
  }

  muteOffRoute(): void {
    this.offRouteDetector.setMuted(true);
    this.emit();
  }

  /**
   * Process a single raw GPS sample (from Native SQLite or Web Geolocation).
   * Persists raw sample BEFORE running Kalman/navigation updates.
   */
  async processRawSample(sample: RawGpsSampleRecord, persistToDb = true): Promise<void> {
    if (persistToDb) {
      const inserted = await this.store.db.appendRawGpsSample(sample);
      if (!inserted) return; // Deduplicated identical timestamp
    }

    this.lastFix = {
      lat: sample.lat,
      lon: sample.lon,
      ele: sample.altitude,
      accuracy: sample.accuracy,
      heading: sample.bearing,
      timestamp: sample.timestampMs
    };

    // Auto-Pause / Auto-Resume check
    const rawSpeedKmh = sample.speed !== null && Number.isFinite(sample.speed) ? sample.speed * 3.6 : null;
    if (this.autoPauseEnabled && this.session.isRecording) {
      if (!this.session.isPaused && rawSpeedKmh !== null && rawSpeedKmh < 0.6) {
        if (this.idleSinceMs === null) this.idleSinceMs = sample.timestampMs;
        else if (sample.timestampMs - this.idleSinceMs >= 20_000) {
          await this.pauseTracking(true);
          return;
        }
      } else if (this.session.isPaused && this.session.autoPaused && rawSpeedKmh !== null && rawSpeedKmh >= 1.2) {
        await this.resumeTracking();
      } else {
        this.idleSinceMs = null;
      }
    }

    if (!this.session.isRecording || this.session.isPaused) {
      this.emit();
      return;
    }

    const res = this.kalman.ingest({
      lat: sample.lat,
      lon: sample.lon,
      ele: sample.altitude,
      accuracy: sample.accuracy,
      speed: sample.speed,
      timestampMs: sample.timestampMs,
      segmentId: sample.segmentId
    });

    const trail = this.store.getActiveTrail();
    if (trail && res.accepted) {
      const movingHours = this.kalman.movingTimeMs / 3600000;
      const avgSpd = movingHours > 0.002 ? (this.kalman.distanceMeters / 1000) / movingHours : null;
      this.lastRouteProgress = evaluateRouteProgress(sample.lat, sample.lon, trail, avgSpd);
      this.lastOffRoute = this.offRouteDetector.evaluate(
        sample.lat,
        sample.lon,
        sample.accuracy,
        this.store.settings.offRouteThresholdMeters,
        trail.segments,
        sample.timestampMs
      );
    }

    this.emit();
  }

  private syncRestAccounting(): void {
    const now = Date.now();
    if (this.session.isRecording && this.session.isPaused && this.session.lastAccountingAtMs) {
      this.session.restTimeMs += Math.max(0, Math.min(now - this.session.lastAccountingAtMs, 24 * 3600 * 1000));
    }
    this.session.lastAccountingAtMs = now;
  }

  private async persistSessionMeta(): Promise<void> {
    await this.store.db.saveActiveTrackingSession(this.session);
  }

  private startTimersAndWatchers(): void {
    if (!this.timerHandle) {
      this.timerHandle = setInterval(() => {
        this.syncRestAccounting();
        if (isAndroidNative()) {
          void this.syncFromNativeSqlite();
        }
        this.emit();
      }, 2000);
    }

    if (!isAndroidNative() && this.webWatchId === null && typeof navigator !== 'undefined' && 'geolocation' in navigator && window.isSecureContext) {
      const opts: PositionOptions =
        this.session.mode === 'BATTERY_SAVER'
          ? { enableHighAccuracy: false, maximumAge: 5000, timeout: 20000 }
          : { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 };

      this.webWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          void this.processRawSample({
            sessionId: this.session.sessionId,
            segmentId: Math.max(1, this.kalman.segments.length),
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            altitude: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            verticalAccuracy: null,
            speed: pos.coords.speed,
            bearing: pos.coords.heading,
            timestampMs: pos.timestamp || Date.now(),
            provider: 'web-geolocation',
            syncedToJs: true
          });
        },
        () => {},
        opts
      );
    }
  }


  /**
   * Starts a virtual simulated trek at home using an existing trail's points.
   * Feeds realistic GPS fixes into Kalman, Map, Splits, GAP, and Off-Route detector
   * without touching real Native SQLite GPS storage.
   */
  async startVirtualTrek(points: GeoPoint[], speedMultiplier = 5): Promise<void> {
    if (points.length < 2) throw new Error('Tuyến đường cần ít nhất 2 điểm để chạy giả lập.');
    if (this.session.isRecording && !this.session.isSimulated) {
      throw new Error('Đang có phiên ghi GPS thật. Hãy kết thúc phiên thật trước khi chạy giả lập.');
    }
    this.stopVirtualTimerOnly();
    this.virtualPoints = points;
    this.virtualIdx = 0;
    this.virtualSpeedMultiplier = Math.max(1, Math.min(30, speedMultiplier));
    this.virtualOffRouteEnabled = false;
    this.virtualSimTimeMs = Date.now();

    const sid = `sim-${Date.now()}`;
    this.kalman = new UnifiedKalmanTracker();
    this.offRouteDetector = new OffRouteDetector();
    this.lastRouteProgress = null;
    this.lastOffRoute = null;
    this.session = {
      sessionId: sid,
      isRecording: true,
      isPaused: false,
      autoPaused: false,
      mode: 'HIGH_ACCURACY',
      startTimeMs: Date.now(),
      lastAccountingAtMs: Date.now(),
      lastSyncedNativeTs: 0,
      restTimeMs: 0,
      restCount: 0,
      checkpoints: [],
      isSimulated: true
    };

    const feedStep = () => {
      if (!this.session.isRecording || !this.session.isSimulated || this.session.isPaused) return;
      if (this.virtualIdx >= this.virtualPoints.length) {
        this.virtualIdx = 0; // loop smoothly for continuous testing
      }
      const pt = this.virtualPoints[this.virtualIdx]!;
      const prev = this.virtualIdx > 0 ? this.virtualPoints[this.virtualIdx - 1]! : pt;
      this.virtualIdx++;

      // Advance simulated clock realistically (~1.1 m/s hiking speed)
      const dLat = (pt.lat - prev.lat) * 111320;
      const dLon = (pt.lon - prev.lon) * 111320 * Math.cos((pt.lat * Math.PI) / 180);
      const stepMeters = Math.hypot(dLat, dLon);
      const stepMs = Math.max(1200, Math.round((stepMeters / 1.15) * 1000));
      this.virtualSimTimeMs += stepMs;

      const latOffset = this.virtualOffRouteEnabled ? 0.00085 : 0; // ~95m off-route deviation
      const speedMs = stepMeters > 0.2 ? Math.min(3.5, stepMeters / (stepMs / 1000)) : 1.1;

      void this.processRawSample(
        {
          sessionId: this.session.sessionId,
          segmentId: 1,
          lat: pt.lat + latOffset,
          lon: pt.lon + latOffset,
          altitude: pt.ele ?? 120,
          accuracy: 4.5,
          verticalAccuracy: 6,
          speed: speedMs,
          bearing: 45,
          timestampMs: this.virtualSimTimeMs,
          provider: 'virtual-simulator',
          syncedToJs: true
        },
        false
      );
    };

    feedStep();
    const intervalMs = Math.max(150, Math.round(1000 / this.virtualSpeedMultiplier));
    this.virtualTimer = setInterval(feedStep, intervalMs);
    this.emit();
  }

  setVirtualSpeed(speedMultiplier: number): void {
    this.virtualSpeedMultiplier = Math.max(1, Math.min(30, speedMultiplier));
    if (this.session.isSimulated && this.virtualTimer) {
      clearInterval(this.virtualTimer);
      const intervalMs = Math.max(150, Math.round(1000 / this.virtualSpeedMultiplier));
      this.virtualTimer = setInterval(() => {
        if (!this.session.isRecording || !this.session.isSimulated || this.session.isPaused) return;
        if (this.virtualIdx >= this.virtualPoints.length) this.virtualIdx = 0;
        const pt = this.virtualPoints[this.virtualIdx++]!;
        this.virtualSimTimeMs += 3000;
        const latOffset = this.virtualOffRouteEnabled ? 0.00085 : 0;
        void this.processRawSample(
          {
            sessionId: this.session.sessionId,
            segmentId: 1,
            lat: pt.lat + latOffset,
            lon: pt.lon + latOffset,
            altitude: pt.ele ?? 120,
            accuracy: 4.5,
            verticalAccuracy: 6,
            speed: 1.25,
            bearing: 45,
            timestampMs: this.virtualSimTimeMs,
            provider: 'virtual-simulator',
            syncedToJs: true
          },
          false
        );
      }, intervalMs);
    }
    this.emit();
  }

  toggleVirtualOffRoute(enabled: boolean): void {
    this.virtualOffRouteEnabled = enabled;
    this.emit();
  }

  async stopVirtualTrek(saveToHistory = false): Promise<CompletedTrack | null> {
    this.stopVirtualTimerOnly();
    if (!this.session.isSimulated) return null;
    let saved: CompletedTrack | null = null;
    if (saveToHistory) {
      const snap = this.getSnapshot();
      const trail = this.store.getActiveTrail();
      saved = {
        id: `sim-rep-${Date.now()}`,
        tripId: null,
        trailId: trail?.id ?? null,
        tripName: `[GIẢ LẬP] ${trail?.name ?? 'Tuyến thử nghiệm'}`,
        location: 'Virtual Simulator',
        finishedAt: new Date().toISOString(),
        movingTimeMs: snap.stats.movingTimeMs,
        restTimeMs: snap.stats.restTimeMs,
        gpsGapTimeMs: 0,
        totalElapsedMs: snap.stats.elapsedTimeMs,
        restCount: 0,
        distanceMeters: snap.stats.totalDistanceM,
        maxEle: snap.stats.maxEleM,
        eleGain: snap.stats.totalAscentM,
        segments: structuredClone(this.kalman.segments),
        checkpoints: structuredClone(this.session.checkpoints)
      };
      await this.store.db.completeTrackAtomically(saved);
      await this.store.reloadAll();
    }
    this.session = this.emptySession();
    this.kalman = new UnifiedKalmanTracker();
    this.lastFix = null;
    this.lastRouteProgress = null;
    this.lastOffRoute = null;
    this.emit();
    return saved;
  }

  private stopVirtualTimerOnly(): void {
    if (this.virtualTimer) {
      clearInterval(this.virtualTimer);
      this.virtualTimer = null;
    }
  }

  private stopWatchersOnly(): void {
    if (this.webWatchId !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.webWatchId);
      this.webWatchId = null;
    }
  }
}
