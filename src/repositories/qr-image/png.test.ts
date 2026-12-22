/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { crc32, inflateSync } from 'node:zlib';
// zxing-wasm ships with expo-camera (through barcode-detector). It is the decoder expo-camera uses on web.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

import { qrPng, toBase64 } from './png';

beforeAll(async () => {
  // Hand the decoder its wasm directly: jest-expo's fetch polyfill breaks wasm streaming.
  const wasmBinary = new Uint8Array(readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))).buffer;
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
});

/** Reads the 1-bit grayscale PNG that `qrPng` writes into RGBA. Throws on a bad signature, CRC or header. */
function readPng(bytes: Uint8Array): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  const buf = Buffer.from(bytes);
  if (!buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error('bad signature');
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  for (let o = 8; o < buf.length; ) {
    const length = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + length);
    if (crc32(buf.subarray(o + 4, o + 8 + length)) !== buf.readUInt32BE(o + 8 + length)) throw new Error(`bad CRC in ${type}`);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 1 || data[9] !== 0) throw new Error('expected 1-bit grayscale');
    }
    if (type === 'IDAT') idat.push(data);
    o += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rowBytes = Math.ceil(width / 8);
  if (raw.length !== (rowBytes + 1) * height) throw new Error('bad pixel data length');
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const white = (raw[y * (rowBytes + 1) + 1 + (x >> 3)] >> (7 - (x & 7))) & 1;
      rgba.fill(white ? 255 : 0, (y * width + x) * 4, (y * width + x) * 4 + 3);
      rgba[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { data: rgba, width, height };
}

async function decodePng(bytes: Uint8Array): Promise<{ texts: string[]; width: number; height: number }> {
  const image = readPng(bytes);
  const results = await readBarcodes({ ...image, colorSpace: 'srgb' } as ImageData, { formats: ['QRCode'] });
  return { texts: results.map((r) => r.text), width: image.width, height: image.height };
}

const LONG = `upi://pay?pa=merchant.with.a.long.id@okhdfcbank&pn=${'A'.repeat(300)}&am=1.00&cu=INR`;

// SPEC.md section 4 and 6: the QR drawn for a UPI app holds the given string byte for byte
describe('qrPng', () => {
  it.each<{ case: string; raw: string }>([
    { case: 'plain UPI link', raw: 'upi://pay?pa=tea@okaxis&pn=Tea%20Stall' },
    { case: 'signed QR keeps escapes and padding', raw: 'upi://pay?pa=shop@ybl&pn=Big%20Shop&mc=5411&tr=TR123&am=250.00&cu=INR&sign=AbC%2B%2F%3D%3D' },
    { case: 'upper-case scheme is not normalised', raw: 'UPI://PAY?PA=TEA@OKAXIS' },
    { case: 'raw UTF-8 text', raw: 'upi://pay?pa=tea@okaxis&pn=चाय वाला' },
    { case: 'trailing space is kept', raw: 'upi://pay?pa=tea@okaxis ' },
    { case: 'long payload needs a large version', raw: LONG },
  ])('$case', async ({ raw }) => {
    const { texts, width, height } = await decodePng(qrPng(raw));
    expect(texts).toEqual([raw]);
    expect(width).toBe(height);
  });
});

// RFC 4648 section 10 test vectors
describe('toBase64', () => {
  it.each<{ case: string; text: string; expected: string }>([
    { case: 'empty', text: '', expected: '' },
    { case: 'one byte pads twice', text: 'f', expected: 'Zg==' },
    { case: 'two bytes pad once', text: 'fo', expected: 'Zm8=' },
    { case: 'three bytes', text: 'foo', expected: 'Zm9v' },
    { case: 'six bytes', text: 'foobar', expected: 'Zm9vYmFy' },
  ])('$case', ({ text, expected }) => {
    expect(toBase64(new TextEncoder().encode(text))).toBe(expected);
  });

  it('matches Node for binary bytes', () => {
    const bytes = qrPng('upi://pay?pa=tea@okaxis');
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});
