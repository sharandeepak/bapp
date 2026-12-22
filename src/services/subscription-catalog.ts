// The quick-add list (SPEC.md section 15): common services in India. Plain data, so a change ships
// as an app update over the air. `price` is a starting point the person checks before saving, not a
// quoted price. bapp ships no brand logos: a service shows its initials on its accent colour.
import type { Subscription, QuickAddService } from '@/types/subscriptions';
import { WALLET_COLOR_KEYS, type WalletColorKey } from '@/types/ledger';

const RUPEE = 100;
const service = (key: string, name: string, initials: string, accent: WalletColorKey, rupees: number, cycle: QuickAddService['cycle'] = 'monthly'): QuickAddService => ({
  key, name, initials, accent, cycle, price: rupees * RUPEE,
});

/** The first services of the list, shown before the rest. */
export const POPULAR_SERVICES = 8;

export const QUICK_ADD_SERVICES: readonly QuickAddService[] = [
  service('netflix', 'Netflix', 'N', 'coral', 199),
  service('spotify', 'Spotify', 'S', 'teal', 119),
  service('youtube', 'YouTube Premium', 'YP', 'rose', 149),
  service('jiohotstar', 'JioHotstar', 'JH', 'sky', 299, 'quarterly'),
  service('prime', 'Amazon Prime', 'AP', 'sky', 1499, 'yearly'),
  service('swiggy-one', 'Swiggy One', 'SO', 'apricot', 299, 'quarterly'),
  service('zomato-gold', 'Zomato Gold', 'ZG', 'coral', 149, 'quarterly'),
  service('google-one', 'Google One', 'G1', 'lime', 130),
  service('zee5', 'ZEE5', 'Z5', 'lavender', 799, 'yearly'),
  service('sonyliv', 'Sony LIV', 'SL', 'sand', 399),
  service('apple-music', 'Apple Music', 'AM', 'rose', 119),
  service('appletv', 'Apple TV', 'TV', 'sky', 99),
  service('icloud', 'iCloud+', 'iC', 'sky', 75),
  service('blinkit', 'Blinkit', 'B', 'apricot', 99),
  service('chatgpt', 'ChatGPT', 'CG', 'teal', 399),
  service('claude', 'Claude', 'C', 'apricot', 1999),
  service('gemini', 'Google AI Pro', 'AI', 'lavender', 1950),
  service('microsoft-365', 'Microsoft 365', 'M', 'sky', 689),
  service('canva', 'Canva', 'Ca', 'teal', 500),
  service('adobe', 'Adobe Creative Cloud', 'Ad', 'coral', 1915),
  service('notion', 'Notion', 'No', 'sand', 1000),
  service('linkedin', 'LinkedIn Premium', 'in', 'sky', 1500),
  service('audible', 'Audible', 'Au', 'apricot', 199),
  service('kindle', 'Kindle Unlimited', 'KU', 'lavender', 169),
  service('kuku-fm', 'Kuku FM', 'KF', 'rose', 499, 'quarterly'),
  service('duolingo', 'Duolingo', 'D', 'lime', 1499, 'yearly'),
  service('cult', 'cult.fit', 'cf', 'coral', 1500),
  service('playstation', 'PlayStation Plus', 'PS', 'sky', 499),
  service('xbox', 'Xbox Game Pass', 'X', 'lime', 499),
  service('airtel', 'Airtel', 'A', 'coral', 799),
  service('jio-fiber', 'JioFiber', 'JF', 'lavender', 699),
];

/** How a subscription shows itself: its service's initials and colour, or its own from its name. */
export function badgeOf({ name, serviceKey }: Pick<Subscription, 'name' | 'serviceKey'>): { initials: string; accent: WalletColorKey } {
  const known = QUICK_ADD_SERVICES.find((s) => s.key === serviceKey);
  if (known) return { initials: known.initials, accent: known.accent };
  const words = name.trim().split(/\s+/);
  const initials = words.slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase() || '?';
  const sum = [...name].reduce((n, char) => n + (char.codePointAt(0) ?? 0), 0);
  return { initials, accent: WALLET_COLOR_KEYS[sum % WALLET_COLOR_KEYS.length] };
}
