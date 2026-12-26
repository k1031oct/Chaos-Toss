import * as THREE from 'three';
import type { ThemeTime } from '../../data/ThemeData';
import { createOffscreen } from '../fx/TextureKit';
import { seededRandom } from '../fx/SeededNoise';
import { fbmField } from './Surfaces';

/** 時間帯ごとの空の色（天頂・中ほど・地平線・雲の明るい側・雲の影） */
export const SKY: Readonly<Record<ThemeTime, { zenith: string; mid: string; horizon: string; cloud: string; shade: string }>> = {
  morning: { zenith: '#4d86c4', mid: '#8fb9de', horizon: '#dfe9ec', cloud: '#ffffff', shade: '#a9bacb' },
  noon: { zenith: '#3b78bd', mid: '#7eb0dd', horizon: '#d6e6ee', cloud: '#ffffff', shade: '#a7b8c8' },
  afternoon: { zenith: '#5b8dbb', mid: '#94bbd6', horizon: '#f0e0c0', cloud: '#fff4dd', shade: '#b0a99f' },
  sunset: { zenith: '#4a5a86', mid: '#c98a78', horizon: '#ffc27a', cloud: '#ffd0a0', shade: '#7d5f70' }
};

const cache = new Map<string, THREE.CanvasTexture>();

/** 雲のある空。横は継ぎ目なし、下端が地平線 */
export function skyTexture(time: ThemeTime): THREE.CanvasTexture {
  const hit = cache.get(time);
  if (hit) return hit;
  const W = 512;
  const H = 256;
  const { canvas, ctx } = createOffscreen(W, H);
  const c = SKY[time];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, c.zenith);
  g.addColorStop(0.55, c.mid);
  g.addColorStop(1, c.horizon);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const n = 256;
  const f = fbmField(n, 4, 7, 211);
  const img = ctx.getImageData(0, 0, W, H);
  const light = new THREE.Color(c.cloud).convertLinearToSRGB();
  const shade = new THREE.Color(c.shade).convertLinearToSRGB();
  const at = (x: number, y: number): number => f[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
  for (let y = 0; y < H; y++) {
    // 地平線に近いほど雲は平たく見える
    const v = y / H;
    const sy = Math.round(230 / (1.12 - v));
    for (let x = 0; x < W; x++) {
      const d = at(x, sy);
      const a = Math.max(0, Math.min(1, (d - 0.57) * 4.4)) * (0.9 - v * 0.45);
      if (a <= 0) continue;
      const lit = Math.max(0, Math.min(1, 0.55 + (d - at(x + 5, sy - 10)) * 3.2));
      const i = (y * W + x) * 4;
      const r = (shade.r + (light.r - shade.r) * lit) * 255;
      const gg = (shade.g + (light.g - shade.g) * lit) * 255;
      const b = (shade.b + (light.b - shade.b) * lit) * 255;
      img.data[i] += (r - img.data[i]) * a;
      img.data[i + 1] += (gg - img.data[i + 1]) * a;
      img.data[i + 2] += (b - img.data[i + 2]) * a;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  cache.set(time, t);
  return t;
}

/** 植え込み・木立（透明背景の葉の茂り）。横は継ぎ目なし */
let foliage: THREE.CanvasTexture | null = null;
export function foliageTexture(): THREE.CanvasTexture {
  if (foliage) return foliage;
  const W = 1024;
  const H = 512;
  const { canvas, ctx } = createOffscreen(W, H);
  const rnd = seededRandom(404);
  interface Clump {
    x: number;
    y: number;
    r: number;
  }
  const clumps: Clump[] = [];
  for (let i = 0; i < 110; i++) {
    const r = 34 + rnd() * 62;
    const x = rnd() * W;
    const top = H * (0.2 + 0.16 * Math.sin((x / W) * 6.283 * 2) + 0.07 * Math.sin((x / W) * 6.283 * 5));
    clumps.push({ x, y: top + r * 0.8 + rnd() * (H - top), r });
  }
  clumps.sort((a, b) => a.y - b.y);
  // 茂みの奥（葉のすき間から空が抜けないように）
  ctx.fillStyle = 'rgb(40,56,32)';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, H * (0.34 + 0.16 * Math.sin((x / W) * 6.283 * 2) + 0.07 * Math.sin((x / W) * 6.283 * 5)) + 52);
  ctx.lineTo(W, H);
  ctx.fill();
  const leaf = (x: number, y: number, s: number): void => {
    for (const ox of [0, W, -W]) {
      if (x + ox < -20 || x + ox > W + 20) continue;
      ctx.beginPath();
      ctx.ellipse(x + ox, y, s, s * 0.5, rnd() * 3.14, 0, 6.283);
      ctx.fill();
    }
  };
  for (const c of clumps) {
    const n = Math.round(c.r * 7);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * c.r;
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d * 0.8;
      // 上から光が当たる：茂みの上側ほど明るい葉
      const lit = Math.max(0, Math.min(1, 0.42 - dy / c.r * 0.55 + (rnd() - 0.5) * 0.5)) * (i / n * 0.6 + 0.4);
      ctx.fillStyle = `rgb(${Math.round(38 + lit * 98)},${Math.round(56 + lit * 104)},${Math.round(30 + lit * 52)})`;
      leaf(c.x + dx, c.y + dy, 2.5 + rnd() * 4);
    }
  }
  foliage = new THREE.CanvasTexture(canvas);
  foliage.colorSpace = THREE.SRGBColorSpace;
  foliage.wrapS = THREE.RepeatWrapping;
  foliage.anisotropy = 2;
  return foliage;
}

/** 金網フェンス（透明背景） */
let chain: THREE.CanvasTexture | null = null;
export function chainLinkTexture(): THREE.CanvasTexture {
  if (chain) return chain;
  const { canvas, ctx } = createOffscreen(64, 64);
  ctx.lineCap = 'square';
  for (const [col, w] of [['#3c4245', 6], ['#aeb6b8', 3]] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(-8, -8);
    ctx.lineTo(72, 72);
    ctx.moveTo(72, -8);
    ctx.lineTo(-8, 72);
    ctx.stroke();
  }
  chain = new THREE.CanvasTexture(canvas);
  chain.colorSpace = THREE.SRGBColorSpace;
  chain.wrapS = chain.wrapT = THREE.RepeatWrapping;
  chain.anisotropy = 4;
  return chain;
}

/** 黒板：消し跡・チョークの粉・板書（図形だけ、文字なし） */
let board: THREE.CanvasTexture | null = null;
export function blackboardTexture(): THREE.CanvasTexture {
  if (board) return board;
  const W = 1024;
  const H = 384;
  const { canvas, ctx } = createOffscreen(W, H);
  const rnd = seededRandom(77);
  ctx.fillStyle = '#2b4a3c';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const l = 90 + rnd() * 260;
    ctx.strokeStyle = `rgba(225,235,225,${0.012 + rnd() * 0.03})`;
    ctx.lineWidth = 26 + rnd() * 34;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + l * 0.5, y - 24 + rnd() * 48, x + l, y + (rnd() - 0.5) * 60);
    ctx.stroke();
  }
  // チョーク線：かすれを点で重ねる
  const chalk = (pts: ReadonlyArray<readonly [number, number]>, col: string): void => {
    ctx.fillStyle = col;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6);
      for (let k = 0; k < n; k++) {
        ctx.globalAlpha = 0.25 + rnd() * 0.55;
        ctx.fillRect(x0 + ((x1 - x0) * k) / n + rnd() * 2.4, y0 + ((y1 - y0) * k) / n + rnd() * 2.4, 1.6, 1.6);
      }
    }
    ctx.globalAlpha = 1;
  };
  const curve = (f: (t: number) => readonly [number, number], n = 40): Array<readonly [number, number]> => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const W1 = '#f2f0e6';
  const Y1 = '#f0dc7a';
  const P1 = '#f0a8a4';
  // 紙くずの放物線の図
  chalk([[90, 300], [440, 300]], W1);
  chalk([[110, 316], [110, 90]], W1);
  chalk(curve((t) => [120 + t * 280, 290 - 700 * t * (1 - t)]), Y1);
  chalk([[384, 262], [392, 300], [424, 300], [432, 262]], W1);
  chalk([[120, 290], [170, 210], [158, 218], [170, 210], [171, 225]], P1);
  // 右：いくつかの行（読めない走り書き）
  for (let r = 0; r < 5; r++) {
    let x = 560;
    const y = 92 + r * 48;
    while (x < 880 - r * 30) {
      const w = 10 + rnd() * 18;
      chalk(curve((t) => [x + t * w, y + Math.sin(t * (7 + rnd() * 0.2)) * 9 + (rnd() - 0.5)], 8), r === 2 ? Y1 : W1);
      x += w + 6 + rnd() * 9;
    }
  }
  const dust = ctx.createLinearGradient(0, H - 70, 0, H);
  dust.addColorStop(0, 'rgba(235,238,228,0)');
  dust.addColorStop(1, 'rgba(235,238,228,0.16)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, H - 70, W, 70);
  board = new THREE.CanvasTexture(canvas);
  board.colorSpace = THREE.SRGBColorSpace;
  board.anisotropy = 4;
  return board;
}

/** 接地の影（四角いぼかし）。物が床に置かれて見えるようにする */
let blob: THREE.CanvasTexture | null = null;
export function contactTexture(): THREE.CanvasTexture {
  if (blob) return blob;
  const n = 64;
  const { canvas, ctx } = createOffscreen(n, n);
  const img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = Math.min(x, n - 1 - x) / (n * 0.3);
      const v = Math.min(y, n - 1 - y) / (n * 0.3);
      const a = Math.min(1, u) * Math.min(1, v);
      img.data[(y * n + x) * 4 + 3] = 255 * a * a * (3 - 2 * a);
    }
  }
  ctx.putImageData(img, 0, 0);
  blob = new THREE.CanvasTexture(canvas);
  return blob;
}

/** 窓から床に落ちる光（ふちのぼけた四角、桟の影つき） */
let pane: THREE.CanvasTexture | null = null;
export function lightPatchTexture(): THREE.CanvasTexture {
  if (pane) return pane;
  const { canvas, ctx } = createOffscreen(128, 128);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 128, 128);
  ctx.filter = 'blur(4px)';
  ctx.fillStyle = '#fff';
  ctx.fillRect(14, 14, 46, 100);
  ctx.fillRect(68, 14, 46, 100);
  ctx.filter = 'none';
  pane = new THREE.CanvasTexture(canvas);
  return pane;
}
