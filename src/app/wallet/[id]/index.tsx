import { useLocalSearchParams } from 'expo-router';

import { WalletDetail } from '@/screens/wallet-detail';

export default function WalletDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WalletDetail walletId={id} />;
}
