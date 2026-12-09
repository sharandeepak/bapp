// Quick add: a static app-icon shortcut "Add payment" (long-press the bapp icon). It opens
// `bapp://quick-add`, the same deep link as the Quick Settings tile (QuickAddTileService.kt), so
// the router and its onboarding guard decide what shows. `android/` is generated, so this plugin
// writes the shortcut XML, its icon and label, and the main activity's meta-data on prebuild.
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod, withStringsXml } = require('expo/config-plugins');

const SHORTCUTS = 'bapp_shortcuts';
const ICON = 'bapp_shortcut_quick_add';
const LABEL = 'bapp_quick_add_label';
const URL = 'bapp://quick-add';

// Launcher shortcut icons sit on the launcher's own surface, so the icon brings its own circle:
// ink (#1B1B1D, src/theme/colors.ts) with a white plus.
const iconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="48dp"
  android:height="48dp"
  android:viewportWidth="48"
  android:viewportHeight="48">
  <path android:fillColor="#FF1B1B1D" android:pathData="M24,0a24,24 0,1 1,0 48a24,24 0,1 1,0 -48z" />
  <path android:fillColor="#FFFFFFFF" android:pathData="M22.5,14h3v8.5h8.5v3h-8.5v8.5h-3v-8.5h-8.5v-3h8.5z" />
</vector>
`;

function shortcutsXml(pkg) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="quick_add"
    android:enabled="true"
    android:icon="@drawable/${ICON}"
    android:shortcutShortLabel="@string/${LABEL}"
    android:shortcutLongLabel="@string/${LABEL}">
    <intent
      android:action="android.intent.action.VIEW"
      android:data="${URL}"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity" />
  </shortcut>
</shortcuts>
`;
}

function withShortcutFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const pkg = mod.android?.package;
      if (!pkg) throw new Error('with-quick-add-shortcut: set expo.android.package in app.json.');
      const res = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
      fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
      fs.writeFileSync(path.join(res, 'xml', `${SHORTCUTS}.xml`), shortcutsXml(pkg));
      fs.writeFileSync(path.join(res, 'drawable', `${ICON}.xml`), iconXml);
      return mod;
    },
  ]);
}

function withShortcutLabel(config) {
  return withStringsXml(config, (mod) => {
    mod.modResults = AndroidConfig.Strings.setStringItem([{ $: { name: LABEL, translatable: 'false' }, _: 'Add payment' }], mod.modResults);
    return mod;
  });
}

function withShortcutMetaData(config) {
  return withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    const meta = (activity['meta-data'] ?? []).filter((m) => m.$['android:name'] !== 'android.app.shortcuts');
    meta.push({ $: { 'android:name': 'android.app.shortcuts', 'android:resource': `@xml/${SHORTCUTS}` } });
    activity['meta-data'] = meta;
    return mod;
  });
}

function withQuickAddShortcut(config) {
  return withShortcutMetaData(withShortcutLabel(withShortcutFiles(config)));
}

module.exports = withQuickAddShortcut;
