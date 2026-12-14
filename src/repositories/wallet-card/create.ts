import type { WalletCardRepository } from './index';
import { MemoryWalletCardRepository } from './memory';
import { nativeWalletCard } from './native';

let shared: WalletCardRepository | null = null;

/** The native card in the Android custom build. Elsewhere (web, iOS, Expo Go) a fake that never shows. */
export function createWalletCardRepository(): WalletCardRepository {
  shared ??= nativeWalletCard() ?? new MemoryWalletCardRepository();
  return shared;
}
