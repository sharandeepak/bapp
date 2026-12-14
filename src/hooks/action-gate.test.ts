import { type ActionState, createActionGate, toError } from './action-gate';

/** A task the test settles by hand, so a second tap can land while the first write is still running. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Step = 'tap' | 'resolve' | 'reject';

/**
 * Plays taps and settlements in order. Each `tap` starts a run whose task is a fresh deferred write;
 * `resolve` and `reject` settle the oldest write still open. Returns the writes made, the state
 * changes and whether a write is still running after the last step, then settles any write left
 * open (as `late`) so every run's result can be read.
 */
async function play(steps: Step[]) {
  const states: ActionState['status'][] = [];
  const gate = createActionGate((state) => states.push(state.status));
  const open: ReturnType<typeof deferred<string>>[] = [];
  const runs: Promise<string | undefined>[] = [];
  let writes = 0;
  for (const step of steps) {
    if (step === 'tap') {
      runs.push(
        gate.run(() => {
          writes += 1;
          const write = deferred<string>();
          open.push(write);
          return write.promise;
        }),
      );
    } else {
      const write = open.shift();
      if (step === 'resolve') write?.resolve(`entry-${writes}`);
      else write?.reject(new Error('Disk full'));
      // Let the gate see the settled write before the next tap.
      await Promise.resolve();
      await Promise.resolve();
    }
  }
  const after = { writes, states: [...states], running: gate.isRunning() };
  for (const write of open) write.resolve('late');
  return { ...after, results: await Promise.all(runs) };
}

// Architecture review bug 3 (SPEC.md section 12: one tap, one entry): Add expense, Pay and every
// button run through this gate, so a second tap before the screen re-renders makes no second write.
describe('createActionGate', () => {
  it.each<{ case: string; steps: Step[]; expected: { writes: number; results: (string | undefined)[]; states: ActionState['status'][]; running: boolean } }>([
    { case: 'nothing tapped writes nothing', steps: [], expected: { writes: 0, results: [], states: [], running: false } },
    {
      case: 'one tap writes once and returns the result',
      steps: ['tap', 'resolve'],
      expected: { writes: 1, results: ['entry-1'], states: ['running', 'idle'], running: false },
    },
    {
      case: 'double tap before the write lands writes once',
      steps: ['tap', 'tap', 'resolve'],
      expected: { writes: 1, results: ['entry-1', undefined], states: ['running', 'idle'], running: false },
    },
    {
      case: 'five fast taps write once',
      steps: ['tap', 'tap', 'tap', 'tap', 'tap', 'resolve'],
      expected: { writes: 1, results: ['entry-1', undefined, undefined, undefined, undefined], states: ['running', 'idle'], running: false },
    },
    {
      case: 'still running while the write is open',
      steps: ['tap', 'tap'],
      expected: { writes: 1, results: ['late', undefined], states: ['running'], running: true },
    },
    {
      case: 'a tap after the write lands writes again',
      steps: ['tap', 'resolve', 'tap', 'resolve'],
      expected: { writes: 2, results: ['entry-1', 'entry-2'], states: ['running', 'idle', 'running', 'idle'], running: false },
    },
    {
      case: 'a failed write shows the error and returns nothing',
      steps: ['tap', 'reject'],
      expected: { writes: 1, results: [undefined], states: ['running', 'error'], running: false },
    },
    {
      case: 'a double tap on a failing write fails once',
      steps: ['tap', 'tap', 'reject'],
      expected: { writes: 1, results: [undefined, undefined], states: ['running', 'error'], running: false },
    },
    {
      case: 'retry after a failure writes again',
      steps: ['tap', 'reject', 'tap', 'resolve'],
      expected: { writes: 2, results: [undefined, 'entry-2'], states: ['running', 'error', 'running', 'idle'], running: false },
    },
  ])('$case', async ({ steps, expected }) => {
    await expect(play(steps)).resolves.toEqual(expected);
  });

  it.each<{ case: string; thrown: unknown; expected: string }>([
    { case: 'an Error keeps its message', thrown: new Error('Keep the note to 100 characters.'), expected: 'Keep the note to 100 characters.' },
    { case: 'a thrown string becomes the message', thrown: 'offline', expected: 'offline' },
    { case: 'a thrown number becomes the message', thrown: 0, expected: '0' },
  ])('error state: $case', async ({ thrown, expected }) => {
    const states: ActionState[] = [];
    const gate = createActionGate((state) => states.push(state));
    await gate.run(() => Promise.reject(thrown));
    const last = states.at(-1);
    expect(last?.status === 'error' ? last.error.message : null).toBe(expected);
  });

  it('a task that throws before returning a promise is caught', async () => {
    const states: ActionState['status'][] = [];
    const gate = createActionGate((state) => states.push(state.status));
    await expect(
      gate.run(() => {
        throw new Error('bad input');
      }),
    ).resolves.toBeUndefined();
    expect({ states, running: gate.isRunning() }).toEqual({ states: ['running', 'error'], running: false });
  });
});

describe('toError', () => {
  it.each<{ case: string; value: unknown; expected: string }>([
    { case: 'Error passes through', value: new Error('x'), expected: 'x' },
    { case: 'string is wrapped', value: 'y', expected: 'y' },
    { case: 'undefined is wrapped', value: undefined, expected: 'undefined' },
  ])('$case', ({ value, expected }) => {
    expect(toError(value).message).toBe(expected);
  });
});
