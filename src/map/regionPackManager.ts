import { PMTiles, type Source } from 'pmtiles';
import { cleanText } from '../core/sanitize';
import type { DatabaseService } from '../storage/database';
import type {
  InstalledRegionPack,
  RegionDownloadState,
  RegionPackFileEntry,
  RegionPackManifest
} from './regionPackTypes';

/**
 * Compute lowercase hex SHA-256 digest of bytes using Web Crypto API.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Node.js 18 test fallback
  try {
    const modName = 'node:crypto';
    const nodeCrypto = await import(/* @vite-ignore */ modName);
    if (nodeCrypto?.createHash) {
      return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
    }
  } catch {
    // ignore in browser
  }
  throw new Error('Web Crypto SHA-256 không khả dụng trong môi trường này.');
}

export interface PmtilesHeaderInfo {
  tileType: number;
  minZoom: number;
  maxZoom: number;
  bbox: [number, number, number, number];
}

/** Parse and validate the fixed PMTiles v3 header using the official little-endian layout. */
export function parsePmtilesHeader(bytes: Uint8Array): PmtilesHeaderInfo {
  const magic = new TextDecoder().decode(bytes.subarray(0, 7));
  if (magic !== 'PMTiles' || bytes[7] !== 3 || bytes.byteLength < 127) {
    throw new Error('Tệp không phải PMTiles v3 hợp lệ hoặc header 127 byte bị thiếu.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tileType = view.getUint8(99);
  const minZoom = view.getUint8(100);
  const maxZoom = view.getUint8(101);
  if (tileType < 1 || tileType > 5) {
    throw new Error(`PMTiles tile type ${tileType} chưa được hỗ trợ. Hãy xuất MVT hoặc raster PNG/JPEG/WebP/AVIF tương thích.`);
  }
  if (minZoom > maxZoom || maxZoom > 24) {
    throw new Error('PMTiles zoom range không hợp lệ hoặc vượt giới hạn ứng dụng z24.');
  }
  const minLon = view.getInt32(102, true) / 10_000_000;
  const minLat = view.getInt32(106, true) / 10_000_000;
  const maxLon = view.getInt32(110, true) / 10_000_000;
  const maxLat = view.getInt32(114, true) / 10_000_000;
  const bbox: [number, number, number, number] = [minLon, minLat, maxLon, maxLat];
  if (!bbox.every(Number.isFinite) || minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 || minLon >= maxLon || minLat >= maxLat) {
    throw new Error('Phạm vi địa lý trong PMTiles header không hợp lệ.');
  }
  return { tileType, minZoom, maxZoom, bbox };
}

/**
 * In-memory / OPFS / IndexedDB binary store for local PMTiles archives.
 * Allows MapLibre GL JS `pmtiles://` protocol to read byte ranges completely offline.
 */
export class LocalPmtilesSource implements Source {
  private readonly key: string;
  private readonly byteLength: number;
  private readonly readRange: (offset: number, length: number) => Promise<ArrayBuffer>;

  constructor(
    key: string,
    byteLength: number,
    readRange: (offset: number, length: number) => Promise<ArrayBuffer>
  ) {
    this.key = key;
    this.byteLength = byteLength;
    this.readRange = readRange;
  }

  getKey(): string {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<{ data: ArrayBuffer }> {
    if (!Number.isFinite(offset) || !Number.isFinite(length) || length < 0) {
      throw new Error('PMTiles byte range không hợp lệ.');
    }
    const start = Math.max(0, Math.min(this.byteLength, Math.trunc(offset)));
    const end = Math.max(start, Math.min(this.byteLength, start + Math.trunc(length)));
    return { data: await this.readRange(start, end - start) };
  }
}

export class RegionPackManager {
  private readonly db: DatabaseService;
  private readonly loadedSources = new Map<string, Uint8Array>();
  private readonly localSourceCache = new Map<string, LocalPmtilesSource>();
  private readonly sourceRevisions = new Map<string, number>();
  private readonly partialDownloads = new Map<string, { chunks: Uint8Array[]; receivedBytes: number; totalBytes: number }>();
  private activeAbort: AbortController | null = null;
  private pausedPackIds = new Set<string>();

  constructor(db: DatabaseService) {
    this.db = db;
  }

  private blobKey(packId: string, fileName: string): string {
    return `${packId}::${fileName}`;
  }

  private async writeBinary(key: string, bytes: Uint8Array): Promise<'opfs' | 'indexeddb'> {
    this.loadedSources.delete(key);
    this.localSourceCache.delete(key);
    this.sourceRevisions.set(key, (this.sourceRevisions.get(key) ?? 0) + 1);
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('region-packs', { create: true });
        const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
        const fileHandle = await dir.getFileHandle(safeName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(new Uint8Array(bytes));
        await writable.close();
        // Do not retain the full archive in the WebView heap: PMTiles reads use OPFS ranges.
        return 'opfs';
      } catch {
        // Remove a possibly truncated OPFS file before falling back to IndexedDB.
        try {
          const root = await navigator.storage.getDirectory();
          const dir = await root.getDirectoryHandle('region-packs');
          const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
          await dir.removeEntry(safeName);
        } catch { /* no partial entry to remove */ }
      }
    }
    await this.db.saveRegionPackBlob(key, bytes);
    this.loadedSources.set(key, bytes);
    return 'indexeddb';
  }

  private async readBinary(key: string, retainInMemory = true): Promise<Uint8Array | null> {
    const cached = this.loadedSources.get(key);
    if (cached) return cached;

    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('region-packs');
        const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
        const fileHandle = await dir.getFileHandle(safeName);
        const file = await fileHandle.getFile();
        const arr = new Uint8Array(await file.arrayBuffer());
        if (retainInMemory) this.loadedSources.set(key, arr);
        return arr;
      } catch {
        // Try IDB fallback
      }
    }

    const blob = await this.db.getRegionPackBlob(key);
    if (blob && retainInMemory) this.loadedSources.set(key, blob);
    return blob;
  }

  private async deleteBinary(key: string): Promise<void> {
    this.loadedSources.delete(key);
    this.localSourceCache.delete(key);
    this.sourceRevisions.set(key, (this.sourceRevisions.get(key) ?? 0) + 1);
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('region-packs');
        const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
        await dir.removeEntry(safeName);
      } catch {
        // Ignore if not in OPFS
      }
    }
    await this.db.deleteRegionPackBlob(key);
  }

  async listInstalledPacks(): Promise<InstalledRegionPack[]> {
    return this.db.getAllRegionPacks();
  }

  async getLocalPmtilesSource(packId: string, fileName: string): Promise<LocalPmtilesSource | null> {
    const key = this.blobKey(packId, fileName);
    const cached = this.localSourceCache.get(key);
    if (cached) return cached;
    const revision = this.sourceRevisions.get(key) ?? 0;
    const sourceKey = `${key}#${revision}`;

    // OPFS slices avoid loading the entire archive into WebView memory.
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('region-packs');
        const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
        const handle = await dir.getFileHandle(safeName);
        const file = await handle.getFile();
        const source = new LocalPmtilesSource(sourceKey, file.size, async (offset, length) => {
          return await file.slice(offset, offset + length).arrayBuffer();
        });
        this.localSourceCache.set(key, source);
        return source;
      } catch {
        // IndexedDB fallback below. This path may load a complete archive into memory.
      }
    }

    const bytes = await this.readBinary(key, true);
    if (!bytes) return null;
    const source = new LocalPmtilesSource(sourceKey, bytes.byteLength, async (offset, length) => {
      const slice = bytes.subarray(offset, offset + length);
      const copy = new Uint8Array(slice.byteLength);
      copy.set(slice);
      return copy.buffer;
    });
    this.localSourceCache.set(key, source);
    return source;
  }

  private async inspectPmtiles(bytes: Uint8Array): Promise<PmtilesHeaderInfo & { vectorLayerNames: string[] }> {
    const header = parsePmtilesHeader(bytes);
    const { tileType } = header;
    let vectorLayerNames: string[] = [];
    if (tileType === 1) {
      const source = new LocalPmtilesSource('pmtiles-inspection', bytes.byteLength, async (offset, length) => {
        const part = bytes.subarray(offset, offset + length);
        const copy = new Uint8Array(part.byteLength);
        copy.set(part);
        return copy.buffer;
      });
      const metadata = await new PMTiles(source).getMetadata() as { vector_layers?: Array<{ id?: unknown }> };
      vectorLayerNames = Array.isArray(metadata?.vector_layers)
        ? metadata.vector_layers.map((layer) => typeof layer.id === 'string' ? cleanText(layer.id, 80) : '').filter(Boolean)
        : [];
      if (vectorLayerNames.length === 0) {
        throw new Error('PMTiles vector không có vector_layers metadata; không thể tạo style offline an toàn.');
      }
    }
    return { ...header, vectorLayerNames };
  }

  private validateTileKind(kind: RegionPackFileEntry['kind'], tileType: number): void {
    const vectorTile = tileType === 1;
    const imageTile = tileType >= 2 && tileType <= 5;
    if ((kind === 'vector' || kind === 'contour' || kind === 'poi') && !vectorTile) {
      throw new Error(`${kind} cần PMTiles MVT vector tiles có vector_layers metadata.`);
    }
    if (kind === 'dem' && tileType !== 2) {
      throw new Error('DEM 3D cần PMTiles PNG RGB elevation (Terrarium hoặc Mapbox RGB). JPEG/WebP/AVIF không giữ được mã hóa cao độ.');
    }
    if ((kind === 'raster' || kind === 'hillshade') && !imageTile) {
      throw new Error('Lớp raster/hillshade cần PMTiles dạng ảnh PNG, JPEG, WebP hoặc AVIF.');
    }
  }

  /**
   * Install a local user-provided PMTiles file as a self-contained Region Pack
   * with real SHA-256 verification.
   */
  async installLocalPmtilesFile(options: {
    file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };
    name: string;
    kind: RegionPackFileEntry['kind'];
    coverageBbox?: [number, number, number, number];
    source: string;
    license: string;
    attribution: string;
    minZoom?: number;
    maxZoom?: number;
    expectedSha256?: string;
    demEncoding?: 'terrarium' | 'mapbox';
  }): Promise<InstalledRegionPack> {
    const maxImportBytes = 64 * 1024 * 1024;
    if (!Number.isFinite(options.file.size) || options.file.size <= 0 || options.file.size > maxImportBytes) {
      throw new Error('Tệp PMTiles phải có dung lượng từ 1 byte đến 64 MB cho quy trình xác minh trong WebView. Hãy chia gói thành các vùng nhỏ hơn.');
    }
    const bytes = new Uint8Array(await options.file.arrayBuffer());
    const inspected = await this.inspectPmtiles(bytes);
    this.validateTileKind(options.kind, inspected.tileType);
    if (options.coverageBbox) {
      const [minLon, minLat, maxLon, maxLat] = options.coverageBbox;
      if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite) || minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 || minLon >= maxLon || minLat >= maxLat) {
        throw new Error('BBox tuyến cần phủ không hợp lệ.');
      }
      const [archiveMinLon, archiveMinLat, archiveMaxLon, archiveMaxLat] = inspected.bbox;
      const epsilon = 1e-5;
      if (archiveMinLon > minLon + epsilon || archiveMinLat > minLat + epsilon || archiveMaxLon < maxLon - epsilon || archiveMaxLat < maxLat - epsilon) {
        throw new Error('PMTiles không bao phủ toàn bộ hành lang tuyến đang chọn. Hãy chọn package có phạm vi rộng hơn.');
      }
    }
    const sha256 = await computeSha256Hex(bytes);
    if (options.expectedSha256 && options.expectedSha256.toLowerCase() !== sha256.toLowerCase()) {
      throw new Error(`Kiểm tra SHA-256 thất bại cho ${options.file.name}.`);
    }

    const packId = `pack-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const fileEntry: RegionPackFileEntry = {
      kind: options.kind,
      fileName: cleanText(options.file.name, 120) || 'tiles.pmtiles',
      sizeBytes: bytes.byteLength,
      sha256,
      minZoom: options.minZoom ?? inspected.minZoom,
      maxZoom: options.maxZoom ?? inspected.maxZoom,
      encoding: inspected.tileType === 1 ? 'mvt' : options.kind === 'dem' ? (options.demEncoding ?? 'terrarium') : inspected.tileType === 4 ? 'webp' : inspected.tileType === 3 ? 'jpeg' : inspected.tileType === 5 ? 'avif' : 'png',
      vectorLayers: inspected.vectorLayerNames
    };
    if (fileEntry.minZoom > fileEntry.maxZoom || fileEntry.minZoom < inspected.minZoom || fileEntry.maxZoom > inspected.maxZoom) {
      throw new Error('Zoom range khai báo nằm ngoài dữ liệu thực tế trong PMTiles.');
    }

    const storageBackend = await this.writeBinary(this.blobKey(packId, fileEntry.fileName), bytes);
    const manifest: RegionPackManifest = {
      id: packId,
      name: cleanText(options.name, 120) || fileEntry.fileName,
      version: '1.0.0',
      // Archive header is authoritative: do not trust a manually entered extent.
      bbox: inspected.bbox,
      totalSizeBytes: bytes.byteLength,
      checksumSha256: sha256,
      source: cleanText(options.source, 200) || 'Tệp PMTiles cục bộ',
      license: cleanText(options.license, 120) || 'Chưa xác minh',
      licenseCheckedAt: now.slice(0, 10),
      dataDate: now.slice(0, 10),
      attribution: cleanText(options.attribution, 200) || 'Dữ liệu người dùng cung cấp',
      files: [fileEntry],
      vectorLayerNames: inspected.vectorLayerNames
    };

    const installed: InstalledRegionPack = {
      manifest,
      installedAt: now,
      updatedAt: now,
      status: 'complete',
      verifiedSha256: true,
      bytesOnDisk: bytes.byteLength,
      missingFiles: [],
      storageBackend
    };
    await this.db.saveRegionPack(installed);
    return installed;
  }

  pauseDownload(packId: string): void {
    this.pausedPackIds.add(packId);
    this.activeAbort?.abort();
  }

  private validateManifest(input: RegionPackManifest): void {
    // Downloaded JSON is untrusted. Validate before using values in URLs,
    // storage keys, archive readers or map style source names.
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('Region Pack manifest phải là một JSON object.');
    }
    const manifest = input as unknown as Record<string, unknown>;
    if (typeof manifest.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(manifest.id)) {
      throw new Error('ID Region Pack chỉ được gồm chữ, số, dấu chấm, gạch dưới hoặc gạch ngang (tối đa 80 ký tự).');
    }
    for (const field of ['name', 'version', 'source', 'license', 'licenseCheckedAt', 'dataDate', 'attribution']) {
      if (typeof manifest[field] !== 'string' || !(manifest[field] as string).trim() || (manifest[field] as string).length > 240) {
        throw new Error(`Trường ${field} trong Region Pack thiếu hoặc vượt giới hạn.`);
      }
    }
    if (!/^[a-f0-9]{64}$/i.test(String(manifest.checksumSha256 ?? ''))) {
      throw new Error('checksumSha256 của manifest phải là SHA-256 gồm 64 ký tự hex.');
    }
    if (!Array.isArray(manifest.bbox) || manifest.bbox.length !== 4 || !Array.isArray(manifest.files) || manifest.files.length === 0 || manifest.files.length > 16) {
      throw new Error('Manifest cần bbox gồm 4 số và từ 1 đến 16 tệp dữ liệu.');
    }
    const [minLon, minLat, maxLon, maxLat] = manifest.bbox as number[];
    if (![minLon, minLat, maxLon, maxLat].every((v) => typeof v === 'number' && Number.isFinite(v)) || minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90 || minLon >= maxLon || minLat >= maxLat) {
      throw new Error('Bounding box trong Region Pack không hợp lệ.');
    }

    const seenNames = new Set<string>();
    for (const rawFile of manifest.files) {
      if (!rawFile || typeof rawFile !== 'object' || Array.isArray(rawFile)) {
        throw new Error('Một mục files trong manifest không phải object hợp lệ.');
      }
      const file = rawFile as Record<string, unknown>;
      if (typeof file.fileName !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}\.pmtiles$/i.test(file.fileName) || file.fileName.includes('..') || /[\\/]/.test(file.fileName)) {
        throw new Error('Tên tệp phải là tên PMTiles an toàn, không chứa đường dẫn.');
      }
      if (seenNames.has(file.fileName.toLowerCase())) throw new Error(`Tên tệp bị trùng: ${file.fileName}`);
      seenNames.add(file.fileName.toLowerCase());
      if (!Number.isSafeInteger(file.sizeBytes) || Number(file.sizeBytes) <= 0 || Number(file.sizeBytes) > 64 * 1024 * 1024) {
        throw new Error('Dung lượng Region Pack không hợp lệ (tối đa 64 MB mỗi tệp).');
      }
      if (!['vector', 'dem', 'hillshade', 'contour', 'poi', 'raster'].includes(String(file.kind))) {
        throw new Error(`Loại dữ liệu Region Pack không hỗ trợ: ${String(file.kind)}`);
      }
      if (!Number.isInteger(file.minZoom) || !Number.isInteger(file.maxZoom) || Number(file.minZoom) < 0 || Number(file.maxZoom) > 24 || Number(file.minZoom) > Number(file.maxZoom)) {
        throw new Error(`Zoom range không hợp lệ cho ${file.fileName}.`);
      }
      if (!/^[a-f0-9]{64}$/i.test(String(file.sha256 ?? ''))) {
        throw new Error(`Tệp ${file.fileName} cần SHA-256 hợp lệ gồm 64 ký tự hex.`);
      }
      if (typeof file.url !== 'string' || file.url.length > 2048) throw new Error(`URL tải của ${file.fileName} không hợp lệ.`);
      let url: URL;
      try {
        url = new URL(file.url, typeof location !== 'undefined' ? location.href : 'https://localhost/');
      } catch {
        throw new Error(`URL tải của ${file.fileName} sai định dạng.`);
      }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new Error(`URL của ${file.fileName} phải là HTTP(S) và không chứa thông tin đăng nhập.`);
      }
      const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.protocol === 'http:' && !localHost) {
        throw new Error(`Chỉ cho phép HTTP trên localhost; ${file.fileName} cần HTTPS.`);
      }
    }

    const sum = (manifest.files as Array<Record<string, unknown>>).reduce((total, file) => total + Number(file.sizeBytes), 0);
    if (!Number.isSafeInteger(sum) || sum > 128 * 1024 * 1024) {
      throw new Error('Tổng Region Pack vượt giới hạn 128 MB của WebView hiện tại. Hãy chia nhỏ package theo khu vực.');
    }
    if (!Number.isSafeInteger(manifest.totalSizeBytes) || manifest.totalSizeBytes !== sum) {
      throw new Error('totalSizeBytes trong manifest phải khớp chính xác tổng sizeBytes của mọi tệp.');
    }
  }

  /**
   * Download a Region Pack from self-hosted static storage (Cloudflare R2 / Netlify)
   * with HTTP Range resume support and SHA-256 integrity verification.
   */
  async downloadPackFromManifest(
    manifest: RegionPackManifest,
    onProgress?: (state: RegionDownloadState) => void
  ): Promise<InstalledRegionPack> {
    this.validateManifest(manifest);
    this.pausedPackIds.delete(manifest.id);
    this.activeAbort = new AbortController();

    let totalBytes = manifest.files.reduce((s, f) => s + (f.sizeBytes || 0), 0);
    let completedBytes = 0;
    let backend: 'opfs' | 'indexeddb' = 'indexeddb';

    for (const file of manifest.files) {
      if (!file.url) {
        throw new Error(`Thiếu URL tải cho tệp ${file.fileName}`);
      }
      const key = this.blobKey(manifest.id, file.fileName);
      const partial = this.partialDownloads.get(key) ?? {
        chunks: [],
        receivedBytes: 0,
        totalBytes: file.sizeBytes || 0
      };

      const headers: Record<string, string> = {};
      if (partial.receivedBytes > 0) {
        headers.Range = `bytes=${partial.receivedBytes}-`;
      }

      onProgress?.({
        packId: manifest.id,
        status: 'downloading',
        bytesDownloaded: completedBytes + partial.receivedBytes,
        totalBytes: totalBytes || partial.totalBytes,
        currentFile: file.fileName
      });

      let res: Response;
      try {
        res = await fetch(file.url, { headers, signal: this.activeAbort.signal });
      } catch (error) {
        if (this.pausedPackIds.has(manifest.id)) {
          this.partialDownloads.set(key, partial);
          onProgress?.({ packId: manifest.id, status: 'paused', bytesDownloaded: completedBytes + partial.receivedBytes, totalBytes, currentFile: file.fileName });
          throw new Error('DOWNLOAD_PAUSED');
        }
        throw error;
      }
      if (!res.ok && res.status !== 206) {
        throw new Error(`HTTP ${res.status} khi tải ${file.fileName}`);
      }
      if (res.status === 206) {
        const range = res.headers.get('content-range') || '';
        const match = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
        const start = match ? Number(match[1]) : -1;
        const end = match ? Number(match[2]) : -1;
        const total = match ? Number(match[3]) : -1;
        if (!match || start !== partial.receivedBytes || end < start || total !== file.sizeBytes || end >= total) {
          throw new Error(`Content-Range không hợp lệ hoặc không khớp manifest cho ${file.fileName}.`);
        }
        const declaredPartLength = Number(res.headers.get('content-length') || 0);
        if (declaredPartLength > 0 && declaredPartLength !== end - start + 1) {
          throw new Error(`Content-Length không khớp Content-Range cho ${file.fileName}.`);
        }
      }

      // If server ignored Range (200 instead of 206), restart file buffer cleanly.
      if (res.status === 200 && partial.receivedBytes > 0) {
        partial.chunks = [];
        partial.receivedBytes = 0;
      }

      const contentLengthHeader = Number(res.headers.get('content-length') || 0);
      if (contentLengthHeader > 64 * 1024 * 1024 || (file.sizeBytes > 0 && res.status === 200 && contentLengthHeader > file.sizeBytes)) {
        throw new Error(`Máy chủ khai báo kích thước ${file.fileName} vượt giới hạn package.`);
      }
      if (!totalBytes && contentLengthHeader > 0) {
        totalBytes = contentLengthHeader;
      }

      const reader = res.body?.getReader();
      if (reader) {
        while (true) {
          if (this.pausedPackIds.has(manifest.id)) {
            this.partialDownloads.set(key, partial);
            onProgress?.({
              packId: manifest.id,
              status: 'paused',
              bytesDownloaded: completedBytes + partial.receivedBytes,
              totalBytes,
              currentFile: file.fileName
            });
            throw new Error('DOWNLOAD_PAUSED');
          }
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (error) {
            if (this.pausedPackIds.has(manifest.id)) {
              this.partialDownloads.set(key, partial);
              onProgress?.({ packId: manifest.id, status: 'paused', bytesDownloaded: completedBytes + partial.receivedBytes, totalBytes, currentFile: file.fileName });
              throw new Error('DOWNLOAD_PAUSED');
            }
            throw error;
          }
          const { done, value } = readResult;
          if (done) break;
          if (value) {
            partial.chunks.push(value);
            partial.receivedBytes += value.byteLength;
            if (partial.receivedBytes > file.sizeBytes || partial.receivedBytes > 64 * 1024 * 1024) {
              await reader.cancel('Region Pack vượt kích thước khai báo.');
              this.partialDownloads.delete(key);
              throw new Error(`Tệp ${file.fileName} vượt kích thước tối đa hoặc không khớp manifest.`);
            }
            this.partialDownloads.set(key, partial);
            onProgress?.({
              packId: manifest.id,
              status: 'downloading',
              bytesDownloaded: completedBytes + partial.receivedBytes,
              totalBytes: Math.max(totalBytes, completedBytes + partial.receivedBytes),
              currentFile: file.fileName
            });
          }
        }
      } else {
        const arr = new Uint8Array(await res.arrayBuffer());
        partial.chunks.push(arr);
        partial.receivedBytes += arr.byteLength;
      }

      if (file.sizeBytes > 0 && partial.receivedBytes !== file.sizeBytes) {
        throw new Error(`Dung lượng tải của ${file.fileName} không khớp manifest (${partial.receivedBytes}/${file.sizeBytes} bytes).`);
      }
      const merged = new Uint8Array(partial.receivedBytes);
      let off = 0;
      for (const c of partial.chunks) {
        merged.set(c, off);
        off += c.byteLength;
      }

      onProgress?.({
        packId: manifest.id,
        status: 'verifying',
        bytesDownloaded: completedBytes + merged.byteLength,
        totalBytes: Math.max(totalBytes, completedBytes + merged.byteLength),
        currentFile: file.fileName
      });

      if (file.sha256) {
        const actualSha = await computeSha256Hex(merged);
        if (actualSha.toLowerCase() !== file.sha256.toLowerCase()) {
          this.partialDownloads.delete(key);
          throw new Error(`Checksum SHA-256 không khớp cho ${file.fileName}`);
        }
      }
      const inspected = await this.inspectPmtiles(merged);
      this.validateTileKind(file.kind, inspected.tileType);
      if (file.minZoom < inspected.minZoom || file.maxZoom > inspected.maxZoom) {
        throw new Error(`Zoom range trong manifest nằm ngoài dữ liệu thực tế của ${file.fileName}.`);
      }
      const [declaredMinLon, declaredMinLat, declaredMaxLon, declaredMaxLat] = manifest.bbox;
      const [archiveMinLon, archiveMinLat, archiveMaxLon, archiveMaxLat] = inspected.bbox;
      const epsilon = 1e-5;
      if (archiveMinLon < declaredMinLon - epsilon || archiveMinLat < declaredMinLat - epsilon || archiveMaxLon > declaredMaxLon + epsilon || archiveMaxLat > declaredMaxLat + epsilon) {
        throw new Error(`BBox manifest không bao phủ dữ liệu thực tế trong ${file.fileName}.`);
      }
      if (inspected.vectorLayerNames.length) {
        file.vectorLayers = inspected.vectorLayerNames;
        manifest.vectorLayerNames = Array.from(new Set([...(manifest.vectorLayerNames ?? []), ...inspected.vectorLayerNames]));
      }

      backend = await this.writeBinary(key, merged);
      this.partialDownloads.delete(key);
      completedBytes += merged.byteLength;
    }

    const now = new Date().toISOString();
    const pack: InstalledRegionPack = {
      manifest,
      installedAt: now,
      updatedAt: now,
      status: 'complete',
      verifiedSha256: true,
      bytesOnDisk: completedBytes,
      missingFiles: [],
      storageBackend: backend
    };
    await this.db.saveRegionPack(pack);
    onProgress?.({
      packId: manifest.id,
      status: 'completed',
      bytesDownloaded: completedBytes,
      totalBytes: completedBytes,
      currentFile: ''
    });
    return pack;
  }

  /**
   * Verify integrity of all files in an installed Region Pack (missing files & SHA-256).
   */
  async verifyPackIntegrity(packId: string): Promise<InstalledRegionPack | null> {
    const packs = await this.listInstalledPacks();
    const pack = packs.find((p) => p.manifest.id === packId);
    if (!pack) return null;

    const missingFiles: string[] = [];
    let allShaOk = true;
    let totalBytes = 0;

    for (const f of pack.manifest.files) {
      const bytes = await this.readBinary(this.blobKey(packId, f.fileName), false);
      if (!bytes) {
        missingFiles.push(f.fileName);
        allShaOk = false;
        continue;
      }
      totalBytes += bytes.byteLength;
      if (f.sha256) {
        const actual = await computeSha256Hex(bytes);
        if (actual.toLowerCase() !== f.sha256.toLowerCase()) {
          allShaOk = false;
        }
      }
    }

    const updated: InstalledRegionPack = {
      ...pack,
      status: missingFiles.length ? 'partial' : (allShaOk ? 'complete' : 'corrupted'),
      verifiedSha256: allShaOk && missingFiles.length === 0,
      bytesOnDisk: totalBytes,
      missingFiles,
      updatedAt: new Date().toISOString()
    };
    await this.db.saveRegionPack(updated);
    return updated;
  }

  async deletePack(packId: string): Promise<void> {
    const packs = await this.listInstalledPacks();
    const pack = packs.find((p) => p.manifest.id === packId);
    if (pack) {
      for (const f of pack.manifest.files) {
        await this.deleteBinary(this.blobKey(packId, f.fileName));
      }
    }
    await this.db.deleteRegionPack(packId);
  }
}
