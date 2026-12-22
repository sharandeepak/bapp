import { useState } from 'react';

import { formatINR } from '@/lib/money';
import { checkScore, shareText, type CategoryCheck, type Share } from '@/services/spending';
import { CATEGORY_LABELS } from '@/services/wallet-setup';

import { useServiceQuery } from './use-service-query';

export type CheckNumber = { key: 'sure' | 'likely' | 'payments' | 'money' | 'codes'; label: string; detail: string; text: string };
export type CheckRow = { key: string; label: string; detail: string; amountLabel: string; wrong: boolean; /** False when bapp named no category, so there is nothing to mark. */ canMark: boolean };
export type CategoryCheckView = { status: 'off' } | { status: 'ready'; numbers: CheckNumber[]; rows: CheckRow[] };

const payments = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;
const ofPayments = ({ part, whole }: Share) => `${part} of ${payments(whole)}`;

function viewOf(check: CategoryCheck, wrong: ReadonlySet<string>): CategoryCheckView {
  if (check.status === 'off') return check;
  const score = checkScore(check.picture, wrong);
  return {
    status: 'ready',
    numbers: [
      { key: 'sure', label: 'Right when sure', detail: ofPayments(score.sure), text: shareText(score.sure) },
      { key: 'likely', label: 'Right when guessing', detail: ofPayments(score.likely), text: shareText(score.likely) },
      { key: 'payments', label: 'Payments recognised', detail: ofPayments(score.payments), text: shareText(score.payments) },
      { key: 'money', label: 'Money recognised', detail: `${formatINR(score.money.part)} of ${formatINR(score.money.whole)}`, text: shareText(score.money) },
      { key: 'codes', label: 'Scanned QRs that name the kind of shop', detail: ofPayments(check.codes), text: shareText(check.codes) },
    ],
    rows: check.picture.shops.map((s) => ({
      key: s.key,
      label: s.label,
      detail: `${s.tag === null ? 'Not recognised' : `${CATEGORY_LABELS[s.tag]}${s.confidence === 'likely' ? ', a guess' : ''}`} · ${payments(s.payments)}`,
      amountLabel: formatINR(s.amount),
      wrong: wrong.has(s.key),
      canMark: s.tag !== null,
    })),
  };
}

/**
 * Category check (SPEC.md section 8): the last 30 days of bank SMS by shop, and how often bapp is
 * right. The marks live in this hook only, so leaving the screen forgets them.
 */
export function useCategoryCheck() {
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());
  const { state, retry } = useServiceQuery('category-check', (s) => s.spending.check(), { foreground: true });

  const toggleWrong = (key: string) =>
    setWrong((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return { state: state.status === 'ready' ? { status: 'ready' as const, data: viewOf(state.data, wrong) } : state, retry, toggleWrong };
}
