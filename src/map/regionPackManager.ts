import type { Source } from 'pmtiles';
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
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto SHA-256 không khả dụng trong môi trường này.');
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * In-memory / OPFS / IndexedDB binary store for local PMTiles archives.
 * Allows MapLibre GL JS `pmtiles://` protocol to read byte ranges completely offline.
 */
export class LocalPmtilesSource implements Source {
  private readonly key: string;
  private readonly bytes: Uint8Array;

  constructor(key: string, bytes: Uint8Array) {
    this.key = key;
    this.bytes = bytes;
  }

  getKey(): string {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<{ data: ArrayBuffer }> {
    const start = Math.max(0, Math.min(this.bytes.byteLength, offset));
    const end = Math.max(start, Math.min(this.bytes.byteLength, start + length));
    const slice = this.bytes.subarray(start, end);
    const out = new Uint8Array(slice.byteLength);
    out.set(slice);
    return { data: out.buffer };
  }
}

export class RegionPackManager {
  private readonly db: DatabaseService;
  private readonly loadedSources = new Map<string, Uint8Array>();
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
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('region-packs', { create: true });
        const safeName = key.replace(/[^A-Za-z0-9_.-]/g, '_');
        const fileHandle = await dir.getFileHandle(safeName, { create: true });
        const writable = await fileHandle.createWritable();
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        await writable.write(copy);
        await writable.close();
        this.loadedSources.set(key, bytes);
        return 'opfs';
      } catch {
        // Fallback to IndexedDB blob store if OPFS is restricted
      }
    }
    await this.db.saveRegionPackBlob(key, bytes);
    this.loadedSources.set(key, bytes);
    return 'indexeddb';
  }

  private async readBinary(key: string): Promise<Uint8Array | null> {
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
        this.loadedSources.set(key, arr);
        return arr;
      } catch {
        // Try IDB fallback
      }
    }

    const blob = await this.db.getRegionPackBlob(key);
    if (blob) this.loadedSources.set(key, blob);
    return blob;
  }

  private async deleteBinary(key: string): Promise<void> {
    this.loadedSources.delete(key);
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
    const bytes = await this.readBinary(key);
    if (!bytes) return null;
    return new LocalPmtilesSource(key, bytes);
  }

  /**
   * Install a local user-provided PMTiles file as a self-contained Region Pack
   * with real SHA-256 verification.
   */
  async installLocalPmtilesFile(options: {
    file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };
    name: string;
    kind: RegionPackFileEntry['kind'];
    bbox: [number, number, number, number];
    source: string;
    license: string;
    attribution: string;
    minZoom?: number;
    maxZoom?: number;
    expectedSha256?: string;
  }): Promise<InstalledRegionPack> {
    const bytes = new Uint8Array(await options.file.arrayBuffer());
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
      minZoom: options.minZoom ?? 0,
      maxZoom: options.maxZoom ?? 15,
      encoding: options.kind === 'dem' ? 'terrarium' : 'png'
    };

    const storageBackend = await this.writeBinary(this.blobKey(packId, fileEntry.fileName), bytes);
    const manifest: RegionPackManifest = {
      id: packId,
      name: cleanText(options.name, 120) || fileEntry.fileName,
      version: '1.0.0',
      bbox: options.bbox,
      totalSizeBytes: bytes.byteLength,
      checksumSha256: sha256,
      source: cleanText(options.source, 200) || 'Tệp PMTiles cục bộ',
      license: cleanText(options.license, 120) || 'Chưa xác minh',
      licenseCheckedAt: now.slice(0, 10),
      dataDate: now.slice(0, 10),
      attribution: cleanText(options.attribution, 200) || 'Dữ liệu người dùng cung cấp',
      files: [fileEntry]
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

  /**
   * Download a Region Pack from self-hosted static storage (Cloudflare R2 / Netlify)
   * with HTTP Range resume support and SHA-256 integrity verification.
   */
  async downloadPackFromManifest(
    manifest: RegionPackManifest,
    onProgress?: (state: RegionDownloadState) => void
  ): Promise<InstalledRegionPack> {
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

      const res = await fetch(file.url, { headers, signal: this.activeAbort.signal });
      if (!res.ok && res.status !== 206) {
        throw new Error(`HTTP ${res.status} khi tải ${file.fileName}`);
      }

      // If server ignored Range (200 instead of 206), restart file buffer cleanly
      if (res.status === 200 && partial.receivedBytes > 0) {
        partial.chunks = [];
        partial.receivedBytes = 0;
      }

      const contentLengthHeader = Number(res.headers.get('content-length') || 0);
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
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            partial.chunks.push(value);
            partial.receivedBytes += value.byteLength;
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
      const bytes = await this.readBinary(this.blobKey(packId, f.fileName));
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
