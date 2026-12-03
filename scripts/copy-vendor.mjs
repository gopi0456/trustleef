// Copies browser builds of third-party libraries into www/vendor (no bundler needed).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => join(root, 'node_modules', p);
const out = (p) => join(root, 'www', 'vendor', p);

const files = [
  ['pdfjs-dist/legacy/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
  ['pdf-lib/dist/pdf-lib.min.js', 'pdf-lib.min.js'],
  ['jszip/dist/jszip.min.js', 'jszip.min.js'],
  ['heic2any/dist/heic2any.min.js', 'heic2any.min.js'],
];

for (const [from, to] of files) {
  if (!existsSync(nm(from))) { console.error(`✗ missing node_modules/${from} — run "npm install" first`); process.exit(1); }
  mkdirSync(dirname(out(to)), { recursive: true });
  cpSync(nm(from), out(to), { recursive: true });
  console.log(`✓ ${to}`);
}
