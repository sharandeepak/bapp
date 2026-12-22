// SPEC.md section 5, where it works: the web "Simulate bank SMS" and "Simulate UPI notification"
// dev panels (story 29), and "Simulate bank email" (.scratch/bank-email/spec.md story 66). The SMS and
// notification panels push a sample into a fake reader, then scan. The email panel only drops a sample
// into the fake mailbox: Refresh fetches it, as on a phone.
import { formatINR } from '@/lib/money';
import type { MailMessage } from '@/types/mail';
import type { InboxSms } from '@/types/payments';
import type { NotificationSample, NotificationSignal, UpiNotification } from '@/types/signals';

import type { Repositories, ServiceDeps } from './index';
import { maskDigits, notificationSignalId, parseUpiNotification } from './notification-parse';
import type { ScanResult, SmsService } from './sms-service';

export class PaymentNotPendingError extends Error {
  constructor(readonly entryId: string) {
    super('This payment is no longer waiting for a bank SMS.');
    this.name = 'PaymentNotPendingError';
  }
}

export class SmsSimulatorUnavailableError extends Error {
  constructor() {
    super('Simulating a bank SMS works only with the fake SMS reader (web and Expo Go).');
    this.name = 'SmsSimulatorUnavailableError';
  }
}

export class NotPaymentNotificationError extends Error {
  constructor() {
    super('This notification does not read as a successful UPI payment, so bapp would skip it.');
    this.name = 'NotPaymentNotificationError';
  }
}

export class EmailSimulatorUnavailableError extends Error {
  constructor() {
    super('Simulating a bank email needs the fake mailbox with a connected mailbox (web).');
    this.name = 'EmailSimulatorUnavailableError';
  }
}

export class SignalNotFoundError extends Error {
  constructor(readonly signalId: string) {
    super('That payment signal is not saved.');
    this.name = 'SignalNotFoundError';
  }
}

export class SignalSimulatorService {
  constructor(
    private readonly repos: Pick<Repositories, 'smsInbox' | 'paymentNotifications' | 'entries' | 'paymentSignals' | 'mail'>,
    private readonly deps: ServiceDeps,
    private readonly scanner: Pick<SmsService, 'scanAndMatch'>,
  ) {}

  /** True when the SMS reader is the fake one that accepts simulated messages. */
  canSimulate(): boolean {
    return typeof this.repos.smsInbox.simulate === 'function';
  }

  /** Pushes `sms` into the fake inbox and scans. Reads even when SMS is off, so the panel works on web. */
  simulate(sms: InboxSms): Promise<ScanResult> {
    const inbox = this.repos.smsInbox;
    if (!inbox.simulate) return Promise.reject(new SmsSimulatorUnavailableError());
    inbox.simulate(sms);
    return this.scanner.scanAndMatch(['sms']);
  }

  /** An HDFC-style debit SMS that matches the pending payment `entryId`, received now. */
  async sampleDebitSms(entryId: string): Promise<InboxSms> {
    const entry = await this.repos.entries.get(entryId);
    if (!entry || entry.kind !== 'debit' || entry.status !== 'pending') throw new PaymentNotPendingError(entryId);
    const id = `sim-${this.deps.ids.next()}`;
    const rupees = formatINR(entry.amount).replace('₹', '');
    const ref = sampleRef(id);
    const body = entry.merchantUpiId
      ? `Rs.${rupees} debited from a/c **1234 to VPA ${entry.merchantUpiId}(UPI Ref No ${ref}). Not you? Call 18002586161`
      : `Sent Rs.${rupees}\nFrom HDFC Bank A/C *1234\nTo ${entry.merchantName ?? 'MERCHANT'}\nRef ${ref}\nNot You? SMS BLOCK UPI to 7308080808`;
    return { id, sender: 'AX-HDFCBK', body, receivedAt: this.deps.clock.now() };
  }

  /** Simulates the bank SMS for a pending payment, then scans. */
  async simulatePayment(entryId: string): Promise<ScanResult> {
    return this.simulate(await this.sampleDebitSms(entryId));
  }

  /** True when the notification reader is the fake one that accepts simulated notifications. */
  canSimulateNotifications(): boolean {
    return typeof this.repos.paymentNotifications.simulate === 'function';
  }

  /**
   * Parses `notification` as the listener would, pushes it into the fake reader and scans. Reads
   * even when notifications are off, so the panel works on web. Throws `NotPaymentNotificationError`
   * for one the parser skips; with samples on, it is still saved as a sample.
   */
  async simulateNotification(notification: UpiNotification): Promise<ScanResult> {
    const reader = this.repos.paymentNotifications;
    if (!reader.simulate) throw new SmsSimulatorUnavailableError();
    const { app, title, body, postedAt } = notification;
    const parsed = parseUpiNotification(app, title, body, postedAt);
    const sample: NotificationSample | null = (await this.deps.settings.get('notificationSamples'))
      ? { app, postedAt, title: maskDigits(title), body: maskDigits(body), parsed: parsed !== null }
      : null;
    if (!parsed) {
      if (sample) reader.simulate(null, sample);
      throw new NotPaymentNotificationError();
    }
    const signal: NotificationSignal = { ...parsed, id: notificationSignalId(app, `sim-${this.deps.ids.next()}`), app, postedAt };
    reader.simulate(signal, sample);
    return this.scanner.scanAndMatch(['notification']);
  }

  /** A GPay-style payment notification, posted now: for the pending payment `entryId`, or ₹120 to Swiggy. */
  async sampleNotification(entryId: string | null): Promise<UpiNotification> {
    const app = (await this.deps.settings.get('preferredUpiApp')) ?? 'gpay';
    const postedAt = this.deps.clock.now();
    if (entryId === null) return { app, title: '₹120 paid to Swiggy', body: 'UPI transaction completed', postedAt };
    const entry = await this.repos.entries.get(entryId);
    if (!entry || entry.kind !== 'debit' || entry.status !== 'pending') throw new PaymentNotPendingError(entryId);
    const payee = entry.merchantName ?? entry.merchantUpiId ?? 'Merchant';
    return { app, title: `${formatINR(entry.amount)} paid to ${payee}`, body: 'UPI transaction completed', postedAt };
  }

  /** True when the mailbox is the fake one that accepts simulated emails. */
  canSimulateEmail(): boolean {
    return typeof this.repos.mail.deliver === 'function';
  }

  /**
   * Drops an HDFC UPI debit alert, sent now, into every connected fake mailbox (ticket 14: with two,
   * the same alert lands in both, and Refresh still makes one signal): for the pending
   * payment `entryId` (its amount, UPI ID and name; a masked VPA when it has no UPI ID), or ₹85 to
   * an unknown payee, which lands in To review. From account `account` (last four digits): another
   * one than XX4321 tries the new-account question. Tap Refresh to fetch it.
   */
  async simulateBankEmail(entryId: string | null, account = '4321'): Promise<MailMessage> {
    const { mail } = this.repos;
    const mailboxes = (await mail.listMailboxes()).filter((m) => m.state === 'connected');
    if (!mail.deliver || mailboxes.length === 0) throw new EmailSimulatorUnavailableError();
    let [amount, vpa, name] = [8500, 'ravi.k@okaxis', 'RAVI KUMAR'];
    if (entryId !== null) {
      const entry = await this.repos.entries.get(entryId);
      if (!entry || entry.kind !== 'debit' || entry.status !== 'pending') throw new PaymentNotPendingError(entryId);
      [amount, vpa, name] = [entry.amount, entry.merchantUpiId ?? 'xx******@okicici', (entry.merchantName ?? 'MERCHANT').toUpperCase()];
    }
    const id = `sim-${this.deps.ids.next()}`;
    const now = this.deps.clock.now();
    const rupees = formatINR(amount).replace('₹', '').replace(/,/g, '');
    const date = istDate(now);
    const message: MailMessage = {
      id,
      from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>',
      subject: '❗  You have done a UPI txn. Check details!',
      body: `Dear Customer,\n\nRs.${rupees} has been debited from account ${account} to VPA ${vpa} ${name} on ${date}. Your UPI transaction reference number is ${sampleRef(id)}.\n\nIf you did not authorize this transaction, please report it immediately by calling 18002586161.\n\nWarm Regards,\nHDFC Bank`,
      receivedAt: now,
      sentAt: now,
    };
    for (const mailbox of mailboxes) mail.deliver(mailbox.id, message);
    return message;
  }

  /**
   * Drops an HDFC alert, sent now, whose amount the parser cannot find into the first connected fake
   * mailbox: Refresh counts it as unreadable, for the Payment detection row and Share sample.
   */
  async simulateUnreadableBankEmail(): Promise<MailMessage> {
    const { mail } = this.repos;
    const mailbox = (await mail.listMailboxes()).find((m) => m.state === 'connected');
    if (!mail.deliver || !mailbox) throw new EmailSimulatorUnavailableError();
    const id = `sim-${this.deps.ids.next()}`;
    const now = this.deps.clock.now();
    const message: MailMessage = {
      id,
      from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>',
      subject: '❗  You have done a UPI txn. Check details!',
      body: `Dear Customer,\n\nYour account 4321 has been debited for a UPI txn on ${istDate(now)}. Reference ${sampleRef(id)}.\n\nIf you did not authorize this transaction, please report it immediately by calling 18002586161.\n\nWarm Regards,\nHDFC Bank`,
      receivedAt: now,
      sentAt: now,
    };
    mail.deliver(mailbox.id, message);
    return message;
  }

  /**
   * SPEC.md section 5, beta banks: drops a Canara Bank debit alert of ₹95 to swiggy@okaxis, sent now,
   * into the first connected fake mailbox. Swiggy is a Food brand, so from HDFC it would go to that
   * wallet; from a beta bank it waits in To review. Dev panel only.
   */
  async simulateBetaBankEmail(): Promise<MailMessage> {
    const { mail } = this.repos;
    const mailbox = (await mail.listMailboxes()).find((m) => m.state === 'connected');
    if (!mail.deliver || !mailbox) throw new EmailSimulatorUnavailableError();
    const id = `sim-${this.deps.ids.next()}`;
    const now = this.deps.clock.now();
    const message: MailMessage = {
      id,
      from: 'Canara Bank <alerts@canarabank.bank.in>',
      subject: 'Transaction alert',
      body: `Dear Customer,\n\nRs.95.00 has been debited from your A/c XX8765 on ${istDate(now)} for UPI payment to swiggy@okaxis. UPI Ref ${sampleRef(id)}.\n\nCanara Bank`,
      receivedAt: now,
      sentAt: now,
    };
    mail.deliver(mailbox.id, message);
    return message;
  }

  /**
   * Ticket 19: drops a UCO Bank debit alert, sent now, into the first connected fake mailbox.
   * UCO has no profile, so Refresh counts it from its sender for "Not supported yet". The day's
   * discovery has usually run already (bapp fetches at open), so this also makes the mailbox's next
   * fetch a discovery. Dev panel only.
   */
  async simulateUnsupportedBankEmail(): Promise<MailMessage> {
    const { mail } = this.repos;
    const mailbox = (await mail.listMailboxes()).find((m) => m.state === 'connected');
    if (!mail.deliver || !mailbox) throw new EmailSimulatorUnavailableError();
    const id = `sim-${this.deps.ids.next()}`;
    const now = this.deps.clock.now();
    const message: MailMessage = {
      id,
      from: 'UCO Bank <alerts@uco.bank.in>',
      subject: 'Transaction alert: your account has been debited',
      body: `Dear Customer,\n\nYour A/c XX1234 is debited for Rs.120.00 on ${istDate(now)} towards UPI Ref ${sampleRef(id)}.\n\nUCO Bank`,
      receivedAt: now,
      sentAt: now,
    };
    mail.deliver(mailbox.id, message);
    const state = await this.deps.settings.get('mailFetch');
    const current = state.mailboxes[mailbox.id];
    if (current?.discoveredAt !== undefined) {
      const { discoveredAt: _due, ...rest } = current;
      await this.deps.settings.set('mailFetch', { ...state, mailboxes: { ...state.mailboxes, [mailbox.id]: rest } });
    }
    return message;
  }

  /** The bank SMS for the payment a saved signal describes, received now, then a scan. */
  async simulateSmsFor(signalId: string): Promise<ScanResult> {
    const signal = await this.repos.paymentSignals.get(signalId);
    if (!signal) throw new SignalNotFoundError(signalId);
    const id = `sim-${this.deps.ids.next()}`;
    const rupees = formatINR(signal.amount).replace('₹', '');
    const body = `Sent Rs.${rupees}\nFrom HDFC Bank A/C *1234\nTo ${signal.payeeName ?? signal.payeeUpiId ?? 'MERCHANT'}\nRef ${sampleRef(id)}\nNot You? SMS BLOCK UPI to 7308080808`;
    return this.simulate({ id, sender: 'AX-HDFCBK', body, receivedAt: this.deps.clock.now() });
  }
}

/** "14-12-26": the date as HDFC prints it, in India time. */
function istDate(iso: string): string {
  const d = new Date(Date.parse(iso) + 330 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCFullYear() % 100)}`;
}

/** A 12-digit reference for a simulated SMS, stable for a given id. Dev panel only. */
function sampleRef(seed: string): string {
  let hash = 2166136261;
  let ref = '6';
  while (ref.length < 12) {
    for (const ch of seed + ref) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
    ref += String(hash % 10);
  }
  return ref;
}
