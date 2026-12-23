import { type GoalEdit, goalForm, goalSummary } from '@/services/savings-goal';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { GoalEdit } from '@/services/savings-goal';

/** Settings > Savings goal: the row's line, the form as it opens, and `save` and `remove`, which resolve true. */
export function useSavingsGoal() {
  const { savingsGoal, haptics } = useServices();
  const { state, retry } = useServiceQuery(
    'savings-goal',
    async (s) => {
      const goal = await s.savingsGoal.get();
      return { isSet: goal !== null, summary: goal ? `${goal.name}: ${goalSummary(goal)}` : 'None yet', form: goalForm(goal) };
    },
    { settingKeys: ['savingsGoal'] },
  );
  const action = useAction(async (write: () => Promise<void>) => {
    try {
      await write();
      void haptics.notify('success');
      return true;
    } catch (error) {
      void haptics.notify('error');
      throw error;
    }
  });
  return {
    state,
    retry,
    save: (edit: GoalEdit) => action.run(() => savingsGoal.save(edit)),
    remove: () => action.run(() => savingsGoal.remove()),
    writeState: action.state,
    reset: action.reset,
  };
}
