// Renders a QR string to PNG bytes in plain TypeScript, so native and web share one encoder and no
// view has to be mounted. The data goes in as one byte-mode segment of its UTF-8 bytes, so a
// scanner reads back the exact string (a signed UPI QR breaks if it is rebuilt).
import { create } from 'qrcode/lib/core/qrcode';

/** Pixels per QR module. */
const SCALE = 8;
/** Quiet zone in modules on each side (the QR spec asks for 4). */
const MARGIN = 4;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  out.set(body, 4);
  out.set(u32(crc32(body)), 8 + data.length);
  return out;
}

/** zlib stream of stored (uncompressed) deflate blocks. The 1-bit image is small, so no compression is needed. */
function zlibStored(data: Uint8Array): Uint8Array {
  const MAX = 0xffff;
  const blocks = Math.max(1, Math.ceil(data.length / MAX));
  const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (let i = 0; i < blocks; i++) {
    const part = data.subarray(i * MAX, Math.min(data.length, (i + 1) * MAX));
    out[o++] = i === blocks - 1 ? 1 : 0;
    out[o++] = part.length & 0xff;
    out[o++] = part.length >>> 8;
    out[o++] = ~part.length & 0xff;
    out[o++] = (~part.length >>> 8) & 0xff;
    out.set(part, o);
    o += part.length;
  }
  out.set(u32(adler32(data)), o);
  return out;
}

/** The QR module grid for `raw`: `true` is a dark module. */
export function qrModules(raw: string): boolean[][] {
  const bytes = new TextEncoder().encode(raw);
  const { modules } = create([{ data: bytes, mode: 'byte' }], { errorCorrectionLevel: 'M' });
  const rows: boolean[][] = [];
  for (let r = 0; r < modules.size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < modules.size; c++) row.push(modules.get(r, c) === 1 || modules.get(r, c) === true);
    rows.push(row);
  }
  return rows;
}

/** A black-on-white 1-bit grayscale PNG of the QR for `raw`, with a 4-module quiet zone. */
export function qrPng(raw: string): Uint8Array {
  const grid = qrModules(raw);
  const side = (grid.length + MARGIN * 2) * SCALE;
  const rowBytes = Math.ceil(side / 8);
  const pixels = new Uint8Array((rowBytes + 1) * side);
  for (let y = 0; y < side; y++) {
    const start = y * (rowBytes + 1);
    pixels[start] = 0; // filter: none
    const r = Math.floor(y / SCALE) - MARGIN;
    for (let x = 0; x < side; x++) {
      const c = Math.floor(x / SCALE) - MARGIN;
      const dark = r >= 0 && c >= 0 && r < grid.length && c < grid.length && grid[r][c];
      // In 1-bit grayscale, 1 is white.
      if (!dark) pixels[start + 1 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }

  const header = new Uint8Array([...u32(side), ...u32(side), 1, 0, 0, 0, 0]); // 1-bit grayscale
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [signature, chunk('IHDR', header), chunk('IDAT', zlibStored(pixels)), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    png.set(p, o);
    o += p.length;
  }
  return png;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard base64 with padding, for data URIs. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >>> 18) & 63] + B64[(n >>> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >>> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}
