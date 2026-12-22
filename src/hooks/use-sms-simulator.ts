import { useState } from 'react';

import type { ScanResult } from '@/services/sms-service';

import { useServices } from './use-services';

export type SmsSimulatorState =
  | { status: 'ready'; last: ScanResult | null }
  | { status: 'loading' }
  | { status: 'error'; error: Error };

/**
 * Web "Simulate bank SMS" dev panel (SPEC.md section 5, where it works). `simulateFor` sends a
 * sample HDFC debit SMS for the pending payment into the fake inbox, then scans. `available` is
 * false with a real SMS reader; hide the panel then.
 */
export function useSmsSimulator() {
  const { simulator } = useServices();
  const [state, setState] = useState<SmsSimulatorState>({ status: 'ready', last: null });

  const simulateFor = async (entryId: string): Promise<ScanResult> => {
    setState({ status: 'loading' });
    try {
      const last = await simulator.simulatePayment(entryId);
      setState({ status: 'ready', last });
      return last;
    } catch (error) {
      setState({ status: 'error', error: error as Error });
      throw error;
    }
  };

  return { available: simulator.canSimulate(), state, simulateFor };
}

export type SignalSimulatorState =
  | { status: 'ready'; last: ScanResult | null; lastSignalId: string | null }
  | { status: 'loading'; lastSignalId: string | null }
  | { status: 'error'; error: Error; lastSignalId: string | null };

/** "₹120 to Swiggy · added to Food" style summary of what the last simulation did. */
function summary(result: ScanResult): string {
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const parts = [
    result.added.length > 0 ? count(result.added.length, 'entry added') : null,
    result.confirmed.length > 0 ? count(result.confirmed.length, 'payment confirmed') : null,
    result.attached.length + result.upgraded.length > 0 ? 'joined an existing entry' : null,
    result.unassigned.length > 0 ? 'sent to To review' : null,
    result.duplicates > 0 ? 'skipped as a duplicate' : null,
  ].filter((p) => p !== null);
  return parts.length > 0 ? parts.join(', ') : 'nothing changed';
}

/**
 * Web "Simulate UPI notification" dev panel (story 29). `notify` sends a GPay-style payment
 * notification (for the pending payment `entryId`, or ₹120 to Swiggy) into the fake reader and
 * scans. `smsForLast` then sends the bank SMS for that same payment, so the duplicate rule can be
 * seen: one entry. `available` is false with a real reader.
 */
export function useSignalSimulator() {
  const { simulator } = useServices();
  const [state, setState] = useState<SignalSimulatorState>({ status: 'ready', last: null, lastSignalId: null });
  const lastSignalId = state.lastSignalId;

  const run = async (go: () => Promise<{ result: ScanResult; signalId: string | null }>) => {
    setState({ status: 'loading', lastSignalId });
    try {
      const { result, signalId } = await go();
      setState({ status: 'ready', last: result, lastSignalId: signalId ?? lastSignalId });
      return result;
    } catch (error) {
      setState({ status: 'error', error: error as Error, lastSignalId });
      return undefined;
    }
  };

  const notify = (entryId: string | null) =>
    run(async () => {
      const result = await simulator.simulateNotification(await simulator.sampleNotification(entryId));
      const saved = [...result.added, ...result.confirmed][0]?.smsId ?? result.unassigned[0]?.id ?? null;
      return { result, signalId: saved };
    });

  const smsForLast = () =>
    run(async () => {
      if (lastSignalId === null) throw new Error('Simulate a UPI notification first.');
      return { result: await simulator.simulateSmsFor(lastSignalId), signalId: null };
    });

  return {
    available: simulator.canSimulateNotifications(),
    state,
    /** What the last simulation did, for the panel's status line. */
    lastSummary: state.status === 'ready' && state.last ? summary(state.last) : null,
    canSendSms: lastSignalId !== null,
    notify,
    smsForLast,
  };
}

export type EmailSimulatorKind = 'debit' | 'newAccount' | 'unreadable' | 'unsupported' | 'beta';
export type EmailSimulatorState = { status: 'idle' } | { status: 'loading' } | { status: 'sent' } | { status: 'error'; error: Error };

/**
 * Web "Simulate bank email" dev panel (.scratch/bank-email/spec.md story 66). `send` drops an HDFC
 * debit alert into the fake mailbox: for the pending payment `entryId`, or ₹85 to an unknown payee
 * (To review). Nothing is read until Refresh. `available` is false without the fake mailbox.
 */
export function useEmailSimulator() {
  const { simulator } = useServices();
  const [state, setState] = useState<EmailSimulatorState>({ status: 'idle' });
  /** Which pill sent last, so "Sending…" and the status line belong to it. */
  const [lastKind, setLastKind] = useState<EmailSimulatorKind | null>(null);

  const drop = async (kind: EmailSimulatorKind, deliver: () => Promise<unknown>) => {
    setLastKind(kind);
    setState({ status: 'loading' });
    try {
      await deliver();
      setState({ status: 'sent' });
    } catch (error) {
      setState({ status: 'error', error: error as Error });
    }
  };

  return {
    available: simulator.canSimulateEmail(),
    state,
    lastKind,
    send: (entryId: string | null) => drop('debit', () => simulator.simulateBankEmail(entryId)),
    /** The ₹85 alert from account XX5678: after the pick, Refresh holds it and Settings asks "Track its debits?". */
    sendFromNewAccount: () => drop('newAccount', () => simulator.simulateBankEmail(null, '5678')),
    /** Drops an HDFC alert the parser cannot read: Refresh counts it on the Payment detection screen. */
    sendUnreadable: () => drop('unreadable', () => simulator.simulateUnreadableBankEmail()),
    /** Drops a UCO Bank alert: Refresh counts it on the Payment detection screen as "Not supported yet". */
    sendUnsupported: () => drop('unsupported', () => simulator.simulateUnsupportedBankEmail()),
    /** Drops a Canara Bank alert to Swiggy: Refresh leaves it in To review, since Canara is in beta. */
    sendBeta: () => drop('beta', () => simulator.simulateBetaBankEmail()),
  };
}
