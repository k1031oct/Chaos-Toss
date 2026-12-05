/**
 * 紙質・動物用紙・画像特殊効果のデータ（プロトタイプ値をそのまま移植）
 * 仕様書 §4.6 / §6
 */

export type PaperId = 'tissue' | 'news' | 'washi' | 'copy' | 'baking' | 'gold' | 'foil';

export interface PaperMaterial {
  readonly id: PaperId;
  /** 日本語名（ショップのカード裏などに使う。ゲーム中のルール説明には使わない） */
  readonly nameJa: string;
  readonly icon: string;
  readonly cost: number;
  readonly color: string;
  readonly shade: string;
  readonly mass: number;
  /** 空間結合定数 α（大きいほど風に流される） */
  readonly airAlpha: number;
  readonly bounce: number;
  readonly fireproof: boolean;
  readonly waterproof: boolean;
  /** 上昇気流の効き（金の折り紙は熱を反射して大きく浮く） */
  readonly thermalBoost: number;
  /** 和紙：猫が大人しくなる */
  readonly catCalm: boolean;
  /** アルミ：猫パンチを押し切る */
  readonly smashCat: boolean;
  /** WEB試遊で使えるか */
  readonly inWebTrial: boolean;
  /** 丸めやすさ（1回押したときの締まり方の倍率） */
  readonly crumpleEase: number;
  /** どこまで固く丸まるか（画用紙は反発して固くならない） */
  readonly maxTight: number;
  /** ショップ表示用 5段階 */
  readonly stats: { readonly wt: number; readonly air: number; readonly bnc: number };
}

export const PAPER_MATERIALS: ReadonlyArray<PaperMaterial> = [
  {
    id: 'tissue', nameJa: 'ティッシュ', icon: '🧻', cost: 0, color: '#F4F1EA', shade: '#D5CFC3',
    mass: 0.48, airAlpha: 1.55, bounce: 0.16, fireproof: false, waterproof: false, thermalBoost: 1.0,
    catCalm: false, smashCat: false, inWebTrial: true, crumpleEase: 1.3, maxTight: 0.95, stats: { wt: 1, air: 5, bnc: 1 }
  },
  {
    id: 'news', nameJa: '新聞紙', icon: '📰', cost: 60, color: '#D7D5CE', shade: '#A7A49C',
    mass: 0.85, airAlpha: 1.05, bounce: 0.34, fireproof: false, waterproof: false, thermalBoost: 1.0,
    catCalm: false, smashCat: false, inWebTrial: true, crumpleEase: 1.1, maxTight: 0.95, stats: { wt: 2, air: 3, bnc: 2 }
  },
  {
    id: 'washi', nameJa: '和紙', icon: '📜', cost: 100, color: '#F5EBD6', shade: '#D5C5A3',
    mass: 0.65, airAlpha: 1.32, bounce: 0.06, fireproof: false, waterproof: false, thermalBoost: 1.1,
    catCalm: true, smashCat: false, inWebTrial: true, crumpleEase: 1.0, maxTight: 0.9, stats: { wt: 2, air: 4, bnc: 1 }
  },
  {
    id: 'copy', nameJa: '画用紙', icon: '📄', cost: 120, color: '#FFFFFF', shade: '#CFD4D8',
    mass: 1.25, airAlpha: 0.62, bounce: 0.62, fireproof: false, waterproof: false, thermalBoost: 0.9,
    catCalm: false, smashCat: false, inWebTrial: true, crumpleEase: 0.7, maxTight: 0.8, stats: { wt: 4, air: 2, bnc: 4 }
  },
  {
    id: 'baking', nameJa: 'クッキングシート', icon: '🧈', cost: 160, color: '#EFEAD8', shade: '#C6BFA7',
    mass: 0.95, airAlpha: 0.88, bounce: 0.44, fireproof: true, waterproof: true, thermalBoost: 0.85,
    catCalm: false, smashCat: false, inWebTrial: false, crumpleEase: 0.85, maxTight: 0.88, stats: { wt: 3, air: 3, bnc: 3 }
  },
  {
    id: 'gold', nameJa: '金の折り紙', icon: '✨', cost: 220, color: '#F2C94C', shade: '#B88917',
    mass: 1.1, airAlpha: 0.95, bounce: 0.48, fireproof: true, waterproof: true, thermalBoost: 2.1,
    catCalm: false, smashCat: false, inWebTrial: false, crumpleEase: 0.9, maxTight: 0.92, stats: { wt: 3, air: 4, bnc: 3 }
  },
  {
    id: 'foil', nameJa: 'アルミホイル', icon: '🪙', cost: 280, color: '#CFD8DC', shade: '#78909C',
    mass: 2.4, airAlpha: 0.16, bounce: 0.56, fireproof: true, waterproof: true, thermalBoost: 0.35,
    catCalm: false, smashCat: true, inWebTrial: false, crumpleEase: 1.25, maxTight: 1.0, stats: { wt: 5, air: 1, bnc: 4 }
  }
];

export function getPaper(id: string): PaperMaterial {
  return PAPER_MATERIALS.find((m) => m.id === id) ?? PAPER_MATERIALS[0];
}

export type AnimalId = 'plain' | 'crane' | 'frog' | 'penguin' | 'cat';

export interface AnimalTemplate {
  readonly id: AnimalId;
  readonly icon: string;
  readonly bounceMul: number;
  readonly glideLift: number;
  readonly skipMul: number;
  readonly tint: string;
}

/** plain＝動物なし（WEB試遊・初期）。鶴以降は本編のみ */
export const ANIMAL_TEMPLATES: ReadonlyArray<AnimalTemplate> = [
  { id: 'plain', icon: '◯', bounceMul: 1.0, glideLift: 0.0, skipMul: 1.0, tint: '#F4F1EA' },
  { id: 'crane', icon: '🦢', bounceMul: 1.0, glideLift: 0.18, skipMul: 1.0, tint: '#F4F1EA' },
  { id: 'frog', icon: '🐸', bounceMul: 1.55, glideLift: 0.05, skipMul: 1.15, tint: '#D8F3DC' },
  { id: 'penguin', icon: '🐧', bounceMul: 0.85, glideLift: 0.1, skipMul: 1.65, tint: '#E0F2FE' },
  { id: 'cat', icon: '🐱', bounceMul: 0.72, glideLift: 0.12, skipMul: 0.95, tint: '#FEF3C7' }
];

export function getAnimal(id: string): AnimalTemplate {
  return ANIMAL_TEMPLATES.find((a) => a.id === id) ?? ANIMAL_TEMPLATES[0];
}

export type EnchantId = 'cursed' | 'passion' | 'heavy' | 'stealth' | 'clone';

export interface ImageEnchant {
  readonly id: EnchantId;
  readonly icon: string;
}

export const IMAGE_ENCHANTS: ReadonlyArray<ImageEnchant> = [
  { id: 'cursed', icon: '👁️' },
  { id: 'passion', icon: '🔥' },
  { id: 'heavy', icon: '🏛️' },
  { id: 'stealth', icon: '👻' },
  { id: 'clone', icon: '👯' }
];

export function getEnchant(id: string | null | undefined): ImageEnchant | null {
  if (!id) return null;
  return IMAGE_ENCHANTS.find((e) => e.id === id) ?? null;
}

/** 丸め方 3段階（ゆるく／ふつう／かたく） */
export const CRUMPLE_LEVELS: ReadonlyArray<number> = [0.25, 0.6, 0.95];
