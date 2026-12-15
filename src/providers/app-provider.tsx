// Screens' side of the composition root: waits for the process's services (app-services.ts), shows
// the startup error when the database cannot open or migrate, and provides the services.
import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode, useEffect, useState } from 'react';

import { StartupError } from '@/components/startup-error';
import type { Services } from '@/services';

import { appServices } from './app-services';
import { ServicesContext } from './services-context';

type Props = { children: ReactNode };

export function AppProvider({ children }: Props) {
  // Identity stays stable: hooks list services as effect dependencies.
  const [services, setServices] = useState<Services | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    appServices().then(setServices, (failure: unknown) => setError(failure instanceof Error ? failure : new Error(String(failure))));
  }, []);

  if (error) return <Startup error={error} />;
  if (!services) return null; // Splash screen stays up.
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
