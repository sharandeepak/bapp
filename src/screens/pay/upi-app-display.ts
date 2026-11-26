import type { UpiAppDisplay } from '@/components/upi-app';
import type { UpiAppId } from '@/types/settings';

/** Letter marks from the design until the official logos land (design/README.md, UPI app picker). */
const SHORT: Record<UpiAppId, string> = { gpay: 'G', phonepe: 'Pe', paytm: 'P', cred: 'C', bhim: 'B' };

export function appDisplay(id: UpiAppId, name: string | null): UpiAppDisplay {
  return { id, name: name ?? id, short: SHORT[id] };
}
