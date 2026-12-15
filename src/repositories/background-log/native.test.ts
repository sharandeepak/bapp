// Ticket 15 follow-up: reading the background log the native modules share. The store is device
// data, so the parser copies only the fields bapp writes and drops anything else.
import type { BackgroundLogLine } from '@/types/background-log';

import { NativeBackgroundLogRepository, parseLogLines } from './native';

const AT = Date.parse('2026-12-14T05:00:00.000Z');
const ISO = '2026-12-14T05:00:00.000Z';

describe('parseLogLines', () => {
  it.each<{ case: string; raw: string; expected: BackgroundLogLine[] }>([
    { case: 'empty store', raw: '[]', expected: [] },
    { case: 'not JSON: an empty log', raw: '{oops', expected: [] },
    { case: 'not an array: an empty log', raw: '{"at":1}', expected: [] },
    { case: 'a native line', raw: JSON.stringify([{ at: AT, event: 'worker-started', launch: 'schedule' }]), expected: [{ at: ISO, event: 'worker-started', launch: 'schedule' }] },
    {
      case: 'a JS fetch line',
      raw: JSON.stringify([{ at: AT, event: 'fetch', trigger: 'gmail', mailboxes: 2, read: 1, cards: 0 }]),
      expected: [{ at: ISO, event: 'fetch', trigger: 'gmail', mailboxes: 2, read: 1, cards: 0 }],
    },
    { case: 'an extra field is dropped, never shown', raw: JSON.stringify([{ at: AT, event: 'gmail-matched', sender: 'HDFC Bank' }]), expected: [{ at: ISO, event: 'gmail-matched' }] },
    { case: 'an unknown event is left out', raw: JSON.stringify([{ at: AT, event: 'mail-subject', text: 'debited' }]), expected: [] },
    { case: 'a line with no time is left out', raw: JSON.stringify([{ event: 'task-ran' }]), expected: [] },
    { case: 'a negative count is left out', raw: JSON.stringify([{ at: AT, event: 'worker-ended', seconds: -1 }]), expected: [] },
    { case: 'an unknown trigger is left out', raw: JSON.stringify([{ at: AT, event: 'fetch-failed', trigger: 'boot' }]), expected: [] },
    { case: 'an unknown reason is left out', raw: JSON.stringify([{ at: AT, event: 'fetch-skipped', trigger: 'schedule', reason: 'ravi@gmail.com' }]), expected: [] },
    {
      case: 'order kept, bad lines skipped',
      raw: JSON.stringify([{ at: AT, event: 'task-ran' }, null, 'x', { at: AT + 1000, event: 'card-asked', shown: false }]),
      expected: [{ at: ISO, event: 'task-ran' }, { at: '2026-12-14T05:00:01.000Z', event: 'card-asked', shown: false }],
    },
  ])('$case', ({ raw, expected }) => {
    expect(parseLogLines(raw)).toEqual(expected);
  });
});

describe('NativeBackgroundLogRepository.append', () => {
  it.each<{ case: string; fail: boolean; expected: string[] }>([
    { case: 'writes the line with the time in ms', fail: false, expected: [JSON.stringify({ event: 'nothing-due', at: AT })] },
    { case: 'a failed write is dropped and never rejects', fail: true, expected: [] },
  ])('$case', async ({ fail, expected }) => {
    const written: string[] = [];
    const repo = new NativeBackgroundLogRepository({
      async appendLogAsync(json: string) {
        if (fail) throw new Error('disk full');
        written.push(json);
      },
      async readLogAsync() {
        return '[]';
      },
      async clearLogAsync() {},
    });
    await expect(repo.append({ event: 'nothing-due', at: ISO })).resolves.toBeUndefined();
    expect(written).toEqual(expected);
  });
});
