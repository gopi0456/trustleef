// Prepares the android/ project: http CRL downloads, storage permissions, CL launcher icon and splash screens.
// Safe to run any number of times.
import { readFileSync, writeFileSync, cpSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = join(root, 'android/app/src/main/AndroidManifest.xml');
const res = join(root, 'android/app/src/main/res');

if (!existsSync(manifest)) {
  console.error('✗ android/ not found. Run "dev npm run android:init" first (from the trustleaf folder).');
  process.exit(1);
}

let xml = readFileSync(manifest, 'utf8');
if (!xml.includes('usesCleartextTraffic')) xml = xml.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
for (const p of [
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
]) {
  const name = p.match(/name="([^"]+)"/)[1];
  if (!xml.includes(name)) xml = xml.replace('</manifest>', `    ${p}\n</manifest>`);
}
writeFileSync(manifest, xml);
console.log('✓ AndroidManifest.xml patched');

// Remove Capacitor's default vector foreground so it can't override the PNG icon.
for (const f of ['drawable-v24/ic_launcher_foreground.xml', 'drawable/ic_launcher_foreground.xml']) {
  const p = join(res, f);
  if (existsSync(p)) { rmSync(p); console.log(`✓ removed default ${f}`); }
}

const src = join(root, 'resources/android/res');
let count = 0;
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : count++; });
walk(src);
cpSync(src, res, { recursive: true, force: true });
console.log(`✓ CL icon and splash screens copied (${count} files)`);
