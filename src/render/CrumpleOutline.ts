/**
 * 手元の紙の見た目の輪郭（2D 用）。平らな紙（紙ごとの切り抜き形）→ 丸めた紙くず（でこぼこの玉）へ連続的に変わる。
 * 単位：紙くずの半径 = 1。y は画面の下向きが +。見た目だけで物理には使わない。
 */
import type { PaperCut } from '../data/PaperCatalog';
import { cutRadius, SHEET_HALF_H, SHEET_HALF_W } from './PaperArt';

export { SHEET_HALF_W, SHEET_HALF_H };

export interface ShapeLike {
  readonly t: number;
  readonly l: number;
  readonly f: number;
  readonly n: number;
}

const N = 72;

/** 0（平ら）〜1（玉）への見た目の進み具合 */
export function ballness(t: number): number {
  const k = Math.min(1, t / 0.78);
  return k * k * (3 - 2 * k);
}

export function crumpleOutline(s: ShapeLike, out: Array<[number, number]> = [], cut: PaperCut = 'rect'): Array<[number, number]> {
  out.length = 0;
  const e = ballness(s.t);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const si = Math.sin(a);
    // 平らな紙の輪郭（画面の下向き y なので、上向きの角度は -a）
    const rp = cutRadius(cut, -a);
    // でこぼこの玉（押した回数ぶん、しわで凸凹）
    const j = Math.floor((i * 20) / N);
    const bump = Math.sin(j * 2.7 + s.n * 1.3) * 0.5 + Math.sin(j * 5.1 + s.n * 0.7) * 0.5;
    const rb = (0.86 + bump * (0.2 - s.t * 0.1) * Math.min(1, s.n / 2)) * (1 - s.t * 0.12);
    let r = rp + (rb - rp) * e;
    // 丸めかけ：角が内側へ折れ込む
    if (e > 0 && e < 1) r *= 1 - Math.sin(e * Math.PI) * 0.12 * Math.abs(Math.sin(a * 2 + s.n));
    let x = c * r;
    let y = si * r;
    // 偏り：寄った側がふくらむ
    x *= 1 + s.l * 0.38 * c * e;
    // 平たさ：丸まりきらずに平たい
    y *= 1 - s.f * 0.4 * e;
    x *= 1 + s.f * 0.18 * e;
    out.push([x, y]);
  }
  return out;
}
