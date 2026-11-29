import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cec-tests-'));
const outFile = path.join(tmpDir, 'engine.test.mjs');

try {
  await build({
    entryPoints: [path.resolve(process.cwd(), 'tests/engine.test.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile: outFile,
  });

  execFileSync(process.execPath, ['--test', outFile], { stdio: 'inherit' });
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
