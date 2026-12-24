// Prompt senaryolarını gerçek bir Ollama modeliyle çalıştırır: npm run scenarios

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir = mkdtempSync(join(tmpdir(), 'coach-'));
const outfile = join(dir, 'scenarios.mjs');
try {
  await build({
    entryPoints: [resolve(import.meta.dirname, 'scenarios.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
  });
  await import(pathToFileURL(outfile).href);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
