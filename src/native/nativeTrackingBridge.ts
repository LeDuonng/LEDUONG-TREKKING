import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RawGpsSampleRecord } from '../core/types';

export interface NativeSessionState {
  sessionId: string;
  isRecording: boolean;
  isPaused: boolean;
  currentSegmentId: number;
  mode: 'HIGH_ACCURACY' | 'BALANCED' | 'BATTERY_SAVER';
  startedAtMs: number;
  lastSampleTimestampMs: number | null;
}

interface NativeTrackingPluginApi {
  startSession(options: { sessionId: string; mode: string }): Promise<{ sessionId: string; started: boolean }>;
  pauseSession(): Promise<{ paused: boolean }>;
  resumeSession(): Promise<{ resumed: boolean }>;
  setTrackingMode(options: { mode: 'HIGH_ACCURACY' | 'BALANCED' | 'BATTERY_SAVER' }): Promise<{ mode: string; updated: boolean }>;
  stopSession(): Promise<{ stopped: boolean }>;
  updateLiveMetrics(options: {
    distanceText: string;
    durationText: string;
    elevationText: string;
    paceText: string;
    isSimulated?: boolean;
  }): Promise<{ updated: boolean }>;
  testHyperIsland(): Promise<{
    sent: boolean;
    protocol: number;
    focusPermission: boolean;
    hyperOsVersion: string;
  }>;
  getUnsyncedSamples(options: { sessionId: string; afterTimestampMs: number; limit?: number }): Promise<{ samples: RawGpsSampleRecord[]; count: number }>;
  markSamplesSynced(options: { sessionId: string; upToTimestampMs: number }): Promise<{ updated: number }>;
  getServiceState(): Promise<{ activeSession: NativeSessionState | null; serviceRunning: boolean }>;
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>;
  openBatteryOptimizationSettings(): Promise<void>;
  getRuntimeStatus(): Promise<NativeRuntimeStatus>;
  requestLocationPermission(): Promise<{ granted: boolean; fine: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openAppSettings(): Promise<void>;
  openLocationSettings(): Promise<void>;
}

export interface NativeRuntimeStatus {
  platform: 'android';
  sdkInt: number;
  fineLocation: boolean;
  coarseLocation: boolean;
  locationGranted: boolean;
  notificationsGranted: boolean;
  locationEnabled: boolean;
  batteryOptimizationIgnored: boolean;
  activeSession: NativeSessionState | null;
  serviceRunning: boolean;
  isXiaomiDevice: boolean;
  hyperOsVersion: string;
  focusProtocol: number;
  islandFeature: boolean;
  focusNotificationPermission: boolean;
  backgroundLocationPermissionRequired: false;
}

export const NativeTracking = registerPlugin<NativeTrackingPluginApi>('NativeTracking');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}
