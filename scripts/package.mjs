// dist/ içeriğini ek npm bağımlılığı olmadan sürüm numaralı zip arşivine paketler.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const distDir = resolve(root, 'dist');
const pkgPath = resolve(root, 'package.json');

if (!existsSync(resolve(distDir, 'manifest.json'))) {
  console.error('dist/ hazır değil. Önce "npm run build" çalıştır.');
  process.exit(1);
}

const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
if (typeof version !== 'string' || !version.trim()) {
  console.error('package.json içinde geçerli bir "version" bulunamadı.');
  process.exit(1);
}

const zipName = `ai-coach-for-leetcode-${version}.zip`;
const zipPath = resolve(root, zipName);

// Eski arşivdeki artık dosyaların yeni pakete karışmaması için önce silinir.
rmSync(zipPath, { force: true });

if (process.platform === 'win32') {
  // Compress-Archive yollara ters eğik çizgi yazıyor; Windows'un kendi tar'ı doğru zip üretir.
  const tar = resolve(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-a', '-c', '-f', zipPath, '-C', distDir, ...readdirSync(distDir)], {
    stdio: 'inherit',
  });
} else {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], {
    cwd: distDir,
    stdio: 'inherit',
  });
}

console.log(`Packaged → ${zipName}`);
