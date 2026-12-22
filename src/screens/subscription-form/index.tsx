// Add a subscription (design `subs-add`, `subs-form`): pick a service or "Something else", then
// check its price, date and reminders. Edit opens the same form with the saved fields. "Add to
// calendar?" (`subs-calendar`) follows the first save.
import { router } from 'expo-router';
import { useState } from 'react';

import { ErrorState, LoadingState } from '@/components/states';
import type { EditorStart } from '@/hooks/use-subscription-editor';
import { useSubscription } from '@/hooks/use-subscriptions';

import { SubscriptionForm } from './form';
import { ServiceGrid } from './service-grid';
import { closeSheet, SheetScreen } from './sheet-screen';

export { AddToCalendar } from './calendar';

export function AddSubscription() {
  const [start, setStart] = useState<EditorStart | null>(null);
  // Two screens, not one with new content: the form starts at its top, however far the list was scrolled.
  if (start) {
    return (
      <SubscriptionForm
        title="New subscription"
        testID="add-subscription-screen"
        start={start}
        onSaved={({ askCalendar }) => (askCalendar ? router.replace('/subscription/calendar') : closeSheet())}
      />
    );
  }
  return (
    <SheetScreen title="What do you pay for?" testID="add-subscription-screen">
      <ServiceGrid onPick={(service) => setStart({ service })} onCustom={(name) => setStart({ name })} />
    </SheetScreen>
  );
}

export function EditSubscription({ subscriptionId }: { subscriptionId: string }) {
  const { state, retry } = useSubscription(subscriptionId);
  if (state.status === 'ready') return <SubscriptionForm title="Edit subscription" testID="edit-subscription-screen" start={{ saved: state.data.subscription }} onSaved={closeSheet} />;
  return (
    <SheetScreen title="Edit subscription" testID="edit-subscription-screen">
      {state.status === 'loading' ? <LoadingState bare rows={5} /> : null}
      {state.status === 'error' ? <ErrorState bare title="Couldn't load this subscription" line={state.error.message} onRetry={retry} /> : null}
    </SheetScreen>
  );
}
