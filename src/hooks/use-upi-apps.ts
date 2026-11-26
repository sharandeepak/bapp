import { useState } from 'react';

import { UPI_APP_NAMES } from '@/services/payment-service';
import {
  choiceFromSaved,
  makePreferred,
  moveUpiApp,
  preferredUpiApp,
  savedUpiApps,
  toggleUpiApp,
  UPI_APP_SHORT,
  type UpiAppChoice,
} from '@/services/upi-app-choice';
import type { UpiAppId } from '@/types/settings';

import { useAction } from './use-action';
import { useServices } from './use-services';
import { useSetting } from './use-setting';

/** One row of the UPI apps list. */
export type UpiAppRowView = { id: UpiAppId; name: string; short: string; picked: boolean; isDefault: boolean };

export function upiAppRows(choice: UpiAppChoice): UpiAppRowView[] {
  const preferred = preferredUpiApp(choice);
  return choice.order.map((id) => ({ id, name: UPI_APP_NAMES[id], short: UPI_APP_SHORT[id], picked: choice.picked.includes(id), isDefault: id === preferred }));
}

/** Settings > UPI apps row: the picked apps in order, for the logo stack. */
export function useUpiAppSummary() {
  const { state, retry } = useSetting('upiApps');
  if (state.status !== 'ready') return { state, retry };
  const rows = upiAppRows(choiceFromSaved(state.value)).filter((row) => row.picked);
  return { state: { status: 'ready' as const, rows }, retry };
}

/** Editing actions over a choice. Each fires the selection haptic (toggle, reorder step). */
export function useUpiChoiceEditor(choice: UpiAppChoice, onChange: (next: UpiAppChoice) => void) {
  const { haptics } = useServices();
  const change = (next: UpiAppChoice) => {
    void haptics.selection();
    onChange(next);
  };
  return {
    rows: upiAppRows(choice),
    toggle: (id: UpiAppId) => change(toggleUpiApp(choice, id)),
    /** Drag drop or a screen reader's move action: `toIndex` in the full list. */
    move: (id: UpiAppId, toIndex: number) => change(moveUpiApp(choice, id, toIndex)),
    makePreferred: (id: UpiAppId) => change(makePreferred(choice, id)),
    /** Long-press on the grip starts a drag (SPEC.md section 9: impact medium). */
    dragStart: () => void haptics.impact('medium'),
  };
}

/**
 * Settings > UPI apps (SPEC.md section 8): select, reorder, set preferred. Each change saves
 * `upiApps` and `preferredUpiApp` (the first picked app) at once.
 */
export function useUpiAppSettings() {
  const { settings } = useServices();
  const { state: saved, retry } = useSetting('upiApps');
  // The local choice keeps the full display order (unpicked apps too), which the saved list lacks.
  const [edited, setChoice] = useState<UpiAppChoice | null>(null);
  const choice = edited ?? (saved.status === 'ready' ? choiceFromSaved(saved.value) : null);
  const save = useAction(async (next: UpiAppChoice) => {
    await settings.set('upiApps', savedUpiApps(next));
    await settings.set('preferredUpiApp', preferredUpiApp(next));
  });

  const editor = useUpiChoiceEditor(choice ?? choiceFromSaved([]), (next) => {
    setChoice(next);
    void save.run(next);
  });

  const state =
    saved.status === 'error'
      ? ({ status: 'error', error: saved.error } as const)
      : choice === null
        ? ({ status: 'loading' } as const)
        : ({ status: 'ready', rows: editor.rows } as const);

  return { state, editor, saveState: save.state, retrySave: () => choice && save.run(choice), retry };
}
