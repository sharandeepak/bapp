import * as Clipboard from 'expo-clipboard';

import type { ClipboardRepository } from './index';

/** Also the web version: expo-clipboard reads `navigator.clipboard` there. */
export class NativeClipboardRepository implements ClipboardRepository {
  async readText(): Promise<string | null> {
    const text = await Clipboard.getStringAsync();
    return text === '' ? null : text;
  }
}
