// Generates a probe watchface to discover data codes for one element kind. Each row shows the code
// (orange, painted into the background) and an element of that kind reading that code (white):
//   kind 2  number, variable length            -> the value
//   kind 1  number, fixed digits (box of 8)     -> the value
//   kind 3  image sequence, frames labeled 00..19 -> the frame index the watch picks (a state)
// Read the watch and note which codes show something. Unsupported codes draw nothing.
// Usage: npm run dial:make-probe -- [kind=2] [out.bin]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { IMAGE_FORMAT, buildDial, parseDial } from './lib/bcsdial.js';
import { encodePng } from './lib/png.js';
import { blank, drawDigit, blit, downscale } from './lib/raster.js';

const SCREEN = { w: 410, h: 480 };
const PREVIEW = { w: 270, h: 316 };
const GLYPH = { w: 13, h: 22, thick: 3 };
const ADVANCE = 16; // glyph image width (glyph + right padding)
const ROW_H = 31;
const TOP = 8;
const LABEL_W = 2 * ADVANCE + 12; // two digits + gap
const VALUE_CHARS = 8;
const FRAMES = 20; // kind 3: frames 00..19
const BLACK = [0, 0, 0, 255];
const WHITE = [255, 255, 255, 255];
const ORANGE = [255, 159, 10, 255];

// Codes per kind: those not identified yet in store dials (docs/PROTOCOL.md), plus one known control
// code first in column 1 (kind 2: 0 steps, kind 1: 9 day, kind 3: 1 weekday).
const PROBES = {
  2: {
    count: 12, // byte 13 used by most kind-2 elements in store dials
    columns: [
      [0, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35],
    ],
  },
  1: {
    count: 10,
    columns: [
      [9, 5, 6, 15, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28],
      [29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43],
    ],
  },
  3: {
    count: FRAMES,
    columns: [
      [1, 3, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35],
    ],
  },
};
const COLUMN_X = [10, 210];

const glyphImage = (ch, color) => {
  const rgba = blank(ADVANCE, GLYPH.h);
  blit(rgba, ADVANCE, drawDigit(ch, { ...GLYPH, color }), GLYPH.w, GLYPH.h, 0, 0);
  return rgba;
};

// Two-digit label image ("07") used for kind-3 frames.
const labelImage = (n, color) => {
  const w = 2 * ADVANCE;
  const rgba = blank(w, GLYPH.h);
  String(n)
    .padStart(2, '0')
    .split('')
    .forEach((ch, i) => blit(rgba, w, glyphImage(ch, color), ADVANCE, GLYPH.h, i * ADVANCE, 0));
  return rgba;
};

// '.' glyph: a small square at the baseline.
const dotImage = (color) => {
  const w = 6;
  const rgba = blank(w, GLYPH.h);
  blit(rgba, w, blank(3, 3, color), 3, 3, 1, GLYPH.h - 3);
  return rgba;
};

const timestampNow = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

const main = async () => {
  const kind = Number(process.argv[2] || 2);
  const probe = PROBES[kind];
  if (!probe) throw new Error(`No probe for kind ${kind}; use one of ${Object.keys(PROBES).join(', ')}`);
  const out = process.argv[3] || `out/probe-kind${kind}.bin`;
  const rows = probe.columns.flatMap((codes, c) => codes.map((code, r) => ({ code, x: COLUMN_X[c], y: TOP + r * ROW_H })));

  // Background with the code labels painted in.
  const bg = blank(SCREEN.w, SCREEN.h, BLACK);
  for (const { code, x, y } of rows) blit(bg, SCREEN.w, labelImage(code, ORANGE), 2 * ADVANCE, GLYPH.h, x, y);

  const images = [{ w: SCREEN.w, h: SCREEN.h, format: IMAGE_FORMAT.RLE_RGB565, rgba: bg }, null];
  const SET_IMAGE = images.length;
  if (kind === 3) {
    for (let n = 0; n < FRAMES; n++) images.push({ w: 2 * ADVANCE, h: GLYPH.h, format: IMAGE_FORMAT.RLE_ARGB8565, rgba: labelImage(n, WHITE) });
  } else {
    // Digit set: 17 entries (0-9, '-', '.', then empty slots), as in store dials.
    for (let n = 0; n < 10; n++) images.push({ w: ADVANCE, h: GLYPH.h, format: IMAGE_FORMAT.RLE_ARGB8565, rgba: glyphImage(String(n), WHITE) });
    images.push({ w: ADVANCE, h: GLYPH.h, format: IMAGE_FORMAT.RLE_ARGB8565, rgba: glyphImage('-', WHITE) });
    images.push({ w: 6, h: GLYPH.h, format: IMAGE_FORMAT.RLE_ARGB8565, rgba: dotImage(WHITE) });
    for (let n = 0; n < 5; n++) images.push({ w: 0, h: 0, format: 0 });
  }

  const elements = [{ kind: 0, image: 0, x: 0, y: 0, count: 1 }];
  for (const { code, x, y } of rows) {
    elements.push({
      kind,
      image: SET_IMAGE,
      x: x + LABEL_W,
      y,
      w: kind === 3 ? 0 : VALUE_CHARS * ADVANCE,
      data: code,
      count: probe.count,
    });
  }
  elements.push({ kind: 8, image: 1, x: 0, y: 0, count: 1 });
  elements.push({ kind: 0, image: 0xff, x: 0, y: 0, count: 0 }); // end marker

  // Preview / screen render with "88" placeholders.
  const screen = bg.slice();
  for (const { x, y } of rows) blit(screen, SCREEN.w, labelImage(88, WHITE), 2 * ADVANCE, GLYPH.h, x + LABEL_W, y);
  images[1] = { w: PREVIEW.w, h: PREVIEW.h, format: IMAGE_FORMAT.RLE_RGB565, rgba: downscale(screen, SCREEN.w, SCREEN.h, PREVIEW.w, PREVIEW.h) };

  const bytes = buildDial({ elements, images, timestamp: timestampNow() });
  parseDial(bytes);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, bytes);
  await writeFile(out.replace(/\.bin$/, '') + '.screen.png', encodePng(screen, SCREEN.w, SCREEN.h));
  console.log(`${out}: ${bytes.length} bytes, kind ${kind}, codes: ${rows.map((r) => r.code).join(' ')}`);
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
