// The pending banner on Home and Wallet detail. It keeps the last payment's text on screen while
// the banner collapses after the payment is confirmed or cancelled, then unmounts.
import { useState } from 'react';

import { PendingBanner } from '@/components/pending-banner';

type Props = {
  pending: { id: string; text: string } | null;
  onCancel: (id: string) => void;
  onPaid: (id: string) => void;
  /** A Paid or Cancel write is running. */
  busy?: boolean;
  topGap?: number;
};

export function PendingSlot({ pending, onCancel, onPaid, busy, topGap }: Props) {
  const [shown, setShown] = useState(pending);
  if (pending && (pending.id !== shown?.id || pending.text !== shown.text)) setShown(pending);
  if (!shown) return null;
  return (
    <PendingBanner
      text={shown.text}
      visible={pending?.id === shown.id}
      onCancel={() => onCancel(shown.id)}
      onPaid={() => onPaid(shown.id)}
      busy={busy}
      onCollapsed={() => setShown(null)}
      topGap={topGap}
      testID="pending-banner"
    />
  );
}
