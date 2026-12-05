/**
 * 手元の紙を「丸める」操作のモデル（決定論・リプレイ対象）
 *
 * 平らな紙をタップ（ぎゅっ）するたびに形が変わる：
 *  t … 締まり具合 0（平らな紙）〜1（かたい玉）。真ん中を押すほど締まる
 *  l … 偏り −1〜+1。左右の端ばかり押すと片寄った玉になり、飛びながらそちらへ曲がる
 *  f … 平たさ 0〜1。押した回数が少ない・上下の端を押すと平たく残り、ひらひら舞う
 *  n … 押した回数（しわの数）
 * 値はすべて 0.01 刻みに丸めて保存する（URL リプレイで完全に同じ形を再現するため）。
 */
import type { PaperMaterial } from '../data/PaperCatalog';

export interface CrumpleShape {
  readonly t: number;
  readonly l: number;
  readonly f: number;
  readonly n: number;
}

export const FLAT_SHEET: CrumpleShape = { t: 0, l: 0, f: 1, n: 0 };

/** 1回で増える締まりの基本量 */
const SQUEEZE_BASE = 0.24;
export const MAX_SQUEEZES = 24;

const q = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/**
 * 紙を1回ぎゅっと押す。
 * @param u 押した位置（紙の中心から左右 −1〜+1）
 * @param v 押した位置（上下 −1〜+1、画面の上が −1）
 */
export function squeeze(s: CrumpleShape, u: number, v: number, paper: PaperMaterial): CrumpleShape {
  if (s.n >= MAX_SQUEEZES) return s;
  const uu = clamp(u, -1, 1);
  const vv = clamp(v, -1, 1);
  const r = Math.min(1, Math.hypot(uu, vv));
  const cap = paper.maxTight;
  const gain = SQUEEZE_BASE * paper.crumpleEase * (1 - 0.55 * r);
  const t = Math.min(cap, s.t + (cap - s.t) * gain);
  // 端を押すと押した側に寄る。真ん中を押すと少しずつ釣り合いが戻る
  const l = clamp(s.l * (0.9 - 0.25 * (1 - r)) + uu * 0.3 * r * paper.crumpleEase, -1, 1);
  // 平たさ：押すほど消える。上下の端を押すと「折る」寄りになって平たさが残る
  const f = s.f * (0.5 + 0.38 * Math.abs(vv)) ** paper.crumpleEase;
  return { t: q(t), l: q(l), f: q(f), n: s.n + 1 };
}

export function shapeKey(s: CrumpleShape): string {
  return `${s.t}:${s.l}:${s.f}:${s.n}`;
}

/** 旧リプレイ（丸め3段階）からの変換：平たさ・偏りなし＝以前と同じ飛び方 */
export function shapeFromLegacyLevel(c: number): CrumpleShape {
  const t = [0.25, 0.6, 0.95][clamp(Math.round(c), 0, 2)];
  return { t, l: 0, f: 0, n: 3 + Math.round(c) * 3 };
}

/** リプレイ用の圧縮表現（整数3つ＋回数） */
export function packShape(s: CrumpleShape): [number, number, number, number] {
  return [Math.round(s.t * 100), Math.round(s.l * 100), Math.round(s.f * 100), s.n];
}

export function unpackShape(a: unknown): CrumpleShape | null {
  if (!Array.isArray(a) || a.length !== 4 || !a.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return {
    t: q(clamp(a[0] / 100, 0, 1)),
    l: q(clamp(a[1] / 100, -1, 1)),
    f: q(clamp(a[2] / 100, 0, 1)),
    n: clamp(Math.round(a[3]), 0, MAX_SQUEEZES)
  };
}
