// Types for the part of `qrcode` (a dependency of react-native-qrcode-svg) that png.ts uses.
declare module 'qrcode/lib/core/qrcode' {
  export type QrSegment = { data: string | Uint8Array; mode: 'byte' | 'alphanumeric' | 'numeric' | 'kanji' };
  export type QrCode = {
    modules: { size: number; get(row: number, col: number): number | boolean };
    version: number;
  };
  export function create(data: string | QrSegment[], options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'; version?: number }): QrCode;
}
