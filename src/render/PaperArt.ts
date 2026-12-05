/**
 * 紙ごとの見た目：平らなときの輪郭（切り抜き形）と、印刷・模様のテクスチャ。
 * 2D（WorldRenderer2D・HUD のサムネイル）と 3D（CrumpleMesh・TossWorld3D）の両方がここを使うので、
 * どちらの表示でも同じ紙は同じ形・同じ柄になる。見た目だけで物理には使わない。
 *
 * 紙の座標：中心 0、横 ±SHEET_HALF_W、縦 ±SHEET_HALF_H（上が +）。単位は紙くずの半径。
 * テクスチャ（TEX_W×TEX_H）は紙の長方形全体に貼り、輪郭で切り抜く。
 */
import type { AnimalTemplate, PaperCut, PaperMaterial } from '../data/PaperCatalog';
import { createOffscreen } from './fx/TextureKit';
import { seededRandom } from './fx/SeededNoise';

export const SHEET_HALF_W = 1.25;
export const SHEET_HALF_H = 1.6;
export const TEX_W = 256;
export const TEX_H = 328;

// -----------------------------------------------------------------------------
// 輪郭（切り抜き形）
// -----------------------------------------------------------------------------
type Pt = [number, number];

const tri = (v: number): number => 1 - Math.abs(((v % 1) + 1) % 1 * 2 - 1);

/** 長方形の4辺を歩きながら、辺ごとに内側へずらして輪郭を作る（side: 0上 1右 2下 3左、t: 0→1） */
function rectWalk(w: number, h: number, n: number, off: (side: number, t: number) => number): Pt[] {
  const pts: Pt[] = [];
  const corners: Pt[] = [
    [-w, h],
    [w, h],
    [w, -h],
    [-w, -h]
  ];
  const normals: Pt[] = [
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 0]
  ];
  for (let s = 0; s < 4; s++) {
    const a = corners[s];
    const b = corners[(s + 1) % 4];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const o = off(s, t);
      pts.push([a[0] + (b[0] - a[0]) * t + normals[s][0] * o, a[1] + (b[1] - a[1]) * t + normals[s][1] * o]);
    }
  }
  return pts;
}

function polar(n: number, r: (a: number, i: number) => number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r(a, i);
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return pts;
}

/** 角の丸い長方形（スーパー楕円） */
const superR = (a: number, w: number, h: number, p: number): number =>
  Math.pow(Math.pow(Math.abs(Math.cos(a)) / w, p) + Math.pow(Math.abs(Math.sin(a)) / h, p), -1 / p);

function cutPolygon(cut: PaperCut): Pt[] {
  const W = SHEET_HALF_W - 0.03;
  const H = SHEET_HALF_H - 0.03;
  const rnd = seededRandom(cut.length * 7919 + cut.charCodeAt(0) * 31);
  switch (cut) {
    case 'rect':
      return polar(128, (a) => superR(a, W, H, 30));
    case 'soft':
      return polar(128, (a) => superR(a, W - 0.03, H - 0.04, 4.5) * (1 + 0.022 * Math.sin(a * 9)));
    case 'rounded':
      return polar(128, (a) => superR(a, W, H, 8));
    case 'punched':
      return polar(128, (a) => superR(a, W, H, 16));
    case 'square':
      return polar(128, (a) => superR(a, 1.16, 1.16, 24));
    case 'torn': {
      // 上の辺をビリッと破った
      let prev = 0.06;
      return rectWalk(W, H, 30, (s) => {
        if (s !== 0) return 0;
        prev = prev * 0.45 + (0.03 + rnd() * 0.16) * 0.55;
        return prev;
      });
    }
    case 'deckle':
      // 和紙の耳（漉いたままの、毛羽立った縁）
      return rectWalk(W, H, 26, () => 0.015 + rnd() * 0.06);
    case 'spiral':
      // リングノートから破った：左の辺に穴の跡のギザギザ
      return rectWalk(W, H, 36, (s, t) => (s === 3 ? 0.06 + 0.09 * Math.abs(Math.sin(t * Math.PI * 9)) + rnd() * 0.03 : 0));
    case 'receipt':
      // 細長く、上下はミシン目でちぎった山形
      return rectWalk(0.8, H, 28, (s, t) => (s === 0 || s === 2 ? 0.07 * tri(t * 7) : 0));
    case 'fold': {
      // 右上の角を折った（ドッグイヤー）
      const c = 0.42;
      return [
        [-W, H],
        [W - c, H],
        [W, H - c],
        [W, -H],
        [-W, -H]
      ];
    }
    case 'star':
      return polar(160, (a) => 0.98 + 0.24 * Math.cos(5 * (a - Math.PI / 2)));
    case 'ticket':
      // 左右の真ん中に丸い切り欠き
      return rectWalk(W, H, 40, (s, t) => {
        if (s !== 1 && s !== 3) return 0;
        const y = (t - 0.5) * 2 * H;
        const nr = 0.24;
        return Math.abs(y) < nr ? Math.sqrt(nr * nr - y * y) : 0;
      });
    case 'heart': {
      const pts: Pt[] = [];
      for (let i = 0; i < 160; i++) {
        const t = (i / 160) * Math.PI * 2;
        const x = 16 * Math.pow(Math.sin(t), 3);
        const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        pts.push([(x / 16) * W, ((y + 2.5) / 15) * (H * 0.92)]);
      }
      return pts;
    }
    case 'pinking':
      // ピンキングばさみのギザギザ
      return rectWalk(W, H, 44, (_s, t) => 0.06 * tri(t * 11));
    case 'scallop':
      // レースの丸い縁
      return polar(240, (a) => 1.1 + 0.1 * Math.abs(Math.sin(a * 10)));
    case 'candy':
      // 包み紙：左右の端がねじったギザギザ
      return rectWalk(W, 1.0, 36, (s, t) => (s === 1 || s === 3 ? 0.1 * tri(t * 6) : 0));
    case 'jagged':
      // 手でちぎった不揃いの多角形
      return polar(22, (a) => superR(a, W, H, 6) * (0.86 + rnd() * 0.14));
  }
}

const RADIUS_STEPS = 256;
const radiusTables = new Map<PaperCut, Float32Array>();

/** 原点から角度 a の向きに、輪郭までの距離（多角形との交点） */
function rayToPolygon(pts: Pt[], a: number): number {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  let best = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (p[0] * ey - p[1] * ex) / den;
    const u = (p[0] * dy - p[1] * dx) / den;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && t > best) best = t;
  }
  return best || 1;
}

function radiusTable(cut: PaperCut): Float32Array {
  let tab = radiusTables.get(cut);
  if (!tab) {
    const pts = cutPolygon(cut);
    tab = new Float32Array(RADIUS_STEPS);
    for (let i = 0; i < RADIUS_STEPS; i++) tab[i] = rayToPolygon(pts, (i / RADIUS_STEPS) * Math.PI * 2);
    radiusTables.set(cut, tab);
  }
  return tab;
}

/** 平らな紙の輪郭までの距離。angleUp は上向きを正とした角度（数学の向き） */
export function cutRadius(cut: PaperCut, angleUp: number): number {
  const tab = radiusTable(cut);
  let f = (angleUp / (Math.PI * 2)) * RADIUS_STEPS;
  f = ((f % RADIUS_STEPS) + RADIUS_STEPS) % RADIUS_STEPS;
  const i = Math.floor(f);
  const k = f - i;
  return tab[i] * (1 - k) + tab[(i + 1) % RADIUS_STEPS] * k;
}

/** 長方形の紙（切り抜き前）の輪郭までの距離 */
export function rectRadius(angleUp: number): number {
  return 1 / Math.max(Math.abs(Math.cos(angleUp)) / SHEET_HALF_W, Math.abs(Math.sin(angleUp)) / SHEET_HALF_H);
}

// -----------------------------------------------------------------------------
// 印刷・模様
// -----------------------------------------------------------------------------
const texCache = new Map<string, HTMLCanvasElement>();

/** 紙の柄（動物用紙なら動物の色と絵を重ねる）。TEX_W×TEX_H、長方形の紙全体 */
export function paperTexture(p: PaperMaterial, animal?: AnimalTemplate | null): HTMLCanvasElement {
  const ani = animal && animal.id !== 'plain' ? animal : null;
  const key = `${p.id}:${ani?.id ?? ''}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const { canvas, ctx } = createOffscreen(TEX_W, TEX_H);
  paintDesign(ctx, p);
  if (ani) {
    // 動物用紙：動物の色を重ね、大きな動物の絵を刷る
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = ani.tint;
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalAlpha = 0.9;
    ctx.font = '120px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ani.icon, TEX_W * 0.5, TEX_H * 0.55);
    ctx.globalAlpha = 0.5;
    ctx.font = '34px sans-serif';
    for (let i = 0; i < 4; i++) ctx.fillText(ani.icon, 34 + (i % 2) * 188, 40 + Math.floor(i / 2) * 250);
    ctx.restore();
  }
  texCache.set(key, canvas);
  return canvas;
}

function lines(ctx: CanvasRenderingContext2D, y0: number, step: number, color: string, w = 2, x0 = 0, x1 = TEX_W): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  for (let y = y0; y < TEX_H; y += step) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
}

/** 走り書きの文字の代わり（読めない線） */
function scribble(ctx: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, w: number, color: string, lw = 2): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  let cx = x;
  while (cx < x + w) {
    const step = 4 + rnd() * 7;
    ctx.quadraticCurveTo(cx + step * 0.5, y - 4 - rnd() * 6, cx + step, y + (rnd() - 0.5) * 3);
    cx += step;
  }
  ctx.stroke();
}

function textBlock(ctx: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, w: number, h: number, color: string, gap = 7): void {
  ctx.fillStyle = color;
  for (let yy = y; yy < y + h; yy += gap) {
    const lw = w * (0.7 + rnd() * 0.3);
    ctx.fillRect(x, yy, lw, 2.2);
  }
}

function paintDesign(ctx: CanvasRenderingContext2D, p: PaperMaterial): void {
  const rnd = seededRandom(p.id.length * 131 + p.id.charCodeAt(0) * 7 + p.id.charCodeAt(1));
  const W = TEX_W;
  const H = TEX_H;
  ctx.fillStyle = p.color;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  switch (p.design) {
    case 'tissue': {
      // 型押しのキルティング模様
      ctx.strokeStyle = 'rgba(160,170,190,0.28)';
      ctx.lineWidth = 2;
      for (let y = 10; y < H; y += 26) {
        for (let x = (y / 26) % 2 ? 22 : 9; x < W; x += 26) {
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      break;
    }
    case 'test': {
      lines(ctx, 60, 22, 'rgba(76,140,200,0.55)');
      ctx.strokeStyle = 'rgba(224,90,71,0.6)';
      ctx.beginPath();
      ctx.moveTo(42, 0);
      ctx.lineTo(42, H);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(40,40,40,0.55)';
      ctx.strokeRect(140, 12, 104, 28);
      scribble(ctx, rnd, 148, 28, 70, 'rgba(40,40,40,0.7)');
      for (let i = 0; i < 9; i++) scribble(ctx, rnd, 52, 80 + i * 22, 90 + rnd() * 90, 'rgba(50,50,60,0.55)', 1.6);
      // 赤ペンの0点と ✕
      ctx.strokeStyle = 'rgba(224,90,71,0.95)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(196, 82, 30, 24, -0.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '800 34px sans-serif';
      ctx.fillStyle = 'rgba(224,90,71,0.95)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('0', 196, 84);
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const y = 128 + i * 44;
        ctx.beginPath();
        ctx.moveTo(196, y);
        ctx.lineTo(214, y + 16);
        ctx.moveTo(214, y);
        ctx.lineTo(196, y + 16);
        ctx.stroke();
      }
      // とじ穴
      ctx.fillStyle = 'rgba(27,42,36,0.75)';
      for (const y of [H * 0.3, H * 0.7]) {
        ctx.beginPath();
        ctx.arc(20, y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'news': {
      ctx.fillStyle = p.ink;
      ctx.fillRect(14, 30, W - 28, 26);
      ctx.fillStyle = p.color;
      ctx.fillRect(22, 38, 120, 10);
      ctx.fillStyle = 'rgba(60,60,60,0.35)';
      ctx.fillRect(14, 70, 110, 80);
      for (let c = 0; c < 4; c++) textBlock(ctx, rnd, 14 + c * 60, c < 2 ? 160 : 70, 52, c < 2 ? 150 : 240, 'rgba(60,60,60,0.55)', 6);
      ctx.strokeStyle = 'rgba(60,60,60,0.4)';
      ctx.beginPath();
      for (let c = 1; c < 4; c++) {
        ctx.moveTo(10 + c * 60, 66);
        ctx.lineTo(10 + c * 60, H - 12);
      }
      ctx.stroke();
      break;
    }
    case 'notebook': {
      lines(ctx, 34, 20, 'rgba(127,168,208,0.65)', 1.6);
      ctx.strokeStyle = 'rgba(224,90,71,0.55)';
      ctx.beginPath();
      ctx.moveTo(52, 0);
      ctx.lineTo(52, H);
      ctx.stroke();
      for (let i = 0; i < 6; i++) scribble(ctx, rnd, 60, 50 + i * 40, 120 + rnd() * 50, 'rgba(70,70,90,0.6)', 1.6);
      // 落書き：にこちゃん
      ctx.strokeStyle = 'rgba(70,70,90,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(190, 250, 22, 0, Math.PI * 2);
      ctx.moveTo(204, 254);
      ctx.arc(190, 254, 14, 0, Math.PI);
      ctx.stroke();
      break;
    }
    case 'washi': {
      for (let i = 0; i < 90; i++) {
        ctx.strokeStyle = `rgba(150,120,80,${0.08 + rnd() * 0.14})`;
        ctx.lineWidth = 1 + rnd() * 1.2;
        const x = rnd() * W;
        const y = rnd() * H;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + (rnd() - 0.5) * 30, y + (rnd() - 0.5) * 30, x + (rnd() - 0.5) * 50, y + (rnd() - 0.5) * 50);
        ctx.stroke();
      }
      // 漉き込んだもみじ
      ctx.fillStyle = 'rgba(200,80,50,0.45)';
      ctx.font = '48px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🍁', W * 0.66, H * 0.4);
      break;
    }
    case 'copy': {
      // クレヨンの落書き（太陽と家）
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(242,183,5,0.85)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(190, 70, 28, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(190 + Math.cos(a) * 38, 70 + Math.sin(a) * 38);
        ctx.lineTo(190 + Math.cos(a) * 52, 70 + Math.sin(a) * 52);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(224,90,71,0.8)';
      ctx.beginPath();
      ctx.moveTo(50, 230);
      ctx.lineTo(110, 170);
      ctx.lineTo(170, 230);
      ctx.closePath();
      ctx.rect(62, 230, 96, 70);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(82,183,136,0.8)';
      ctx.beginPath();
      ctx.moveTo(10, 305);
      ctx.lineTo(W - 10, 300);
      ctx.stroke();
      break;
    }
    case 'sticky': {
      ctx.fillStyle = 'rgba(200,160,40,0.25)';
      ctx.fillRect(0, 0, W, 54);
      for (let i = 0; i < 5; i++) scribble(ctx, rnd, 26, 100 + i * 42, 140 + rnd() * 60, 'rgba(60,50,20,0.75)', 3);
      ctx.strokeStyle = 'rgba(224,90,71,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(30, 300);
      ctx.lineTo(220, 296);
      ctx.stroke();
      break;
    }
    case 'receipt': {
      ctx.fillStyle = 'rgba(60,60,70,0.85)';
      ctx.font = '700 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('購買部', W / 2, 46);
      for (let i = 0; i < 12; i++) {
        const y = 74 + i * 16;
        ctx.fillRect(70, y, 60 + rnd() * 30, 3);
        ctx.fillRect(W - 100 + rnd() * 10, y, 30, 3);
      }
      ctx.fillRect(70, 278, 116, 4);
      for (let x = 72; x < W - 72; x += 3 + Math.floor(rnd() * 3)) ctx.fillRect(x, 292, 1 + Math.floor(rnd() * 2), 24);
      break;
    }
    case 'newsletter': {
      ctx.fillStyle = p.ink;
      ctx.fillRect(0, 18, W, 46);
      ctx.fillStyle = '#FFF8E8';
      ctx.font = '900 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('学級通信', W / 2, 42);
      textBlock(ctx, rnd, 18, 84, 110, 220, 'rgba(47,107,79,0.5)', 9);
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(190, 130, 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '46px sans-serif';
      ctx.fillText('🏫', 190, 134);
      textBlock(ctx, rnd, 146, 190, 92, 110, 'rgba(47,107,79,0.5)', 9);
      break;
    }
    case 'graph': {
      lines(ctx, 0, 8, 'rgba(109,179,138,0.3)', 1);
      ctx.strokeStyle = 'rgba(109,179,138,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < W; x += 8) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(109,179,138,0.7)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let x = 0; x < W; x += 40) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let y = 0; y < H; y += 40) {
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();
      // 鉛筆の放物線
      ctx.strokeStyle = 'rgba(60,60,60,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = 20; x < W - 20; x += 4) {
        const y = 280 - (1 - Math.pow((x - W / 2) / (W / 2 - 20), 2)) * 210;
        if (x === 20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }
    case 'genko': {
      ctx.strokeStyle = 'rgba(200,80,60,0.6)';
      ctx.lineWidth = 1.4;
      const cell = 22;
      for (let c = 0; c < 10; c++) {
        const x = 14 + c * 23;
        if (c === 5) continue;
        for (let r = 0; r < 13; r++) ctx.strokeRect(x, 14 + r * 23, cell - 4, cell);
      }
      ctx.fillStyle = 'rgba(40,40,40,0.75)';
      for (let i = 0; i < 18; i++) {
        const c = Math.floor(rnd() * 3) + 6;
        const r = Math.floor(rnd() * 12);
        ctx.fillRect(18 + c * 23, 18 + r * 23, 10, 3);
        ctx.fillRect(22 + c * 23, 16 + r * 23, 3, 14);
      }
      break;
    }
    case 'baking': {
      ctx.strokeStyle = 'rgba(160,150,120,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = -H; k < W + H; k += 18) {
        ctx.moveTo(k, 0);
        ctx.lineTo(k + H, H);
        ctx.moveTo(k + H, 0);
        ctx.lineTo(k, H);
      }
      ctx.stroke();
      break;
    }
    case 'origami': {
      const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.7);
      g.addColorStop(0, '#F07A63');
      g.addColorStop(1, p.color);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(120,30,20,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        ctx.moveTo(W / 2, H / 2);
        ctx.lineTo(W / 2 + Math.cos(a) * 200, H / 2 + Math.sin(a) * 200);
      }
      ctx.stroke();
      ctx.fillStyle = p.ink;
      for (let i = 0; i < 18; i++) {
        ctx.beginPath();
        ctx.arc(rnd() * W, rnd() * H, 2 + rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'music': {
      ctx.strokeStyle = 'rgba(40,40,48,0.7)';
      ctx.lineWidth = 1.5;
      for (let s = 0; s < 5; s++) {
        const y0 = 40 + s * 58;
        ctx.beginPath();
        for (let l = 0; l < 5; l++) {
          ctx.moveTo(12, y0 + l * 7);
          ctx.lineTo(W - 12, y0 + l * 7);
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(30,30,36,0.85)';
        for (let n = 0; n < 7; n++) {
          const x = 40 + n * 30 + rnd() * 6;
          const y = y0 + Math.floor(rnd() * 9) * 3.5;
          ctx.beginPath();
          ctx.ellipse(x, y, 5, 3.6, -0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(x + 4, y - 22, 1.8, 22);
        }
      }
      break;
    }
    case 'letter': {
      lines(ctx, 70, 26, 'rgba(200,90,120,0.35)', 1.5, 24, W - 24);
      for (let i = 0; i < 8; i++) scribble(ctx, rnd, 30, 64 + i * 26, 120 + rnd() * 70, 'rgba(120,60,80,0.6)', 1.8);
      ctx.font = '30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💗', W * 0.72, 290);
      ctx.fillText('💗', W * 0.3, 40);
      break;
    }
    case 'tracing': {
      ctx.strokeStyle = 'rgba(76,124,168,0.6)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(30, 40, 196, 150);
      ctx.beginPath();
      ctx.arc(128, 115, 50, 0, Math.PI * 2);
      ctx.moveTo(30, 115);
      ctx.lineTo(226, 115);
      ctx.moveTo(128, 40);
      ctx.lineTo(128, 190);
      ctx.stroke();
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(20, 230);
      ctx.lineTo(236, 230);
      ctx.moveTo(20, 270);
      ctx.lineTo(236, 270);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
    case 'map': {
      ctx.fillStyle = 'rgba(120,170,220,0.6)';
      ctx.beginPath();
      ctx.moveTo(0, 230);
      ctx.bezierCurveTo(80, 210, 140, 260, W, 240);
      ctx.lineTo(W, 262);
      ctx.bezierCurveTo(140, 282, 80, 232, 0, 252);
      ctx.fill();
      ctx.fillStyle = 'rgba(90,122,80,0.55)';
      ctx.fillRect(30, 40, 110, 60);
      ctx.fillRect(160, 60, 60, 90);
      ctx.fillRect(40, 130, 80, 50);
      ctx.strokeStyle = 'rgba(180,90,60,0.8)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(20, 300);
      ctx.bezierCurveTo(100, 200, 120, 160, 200, 110);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(120,120,90,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, 0);
      ctx.lineTo(W / 2, H);
      ctx.moveTo(0, H / 3);
      ctx.lineTo(W, H / 3);
      ctx.moveTo(0, (H * 2) / 3);
      ctx.lineTo(W, (H * 2) / 3);
      ctx.stroke();
      ctx.font = '22px sans-serif';
      ctx.fillText('📍', 196, 104);
      break;
    }
    case 'wrapping': {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      for (let k = -H; k < W + H; k += 46) {
        ctx.moveTo(k, 0);
        ctx.lineTo(k + H, H);
      }
      ctx.stroke();
      ctx.fillStyle = p.ink;
      for (let y = 20; y < H; y += 44) {
        for (let x = (y / 44) % 2 ? 40 : 18; x < W; x += 46) {
          ctx.beginPath();
          ctx.arc(x, y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'kraft': {
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,240,210' : '80,50,20'},${rnd() * 0.12})`;
        ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 1);
      }
      ctx.strokeStyle = 'rgba(90,58,30,0.7)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(90,58,30,0.75)';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('購買', W / 2, H / 2);
      break;
    }
    case 'gold': {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#FFE58A');
      g.addColorStop(0.45, p.color);
      g.addColorStop(0.55, '#FFF3C4');
      g.addColorStop(1, '#C99A1E');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(184,137,23,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W, H);
      ctx.moveTo(W, 0);
      ctx.lineTo(0, H);
      ctx.stroke();
      break;
    }
    case 'doily': {
      ctx.fillStyle = 'rgba(200,200,200,0.55)';
      for (let ring = 1; ring < 6; ring++) {
        const rr = ring * 22;
        const n = ring * 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(W / 2 + Math.cos(a) * rr, H / 2 + Math.sin(a) * rr, 3.5 + ring * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'candy': {
      ctx.fillStyle = '#FFFFFF';
      for (let k = -H; k < W + H; k += 34) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + 16, 0);
        ctx.lineTo(k + 16 + H, H);
        ctx.lineTo(k + H, H);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'photo': {
      // 白いふちの中に、校舎と空の写真
      const g = ctx.createLinearGradient(0, 20, 0, H - 60);
      g.addColorStop(0, '#7FC4EC');
      g.addColorStop(1, '#E8F4FA');
      ctx.fillStyle = g;
      ctx.fillRect(16, 16, W - 32, H - 80);
      ctx.fillStyle = '#C9C2B2';
      ctx.fillRect(40, 140, 176, 110);
      ctx.fillStyle = '#6B7A74';
      for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) ctx.fillRect(50 + c * 34, 152 + r * 32, 20, 18);
      ctx.fillStyle = '#52B788';
      ctx.fillRect(16, 250, W - 32, H - 80 - 234);
      ctx.fillStyle = 'rgba(60,60,60,0.6)';
      ctx.font = '700 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('2026.12', W / 2, H - 32);
      break;
    }
    case 'sand': {
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = `rgba(${rnd() > 0.5 ? '230,210,170' : '60,40,20'},${0.15 + rnd() * 0.3})`;
        ctx.fillRect(rnd() * W, rnd() * H, 2, 2);
      }
      ctx.fillStyle = 'rgba(60,40,20,0.6)';
      ctx.font = '900 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('#240', W / 2, H - 30);
      break;
    }
    case 'foil': {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#E8EEF0');
      g.addColorStop(0.5, '#A8B4BA');
      g.addColorStop(1, '#E0E6E8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '90,110,120'},${0.15 + rnd() * 0.25})`;
        ctx.beginPath();
        const x = rnd() * W;
        const y = rnd() * H;
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
        ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
        ctx.fill();
      }
      break;
    }
    case 'cardboard': {
      ctx.strokeStyle = 'rgba(90,58,30,0.22)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let x = 6; x < W; x += 14) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200,60,40,0.75)';
      ctx.lineWidth = 4;
      ctx.strokeRect(50, 110, 156, 70);
      ctx.fillStyle = 'rgba(200,60,40,0.8)';
      ctx.font = '900 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ワレモノ', W / 2, 145);
      ctx.font = '40px sans-serif';
      ctx.fillText('⬆', W / 2, 240);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

// -----------------------------------------------------------------------------
// サムネイル（ショップ・ドック）
// -----------------------------------------------------------------------------
/** 紙の形と柄を (cx, cy) を中心に高さ size で描く */
export function drawPaperThumb(ctx: CanvasRenderingContext2D, p: PaperMaterial, cx: number, cy: number, size: number, tilt = -0.12): void {
  const k = size / (SHEET_HALF_H * 2);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  const path = new Path2D();
  const n = 96;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = cutRadius(p.cut, a) * k;
    const x = Math.cos(a) * r;
    const y = -Math.sin(a) * r;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.translate(2, 3);
  ctx.fill(path);
  ctx.translate(-2, -3);
  ctx.save();
  ctx.clip(path);
  if (p.finish === 'clear') ctx.globalAlpha = 0.8;
  ctx.drawImage(paperTexture(p), -SHEET_HALF_W * k, -SHEET_HALF_H * k, SHEET_HALF_W * 2 * k, SHEET_HALF_H * 2 * k);
  ctx.restore();
  ctx.strokeStyle = 'rgba(27,42,36,0.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke(path);
  ctx.restore();
}
