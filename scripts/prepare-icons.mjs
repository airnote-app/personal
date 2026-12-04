import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourcePng = path.join(rootDir, 'public', 'icon-512.png');
const buildDir = path.join(rootDir, 'build');
const iconsetDir = path.join(buildDir, 'icon.iconset');
const icnsPath = path.join(buildDir, 'icon.icns');

if (process.platform !== 'darwin') {
  console.log('[prepare-icons] Non-macOS platform, skipping .icns generation.');
  process.exit(0);
}

if (!fs.existsSync(sourcePng)) {
  throw new Error(`Missing source icon: ${sourcePng}`);
}

fs.mkdirSync(buildDir, { recursive: true });
fs.rmSync(iconsetDir, { recursive: true, force: true });
fs.mkdirSync(iconsetDir, { recursive: true });

const sizes = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
];

for (const [name, size] of sizes) {
  execFileSync('sips', ['-z', String(size), String(size), sourcePng, '--out', path.join(iconsetDir, name)], {
    stdio: 'ignore',
  });
}

// 1024px retina variant
execFileSync('sips', ['-z', '1024', '1024', sourcePng, '--out', path.join(iconsetDir, 'icon_512x512@2x.png')], {
  stdio: 'ignore',
});

execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath], { stdio: 'inherit' });
fs.rmSync(iconsetDir, { recursive: true, force: true });
console.log(`[prepare-icons] Generated ${icnsPath}`);
