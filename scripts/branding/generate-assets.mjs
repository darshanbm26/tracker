// Tracker branding assets (docs/ARCHITECTURE.md, Section 12: "custom
// adaptive icon and splash (minimal monogram)"; task T9.1, design option B
// approved by the owner). A development tool only: it is never bundled into
// the app.
//
// Regenerate every asset (from the repository root):
//
//   node scripts/branding/generate-assets.mjs
//
// It writes, deterministically (the same bytes on every run with the same
// Node.js version), using Node.js built-in modules only:
//
//   assets/icon.png                    1024×1024, opaque: full-bleed indigo
//                                      square (no pre-rounded corners; the
//                                      launcher applies its own mask)
//   assets/android-icon-foreground.png 1024×1024, transparent: the mark inside
//                                      the adaptive icon's safe circle (66 of
//                                      108 dp); the background is the
//                                      solid colour in app.json
//   assets/android-icon-monochrome.png 1024×1024, transparent: the whole mark
//                                      in one colour, same placement (Android
//                                      13+ themed icons use only its alpha)
//   assets/splash-icon.png             1024×1024, transparent: light splash
//   assets/splash-icon-dark.png        1024×1024, transparent: dark splash
//   assets/favicon.png                 48×48, opaque: as icon.png
//
// The mark (option B) is defined once, on a 120×120 design canvas: a T of two
// round-capped strokes (width 12) and two round-capped diagonal accents
// (width 7). Each asset scales it around the canvas centre (60, 60), where
// its farthest point is 44 units away. Edges are anti-aliased from the exact
// distance to each stroke (about one pixel wide). Colours are composited in
// sRGB.
//
// Passing a folder writes the files there instead: `node … <folder>`.

import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// The mark and its colours.
// ---------------------------------------------------------------------------

export const DESIGN_CENTER = [60, 60];

// Main T strokes and accent strokes, in design units.
export const MAIN_STROKES = [
  { from: [29, 38], to: [91, 38], width: 12 },
  { from: [60, 38], to: [60, 89], width: 12 },
];
export const ACCENT_STROKES = [
  { from: [29, 79], to: [42, 66], width: 7 },
  { from: [78, 67], to: [92, 53], width: 7 },
];

// The farthest point of the mark from DESIGN_CENTER, in design units.
export function markRadius() {
  let radius = 0;
  for (const stroke of [...MAIN_STROKES, ...ACCENT_STROKES]) {
    for (const [x, y] of [stroke.from, stroke.to]) {
      const d = Math.hypot(x - DESIGN_CENTER[0], y - DESIGN_CENTER[1]);
      radius = Math.max(radius, d + stroke.width / 2);
    }
  }
  return radius;
}

export const COLORS = {
  indigo: '#4F46E5', // light accent (app theme)
  lightIndigo: '#8B8CF8', // dark accent (app theme)
  white: '#FFFFFF',
  accentOnIndigo: '#C7D2FE', // approved accent on the indigo icon
  lightBackground: '#FAFAF7', // light splash background (app theme)
  darkBackground: '#0F0F10', // dark splash background (app theme)
  // Splash accents: like the icon, a step from the T towards the background.
  accentOnLight: '#818CF8',
  accentOnDark: '#6366F1',
};

// Fraction of the adaptive safe radius the mark may reach (a small margin
// keeps the anti-aliased edge inside too).
const ADAPTIVE_FILL = 0.9;
// Adaptive icon layer: 108 dp; safe circle: 66 dp diameter.
export const ADAPTIVE_SAFE_RADIUS_FRACTION = 33 / 108;
// Splash: the mark reaches 85% of the image's inscribed circle. The image is
// shown 160 dp wide inside Android 12's 192 dp icon circle, so the whole
// image circle is visible.
const SPLASH_FILL = 0.85;

// ---------------------------------------------------------------------------
// Drawing.
// ---------------------------------------------------------------------------

function parseHex(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(
    (c) => c / 255,
  );
}

// A square canvas of premultiplied RGBA floats (0–1).
export function createCanvas(size) {
  return { size, data: new Float64Array(size * size * 4) };
}

export function fill(canvas, hex) {
  const [r, g, b] = parseHex(hex);
  for (let i = 0; i < canvas.data.length; i += 4) {
    canvas.data[i] = r;
    canvas.data[i + 1] = g;
    canvas.data[i + 2] = b;
    canvas.data[i + 3] = 1;
  }
}

// Distance from (px, py) to the segment a–b.
function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared),
        );
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Draws round-capped strokes (design units) as one layer of `hex`: each
// pixel's coverage is the largest of the strokes' coverages, so overlapping
// strokes of one layer don't double their edges. `place` maps design units
// to pixels: { scale, cx, cy } puts DESIGN_CENTER at (cx, cy).
export function drawStrokes(canvas, strokes, hex, place) {
  const [r, g, b] = parseHex(hex);
  const toPixel = ([x, y]) => [
    place.cx + (x - DESIGN_CENTER[0]) * place.scale,
    place.cy + (y - DESIGN_CENTER[1]) * place.scale,
  ];
  const shapes = strokes.map((stroke) => ({
    a: toPixel(stroke.from),
    b: toPixel(stroke.to),
    half: (stroke.width / 2) * place.scale,
  }));
  const { size, data } = canvas;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let coverage = 0;
      for (const shape of shapes) {
        const d =
          segmentDistance(x + 0.5, y + 0.5, shape.a, shape.b) - shape.half;
        coverage = Math.max(coverage, Math.max(0, Math.min(1, 0.5 - d)));
      }
      if (coverage === 0) continue;
      const i = (y * size + x) * 4;
      const keep = 1 - coverage;
      data[i] = r * coverage + data[i] * keep;
      data[i + 1] = g * coverage + data[i + 1] * keep;
      data[i + 2] = b * coverage + data[i + 2] * keep;
      data[i + 3] = coverage + data[i + 3] * keep;
    }
  }
}

// The whole mark: accents first, then the T.
export function drawMark(canvas, place, mainHex, accentHex) {
  drawStrokes(canvas, ACCENT_STROKES, accentHex, place);
  drawStrokes(canvas, MAIN_STROKES, mainHex, place);
}

// Places the mark at the centre of a canvas of `size` pixels so that its
// farthest point is `radius` pixels from the centre.
export function placeAt(size, radius) {
  return { scale: radius / markRadius(), cx: size / 2, cy: size / 2 };
}

// ---------------------------------------------------------------------------
// PNG encoding (8-bit RGBA, or RGB when opaque; no filtering; zlib level 9).
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'ascii');
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

// 8-bit straight (not premultiplied) RGBA bytes.
export function toBytes(canvas) {
  const out = new Uint8Array(canvas.size * canvas.size * 4);
  const { data } = canvas;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    const a = Math.round(alpha * 255);
    if (a === 0) continue;
    for (let c = 0; c < 3; c++) {
      out[i + c] = Math.round(Math.min(1, data[i + c] / alpha) * 255);
    }
    out[i + 3] = a;
  }
  return out;
}

export function encodePng(canvas, { opaque }) {
  const { size } = canvas;
  const rgba = toBytes(canvas);
  const channels = opaque ? 3 : 4;
  const raw = Buffer.alloc(size * (size * channels + 1));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      raw[o++] = rgba[i];
      raw[o++] = rgba[i + 1];
      raw[o++] = rgba[i + 2];
      if (!opaque) raw[o++] = rgba[i + 3];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = opaque ? 2 : 6; // RGB or RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// The assets.
// ---------------------------------------------------------------------------

// The legacy icon and favicon: the reference design, full bleed.
function squareIcon(size) {
  const canvas = createCanvas(size);
  fill(canvas, COLORS.indigo);
  drawMark(
    canvas,
    { scale: size / 120, cx: size / 2, cy: size / 2 },
    COLORS.white,
    COLORS.accentOnIndigo,
  );
  return canvas;
}

const adaptivePlace = (size) =>
  placeAt(size, size * ADAPTIVE_SAFE_RADIUS_FRACTION * ADAPTIVE_FILL);

function adaptiveForeground(size) {
  const canvas = createCanvas(size);
  drawMark(canvas, adaptivePlace(size), COLORS.white, COLORS.accentOnIndigo);
  return canvas;
}

function monochrome(size) {
  const canvas = createCanvas(size);
  drawMark(canvas, adaptivePlace(size), COLORS.white, COLORS.white);
  return canvas;
}

function splash(size, mainHex, accentHex) {
  const canvas = createCanvas(size);
  drawMark(canvas, placeAt(size, (size / 2) * SPLASH_FILL), mainHex, accentHex);
  return canvas;
}

// Every asset: [file name, render(), opaque].
export const ASSETS = [
  ['icon.png', () => squareIcon(1024), true],
  ['android-icon-foreground.png', () => adaptiveForeground(1024), false],
  ['android-icon-monochrome.png', () => monochrome(1024), false],
  [
    'splash-icon.png',
    () => splash(1024, COLORS.indigo, COLORS.accentOnLight),
    false,
  ],
  [
    'splash-icon-dark.png',
    () => splash(1024, COLORS.lightIndigo, COLORS.accentOnDark),
    false,
  ],
  ['favicon.png', () => squareIcon(48), true],
];

export function generate(folder) {
  mkdirSync(folder, { recursive: true });
  for (const [name, render, opaque] of ASSETS) {
    writeFileSync(path.join(folder, name), encodePng(render(), { opaque }));
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../..',
  );
  const folder = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(root, 'assets');
  generate(folder);
  console.log(`Wrote ${ASSETS.length} files to ${folder}`);
}
