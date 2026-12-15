// Ticket 15: the JS side of the WorkManager wake. The Kotlin module itself is checked on the phone.
import * as TaskManager from 'expo-task-manager';

import { BACKGROUND_TASK, NativeBackgroundJobsRepository } from './native';

jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));

const NOW = Date.parse('2026-12-14T05:00:00.000Z');

function fakeModule(failRegister = 0) {
  const calls: string[] = [];
  let failures = failRegister;
  return {
    calls,
    module: {
      async registerAsync(name: string) {
        calls.push(`register ${name}`);
        if (failures > 0) {
          failures -= 1;
          throw new Error('no task manager');
        }
      },
      async wakeInAsync(ms: number) {
        calls.push(`wake ${ms}`);
      },
      async cancelAsync() {
        calls.push('cancel');
      },
    },
  };
}

describe('NativeBackgroundJobsRepository.wakeAt', () => {
  it.each<{ case: string; at: string[]; expected: string[] }>([
    { case: '30 minutes ahead: a delay of 30 minutes', at: ['2026-12-14T05:30:00.000Z'], expected: [`register ${BACKGROUND_TASK}`, 'wake 1800000'] },
    { case: 'exactly now: no delay', at: ['2026-12-14T05:00:00.000Z'], expected: [`register ${BACKGROUND_TASK}`, 'wake 0'] },
    { case: 'in the past (an overdue follow-up): no delay, never negative', at: ['2026-12-14T04:59:00.000Z'], expected: [`register ${BACKGROUND_TASK}`, 'wake 0'] },
    { case: 'twice: the task registers once per process', at: ['2026-12-14T05:02:00.000Z', '2026-12-14T05:05:00.000Z'], expected: [`register ${BACKGROUND_TASK}`, 'wake 120000', 'wake 300000'] },
  ])('$case', async ({ at, expected }) => {
    const fake = fakeModule();
    const repo = new NativeBackgroundJobsRepository(fake.module, () => NOW);
    for (const time of at) await repo.wakeAt(time);
    expect(fake.calls).toEqual(expected);
  });

  it('a failed registration throws, and the next wake registers again', async () => {
    const fake = fakeModule(1);
    const repo = new NativeBackgroundJobsRepository(fake.module, () => NOW);
    await expect(repo.wakeAt('2026-12-14T05:30:00.000Z')).rejects.toThrow('no task manager');
    await repo.wakeAt('2026-12-14T05:30:00.000Z');
    expect(fake.calls).toEqual([`register ${BACKGROUND_TASK}`, `register ${BACKGROUND_TASK}`, 'wake 1800000']);
  });
});

describe('NativeBackgroundJobsRepository.onWake', () => {
  it('defines the task, which runs the handler', async () => {
    const handler = jest.fn(async () => undefined);
    new NativeBackgroundJobsRepository(fakeModule().module, () => NOW).onWake(handler);
    const [name, executor] = (TaskManager.defineTask as jest.Mock).mock.calls[0] as [string, () => Promise<void>];
    await executor();
    expect({ name, runs: handler.mock.calls.length }).toEqual({ name: BACKGROUND_TASK, runs: 1 });
  });
});
