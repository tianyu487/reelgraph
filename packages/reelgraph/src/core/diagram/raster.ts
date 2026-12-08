/**
 * Raster images in diagrams (micrographs, photographs, renderings): decoding the file once, cropping,
 * colouring channels with a linear display range, and encoding the visible part as PNG.
 *
 * Pixel values are kept as stored (8 or 16 bit, or 32-bit float TIFF); the only processing is a linear
 * map of a display range to 0–255, applied to the whole image, which is what journals allow without
 * further description (no gamma, no local contrast).
 */
import { decode as decodePng, encode as encodePng, convertIndexedToRgb } from 'fast-png';
import jpeg from 'jpeg-js';
import * as utifModule from 'utif2';

// a CommonJS module: its functions are on `default` when Vite loads it as ESM, on the namespace in Node
const UTIF = ((utifModule as unknown as { default?: typeof utifModule }).default ?? utifModule) as typeof utifModule;

export class RasterError extends Error {}

export interface DecodedImage {
  width: number;
  height: number;
  /** Samples per pixel (1 gray, 2 gray+alpha, 3 RGB, 4 RGBA). */
  samples: number;
  /** 8, 16 or 32 (float). */
  bits: number;
  /** Interleaved samples, rows top to bottom. */
  data: Uint8Array | Uint16Array | Float32Array;
  format: 'png' | 'jpeg' | 'tiff';
  /** Pixel size recorded in the file (ImageJ TIFF calibration), metres. */
  filePixelSize?: { x: number; y: number };
  /** Pages in the file (TIFF stacks). */
  pages: number;
}

function bytesOf(src: string): { bytes: Uint8Array; mime: string } {
  const m = /^data:([^;,]+)?(;base64)?,/.exec(src);
  if (!m) {
    throw new RasterError(
      `图像要以 data URI 给出：import pic from './图.png?inline'（PNG、JPEG、TIFF 都可以）。这里收到的是 "${src.slice(0, 60)}${src.length > 60 ? '…' : ''}"`,
    );
  }
  const body = src.slice(m[0].length);
  if (!m[2]) return { bytes: new TextEncoder().encode(decodeURIComponent(body)), mime: m[1] ?? '' };
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime: m[1] ?? '' };
}

const METRE_PER: Record<string, number> = { m: 1, mm: 1e-3, cm: 1e-2, micron: 1e-6, um: 1e-6, 'µm': 1e-6, 'μm': 1e-6, nm: 1e-9, pm: 1e-12, a: 1e-10, 'å': 1e-10 };

function decodeTiff(bytes: Uint8Array, page: number): DecodedImage {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  let ifds: utifModule.IFD[];
  try {
    ifds = UTIF.decode(buf);
  } catch (e) {
    throw new RasterError(`TIFF 读不出来：${e instanceof Error ? e.message : String(e)}`);
  }
  // ImageJ and some writers add thumbnails/sub-IFDs; keep full-size images
  const images = ifds.filter((d) => d.t256 && d.t257);
  if (!images.length) throw new RasterError('TIFF 里没有图像');
  if (!(Number.isInteger(page) && page >= 0 && page < images.length)) throw new RasterError(`TIFF 有 ${images.length} 页，page 应在 0 到 ${images.length - 1} 之间`);
  const ifd = images[page] as utifModule.IFD & Record<string, unknown>;
  UTIF.decodeImage(buf, ifd);
  const width = ifd.width as number;
  const height = ifd.height as number;
  const tag = (t: string) => (ifd[t] as number[] | undefined)?.[0];
  const bits = tag('t258') ?? 1;
  const samples = tag('t277') ?? 1;
  const photometric = tag('t262') ?? 1;
  const sampleFormat = tag('t339') ?? 1;
  if (tag('t284') === 2 && samples > 1) throw new RasterError('不支持按通道分平面存放（PlanarConfiguration = 2）的 TIFF，请另存为普通 TIFF');
  const raw = ifd.data as Uint8Array;
  let data: Uint8Array | Uint16Array | Float32Array;
  let outBits = bits;
  let outSamples = samples;
  if (photometric === 3 || bits < 8 || ![1, 2, 3, 4].includes(samples)) {
    // palette, 1-bit and other cases: as 8-bit RGBA (colour images that carry no measured intensities)
    data = UTIF.toRGBA8(ifd);
    outBits = 8;
    outSamples = 4;
  } else if (photometric !== 0 && photometric !== 1 && photometric !== 2) {
    throw new RasterError(`不支持这种 TIFF 颜色模式（PhotometricInterpretation = ${photometric}），请另存为灰度或 RGB`);
  } else {
    // UTIF turns 16-bit samples little-endian; 32-bit floats stay in the file's byte order
    const little = bits === 16 || bytes[0] === 0x49; // 'II'
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const n = width * height * samples;
    if (bits === 8) data = raw.slice(0, n);
    else if (bits === 16 && sampleFormat !== 3) {
      const d = new Uint16Array(n);
      for (let i = 0; i < n; i++) d[i] = view.getUint16(2 * i, little);
      data = d;
    } else if (bits === 32 && sampleFormat === 3) {
      const d = new Float32Array(n);
      for (let i = 0; i < n; i++) d[i] = view.getFloat32(4 * i, little);
      data = d;
    } else throw new RasterError(`不支持 ${bits} 位${sampleFormat === 3 ? '浮点' : sampleFormat === 2 ? '有符号整数' : ''}的 TIFF（支持 8、16 位无符号整数和 32 位浮点）`);
    if (photometric === 0) {
      // WhiteIsZero: store as ordinary gray so that larger means brighter
      if (data instanceof Float32Array) throw new RasterError('不支持 WhiteIsZero 的浮点 TIFF');
      const max = bits === 8 ? 255 : 65535;
      for (let i = 0; i < data.length; i++) data[i] = max - data[i];
    }
  }
  // ImageJ calibration: XResolution = pixels per unit, the unit in ImageDescription ("unit=micron")
  let filePixelSize: DecodedImage['filePixelSize'];
  const desc = (ifd.t270 as string[] | undefined)?.[0];
  const unit = desc && /(?:^|\n)unit=([^\n\r]+)/.exec(desc)?.[1]?.trim().toLowerCase().replace(/\\u00b5/g, 'µ');
  // rationals come as [numerator, denominator] (or a plain number)
  const rational = (t: string) => {
    const v = (ifd[t] as unknown[] | undefined)?.[0];
    return Array.isArray(v) ? (v[0] as number) / (v[1] as number) : (v as number | undefined);
  };
  const xr = rational('t282');
  const yr = rational('t283');
  if (unit && unit in METRE_PER && xr && yr) filePixelSize = { x: METRE_PER[unit] / xr, y: METRE_PER[unit] / yr };
  return { width, height, samples: outSamples, bits: outBits, data, format: 'tiff', filePixelSize, pages: images.length };
}

const cache = new Map<string, DecodedImage>();

/** The image in a data URI, decoded (cached by the URI and page). */
export function decodeImage(src: string, page = 0): DecodedImage {
  const key = `${page}:${src}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { bytes, mime } = bytesOf(src);
  let img: DecodedImage;
  const sig = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  if (sig(0x89, 0x50, 0x4e, 0x47)) {
    if (page !== 0) throw new RasterError('PNG 只有一页');
    const png = decodePng(bytes);
    let data = png.data as Uint8Array | Uint16Array;
    let samples = png.channels;
    let bits = png.depth;
    if (png.palette) {
      data = convertIndexedToRgb(png) as Uint8Array;
      samples = png.palette[0].length;
      bits = 8;
    } else if (bits < 8) {
      // 1/2/4-bit gray: spread to 8 bit
      const n = png.width * png.height * samples;
      const out = new Uint8Array(n);
      const per = 8 / bits;
      const rowBytes = Math.ceil((png.width * samples * bits) / 8);
      const max = (1 << bits) - 1;
      for (let y = 0; y < png.height; y++)
        for (let x = 0; x < png.width * samples; x++) {
          const byte = (png.data as Uint8Array)[y * rowBytes + Math.floor(x / per)];
          const v = (byte >> (8 - bits * ((x % per) + 1))) & max;
          out[y * png.width * samples + x] = Math.round((v * 255) / max);
        }
      data = out;
      bits = 8;
    }
    img = { width: png.width, height: png.height, samples, bits, data, format: 'png', pages: 1 };
  } else if (sig(0xff, 0xd8, 0xff)) {
    if (page !== 0) throw new RasterError('JPEG 只有一页');
    const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: false });
    img = { width: j.width, height: j.height, samples: 3, bits: 8, data: j.data as Uint8Array, format: 'jpeg', pages: 1 };
  } else if (sig(0x49, 0x49, 0x2a, 0x00) || sig(0x4d, 0x4d, 0x00, 0x2a)) {
    img = decodeTiff(bytes, page);
  } else {
    throw new RasterError(`看不出图像格式（${mime || '未知类型'}）：支持 PNG、JPEG、TIFF`);
  }
  cache.set(key, img);
  return img;
}

/** One channel of a picture: which image (and sample), its colour (r, g, b 0–1) and the display range. */
export interface ChannelPlan {
  img: DecodedImage;
  sample: number;
  color: [number, number, number];
  lo: number;
  hi: number;
}

/**
 * The window [x0, x0 + w) × [y0, y0 + h) of the picture as RGB(A) 8-bit pixels.
 * `channels`: added together (clamped), each value mapped linearly from [lo, hi] to 0–1.
 * Without channels: the image itself (gray or colour, alpha kept), 16-bit and float by [lo, hi].
 */
export function renderWindow(
  win: { x0: number; y0: number; w: number; h: number },
  plan: { channels: ChannelPlan[] } | { img: DecodedImage; lo: number; hi: number },
): { data: Uint8Array; channels: 3 | 4 } {
  const { x0, y0, w, h } = win;
  if ('channels' in plan) {
    const out = new Uint8Array(w * h * 3);
    const acc = new Float64Array(w * h * 3);
    for (const c of plan.channels) {
      const { img, sample } = c;
      const scale = 1 / (c.hi - c.lo);
      for (let y = 0; y < h; y++) {
        const row = (y0 + y) * img.width;
        for (let x = 0; x < w; x++) {
          const v = img.data[(row + x0 + x) * img.samples + sample];
          const t = Math.min(1, Math.max(0, (v - c.lo) * scale));
          const k = (y * w + x) * 3;
          acc[k] += t * c.color[0];
          acc[k + 1] += t * c.color[1];
          acc[k + 2] += t * c.color[2];
        }
      }
    }
    for (let k = 0; k < acc.length; k++) out[k] = Math.round(Math.min(1, acc[k]) * 255);
    return { data: out, channels: 3 };
  }
  const { img } = plan;
  const alpha = img.samples === 2 || img.samples === 4;
  const colour = img.samples >= 3;
  const nc = alpha ? 4 : 3;
  const out = new Uint8Array(w * h * nc);
  const max = img.bits === 8 ? 255 : img.bits === 16 ? 65535 : 1;
  const scale = 255 / (plan.hi - plan.lo);
  const map = (v: number) => Math.round(Math.min(255, Math.max(0, (v - plan.lo) * scale)));
  for (let y = 0; y < h; y++) {
    const row = (y0 + y) * img.width;
    for (let x = 0; x < w; x++) {
      const s = (row + x0 + x) * img.samples;
      const k = (y * w + x) * nc;
      if (colour) {
        out[k] = map(img.data[s]);
        out[k + 1] = map(img.data[s + 1]);
        out[k + 2] = map(img.data[s + 2]);
      } else out[k] = out[k + 1] = out[k + 2] = map(img.data[s]);
      if (alpha) out[k + 3] = Math.round((img.data[s + img.samples - 1] / max) * 255);
    }
  }
  return { data: out, channels: nc };
}

/** PNG data URI of 8-bit pixels. */
export function pngDataUri(pixels: Uint8Array, width: number, height: number, channels: 3 | 4): string {
  const png = encodePng({ width, height, data: pixels, channels, depth: 8 });
  let bin = '';
  for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

/** The largest value of a sample type (the default display range is [0, this]). */
export function fullScale(img: DecodedImage): number {
  return img.bits === 8 ? 255 : img.bits === 16 ? 65535 : 1;
}
