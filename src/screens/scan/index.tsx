// Scan (SPEC.md section 4 step 2; design keys `scan`, `scan-detected`, `scan-invalid`,
// `scan-denied`). A dark camera view with breathing viewfinder corners that snap in on a
// UPI QR, then Pay opens with the scanned string. Gallery and a typed UPI ID or pasted UPI link
// work without the camera. The UPI field rides above the keyboard while it is open.
// The switch button flips between the back and front camera and the app remembers the choice.
// It sits bottom right, just above the source card, where a right thumb reaches it. The torch
// shows only for the back camera, which is the one with a flash.
import { CameraView } from 'expo-camera';
import { router, useNavigation } from 'expo-router';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Linking, PanResponder, Platform, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { fixedWhite } from '@/components/format';
import { CheckIcon, CloseIcon } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { TextPillInput } from '@/components/text-pill-input';
import { Toast, type ToastMessage } from '@/components/toast';
import { useScan, useScanCamera } from '@/hooks/use-scan';
import { fontFamily, motion, tint, useLayout, useTheme } from '@/theme';

import { ArrowRightIcon, CameraIcon, ImageIcon, SwitchCameraIcon, TorchIcon } from './icons';
import { useKeyboardLift } from './keyboard-lift';

/** Design side of the viewfinder. The live side is `useLayout().viewfinder`. */
const DESIGN_VIEWFINDER = 270;
/** Detected: the corners close in by this much on each side of the design square (50 px), scaled with the square. */
const DESIGN_SNAP_INSET = 50;
const CORNER = 46;
const CORNER_WIDTH = 4;
/** Time for the snap to land before Pay opens. */
const SNAP_MS = motion.duration.emphasis;
/** Drag down past this to close. */
const CLOSE_DRAG = 120;
const GLASS = 0.16;
/** Detected corners scale to the snapped square. */
const SNAPPED = (DESIGN_VIEWFINDER - DESIGN_SNAP_INSET * 2) / DESIGN_VIEWFINDER;

export function Scan() {
  const { colors, radii } = useTheme();
  const { columnInset } = useLayout();
  const insets = useSafeAreaInsets();
  const { state, permission, requestPermission, pickFromGallery, onScanned, submitLink, reset } = useScan();
  const [torch, setTorch] = useState(false);
  const camera = useScanCamera();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [link, setLink] = useState('');
  const [lastState, setLastState] = useState(state);
  const [errorCount, setErrorCount] = useState(0);

  // Each new error result shows once, as a toast.
  if (state !== lastState) {
    setLastState(state);
    if (state.status === 'error') {
      setErrorCount(errorCount + 1);
      setToast({ id: errorCount + 1, text: state.message, kind: 'error' });
    }
  }

  // A failed camera-switch save keeps the old camera and says so once.
  const [lastWrite, setLastWrite] = useState(camera.writeState);
  if (camera.writeState !== lastWrite) {
    setLastWrite(camera.writeState);
    if (camera.writeState.status === 'error') {
      setErrorCount(errorCount + 1);
      setToast({ id: errorCount + 1, text: "Couldn't switch the camera. Try again.", kind: 'error' });
    }
  }

  // Ask once when the camera has never been asked (SPEC.md section 10: first tap on Scan).
  const asked = useRef(false);
  const permissionValue = permission.status === 'ready' ? permission.value : null;
  useEffect(() => {
    if (permissionValue === 'undetermined' && !asked.current) {
      asked.current = true;
      void requestPermission();
    }
  }, [permissionValue, requestPermission]);

  // Detected: let the corners land, then open Pay with the scanned string byte for byte.
  const raw = state.status === 'ready' ? state.qr.raw : null;
  useEffect(() => {
    if (raw === null) return;
    const timer = setTimeout(() => router.push({ pathname: '/pay', params: { raw } }), SNAP_MS);
    return () => clearTimeout(timer);
  }, [raw]);

  // Back from Pay: scan again. Runs on each focus event, not on each new `reset` identity.
  const navigation = useNavigation();
  const onFocus = useEffectEvent(() => reset());
  useEffect(() => navigation.addListener('focus', () => onFocus()), [navigation]);

  const drag = useSwipeDownToClose();

  const cameraOn = permissionValue === 'granted';
  const backCamera = camera.facing === 'back';
  const cameraOff = permissionValue === 'denied' || permissionValue === 'unavailable' || permission.status === 'error';
  const detected = state.status === 'ready';
  const white = fixedWhite(colors);
  const glass = tint(white, GLASS);

  const canSubmitLink = link.trim() !== '' && state.status !== 'loading';
  const openLink = () => {
    if (canSubmitLink) submitLink(link);
  };
  // The bottom card rides above the keyboard while the link field has focus.
  const bottomOffset = insets.bottom + 34;
  const lift = useKeyboardLift(bottomOffset);
  const switchCamera = () => {
    // The front camera has no flash, so a lit torch goes off with the switch.
    setTorch(false);
    camera.toggle();
  };
  const allowCamera = () => {
    // A hard "denied" on a phone can only change in system settings.
    if (permissionValue === 'denied' && Platform.OS !== 'web') void Linking.openSettings();
    else void requestPermission();
  };

  return (
    <View testID="scan-screen" style={[styles.fill, { backgroundColor: colors.summary }]}>
      <Animated.View style={[styles.fill, drag.style]} {...drag.handlers}>
        {cameraOn && camera.facing !== null ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing={camera.facing}
            enableTorch={torch && backCamera}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={detected ? undefined : (result) => onScanned(result.data)}
          />
        ) : null}

        <View style={[styles.header, { top: insets.top + 12, left: columnInset, right: columnInset }]}>
          <GlassButton label="Close" onPress={closeScan} background={glass}>
            <CloseIcon color={white} size={22} />
          </GlassButton>
          <AppText variant="screenTitle" accessibilityRole="header" style={[styles.headerTitle, { color: white }]} numberOfLines={1}>
            Scan & pay
          </AppText>
          {cameraOn && backCamera ? (
            <GlassButton label={torch ? 'Turn torch off' : 'Turn torch on'} selected={torch} onPress={() => setTorch((on) => !on)} background={torch ? white : glass}>
              <TorchIcon color={torch ? colors.summary : white} size={22} />
            </GlassButton>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        {cameraOff ? (
          <View testID="scan-camera-off" style={[styles.deniedCard, { top: insets.top + 112, left: columnInset, right: columnInset, backgroundColor: colors.card, borderRadius: radii.hero }]}>
            <View style={[styles.deniedIcon, { backgroundColor: colors.cardAlt }]}>
              <CameraIcon color={colors.text} size={24} />
            </View>
            <AppText variant="cardTitle" style={{ color: colors.text }}>
              Camera is off
            </AppText>
            <AppText variant="body" style={[styles.centre, { color: colors.textMuted }]}>
              Wallets needs the camera to scan shop QR codes. You can still pick a QR from your gallery.
            </AppText>
            <PrimaryPill label="Allow camera" onPress={allowCamera} style={styles.allow} testID="scan-allow-camera" />
          </View>
        ) : (
          <View style={[styles.finderArea, { top: insets.top + 112 }]}>
            <Viewfinder detected={detected} />
            <View style={styles.hint}>
              {state.status === 'ready' ? (
                <View style={[styles.detected, { backgroundColor: glass, borderRadius: radii.pill }]}>
                  <View style={[styles.detectedIcon, { backgroundColor: colors.success }]}>
                    <CheckIcon color={white} size={18} />
                  </View>
                  <AppText variant="label" style={[styles.detectedLabel, { color: white }]} numberOfLines={1}>
                    {state.qr.payeeName ? `${state.qr.payeeName} · ${state.qr.payeeUpiId}` : state.qr.payeeUpiId}
                  </AppText>
                </View>
              ) : cameraOn ? (
                <AppText variant="body" style={[styles.centre, { color: tint(white, 0.85) }]}>
                  Point at the shop&apos;s UPI QR
                </AppText>
              ) : null}
            </View>
          </View>
        )}

        <Animated.View style={[styles.bottomArea, { bottom: bottomOffset, left: columnInset, right: columnInset }, lift]}>
          {cameraOn && camera.facing !== null ? (
            <View style={styles.switchRow}>
              <GlassButton label={backCamera ? 'Use front camera' : 'Use back camera'} onPress={switchCamera} background={glass} testID="scan-switch-camera">
                <SwitchCameraIcon color={white} size={22} />
              </GlassButton>
            </View>
          ) : null}
          <View style={[styles.bottom, { backgroundColor: colors.card, borderRadius: radii.hero }]}>
            <View style={styles.linkRow}>
              <View style={styles.grow}>
                <TextPillInput value={link} onChangeText={setLink} placeholder="UPI ID or link" accessibilityLabel="UPI ID or link" onSubmitEditing={openLink} testID="scan-link-input" />
              </View>
              <CirclePressable
                accessibilityRole="button"
                accessibilityLabel="Open UPI ID or link"
                aria-disabled={!canSubmitLink}
                disabled={!canSubmitLink}
                onPress={openLink}
                testID="scan-link-submit"
                style={[styles.submit, { backgroundColor: colors.ink, opacity: canSubmitLink ? 1 : 0.4 }]}
              >
                <ArrowRightIcon color={colors.onInk} size={22} />
              </CirclePressable>
            </View>
            <SourcePill label="Pick from gallery" onPress={() => void pickFromGallery()} testID="scan-gallery" />
          </View>
        </Animated.View>
      </Animated.View>
      <Toast toast={toast} onHide={() => setToast(null)} testID="scan-toast" />
    </View>
  );
}

/** Close, torch and switch camera: 48 circles of translucent white over the camera. */
function GlassButton({ label, onPress, background, selected, testID, children }: { label: string; onPress: () => void; background: string; selected?: boolean; testID?: string; children: ReactNode }) {
  return (
    <CirclePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      testID={testID}
      style={[styles.glass, { backgroundColor: background }]}
    >
      {children}
    </CirclePressable>
  );
}

/** "Pick from gallery": a 52 pill on cardAlt with a leading icon. */
function SourcePill({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  const { colors, radii } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={[styles.source, { backgroundColor: colors.cardAlt, borderRadius: radii.pill }]}
    >
      <ImageIcon color={colors.text} size={18} />
      <AppText variant="label" style={[styles.sourceLabel, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </AppText>
    </PressScale>
  );
}

/**
 * Four corners that breathe from 1 to 0.93 over 1.8 s while searching, then snap in on the
 * soft spring and turn success green on a QR. Reduce Motion keeps them still and swaps the
 * snap for the 160 ms fade.
 */
function Viewfinder({ detected }: { detected: boolean }) {
  const { colors, reduceMotion } = useTheme();
  const { viewfinder } = useLayout();
  const breathe = useSharedValue(1);
  const snap = useSharedValue(0);

  useEffect(() => {
    if (detected || reduceMotion) {
      cancelAnimation(breathe);
      breathe.set(withTiming(1, { duration: motion.duration.micro }));
      return;
    }
    const half = { duration: motion.duration.scanBreathe / 2, easing: motion.easing.standard };
    breathe.set(withRepeat(withSequence(withTiming(motion.scanBreatheScale, half), withTiming(1, half)), -1));
    return () => cancelAnimation(breathe);
  }, [detected, reduceMotion, breathe]);

  useEffect(() => {
    snap.set(reduceMotion ? withTiming(detected ? 1 : 0, motion.reducedFade) : withSpring(detected ? 1 : 0, motion.spring.snappy));
  }, [detected, reduceMotion, snap]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: breathe.get() * (1 - (1 - SNAPPED) * snap.get()) }] }));
  const color = detected ? colors.success : fixedWhite(colors);

  return (
    <View style={{ width: viewfinder, height: viewfinder }} accessible accessibilityLabel={detected ? 'UPI QR found' : 'Viewfinder'}>
      <Animated.View style={[StyleSheet.absoluteFill, style]}>
        <View style={[styles.corner, styles.tl, { borderColor: color }]} />
        <View style={[styles.corner, styles.tr, { borderColor: color }]} />
        <View style={[styles.corner, styles.bl, { borderColor: color }]} />
        <View style={[styles.corner, styles.br, { borderColor: color }]} />
      </Animated.View>
    </View>
  );
}

function closeScan() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * Swipe down to close (SPEC.md section 9). iOS gets this from the native stack's vertical
 * gesture; Android and web drag the screen here and close past `CLOSE_DRAG`.
 */
function useSwipeDownToClose() {
  const { reduceMotion } = useTheme();
  const y = useSharedValue(0);
  const enabled = Platform.OS !== 'ios';

  const settle = () => y.set(reduceMotion ? withTiming(0, motion.reducedFade) : withSpring(0, motion.spring.soft));
  // React Compiler keeps one responder per `enabled` and `reduceMotion`.
  const responder = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => enabled && g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 2,
    onPanResponderMove: (_, g) => y.set(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > CLOSE_DRAG || g.vy > 1) {
        closeScan();
        return;
      }
      settle();
    },
    onPanResponderTerminate: settle,
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return { style, handlers: enabled ? responder.panHandlers : {} };
}

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  grow: { flex: 1 },
  centre: { textAlign: 'center' },
  header: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { flexShrink: 1, textAlign: 'center' },
  headerSpacer: { width: 48, height: 48 },
  glass: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  finderArea: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 28 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: 'transparent' },
  tl: { top: 0, left: 0, borderTopWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderTopLeftRadius: 28 },
  tr: { top: 0, right: 0, borderTopWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderTopRightRadius: 28 },
  bl: { bottom: 0, left: 0, borderBottomWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderBottomLeftRadius: 28 },
  br: { bottom: 0, right: 0, borderBottomWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderBottomRightRadius: 28 },
  hint: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 20 },
  detectedLabel: { flexShrink: 1, fontFamily: fontFamily.medium },
  detected: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 18, maxWidth: '100%' },
  detectedIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  deniedCard: { position: 'absolute', alignItems: 'center', gap: 8, paddingTop: 28, paddingHorizontal: 24, paddingBottom: 24 },
  deniedIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  allow: { alignSelf: 'stretch', marginTop: 12 },
  // The switch button rides 12 above the source card.
  // `box-none` lets touches in the empty row and gap reach the views below.
  bottomArea: { position: 'absolute', gap: 12, pointerEvents: 'box-none' },
  switchRow: { alignItems: 'flex-end', pointerEvents: 'box-none' },
  bottom: { padding: 12, gap: 12 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  submit: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  source: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
  sourceLabel: { flexShrink: 1, fontFamily: fontFamily.medium },
});
