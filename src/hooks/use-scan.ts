import { useEffect, useRef, useState } from 'react';

import { QR_ERROR_MESSAGES, type ScanResult } from '@/services/payment-service';
import type { PermissionState } from '@/types/device';
import type { ParsedQr, QrParseError } from '@/types/payments';

import { useHaptics } from './use-haptics';
import { useServices } from './use-services';

export type ScanError = QrParseError | 'no_qr' | 'clipboard_empty' | 'failed';

export type ScanState =
  /** Waiting for the camera, a paste or a gallery pick. */
  | { status: 'idle' }
  | { status: 'loading' }
  /** A valid UPI QR. Navigate to Pay with `qr.raw`. */
  | { status: 'ready'; qr: ParsedQr }
  | { status: 'error'; error: ScanError; message: string };

export type CameraPermissionState = { status: 'loading' } | { status: 'ready'; value: PermissionState } | { status: 'error'; error: Error };

const OTHER_MESSAGES: Record<Exclude<ScanError, QrParseError | 'failed'>, string> = {
  no_qr: 'No QR found in this photo',
  clipboard_empty: 'Copy a UPI link first',
};

/**
 * SPEC.md section 4 step 2: the Scan screen's three sources (camera, gallery, paste) and the camera
 * permission. PR9 renders `CameraView` and passes each barcode string to `onScanned`.
 * Haptics (section 9): QR detected is medium impact, an invalid QR is an error notification.
 */
export function useScan() {
  const { payments } = useServices();
  const haptics = useHaptics();
  const [state, setState] = useState<ScanState>({ status: 'idle' });
  const [permission, setPermission] = useState<CameraPermissionState>({ status: 'loading' });
  // The camera reports the same code on every frame: handle each string once until `reset`.
  const lastScanned = useRef<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    payments
      .cameraPermission()
      .then((value) => active && setPermission({ status: 'ready', value }))
      .catch((error: Error) => active && setPermission({ status: 'error', error }));
    return () => {
      active = false;
    };
  }, [payments]);

  const show = (result: ScanResult) => {
    switch (result.status) {
      case 'parsed':
        setState({ status: 'ready', qr: result.qr });
        void haptics.impact('medium');
        return;
      case 'invalid':
        setState({ status: 'error', error: result.error, message: QR_ERROR_MESSAGES[result.error] });
        void haptics.notify('error');
        return;
      case 'no-qr':
        setState({ status: 'error', error: 'no_qr', message: OTHER_MESSAGES.no_qr });
        void haptics.notify('error');
        return;
      case 'empty':
        setState({ status: 'error', error: 'clipboard_empty', message: OTHER_MESSAGES.clipboard_empty });
        return;
      case 'cancelled':
        setState({ status: 'idle' });
        return;
    }
  };

  const run = async (read: () => Promise<ScanResult>) => {
    if (busy.current) return;
    busy.current = true;
    setState({ status: 'loading' });
    try {
      show(await read());
    } catch (error) {
      setState({ status: 'error', error: 'failed', message: (error as Error).message });
      void haptics.notify('error');
    } finally {
      busy.current = false;
    }
  };

  /** "Paste UPI link". */
  const paste = () => run(() => payments.pasteFromClipboard());

  /** "Pick from gallery": opens the photo picker and decodes the first QR in the picked image. */
  const pickFromGallery = () => run(() => payments.scanImage());

  /** `CameraView` `onBarcodeScanned`. Ignored while a result is showing or the same string repeats. */
  const onScanned = (data: string) => {
    if (busy.current || state.status === 'ready' || data === lastScanned.current) return;
    lastScanned.current = data;
    show(payments.scanText(data));
  };

  /** Back to scanning, for "Scan again" after an error or when returning from Pay. */
  const reset = () => {
    lastScanned.current = null;
    setState({ status: 'idle' });
  };

  const requestPermission = async () => {
    try {
      setPermission({ status: 'ready', value: await payments.requestCameraPermission() });
    } catch (error) {
      setPermission({ status: 'error', error: error as Error });
    }
  };

  return { state, permission, requestPermission, paste, pickFromGallery, onScanned, reset };
}
