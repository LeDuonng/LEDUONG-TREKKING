import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { PMTiles, Protocol } from 'pmtiles';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import type { GeoPoint, Mountain, Trail, Waypoint } from '../core/types';
import { haversineMeters } from '../geo/geoMath';
import {
  buildFlythroughTimeline,
  computeFlythroughDurationMs,
  sampleFlythroughPose,
  type FlythroughCameraPose,
  type FlythroughTimeline
} from './flythroughEngine';
import { createDefaultLayerRegistry } from './mapLayers';
import { PerformanceController } from './performanceController';
import type { RegionPackManager } from './regionPackManager';
import type {
  CameraFollowMode,
  FlythroughCameraMode,
  InstalledRegionPack,
  MapLayerMeta,
  QualityMode
} from './regionPackTypes';
import {
  computeSlopeAndAspect,
  decodeMapboxTerrainElevation,
  decodeTerrariumElevation,
  lonLatToTileXY,
  summarizeMeasuredPath,
  type TerrainMeasurePoint
} from './terrainMath';

export interface LiveGpsFix {
  lat: number;
  lon: number;
  altitude: number | null;
  accuracy: number | null;
  heading: number | null;
  speedMs: number | null;
  timestamp: number;
  sourceLabel: 'gnss';
}

export interface TerrainInspectReport {
  lat: number;
  lon: number;
  demEleM: number | null;
  demSource: string;
  slopeDegrees: number | null;
  slopePercent: number | null;
  aspectDegrees: number | null;
  aspectCardinal: string | null;
}

export interface FlythroughHudState {
  status: 'idle' | 'playing' | 'paused' | 'finished';
  progress: number;
  segmentIndex: number;
  totalSegments: number;
  distanceTraveledM: number;
  totalDistanceM: number;
  eleM: number | null;
}

let pmtilesProtocolRegistered = false;
const localPmtilesReaders = new Map<string, { sourceKey: string; reader: PMTiles }>();
let activePackResolver: RegionPackManager | null = null;

function ensurePmtilesProtocol(packManager: RegionPackManager): void {
  activePackResolver = packManager;
  if (pmtilesProtocolRegistered) return;
  pmtilesProtocolRegistered = true;

  const remoteProto = new Protocol();
  maplibregl.addProtocol('pmtiles', async (params: { url: string }, abortController: AbortController) => {
    // Custom offline local pack URL: pmtiles://local/<packId>/<fileName>/{z}/{x}/{y}
    const localMatch = params.url.match(/^pmtiles:\/\/local\/([^/]+)\/([^/]+)\/(\d+)\/(\d+)\/(\d+)/);
    if (localMatch && activePackResolver) {
      const [, packId, fileName, zStr, xStr, yStr] = localMatch;
      const decodedPackId = decodeURIComponent(packId!);
      const decodedFileName = decodeURIComponent(fileName!);
      const cacheKey = `${decodedPackId}::${decodedFileName}`;
      const src = await activePackResolver.getLocalPmtilesSource(decodedPackId, decodedFileName);
      if (!src) return { data: new ArrayBuffer(0) };
      let cached = localPmtilesReaders.get(cacheKey);
      if (!cached || cached.sourceKey !== src.getKey()) {
        cached = { sourceKey: src.getKey(), reader: new PMTiles(src) };
        localPmtilesReaders.set(cacheKey, cached);
        if (localPmtilesReaders.size > 96) {
          const oldestKey = localPmtilesReaders.keys().next().value;
          if (oldestKey && oldestKey !== cacheKey) localPmtilesReaders.delete(oldestKey);
        }
      }
      const tile = await cached.reader.getZxy(Number(zStr), Number(xStr), Number(yStr));
      return { data: tile?.data ?? new ArrayBuffer(0) };
    }
    return remoteProto.tile(params as unknown as Parameters<Protocol['tile']>[0], abortController);
  });
}

function metersToGeoCirclePolygon(lat: number, lon: number, radiusMeters: number, steps = 32): Array<[number, number]> {
  const coords: Array<[number, number]> = [];
  const dLat = radiusMeters / 110540;
  const dLon = radiusMeters / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return coords;
}

export class UnifiedMapEngine {
  private map: maplibregl.Map | null = null;
  private containerEl: HTMLElement | null = null;
  private readonly packManager: RegionPackManager;
  readonly perf = new PerformanceController();

  layers: MapLayerMeta[] = [];
  installedPacks: InstalledRegionPack[] = [];
  is3D = false;
  exaggeration = 1.3;
  cameraMode: CameraFollowMode = 'free';
  liveGps: LiveGpsFix | null = null;
  compassHeadingDeg: number | null = null;

  // Terrain tools
  terrainTapActive = false;
  measureActive = false;
  measuredPoints: TerrainMeasurePoint[] = [];

  // Flythrough
  private flyTimeline: FlythroughTimeline = { segments: [], totalDistanceM: 0 };
  private flyStatus: FlythroughHudState['status'] = 'idle';
  private flyProgress = 0;
  private flySpeedMultiplier = 1;
  private flyCustomMetersPerSec = 100;
  private flyCameraMode: FlythroughCameraMode = 'trail';
  private flySegmentFilter: number | null = null;
  private flyRaf: number | null = null;
  private flyLastTs = 0;
  private flyLastHudTs = 0;

  // Context / telemetry counters
  contextLostCount = 0;
  setDataCountDuringFly = 0;
  hudUpdateCountDuringFly = 0;
  private isDestroying = false;

  private activeTrail: Trail | null = null;
  private activeMountain: Mountain | null = null;
  private recordedSegments: GeoPoint[][] = [];
  private dangerPoints: Waypoint[] = [];
  private customLayers: Array<{ id: string; name: string; geojson: unknown; color: string }> = [];

  private onFlyHud?: (state: FlythroughHudState) => void;
  private onTerrainTap?: (report: TerrainInspectReport) => void;
  private onMeasureChange?: (points: TerrainMeasurePoint[]) => void;
  private onContextEvent?: (lost: boolean) => void;

  // Smooth GPS follow damping
  private smoothCamLat: number | null = null;
  private smoothCamLon: number | null = null;

  constructor(packManager: RegionPackManager) {
    this.packManager = packManager;
    ensurePmtilesProtocol(packManager);
  }

  setCallbacks(cbs: {
    onFlyHud?: (state: FlythroughHudState) => void;
    onTerrainTap?: (report: TerrainInspectReport) => void;
    onMeasureChange?: (points: TerrainMeasurePoint[]) => void;
    onContextEvent?: (lost: boolean) => void;
  }): void {
    this.onFlyHud = cbs.onFlyHud;
    this.onTerrainTap = cbs.onTerrainTap;
    this.onMeasureChange = cbs.onMeasureChange;
    this.onContextEvent = cbs.onContextEvent;
  }

  async refreshPacksAndLayers(): Promise<void> {
    this.installedPacks = (await this.packManager.listInstalledPacks()).filter((pack) => pack.status === 'complete' && pack.verifiedSha256);
    const prevVisibility = new Map(this.layers.map((l) => [l.id, { visible: l.visible, opacity: l.opacity }]));
    this.layers = createDefaultLayerRegistry(this.installedPacks).map((l) => {
      const prev = prevVisibility.get(l.id);
      return prev ? { ...l, visible: prev.visible, opacity: prev.opacity } : l;
    });
  }

  private buildStyleSpec(presetDemMaxZoom: number): maplibregl.StyleSpecification {
    const rasterCandidate = this.installedPacks
      .map((pack) => ({ pack, file: pack.manifest.files.find((file) => file.kind === 'raster') }))
      .find((entry) => Boolean(entry.file));
    const rasterPack = rasterCandidate?.pack;
    const rasterFile = rasterCandidate?.file;
    const hillshadeCandidate = this.installedPacks
      .map((pack) => ({ pack, file: pack.manifest.files.find((file) => file.kind === 'hillshade') }))
      .find((entry) => Boolean(entry.file));
    const hillshadePack = hillshadeCandidate?.pack;
    const hillshadeFile = hillshadeCandidate?.file;
    const demCandidate = this.installedPacks
      .map((pack) => ({ pack, file: pack.manifest.files.find((file) => file.kind === 'dem') }))
      .find((entry) => Boolean(entry.file));
    const demPack = demCandidate?.pack;
    const demFile = demCandidate?.file;

    const sources: maplibregl.StyleSpecification['sources'] = {};
    const layers: maplibregl.LayerSpecification[] = [
      { id: 'bg-offline', type: 'background', paint: { 'background-color': '#e2e8f0' } }
    ];

    if (rasterPack && rasterFile) {
      sources.offline_base = {
        type: 'raster',
        tiles: [`pmtiles://local/${encodeURIComponent(rasterPack.manifest.id)}/${encodeURIComponent(rasterFile.fileName)}/{z}/{x}/{y}`],
        tileSize: 256,
        minzoom: rasterFile.minZoom,
        maxzoom: rasterFile.maxZoom,
        attribution: rasterPack.manifest.attribution
      };
      layers.push({
        id: 'layer-offline-base',
        type: 'raster',
        source: 'offline_base',
        layout: { visibility: this.isLayerVisible('topo') ? 'visible' : 'none' },
        paint: { 'raster-opacity': this.getLayerOpacity('topo') }
      });
    }
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      // Keep online fallback sources available even when a local PMTiles pack is installed.
      sources.online_topo = {
        type: 'raster',
        tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 17,
        attribution: 'OpenTopoMap (CC-BY-SA)'
      };
      sources.online_osm = {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors'
      };
      sources.online_sat = {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Esri World Imagery'
      };
      layers.push(
        {
          id: 'layer-online-topo',
          type: 'raster',
          source: 'online_topo',
          layout: { visibility: this.isLayerVisible('topo') && !rasterFile && !this.hasOfflineVectorGroup('topo') ? 'visible' : 'none' },
          paint: { 'raster-opacity': this.getLayerOpacity('topo') }
        },
        {
          id: 'layer-online-osm',
          type: 'raster',
          source: 'online_osm',
          layout: { visibility: this.isLayerVisible('street') && !this.hasOfflineVectorGroup('street') ? 'visible' : 'none' },
          paint: { 'raster-opacity': this.getLayerOpacity('street') }
        },
        {
          id: 'layer-online-sat',
          type: 'raster',
          source: 'online_sat',
          layout: { visibility: this.isLayerVisible('satellite') || this.isLayerVisible('sat_terrain') ? 'visible' : 'none' },
          paint: { 'raster-opacity': this.getLayerOpacity('satellite') }
        }
      );
    }

    // Render locally installed MVT layers only when their PMTiles metadata declares
    // a source-layer that this style knows how to draw. Unknown layer schemas remain
    // installed but are not advertised as rendered offline basemaps.
    const vectorCandidates = this.installedPacks.flatMap((pack) => pack.manifest.files
      .filter((file) => file.encoding === 'mvt' || file.kind === 'vector' || file.kind === 'contour' || file.kind === 'poi')
      .map((file) => ({ pack, file, names: file.vectorLayers ?? (pack.manifest.files.filter((candidate) => candidate.kind === 'vector' || candidate.kind === 'contour' || candidate.kind === 'poi').length === 1 ? pack.manifest.vectorLayerNames ?? [] : []) }))
      .filter((candidate) => candidate.names.length > 0));

    const topoIds = new Set(['earth', 'landcover', 'landuse', 'natural', 'water', 'building', 'buildings']);
    const streetIds = new Set(['transportation', 'transportation_name', 'waterway', 'boundary', 'boundaries', 'road', 'roads']);
    const contourIds = new Set(['contour', 'contours']);
    const poiIds = new Set(['poi', 'pois', 'mountain_peak', 'place', 'places']);
    let vectorSourceIndex = 0;
    for (const candidate of vectorCandidates) {
      const sourceId = `offline_vector_${vectorSourceIndex}`;
      sources[sourceId] = {
        type: 'vector',
        tiles: [`pmtiles://local/${encodeURIComponent(candidate.pack.manifest.id)}/${encodeURIComponent(candidate.file.fileName)}/{z}/{x}/{y}`],
        minzoom: candidate.file.minZoom,
        maxzoom: candidate.file.maxZoom,
        attribution: candidate.pack.manifest.attribution
      };
      for (const rawName of candidate.names) {
        const sourceLayer = rawName.toLowerCase();
        const slug = sourceLayer.replace(/[^a-z0-9_-]/g, '-');
        let mapGroup: 'topo' | 'street' | 'contour' | 'poi' | null = null;
        let layer: maplibregl.LayerSpecification | null = null;
        if (topoIds.has(sourceLayer)) {
          mapGroup = 'topo';
          const color = sourceLayer === 'water' ? '#9dc8e8' : ['building', 'buildings'].includes(sourceLayer) ? '#cbd5e1' : sourceLayer === 'landuse' ? '#dce8d2' : sourceLayer === 'earth' ? '#e7e5d8' : '#e6eddc';
          layer = { id: `layer-offline-vector-topo-${vectorSourceIndex}-${slug}`, type: 'fill', source: sourceId, 'source-layer': rawName, layout: { visibility: this.isLayerVisible('topo') ? 'visible' : 'none' }, paint: { 'fill-color': color, 'fill-outline-color': '#a8b5a2', 'fill-opacity': this.getLayerOpacity('topo') } };
        } else if (streetIds.has(sourceLayer)) {
          mapGroup = 'street';
          layer = { id: `layer-offline-vector-street-${vectorSourceIndex}-${slug}`, type: 'line', source: sourceId, 'source-layer': rawName, layout: { visibility: this.isLayerVisible('street') ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': sourceLayer === 'waterway' ? '#6baed6' : '#64748b', 'line-width': sourceLayer === 'boundary' ? 1 : 1.6, 'line-opacity': this.getLayerOpacity('street') } };
        } else if (contourIds.has(sourceLayer)) {
          mapGroup = 'contour';
          layer = { id: `layer-offline-vector-contour-${vectorSourceIndex}-${slug}`, type: 'line', source: sourceId, 'source-layer': rawName, layout: { visibility: this.isLayerVisible('contour') ? 'visible' : 'none' }, paint: { 'line-color': '#a16207', 'line-width': 1, 'line-opacity': this.getLayerOpacity('contour') } };
        } else if (poiIds.has(sourceLayer)) {
          mapGroup = 'poi';
          layer = { id: `layer-offline-vector-poi-${vectorSourceIndex}-${slug}`, type: 'circle', source: sourceId, 'source-layer': rawName, layout: { visibility: this.isLayerVisible('poi') ? 'visible' : 'none' }, paint: { 'circle-radius': 3, 'circle-color': '#0f766e', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1, 'circle-opacity': this.getLayerOpacity('poi') } };
        }
        if (layer && mapGroup) layers.push(layer);
      }
      vectorSourceIndex++;
    }

    if (hillshadePack && hillshadeFile) {
      sources.local_hillshade = {
        type: 'raster',
        tiles: [`pmtiles://local/${encodeURIComponent(hillshadePack.manifest.id)}/${encodeURIComponent(hillshadeFile.fileName)}/{z}/{x}/{y}`],
        tileSize: 256,
        minzoom: hillshadeFile.minZoom,
        maxzoom: hillshadeFile.maxZoom,
        attribution: hillshadePack.manifest.attribution
      };
      layers.push({
        id: 'layer-offline-hillshade',
        type: 'raster',
        source: 'local_hillshade',
        layout: { visibility: this.isLayerVisible('hillshade') ? 'visible' : 'none' },
        paint: { 'raster-opacity': this.getLayerOpacity('hillshade') }
      });
    }

    if (demPack && demFile) {
      const demTiles = [`pmtiles://local/${encodeURIComponent(demPack.manifest.id)}/${encodeURIComponent(demFile.fileName)}/{z}/{x}/{y}`];
      const demEncoding = demFile.encoding === 'mapbox' ? 'mapbox' : 'terrarium';
      const demMaxZoom = Math.min(demFile.maxZoom, presetDemMaxZoom);
      sources.local_dem = {
        type: 'raster-dem',
        tiles: demTiles,
        encoding: demEncoding,
        tileSize: 256,
        maxzoom: demMaxZoom
      };
      sources.local_dem_hillshade = {
        type: 'raster-dem',
        tiles: demTiles,
        encoding: demEncoding,
        tileSize: 256,
        maxzoom: demMaxZoom
      };
      layers.push({
        id: 'layer-hillshade',
        type: 'hillshade',
        source: 'local_dem_hillshade',
        layout: { visibility: this.isLayerVisible('hillshade') && !hillshadeFile ? 'visible' : 'none' },
        paint: { 'hillshade-exaggeration': 0.55 }
      });
    }

    const spec: maplibregl.StyleSpecification = { version: 8, sources, layers };
    if (this.is3D && sources.local_dem && this.isLayerVisible('dem')) {
      spec.terrain = { source: 'local_dem', exaggeration: this.exaggeration };
    }
    return spec;
  }

  private hasOfflineVectorGroup(group: 'topo' | 'street' | 'contour' | 'poi'): boolean {
    const names = new Set<string>();
    for (const pack of this.installedPacks) {
      const vectorFiles = pack.manifest.files.filter((file) => file.encoding === 'mvt' || file.kind === 'vector' || file.kind === 'contour' || file.kind === 'poi');
      for (const file of vectorFiles) {
        const sourceNames = file.vectorLayers ?? (vectorFiles.length === 1 ? pack.manifest.vectorLayerNames ?? [] : []);
        sourceNames.forEach((name) => names.add(name.toLowerCase()));
      }
    }
    const groups: Record<typeof group, Set<string>> = {
      topo: new Set(['earth', 'landcover', 'landuse', 'natural', 'water', 'building', 'buildings']),
      street: new Set(['transportation', 'transportation_name', 'waterway', 'boundary', 'boundaries', 'road', 'roads']),
      contour: new Set(['contour', 'contours']),
      poi: new Set(['poi', 'pois', 'mountain_peak', 'place', 'places'])
    };
    return Array.from(names).some((name) => groups[group].has(name));
  }

  private isLayerVisible(id: string): boolean {
    return this.layers.find((l) => l.id === id)?.visible ?? true;
  }

  private getLayerOpacity(id: string): number {
    return this.layers.find((l) => l.id === id)?.opacity ?? 1;
  }

  async mount(
    container: HTMLElement,
    qualityMode: QualityMode = 'balanced',
    center: [number, number] = [0, 20]
  ): Promise<void> {
    this.containerEl = container;
    await this.refreshPacksAndLayers();
    const preset = this.perf.setMode(qualityMode);

    if (this.map) {
      this.destroy();
    }

    const hasSelectedLocation = Boolean(
      this.activeTrail?.segments[0]?.[0] ||
      (this.activeMountain?.lon != null && this.activeMountain?.lat != null)
    );
    const initialCenter: [number, number] =
      this.activeTrail?.segments[0]?.[0]
        ? [this.activeTrail.segments[0][0].lon, this.activeTrail.segments[0][0].lat]
        : (this.activeMountain?.lon != null && this.activeMountain?.lat != null
            ? [this.activeMountain.lon, this.activeMountain.lat]
            : center);

    this.map = new maplibregl.Map({
      container,
      center: initialCenter,
      zoom: hasSelectedLocation ? 14.2 : 2.5,
      pitch: this.is3D ? 60 : 0,
      bearing: 0,
      maxPitch: preset.maxPitch,
      pixelRatio: preset.pixelRatio,
      canvasContextAttributes: { antialias: preset.antialias },
      maxTileCacheSize: preset.maxTileCacheSize,
      style: this.buildStyleSpec(preset.demMaxZoom)
    });

    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    const mapInstance = this.map;
    const canvas = mapInstance.getCanvas();
    canvas.addEventListener('webglcontextlost', (e: Event) => {
      if (this.isDestroying || this.map !== mapInstance) return;
      e.preventDefault();
      this.contextLostCount++;
      this.stopFlythrough();
      this.onContextEvent?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.map !== mapInstance) return;
      this.onContextEvent?.(false);
    });

    this.map.on('click', (ev: maplibregl.MapMouseEvent) => {
      void this.handleMapClick(ev.lngLat.lat, ev.lngLat.lng);
    });

    await new Promise<void>((resolve) => {
      if (!this.map) return resolve();
      this.map.on('load', () => {
        this.ensureOverlaySourcesAndLayers();
        this.syncAllOverlays();
        resolve();
      });
    });
  }

  private ensureOverlaySourcesAndLayers(): void {
    if (!this.map) return;

    const addEmptySource = (id: string) => {
      if (!this.map!.getSource(id)) {
        this.map!.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      }
    };

    // 1. GPX Planned Route
    addEmptySource('src-gpx-route');
    if (!this.map.getLayer('lyr-gpx-casing')) {
      this.map.addLayer({
        id: 'lyr-gpx-casing',
        type: 'line',
        source: 'src-gpx-route',
        paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.8 }
      });
      this.map.addLayer({
        id: 'lyr-gpx-line',
        type: 'line',
        source: 'src-gpx-route',
        paint: { 'line-color': '#ea580c', 'line-width': 4.5, 'line-dasharray': [2, 1.5] }
      });
    }

    // 2. Recorded Track
    addEmptySource('src-recorded-track');
    if (!this.map.getLayer('lyr-recorded-track')) {
      this.map.addLayer({
        id: 'lyr-recorded-track',
        type: 'line',
        source: 'src-recorded-track',
        paint: { 'line-color': '#2563eb', 'line-width': 5, 'line-opacity': 0.9 }
      });
    }

    // 3. Waypoints, POIs, Danger Zones
    addEmptySource('src-waypoints');
    if (!this.map.getLayer('lyr-waypoints')) {
      this.map.addLayer({
        id: 'lyr-waypoints',
        type: 'circle',
        source: 'src-waypoints',
        paint: { 'circle-radius': 6.5, 'circle-color': '#f97316', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }
      });
    }

    addEmptySource('src-pois');
    if (!this.map.getLayer('lyr-pois')) {
      this.map.addLayer({
        id: 'lyr-pois',
        type: 'circle',
        source: 'src-pois',
        paint: { 'circle-radius': 6, 'circle-color': '#10b981', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }
      });
    }

    addEmptySource('src-danger');
    if (!this.map.getLayer('lyr-danger')) {
      this.map.addLayer({
        id: 'lyr-danger',
        type: 'circle',
        source: 'src-danger',
        paint: { 'circle-radius': 8, 'circle-color': '#dc2626', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#fef08a' }
      });
    }

    // 4. Terrain Measurement overlay
    addEmptySource('src-measure');
    if (!this.map.getLayer('lyr-measure-line')) {
      this.map.addLayer({
        id: 'lyr-measure-line',
        type: 'line',
        source: 'src-measure',
        filter: ['==', '$type', 'LineString'],
        paint: { 'line-color': '#8b5cf6', 'line-width': 3.5 }
      });
      this.map.addLayer({
        id: 'lyr-measure-pts',
        type: 'circle',
        source: 'src-measure',
        filter: ['==', '$type', 'Point'],
        paint: { 'circle-radius': 5.5, 'circle-color': '#8b5cf6', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }
      });
    }

    // 5. Custom GeoJSON Layers
    addEmptySource('src-custom-layers');
    if (!this.map.getLayer('lyr-custom-lines')) {
      this.map.addLayer({
        id: 'lyr-custom-lines',
        type: 'line',
        source: 'src-custom-layers',
        paint: { 'line-color': '#14b8a6', 'line-width': 3.5 }
      });
    }

    // 6. Real Live GPS Marker + Accuracy Circle (STRICTLY SEPARATE from route & flythrough!)
    addEmptySource('src-live-gps-accuracy');
    if (!this.map.getLayer('lyr-live-gps-accuracy')) {
      this.map.addLayer({
        id: 'lyr-live-gps-accuracy',
        type: 'fill',
        source: 'src-live-gps-accuracy',
        paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.16 }
      });
    }
    addEmptySource('src-live-gps');
    if (!this.map.getLayer('lyr-live-gps')) {
      this.map.addLayer({
        id: 'lyr-live-gps',
        type: 'circle',
        source: 'src-live-gps',
        paint: {
          'circle-radius': 8.5,
          'circle-color': '#2563eb',
          'circle-stroke-width': 3,
          'circle-stroke-color': '#ffffff'
        }
      });
    }
  }

  setActiveData(trail: Trail | null, mountain: Mountain | null): void {
    this.activeTrail = trail;
    this.activeMountain = mountain;
    this.flyTimeline = buildFlythroughTimeline(trail?.segments ?? [], this.flySegmentFilter);
    this.syncAllOverlays();
  }

  setRecordedSegments(segments: GeoPoint[][]): void {
    this.recordedSegments = segments;
    this.syncRecordedTrack();
  }

  addDangerZone(lat: number, lon: number, name: string, desc = ''): void {
    this.dangerPoints.push({ lat, lon, name, desc, category: 'danger' });
    this.syncDangerZones();
  }

  setCustomLayers(layers: Array<{ id: string; name: string; geojson: unknown; color: string }>): void {
    this.customLayers = layers;
    this.syncCustomLayers();
  }

  private syncAllOverlays(): void {
    if (!this.map || !this.map.isStyleLoaded()) return;
    this.syncGpxRoute();
    this.syncRecordedTrack();
    this.syncWaypointsAndPois();
    this.syncDangerZones();
    this.syncCustomLayers();
    this.syncLiveGps();
    this.syncMeasurement();
  }

  private syncGpxRoute(): void {
    const src = this.map?.getSource('src-gpx-route') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const segs = (this.activeTrail?.segments ?? []).filter((s) => s.length >= 2);
    if (!segs.length) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    const coords = segs.map((s) => s.map((p) => [p.lon, p.lat]));
    src.setData({
      type: 'Feature',
      properties: {},
      geometry: coords.length > 1 ? { type: 'MultiLineString', coordinates: coords } : { type: 'LineString', coordinates: coords[0]! }
    });
  }

  private syncRecordedTrack(): void {
    const src = this.map?.getSource('src-recorded-track') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const segs = this.recordedSegments.filter((s) => s.length >= 2);
    if (!segs.length) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    const coords = segs.map((s) => s.map((p) => [p.lon, p.lat]));
    src.setData({
      type: 'Feature',
      properties: {},
      geometry: coords.length > 1 ? { type: 'MultiLineString', coordinates: coords } : { type: 'LineString', coordinates: coords[0]! }
    });
  }

  private syncWaypointsAndPois(): void {
    const wpSrc = this.map?.getSource('src-waypoints') as maplibregl.GeoJSONSource | undefined;
    if (wpSrc) {
      wpSrc.setData({
        type: 'FeatureCollection',
        features: (this.activeTrail?.waypoints ?? []).map((w) => ({
          type: 'Feature',
          properties: { name: w.name, desc: w.desc },
          geometry: { type: 'Point', coordinates: [w.lon, w.lat] }
        }))
      });
    }
    const poiSrc = this.map?.getSource('src-pois') as maplibregl.GeoJSONSource | undefined;
    if (poiSrc) {
      poiSrc.setData({
        type: 'FeatureCollection',
        features: (this.activeMountain?.pois ?? [])
          .filter((p) => p.lat !== null && p.lon !== null)
          .map((p) => ({
            type: 'Feature',
            properties: { name: p.name, category: p.category },
            geometry: { type: 'Point', coordinates: [p.lon!, p.lat!] }
          }))
      });
    }
  }

  private syncDangerZones(): void {
    const src = this.map?.getSource('src-danger') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: this.dangerPoints.map((d) => ({
        type: 'Feature',
        properties: { name: d.name },
        geometry: { type: 'Point', coordinates: [d.lon, d.lat] }
      }))
    });
  }

  private syncCustomLayers(): void {
    const src = this.map?.getSource('src-custom-layers') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const features: Array<{ type: 'Feature'; properties: Record<string, unknown>; geometry: unknown }> = [];
    for (const c of this.customLayers) {
      const gj = c.geojson as { type?: string; features?: Array<{ type: 'Feature'; properties: Record<string, unknown>; geometry: unknown }> } | null;
      if (gj?.type === 'FeatureCollection' && Array.isArray(gj.features)) {
        features.push(...gj.features);
      }
    }
    src.setData({ type: 'FeatureCollection', features } as unknown as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
  }

  private syncLiveGps(): void {
    const ptSrc = this.map?.getSource('src-live-gps') as maplibregl.GeoJSONSource | undefined;
    const accSrc = this.map?.getSource('src-live-gps-accuracy') as maplibregl.GeoJSONSource | undefined;
    if (!ptSrc || !accSrc) return;

    if (!this.liveGps) {
      ptSrc.setData({ type: 'FeatureCollection', features: [] });
      accSrc.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    ptSrc.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { heading: this.liveGps.heading ?? this.compassHeadingDeg ?? 0 },
        geometry: { type: 'Point', coordinates: [this.liveGps.lon, this.liveGps.lat] }
      }]
    });

    const radius = Math.max(4, this.liveGps.accuracy ?? 10);
    accSrc.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [metersToGeoCirclePolygon(this.liveGps.lat, this.liveGps.lon, radius)] }
      }]
    });
  }

  private syncMeasurement(): void {
    const src = this.map?.getSource('src-measure') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const features: Array<{ type: 'Feature'; properties: Record<string, unknown>; geometry: unknown }> = this.measuredPoints.map((p) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] }
    }));
    if (this.measuredPoints.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: this.measuredPoints.map((p) => [p.lon, p.lat]) }
      });
    }
    src.setData({ type: 'FeatureCollection', features } as unknown as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
  }

  updateRealGps(fix: LiveGpsFix): void {
    this.liveGps = fix;
    this.syncLiveGps();

    if (!this.map || this.cameraMode === 'free' || this.flyStatus === 'playing') return;

    // Exponential damping prevents camera jitter from GNSS coordinate noise
    const alpha = 0.35;
    this.smoothCamLat = this.smoothCamLat === null ? fix.lat : this.smoothCamLat + alpha * (fix.lat - this.smoothCamLat);
    this.smoothCamLon = this.smoothCamLon === null ? fix.lon : this.smoothCamLon + alpha * (fix.lon - this.smoothCamLon);

    let targetLat = this.smoothCamLat;
    let targetLon = this.smoothCamLon;
    let bearing = this.map.getBearing();

    if (this.cameraMode === 'northUp') bearing = 0;
    else if (this.cameraMode === 'headingUp') bearing = this.compassHeadingDeg ?? fix.heading ?? bearing;
    else if (this.cameraMode === 'followDirection' && fix.heading != null) bearing = fix.heading;
    else if (this.cameraMode === 'lookAhead') {
      const hd = fix.heading ?? this.compassHeadingDeg ?? bearing;
      bearing = hd;
      const rad = (hd * Math.PI) / 180;
      targetLat += (Math.cos(rad) * 140) / 110540;
      targetLon += (Math.sin(rad) * 140) / (111320 * Math.cos((targetLat * Math.PI) / 180));
    }

    this.map.easeTo({
      center: [targetLon, targetLat],
      bearing,
      duration: 450
    });
  }

  setCameraMode(mode: CameraFollowMode): void {
    this.cameraMode = mode;
    if (!this.map) return;
    if (mode === 'northUp') this.map.easeTo({ bearing: 0, duration: 350 });
    else if (mode === 'followMe' && this.liveGps) {
      this.map.easeTo({ center: [this.liveGps.lon, this.liveGps.lat], duration: 400 });
    }
  }

  recenter(): void {
    if (!this.map) return;
    if (this.liveGps) {
      this.map.easeTo({ center: [this.liveGps.lon, this.liveGps.lat], zoom: Math.max(this.map.getZoom(), 15), duration: 450 });
      return;
    }
    this.fitActiveTrail();
  }

  fitActiveTrail(): void {
    if (!this.map || !this.activeTrail) return;
    const pts = this.activeTrail.segments.flat();
    if (!pts.length) return;
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (const p of pts) {
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
    }
    this.map.fitBounds([[minLon, minLat], [maxLon, maxLat]], { padding: 48, duration: 600 });
  }

  toggle3D(enable: boolean): void {
    this.is3D = enable;
    if (!this.map) return;
    if (enable) {
      const hasDem = Boolean(this.map.getSource('local_dem'));
      if (hasDem) {
        this.map.setTerrain({ source: 'local_dem', exaggeration: this.exaggeration });
      }
      this.map.easeTo({ pitch: 60, duration: 500 });
    } else {
      this.map.setTerrain(null);
      this.map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
    }
  }

  setVerticalExaggeration(val: number): void {
    this.exaggeration = Math.max(0.8, Math.min(2.0, val));
    if (this.map && this.is3D && this.map.getSource('local_dem')) {
      this.map.setTerrain({ source: 'local_dem', exaggeration: this.exaggeration });
    }
  }

  async setQualityMode(mode: QualityMode): Promise<void> {
    if (!this.containerEl) return;
    await this.mount(this.containerEl, mode);
  }

  setLayerVisibility(layerId: string, visible: boolean): void {
    const meta = this.layers.find((l) => l.id === layerId);
    if (meta) meta.visible = visible;
    if (!this.map) return;

    const mapLayerPairs: Record<string, string[]> = {
      topo: ['layer-offline-base', 'layer-online-topo'],
      street: ['layer-online-osm'],
      satellite: ['layer-online-sat'],
      sat_terrain: ['layer-online-sat'],
      hillshade: ['layer-hillshade', 'layer-offline-hillshade'],
      gpx_route: ['lyr-gpx-casing', 'lyr-gpx-line'],
      recorded_track: ['lyr-recorded-track'],
      live_gps: ['lyr-live-gps', 'lyr-live-gps-accuracy'],
      waypoints: ['lyr-waypoints'],
      poi: ['lyr-pois'],
      danger_zones: ['lyr-danger'],
      custom_layers: ['lyr-custom-lines']
    };
    for (const lid of mapLayerPairs[layerId] ?? []) {
      if (!this.map.getLayer(lid)) continue;
      let shouldShow = visible;
      if (lid === 'layer-online-topo' && this.hasOfflineVectorGroup('topo')) shouldShow = false;
      if (lid === 'layer-online-osm' && this.hasOfflineVectorGroup('street')) shouldShow = false;
      if (lid === 'layer-online-topo' && this.installedPacks.some((pack) => pack.manifest.files.some((file) => file.kind === 'raster'))) shouldShow = false;
      this.map.setLayoutProperty(lid, 'visibility', shouldShow ? 'visible' : 'none');
    }
    for (const styleLayer of this.map.getStyle().layers ?? []) {
      if (styleLayer.id.startsWith(`layer-offline-vector-${layerId}-`) && this.map.getLayer(styleLayer.id)) {
        this.map.setLayoutProperty(styleLayer.id, 'visibility', visible ? 'visible' : 'none');
      }
    }
    if (layerId === 'dem') {
      if (!visible) this.map.setTerrain(null);
      else if (this.is3D && this.map.getSource('local_dem')) {
        this.map.setTerrain({ source: 'local_dem', exaggeration: this.exaggeration });
      }
    }
  }

  setLayerOpacity(layerId: string, opacity: number): void {
    const meta = this.layers.find((l) => l.id === layerId);
    if (meta) meta.opacity = opacity;
    if (!this.map) return;
    if (layerId === 'topo') {
      for (const lid of ['layer-offline-base', 'layer-online-topo']) {
        if (this.map.getLayer(lid)) this.map.setPaintProperty(lid, 'raster-opacity', opacity);
      }
    } else if (layerId === 'street' && this.map.getLayer('layer-online-osm')) {
      this.map.setPaintProperty('layer-online-osm', 'raster-opacity', opacity);
    } else if (layerId === 'satellite' && this.map.getLayer('layer-online-sat')) {
      this.map.setPaintProperty('layer-online-sat', 'raster-opacity', opacity);
    } else if (layerId === 'hillshade') {
      if (this.map.getLayer('layer-hillshade')) this.map.setPaintProperty('layer-hillshade', 'hillshade-exaggeration', opacity);
      if (this.map.getLayer('layer-offline-hillshade')) this.map.setPaintProperty('layer-offline-hillshade', 'raster-opacity', opacity);
    }
    for (const styleLayer of this.map.getStyle().layers ?? []) {
      if (!styleLayer.id.startsWith(`layer-offline-vector-${layerId}-`) || !this.map.getLayer(styleLayer.id)) continue;
      if (styleLayer.type === 'fill') this.map.setPaintProperty(styleLayer.id, 'fill-opacity', opacity);
      else if (styleLayer.type === 'line') this.map.setPaintProperty(styleLayer.id, 'line-opacity', opacity);
      else if (styleLayer.type === 'circle') this.map.setPaintProperty(styleLayer.id, 'circle-opacity', opacity);
    }
  }

  /**
   * Read local DEM elevation & slope/aspect directly from installed Terrarium/Mapbox PMTiles tile.
   * Returns null elevation honestly if no local DEM tile covers the coordinate.
   */
  async readLocalDemAt(lat: number, lon: number): Promise<TerrainInspectReport> {
    const empty: TerrainInspectReport = {
      lat,
      lon,
      demEleM: null,
      demSource: 'Chưa có DEM local tại khu vực này',
      slopeDegrees: null,
      slopePercent: null,
      aspectDegrees: null,
      aspectCardinal: null
    };

    const demPack = this.installedPacks.find((p) => p.manifest.files.some((f) => f.kind === 'dem'));
    const demFile = demPack?.manifest.files.find((f) => f.kind === 'dem');
    if (!demPack || !demFile) return empty;

    const src = await this.packManager.getLocalPmtilesSource(demPack.manifest.id, demFile.fileName);
    if (!src) return empty;

    const z = Math.min(demFile.maxZoom, 14);
    const tile = lonLatToTileXY(lon, lat, z);
    const pm = new PMTiles(src);
    const res = await pm.getZxy(z, tile.x, tile.y);
    if (!res?.data || typeof createImageBitmap === 'undefined') return empty;

    try {
      const bitmap = await createImageBitmap(new Blob([res.data], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return empty;
      ctx.drawImage(bitmap, 0, 0);

      // Compute pixel coordinates within the 256x256 Mercator tile
      const n = 1 << z;
      const fx = ((lon + 180) / 360) * n - tile.x;
      const rad = (lat * Math.PI) / 180;
      const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n - tile.y;
      const px = Math.max(1, Math.min(bitmap.width - 2, Math.floor(fx * bitmap.width)));
      const py = Math.max(1, Math.min(bitmap.height - 2, Math.floor(fy * bitmap.height)));

      const img = ctx.getImageData(px - 1, py - 1, 3, 3).data;
      const decode = demFile.encoding === 'mapbox' ? decodeMapboxTerrainElevation : decodeTerrariumElevation;
      const grid: number[] = [];
      for (let i = 0; i < 9; i++) {
        grid.push(decode(img[i * 4]!, img[i * 4 + 1]!, img[i * 4 + 2]!));
      }

      const metersPerPixel = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / (1 << z);
      const sa = computeSlopeAndAspect(grid, metersPerPixel);
      return {
        lat,
        lon,
        demEleM: Number(grid[4]!.toFixed(1)),
        demSource: `DEM local: ${demPack.manifest.name}`,
        slopeDegrees: sa.slopeDegrees,
        slopePercent: sa.slopePercent,
        aspectDegrees: sa.aspectDegrees,
        aspectCardinal: sa.aspectCardinal
      };
    } catch {
      return empty;
    }
  }

  private async handleMapClick(lat: number, lon: number): Promise<void> {
    if (this.measureActive) {
      const dem = await this.readLocalDemAt(lat, lon);
      this.measuredPoints.push({ lat, lon, demEleM: dem.demEleM });
      this.syncMeasurement();
      this.onMeasureChange?.(this.measuredPoints);
    }
    if (this.terrainTapActive || !this.measureActive) {
      const report = await this.readLocalDemAt(lat, lon);
      this.onTerrainTap?.(report);
    }
  }

  clearMeasurement(): void {
    this.measuredPoints = [];
    this.syncMeasurement();
    this.onMeasureChange?.(this.measuredPoints);
  }

  getMeasurementSummary() {
    return summarizeMeasuredPath(this.measuredPoints);
  }

  // ==================== FLYTHROUGH 3D ENGINE ====================

  setFlythroughSpeed(multiplier: number, customBaseMetersPerSec = 100): void {
    this.flySpeedMultiplier = multiplier;
    this.flyCustomMetersPerSec = customBaseMetersPerSec;
  }

  setFlythroughCameraMode(mode: FlythroughCameraMode): void {
    this.flyCameraMode = mode;
    if (this.flyStatus === 'paused') {
      const pose = sampleFlythroughPose(this.flyTimeline, this.flyProgress, mode);
      if (pose && this.map) {
        this.map.jumpTo({ center: [pose.lon, pose.lat], zoom: pose.zoom, pitch: pose.pitch, bearing: pose.bearing });
      }
    }
  }

  setFlythroughSegmentFilter(segIndex: number | null): void {
    this.flySegmentFilter = segIndex;
    this.flyTimeline = buildFlythroughTimeline(this.activeTrail?.segments ?? [], segIndex);
    this.flyProgress = 0;
    this.emitFlyHud(true);
  }

  startFlythrough(): void {
    if (!this.map) return;
    this.flyTimeline = buildFlythroughTimeline(this.activeTrail?.segments ?? [], this.flySegmentFilter);
    if (!this.flyTimeline.segments.length) return;
    if (this.flyStatus === 'finished' || this.flyProgress >= 1) this.flyProgress = 0;
    this.flyStatus = 'playing';
    this.flyLastTs = performance.now();
    this.flyLastHudTs = 0;
    this.setDataCountDuringFly = 0;
    this.hudUpdateCountDuringFly = 0;

    if (!this.is3D) this.toggle3D(true);
    const presetHudMs = this.perf.setMode(this.perf.getMode()).hudIntervalMs;

    const step = (now: number) => {
      if (this.flyStatus !== 'playing' || !this.map) return;
      const rawDt = now - this.flyLastTs;
      this.flyLastTs = now;
      this.perf.recordFrameDelta(rawDt);

      const durationMs = computeFlythroughDurationMs(
        this.flyTimeline.totalDistanceM,
        this.flySpeedMultiplier,
        this.flyCustomMetersPerSec
      );
      const dt = Math.min(100, Math.max(0, rawDt));
      this.flyProgress = Math.min(1, this.flyProgress + dt / durationMs);

      const pose = sampleFlythroughPose(this.flyTimeline, this.flyProgress, this.flyCameraMode);
      if (pose) {
        this.map.jumpTo({
          center: [pose.lon, pose.lat],
          zoom: pose.zoom,
          pitch: pose.pitch,
          bearing: pose.bearing
        });
        if (now - this.flyLastHudTs >= presetHudMs || this.flyProgress >= 1) {
          this.flyLastHudTs = now;
          this.hudUpdateCountDuringFly++;
          this.emitFlyHudFromPose(pose);
        }
      }

      if (this.flyProgress < 1) {
        this.flyRaf = requestAnimationFrame(step);
      } else {
        this.flyStatus = 'finished';
        this.flyRaf = null;
        this.emitFlyHud(true);
      }
    };

    this.flyRaf = requestAnimationFrame(step);
  }

  pauseFlythrough(): void {
    if (this.flyStatus !== 'playing') return;
    this.flyStatus = 'paused';
    if (this.flyRaf !== null) {
      cancelAnimationFrame(this.flyRaf);
      this.flyRaf = null;
    }
    this.emitFlyHud(true);
  }

  stopFlythrough(): void {
    this.flyStatus = 'idle';
    this.flyProgress = 0;
    if (this.flyRaf !== null) {
      cancelAnimationFrame(this.flyRaf);
      this.flyRaf = null;
    }
    this.emitFlyHud(true);
  }

  seekFlythrough(progress01: number): void {
    this.flyProgress = Math.max(0, Math.min(1, progress01));
    const pose = sampleFlythroughPose(this.flyTimeline, this.flyProgress, this.flyCameraMode);
    if (pose && this.map) {
      this.map.jumpTo({ center: [pose.lon, pose.lat], zoom: pose.zoom, pitch: pose.pitch, bearing: pose.bearing });
      this.emitFlyHudFromPose(pose);
    }
  }

  seekDelta(delta01: number): void {
    this.seekFlythrough(this.flyProgress + delta01);
  }

  private emitFlyHud(force: boolean): void {
    if (!force && this.flyStatus === 'playing') return;
    const pose = sampleFlythroughPose(this.flyTimeline, this.flyProgress, this.flyCameraMode);
    if (pose) this.emitFlyHudFromPose(pose);
    else {
      this.onFlyHud?.({
        status: this.flyStatus,
        progress: this.flyProgress,
        segmentIndex: 0,
        totalSegments: this.flyTimeline.segments.length,
        distanceTraveledM: 0,
        totalDistanceM: this.flyTimeline.totalDistanceM,
        eleM: null
      });
    }
  }

  private emitFlyHudFromPose(pose: FlythroughCameraPose): void {
    this.onFlyHud?.({
      status: this.flyStatus,
      progress: pose.progress,
      segmentIndex: pose.segmentIndex,
      totalSegments: pose.totalSegments,
      distanceTraveledM: pose.distanceTraveledM,
      totalDistanceM: pose.totalDistanceM,
      eleM: pose.ele
    });
  }

  getMapInstance(): maplibregl.Map | null {
    return this.map;
  }

  /**
   * Capture a single WebGL frame synchronously inside MapLibre's render event.
   * Returns null if the map is not currently mounted.
   */
  async captureSnapshotDataUrl(): Promise<string | null> {
    const m = this.map;
    if (!m) return null;
    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            resolve(m.getCanvas().toDataURL('image/png'));
          } catch {
            resolve(null);
          }
        }
      }, 600);
      m.once('render', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try {
          resolve(m.getCanvas().toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      });
      m.triggerRepaint();
    });
  }

  /**
   * Release WebGL resources when leaving the Map tab or when battery is critical.
   */
  destroy(): void {
    this.stopFlythrough();
    if (this.map) {
      this.isDestroying = true;
      try {
        this.map.remove();
      } finally {
        this.map = null;
        this.isDestroying = false;
      }
    }
  }

  getRemainingDistanceFromGpsMeters(): number | null {
    if (!this.liveGps || !this.activeTrail?.segments.length) return null;
    let nearestDist = Infinity;
    let nearestSegIdx = 0;
    let nearestPtIdx = 0;
    this.activeTrail.segments.forEach((seg, si) => {
      seg.forEach((pt, pi) => {
        const d = haversineMeters(this.liveGps!.lat, this.liveGps!.lon, pt.lat, pt.lon);
        if (d < nearestDist) {
          nearestDist = d;
          nearestSegIdx = si;
          nearestPtIdx = pi;
        }
      });
    });
    if (!Number.isFinite(nearestDist)) return null;
    let remaining = 0;
    for (let si = nearestSegIdx; si < this.activeTrail.segments.length; si++) {
      const seg = this.activeTrail.segments[si]!;
      const start = si === nearestSegIdx ? nearestPtIdx : 0;
      for (let i = start; i < seg.length - 1; i++) {
        remaining += haversineMeters(seg[i]!.lat, seg[i]!.lon, seg[i + 1]!.lat, seg[i + 1]!.lon);
      }
    }
    return remaining;
  }
}
