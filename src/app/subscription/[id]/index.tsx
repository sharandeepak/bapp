import { useLocalSearchParams } from 'expo-router';

import { SubscriptionDetail } from '@/screens/subscription-detail';

export default function SubscriptionDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubscriptionDetail subscriptionId={id} />;
}
