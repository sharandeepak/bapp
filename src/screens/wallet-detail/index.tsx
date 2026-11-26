// Built in PR8
import { PlaceholderScreen } from '@/screens/placeholder';

type Props = { walletId: string };

export function WalletDetail({ walletId }: Props) {
  return <PlaceholderScreen title="Wallet" detail={walletId} testID="wallet-detail-screen" />;
}
