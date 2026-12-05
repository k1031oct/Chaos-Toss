import * as THREE from 'three';
import { ballness, type ShapeLike } from '../CrumpleOutline';
import { cutRadius, rectRadius, paperTexture, SHEET_HALF_H, SHEET_HALF_W } from '../PaperArt';
import { seededRandom } from '../fx/SeededNoise';
import type { AnimalTemplate, PaperCut, PaperMaterial } from '../../data/PaperCatalog';

/**
 * 手元の紙の 3D 形状：平らな紙（紙ごとの切り抜き形）→ 丸めた紙くず（でこぼこの玉）へ連続的に変わる。
 * 単位は紙くずの半径 = 1（メッシュ側で b.radius 倍する）。見た目だけで物理には使わない。
 * 平らな形は格子を輪郭に合わせて寄せ、UV は紙の長方形に対する位置にする（柄が切り抜かれて見える）。
 */
const NU = 18;
const NV = 22;
const cache = new Map<string, THREE.BufferGeometry>();

export function crumpleGeometry(s: ShapeLike, cut: PaperCut = 'rect'): THREE.BufferGeometry {
  const key = `${cut}:${s.t}:${s.l}:${s.f}:${s.n}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const geo = new THREE.PlaneGeometry(SHEET_HALF_W * 2, SHEET_HALF_H * 2, NU, NV);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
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
    // 平らな紙：格子を切り抜き形に寄せる（中心から同じ向きに、輪郭までの比で縮める）
    let sx = px;
    let sy = py;
    if (px !== 0 || py !== 0) {
      const a = Math.atan2(py, px);
      const k = cutRadius(cut, a) / rectRadius(a);
      sx *= k;
      sy *= k;
    }
    uv.setXY(i, sx / (SHEET_HALF_W * 2) + 0.5, sy / (SHEET_HALF_H * 2) + 0.5);
    // 手のひらの上で少し反っている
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
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  if (cache.size > 32) {
    const first = cache.keys().next().value;
    if (first) {
      cache.get(first)?.dispose();
      cache.delete(first);
    }
  }
  cache.set(key, geo);
  return geo;
}

const texCache = new Map<HTMLCanvasElement, THREE.CanvasTexture>();

/** 紙の柄のテクスチャ（紙と動物用紙の組み合わせごと） */
export function paperMap(p: PaperMaterial, animal: AnimalTemplate | null): THREE.CanvasTexture {
  const src = paperTexture(p, animal);
  let t = texCache.get(src);
  if (!t) {
    t = new THREE.CanvasTexture(src);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(src, t);
  }
  return t;
}
