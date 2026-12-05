import * as THREE from 'three';
import { ballness, SHEET_HALF_W, SHEET_HALF_H, type ShapeLike } from '../CrumpleOutline';
import { seededRandom } from '../fx/SeededNoise';
import { createOffscreen } from '../fx/TextureKit';

/**
 * 手元の紙の 3D 形状：平らな答案用紙（格子）→ 丸めた紙くず（でこぼこの玉）へ連続的に変わる。
 * 単位は紙くずの半径 = 1（メッシュ側で b.radius 倍する）。見た目だけで物理には使わない。
 */
const NU = 14;
const NV = 18;
const cache = new Map<string, THREE.BufferGeometry>();

export function crumpleGeometry(s: ShapeLike): THREE.BufferGeometry {
  const key = `${s.t}:${s.l}:${s.f}:${s.n}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const geo = new THREE.PlaneGeometry(SHEET_HALF_W * 2, SHEET_HALF_H * 2, NU, NV);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const e = ballness(s.t);
  const mid = Math.sin(e * Math.PI);
  const rnd = seededRandom(9001 + s.n * 131);
  const jit: number[] = [];
  for (let i = 0; i < pos.count * 3; i++) jit.push(rnd() * 2 - 1);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const u = px / SHEET_HALF_W;
    const v = py / SHEET_HALF_H;
    // 平らな紙：手のひらの上で少し反っている
    const sx = px;
    const sy = py;
    const sz = -0.12 * u * u - 0.05 * v * v;
    // 玉：紙の縦横を経度・緯度に巻きつける
    const th = u * Math.PI;
    const ph = v * Math.PI * 0.5;
    const bump = 0.86 + jit[i * 3] * (0.22 - s.t * 0.12) * Math.min(1, s.n / 2);
    let bx = Math.cos(ph) * Math.sin(th) * bump;
    let by = Math.sin(ph) * bump;
    let bz = Math.cos(ph) * Math.cos(th) * bump;
    bx *= 1 + s.l * 0.38 * Math.sign(bx) + s.f * 0.18;
    by *= 1 - s.f * 0.4;
    bz *= 1 - s.f * 0.25;
    // 途中：しわでくしゃっと波打つ
    const wob = mid * 0.22 * Math.min(1, s.n / 2);
    pos.setXYZ(
      i,
      sx + (bx - sx) * e + jit[i * 3 + 1] * wob,
      sy + (by - sy) * e + jit[i * 3 + 2] * wob,
      sz + (bz - sz) * e + jit[i * 3] * wob
    );
  }
  geo.computeVertexNormals();
  if (cache.size > 24) {
    const first = cache.keys().next().value;
    if (first) {
      cache.get(first)?.dispose();
      cache.delete(first);
    }
  }
  cache.set(key, geo);
  return geo;
}

let sheetTex: THREE.CanvasTexture | null = null;

/** 答案用紙の罫線テクスチャ（紙の色は material.color で掛ける） */
export function answerSheetTexture(): THREE.CanvasTexture {
  if (sheetTex) return sheetTex;
  const { canvas, ctx } = createOffscreen(256, 320);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = 'rgba(76,140,200,0.55)';
  ctx.lineWidth = 2;
  for (let y = 46; y < 320; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(224,90,71,0.6)';
  ctx.beginPath();
  ctx.moveTo(40, 0);
  ctx.lineTo(40, 320);
  ctx.stroke();
  // 名前欄と赤ペンの点数（誰にも見せたくない答案）
  ctx.strokeStyle = 'rgba(40,40,40,0.5)';
  ctx.strokeRect(150, 10, 96, 26);
  ctx.strokeStyle = 'rgba(224,90,71,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(205, 70, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(224,90,71,0.9)';
  ctx.font = '700 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', 205, 71);
  sheetTex = new THREE.CanvasTexture(canvas);
  sheetTex.colorSpace = THREE.SRGBColorSpace;
  return sheetTex;
}
