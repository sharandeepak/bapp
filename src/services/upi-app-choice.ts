// SPEC.md F1 step 3 and section 8 (Payments > UPI apps): pick from GPay, PhonePe, Paytm, CRED and
// BHIM, order them, and the first picked app is the preferred one.
import { moveItem } from '@/lib/list';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';

/** Every app in display order, and which of them are picked. Saved order is `order` filtered by `picked`. */
export type UpiAppChoice = { order: UpiAppId[]; picked: UpiAppId[] };

/** Letter marks until real logos land (design `onb-3`). */
export const UPI_APP_SHORT: Record<UpiAppId, string> = { gpay: 'G', phonepe: 'Pe', paytm: 'P', cred: 'C', bhim: 'B' };

/** Onboarding starts with these picked, as the design's `onb-3`. */
export const ONBOARDING_UPI_APPS: UpiAppId[] = ['gpay', 'phonepe', 'paytm'];

const known = (ids: readonly UpiAppId[]): UpiAppId[] => [...new Set(ids.filter((id) => UPI_APP_IDS.includes(id)))];

/** Saved apps first in their saved order, then the rest in the default order. Unknown and repeated ids are dropped. */
export function choiceFromSaved(saved: readonly UpiAppId[]): UpiAppChoice {
  const picked = known(saved);
  return { order: [...picked, ...UPI_APP_IDS.filter((id) => !picked.includes(id))], picked };
}

export function toggleUpiApp(choice: UpiAppChoice, id: UpiAppId): UpiAppChoice {
  const picked = choice.picked.includes(id) ? choice.picked.filter((p) => p !== id) : [...choice.picked, id];
  return { order: choice.order, picked };
}

/** Moves `id` to `toIndex` in the list, clamped to the list's ends. */
export function moveUpiApp(choice: UpiAppChoice, id: UpiAppId, toIndex: number): UpiAppChoice {
  return { order: moveItem(choice.order, id, toIndex), picked: choice.picked };
}

/** "Set preferred": picks the app and moves it to the top. */
export function makePreferred(choice: UpiAppChoice, id: UpiAppId): UpiAppChoice {
  const moved = moveUpiApp(choice, id, 0);
  return choice.picked.includes(id) ? moved : { order: moved.order, picked: [...moved.picked, id] };
}

/** The list to save as `upiApps`: picked apps in display order. Its first is the preferred app. */
export function savedUpiApps(choice: UpiAppChoice): UpiAppId[] {
  return choice.order.filter((id) => choice.picked.includes(id));
}

/** The app tagged "Default": the first picked app, or none. */
export function preferredUpiApp(choice: UpiAppChoice): UpiAppId | null {
  return savedUpiApps(choice)[0] ?? null;
}
