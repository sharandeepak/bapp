// Built in PR8
import { PlaceholderScreen } from '@/screens/placeholder';

type Props = { entryId: string };

export function EntryDetail({ entryId }: Props) {
  return <PlaceholderScreen title="Entry" detail={entryId} testID="entry-detail-screen" />;
}
