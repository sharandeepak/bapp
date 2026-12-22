import { useLocalSearchParams } from 'expo-router';

import { EditSubscription } from '@/screens/subscription-form';

export default function EditSubscriptionRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditSubscription subscriptionId={id} />;
}
