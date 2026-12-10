// Builds the downloadable logo files for /brand from the source art in brand/.
//
//   node scripts/brand-assets.mjs
//
// Every logo is single-color art, so recoloring is a swap of every fill
// that isn't "none" or the clip rect's white to the brand yellow. Output
// goes to public/brand/: <name>.svg plus <name>.png with its longest side
// at 1500px on a transparent background. Re-run after adding or changing
// anything in brand/.
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const BRAND_YELLOW = '#FFD900';
const PNG_SIZE = 1500;
const SRC = path.resolve('brand');
const OUT = path.resolve('public/brand');

await mkdir(OUT, { recursive: true });
const files = (await readdir(SRC)).filter((f) => f.endsWith('.svg')).sort();
if (!files.length) {
  console.error(`[brand-assets] no .svg files in ${SRC}`);
  process.exit(1);
}

for (const file of files) {
  const name = path.basename(file, '.svg');
  const raw = await readFile(path.join(SRC, file), 'utf8');

  // Recolor paint fills only. The clipPath's <rect fill="white"> is geometry,
  // not paint, so it's left alone (it'd be harmless either way).
  const svg = raw.replace(/(<path\b[^>]*?\b(?:fill|stroke)=")(#[0-9a-fA-F]{3,8}|white|black)(")/g,
    `$1${BRAND_YELLOW}$3`);

  const { width, height } = await sharp(Buffer.from(svg)).metadata();
  const scale = PNG_SIZE / Math.max(width, height);

  await writeFile(path.join(OUT, `${name}.svg`), svg);
  await sharp(Buffer.from(svg), { density: 72 * scale })
    .resize({ width: Math.round(width * scale), height: Math.round(height * scale), fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(OUT, `${name}.png`));

  console.log(`[brand-assets] ${name}: svg + ${Math.round(width * scale)}x${Math.round(height * scale)} png`);
}
