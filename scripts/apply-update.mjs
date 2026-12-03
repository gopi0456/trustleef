// One command after unzipping an update:  dev node scripts/apply-update.mjs
// Copies libraries into www/vendor, patches android/ (icon, splash, manifest) and runs "cap sync android".
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => {
  console.log(`\n▶ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.error(`✗ failed: ${cmd} ${args.join(' ')}`); process.exit(r.status || 1); }
};

run(process.execPath, ['scripts/copy-vendor.mjs']);
if (!existsSync(join(root, 'android'))) run(join(root, 'node_modules/.bin/cap'), ['add', 'android']);
run(process.execPath, ['scripts/patch-android.mjs']);
run(join(root, 'node_modules/.bin/cap'), ['sync', 'android']);
// Prove the new screens really reached the Android project (the APK is built from android/.../public).
const ver = (f) => { try { return (readFileSync(f, 'utf8').match(/BUILD = '([^']+)'/) || [])[1] || '?'; } catch { return 'missing'; } };
const src = ver(join(root, 'www/js/version.js'));
const apk = ver(join(root, 'android/app/src/main/assets/public/js/version.js'));
console.log(`\n  project folder : ${root}`);
console.log(`  www build      : ${src}`);
console.log(`  android build  : ${apk}`);
if (src !== apk) { console.error('✗ android/ still has the old files — run this script again from the project folder.'); process.exit(1); }
console.log('\n✓ Ready. Now build: dev cap-build  — then uninstall the old app before installing the new APK.');
