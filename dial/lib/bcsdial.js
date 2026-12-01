// BCSDIAL watchface file format (W11 Pro / NJJ, Realtek). Reverse-engineered; see docs/PROTOCOL.md.
// Pure Uint8Array/DataView so it also runs in the browser.
//
// Layout:
//   0x000 header (0x100 bytes, unused bytes are 0xFF)
//   0x100 element table, 16 bytes per element (size at header 0x22)
//   ....  image table, 12 bytes per image (size at header 0x26)
//   ....  image data; image offsets are relative to the end of the image table

const MAGIC = 'BCSDIAL';
const HEADER_SIZE = 0x100;
const ELEMENT_SIZE = 16;
const IMAGE_SIZE = 12;

const IMAGE_FORMAT = {
  RLE_RGB565: 4, // RLE, 2-byte pixels (opaque)
  RLE_ARGB8565: 3, // RLE, 3-byte pixels (alpha + RGB565)
  RAW_ARGB8565: 8, // uncompressed, 3-byte pixels (alpha + RGB565)
  OPCODE_RGB565: 1, // per-row opcodes (opaque/alpha/transparent runs), see decodeOpcodes
};

const ascii = (bytes) => String.fromCharCode(...bytes);

const parseDial = (input) => {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(bytes.subarray(0, MAGIC.length)) !== MAGIC) throw new Error('Not a BCSDIAL file');

  const header = {
    timestamp: ascii(bytes.subarray(7, 21)),
    flags: Array.from(bytes.subarray(0x15, 0x17)),
    checksum: view.getUint16(0x20, true),
    elementTableSize: view.getUint16(0x22, true),
    imageTableSize: view.getUint16(0x26, true),
    sizeField: view.getUint32(0x40, true), // observed: file size - 4
  };

  const elementStart = HEADER_SIZE;
  const imageStart = elementStart + header.elementTableSize;
  const dataStart = imageStart + header.imageTableSize;

  const elements = [];
  for (let o = elementStart; o < imageStart; o += ELEMENT_SIZE) {
    elements.push({
      kind: bytes[o],
      image: bytes[o + 1], // first image index (0xFF = none)
      x: view.getUint16(o + 2, true),
      y: view.getUint16(o + 4, true),
      w: view.getUint16(o + 6, true),
      h: view.getUint16(o + 8, true),
      p10: view.getUint16(o + 10, true),
      data: bytes[o + 12],
      count: bytes[o + 13],
      p14: bytes[o + 14],
      p15: bytes[o + 15],
    });
  }

  const images = [];
  for (let o = imageStart; o < dataStart; o += IMAGE_SIZE) {
    images.push({
      w: view.getUint16(o, true),
      h: view.getUint16(o + 2, true),
      offset: view.getUint32(o + 4, true),
      format: view.getUint32(o + 8, true),
    });
  }

  return { bytes, header, elements, images, dataStart };
};

// RGB565 stored big-endian (high byte first). Verified visually: little-endian gives colored fringes.
const rgb565 = (hi, lo) => {
  const v = (hi << 8) | lo;
  const r = (v >> 11) & 0x1f;
  const g = (v >> 5) & 0x3f;
  const b = v & 0x1f;
  return [(r * 255 + 15) / 31 | 0, (g * 255 + 31) / 63 | 0, (b * 255 + 15) / 31 | 0];
};

const writePixel = (out, i, src, s, pixelSize) => {
  if (pixelSize === 2) {
    const [r, g, b] = rgb565(src[s], src[s + 1]);
    out.set([r, g, b, 255], i * 4);
  } else {
    const [r, g, b] = rgb565(src[s + 1], src[s + 2]);
    out.set([r, g, b, src[s]], i * 4);
  }
};

// RLE: per-row u32 table (low 21 bits = row offset from image start, high 11 bits = row byte length),
// then rows of tokens: n >= 0x80 -> repeat next pixel (n & 0x7F) times; n < 0x80 -> n literal pixels.
const decodeRle = (src, w, h, pixelSize) => {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const entry = view.getUint32(y * 4, true);
    let p = entry & 0x1fffff;
    const end = p + (entry >>> 21);
    let x = 0;
    while (p < end && x < w) {
      const n = src[p++];
      if (n & 0x80) {
        const run = n & 0x7f;
        for (let k = 0; k < run && x < w; k++, x++) writePixel(out, y * w + x, src, p, pixelSize);
        p += pixelSize;
      } else {
        for (let k = 0; k < n && x < w; k++, x++, p += pixelSize) writePixel(out, y * w + x, src, p, pixelSize);
      }
    }
    if (x !== w) throw new Error(`RLE row ${y}: decoded ${x} px, expected ${w}`);
  }
  return out;
};

// Raw rows are padded to a multiple of 4 bytes (10 px wide -> 30 bytes -> stride 32).
const rawStride = (w) => Math.ceil((w * 3) / 4) * 4;

const decodeRaw = (src, w, h) => {
  const out = new Uint8ClampedArray(w * h * 4);
  const stride = rawStride(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) writePixel(out, y * w + x, src, y * stride + x * 3, 3);
  }
  return out;
};

// Format 1: h x u24 BE row END offsets (relative to the end of the table), then per-row opcodes
// `<op> <n>`: low nibble of op = opcode; a high nibble k adds k*255 to n (0x11 09 = 264 px run,
// i.e. counts over 255 store n - 255; verified by exact row widths):
//   00 n c1..cn      n opaque pixels, each RGB565 BE
//   01 n c           n opaque pixels of color c
//   02 n c a1..an    n pixels of color c with per-pixel alpha
//   03 n             n transparent pixels
const decodeOpcodes = (src, w, h) => {
  const out = new Uint8ClampedArray(w * h * 4);
  const table = h * 3;
  const rowEnd = (y) => table + ((src[y * 3] << 16) | (src[y * 3 + 1] << 8) | src[y * 3 + 2]);
  for (let y = 0; y < h; y++) {
    let p = y === 0 ? table : rowEnd(y - 1);
    const end = rowEnd(y);
    let x = 0;
    while (p < end) {
      const op = src[p] & 0x0f;
      const n = (src[p] >> 4) * 255 + src[p + 1];
      p += 2;
      const put = (hi, lo, a) => {
        const [r, g, b] = rgb565(hi, lo);
        out.set([r, g, b, a], (y * w + x) * 4);
        x++;
      };
      if (op === 0) {
        for (let k = 0; k < n; k++, p += 2) put(src[p], src[p + 1], 255);
      } else if (op === 1) {
        for (let k = 0; k < n; k++) put(src[p], src[p + 1], 255);
        p += 2;
      } else if (op === 2) {
        const [hi, lo] = [src[p], src[p + 1]];
        p += 2;
        for (let k = 0; k < n; k++, p++) put(hi, lo, src[p]);
      } else if (op === 3) {
        x += n;
      } else {
        throw new Error(`Opcode image row ${y}: unknown opcode ${op}`);
      }
    }
    if (x !== w) throw new Error(`Opcode image row ${y}: decoded ${x} px, expected ${w}`);
  }
  return out;
};

// Returns RGBA pixels for image `index`.
const decodeImage = (dial, index) => {
  const img = dial.images[index];
  if (!img) throw new Error(`No image ${index}`);
  const src = dial.bytes.subarray(dial.dataStart + img.offset);
  switch (img.format) {
    case IMAGE_FORMAT.RLE_RGB565:
      return decodeRle(src, img.w, img.h, 2);
    case IMAGE_FORMAT.RLE_ARGB8565:
      return decodeRle(src, img.w, img.h, 3);
    case IMAGE_FORMAT.RAW_ARGB8565:
      return decodeRaw(src, img.w, img.h);
    case IMAGE_FORMAT.OPCODE_RGB565:
      return decodeOpcodes(src, img.w, img.h);
    default:
      throw new Error(`Image ${index}: unsupported format ${img.format}`);
  }
};

// ---- Encoding ----

const TRAILER = 'BCBC'; // last 4 bytes of every dial; header 0x40 points at it
const MAX_TOKEN = 0x7f;
const MAX_ROW_BYTES = 0x7ff; // 11-bit row length in the RLE row table
// Header 0x20 is not understood yet (not a known CRC-16); default copies the store dial's value.
const DEFAULT_HEADER_0X20 = 0x2bd9;

const toRgb565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);

// Encoded bytes of one RGBA pixel: 2 B RGB565 BE (opaque) or 3 B alpha + RGB565 BE.
const encodePixel = (rgba, i, pixelSize) => {
  const v = toRgb565(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return pixelSize === 2 ? [v >> 8, v & 0xff] : [rgba[i * 4 + 3], v >> 8, v & 0xff];
};

const encodeRleRow = (pixels) => {
  const out = [];
  let literals = [];
  const flushLiterals = () => {
    while (literals.length) {
      const n = Math.min(literals.length, MAX_TOKEN);
      out.push(n, ...literals.splice(0, n).flat());
    }
  };
  const same = (a, b) => a.every((v, k) => v === b[k]);
  let x = 0;
  while (x < pixels.length) {
    let run = 1;
    while (x + run < pixels.length && run < MAX_TOKEN && same(pixels[x + run], pixels[x])) run++;
    if (run >= 3) { // store encoder keeps 2-pixel repeats as literals
      flushLiterals();
      out.push(0x80 | run, ...pixels[x]);
      x += run;
    } else {
      literals.push(pixels[x]);
      x++;
    }
  }
  flushLiterals();
  return out;
};

const encodeRle = (rgba, w, h, pixelSize) => {
  const rows = Array.from({ length: h }, (_, y) =>
    encodeRleRow(Array.from({ length: w }, (_, x) => encodePixel(rgba, y * w + x, pixelSize))),
  );
  const out = new Uint8Array(h * 4 + rows.reduce((n, r) => n + r.length, 0));
  const view = new DataView(out.buffer);
  let p = h * 4;
  rows.forEach((row, y) => {
    if (row.length > MAX_ROW_BYTES) throw new Error(`RLE row ${y} is ${row.length} bytes (max ${MAX_ROW_BYTES})`);
    view.setUint32(y * 4, (p | (row.length << 21)) >>> 0, true);
    out.set(row, p);
    p += row.length;
  });
  return out;
};

const encodeRaw = (rgba, w, h) => {
  const stride = rawStride(w);
  const out = new Uint8Array(stride * h).fill(0xff); // row padding is 0xFF in store dials
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out.set(encodePixel(rgba, y * w + x, 3), y * stride + x * 3);
  }
  return out;
};

const encodeImage = ({ w, h, format, rgba }) => {
  switch (format) {
    case IMAGE_FORMAT.RLE_RGB565:
      return encodeRle(rgba, w, h, 2);
    case IMAGE_FORMAT.RLE_ARGB8565:
      return encodeRle(rgba, w, h, 3);
    case IMAGE_FORMAT.RAW_ARGB8565:
      return encodeRaw(rgba, w, h);
    default:
      throw new Error(`Cannot encode image format ${format}`);
  }
};

const align4 = (n) => Math.ceil(n / 4) * 4;

// Builds a BCSDIAL file.
//   elements: [{ kind, image (index or 0xFF), x, y, w, h, p10, data, count, p14, p15 }]
//   images:   [{ w, h, format, rgba }]; { w: 0, h: 0, format: 0 } is an empty placeholder (as in store dials)
//   timestamp: 'YYYYMMDDhhmmss'
const buildDial = ({ elements, images, timestamp, header0x20 = DEFAULT_HEADER_0X20 }) => {
  if (!/^\d{14}$/.test(timestamp)) throw new Error('timestamp must be YYYYMMDDhhmmss');
  const blobs = images.map((img) => (img.format === 0 ? new Uint8Array(0) : encodeImage(img)));
  const elementTableSize = elements.length * ELEMENT_SIZE;
  const imageTableSize = images.length * IMAGE_SIZE;
  const dataStart = HEADER_SIZE + elementTableSize + imageTableSize;
  const dataSize = blobs.reduce((n, b) => n + align4(b.length), 0);
  const trailerAt = dataStart + dataSize;

  const out = new Uint8Array(trailerAt + TRAILER.length);
  const view = new DataView(out.buffer);
  out.fill(0xff, 0, HEADER_SIZE);
  out.set(Array.from(MAGIC + timestamp, (c) => c.charCodeAt(0)), 0);
  out.set([0x01, 0x01], 0x15);
  view.setUint16(0x20, header0x20, true);
  view.setUint16(0x22, elementTableSize, true);
  view.setUint16(0x24, 0, true);
  view.setUint16(0x26, imageTableSize, true);
  view.setUint16(0x28, 0, true);
  view.setUint32(0x40, trailerAt, true);

  elements.forEach((e, i) => {
    const o = HEADER_SIZE + i * ELEMENT_SIZE;
    out[o] = e.kind;
    out[o + 1] = e.image ?? 0xff;
    view.setUint16(o + 2, e.x ?? 0, true);
    view.setUint16(o + 4, e.y ?? 0, true);
    view.setUint16(o + 6, e.w ?? 0, true);
    view.setUint16(o + 8, e.h ?? 0, true);
    view.setUint16(o + 10, e.p10 ?? 0, true);
    out[o + 12] = e.data ?? 0;
    out[o + 13] = e.count ?? 0;
    out[o + 14] = e.p14 ?? 0;
    out[o + 15] = e.p15 ?? 0;
  });

  let offset = 0;
  images.forEach((img, i) => {
    const o = HEADER_SIZE + elementTableSize + i * IMAGE_SIZE;
    const empty = img.format === 0;
    view.setUint16(o, img.w, true);
    view.setUint16(o + 2, img.h, true);
    view.setUint32(o + 4, empty ? 0 : offset, true);
    view.setUint32(o + 8, img.format, true);
    if (empty) return;
    out.set(blobs[i], dataStart + offset);
    offset += align4(blobs[i].length);
  });

  out.set(Array.from(TRAILER, (c) => c.charCodeAt(0)), trailerAt);
  return out;
};

export { MAGIC, IMAGE_FORMAT, parseDial, decodeImage, rgb565, buildDial, encodeImage };
