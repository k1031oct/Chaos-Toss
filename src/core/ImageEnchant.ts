/**
 * 取り込んだ画像から特殊効果を決める（仕様書 §6）
 * プロトタイプは Math.random() を混ぜていたが、同じ画像なら必ず同じ効果になるよう
 * ピクセル列の FNV-1a ハッシュだけで決める。
 */
import { IMAGE_ENCHANTS, type EnchantId } from '../data/PaperCatalog';

/** 画像の最大面積（160×160 相当。縦横比は維持） */
export const IMAGE_MAX_AREA = 25600;
export const IMAGE_MIN_SIDE = 24;

export function fitImageSize(w: number, h: number): { w: number; h: number } {
  const area = Math.max(1, w * h);
  const s = area > IMAGE_MAX_AREA ? Math.sqrt(IMAGE_MAX_AREA / area) : 1;
  return { w: Math.max(IMAGE_MIN_SIDE, Math.round(w * s)), h: Math.max(IMAGE_MIN_SIDE, Math.round(h * s)) };
}

export function hashPixels(data: ArrayLike<number>, w: number, h: number): number {
  let hash = 0x811c9dc5;
  const step = Math.max(4, Math.floor(data.length / 4096) * 4);
  for (let i = 0; i < data.length; i += step) {
    hash ^= data[i] | (data[i + 1] << 8) | (data[i + 2] << 16);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  hash ^= w * 73856093;
  hash = Math.imul(hash, 0x01000193) >>> 0;
  hash ^= h * 19349663;
  hash = Math.imul(hash, 0x01000193) >>> 0;
  return hash >>> 0;
}

export function enchantFromPixels(data: ArrayLike<number>, w: number, h: number): EnchantId {
  return IMAGE_ENCHANTS[hashPixels(data, w, h) % IMAGE_ENCHANTS.length].id;
}

export function averageColor(data: ArrayLike<number>): { r: number; g: number; b: number } {
  let r = 0, g = 0, b = 0, n = 0;
  const step = Math.max(4, Math.floor(data.length / 400) * 4);
  for (let i = 0; i < data.length; i += step) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    n++;
  }
  n = Math.max(1, n);
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}
