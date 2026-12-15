// Ticket 15: the JS side of the WorkManager wakes. The Kotlin module itself is checked on the phone.
import * as TaskManager from 'expo-task-manager';

import { BACKGROUND_TASK, NativeBackgroundJobsRepository } from './native';

jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));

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
      async repeatEveryAsync(ms: number) {
        calls.push(`repeat ${ms}`);
      },
      async wakeNowAsync() {
        calls.push('wake now');
      },
      async cancelAsync() {
        calls.push('cancel');
      },
    },
  };
}

type Step = 'repeat day' | 'repeat night' | 'wake now' | 'cancel';
const run = (repo: NativeBackgroundJobsRepository, step: Step) =>
  step === 'repeat day' ? repo.repeatEvery(1_800_000) : step === 'repeat night' ? repo.repeatEvery(7_200_000) : step === 'wake now' ? repo.wakeNow() : repo.cancel();

describe('NativeBackgroundJobsRepository', () => {
  it.each<{ case: string; steps: Step[]; expected: string[] }>([
    { case: 'repeat by day: registers the task, then 30 minutes', steps: ['repeat day'], expected: [`register ${BACKGROUND_TASK}`, 'repeat 1800000'] },
    { case: 'wake now: registers the task, then wakes', steps: ['wake now'], expected: [`register ${BACKGROUND_TASK}`, 'wake now'] },
    { case: 'day then night: the task registers once per process', steps: ['repeat day', 'repeat night', 'wake now'], expected: [`register ${BACKGROUND_TASK}`, 'repeat 1800000', 'repeat 7200000', 'wake now'] },
    { case: 'cancel needs no task', steps: ['cancel'], expected: ['cancel'] },
  ])('$case', async ({ steps, expected }) => {
    const fake = fakeModule();
    const repo = new NativeBackgroundJobsRepository(fake.module);
    for (const step of steps) await run(repo, step);
    expect(fake.calls).toEqual(expected);
  });

  it('a failed registration throws, holds nothing, and the next call registers again', async () => {
    const fake = fakeModule(1);
    const repo = new NativeBackgroundJobsRepository(fake.module);
    await expect(repo.repeatEvery(1_800_000)).rejects.toThrow('no task manager');
    await repo.repeatEvery(1_800_000);
    expect(fake.calls).toEqual([`register ${BACKGROUND_TASK}`, `register ${BACKGROUND_TASK}`, 'repeat 1800000']);
  });
});

describe('NativeBackgroundJobsRepository.onWake', () => {
  it('defines the task, which runs the handler', async () => {
    const handler = jest.fn(async () => undefined);
    new NativeBackgroundJobsRepository(fakeModule().module).onWake(handler);
    const [name, executor] = (TaskManager.defineTask as jest.Mock).mock.calls[0] as [string, () => Promise<void>];
    await executor();
    expect({ name, runs: handler.mock.calls.length }).toEqual({ name: BACKGROUND_TASK, runs: 1 });
  });
});
