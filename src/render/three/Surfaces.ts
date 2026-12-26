import * as THREE from 'three';
import { seededRandom } from '../fx/SeededNoise';

/**
 * 写実的な素材（木・レンガ・コンクリート・畳・布・金属…）をコードだけで焼き込む。画像ファイルは使わない。
 *  ・継ぎ目なしの高さマップから、色・凹凸（法線）・ツヤ（粗さ）の 3 枚を作る
 *  ・焼き込みは素材ごとに最初の 1 回だけ。毎フレームの計算は増えない
 *  ・low（スマホ）は解像度を落とし、凹凸は色に焼き込んで軽い Lambert マテリアルで描く
 */
export type SurfaceId =
  | 'soil'
  | 'grass'
  | 'concrete'
  | 'slab'
  | 'block'
  | 'brick'
  | 'plaster'
  | 'tile'
  | 'tatami'
  | 'planks'
  | 'gym'
  | 'wood'
  | 'rust'
  | 'steel'
  | 'paint'
  | 'fabric'
  | 'washi'
  | 'pegboard'
  | 'books'
  | 'facade';

export interface MaterialOptions {
  readonly color?: number | string;
  readonly roughness?: number;
  readonly metalness?: number;
  readonly bump?: number;
  readonly doubleSide?: boolean;
}

interface Texel {
  /** 高さ 0..1 */
  h: number;
  r: number;
  g: number;
  b: number;
  /** 粗さ 0..1 */
  s: number;
}

interface BakedSurface {
  readonly map: THREE.Texture;
  readonly normal: THREE.Texture | null;
  readonly rough: THREE.Texture | null;
}

type Painter = (u: number, v: number, o: Texel) => void;

/** 1 枚のテクスチャが覆う大きさ（ワールド単位）。UV は worldUV() がこの値で割って作る */
export const SURFACE_TILE: Readonly<Record<SurfaceId, number>> = {
  soil: 5,
  grass: 4,
  concrete: 5,
  slab: 5,
  block: 3.2,
  brick: 2.4,
  plaster: 4,
  tile: 4,
  tatami: 5.2,
  planks: 4,
  gym: 4,
  wood: 2,
  rust: 2,
  steel: 2,
  paint: 3,
  fabric: 1,
  washi: 3,
  pegboard: 2,
  books: 2,
  facade: 6
};

/** 近くで大きく見える・描き込みが細かい素材は解像度を上げる */
const DETAILED: ReadonlySet<SurfaceId> = new Set<SurfaceId>(['soil', 'grass', 'slab', 'tile', 'tatami', 'planks', 'gym', 'books', 'facade']);
const GLOSSY_FLOORS: ReadonlySet<SurfaceId> = new Set<SurfaceId>(['tile', 'tatami', 'planks', 'gym']);
/** 凹凸の深さ（法線マップの強さ） */
const RELIEF: Partial<Record<SurfaceId, number>> = { soil: 3.5, grass: 5, brick: 5, block: 4, tatami: 2.2, tile: 2, planks: 0.9, gym: 0.5, wood: 1.6, fabric: 2.2, books: 6, facade: 6, plaster: 0.5, pegboard: 4, washi: 0.6, paint: 0.4, steel: 0.6 };

// -----------------------------------------------------------------------------
// 継ぎ目なしノイズ（起動後の最初の 1 回だけ計算）
// -----------------------------------------------------------------------------
const F = 256;

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function fbmField(size: number, period: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 0.5;
  let sum = 0;
  let p = period;
  for (let o = 0; o < octaves && p <= size; o++) {
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * p;
      const iy = Math.floor(fy);
      let ty = fy - iy;
      ty = ty * ty * (3 - 2 * ty);
      const y1 = (iy + 1) % p;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * p;
        const ix = Math.floor(fx);
        let tx = fx - ix;
        tx = tx * tx * (3 - 2 * tx);
        const x1 = (ix + 1) % p;
        const a = hash2(ix, iy, seed + o);
        const b = hash2(x1, iy, seed + o);
        const c = hash2(ix, y1, seed + o);
        const d = hash2(x1, y1, seed + o);
        out[y * size + x] += amp * (a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty);
      }
    }
    sum += amp;
    amp *= 0.55;
    p *= 2;
  }
  // 平均 0.5 のまわりに広げておく（使う側でコントラストを決めやすいように）
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(1, (out[i] / sum - 0.5) * 1.7 + 0.5));
  return out;
}

/** 小石用：いちばん近い点までの距離（継ぎ目なし） */
function cellField(size: number, period: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * period;
      const fy = (y / size) * period;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      let best = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = (ix + i + period) % period;
          const cy = (iy + j + period) % period;
          const dx = ix + i + hash2(cx, cy, seed) - fx;
          const dy = iy + j + hash2(cx, cy, seed + 9) - fy;
          // 石の大きさにばらつきを付ける
          const d = Math.sqrt(dx * dx + dy * dy) / (0.35 + hash2(cx, cy, seed + 17) * 0.75);
          if (d < best) best = d;
        }
      }
      out[y * size + x] = Math.min(1, best);
    }
  }
  return out;
}

interface Fields {
  readonly soft: Float32Array;
  readonly fine: Float32Array;
  readonly cell: Float32Array;
}
let fields: Fields | null = null;
function noise(): Fields {
  fields ??= { soft: fbmField(F, 4, 6, 3), fine: fbmField(F, 32, 4, 41), cell: cellField(F, 14, 7) };
  return fields;
}

function sample(f: Float32Array, u: number, v: number): number {
  const x = (u - Math.floor(u)) * F;
  const y = (v - Math.floor(v)) * F;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const xa = x0 & (F - 1);
  const xb = (x0 + 1) & (F - 1);
  const ya = (y0 & (F - 1)) * F;
  const yb = ((y0 + 1) & (F - 1)) * F;
  const a = f[ya + xa];
  const c = f[yb + xa];
  return a + (f[ya + xb] - a) * tx + (c - a + (a - f[ya + xb] - c + f[yb + xb]) * tx) * ty;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const frac = (x: number): number => x - Math.floor(x);
/** 目地までの距離（0 = 目地の中心） */
const edge = (f: number): number => Math.min(f, 1 - f);

function set(o: Texel, r: number, g: number, b: number, k: number): void {
  o.r = r * k;
  o.g = g * k;
  o.b = b * k;
}

function plankPainter(rows: number, joints: number, gloss: number, contrast: number): Painter {
  const { soft, fine } = noise();
  return (u, v, o) => {
    const row = Math.floor(u * rows);
    const fu = frac(u * rows);
    const vv = v + hash2(row, 1, 5);
    const fv = frac(vv * joints);
    const id = hash2(row, Math.floor(frac(vv) * joints), 11);
    const warp = sample(soft, u * 2 + id, v + id * 3);
    // 年輪：板の幅方向に細かく、長さ方向に長く伸びる
    const ring = 0.5 + 0.5 * Math.sin((fu * 2.2 + warp * 3.2 + id * 7) * 6.283);
    const grain = sample(soft, u * 26 + id, v * 1 + id * 3);
    const pore = sample(fine, u * 13, v * 1 + id);
    const gapU = edge(fu) / rows;
    const gapV = edge(fv) / joints;
    const seam = smooth(0.0002, 0.0022, Math.min(gapU, gapV));
    const tone = 1 + (id - 0.5) * 0.34 * contrast - ring * 0.13 * contrast - (grain - 0.5) * 0.3 * contrast - (pore > 0.68 ? 0.09 * contrast : 0);
    const k = tone * (0.28 + 0.72 * seam);
    set(o, 1, 0.985 - ring * 0.03, 0.96 - ring * 0.05, k);
    o.h = seam * 0.3 + grain * 0.12;
    o.s = gloss + (1 - seam) * 0.55 + (sample(soft, u, v) - 0.5) * 0.25 + (grain - 0.5) * 0.12;
  };
}

/** 色は素材自身の色。塗り分けたい素材（wood / plaster / paint など）は白っぽく焼き、マテリアル側の color を掛ける */
function painterFor(id: SurfaceId): Painter {
  const { soft, fine, cell } = noise();
  switch (id) {
    case 'soil':
      return (u, v, o) => {
        const big = sample(soft, u, v);
        const mid = sample(soft, u * 3 + 0.3, v * 3);
        const gr = sample(fine, u * 3, v * 3);
        const c1 = sample(cell, u * 2, v * 2);
        const c2 = sample(cell, u * 5 + 0.4, v * 5 + 0.2);
        const peb = Math.max(smooth(0.5, 0.25, c1) * smooth(0.45, 0.62, mid), smooth(0.5, 0.2, c2) * 0.55 * smooth(0.35, 0.6, big));
        const k = 0.62 + big * 0.42 + (gr - 0.5) * 0.45;
        const wet = smooth(0.62, 0.8, sample(soft, u + 0.5, v + 0.2));
        set(o, 0.54 + peb * 0.03, 0.465 + peb * 0.055, 0.375 + peb * 0.085, k * (1 - wet * 0.25) * (1 + peb * 0.16));
        o.h = gr * 0.25 + mid * 0.2 + peb * 0.6;
        o.s = 0.96 - wet * 0.25;
      };
    case 'concrete':
    case 'slab':
      return (u, v, o) => {
        const big = sample(soft, u, v);
        const gr = sample(fine, u * 3, v * 3);
        const stain = sample(soft, u * 2 + 0.2, v * 1 + 0.6);
        const pit = smooth(0.84, 0.92, sample(fine, u * 5 + 0.5, v * 5)) * 0.8;
        let k = 0.78 + big * 0.26 + (gr - 0.5) * 0.16 - pit * 0.3 - smooth(0.6, 0.85, stain) * 0.16;
        // ひび
        const cr = Math.abs(sample(soft, u * 2 + 0.7, v * 2 + 0.1) - 0.5);
        const crack = smooth(0.006, 0, cr) * smooth(0.55, 0.7, big);
        k -= crack * 0.35;
        let h = 0.6 + gr * 0.12 - pit * 0.35 - crack * 0.4;
        if (id === 'slab') {
          const e = Math.min(edge(frac(u * 2)), edge(frac(v * 2))) / 2;
          const s = smooth(0.0015, 0.005, e);
          k *= 0.45 + 0.55 * s;
          h *= s;
        }
        set(o, 0.97, 0.965, 0.94, k);
        o.h = h;
        o.s = 0.9 - smooth(0.6, 0.85, stain) * 0.2;
      };
    case 'block':
      return (u, v, o) => {
        const row = Math.floor(v * 8);
        const fu = frac(u * 4 + (row % 2) * 0.5);
        const fv = frac(v * 8);
        const id2 = hash2(Math.floor(frac(u + (row % 2) * 0.125) * 4), row, 23);
        const e = Math.min(edge(fu) / 4, edge(fv) / 8);
        const s = smooth(0.002, 0.007, e);
        const gr = sample(fine, u * 3, v * 3);
        const drip = smooth(0.5, 0.85, sample(soft, u * 4, v * 1));
        set(o, 0.96, 0.95, 0.9, (0.72 + id2 * 0.14 + (gr - 0.5) * 0.35 - drip * 0.2) * (0.72 + 0.28 * s));
        o.h = s * 0.6 + gr * 0.35;
        o.s = 0.95;
      };
    case 'brick':
      return (u, v, o) => {
        const row = Math.floor(v * 10);
        const uu = u * 4 + (row % 2) * 0.5;
        const col = ((Math.floor(uu) % 4) + 4) % 4;
        const wob = (sample(fine, u * 2, v * 2) - 0.5) * 0.006;
        const e = Math.min(edge(frac(uu)) / 4, edge(frac(v * 10)) / 10) + wob;
        const s = smooth(0.004, 0.0085, e);
        const id2 = hash2(col, row, 31);
        const id3 = hash2(col, row, 57);
        const gr = sample(fine, u * 3 + id2, v * 3);
        const soot = sample(soft, u, v);
        const k = (0.62 + id2 * 0.5) * (0.8 + gr * 0.4) * (0.75 + soot * 0.4);
        // 焼きムラ：赤 〜 茶 〜 黒ずみ
        const r = 0.6 - (id3 > 0.86 ? 0.2 : 0);
        const g = 0.375 + id3 * 0.07;
        const b = 0.3 + id3 * 0.06;
        const m = 0.55 + gr * 0.25 - (1 - soot) * 0.12;
        o.r = m + (r * k - m) * s;
        o.g = m * 0.95 + (g * k - m * 0.95) * s;
        o.b = m * 0.87 + (b * k - m * 0.87) * s;
        o.h = s * 0.75 + gr * 0.22;
        o.s = 0.93;
      };
    case 'plaster':
      return (u, v, o) => {
        const gr = sample(fine, u * 4, v * 4);
        const big = sample(soft, u, v);
        const k = 0.93 + (big - 0.5) * 0.09 + (gr - 0.5) * 0.05;
        set(o, 1, 1, 0.99, k);
        o.h = gr * 0.35 + big * 0.2;
        o.s = 0.92;
      };
    case 'tile':
      return (u, v, o) => {
        const n = 6;
        const cx = Math.floor(u * n);
        const cy = Math.floor(v * n);
        const e = Math.min(edge(frac(u * n)), edge(frac(v * n))) / n;
        const s = smooth(0.0008, 0.0028, e);
        const id2 = hash2(cx, cy, 71);
        // 学校の床によくある、まだら模様のビニルタイル
        const fl = sample(soft, u * 4 + id2 * 3, v * 4 + id2 * 7);
        const sp = sample(fine, u * 3 + id2, v * 3);
        const scuff = smooth(0.62, 0.8, sample(soft, u * 2, v + 0.4));
        const k = (0.9 + (id2 - 0.5) * 0.1 + (fl - 0.5) * 0.05 - (sp > 0.74 ? 0.07 : 0) + (sp < 0.26 ? 0.04 : 0)) * (0.55 + 0.45 * s) - scuff * 0.05;
        set(o, 1, 1, 0.985, k);
        o.h = s * 0.8 + (id2 - 0.5) * 0.02;
        o.s = 0.26 + scuff * 0.3 + (1 - s) * 0.5 + (fl - 0.5) * 0.1;
      };
    case 'tatami':
      return (u, v, o) => {
        // 4 列、1 列に長さ 2 枚分（半分ずつずらす）
        const rows = 4;
        const row = Math.floor(v * rows);
        const fv = frac(v * rows);
        const uu = u * 2 + (row % 2) * 0.5;
        const fu = frac(uu);
        const id2 = hash2(Math.floor(frac(uu / 2) * 2), row, 5);
        const heri = smooth(0.03, 0.026, edge(fv));
        const joint = smooth(0.0035, 0.0012, edge(fu) / 2) + smooth(0.0035, 0.001, edge(fv) / rows);
        // い草：長手に走る細い筋と、経糸のくぼみ
        const rush = 0.5 + 0.5 * Math.sin(v * rows * 58 * 6.283);
        const warpL = Math.pow(0.5 + 0.5 * Math.cos(u * 128 * 6.283), 6);
        const fib = sample(fine, u * 2, v * 9 + id2);
        const sun = sample(soft, u, v);
        const k = 0.8 + (id2 - 0.5) * 0.14 + (rush - 0.5) * 0.16 - warpL * 0.16 + (fib - 0.5) * 0.3;
        o.r = (0.76 + sun * 0.1) * k;
        o.g = (0.74 + sun * 0.03) * k;
        o.b = (0.46 + sun * 0.03) * k;
        const thread = 0.75 + 0.25 * Math.sin(u * 400) * Math.sin(v * 900) + (fib - 0.5) * 0.4;
        o.r += (0.13 * thread - o.r) * heri;
        o.g += (0.19 * thread - o.g) * heri;
        o.b += (0.16 * thread - o.b) * heri;
        const j = 1 - Math.min(1, joint) * 0.75;
        o.r *= j;
        o.g *= j;
        o.b *= j;
        o.h = (rush * 0.3 + 0.35 - warpL * 0.2) * (1 - heri) + heri * 0.55 - Math.min(1, joint) * 0.4;
        o.s = 0.74 + heri * 0.2;
      };
    case 'planks':
      return plankPainter(14, 2, 0.42, 1);
    case 'gym':
      return plankPainter(28, 2, 0.2, 0.6);
    case 'wood':
      return (u, v, o) => {
        const warp = sample(soft, u * 1, v * 3);
        const ring = 0.5 + 0.5 * Math.sin((v * 7 + warp * 2.6) * 6.283);
        const grain = sample(soft, u * 1, v * 15);
        const pore = sample(fine, u * 1, v * 13);
        const k = 0.96 - ring * 0.13 - (grain - 0.5) * 0.3 - (pore > 0.7 ? 0.1 : 0);
        set(o, 1, 0.98 - ring * 0.025, 0.95 - ring * 0.05, k);
        o.h = 0.5 + (grain - 0.5) * 0.5 - (pore > 0.7 ? 0.15 : 0);
        o.s = 0.5 + (grain - 0.5) * 0.3;
      };
    case 'rust':
      return (u, v, o) => {
        const a = sample(soft, u * 2, v * 2);
        const gr = sample(fine, u * 3, v * 3);
        const m = smooth(0.36, 0.6, a + (gr - 0.5) * 0.45);
        const streak = sample(soft, u * 7, v * 1);
        // 煤けた鉄 → 赤さび → 橙のさび
        o.r = 0.17 + m * (0.3 + gr * 0.2);
        o.g = 0.155 + m * (0.09 + gr * 0.1);
        o.b = 0.15 + m * (0.0 + gr * 0.03);
        const k = 0.8 + streak * 0.4;
        o.r *= k;
        o.g *= k;
        o.b *= k;
        o.h = gr * 0.35 * m + a * 0.2;
        o.s = 0.5 + m * 0.42;
      };
    case 'steel':
      return (u, v, o) => {
        const line = sample(fine, u * 1, v * 16);
        const sm = sample(soft, u, v);
        set(o, 0.98, 0.99, 1, 0.9 + (line - 0.5) * 0.12);
        o.h = line * 0.12;
        o.s = 0.3 + (line - 0.5) * 0.2 + (sm - 0.5) * 0.3;
      };
    case 'paint':
      return (u, v, o) => {
        const sm = sample(soft, u, v);
        const gr = sample(fine, u * 4, v * 4);
        const wear = smooth(0.72, 0.8, sample(fine, u * 2 + 0.3, v * 2) * 0.55 + sm * 0.45);
        set(o, 1, 1, 1, 0.95 + (sm - 0.5) * 0.1 - wear * 0.1);
        o.h = gr * 0.15 - wear * 0.2;
        o.s = 0.42 + (sm - 0.5) * 0.25 + wear * 0.3;
      };
    case 'fabric':
      return (u, v, o) => {
        const a = Math.sin(u * 64 * 6.283);
        const b = Math.sin(v * 64 * 6.283);
        const over = a * b > 0 ? Math.abs(a) : Math.abs(b);
        const gr = sample(fine, u * 2, v * 2);
        const sm = sample(soft, u, v);
        set(o, 1, 1, 1, 0.78 + over * 0.16 + (gr - 0.5) * 0.18 + (sm - 0.5) * 0.12);
        o.h = over * 0.4 + sm * 0.5;
        o.s = 0.95;
      };
    case 'washi':
      return (u, v, o) => {
        const f1 = sample(fine, u * 1, v * 4);
        const f2 = sample(fine, u * 5, v * 1 + 0.4);
        const sm = sample(soft, u, v);
        const fib = Math.max(smooth(0.7, 0.85, f1), smooth(0.72, 0.85, f2));
        set(o, 1, 0.99, 0.96, 0.92 + (sm - 0.5) * 0.09 + fib * 0.06);
        o.h = fib * 0.5 + sm * 0.2;
        o.s = 0.9;
      };
    case 'pegboard':
      return (u, v, o) => {
        const n = 10;
        const d = Math.hypot(frac(u * n) - 0.5, frac(v * n) - 0.5);
        const hole = smooth(0.17, 0.13, d);
        const sm = sample(soft, u, v);
        const gr = sample(fine, u * 4, v * 4);
        const panel = smooth(0.001, 0.004, Math.min(edge(u), edge(v)));
        set(o, 1, 0.99, 0.96, (0.92 + (sm - 0.5) * 0.08 + (gr - 0.5) * 0.06) * (1 - hole * 0.8) * (0.6 + 0.4 * panel));
        o.h = (1 - hole) * panel * 0.8;
        o.s = 0.9;
      };
    default:
      return (_u, _v, o) => {
        set(o, 1, 1, 1, 1);
        o.h = 0.5;
        o.s = 0.8;
      };
  }
}

// -----------------------------------------------------------------------------
// Canvas で描いてから凹凸を起こす素材（草・本棚・校舎の外壁）
// -----------------------------------------------------------------------------
type CanvasPainter = (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, n: number) => void;

const paintGrass: CanvasPainter = (c, h, n) => {
  const rnd = seededRandom(91);
  c.fillStyle = '#4b4a2c';
  c.fillRect(0, 0, n, n);
  h.fillStyle = '#000';
  h.fillRect(0, 0, n, n);
  const { soft } = noise();
  c.lineCap = h.lineCap = 'round';
  const count = 15000;
  for (let i = 0; i < count; i++) {
    const depth = i / count;
    const x = rnd() * n;
    const y = rnd() * n;
    const thick = sample(soft, x / n, y / n);
    if (rnd() > 0.25 + thick * 1.1) continue; // 土がのぞく所
    const len = (0.012 + rnd() * 0.022) * n;
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.4;
    const dry = rnd() < 0.13;
    const l = 0.32 + depth * 0.5 + rnd() * 0.25;
    c.strokeStyle = dry ? `rgb(${150 * l + 30},${135 * l + 25},${70 * l + 10})` : `rgb(${92 * l + thick * 26},${128 * l + 18},${58 * l + 4})`;
    c.lineWidth = h.lineWidth = Math.max(1, n * 0.0022);
    const g = Math.round(60 + depth * 190);
    h.strokeStyle = `rgb(${g},${g},${g})`;
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    for (const ox of x + dx < 0 ? [0, n] : x + dx > n ? [0, -n] : [0]) {
      for (const oy of y + dy < 0 ? [0, n] : [0]) {
        for (const q of [c, h]) {
          q.beginPath();
          q.moveTo(x + ox, y + oy);
          q.quadraticCurveTo(x + ox + dx * 0.3, y + oy + dy * 0.7, x + ox + dx, y + oy + dy);
          q.stroke();
        }
      }
    }
  }
};

const paintBooks: CanvasPainter = (c, h, n) => {
  const rnd = seededRandom(23);
  c.fillStyle = '#140d08';
  c.fillRect(0, 0, n, n);
  h.fillStyle = '#000';
  h.fillRect(0, 0, n, n);
  // 使い込んだ図書の布装・紙装の色
  const cols = ['#6e2f26', '#2f4a63', '#3d5a45', '#8a6a34', '#4a3550', '#b7a98a', '#7d7466', '#27333a', '#93512f', '#c9bfa6', '#56604a', '#5e2a3a'];
  const rows = 2;
  const rh = n / rows;
  const board = rh * 0.07;
  for (let r = 0; r < rows; r++) {
    const bottom = (r + 1) * rh - board;
    let x = 0;
    while (x < n - 2) {
      const w = Math.min(n - x, rh * (0.055 + rnd() * 0.085));
      if (rnd() < 0.05) {
        x += w * 1.6; // 抜けた本
        continue;
      }
      const bh = rh * (0.6 + rnd() * 0.24);
      const col = cols[Math.floor(rnd() * cols.length)];
      const y = bottom - bh;
      c.fillStyle = col;
      c.fillRect(x, y, w - 1, bh);
      // 背の丸み
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.6)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.13)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.05)');
      g.addColorStop(1, 'rgba(0,0,0,0.65)');
      c.fillStyle = g;
      c.fillRect(x, y, w - 1, bh);
      // 箔押しの線と題名らしき帯、図書ラベル
      c.fillStyle = rnd() < 0.5 ? 'rgba(214,178,96,0.65)' : 'rgba(235,228,208,0.5)';
      c.fillRect(x + w * 0.15, y + bh * 0.1, w * 0.65, Math.max(1, rh * 0.008));
      c.fillRect(x + w * 0.15, y + bh * 0.14, w * 0.65, Math.max(1, rh * 0.004));
      const tw = w * 0.22;
      for (let k = 0; k < 5; k++) if (rnd() < 0.85) c.fillRect(x + w * 0.4, y + bh * (0.22 + k * 0.075), tw, bh * 0.045);
      c.fillStyle = 'rgba(232,226,208,0.85)';
      c.fillRect(x + w * 0.12, y + bh * 0.8, w * 0.72, bh * 0.1);
      const hg = h.createLinearGradient(x, 0, x + w, 0);
      hg.addColorStop(0, '#222');
      hg.addColorStop(0.35, '#aaa');
      hg.addColorStop(0.65, '#aaa');
      hg.addColorStop(1, '#222');
      h.fillStyle = hg;
      h.fillRect(x, y, w - 1, bh);
      x += w;
    }
    // 棚の影と棚板
    const sh = c.createLinearGradient(0, r * rh, 0, r * rh + rh * 0.42);
    sh.addColorStop(0, 'rgba(0,0,0,0.85)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sh;
    c.fillRect(0, r * rh, n, rh * 0.42);
    const bg = c.createLinearGradient(0, bottom, 0, bottom + board);
    bg.addColorStop(0, '#8a6440');
    bg.addColorStop(1, '#5a3c22');
    c.fillStyle = bg;
    c.fillRect(0, bottom, n, board);
    c.fillStyle = 'rgba(40,20,8,0.25)';
    for (let k = 0; k < 5; k++) c.fillRect(0, bottom + rnd() * board, n, 1);
    h.fillStyle = '#fff';
    h.fillRect(0, bottom, n, board);
  }
};

const paintFacade: CanvasPainter = (c, h, n) => {
  const { soft, fine } = noise();
  const img = c.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const v = y / n;
      const drip = smooth(0.52, 0.85, sample(soft, u * 6, v));
      const k = 0.86 + (sample(soft, u, v) - 0.5) * 0.12 + (sample(fine, u * 3, v * 3) - 0.5) * 0.1 - drip * 0.13;
      const i = (y * n + x) * 4;
      img.data[i] = 226 * k;
      img.data[i + 1] = 219 * k;
      img.data[i + 2] = 202 * k;
      img.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  h.fillStyle = '#999';
  h.fillRect(0, 0, n, n);
  // 1 タイル = 2 列 × 2 階の引き違い窓
  for (let r = 0; r < 2; r++) {
    c.fillStyle = 'rgba(60,54,44,0.35)';
    c.fillRect(0, r * n * 0.5, n, n * 0.006);
    for (let i = 0; i < 2; i++) {
      const x = (i + 0.2) * n * 0.5;
      const y = (r + 0.24) * n * 0.5;
      const w = n * 0.3;
      const hh = n * 0.25;
      c.fillStyle = 'rgba(40,34,26,0.45)';
      c.fillRect(x - n * 0.012, y - n * 0.014, w + n * 0.024, n * 0.014);
      const g = c.createLinearGradient(x, y, x + w * 0.6, y + hh);
      g.addColorStop(0, '#5f7d90');
      g.addColorStop(0.45, '#a9c2cc');
      g.addColorStop(0.55, '#4c6472');
      g.addColorStop(1, '#2d3d47');
      c.fillStyle = g;
      c.fillRect(x, y, w, hh);
      c.fillStyle = 'rgba(224,214,188,0.55)';
      c.fillRect(x, y, w * 0.13, hh);
      c.fillRect(x + w * 0.87, y, w * 0.13, hh);
      c.strokeStyle = '#8d9496';
      c.lineWidth = n * 0.008;
      c.strokeRect(x, y, w, hh);
      c.beginPath();
      c.moveTo(x + w / 2, y);
      c.lineTo(x + w / 2, y + hh);
      c.stroke();
      c.fillStyle = '#c7c1b0';
      c.fillRect(x - n * 0.012, y + hh, w + n * 0.024, n * 0.013);
      // 窓下の雨だれ
      const d = c.createLinearGradient(0, y + hh, 0, y + hh + n * 0.12);
      d.addColorStop(0, 'rgba(70,62,48,0.38)');
      d.addColorStop(1, 'rgba(70,62,48,0)');
      c.fillStyle = d;
      c.fillRect(x, y + hh + n * 0.013, n * 0.02, n * 0.12);
      c.fillRect(x + w - n * 0.02, y + hh + n * 0.013, n * 0.02, n * 0.12);
      h.fillStyle = '#111';
      h.fillRect(x, y, w, hh);
      h.fillStyle = '#fff';
      h.fillRect(x - n * 0.012, y + hh, w + n * 0.024, n * 0.013);
    }
  }
};

const CANVAS_PAINTERS: Partial<Record<SurfaceId, CanvasPainter>> = { grass: paintGrass, books: paintBooks, facade: paintFacade };

function canvas2d(n: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('offscreen 2D context unavailable');
  return ctx;
}

function dataTexture(data: Uint8Array, n: number, srgb: boolean, aniso: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** 高さ → 法線（継ぎ目なし） */
export function normalFromHeight(h: Float32Array, n: number, strength: number): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  const k = strength * (n / 512);
  for (let y = 0; y < n; y++) {
    const yu = ((y + 1) % n) * n;
    const yd = ((y + n - 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const dx = (h[y * n + ((x + n - 1) % n)] - h[y * n + ((x + 1) % n)]) * k;
      const dy = (h[yd + x] - h[yu + x]) * k;
      const l = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * n + x) * 4;
      out[i] = dx * l + 127.5;
      out[i + 1] = dy * l + 127.5;
      out[i + 2] = l + 127.5;
      out[i + 3] = 255;
    }
  }
  return out;
}

export class SurfaceLib {
  private readonly baked = new Map<SurfaceId, BakedSurface>();
  private readonly materials = new Map<string, THREE.Material>();
  /** 周囲が映り込む素材（金属・塗装のツヤ）。ざらついた素材には使わず、画素あたりの計算を減らす */
  private readonly shiny: THREE.MeshStandardMaterial[] = [];
  private env: THREE.Texture | null = null;

  public constructor(
    private readonly high: boolean,
    private readonly maxAnisotropy: number
  ) {}

  /** 素材 + 色などの組み合わせごとに 1 つだけ作って使い回す（ステージを替えても捨てない） */
  public material(id: SurfaceId, opt: MaterialOptions = {}): THREE.Material {
    const key = `${id}|${opt.color ?? ''}|${opt.roughness ?? ''}|${opt.metalness ?? ''}|${opt.bump ?? ''}|${opt.doubleSide ? 2 : 1}`;
    let m = this.materials.get(key);
    if (m) return m;
    const b = this.bake(id);
    const color = new THREE.Color(opt.color ?? 0xffffff);
    const side = opt.doubleSide ? THREE.DoubleSide : THREE.FrontSide;
    if (this.high) {
      const s = opt.bump ?? 1;
      const shiny = (opt.metalness ?? 0) > 0.2 || id === 'steel' || id === 'paint';
      const glossy = shiny || GLOSSY_FLOORS.has(id) || id === 'wood';
      const std = new THREE.MeshStandardMaterial({
        map: b.map,
        normalMap: b.normal,
        normalScale: new THREE.Vector2(s, s),
        roughnessMap: glossy ? b.rough : null,
        roughness: opt.roughness ?? (glossy ? 1 : 0.92),
        metalness: opt.metalness ?? 0,
        color,
        side
      });
      if (shiny) {
        std.envMap = this.env;
        this.shiny.push(std);
      }
      m = std;
    } else {
      m = new THREE.MeshLambertMaterial({ map: b.map, color, side });
    }
    this.materials.set(key, m);
    return m;
  }

  /** 今の部屋を写した環境マップを、ツヤのある素材へ渡す */
  public setEnvironment(env: THREE.Texture | null): void {
    this.env = env;
    for (const m of this.shiny) {
      if (Boolean(m.envMap) !== Boolean(env)) m.needsUpdate = true;
      m.envMap = env;
    }
  }

  private bake(id: SurfaceId): BakedSurface {
    let b = this.baked.get(id);
    if (b) return b;
    const n = this.high ? (DETAILED.has(id) ? 1024 : 512) : DETAILED.has(id) ? 512 : 256;
    const h = new Float32Array(n * n);
    const col = new Uint8Array(n * n * 4);
    const rn = n / 2;
    const rough = new Uint8Array(rn * rn * 4);
    const cp = CANVAS_PAINTERS[id];
    if (cp) {
      const c = canvas2d(n);
      const hc = canvas2d(n);
      cp(c, hc, n);
      const cd = c.getImageData(0, 0, n, n).data;
      const hd = hc.getImageData(0, 0, n, n).data;
      // Canvas は上が先頭、テクスチャは下が先頭
      for (let y = 0; y < n; y++) {
        const src = (n - 1 - y) * n * 4;
        col.set(cd.subarray(src, src + n * 4), y * n * 4);
        for (let x = 0; x < n; x++) h[y * n + x] = hd[src + x * 4] / 255;
      }
      for (let i = 0; i < rn * rn; i++) {
        rough[i * 4 + 1] = 215;
        rough[i * 4 + 3] = 255;
      }
    } else {
      const paint = painterFor(id);
      const o: Texel = { h: 0, r: 0, g: 0, b: 0, s: 0 };
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          paint((x + 0.5) / n, (y + 0.5) / n, o);
          const i = y * n + x;
          h[i] = o.h;
          col[i * 4] = Math.max(0, Math.min(255, o.r * 255));
          col[i * 4 + 1] = Math.max(0, Math.min(255, o.g * 255));
          col[i * 4 + 2] = Math.max(0, Math.min(255, o.b * 255));
          col[i * 4 + 3] = 255;
          if (!(x & 1) && !(y & 1)) {
            const j = ((y >> 1) * rn + (x >> 1)) * 4;
            rough[j + 1] = Math.max(10, Math.min(255, o.s * 255));
            rough[j + 3] = 255;
          }
        }
      }
    }
    const relief = RELIEF[id] ?? 2;
    const aniso = Math.min(this.high ? 8 : 2, this.maxAnisotropy);
    if (!this.high) {
      // 法線マップの代わりに、斜め上からの光を色へ焼き込む
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const d = (h[y * n + x] - h[((y + 1) % n) * n + ((x + 1) % n)]) * relief * 0.22;
          const k = Math.max(0.6, Math.min(1.35, 1 + d));
          const i = (y * n + x) * 4;
          for (let c = 0; c < 3; c++) col[i + c] = Math.min(255, col[i + c] * k);
        }
      }
    }
    b = {
      map: dataTexture(col, n, true, aniso),
      normal: this.high ? dataTexture(normalFromHeight(h, n, relief), n, false, aniso) : null,
      rough: this.high ? dataTexture(rough, rn, false, 1) : null
    };
    this.baked.set(id, b);
    return b;
  }
}
