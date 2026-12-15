// .scratch/bank-email/spec.md, mail access interface: one Gmail message (`format=full`) as the
// provider-neutral `MailMessage`, with the body as plain text. No Gmail type leaves this folder.
import type { MailMessage, MailSender } from '@/types/mail';

type Header = { name: string; value: string };
/** The parts of Gmail's `MessagePart` bapp reads. */
export type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: Header[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
};
/** The parts of Gmail's `Message` bapp reads. `internalDate` is when Gmail received it, in epoch milliseconds. */
export type GmailMessageJson = { id: string; internalDate?: string; payload?: GmailPart };

const header = (headers: Header[] | undefined, name: string) => headers?.find((h) => h.name.toLowerCase() === name)?.value ?? null;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

/** Gmail's base64url `body.data` as bytes. Padding and unknown characters are skipped. */
export function decodeBase64Url(data: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let count = 0;
  for (const c of data.replace(/\+/g, '-').replace(/\//g, '_')) {
    const v = B64_INDEX.get(c);
    if (v === undefined) continue;
    bits = (bits << 6) | v;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out.push((bits >> count) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** The smallest code point each sequence length may carry: anything less is an overlong form. */
const MIN_CODE_POINT = [0, 0x80, 0x800, 0x10000];

/**
 * UTF-8 bytes as text. A byte that does not start a valid sequence (overlong, a surrogate, past
 * U+10FFFF, or cut short) is read as Latin-1, so nothing is lost and nothing throws.
 */
function utf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const need = b >= 0xf0 && b <= 0xf4 ? 3 : b >= 0xe0 ? (b <= 0xef ? 2 : 0) : b >= 0xc2 && b <= 0xdf ? 1 : 0;
    if (b < 0x80 || need === 0) {
      out += String.fromCharCode(b);
      i += 1;
      continue;
    }
    let cp = b & (0xff >> (need + 2));
    let ok = true;
    for (let k = 1; k <= need; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
      cp = (cp << 6) | (c & 0x3f);
    }
    if (!ok || cp < MIN_CODE_POINT[need] || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += String.fromCharCode(b);
      i += 1;
      continue;
    }
    out += String.fromCodePoint(cp);
    i += need + 1;
  }
  return out;
}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

function partText(part: GmailPart): string {
  const data = part.body?.data;
  if (!data) return '';
  const bytes = decodeBase64Url(data);
  const charset = /charset="?([^";\s]+)/i.exec(header(part.headers, 'content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  return charset === 'utf-8' || charset === 'utf8' || charset === 'us-ascii' ? utf8(bytes) : latin1(bytes);
}

/** The first inline part of `mimeType`, depth first. Attachments (a file name or an attachment id) are skipped. */
function findPart(part: GmailPart, mimeType: string): GmailPart | null {
  if (part.parts && part.parts.length > 0) {
    for (const child of part.parts) {
      const found = findPart(child, mimeType);
      if (found) return found;
    }
    return null;
  }
  const inline = !part.filename && !part.body?.attachmentId;
  return inline && part.mimeType?.toLowerCase() === mimeType ? part : null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** HTML as plain text: blocks and line breaks become new lines, table cells sit side by side, tags and styles go. */
export function htmlToText(html: string): string {
  const text = html
    // Source line breaks are spaces in HTML; only tags break lines.
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|ul|ol|blockquote)\s*>/gi, (_m, tag: string) => (tag.toLowerCase() === 'p' ? '\n\n' : '\n'))
    .replace(/<\/(td|th)\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === '#') {
        const cp = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    });
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f\v ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** An RFC 2822 date (`Mon, 14 Dec 2026 10:31:58 +0530`) as ISO 8601 UTC, or null. No zone reads as UTC. */
export function parseMailDate(value: string): string | null {
  const m = /^\s*(?:[a-z]{3},\s*)?(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{2}:?\d{2}|gmt|ut|utc|z)?/i.exec(value);
  if (!m) return null;
  const [, d, mon, y, h, min, s, zone] = m;
  const month = MONTHS.indexOf(mon.toLowerCase());
  if (month < 0) return null;
  const day = Number(d);
  const local = Date.UTC(Number(y), month, day, Number(h), Number(min), Number(s ?? 0));
  // Date.UTC rolls an impossible day over (31 Feb is 3 March): refuse it.
  if (new Date(local).getUTCDate() !== day || Number(h) > 23 || Number(min) > 59 || Number(s ?? 0) > 60) return null;
  let offset = 0;
  if (zone && /^[+-]/.test(zone)) {
    // `+0530`, or `+05:30` from mailers that add a colon.
    const digits = zone.replace(':', '');
    if (Number(digits.slice(3, 5)) > 59) return null;
    offset = (zone[0] === '-' ? -1 : 1) * (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5))) * 60_000;
  }
  return new Date(local - offset).toISOString();
}

/** One Gmail message (`format=metadata`) as its sender address and received time. */
export function gmailSender(json: GmailMessageJson): MailSender {
  return { id: json.id, from: header(json.payload?.headers, 'from') ?? '', receivedAt: new Date(Number(json.internalDate ?? 0)).toISOString() };
}

/** One Gmail message as plain text. Prefers a non-blank text part, else the HTML part as text. */
export function gmailMessage(json: GmailMessageJson): MailMessage {
  const payload = json.payload ?? {};
  const plain = findPart(payload, 'text/plain');
  const plainText = plain ? partText(plain).trim() : '';
  const html = plainText === '' ? findPart(payload, 'text/html') : null;
  const date = header(payload.headers, 'date');
  return {
    id: json.id,
    from: header(payload.headers, 'from') ?? '',
    subject: header(payload.headers, 'subject') ?? '',
    body: plainText !== '' ? plainText : html ? htmlToText(partText(html)) : '',
    receivedAt: new Date(Number(json.internalDate ?? 0)).toISOString(),
    sentAt: date === null ? null : parseMailDate(date),
  };
}
