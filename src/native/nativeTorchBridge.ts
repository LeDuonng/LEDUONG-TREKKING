import { registerPlugin } from '@capacitor/core';

interface NativeTorchPluginApi {
  setTorch(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
}

export const NativeTorch = registerPlugin<NativeTorchPluginApi>('NativeTorch');
