/**
 * ポイント（PT）の使い道：紙の強化・1回きりのお助け道具・見た目の着せ替え
 * 紙を買い終えたあとも PT を貯める意味が残るように、3系統を用意する。
 *  - 強化：紙ごとに 3つの項目を 0〜3段階。物理に効くのでリプレイに段階を記録する
 *  - 道具：ステージ中に使い切る。もう1投／凪の札（風を止める）／軌道ガイド
 *  - 見た目：投げた紙の軌跡と、成功したときの演出。遊びの強さは変わらない
 */
import type { PaperMaterial } from './PaperCatalog';

// ---------------------------------------------------------------------------
// 紙の強化
// ---------------------------------------------------------------------------
export type UpgradeTrack = 'wt' | 'cr' | 'st';

/** [重り, 丸め, 止まり] の段階 */
export type UpgradeLevels = readonly [number, number, number];

export const NO_UPGRADES: UpgradeLevels = [0, 0, 0];
export const UPGRADE_MAX = 3;

export interface UpgradeTrackDef {
  readonly id: UpgradeTrack;
  readonly index: 0 | 1 | 2;
  readonly icon: string;
  readonly nameJa: string;
}

export const UPGRADE_TRACKS: ReadonlyArray<UpgradeTrackDef> = [
  { id: 'wt', index: 0, icon: '⚓', nameJa: '重り（風に強い）' },
  { id: 'cr', index: 1, icon: '✊', nameJa: '丸め（固く丸まる）' },
  { id: 'st', index: 2, icon: '🧲', nameJa: '止まり（はねにくい）' }
];

/** 次の段階に上げる値段（紙の値段が高いほど少し高い） */
export function upgradeCost(paper: PaperMaterial, currentLevel: number): number {
  if (currentLevel >= UPGRADE_MAX) return 0;
  const base = 50 + paper.cost * 0.35;
  return Math.round((base * (currentLevel + 1)) / 10) * 10;
}

export function sanitizeLevels(v: unknown): UpgradeLevels {
  if (!Array.isArray(v)) return NO_UPGRADES;
  const f = (i: number): number => {
    const n = Number(v[i]);
    return Number.isFinite(n) ? Math.max(0, Math.min(UPGRADE_MAX, Math.round(n))) : 0;
  };
  return [f(0), f(1), f(2)];
}

export function hasUpgrades(lv: UpgradeLevels): boolean {
  return lv[0] + lv[1] + lv[2] > 0;
}

/** 強化を反映した紙の性質（元の紙はそのまま） */
export function upgradedPaper(p: PaperMaterial, lv: UpgradeLevels): PaperMaterial {
  if (!hasUpgrades(lv)) return p;
  const [w, c, s] = lv;
  return {
    ...p,
    mass: p.mass * (1 + 0.06 * w),
    airAlpha: p.airAlpha * (1 - 0.11 * w),
    crumpleEase: p.crumpleEase * (1 + 0.16 * c),
    maxTight: Math.min(0.98, p.maxTight + 0.05 * c),
    bounce: p.bounce * (1 - 0.1 * s),
    grip: p.grip * (1 + 0.18 * s)
  };
}

// ---------------------------------------------------------------------------
// 1回きりのお助け道具
// ---------------------------------------------------------------------------
export type ItemId = 'extra' | 'calm' | 'guide';

export interface ItemDef {
  readonly id: ItemId;
  readonly icon: string;
  readonly nameJa: string;
  readonly cost: number;
  /** 持てる数の上限 */
  readonly max: number;
}

export const ITEMS: ReadonlyArray<ItemDef> = [
  { id: 'extra', icon: '🎟', nameJa: 'もう1投（失敗のあとに使う）', cost: 150, max: 9 },
  { id: 'calm', icon: '🍃', nameJa: '凪の札（次の1投は風が止まる）', cost: 90, max: 9 },
  { id: 'guide', icon: '🔭', nameJa: '軌道ガイド（次の1投の道すじが見える）', cost: 70, max: 9 }
];

export function getItem(id: string): ItemDef {
  return ITEMS.find((i) => i.id === id) ?? ITEMS[0];
}

// ---------------------------------------------------------------------------
// 見た目の着せ替え（遊びの強さは変わらない）
// ---------------------------------------------------------------------------
export type CosmeticKind = 'trail' | 'cheer';

export interface CosmeticDef {
  readonly kind: CosmeticKind;
  readonly id: string;
  readonly icon: string;
  readonly nameJa: string;
  readonly cost: number;
  readonly inWebTrial: boolean;
  /** 見本・描画に使う色 */
  readonly colors: ReadonlyArray<string>;
}

export const TRAILS: ReadonlyArray<CosmeticDef> = [
  { kind: 'trail', id: 'chalk', icon: '〰', nameJa: 'チョークの線', cost: 0, inWebTrial: true, colors: ['#F4F1EA'] },
  { kind: 'trail', id: 'rainbow', icon: '🌈', nameJa: '七色の線', cost: 160, inWebTrial: true, colors: ['#E05A47', '#F2B705', '#52B788', '#4CC9F0', '#9B7EDE'] },
  { kind: 'trail', id: 'sparkle', icon: '✨', nameJa: 'きらきら', cost: 220, inWebTrial: false, colors: ['#FFE27A', '#FFFFFF'] },
  { kind: 'trail', id: 'ink', icon: '🖋', nameJa: '墨のにじみ', cost: 240, inWebTrial: false, colors: ['#1E1E24', '#4A4A58'] },
  { kind: 'trail', id: 'sakura', icon: '🌸', nameJa: '桜の花びら', cost: 280, inWebTrial: false, colors: ['#FFC4D6', '#FF8FB8'] },
  { kind: 'trail', id: 'fire', icon: '☄️', nameJa: 'ほうき星', cost: 320, inWebTrial: false, colors: ['#F2B705', '#E05A47'] }
];

export const CHEERS: ReadonlyArray<CosmeticDef> = [
  { kind: 'cheer', id: 'basic', icon: '✓', nameJa: 'ふつう', cost: 0, inWebTrial: true, colors: ['#F2B705'] },
  { kind: 'cheer', id: 'confetti', icon: '🎊', nameJa: '紙吹雪', cost: 180, inWebTrial: true, colors: ['#E05A47', '#F2B705', '#52B788', '#4CC9F0', '#F4F1EA'] },
  { kind: 'cheer', id: 'hanamaru', icon: '💮', nameJa: '花丸スタンプ', cost: 240, inWebTrial: false, colors: ['#E05A47', '#FF8FB8'] },
  { kind: 'cheer', id: 'fireworks', icon: '🎆', nameJa: '打ち上げ花火', cost: 300, inWebTrial: false, colors: ['#FFE27A', '#4CC9F0', '#FF8FB8', '#FFFFFF'] },
  { kind: 'cheer', id: 'stars', icon: '⭐', nameJa: '金の星', cost: 360, inWebTrial: false, colors: ['#F2C94C', '#FFF1B0'] }
];

export function getCosmetic(kind: CosmeticKind, id: string | undefined): CosmeticDef {
  const list = kind === 'trail' ? TRAILS : CHEERS;
  return list.find((c) => c.id === id) ?? list[0];
}

export type ShopTab = 'paper' | 'upgrade' | 'item' | 'look';
export const SHOP_TABS: ReadonlyArray<{ readonly id: ShopTab; readonly icon: string }> = [
  { id: 'paper', icon: '🧻' },
  { id: 'upgrade', icon: '⬆' },
  { id: 'item', icon: '🎒' },
  { id: 'look', icon: '✨' }
];
