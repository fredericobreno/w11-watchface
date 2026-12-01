// Tiny RGBA raster helpers for generating dial images in Node (no canvas): 7-segment digits, blit, scale.

const blank = (w, h, color = [0, 0, 0, 0]) => {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set(color, i * 4);
  return rgba;
};

const fillRect = (rgba, w, x0, y0, rw, rh, color) => {
  for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) rgba.set(color, (y * w + x) * 4);
};

// 7-segment layout: a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle.
const SEGMENTS = {
  0: 'abcdef',
  1: 'bc',
  2: 'abged',
  3: 'abgcd',
  4: 'fgbc',
  5: 'afgcd',
  6: 'afgedc',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcdfg',
  '-': 'g',
};

// Draws a 7-segment glyph ('0'-'9' or '-') in a w x h box with segment thickness `thick`.
const drawDigit = (ch, { w, h, thick: t, color }) => {
  const rgba = blank(w, h);
  const mid = Math.round((h - t) / 2);
  const rects = {
    a: [0, 0, w, t],
    d: [0, h - t, w, t],
    g: [0, mid, w, t],
    f: [0, 0, t, mid + t],
    b: [w - t, 0, t, mid + t],
    e: [0, mid, t, h - mid],
    c: [w - t, mid, t, h - mid],
  };
  for (const s of SEGMENTS[ch] || '') fillRect(rgba, w, ...rects[s], color);
  return rgba;
};

// Copies opaque pixels of src into dst at (x0, y0).
const blit = (dst, dw, src, sw, sh, x0, y0) => {
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const s = (y * sw + x) * 4;
      if (src[s + 3] === 0) continue;
      dst.set(src.subarray(s, s + 4), ((y0 + y) * dw + (x0 + x)) * 4);
    }
  }
};

const downscale = (src, sw, sh, dw, dh) => {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const s = (Math.floor((y * sh) / dh) * sw + Math.floor((x * sw) / dw)) * 4;
      out.set(src.subarray(s, s + 4), (y * dw + x) * 4);
    }
  }
  return out;
};

export { blank, drawDigit, blit, downscale };
