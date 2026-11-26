import { useLocalSearchParams } from 'expo-router';

import { AddExpense } from '@/screens/add-expense';

export default function AddExpenseRoute() {
  const { walletId } = useLocalSearchParams<{ walletId?: string }>();
  return <AddExpense walletId={walletId} />;
}
