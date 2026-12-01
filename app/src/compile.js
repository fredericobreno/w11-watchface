// Design -> BCSDIAL bytes, from the same parts the editor draws (layout.js).
import { IMAGE_FORMAT, buildDial } from '../../dial/lib/bcsdial.js';
import { SCREEN, makeCanvas, layoutOf, drawDesign, drawBackground } from './layout.js';

const PREVIEW = { w: 270, h: 316 };
const MAX_IMAGES = 255; // image index is a byte and 0xFF means "no image"
const PREVIEW_DATE = new Date(2026, 4, 6, 10, 8, 36); // classic 10:08 product shot

const rgbaOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
const imageOf = (canvas, format) => ({ w: canvas.width, h: canvas.height, format, rgba: rgbaOf(canvas) });
const EMPTY = { w: 0, h: 0, format: 0 };

const timestampOf = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const compileDesign = (design, now = new Date()) => {
  const images = [];
  const elements = [];
  const warnings = [];
  const setIndex = new Map();

  const addImages = (list) => {
    const first = images.length;
    images.push(...list);
    if (images.length >= MAX_IMAGES) throw new Error(`Too many images (${images.length}); max ${MAX_IMAGES - 1}`);
    return first;
  };
  const addSet = (set) => {
    if (!setIndex.has(set.key)) setIndex.set(set.key, addImages(set.glyphs.map((g) => (g ? imageOf(g, IMAGE_FORMAT.RLE_ARGB8565) : EMPTY))));
    return setIndex.get(set.key);
  };
  const position = (x, y, label) => {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx < 0 || ry < 0 || rx >= SCREEN.w || ry >= SCREEN.h) warnings.push(`${label} is off screen (${rx}, ${ry})`);
    return { x: Math.max(0, rx), y: Math.max(0, ry) };
  };

  const bg = makeCanvas(SCREEN.w, SCREEN.h);
  drawBackground(bg.getContext('2d'), design);
  elements.push({ kind: 0, image: addImages([imageOf(bg, IMAGE_FORMAT.RLE_RGB565)]), x: 0, y: 0, count: 1 });

  for (const el of design.elements) {
    const label = el.name || el.type;
    for (const part of layoutOf(el).parts) {
      const at = part.absolute ? { x: part.dx, y: part.dy } : { x: el.x + part.dx, y: el.y + part.dy };
      if (part.type === 'static') {
        const image = addImages([imageOf(part.canvas, IMAGE_FORMAT.RLE_ARGB8565)]);
        elements.push({ kind: 0, image, ...position(at.x, at.y, label), count: 1 });
      } else if (part.type === 'digit') {
        elements.push({ kind: 1, image: addSet(part.set), ...position(at.x, at.y, label), data: part.data, count: part.count });
      } else if (part.type === 'fixed' || part.type === 'number') {
        elements.push({
          kind: part.type === 'fixed' ? 1 : 2,
          image: addSet(part.set),
          ...position(at.x, at.y, label),
          w: Math.round(part.w),
          p10: part.p10,
          data: part.data,
          count: part.count,
        });
      } else if (part.type === 'sequence') {
        // Two language banks (store dials: EN and CN); both get the same labels, in the order the watch expects.
        const ordered = part.order === 'label' ? part.frames.flatMap((f) => [f, f]) : [...part.frames, ...part.frames];
        const frames = ordered.map((c) => imageOf(c, IMAGE_FORMAT.RLE_ARGB8565));
        elements.push({ kind: 3, image: addImages(frames), ...position(at.x, at.y, label), data: part.data, count: frames.length });
      } else if (part.type === 'hand') {
        const image = addImages([imageOf(part.canvas, IMAGE_FORMAT.RAW_ARGB8565)]);
        const x = Math.round(SCREEN.cx - part.canvas.width / 2);
        const y = Math.round(SCREEN.cy - part.canvas.height);
        elements.push({ kind: part.kind, image, ...position(x, y, `${label} ${part.which}`), count: 1 });
      }
    }
  }

  const full = makeCanvas(SCREEN.w, SCREEN.h);
  drawDesign(full.getContext('2d'), design, PREVIEW_DATE);
  const preview = makeCanvas(PREVIEW.w, PREVIEW.h);
  const pctx = preview.getContext('2d');
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(full, 0, 0, PREVIEW.w, PREVIEW.h);
  elements.push({ kind: 8, image: addImages([imageOf(preview, IMAGE_FORMAT.RLE_RGB565)]), x: 0, y: 0, count: 1 });
  elements.push({ kind: 0, image: 0xff, x: 0, y: 0, count: 0 }); // end marker, as in store dials

  const bytes = buildDial({ elements, images, timestamp: timestampOf(now) });
  return { bytes, warnings, imageCount: images.length, elementCount: elements.length };
};

export { compileDesign };
