// Built in PR8
import { PlaceholderScreen } from '@/screens/placeholder';

type Props = { walletId?: string };

export function AddExpense({ walletId }: Props) {
  return <PlaceholderScreen title="Add expense" detail={walletId} testID="add-expense-screen" />;
}
