import { Capacitor, registerPlugin } from '@capacitor/core';

export interface IncomingFilePayload {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

interface NativeFileIntentPlugin {
  setListenerReady(): Promise<{ files: IncomingFilePayload[] }>;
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

export async function initAndroidFileIntentHandler(
  onIncomingFile: (file: { name: string; bytes: Uint8Array; mimeType: string }) => Promise<void>
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  let dispatchQueue = Promise.resolve();
  const dispatchPayload = (payload: IncomingFilePayload | null | undefined): void => {
    if (!payload?.base64Data) return;
    // Serialize imports so two files shared in quick succession cannot race the UI/database.
    dispatchQueue = dispatchQueue.then(async () => {
      const bytes = base64ToUint8Array(payload.base64Data);
      await onIncomingFile({
        name: payload.fileName || 'imported_file.gpx',
        bytes,
        mimeType: payload.mimeType || 'application/octet-stream'
      });
    }).catch((error: unknown) => {
      console.error('Unable to import shared route file:', error);
    });
  };

  try {
    // Register first, then atomically drain intents received during native startup.
    await NativeFileIntent.addListener('incomingFile', dispatchPayload);
    const pending = await NativeFileIntent.setListenerReady();
    for (const file of pending.files || []) dispatchPayload(file);
  } catch (err) {
    console.warn('NativeFileIntent unavailable:', err);
  }

}
