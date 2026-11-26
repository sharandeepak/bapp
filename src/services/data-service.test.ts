import { testServices } from '@/testing/services';
import type { Settings } from '@/types/settings';

import { buildExport, exportFileName, nextResetStep, type ResetAction, type ResetStep } from './data-service';
import type { AppEvent } from './events';
import { DEFAULT_SETTINGS } from './settings-service';

const NOW = '2026-11-26T04:30:00.000Z';

// SPEC.md section 8, Data > Export: the file name carries the local day.
describe('exportFileName', () => {
  it.each<{ case: string; now: string; expected: string }>([
    { case: 'local day of a morning time', now: NOW, expected: 'bapp-export-2026-11-26.json' },
    { case: 'local midnight is already the next day', now: '2026-11-26T18:30:00.000Z', expected: 'bapp-export-2026-11-27.json' },
    { case: 'one ms before local midnight is still today', now: '2026-11-26T18:29:59.999Z', expected: 'bapp-export-2026-11-26.json' },
  ])('$case', ({ now, expected }) => {
    expect(exportFileName(now)).toBe(expected);
  });
});

// SPEC.md section 8, Data > Export: all tables as JSON.
describe('buildExport', () => {
  it.each<{ case: string; tables: Record<string, unknown[]>; expected: object }>([
    { case: 'no tables', tables: {}, expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: {} } },
    { case: 'empty table is kept', tables: { wallets: [] }, expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { wallets: [] } } },
    {
      case: 'rows are kept as given',
      tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] },
      expected: { app: 'bapp', format: 1, exportedAt: NOW, tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] } },
    },
  ])('$case', ({ tables, expected }) => {
    expect(JSON.parse(buildExport(tables, NOW))).toEqual(expected);
  });
});

// SPEC.md section 8, Data > Export: write the file, then open the share sheet when there is one.
describe('DataService.exportJson', () => {
  it.each<{ case: string; canShare: boolean; expected: { shared: boolean; shareCalls: number } }>([
    { case: 'share sheet available: file is shared as JSON', canShare: true, expected: { shared: true, shareCalls: 1 } },
    { case: 'no share sheet (web): file is only written', canShare: false, expected: { shared: false, shareCalls: 0 } },
  ])('$case', async ({ canShare, expected }) => {
    const { repos, services } = testServices(NOW);
    const tables = { wallets: [{ id: 'w1' }], entries: [] };
    repos.maintenance.exportAll = async () => tables;
    repos.sharer.isAvailable = async () => canShare;

    const result = await services.data.exportJson();

    expect(result).toEqual({ fileName: 'bapp-export-2026-11-26.json', uri: 'memory://files/bapp-export-2026-11-26.json', shared: expected.shared });
    expect(JSON.parse(repos.files.written.get('bapp-export-2026-11-26.json')!)).toEqual({ app: 'bapp', format: 1, exportedAt: NOW, tables });
    expect(repos.sharer.shared).toHaveLength(expected.shareCalls);
    if (expected.shareCalls) expect(repos.sharer.shared[0]).toEqual({ uri: result.uri, mimeType: 'application/json' });
  });

  it.each<{ case: string; fail: 'export' | 'write' | 'share'; message: string }>([
    { case: 'database read fails', fail: 'export', message: 'disk I/O error' },
    { case: 'file write fails', fail: 'write', message: 'No space left' },
    { case: 'share sheet fails', fail: 'share', message: 'Share cancelled by system' },
  ])('$case: the error reaches the screen', async ({ fail, message }) => {
    const { repos, services } = testServices(NOW);
    const boom = async (): Promise<never> => {
      throw new Error(message);
    };
    if (fail === 'export') repos.maintenance.exportAll = boom;
    if (fail === 'write') repos.files.writeText = boom;
    if (fail === 'share') repos.sharer.shareFile = boom;

    await expect(services.data.exportJson()).rejects.toThrow(message);
  });
});

// SPEC.md section 8, Data > Reset app: two-step confirm.
describe('nextResetStep', () => {
  it.each<{ case: string; step: ResetStep; action: ResetAction; expected: ResetStep }>([
    { case: 'tap Reset app asks the first question', step: 'idle', action: 'start', expected: 'confirm' },
    { case: 'continue from the first question asks the last one', step: 'confirm', action: 'continue', expected: 'final' },
    { case: 'continue on the last question stays there (caller resets)', step: 'final', action: 'continue', expected: 'final' },
    { case: 'cancel the first question', step: 'confirm', action: 'cancel', expected: 'idle' },
    { case: 'cancel the last question', step: 'final', action: 'cancel', expected: 'idle' },
    { case: 'a second start does not skip the first question', step: 'confirm', action: 'start', expected: 'confirm' },
    { case: 'start while on the last question keeps it', step: 'final', action: 'start', expected: 'final' },
    { case: 'continue with nothing open does nothing', step: 'idle', action: 'continue', expected: 'idle' },
    { case: 'cancel with nothing open does nothing', step: 'idle', action: 'cancel', expected: 'idle' },
  ])('$case', ({ step, action, expected }) => {
    expect(nextResetStep(step, action)).toBe(expected);
  });
});

// SPEC.md section 8, Data > Reset app: deletes everything and returns to onboarding.
describe('DataService.reset', () => {
  it('clears every table, restores every default and tells open screens', async () => {
    const { repos, services } = testServices(NOW);
    const stored: Partial<Settings> = { theme: 'dark', tileStyle: 'vivid', haptics: false, upiApps: ['gpay'], preferredUpiApp: 'gpay', onboardedAt: NOW, lastCycleKey: '2026-11', smsEnabled: true, lastSmsScanAt: NOW, scanCamera: 'front' };
    for (const [key, value] of Object.entries(stored)) await services.settings.set(key as keyof Settings, value as never);
    const changedKeys: string[] = [];
    services.settings.subscribe((key) => changedKeys.push(key));
    const events: AppEvent['type'][] = [];
    services.events.subscribe((event) => events.push(event.type));

    await services.data.reset();

    expect(repos.maintenance.resets).toBe(1);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      await expect(services.settings.get(key)).resolves.toEqual(DEFAULT_SETTINGS[key]);
    }
    expect(changedKeys).toHaveLength(Object.keys(DEFAULT_SETTINGS).length);
    expect(changedKeys.at(-1)).toBe('onboardedAt');
    await expect(services.settings.isOnboarded()).resolves.toBe(false);
    expect(events).toEqual(['wallets-changed', 'entries-changed', 'review-changed']);
  });

  it('a failed delete throws and leaves the settings untouched', async () => {
    const { repos, services } = testServices(NOW);
    await services.settings.set('onboardedAt', NOW);
    repos.maintenance.resetAll = async () => {
      throw new Error('database is locked');
    };

    await expect(services.data.reset()).rejects.toThrow('database is locked');
    await expect(services.settings.isOnboarded()).resolves.toBe(true);
  });
});
