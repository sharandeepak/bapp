// Android 11+ package visibility (SPEC.md section 10): the app can only find and open the UPI
// apps it names here. Without this, opening GPay from Pay fails and the screen says "Open GPay
// yourself". The package names and schemes match src/repositories/upi-apps/apps.ts; change both.
const { withAndroidManifest } = require('expo/config-plugins');

const PACKAGES = [
  'com.google.android.apps.nbu.paisa.user', // GPay
  'com.phonepe.app', // PhonePe
  'net.one97.paytm', // Paytm
  'com.dreamplug.androidapp', // CRED
  'in.org.npci.upiapp', // BHIM
];

const SCHEMES = ['upi', 'tez', 'phonepe', 'paytmmp', 'credpay', 'bhim'];

function withUpiQueries(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const queries = { package: [], intent: [] };
    for (const name of PACKAGES) queries.package.push({ $: { 'android:name': name } });
    for (const scheme of SCHEMES) {
      queries.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        data: [{ $: { 'android:scheme': scheme } }],
      });
    }
    manifest.queries = [...(manifest.queries ?? []), queries];
    return mod;
  });
}

module.exports = withUpiQueries;
