/**
 * ステージ定義（プロトタイプ STAGES 配列の値をそのまま移植）仕様書 §5.1
 * 座標系：x=左右、y=上、z=奥。プレイヤーは z≈0、ターゲットは z≈8.5〜10.2。
 */
import { PRNG } from '../core/PRNG';

export type RuleType = 'dispose' | 'pinstop';

export type TargetDef =
  | { readonly kind: 'flame'; readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly updraft: number }
  | { readonly kind: 'cushion'; readonly x: number; readonly y: number; readonly z: number; readonly r: number }
  | { readonly kind: 'pan'; readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly rimR: number }
  | { readonly kind: 'river'; readonly x: number; readonly y: number; readonly z: number; readonly halfDepth: number; readonly flowX: number }
  | {
      readonly kind: 'bed';
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly halfW: number;
      readonly halfD: number;
      readonly centerR: number;
    };

export type TargetKind = TargetDef['kind'];

export interface WindDef {
  /** 横風の基準値（＋で右向き） */
  readonly baseX: number;
  readonly gustAmp: number;
  readonly freq: number;
  /** 扇風機の位置（+1=右、-1=左）。扇風機は反対側へ吹く */
  readonly fanSide: 1 | -1;
}

export type ObstacleDef =
  | { readonly kind: 'cat'; readonly x: number; readonly y: number; readonly z: number; readonly r: number }
  | { readonly kind: 'roomba'; readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly rangeX: number; readonly r: number }
  | { readonly kind: 'ufo'; readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly rangeX: number; readonly beamR: number };

export interface StageDef {
  readonly id: number;
  /** シュール学園名称（ステージ開始カードとライブラリでだけ表示） */
  readonly nameJa: string;
  readonly protoName: string;
  readonly ruleType: RuleType;
  /** 文字ゼロのルール記号（🔥＝入れる／◎＝止める 等） */
  readonly ruleIcon: string;
  readonly target: TargetDef;
  readonly wind: WindDef;
  readonly obstacles: ReadonlyArray<ObstacleDef>;
  /** 背景テーマ（描画用） */
  readonly theme: 'incinerator' | 'infirmary' | 'homeec' | 'canal' | 'tripRoom';
}

export const STAGES: ReadonlyArray<StageDef> = [
  {
    id: 0,
    nameJa: '放課後の焼却炉、誰にも言えない手紙',
    protoName: 'FLAME PILLAR',
    ruleType: 'dispose',
    ruleIcon: '🔥',
    target: { kind: 'flame', x: 0.0, y: 0.0, z: 9.2, r: 1.35, updraft: 8.6 },
    wind: { baseX: -2.4, gustAmp: 1.3, freq: 0.7, fanSide: 1 },
    obstacles: [],
    theme: 'incinerator'
  },
  {
    id: 1,
    nameJa: '保健室の座布団、先生は今日も休み',
    protoName: 'FLUFFY CUSHION',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'cushion', x: 0.2, y: 0.0, z: 8.5, r: 1.55 },
    wind: { baseX: 1.8, gustAmp: 0.9, freq: 0.55, fanSide: -1 },
    obstacles: [{ kind: 'roomba', x: -2.0, y: 0.0, z: 5.5, vx: 2.2, rangeX: 3.4, r: 0.75 }],
    theme: 'infirmary'
  },
  {
    id: 2,
    nameJa: '家庭科室、揚げ物実習の真っ最中',
    protoName: 'OIL FRYING PAN',
    ruleType: 'dispose',
    ruleIcon: '🍳',
    target: { kind: 'pan', x: -0.35, y: 0.3, z: 9.0, r: 1.25, rimR: 1.85 },
    wind: { baseX: -1.6, gustAmp: 1.4, freq: 0.85, fanSide: 1 },
    obstacles: [{ kind: 'cat', x: 1.85, y: 0.1, z: 6.4, r: 1.05 }],
    theme: 'homeec'
  },
  {
    id: 3,
    nameJa: '学園祭のUFO、校舎裏の用水路',
    protoName: 'RIVER & UFO',
    ruleType: 'dispose',
    ruleIcon: '🌊',
    target: { kind: 'river', x: 0.0, y: 0.0, z: 9.6, halfDepth: 1.75, flowX: 3.2 },
    wind: { baseX: 2.8, gustAmp: 1.5, freq: 0.65, fanSide: -1 },
    obstacles: [{ kind: 'ufo', x: -2.6, y: 4.3, z: 6.8, vx: 2.4, rangeX: 3.8, beamR: 1.15 }],
    theme: 'canal'
  },
  {
    id: 4,
    nameJa: '修学旅行の布団、全員が見ている',
    protoName: 'CHAOS BED',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'bed', x: 0.0, y: 0.35, z: 10.2, halfW: 2.0, halfD: 1.75, centerR: 1.15 },
    wind: { baseX: -3.1, gustAmp: 1.9, freq: 1.0, fanSide: 1 },
    obstacles: [
      { kind: 'cat', x: -2.0, y: 0.2, z: 6.0, r: 1.05 },
      { kind: 'ufo', x: 2.4, y: 4.5, z: 7.8, vx: -2.3, rangeX: 3.8, beamR: 1.15 },
      { kind: 'roomba', x: 0.0, y: 0.0, z: 4.5, vx: 2.8, rangeX: 3.5, r: 0.72 }
    ],
    theme: 'tripRoom'
  }
];

export const STAGE_COUNT = STAGES.length;

/**
 * 本日の課題：日付シードから「土台ステージ＋風＋ターゲット位置のずらし」を決める。
 * サーバー不要・全プレイヤー共通。
 */
export function buildDailyStage(seed: number): StageDef {
  const rng = new PRNG(seed);
  const base = STAGES[rng.int(0, STAGES.length - 1)];
  const sign: 1 | -1 = rng.next() < 0.5 ? -1 : 1;
  const wind: WindDef = {
    baseX: Number((sign * rng.range(1.4, 3.4)).toFixed(2)),
    gustAmp: Number(rng.range(0.6, 2.0).toFixed(2)),
    freq: Number(rng.range(0.5, 1.1).toFixed(2)),
    fanSide: sign === 1 ? -1 : 1
  };
  const shiftX = Number(rng.range(-1.2, 1.2).toFixed(2));
  const shiftZ = Number(rng.range(-0.6, 0.8).toFixed(2));
  const target = { ...base.target, x: base.target.x + shiftX, z: base.target.z + shiftZ } as TargetDef;
  return { ...base, id: 100 + base.id, wind, target };
}
