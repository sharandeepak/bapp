import { useLocalSearchParams } from 'expo-router';

import { EditWallet } from '@/screens/edit-wallet';

export default function EditWalletRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditWallet walletId={id} />;
}
