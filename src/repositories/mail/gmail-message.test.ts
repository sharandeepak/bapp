import type { MailMessage } from '@/types/mail';

import { decodeBase64Url, gmailMessage, htmlToText, parseMailDate, type GmailMessageJson, type GmailPart } from './gmail-message';

/** Base64url of UTF-8 text, as Gmail sends `body.data`. */
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const latin1 = (text: string) => Buffer.from(text, 'latin1').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const HEADERS = [
  { name: 'From', value: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>' },
  { name: 'Subject', value: '❗ You have done a UPI txn. Check details!' },
  { name: 'Date', value: 'Mon, 14 Dec 2026 10:31:58 +0530' },
];
const RECEIVED_MS = '1797226320000';
const RECEIVED = '2026-12-14T05:32:00.000Z';
const leaf = (mimeType: string, data: string, over: Partial<GmailPart> = {}): GmailPart => ({ mimeType, headers: [], body: { size: data.length, data }, ...over });
const multipart = (mimeType: string, parts: GmailPart[]): GmailPart => ({ mimeType, headers: [], body: { size: 0 }, parts });
const message = (payload: GmailPart, headers = HEADERS): GmailMessageJson => ({ id: 'm1', internalDate: RECEIVED_MS, payload: { ...payload, headers: [...headers, ...(payload.headers ?? [])] } });
const expected = (body: string, over: Partial<MailMessage> = {}): MailMessage => ({
  id: 'm1', from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: '❗ You have done a UPI txn. Check details!', body,
  receivedAt: RECEIVED, sentAt: '2026-12-14T05:01:58.000Z', ...over,
});

const SENTENCE = 'Rs.200.00 has been debited from account 4321 to VPA sharmatea@ybl on 14-12-26.';

// .scratch/bank-email/spec.md, mail access interface: reads one message and returns sender,
// subject, the time the provider received it, the sent-date header, and the body as plain text.
describe('gmailMessage', () => {
  it.each<{ case: string; json: GmailMessageJson; expected: MailMessage }>([
    { case: 'a plain text body', json: message(leaf('text/plain', b64(SENTENCE))), expected: expected(SENTENCE) },
    { case: 'an HTML-only body becomes text', json: message(leaf('text/html', b64(`<html><body><p>Dear Customer,</p><p>${SENTENCE}</p></body></html>`))), expected: expected(`Dear Customer,\n\n${SENTENCE}`) },
    {
      case: 'plain and HTML alternatives: the plain one',
      json: message(multipart('multipart/alternative', [leaf('text/plain', b64(SENTENCE)), leaf('text/html', b64('<p>html version</p>'))])),
      expected: expected(SENTENCE),
    },
    {
      case: 'a blank plain part: the HTML one',
      json: message(multipart('multipart/alternative', [leaf('text/plain', b64('  \n ')), leaf('text/html', b64(`<div>${SENTENCE}</div>`))])),
      expected: expected(SENTENCE),
    },
    {
      case: 'nested multipart with an attachment: the text, never the attachment',
      json: message(multipart('multipart/mixed', [
        multipart('multipart/alternative', [leaf('text/html', b64(`<td>${SENTENCE}</td>`))]),
        leaf('text/plain', b64('attached statement'), { filename: 'statement.txt', body: { size: 18, attachmentId: 'a1' } }),
      ])),
      expected: expected(SENTENCE),
    },
    {
      case: 'bytes that are not UTF-8 (a code point past U+10FFFF, an overlong form, a surrogate) read as Latin-1, without throwing',
      json: message(leaf('text/plain', Buffer.from([0x52, 0x73, 0xf4, 0x90, 0x80, 0x80, 0xc1, 0x81, 0xed, 0xa0, 0x80, 0x2e]).toString('base64url'))),
      expected: expected('Rs\u00f4\u0090\u0080\u0080\u00c1\u0081\u00ed\u00a0\u0080.'),
    },
    { case: 'the rupee sign and other UTF-8 survive', json: message(leaf('text/plain', b64('₹200.00 debited – thank you'))), expected: expected('₹200.00 debited – thank you') },
    {
      case: 'a Latin-1 part is read as Latin-1',
      json: message(leaf('text/plain', latin1('Montant débité'), { headers: [{ name: 'Content-Type', value: 'text/plain; charset="ISO-8859-1"' }] })),
      expected: expected('Montant débité'),
    },
    { case: 'no Date header: no sent time', json: message(leaf('text/plain', b64(SENTENCE)), HEADERS.slice(0, 2)), expected: expected(SENTENCE, { sentAt: null }) },
    {
      case: 'an unreadable Date header: no sent time',
      json: message(leaf('text/plain', b64(SENTENCE)), [...HEADERS.slice(0, 2), { name: 'Date', value: 'sometime soon' }]),
      expected: expected(SENTENCE, { sentAt: null }),
    },
    {
      case: 'header names in any case',
      json: message(leaf('text/plain', b64(SENTENCE)), [{ name: 'from', value: 'alerts@hdfcbank.net' }, { name: 'SUBJECT', value: 'UPI txn' }]),
      expected: expected(SENTENCE, { from: 'alerts@hdfcbank.net', subject: 'UPI txn', sentAt: null }),
    },
    { case: 'no body at all: empty text', json: message({ mimeType: 'text/plain', headers: [], body: { size: 0 } }), expected: expected('') },
    { case: 'no headers: empty sender and subject', json: { id: 'm1', internalDate: RECEIVED_MS, payload: leaf('text/plain', b64(SENTENCE)) }, expected: expected(SENTENCE, { from: '', subject: '', sentAt: null }) },
  ])('$case', ({ json, expected: want }) => {
    expect(gmailMessage(json)).toEqual(want);
  });
});

describe('htmlToText', () => {
  it.each<{ case: string; html: string; expected: string }>([
    { case: 'tags dropped, paragraphs kept', html: '<p>Dear <b>Customer</b>,</p><p>Rs.85 debited</p>', expected: 'Dear Customer,\n\nRs.85 debited' },
    { case: 'line breaks', html: 'one<br>two<br/>three<BR />four', expected: 'one\ntwo\nthree\nfour' },
    { case: 'table cells side by side, rows on lines', html: '<table><tr><td>Amount</td><td>Rs.85</td></tr><tr><td>To</td><td>RAVI</td></tr></table>', expected: 'Amount Rs.85\nTo RAVI' },
    { case: 'style, script, head and comments are dropped', html: '<head><title>t</title><style>p{color:red}</style></head><script>var a=1;</script><!-- note --><p>Rs.85</p>', expected: 'Rs.85' },
    { case: 'named and numeric entities', html: 'A&amp;B &lt;x&gt; &quot;q&quot; &#39;s&nbsp;space &#8377;85 &#x20B9;9 &rupee;', expected: 'A&B <x> "q" \'s space ₹85 ₹9 &rupee;' },
    { case: 'source line breaks are spaces, and runs of spaces collapse', html: '<div>  Rs.85\n\n   debited  </div>\n\n\n<div>end</div>', expected: 'Rs.85 debited\nend' },
    { case: 'blank lines collapse to one', html: '<p>a</p><p></p><p></p><p>b</p>', expected: 'a\n\nb' },
    { case: 'empty', html: '', expected: '' },
  ])('$case', ({ html, expected: want }) => {
    expect(htmlToText(html)).toBe(want);
  });
});

// RFC 2822 dates, as mail Date headers carry them. Parsed by hand: the phone's JS engine does not
// promise to read this format.
describe('parseMailDate', () => {
  it.each<{ case: string; value: string; expected: string | null }>([
    { case: 'India offset', value: 'Mon, 14 Dec 2026 10:31:58 +0530', expected: '2026-12-14T05:01:58.000Z' },
    { case: 'no weekday, one-digit day', value: '4 Dec 2026 10:31:58 +0530', expected: '2026-12-04T05:01:58.000Z' },
    { case: 'GMT with a comment', value: 'Mon, 14 Dec 2026 05:01:58 GMT (UTC)', expected: '2026-12-14T05:01:58.000Z' },
    { case: 'no seconds', value: 'Mon, 14 Dec 2026 10:31 +0530', expected: '2026-12-14T05:01:00.000Z' },
    { case: 'negative offset', value: 'Sun, 13 Dec 2026 19:01:58 -1000', expected: '2026-12-14T05:01:58.000Z' },
    { case: 'no zone: read as UTC', value: '14 Dec 2026 05:01:58', expected: '2026-12-14T05:01:58.000Z' },
    { case: 'an offset with a colon', value: 'Mon, 14 Dec 2026 10:31:58 +05:30', expected: '2026-12-14T05:01:58.000Z' },
    { case: 'an impossible day', value: '31 Feb 2026 10:00:00 +0530', expected: null },
    { case: 'an impossible minute', value: '14 Dec 2026 10:75:00 +0530', expected: null },
    { case: 'an impossible offset', value: '14 Dec 2026 10:31:58 +0575', expected: null },
    { case: 'hour 23 and minute 59: the last minute of the day', value: '14 Dec 2026 23:59:59 +0000', expected: '2026-12-14T23:59:59.000Z' },
    { case: 'hour 24', value: '14 Dec 2026 24:00:00 +0000', expected: null },
    { case: 'an unknown month', value: '14 Foo 2026 10:00:00 +0530', expected: null },
    { case: 'not a date', value: 'yesterday', expected: null },
  ])('$case', ({ value, expected: want }) => {
    expect(parseMailDate(value)).toBe(want);
  });
});

describe('decodeBase64Url', () => {
  it.each<{ case: string; data: string; expected: number[] }>([
    { case: 'no padding', data: 'aGk', expected: [104, 105] },
    { case: 'with padding', data: 'aGk=', expected: [104, 105] },
    { case: 'url-safe characters', data: '-_8', expected: [251, 255] },
    { case: 'empty', data: '', expected: [] },
  ])('$case', ({ data, expected: want }) => {
    expect([...decodeBase64Url(data)]).toEqual(want);
  });
});
