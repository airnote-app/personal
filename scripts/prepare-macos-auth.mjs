import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceSwift = path.join(rootDir, 'scripts', 'macos-auth-helper.swift');
const buildDir = path.join(rootDir, 'build');
const outputBin = path.join(buildDir, 'airnote-macos-auth');

if (process.platform !== 'darwin') {
  console.log('[prepare-macos-auth] Non-macOS platform, skipping helper compilation.');
  process.exit(0);
}

if (!fs.existsSync(sourceSwift)) {
  throw new Error(`Missing Swift helper source: ${sourceSwift}`);
}

fs.mkdirSync(buildDir, { recursive: true });

// Skip rebuild if binary is newer than source
if (fs.existsSync(outputBin)) {
  const srcStat = fs.statSync(sourceSwift);
  const binStat = fs.statSync(outputBin);
  if (binStat.mtimeMs >= srcStat.mtimeMs) {
    console.log(`[prepare-macos-auth] Up to date: ${outputBin}`);
    process.exit(0);
  }
}

execFileSync(
  'swiftc',
  [
    '-O',
    '-framework',
    'LocalAuthentication',
    '-framework',
    'Foundation',
    sourceSwift,
    '-o',
    outputBin,
  ],
  { stdio: 'inherit' },
);

fs.chmodSync(outputBin, 0o755);
console.log(`[prepare-macos-auth] Built ${outputBin}`);
