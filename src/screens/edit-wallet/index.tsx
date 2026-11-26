// Built in PR8
import { PlaceholderScreen } from '@/screens/placeholder';

/** Edits the wallet with `walletId`, or creates a new wallet when it is absent. */
type Props = { walletId?: string };

export function EditWallet({ walletId }: Props) {
  return (
    <PlaceholderScreen
      title={walletId ? 'Edit wallet' : 'New wallet'}
      detail={walletId}
      testID="edit-wallet-screen"
    />
  );
}
