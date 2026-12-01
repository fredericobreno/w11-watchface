// Turns design elements into "parts": the pieces the watch draws (static images, digit glyphs, number boxes,
// image sequences, hands). The editor draws parts with live sample values and compile.js encodes the same
// parts into BCSDIAL elements, so the preview matches what is sent.
import { PARAMS, GLYPH_SLOTS, parseTemplate } from './params.js';

const SCREEN = { w: 410, h: 480, cx: 205, cy: 240 };
const DIGITS = '0123456789';

const makeCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
};

const scratch = makeCanvas(1, 1).getContext('2d');

const fontOf = (el) => `${el.fontWeight} ${el.fontSize}px ${el.fontFamily}`;
const lineHeight = (el) => Math.ceil(el.fontSize * 1.25);
const baselineOf = (el) => Math.round(el.fontSize * 0.98);

const setTextStyle = (ctx, el) => {
  ctx.font = fontOf(el);
  ctx.letterSpacing = `${el.letterSpacing || 0}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = el.color;
};

const measure = (el, text) => {
  setTextStyle(scratch, el);
  return Math.ceil(scratch.measureText(text).width);
};

// Draws `text` into a canvas of `width` (defaults to the text width), horizontally centered.
const textCanvas = (el, text, width) => {
  const w = width ?? measure(el, text);
  const c = makeCanvas(w, lineHeight(el));
  const ctx = c.getContext('2d');
  setTextStyle(ctx, el);
  ctx.textAlign = 'center';
  ctx.fillText(text, c.width / 2, baselineOf(el));
  return c;
};

// One glyph set per font style: 17 slots (digits share one cell width so numbers do not jump).
const glyphSets = new Map();
const glyphSetFor = (el) => {
  const key = `${fontOf(el)}|${el.color}|${el.letterSpacing || 0}`;
  if (glyphSets.has(key)) return glyphSets.get(key);
  const cell = Math.max(...Array.from(DIGITS, (d) => measure(el, d)));
  const glyphs = GLYPH_SLOTS.map((ch) => (ch === null ? null : textCanvas(el, ch, DIGITS.includes(ch) ? cell : measure(el, ch))));
  const glyph = (ch) => glyphs[GLYPH_SLOTS.indexOf(ch)] || null;
  const textWidth = (text) => Array.from(text).reduce((w, ch) => w + (glyph(ch)?.width || 0), 0);
  const set = { key, cell, h: lineHeight(el), glyphs, glyph, textWidth };
  glyphSets.set(key, set);
  return set;
};

const drawGlyphs = (ctx, set, text, x, y) => {
  let cx = x;
  for (const ch of text) {
    const g = set.glyph(ch);
    if (!g) continue;
    ctx.drawImage(g, cx, y);
    cx += g.width;
  }
};

// ---- element types ----

const layoutText = (el) => {
  const parts = [];
  const h = lineHeight(el);
  let x = 0;
  for (const token of parseTemplate(el.template || '')) {
    if (token.text !== undefined) {
      if (!token.text) continue;
      const canvas = textCanvas(el, token.text);
      parts.push({ type: 'static', dx: x, dy: 0, canvas });
      x += canvas.width;
      continue;
    }
    const p = PARAMS[token.param];
    const set = p.mode === 'sequence' ? null : glyphSetFor(el);
    if (p.mode === 'split') {
      p.codes.forEach((code, i) => {
        parts.push({ type: 'digit', dx: x, dy: 0, set, param: token.param, charIndex: i, data: code, count: p.count });
        x += set.cell;
      });
    } else if (p.mode === 'fixed' || p.mode === 'number') {
      const w = set.textWidth(p.maxText);
      parts.push({ type: p.mode, dx: x, dy: 0, w, h, set, param: token.param, data: p.data, count: p.count, p10: p.p10 || 0 });
      x += w;
    } else if (p.mode === 'sequence') {
      const fw = Math.max(...p.labels.map((l) => measure(el, l)));
      const frames = p.labels.map((l) => textCanvas(el, l, fw));
      parts.push({ type: 'sequence', dx: x, dy: 0, w: fw, h, frames, order: p.order, param: token.param, data: p.data });
      x += fw;
    }
  }
  return { parts, w: x, h };
};

const layoutRect = (el) => {
  const c = makeCanvas(el.w, el.h);
  const ctx = c.getContext('2d');
  const sw = el.strokeWidth || 0;
  ctx.beginPath();
  ctx.roundRect(sw / 2, sw / 2, el.w - sw, el.h - sw, Math.max(0, el.radius - sw / 2));
  if (el.filled !== false) {
    ctx.fillStyle = el.color;
    ctx.fill();
  }
  if (sw > 0) {
    ctx.lineWidth = sw;
    ctx.strokeStyle = el.strokeColor;
    ctx.stroke();
  }
  return { parts: [{ type: 'static', dx: 0, dy: 0, canvas: c }], w: el.w, h: el.h };
};

const layoutCircle = (el) => layoutRect({ ...el, h: el.w, radius: el.w / 2 });

const images = new Map(); // src -> HTMLImageElement
const loadImage = (src, onLoad) => {
  if (images.has(src)) return images.get(src);
  const img = new Image();
  img.onload = onLoad;
  img.src = src;
  images.set(src, img);
  return img;
};

let onImageLoad = () => {};
const setImageLoadHandler = (fn) => {
  onImageLoad = fn;
};

const layoutImage = (el) => {
  const c = makeCanvas(el.w, el.h);
  const img = loadImage(el.src, () => {
    layoutCache.clear();
    onImageLoad();
  });
  if (img.complete && img.naturalWidth) c.getContext('2d').drawImage(img, 0, 0, el.w, el.h);
  return { parts: [{ type: 'static', dx: 0, dy: 0, canvas: c }], w: el.w, h: el.h };
};

// Hands rotate around the screen center; the image is the hand pointing at 12 with its base on the pivot.
const HAND_KINDS = { hour: 5, minute: 6, second: 7 };
const handCanvas = ({ length, width, color }) => {
  const c = makeCanvas(width, length);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, length, width / 2);
  ctx.fill();
  return c;
};

const layoutHands = (el) => {
  const parts = [];
  for (const which of ['hour', 'minute', 'second']) {
    const hand = el[which];
    if (!hand || hand.show === false) continue;
    const canvas = handCanvas(hand);
    parts.push({ type: 'hand', which, kind: HAND_KINDS[which], canvas });
  }
  if (el.cap && el.cap.size > 0) {
    const c = makeCanvas(el.cap.size, el.cap.size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = el.cap.color;
    ctx.beginPath();
    ctx.arc(el.cap.size / 2, el.cap.size / 2, el.cap.size / 2, 0, Math.PI * 2);
    ctx.fill();
    parts.push({ type: 'static', dx: SCREEN.cx - el.cap.size / 2, dy: SCREEN.cy - el.cap.size / 2, canvas: c, absolute: true });
  }
  const r = Math.max(...['hour', 'minute', 'second'].map((k) => (el[k]?.show === false ? 0 : el[k]?.length || 0)));
  return { parts, w: r * 2, h: r * 2, fixedOrigin: { x: SCREEN.cx - r, y: SCREEN.cy - r } };
};

const LAYOUTS = { text: layoutText, rect: layoutRect, circle: layoutCircle, image: layoutImage, hands: layoutHands };

const layoutCache = new Map();
const styleKey = (el) => {
  const { id, x, y, groupId, name, ...style } = el;
  return JSON.stringify(style);
};

const layoutOf = (el) => {
  const key = styleKey(el);
  const cached = layoutCache.get(el.id);
  if (cached && cached.key === key) return cached.layout;
  const layout = LAYOUTS[el.type](el);
  layoutCache.set(el.id, { key, layout });
  return layout;
};

// Bounding box in screen coordinates.
const boundsOf = (el) => {
  const l = layoutOf(el);
  const o = l.fixedOrigin || el;
  return { x: o.x, y: o.y, w: l.w, h: l.h };
};

// ---- drawing with values ----

const valuesAt = (date) => Object.fromEntries(Object.entries(PARAMS).map(([k, p]) => [k, p.value(date)]));

const drawElement = (ctx, el, values, date) => {
  const { parts } = layoutOf(el);
  for (const part of parts) {
    const x = part.absolute ? part.dx : el.x + part.dx;
    const y = part.absolute ? part.dy : el.y + part.dy;
    if (part.type === 'static') ctx.drawImage(part.canvas, x, y);
    else if (part.type === 'digit') {
      const g = part.set.glyph(values[part.param][part.charIndex]);
      if (g) ctx.drawImage(g, x, y);
    } else if (part.type === 'fixed' || part.type === 'number') drawGlyphs(ctx, part.set, values[part.param], x, y);
    else if (part.type === 'sequence') ctx.drawImage(part.frames[values[part.param]], x, y);
    else if (part.type === 'hand') {
      const h = date.getHours() % 12;
      const m = date.getMinutes();
      const s = date.getSeconds();
      const deg = { hour: (h + m / 60) * 30, minute: (m + s / 60) * 6, second: s * 6 }[part.which];
      ctx.save();
      ctx.translate(SCREEN.cx, SCREEN.cy);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.drawImage(part.canvas, -part.canvas.width / 2, -part.canvas.height);
      ctx.restore();
    }
  }
};

const drawBackground = (ctx, design) => {
  ctx.fillStyle = design.background.color;
  ctx.fillRect(0, 0, SCREEN.w, SCREEN.h);
};

const drawDesign = (ctx, design, date) => {
  const values = valuesAt(date);
  drawBackground(ctx, design);
  for (const el of design.elements) drawElement(ctx, el, values, date);
};

export { SCREEN, makeCanvas, layoutOf, boundsOf, drawDesign, drawBackground, setImageLoadHandler, measure, lineHeight };
