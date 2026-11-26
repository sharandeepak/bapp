import { useLocalSearchParams } from 'expo-router';

import { EntryDetail } from '@/screens/entry-detail';

export default function EntryDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EntryDetail entryId={id} />;
}
