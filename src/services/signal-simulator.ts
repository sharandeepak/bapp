// SPEC.md section 5, where it works: the web "Simulate bank SMS" and "Simulate UPI notification"
// dev panels (story 29). Each pushes a sample into a fake reader, then scans.
import { formatINR } from '@/lib/money';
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

export class SignalNotFoundError extends Error {
  constructor(readonly signalId: string) {
    super('That payment signal is not saved.');
    this.name = 'SignalNotFoundError';
  }
}

export class SignalSimulatorService {
  constructor(
    private readonly repos: Pick<Repositories, 'smsInbox' | 'paymentNotifications' | 'entries' | 'paymentSignals'>,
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
