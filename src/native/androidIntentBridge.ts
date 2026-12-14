import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface IncomingFilePayload {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

interface NativeFileIntentPlugin {
  consumePendingFile(): Promise<{ file: IncomingFilePayload | null }>;
  addListener(
    eventName: 'incomingFile',
    listenerFunc: (payload: IncomingFilePayload) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeFileIntent = registerPlugin<NativeFileIntentPlugin>('NativeFileIntent');

export function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function initAndroidFileIntentHandler(
  onIncomingFile: (file: { name: string; bytes: Uint8Array; mimeType: string }) => Promise<void>
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const dispatchPayload = async (payload: IncomingFilePayload | null | undefined) => {
    if (!payload || !payload.base64Data) return;
    const bytes = base64ToUint8Array(payload.base64Data);
    await onIncomingFile({
      name: payload.fileName || 'imported_file.gpx',
      bytes,
      mimeType: payload.mimeType || 'application/octet-stream'
    });
  };

  try {
    const pending = await NativeFileIntent.consumePendingFile();
    await dispatchPayload(pending?.file);
    await NativeFileIntent.addListener('incomingFile', (payload) => {
      void dispatchPayload(payload);
    });
  } catch (err) {
    console.warn('NativeFileIntent unavailable:', err);
  }

  // Fallback for standard Capacitor appUrlOpen deep-link/content URI
  void App.addListener('appUrlOpen', async () => {
    try {
      const pending = await NativeFileIntent.consumePendingFile();
      await dispatchPayload(pending?.file);
    } catch {
      // Ignore if handled by NativeFileIntent listener
    }
  });
}
