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
  stopSession(): Promise<{ stopped: boolean }>;
  getUnsyncedSamples(options: { sessionId: string; afterTimestampMs: number; limit?: number }): Promise<{ samples: RawGpsSampleRecord[]; count: number }>;
  markSamplesSynced(options: { sessionId: string; upToTimestampMs: number }): Promise<{ updated: number }>;
  getServiceState(): Promise<{ activeSession: NativeSessionState | null }>;
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>;
  openBatteryOptimizationSettings(): Promise<void>;
}

export const NativeTracking = registerPlugin<NativeTrackingPluginApi>('NativeTracking');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}
