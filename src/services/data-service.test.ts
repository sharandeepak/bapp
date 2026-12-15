import { testServices } from '@/testing/services';

import { buildExport, exportFileName } from './data-service';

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
    { case: 'no tables', tables: {}, expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: {} } },
    { case: 'empty table is kept', tables: { wallets: [] }, expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: { wallets: [] } } },
    {
      case: 'rows are kept as given',
      tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] },
      expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: { wallets: [{ id: 'w1', monthlyAmount: 100000 }], settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // SPEC.md section 5, bank email privacy: the masked sample leaves the phone only through Share sample.
      case: 'unreadable bank emails stay on the device',
      tables: { settings: [{ key: 'theme', value: 'dark' }, { key: 'unreadableEmails', value: { hdfc: { count: 1, seen: ['mb1/m1'], sample: { from: 'a@b.in', subject: 'UPI', body: 'Dear RAVI' } } } }] },
      expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // Ticket 15: working state for the next scan and the background wakes.
      case: 'queued email signals and background wake state stay on the device',
      tables: { settings: [{ key: 'emailQueue', value: [] }, { key: 'theme', value: 'dark' }, { key: 'backgroundFetch', value: { followUps: [], waits: {}, nextScheduleAt: null } }] },
      expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
    },
    {
      // Ticket 19: device-only, like the other bank email state; it names emails in your mailbox.
      case: 'unsupported-bank counts stay on the device',
      tables: { settings: [{ key: 'theme', value: 'dark' }, { key: 'unsupportedBanks', value: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/c1'], latest: { mailboxId: 'mb1', messageId: 'c1', receivedAt: NOW } } } }] },
      expected: { app: 'bapp', format: 2, exportedAt: NOW, tables: { settings: [{ key: 'theme', value: 'dark' }] } },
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
    expect(JSON.parse(repos.files.written.get('bapp-export-2026-11-26.json')!)).toEqual({ app: 'bapp', format: 2, exportedAt: NOW, tables });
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
