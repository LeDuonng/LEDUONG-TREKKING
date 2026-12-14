import { describe, expect, it } from 'vitest';
import { createDefaultLayerRegistry } from '../src/map/mapLayers';
import type { InstalledRegionPack } from '../src/map/regionPackTypes';

const pack = (kind: 'vector' | 'dem' | 'hillshade' | 'raster', vectorLayers: string[] = []): InstalledRegionPack => ({
  manifest: {
    id: 'test-pack', name: 'Test map', version: '1.0.0', bbox: [106, 10, 107, 11],
    totalSizeBytes: 10, checksumSha256: 'a'.repeat(64), source: 'fixture', license: 'ODbL',
    licenseCheckedAt: '2026-01-01', dataDate: '2026-01-01', attribution: 'test',
    files: [{ kind, fileName: 'map.pmtiles', sizeBytes: 10, sha256: 'a'.repeat(64), minZoom: 0, maxZoom: 14, encoding: kind === 'vector' ? 'mvt' : 'png', vectorLayers }],
    vectorLayerNames: vectorLayers
  },
  installedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  status: 'complete', verifiedSha256: true, bytesOnDisk: 10, missingFiles: [], storageBackend: 'indexeddb'
});

describe('offline layer availability', () => {
  it('does not claim a street basemap from a vector pack without supported street source-layers', () => {
    const layers = createDefaultLayerRegistry([pack('vector', ['custom_places'])]);
    expect(layers.find((layer) => layer.id === 'street')?.offlineReady).toBe(false);
  });

  it('recognizes supported offline street and topographic source-layers', () => {
    const layers = createDefaultLayerRegistry([pack('vector', ['landcover', 'transportation'])]);
    expect(layers.find((layer) => layer.id === 'topo')?.offlineReady).toBe(true);
    expect(layers.find((layer) => layer.id === 'street')?.offlineReady).toBe(true);
  });

  it('does not claim contours when the installed vector schema has no contour layer', () => {
    const layers = createDefaultLayerRegistry([pack('vector', ['landcover'])]);
    expect(layers.find((layer) => layer.id === 'contour')?.offlineReady).toBe(false);
  });

  it('recognizes a standalone offline hillshade PMTiles package', () => {
    const layers = createDefaultLayerRegistry([pack('hillshade')]);
    expect(layers.find((layer) => layer.id === 'hillshade')?.offlineReady).toBe(true);
  });

  it('does not advertise slope and aspect as full map overlays when only point inspection exists', () => {
    const layers = createDefaultLayerRegistry([pack('dem')]);
    expect(layers.find((layer) => layer.id === 'slope')?.offlineReady).toBe(false);
    expect(layers.find((layer) => layer.id === 'aspect')?.offlineReady).toBe(false);
    expect(layers.find((layer) => layer.id === 'slope')?.legend).toMatch(/chưa có lớp tô màu/i);
  });
});
