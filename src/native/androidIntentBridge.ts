import { Capacitor, registerPlugin } from '@capacitor/core';

export interface IncomingFilePayload {
  fileName: string;
  mimeType: string;
  base64Data: string;
  cancelled?: boolean;
}

interface NativeFileIntentPlugin {
  setListenerReady(): Promise<{ files: IncomingFilePayload[] }>;
  pickFiles(): Promise<IncomingFilePayload>;
  addListener(
    eventName: 'incomingFile',
    listenerFunc: (payload: IncomingFilePayload) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeFileIntent = registerPlugin<NativeFileIntentPlugin>('NativeFileIntent');

export function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function validateFileExtension(fileName: string, allowedExts: string[]): boolean {
  if (!allowedExts.length) return true;
  const lower = fileName.toLowerCase().trim();
  return allowedExts.some((ext) => lower.endsWith(ext.toLowerCase()));
}

/**
 * Picks a file safely on both Native Android (SAF ACTION_OPEN_DOCUMENT with *\/* so
 * .gpx/.kml/.geojson/.pmtiles are never greyed out) and Web/PWA (<input type="file" accept="*\/*">).
 */
export async function pickLocalFile(allowedExts: string[] = []): Promise<File | null> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const res = await NativeFileIntent.pickFiles();
      if (res?.cancelled || !res?.base64Data) return null;
      const fileName = res.fileName || 'imported_file';
      if (allowedExts.length && !validateFileExtension(fileName, allowedExts)) {
        throw new Error(`Định dạng tệp "${fileName}" không hợp lệ. Hỗ trợ: ${allowedExts.join(', ')}`);
      }
      const bytes = base64ToUint8Array(res.base64Data);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      return new File([buffer], fileName, { type: res.mimeType || 'application/octet-stream' });
    } catch (err) {
      // If user explicitly cancelled or plugin returned validation error, rethrow validation error
      if (err instanceof Error && err.message.startsWith('Định dạng tệp')) {
        throw err;
      }
      // Fall through to HTML file input if native plugin call failed unexpectedly
    }
  }

  return new Promise<File | null>((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    // Never pass unknown extensions like .gpx/.pmtiles to Android WebView accept filter
    input.accept = '*/*';
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', onFocus);
      input.remove();
    };
    const onFocus = () => {
      setTimeout(() => {
        if (!settled && !input.files?.length) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 400);
    };

    input.onchange = () => {
      if (settled) return;
      settled = true;
      const file = input.files?.[0] ?? null;
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      if (allowedExts.length && !validateFileExtension(file.name, allowedExts)) {
        reject(new Error(`Định dạng tệp "${file.name}" không hợp lệ. Hỗ trợ: ${allowedExts.join(', ')}`));
        return;
      }
      resolve(file);
    };

    window.addEventListener('focus', onFocus, { once: true });
    input.click();
  });
}

export async function initAndroidFileIntentHandler(
  onIncomingFile: (file: { name: string; bytes: Uint8Array; mimeType: string }) => Promise<void>
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  let dispatchQueue = Promise.resolve();
  const dispatchPayload = (payload: IncomingFilePayload | null | undefined): void => {
    if (!payload?.base64Data) return;
    dispatchQueue = dispatchQueue
      .then(async () => {
        const bytes = base64ToUint8Array(payload.base64Data);
        await onIncomingFile({
          name: payload.fileName || 'imported_file.gpx',
          bytes,
          mimeType: payload.mimeType || 'application/octet-stream'
        });
      })
      .catch((error: unknown) => {
        console.error('Unable to import shared route file:', error);
      });
  };

  try {
    await NativeFileIntent.addListener('incomingFile', dispatchPayload);
    const pending = await NativeFileIntent.setListenerReady();
    for (const file of pending.files || []) dispatchPayload(file);
  } catch (err) {
    console.warn('NativeFileIntent unavailable:', err);
  }
}
