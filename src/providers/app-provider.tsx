// Composition root: opens the database, runs migrations, and builds services.
// The only place that wires concrete repositories to services.
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { StartupError } from '@/components/startup-error';
import migrations from '@/drizzle/migrations';
import { type AppDb, openDb } from '@/repositories/db/client';
import { createServices } from '@/services';
import { systemClock } from '@/services/clock';

import { uuidIds } from './ids';
import { createRepositories } from './repositories';

import { ServicesContext } from './services-context';

type Props = { children: ReactNode };

export function AppProvider({ children }: Props) {
  const [db, setDb] = useState<AppDb | null>(null);
  const [openError, setOpenError] = useState<Error | null>(null);

  useEffect(() => {
    openDb().then(setDb, setOpenError);
  }, []);

  if (openError) return <Startup error={openError} />;
  if (!db) return null; // Splash screen stays up.
  return <MigratedApp db={db}>{children}</MigratedApp>;
}

function MigratedApp({ db, children }: Props & { db: AppDb }) {
  const { success, error } = useMigrations(db, migrations);
  // Identity must stay stable: hooks list services as effect dependencies.
  const services = useMemo(
    () => createServices(createRepositories(db), { clock: systemClock, ids: uuidIds }),
    [db],
  );

  if (error) return <Startup error={error} />;
  if (!success) return null;
  return (
    <ServicesContext value={services}>
      <HideSplash />
      {children}
    </ServicesContext>
  );
}

function Startup({ error }: { error: Error }) {
  return (
    <>
      <HideSplash />
      <StartupError message={error.message} />
    </>
  );
}

function HideSplash() {
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);
  return null;
}
