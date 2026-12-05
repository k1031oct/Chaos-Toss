/**
 * 紙質・動物用紙・画像特殊効果のデータ 仕様書 §4.6 / §6
 * 最初の7種（tissue〜foil）はプロトタイプの値。残りは本編で追加した紙。
 *
 * 紙ごとに見た目も違う：
 *  design … 印刷・模様（src/render/PaperArt.ts が描く）
 *  cut    … 平らなときの輪郭（デザインに合わせて軽く切り抜いた形）
 *  finish … 表面（つや消し・金属・つや・半透明）
 */

export type PaperId =
  | 'tissue'
  | 'test'
  | 'news'
  | 'notebook'
  | 'washi'
  | 'copy'
  | 'sticky'
  | 'receipt'
  | 'newsletter'
  | 'graph'
  | 'genko'
  | 'baking'
  | 'origami'
  | 'music'
  | 'letter'
  | 'tracing'
  | 'map'
  | 'wrapping'
  | 'kraft'
  | 'gold'
  | 'doily'
  | 'candy'
  | 'photo'
  | 'sand'
  | 'foil'
  | 'cardboard';

/** 平らな紙の輪郭（PaperArt.cutRadius） */
export type PaperCut =
  | 'rect'
  | 'soft'
  | 'torn'
  | 'deckle'
  | 'rounded'
  | 'spiral'
  | 'square'
  | 'receipt'
  | 'punched'
  | 'fold'
  | 'star'
  | 'ticket'
  | 'heart'
  | 'pinking'
  | 'scallop'
  | 'candy'
  | 'jagged';

export type PaperFinish = 'matte' | 'metal' | 'gloss' | 'clear';

export interface PaperMaterial {
  readonly id: PaperId;
  /** 日本語名（ショップのカード裏などに使う。ゲーム中のルール説明には使わない） */
  readonly nameJa: string;
  readonly icon: string;
  readonly cost: number;
  /** 地の色 */
  readonly color: string;
  /** しわ・影の色 */
  readonly shade: string;
  /** 印刷の色 */
  readonly ink: string;
  readonly design: PaperId;
  readonly cut: PaperCut;
  readonly finish: PaperFinish;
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
  /** アルミ・紙やすり・段ボール：猫パンチを押し切る */
  readonly smashCat: boolean;
  /** WEB試遊で使えるか */
  readonly inWebTrial: boolean;
  /** 丸めやすさ（1回押したときの締まり方の倍率） */
  readonly crumpleEase: number;
  /** どこまで固く丸まるか（画用紙は反発して固くならない） */
  readonly maxTight: number;
  /** 面の上での止まりやすさ（1＝普通。付箋・紙やすりは止まりやすく、写真用紙は滑る） */
  readonly grip: number;
  /** ショップ表示用 5段階（重さ・風の受けやすさ・はね） */
  readonly stats: { readonly wt: number; readonly air: number; readonly bnc: number };
}

type PaperSpec = Omit<PaperMaterial, 'stats' | 'design' | 'grip' | 'finish' | 'ink' | 'catCalm' | 'smashCat' | 'fireproof' | 'waterproof' | 'thermalBoost'> &
  Partial<Pick<PaperMaterial, 'grip' | 'finish' | 'ink' | 'catCalm' | 'smashCat' | 'fireproof' | 'waterproof' | 'thermalBoost'>>;

const lvl = (v: number): number => Math.max(1, Math.min(5, Math.round(v)));

function paper(p: PaperSpec): PaperMaterial {
  return {
    grip: 1,
    finish: 'matte',
    ink: '#3A3A3A',
    catCalm: false,
    smashCat: false,
    fireproof: false,
    waterproof: false,
    thermalBoost: 1.0,
    ...p,
    design: p.id,
    stats: { wt: lvl(1 + (p.mass - 0.35) / 0.5), air: lvl(1 + (p.airAlpha - 0.15) / 0.34), bnc: lvl(1 + p.bounce / 0.15) }
  };
}

export const PAPER_MATERIALS: ReadonlyArray<PaperMaterial> = [
  // ---------------------------------------------------------------- WEB試遊でも使える6種
  paper({
    id: 'tissue', nameJa: 'ティッシュ', icon: '🧻', cost: 0, color: '#F4F1EA', shade: '#D5CFC3', ink: '#C9D8E8', cut: 'soft',
    mass: 0.48, airAlpha: 1.55, bounce: 0.16, inWebTrial: true, crumpleEase: 1.3, maxTight: 0.95
  }),
  paper({
    id: 'test', nameJa: '0点の答案', icon: '💯', cost: 30, color: '#FBFAF4', shade: '#CFCAB8', ink: '#4C8CC8', cut: 'punched',
    mass: 0.9, airAlpha: 1.0, bounce: 0.3, inWebTrial: true, crumpleEase: 1.0, maxTight: 0.93
  }),
  paper({
    id: 'news', nameJa: '新聞紙', icon: '📰', cost: 60, color: '#D7D5CE', shade: '#A7A49C', ink: '#4A4A48', cut: 'torn',
    mass: 0.85, airAlpha: 1.05, bounce: 0.34, inWebTrial: true, crumpleEase: 1.1, maxTight: 0.95
  }),
  paper({
    id: 'notebook', nameJa: 'ノートの切れ端', icon: '📓', cost: 80, color: '#FDFCF7', shade: '#D4D0C2', ink: '#7FA8D0', cut: 'spiral',
    mass: 0.72, airAlpha: 1.18, bounce: 0.24, inWebTrial: true, crumpleEase: 1.1, maxTight: 0.93
  }),
  paper({
    id: 'washi', nameJa: '和紙', icon: '📜', cost: 100, color: '#F5EBD6', shade: '#D5C5A3', ink: '#B89A6A', cut: 'deckle',
    mass: 0.65, airAlpha: 1.32, bounce: 0.06, thermalBoost: 1.1, catCalm: true, inWebTrial: true, crumpleEase: 1.0, maxTight: 0.9
  }),
  paper({
    id: 'copy', nameJa: '画用紙', icon: '📄', cost: 120, color: '#FFFFFF', shade: '#CFD4D8', ink: '#E05A47', cut: 'rounded',
    mass: 1.25, airAlpha: 0.62, bounce: 0.62, thermalBoost: 0.9, inWebTrial: true, crumpleEase: 0.7, maxTight: 0.8
  }),

  // ---------------------------------------------------------------- 本編（ダウンロード版）
  paper({
    id: 'sticky', nameJa: '付箋', icon: '🟨', cost: 130, color: '#FFE27A', shade: '#D9B840', ink: '#8A6A10', cut: 'square',
    mass: 0.55, airAlpha: 1.22, bounce: 0.12, grip: 1.9, inWebTrial: false, crumpleEase: 1.15, maxTight: 0.9
  }),
  paper({
    id: 'receipt', nameJa: 'レシート', icon: '🧾', cost: 140, color: '#F7F6F1', shade: '#CDCAC0', ink: '#55555A', cut: 'receipt',
    mass: 0.42, airAlpha: 1.45, bounce: 0.2, inWebTrial: false, crumpleEase: 1.25, maxTight: 0.92
  }),
  paper({
    id: 'newsletter', nameJa: '学級通信', icon: '📢', cost: 140, color: '#FFF8E8', shade: '#D8CCAE', ink: '#2F6B4F', cut: 'fold',
    mass: 0.88, airAlpha: 1.02, bounce: 0.32, inWebTrial: false, crumpleEase: 1.05, maxTight: 0.94
  }),
  paper({
    id: 'graph', nameJa: '方眼紙', icon: '📐', cost: 150, color: '#F8FBF6', shade: '#C9D6C6', ink: '#6DB38A', cut: 'rect',
    mass: 1.0, airAlpha: 0.9, bounce: 0.42, inWebTrial: false, crumpleEase: 0.9, maxTight: 0.9
  }),
  paper({
    id: 'genko', nameJa: '原稿用紙', icon: '✍️', cost: 150, color: '#FBF7EC', shade: '#D6CDB4', ink: '#C8503C', cut: 'ticket',
    mass: 0.8, airAlpha: 1.1, bounce: 0.26, inWebTrial: false, crumpleEase: 1.05, maxTight: 0.93
  }),
  paper({
    id: 'baking', nameJa: 'クッキングシート', icon: '🧈', cost: 160, color: '#EFEAD8', shade: '#C6BFA7', ink: '#C6BFA7', cut: 'rounded',
    mass: 0.95, airAlpha: 0.88, bounce: 0.44, fireproof: true, waterproof: true, thermalBoost: 0.85, grip: 0.7, inWebTrial: false,
    crumpleEase: 0.85, maxTight: 0.88
  }),
  paper({
    id: 'origami', nameJa: '折り紙の星', icon: '⭐', cost: 170, color: '#E05A47', shade: '#A83A2C', ink: '#FFD36A', cut: 'star',
    mass: 0.6, airAlpha: 1.25, bounce: 0.3, inWebTrial: false, crumpleEase: 1.15, maxTight: 0.95
  }),
  paper({
    id: 'music', nameJa: '楽譜', icon: '🎼', cost: 170, color: '#FAF6EA', shade: '#D2C9B0', ink: '#2A2A30', cut: 'torn',
    mass: 0.78, airAlpha: 1.12, bounce: 0.3, inWebTrial: false, crumpleEase: 1.05, maxTight: 0.93
  }),
  paper({
    id: 'letter', nameJa: '出せなかった手紙', icon: '💌', cost: 180, color: '#FDEEF0', shade: '#E0B8C0', ink: '#C85A78', cut: 'heart',
    mass: 0.7, airAlpha: 1.15, bounce: 0.22, catCalm: true, inWebTrial: false, crumpleEase: 1.05, maxTight: 0.92
  }),
  paper({
    id: 'tracing', nameJa: 'トレーシングペーパー', icon: '🫧', cost: 190, color: '#E8F0F4', shade: '#B8C8D0', ink: '#4C7CA8', cut: 'rect',
    finish: 'clear', mass: 0.7, airAlpha: 1.0, bounce: 0.36, waterproof: true, inWebTrial: false, crumpleEase: 0.95, maxTight: 0.92
  }),
  paper({
    id: 'map', nameJa: '校内マップ', icon: '🗺', cost: 200, color: '#EAF0DA', shade: '#B8C49A', ink: '#5A7A50', cut: 'fold',
    mass: 1.05, airAlpha: 0.84, bounce: 0.38, inWebTrial: false, crumpleEase: 0.9, maxTight: 0.9
  }),
  paper({
    id: 'wrapping', nameJa: '包装紙', icon: '🎁', cost: 200, color: '#3F7FBF', shade: '#2A5A8A', ink: '#F2B705', cut: 'pinking',
    mass: 0.9, airAlpha: 0.98, bounce: 0.34, inWebTrial: false, crumpleEase: 1.0, maxTight: 0.94
  }),
  paper({
    id: 'kraft', nameJa: '紙袋', icon: '🛍', cost: 210, color: '#C49A62', shade: '#8E6A3C', ink: '#6A4A2A', cut: 'pinking',
    mass: 1.5, airAlpha: 0.55, bounce: 0.38, thermalBoost: 0.9, inWebTrial: false, crumpleEase: 0.75, maxTight: 0.86
  }),
  paper({
    id: 'gold', nameJa: '金の折り紙', icon: '✨', cost: 220, color: '#F2C94C', shade: '#B88917', ink: '#FFF1B0', cut: 'square',
    finish: 'metal', mass: 1.1, airAlpha: 0.95, bounce: 0.48, fireproof: true, waterproof: true, thermalBoost: 2.1, inWebTrial: false,
    crumpleEase: 0.9, maxTight: 0.92
  }),
  paper({
    id: 'doily', nameJa: 'レースペーパー', icon: '🤍', cost: 230, color: '#FFFFFF', shade: '#DADADA', ink: '#E8E4DC', cut: 'scallop',
    mass: 0.38, airAlpha: 1.62, bounce: 0.1, inWebTrial: false, crumpleEase: 1.35, maxTight: 0.9
  }),
  paper({
    id: 'candy', nameJa: 'キャンディの包み紙', icon: '🍬', cost: 240, color: '#FF8FB8', shade: '#C85A88', ink: '#FFFFFF', cut: 'candy',
    finish: 'gloss', mass: 0.36, airAlpha: 1.35, bounce: 0.3, waterproof: true, inWebTrial: false, crumpleEase: 1.4, maxTight: 1.0
  }),
  paper({
    id: 'photo', nameJa: '写真用紙', icon: '📸', cost: 260, color: '#F4F4F2', shade: '#B8BCC0', ink: '#4CC9F0', cut: 'rounded',
    finish: 'gloss', mass: 1.6, airAlpha: 0.5, bounce: 0.55, waterproof: true, grip: 0.55, inWebTrial: false, crumpleEase: 0.65, maxTight: 0.8
  }),
  paper({
    id: 'sand', nameJa: '紙やすり', icon: '🟫', cost: 270, color: '#A8865A', shade: '#6E5634', ink: '#D8C4A0', cut: 'rect',
    mass: 1.9, airAlpha: 0.4, bounce: 0.08, smashCat: true, grip: 2.4, inWebTrial: false, crumpleEase: 0.55, maxTight: 0.72
  }),
  paper({
    id: 'foil', nameJa: 'アルミホイル', icon: '🪙', cost: 280, color: '#CFD8DC', shade: '#78909C', ink: '#FFFFFF', cut: 'jagged',
    finish: 'metal', mass: 2.4, airAlpha: 0.16, bounce: 0.56, fireproof: true, waterproof: true, thermalBoost: 0.35, smashCat: true,
    inWebTrial: false, crumpleEase: 1.25, maxTight: 1.0
  }),
  paper({
    id: 'cardboard', nameJa: '段ボールの切れ端', icon: '📦', cost: 300, color: '#B8875A', shade: '#7A5634', ink: '#5A3A1E', cut: 'jagged',
    mass: 2.2, airAlpha: 0.3, bounce: 0.5, smashCat: true, thermalBoost: 0.8, inWebTrial: false, crumpleEase: 0.45, maxTight: 0.62
  })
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
