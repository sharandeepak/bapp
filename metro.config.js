const http = require('node:http');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Drizzle migrations are .sql files bundled as strings.
config.resolver.sourceExts.push('sql');
// expo-sqlite on web loads a .wasm build of SQLite.
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');

// expo-sqlite on web needs SharedArrayBuffer, so every dev-server response needs these
// headers. Expo CLI (SDK 58) sends index.html before Metro's `enhanceMiddleware` runs,
// so that hook cannot reach the page. Set them where every response passes instead.
// Dev server only. Production web hosting sets them through the expo-router plugin in app.json.
const ISOLATION_HEADERS = {
  'Cross-Origin-Embedder-Policy': 'credentialless',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
const writeHead = http.ServerResponse.prototype.writeHead;
http.ServerResponse.prototype.writeHead = function (...args) {
  if (!this.headersSent) {
    for (const [name, value] of Object.entries(ISOLATION_HEADERS)) this.setHeader(name, value);
  }
  return writeHead.apply(this, args);
};

module.exports = config;
