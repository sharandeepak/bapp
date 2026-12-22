// Static app-icon shortcuts (long-press the bapp icon): "Scan & pay" opens `bapp://scan` and
// "Add payment" opens `bapp://quick-add`, the same deep link as the Quick Settings tile
// (QuickAddTileService.kt), so the router and its onboarding guard decide what shows. Dragging one
// out of the menu makes it an icon of its own on the home screen. `android/` is generated, so this
// plugin writes the shortcut XML, the icons and labels, and the main activity's meta-data on prebuild.
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod, withStringsXml } = require('expo/config-plugins');

const SHORTCUTS = 'bapp_shortcuts';

// `glyph` is a white path on a 48 x 48 canvas. Launchers list the shortcuts in this order.
const ITEMS = [
  {
    id: 'scan',
    url: 'bapp://scan',
    icon: 'bapp_shortcut_scan',
    labelName: 'bapp_scan_label',
    label: 'Scan & pay',
    // Viewfinder corners around a scan line.
    glyph: 'M14,14h7v3h-4v4h-3z M27,14h7v7h-3v-4h-4z M14,27h3v4h4v3h-7z M31,27h3v7h-7v-3h4z M14,22.5h20v3h-20z',
  },
  {
    id: 'quick_add',
    url: 'bapp://quick-add',
    icon: 'bapp_shortcut_quick_add',
    labelName: 'bapp_quick_add_label',
    label: 'Add payment',
    // Plus.
    glyph: 'M22.5,14h3v8.5h8.5v3h-8.5v8.5h-3v-8.5h-8.5v-3h8.5z',
  },
];

// Launcher shortcut icons sit on the launcher's own surface, so each icon brings its own circle:
// ink (#1B1B1D, src/theme/colors.ts) with a white glyph.
const iconXml = (glyph) => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="48dp"
  android:height="48dp"
  android:viewportWidth="48"
  android:viewportHeight="48">
  <path android:fillColor="#FF1B1B1D" android:pathData="M24,0a24,24 0,1 1,0 48a24,24 0,1 1,0 -48z" />
  <path android:fillColor="#FFFFFFFF" android:pathData="${glyph}" />
</vector>
`;

const shortcutXml = (item, pkg) => `  <shortcut
    android:shortcutId="${item.id}"
    android:enabled="true"
    android:icon="@drawable/${item.icon}"
    android:shortcutShortLabel="@string/${item.labelName}"
    android:shortcutLongLabel="@string/${item.labelName}">
    <intent
      android:action="android.intent.action.VIEW"
      android:data="${item.url}"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity" />
  </shortcut>`;

const shortcutsXml = (pkg) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${ITEMS.map((item) => shortcutXml(item, pkg)).join('\n')}
</shortcuts>
`;

function withShortcutFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const pkg = mod.android?.package;
      if (!pkg) throw new Error('with-app-shortcuts: set expo.android.package in app.json.');
      const res = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
      fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
      fs.writeFileSync(path.join(res, 'xml', `${SHORTCUTS}.xml`), shortcutsXml(pkg));
      for (const item of ITEMS) fs.writeFileSync(path.join(res, 'drawable', `${item.icon}.xml`), iconXml(item.glyph));
      return mod;
    },
  ]);
}

function withShortcutLabels(config) {
  return withStringsXml(config, (mod) => {
    mod.modResults = AndroidConfig.Strings.setStringItem(
      ITEMS.map((item) => ({ $: { name: item.labelName, translatable: 'false' }, _: item.label })),
      mod.modResults,
    );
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

function withAppShortcuts(config) {
  return withShortcutMetaData(withShortcutLabels(withShortcutFiles(config)));
}

module.exports = withAppShortcuts;
