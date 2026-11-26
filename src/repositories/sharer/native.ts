import * as Sharing from 'expo-sharing';

import type { SharerRepository } from './index';

export class NativeSharerRepository implements SharerRepository {
  isAvailable(): Promise<boolean> {
    return Sharing.isAvailableAsync();
  }

  shareFile(uri: string, mimeType: string, title?: string): Promise<void> {
    return Sharing.shareAsync(uri, { mimeType, dialogTitle: title });
  }
}
