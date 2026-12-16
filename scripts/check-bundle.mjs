import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const distDir = path.resolve('dist');
const assetsDir = path.join(distDir, 'assets');
const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

if (/charts-[^"]+\.js/.test(indexHtml)) {
  console.error('❌ charts chunk is eagerly referenced in dist/index.html');
  process.exit(1);
}

const files = fs.readdirSync(assetsDir);
const initialChunks = files.filter((f) => /^(index|vendor)-.+\.js$/.test(f));

let totalGzipBytes = 0;
for (const file of initialChunks) {
  const buf = fs.readFileSync(path.join(assetsDir, file));
  const gz = zlib.gzipSync(buf).length;
  totalGzipBytes += gz;
  console.log(`  ${file}: ${(gz / 1024).toFixed(2)} kB gz`);
}

const MAX_INITIAL_GZIP_KB = 120;
const totalKB = totalGzipBytes / 1024;
console.log(`Total initial JS (index + vendor): ${totalKB.toFixed(2)} kB gz (budget: ${MAX_INITIAL_GZIP_KB} kB)`);

if (totalKB > MAX_INITIAL_GZIP_KB) {
  console.error(`❌ Initial JS bundle exceeds ${MAX_INITIAL_GZIP_KB} kB gz budget`);
  process.exit(1);
}
console.log('✅ Bundle budget check passed.');
