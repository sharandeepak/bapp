// Scan (SPEC.md section 4 step 2; design keys `scan`, `scan-detected`, `scan-invalid`,
// `scan-denied`). A dark camera view with breathing viewfinder corners that snap in on a
// UPI QR, then Pay opens with the scanned string. Gallery and paste work without the camera.
// The switch button flips between the back and front camera and the app remembers the choice.
// It sits bottom right, just above the source card, where a right thumb reaches it. The torch
// shows only for the back camera, which is the one with a flash.
import { CameraView } from 'expo-camera';
import { router, useNavigation } from 'expo-router';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Linking, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryPill } from '@/components/button';
import { fixedWhite } from '@/components/format';
import { CheckIcon, CloseIcon } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { TextPillInput } from '@/components/text-pill-input';
import { Toast, type ToastMessage } from '@/components/toast';
import { useScan, useScanCamera } from '@/hooks/use-scan';
import { fontFamily, motion, tint, useTheme } from '@/theme';

import { CameraIcon, ImageIcon, LinkIcon, SwitchCameraIcon, TorchIcon } from './icons';

const VIEWFINDER = 270;
/** Detected: the corners close in by this much on each side, as the design's 50 px inset. */
const SNAP_INSET = 50;
const CORNER = 46;
const CORNER_WIDTH = 4;
/** Time for the snap to land before Pay opens. */
const SNAP_MS = motion.duration.emphasis;
/** Drag down past this to close. */
const CLOSE_DRAG = 120;
const GLASS = 0.16;
/** Detected corners scale to the snapped square. */
const SNAPPED = (VIEWFINDER - SNAP_INSET * 2) / VIEWFINDER;

export function Scan() {
  const { colors, type, spacing, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const { state, permission, requestPermission, paste, pickFromGallery, onScanned, reset } = useScan();
  const [torch, setTorch] = useState(false);
  const camera = useScanCamera();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [linkInputOpen, setLinkInputOpen] = useState(false);
  const [link, setLink] = useState('');
  const [lastState, setLastState] = useState(state);
  const [errorCount, setErrorCount] = useState(0);
  const [source, setSource] = useState<'camera' | 'paste' | 'gallery' | 'link'>('camera');

  // Each new error result shows once: as a toast, or as the link input on web when the clipboard is empty.
  if (state !== lastState) {
    setLastState(state);
    if (state.status === 'error') {
      const pasteFailed = source === 'paste' && (state.error === 'clipboard_empty' || state.error === 'failed');
      if (pasteFailed && Platform.OS === 'web') setLinkInputOpen(true);
      else {
        setErrorCount(errorCount + 1);
        setToast({ id: errorCount + 1, text: state.message, kind: 'error' });
      }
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

  const onPaste = () => {
    setSource('paste');
    void paste();
  };
  const onGallery = () => {
    setSource('gallery');
    void pickFromGallery();
  };
  const onCamera = (data: string) => {
    setSource('camera');
    onScanned(data);
  };
  const submitLink = () => {
    setSource('link');
    // A typed link is a fresh attempt, even when it repeats the last one.
    reset();
    onScanned(link.trim());
  };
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
            onBarcodeScanned={detected ? undefined : (result) => onCamera(result.data)}
          />
        ) : null}

        <View style={[styles.header, { top: insets.top + 12, left: spacing.gutter, right: spacing.gutter }]}>
          <GlassButton label="Close" onPress={closeScan} background={glass}>
            <CloseIcon color={white} size={22} />
          </GlassButton>
          <Text accessibilityRole="header" style={[type.screenTitle, { color: white }]}>
            Scan & pay
          </Text>
          {cameraOn && backCamera ? (
            <GlassButton label={torch ? 'Turn torch off' : 'Turn torch on'} selected={torch} onPress={() => setTorch((on) => !on)} background={torch ? white : glass}>
              <TorchIcon color={torch ? colors.summary : white} size={22} />
            </GlassButton>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        {cameraOff ? (
          <View testID="scan-camera-off" style={[styles.deniedCard, { top: insets.top + 112, left: spacing.gutter, right: spacing.gutter, backgroundColor: colors.card, borderRadius: radii.hero }]}>
            <View style={[styles.deniedIcon, { backgroundColor: colors.cardAlt }]}>
              <CameraIcon color={colors.text} size={24} />
            </View>
            <Text style={[type.cardTitle, { color: colors.text }]}>Camera is off</Text>
            <Text style={[type.body, styles.centre, { color: colors.textMuted }]}>
              Wallets needs the camera to scan shop QR codes. You can still pick a QR from your gallery.
            </Text>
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
                  <Text style={[type.label, { fontFamily: fontFamily.medium, color: white }]} numberOfLines={1}>
                    {state.qr.payeeName ? `${state.qr.payeeName} · ${state.qr.payeeUpiId}` : state.qr.payeeUpiId}
                  </Text>
                </View>
              ) : cameraOn ? (
                <Text style={[type.body, styles.centre, { color: tint(white, 0.85) }]}>Point at the shop&apos;s UPI QR</Text>
              ) : null}
            </View>
          </View>
        )}

        <View style={[styles.bottomArea, { bottom: insets.bottom + 34, left: spacing.gutter, right: spacing.gutter }]}>
          {cameraOn && camera.facing !== null ? (
            <View style={styles.switchRow}>
              <GlassButton label={backCamera ? 'Use front camera' : 'Use back camera'} onPress={switchCamera} background={glass} testID="scan-switch-camera">
                <SwitchCameraIcon color={white} size={22} />
              </GlassButton>
            </View>
          ) : null}
          <View style={[styles.bottom, { backgroundColor: colors.card, borderRadius: radii.hero }]}>
            {linkInputOpen ? (
              <View style={styles.linkForm}>
                <TextPillInput
                  value={link}
                  onChangeText={setLink}
                  placeholder="upi://pay?pa=..."
                  accessibilityLabel="UPI link"
                  testID="scan-link-input"
                />
                <PrimaryPill label="Open link" onPress={submitLink} disabled={link.trim() === '' || state.status === 'loading'} testID="scan-link-submit" />
              </View>
            ) : null}
            <View style={styles.sources}>
              <SourcePill label="Pick from gallery" onPress={onGallery} icon="image" testID="scan-gallery" />
              <SourcePill label="Paste UPI link" onPress={onPaste} icon="link" testID="scan-paste" />
            </View>
          </View>
        </View>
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

/** "Pick from gallery" and "Paste UPI link": 52 pills on cardAlt with a leading icon. */
function SourcePill({ label, onPress, icon, testID }: { label: string; onPress: () => void; icon: 'image' | 'link'; testID: string }) {
  const { colors, type, radii } = useTheme();
  const Icon = icon === 'image' ? ImageIcon : LinkIcon;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      containerStyle={styles.grow}
      style={[styles.source, { backgroundColor: colors.cardAlt, borderRadius: radii.pill }]}
    >
      <Icon color={colors.text} size={18} />
      <Text style={[type.label, styles.sourceLabel, { fontFamily: fontFamily.medium, color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </Text>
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
    <View style={styles.finder} accessible accessibilityLabel={detected ? 'UPI QR found' : 'Viewfinder'}>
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
  headerSpacer: { width: 48, height: 48 },
  glass: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  finderArea: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 28 },
  finder: { width: VIEWFINDER, height: VIEWFINDER },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: 'transparent' },
  tl: { top: 0, left: 0, borderTopWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderTopLeftRadius: 28 },
  tr: { top: 0, right: 0, borderTopWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderTopRightRadius: 28 },
  bl: { bottom: 0, left: 0, borderBottomWidth: CORNER_WIDTH, borderLeftWidth: CORNER_WIDTH, borderBottomLeftRadius: 28 },
  br: { bottom: 0, right: 0, borderBottomWidth: CORNER_WIDTH, borderRightWidth: CORNER_WIDTH, borderBottomRightRadius: 28 },
  hint: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 20 },
  detected: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 18, maxWidth: '100%' },
  detectedIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  deniedCard: { position: 'absolute', alignItems: 'center', gap: 8, paddingTop: 28, paddingHorizontal: 24, paddingBottom: 24 },
  deniedIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  allow: { alignSelf: 'stretch', marginTop: 12 },
  // The switch button rides 12 above the source card, so it moves up when the link input opens.
  // `box-none` lets touches in the empty row and gap reach the views below.
  bottomArea: { position: 'absolute', gap: 12, pointerEvents: 'box-none' },
  switchRow: { alignItems: 'flex-end', pointerEvents: 'box-none' },
  bottom: { padding: 12, gap: 12 },
  linkForm: { gap: 8 },
  sources: { flexDirection: 'row', gap: 8 },
  source: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
  sourceLabel: { flexShrink: 1 },
});
