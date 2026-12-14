export type RegionPackDataKind = 'vector' | 'dem' | 'hillshade' | 'contour' | 'poi' | 'raster';

export interface RegionPackFileEntry {
  kind: RegionPackDataKind;
  fileName: string;
  url?: string;
  sizeBytes: number;
  sha256: string;
  minZoom: number;
  maxZoom: number;
  encoding?: 'terrarium' | 'mapbox' | 'mvt' | 'png' | 'webp' | 'geojson';
}

export interface RegionPackManifest {
  id: string;
  name: string;
  version: string;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  polygon?: Array<[number, number]>;
  totalSizeBytes: number;
  checksumSha256: string; // manifest or archive checksum
  source: string;
  license: string;
  licenseCheckedAt: string;
  dataDate: string;
  attribution: string;
  files: RegionPackFileEntry[];
}

export interface InstalledRegionPack {
  manifest: RegionPackManifest;
  installedAt: string;
  updatedAt: string;
  status: 'complete' | 'partial' | 'corrupted';
  verifiedSha256: boolean;
  bytesOnDisk: number;
  missingFiles: string[];
  storageBackend: 'opfs' | 'filesystem' | 'indexeddb';
}

export interface RegionDownloadState {
  packId: string;
  status: 'idle' | 'downloading' | 'paused' | 'verifying' | 'completed' | 'error';
  bytesDownloaded: number;
  totalBytes: number;
  currentFile: string;
  errorMessage?: string;
}

export interface MapLayerMeta {
  id: string;
  name: string;
  group: 'base' | 'terrain' | 'overlay' | 'custom';
  visible: boolean;
  opacity: number;
  legend: string;
  attribution: string;
  source: string;
  offlineReady: boolean;
  onlineOnly: boolean;
  updatedAt: string | null;
}

export type CameraFollowMode =
  | 'free'
  | 'followMe'
  | 'followDirection'
  | 'headingUp'
  | 'northUp'
  | 'lookAhead';

export type FlythroughCameraMode =
  | 'trail'
  | 'aerial'
  | 'topdown'
  | 'orbit'
  | 'low';

export type QualityMode = 'smooth' | 'balanced' | 'high' | 'adaptive';
