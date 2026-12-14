// Ticket 17, faster email detection (.scratch/bank-email/spec.md, fetch triggers; SPEC.md section 5,
// bank email). With "Faster email detection" on and a mailbox connected, bapp's notification
// listener also watches the Gmail app. It reads only a notification's sender name, matches it
// against the supported banks' names, and asks mail sync for a fetch. It never parses, stores or
// logs the notification's text; the only thing it keeps is the time it asked.
// The match itself is `senderMatches` in src/lib/sender-match.ts.
import { senderKey } from '@/lib/sender-match';
import type { PermissionState } from '@/types/device';
import type { BankProfile } from '@/types/mail';

import { BANK_PROFILES } from './bank-profiles';
import type { Repositories, ServiceDeps } from './index';
import type { SettingsService } from './settings-service';

/** The sender names the listener matches: each supported bank's `senderNames`, else its name, as keys, once each. */
export function gmailSenderNames(profiles: readonly BankProfile[]): string[] {
  const keys = profiles.flatMap((p) => (p.senderNames ?? [p.name]).map(senderKey)).filter((key) => key.length > 0);
  return [...new Set(keys)];
}

/** What the listener needs from bapp: the payment notifications repository, and the mailboxes. */
type TriggerRepos = Pick<Repositories, 'paymentNotifications' | 'mail'>;

/** The listener watches Gmail only with the setting on and at least one mailbox bapp can fetch. */
async function watching(repos: TriggerRepos, settings: SettingsService): Promise<boolean> {
  const [on, mailboxes] = await Promise.all([settings.get('emailFaster'), repos.mail.listMailboxes()]);
  return on && mailboxes.some((m) => m.state === 'connected');
}

/**
 * Tells the listener whether to watch the Gmail app and the supported banks' sender names. Sent on
 * every return to bapp, so a config lost on an update or a profile added by an update reaches it soon.
 */
export async function configureGmailTrigger(repos: TriggerRepos, settings: SettingsService): Promise<void> {
  await repos.paymentNotifications.configureGmail({ enabled: await watching(repos, settings), senderNames: gmailSenderNames(BANK_PROFILES) });
}

/** Settings > Payment detection and onboarding: the optional "Faster email detection" step. */
export type FasterEmailView = {
  /** Shown while a mailbox is connected, on the Android build that has the notification listener. */
  show: boolean;
  on: boolean;
  /** On, but Notification access is off, so the listener never sees Gmail's notifications. */
  needsAccess: boolean;
  status: string;
};

export function fasterEmailView(on: boolean, access: PermissionState, connected: boolean): FasterEmailView {
  const needsAccess = on && access === 'undetermined';
  const status = !on ? 'Off' : needsAccess ? 'Needs Notification access, so bapp can see the sender of a Gmail notification.' : 'On. bapp checks within seconds of a Gmail notification from your bank.';
  return { show: connected && access !== 'unavailable', on, needsAccess, status };
}

/** "Faster email detection" on or off, and what the step shows. */
export class FasterEmailService {
  constructor(
    private readonly repos: TriggerRepos,
    private readonly deps: Pick<ServiceDeps, 'settings'>,
  ) {}

  async view(): Promise<FasterEmailView> {
    const { settings } = this.deps;
    const [on, access, mailboxes] = await Promise.all([settings.get('emailFaster'), this.repos.paymentNotifications.access(), this.repos.mail.listMailboxes()]);
    return fasterEmailView(on, access, mailboxes.some((m) => m.state === 'connected'));
  }

  /** Saves the setting, then tells the listener at once. */
  async setOn(on: boolean): Promise<void> {
    await this.deps.settings.set('emailFaster', on);
    await configureGmailTrigger(this.repos, this.deps.settings);
  }
}
