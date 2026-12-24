// Builds the extension into dist/.
// - side panel + background: ES modules (one Vite build)
// - content scripts: each as a standalone IIFE (content scripts can't import chunks)

import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const outDir = resolve(root, 'dist');
const watch = process.argv.includes('--watch') ? {} : null;

rmSync(outDir, { recursive: true, force: true });

await build({
  configFile: false,
  root: resolve(root, 'src'),
  publicDir: resolve(root, 'public'),
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: false,
    watch,
    target: 'chrome120',
    rollupOptions: {
      input: {
        sidepanel: resolve(root, 'src/sidepanel/index.html'),
        background: resolve(root, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});

for (const [name, entry] of [
  ['content', 'src/content/content.ts'],
  ['main-world', 'src/content/main-world.ts'],
]) {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: false,
      watch,
      target: 'chrome120',
      lib: {
        entry: resolve(root, entry),
        formats: ['iife'],
        name: name.replace('-', '_'),
        fileName: () => `${name}.js`,
      },
    },
  });
}

console.log(watch ? 'Watching for changes…' : 'Built → dist/');
