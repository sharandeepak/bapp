// Composition root for one JS process: opens the database, runs migrations and builds services once.
// The screens (AppProvider) and a background wake (background-task.ts) share the instance, so a wake
// in a process whose screens are open sees the same running fetch and foreground state.
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import migrations from '@/drizzle/migrations';
import { openDb } from '@/repositories/db/client';
import { createServices, type Services } from '@/services';
import { systemClock } from '@/services/clock';

import { uuidIds } from './ids';
import { createRepositories } from './repositories';

let started: Promise<Services> | null = null;

/** The process's services, built on first use. A failed start is tried again on the next call. */
export function appServices(): Promise<Services> {
  started ??= start().catch((error: unknown) => {
    started = null;
    throw error;
  });
  return started;
}

async function start(): Promise<Services> {
  const db = await openDb();
  await migrate(db, migrations);
  return createServices(createRepositories(db), { clock: systemClock, ids: uuidIds });
}
