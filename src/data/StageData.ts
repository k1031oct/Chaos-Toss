/**
 * ステージ定義 仕様書 §5
 * 座標系：x=左右、y=上、z=奥。プレイヤーは z≈0、ターゲットは z≈8.5〜12。
 * 1〜5 はプロトタイプ STAGES の値そのまま（WEB試遊の範囲）。6〜25 は本編（ダウンロード版）。
 *
 * 置き物（props）は見た目と当たり判定の両方に使う（src/core/StageGeometry.ts）。
 * 描いてあるものには必ず当たる、を守るため、描画側は props から形を作る。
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
    }
  /** ゴミ箱：口（半径 r・深さ h）から中に落とせば成功。y は底の高さ（0 より上ならバスケットゴールのように柱で支える） */
  | { readonly kind: 'bin'; readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly h: number };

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

/**
 * 置き物。すべて当たり判定あり。
 *  box    … 箱（x,z は中心、y は底の高さ、w×h×d）
 *  desk   … 学習机（天板と4本脚。下をくぐれる）
 *  pillar … 円柱（給水塔・柱・人体模型の台など）
 *  board  … 立て看板・イーゼル・ついたて（薄い板）
 */
export type PropMat =
  | 'brick'
  | 'bed'
  | 'counter'
  | 'lab'
  | 'shelf'
  | 'bookStack'
  | 'vault'
  | 'curtain'
  | 'stage'
  | 'lacquer'
  | 'cabinet'
  | 'building'
  | 'concrete'
  | 'glass'
  | 'tank'
  | 'plaster'
  | 'canvas';

export type PropDef = (
  | { readonly kind: 'box'; readonly x: number; readonly z: number; readonly w: number; readonly d: number; readonly h: number; readonly y?: number; readonly color: string }
  | { readonly kind: 'desk'; readonly x: number; readonly z: number; readonly w?: number; readonly d?: number; readonly h?: number; readonly color?: string }
  | { readonly kind: 'pillar'; readonly x: number; readonly z: number; readonly r: number; readonly h: number; readonly y?: number; readonly color: string }
  | { readonly kind: 'board'; readonly x: number; readonly z: number; readonly w: number; readonly h: number; readonly y?: number; readonly color: string }
) & {
  /** 3D 版で使う見た目（レンガ・本棚・ピアノなど）。省略すると木製。当たり判定には影響しない */
  readonly mat?: PropMat;
};

export type ThemeId =
  | 'incinerator'
  | 'infirmary'
  | 'homeec'
  | 'canal'
  | 'tripRoom'
  | 'classroom'
  | 'library'
  | 'gym'
  | 'science'
  | 'music'
  | 'rooftop'
  | 'artRoom';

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
  /** 背景テーマ（描画と、テーマの置き物の当たり判定） */
  readonly theme: ThemeId;
  /** ステージ固有の置き物（テーマの置き物に追加） */
  readonly props?: ReadonlyArray<PropDef>;
}

const DESK = '#B08A5A';

export const STAGES: ReadonlyArray<StageDef> = [
  // ---------------------------------------------------------------- 1〜5（WEB試遊）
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
  },

  // ---------------------------------------------------------------- 6〜9 教室
  {
    id: 5,
    nameJa: '教室のゴミ箱、0点の答案を隠せ',
    protoName: 'CLASSROOM BIN',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: 0.0, y: 0, z: 8.8, r: 0.8, h: 1.05 },
    wind: { baseX: 1.2, gustAmp: 0.6, freq: 0.6, fanSide: -1 },
    obstacles: [],
    theme: 'classroom',
    props: [
      { kind: 'desk', x: -3.2, z: 6.6 },
      { kind: 'desk', x: 3.2, z: 6.6 },
      { kind: 'desk', x: -3.2, z: 10.6 },
      { kind: 'desk', x: 3.2, z: 10.6 }
    ]
  },
  {
    id: 6,
    nameJa: '教卓の向こう、先生のゴミ箱',
    protoName: 'OVER THE DESK',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: 1.0, y: 0, z: 11.0, r: 0.75, h: 1.0 },
    wind: { baseX: -1.8, gustAmp: 0.9, freq: 0.7, fanSide: 1 },
    obstacles: [{ kind: 'roomba', x: -1.5, y: 0, z: 5.0, vx: 1.8, rangeX: 3.2, r: 0.7 }],
    theme: 'classroom',
    props: [
      { kind: 'box', x: 0.3, z: 8.4, w: 2.8, d: 1.0, h: 1.15, color: '#8A6A40' },
      { kind: 'desk', x: -4.0, z: 6.2 },
      { kind: 'desk', x: 4.0, z: 6.2 }
    ]
  },
  {
    id: 7,
    nameJa: '机の下をくぐらせろ',
    protoName: 'UNDER THE DESKS',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'cushion', x: -0.4, y: 0, z: 9.8, r: 1.25 },
    wind: { baseX: 2.0, gustAmp: 1.0, freq: 0.75, fanSide: -1 },
    obstacles: [{ kind: 'cat', x: 2.6, y: 0.1, z: 8.4, r: 1.0 }],
    theme: 'classroom',
    props: [
      { kind: 'desk', x: -3.6, z: 6.8 },
      { kind: 'desk', x: -1.2, z: 6.8 },
      { kind: 'desk', x: 1.2, z: 6.8 },
      { kind: 'desk', x: 3.6, z: 6.8 }
    ]
  },
  {
    id: 8,
    nameJa: '掃除の時間、ロボが三台',
    protoName: 'ROBO PATROL',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: 0.0, y: 0, z: 9.6, r: 0.85, h: 1.0 },
    wind: { baseX: -1.4, gustAmp: 1.2, freq: 0.9, fanSide: 1 },
    obstacles: [
      { kind: 'roomba', x: -2.5, y: 0, z: 4.6, vx: 2.6, rangeX: 3.6, r: 0.72 },
      { kind: 'roomba', x: 1.5, y: 0, z: 6.6, vx: -2.2, rangeX: 3.4, r: 0.72 },
      { kind: 'roomba', x: 0.0, y: 0, z: 8.2, vx: 3.0, rangeX: 3.0, r: 0.72 }
    ],
    theme: 'classroom',
    props: [
      { kind: 'desk', x: -4.4, z: 10.5 },
      { kind: 'desk', x: 4.4, z: 10.5 }
    ]
  },

  // ---------------------------------------------------------------- 10〜12 図書室
  {
    id: 9,
    nameJa: '図書室では静かに捨てろ',
    protoName: 'SILENT LIBRARY',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: -1.4, y: 0, z: 9.4, r: 0.75, h: 1.0 },
    wind: { baseX: 0.9, gustAmp: 0.5, freq: 0.5, fanSide: -1 },
    obstacles: [{ kind: 'cat', x: 1.4, y: 0.85, z: 6.4, r: 0.95 }],
    theme: 'library',
    props: [
      { kind: 'box', x: 0.6, z: 6.4, w: 3.0, d: 1.2, h: 0.8, color: '#7A5A3A' },
      { kind: 'box', x: -5.6, z: 10, w: 1.0, d: 4.0, h: 3.0, color: '#6B4A2E', mat: 'shelf' },
      { kind: 'box', x: 5.6, z: 10, w: 1.0, d: 4.0, h: 3.0, color: '#6B4A2E', mat: 'shelf' }
    ]
  },
  {
    id: 10,
    nameJa: '本棚の谷間に座布団',
    protoName: 'SHELF CANYON',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'cushion', x: 0.0, y: 0, z: 11.0, r: 1.1 },
    wind: { baseX: -2.6, gustAmp: 1.1, freq: 0.8, fanSide: 1 },
    obstacles: [],
    theme: 'library',
    props: [
      { kind: 'box', x: -2.1, z: 10.2, w: 0.6, d: 4.4, h: 2.6, color: '#6B4A2E', mat: 'shelf' },
      { kind: 'box', x: 2.1, z: 10.2, w: 0.6, d: 4.4, h: 2.6, color: '#6B4A2E', mat: 'shelf' }
    ]
  },
  {
    id: 11,
    nameJa: '返却期限切れの焚き火',
    protoName: 'OVERDUE BONFIRE',
    ruleType: 'dispose',
    ruleIcon: '🔥',
    target: { kind: 'flame', x: 1.4, y: 0, z: 10.0, r: 1.15, updraft: 8.0 },
    wind: { baseX: -2.2, gustAmp: 1.4, freq: 0.8, fanSide: 1 },
    obstacles: [{ kind: 'ufo', x: 0, y: 4.4, z: 7.2, vx: 2.0, rangeX: 3.5, beamR: 1.05 }],
    theme: 'library',
    props: [
      { kind: 'box', x: 0.3, z: 7.0, w: 1.0, d: 0.9, h: 1.3, color: '#C85A3A', mat: 'bookStack' },
      { kind: 'box', x: -1.6, z: 7.4, w: 0.9, d: 0.8, h: 0.8, color: '#4C8CC8', mat: 'bookStack' }
    ]
  },

  // ---------------------------------------------------------------- 13〜15 体育館
  {
    id: 12,
    nameJa: '跳び箱越しのマット',
    protoName: 'VAULT & MAT',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'bed', x: 0.0, y: 0.0, z: 10.6, halfW: 2.2, halfD: 1.4, centerR: 1.0 },
    wind: { baseX: 1.5, gustAmp: 1.0, freq: 0.7, fanSide: -1 },
    obstacles: [],
    theme: 'gym',
    props: [{ kind: 'box', x: 0.0, z: 7.6, w: 1.4, d: 1.0, h: 1.3, color: '#C9A46A', mat: 'vault' }]
  },
  {
    id: 13,
    nameJa: 'バスケットゴールは高い',
    protoName: 'HOOP BIN',
    ruleType: 'dispose',
    ruleIcon: '🏀',
    target: { kind: 'bin', x: 0.0, y: 1.9, z: 10.6, r: 0.7, h: 0.55 },
    wind: { baseX: -1.0, gustAmp: 0.8, freq: 0.6, fanSide: 1 },
    obstacles: [],
    theme: 'gym'
  },
  {
    id: 14,
    nameJa: '体育祭の大扇風機',
    protoName: 'SPORTS DAY GALE',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'cushion', x: -2.2, y: 0, z: 9.2, r: 1.3 },
    wind: { baseX: 3.6, gustAmp: 2.0, freq: 0.9, fanSide: -1 },
    obstacles: [{ kind: 'roomba', x: 1.0, y: 0, z: 6.0, vx: 2.4, rangeX: 3.6, r: 0.7 }],
    theme: 'gym',
    props: [{ kind: 'board', x: -1.4, z: 6.6, w: 2.4, h: 0.9, color: '#E8E2D2' }]
  },

  // ---------------------------------------------------------------- 16〜18 理科室
  {
    id: 15,
    nameJa: '理科室のアルコールランプ',
    protoName: 'LAB BURNER',
    ruleType: 'dispose',
    ruleIcon: '🔥',
    target: { kind: 'flame', x: 0.0, y: 0, z: 9.2, r: 0.95, updraft: 7.4 },
    wind: { baseX: -1.4, gustAmp: 1.0, freq: 0.8, fanSide: 1 },
    obstacles: [],
    theme: 'science',
    props: [
      { kind: 'box', x: -4.2, z: 9.0, w: 2.6, d: 1.6, h: 0.9, color: '#3A4A44', mat: 'lab' },
      { kind: 'box', x: 4.2, z: 9.0, w: 2.6, d: 1.6, h: 0.9, color: '#3A4A44', mat: 'lab' },
      { kind: 'box', x: 0.0, z: 12.4, w: 5.0, d: 1.4, h: 0.9, color: '#3A4A44', mat: 'lab' }
    ]
  },
  {
    id: 16,
    nameJa: '実験台の上の油浴',
    protoName: 'BENCH OIL BATH',
    ruleType: 'dispose',
    ruleIcon: '🍳',
    target: { kind: 'pan', x: 0.8, y: 0.95, z: 10.0, r: 1.0, rimR: 1.45 },
    wind: { baseX: 2.0, gustAmp: 1.2, freq: 0.85, fanSide: -1 },
    obstacles: [{ kind: 'cat', x: -2.2, y: 0.1, z: 7.0, r: 1.0 }],
    theme: 'science',
    props: [
      { kind: 'pillar', x: -0.4, z: 7.6, r: 0.22, h: 1.2, color: '#BFE6F2', mat: 'glass' },
      { kind: 'pillar', x: 0.4, z: 7.6, r: 0.22, h: 1.0, color: '#BFE6F2', mat: 'glass' }
    ]
  },
  {
    id: 17,
    nameJa: '人体模型が見ている',
    protoName: 'SKELETON WATCH',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: -2.0, y: 0, z: 10.0, r: 0.75, h: 1.0 },
    wind: { baseX: 2.2, gustAmp: 1.3, freq: 0.9, fanSide: -1 },
    obstacles: [{ kind: 'ufo', x: 1.5, y: 4.4, z: 7.4, vx: -2.2, rangeX: 3.6, beamR: 1.1 }],
    theme: 'science',
    props: [{ kind: 'pillar', x: -0.8, z: 8.0, r: 0.32, h: 2.6, color: '#EDE6D6', mat: 'plaster' }]
  },

  // ---------------------------------------------------------------- 19〜20 音楽室
  {
    id: 18,
    nameJa: 'ピアノの上はやめて',
    protoName: 'PIANO LID',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'cushion', x: 2.0, y: 0, z: 10.4, r: 1.05 },
    wind: { baseX: -2.0, gustAmp: 1.1, freq: 0.7, fanSide: 1 },
    obstacles: [{ kind: 'cat', x: -0.6, y: 1.35, z: 9.4, r: 0.95 }],
    theme: 'music',
    props: [{ kind: 'box', x: -1.5, z: 9.6, w: 3.0, d: 1.6, h: 1.3, color: '#1E1E22', mat: 'lacquer' }]
  },
  {
    id: 19,
    nameJa: '合唱コンクールのひな壇と川',
    protoName: 'CHOIR RIVER',
    ruleType: 'dispose',
    ruleIcon: '🌊',
    target: { kind: 'river', x: 0, y: 0, z: 10.4, halfDepth: 1.4, flowX: -2.8 },
    wind: { baseX: 2.4, gustAmp: 1.4, freq: 0.8, fanSide: -1 },
    obstacles: [{ kind: 'roomba', x: 0, y: 0, z: 5.4, vx: 2.4, rangeX: 3.6, r: 0.7 }],
    theme: 'music',
    props: [{ kind: 'box', x: 0, z: 7.4, w: 8.0, d: 0.8, h: 0.4, color: '#8A6A40' }]
  },

  // ---------------------------------------------------------------- 21〜23 屋上
  {
    id: 20,
    nameJa: '屋上の焼却缶、強風注意',
    protoName: 'ROOFTOP GALE',
    ruleType: 'dispose',
    ruleIcon: '🔥',
    target: { kind: 'flame', x: -1.0, y: 0, z: 10.4, r: 1.2, updraft: 9.0 },
    wind: { baseX: 4.0, gustAmp: 2.2, freq: 1.1, fanSide: -1 },
    obstacles: [],
    theme: 'rooftop',
    props: [{ kind: 'pillar', x: 4.6, z: 12.0, r: 1.0, h: 2.4, color: '#B8C4BE', mat: 'tank' }]
  },
  {
    id: 21,
    nameJa: 'プールの排水路、UFOが二機',
    protoName: 'POOL DRAIN',
    ruleType: 'dispose',
    ruleIcon: '🌊',
    target: { kind: 'river', x: 0, y: 0, z: 11.0, halfDepth: 1.5, flowX: 3.6 },
    wind: { baseX: -3.4, gustAmp: 1.8, freq: 0.9, fanSide: 1 },
    obstacles: [
      { kind: 'ufo', x: -2.0, y: 4.2, z: 6.8, vx: 2.6, rangeX: 3.8, beamR: 1.05 },
      { kind: 'ufo', x: 2.0, y: 4.8, z: 9.0, vx: -2.2, rangeX: 3.8, beamR: 1.05 }
    ],
    theme: 'rooftop',
    props: [{ kind: 'box', x: -2.6, z: 7.4, w: 2.0, d: 0.6, h: 0.5, color: '#9A7A50' }]
  },
  {
    id: 22,
    nameJa: '給水塔の影の布団干し',
    protoName: 'TANK SHADOW FUTON',
    ruleType: 'pinstop',
    ruleIcon: '◎',
    target: { kind: 'bed', x: 1.5, y: 0.35, z: 11.0, halfW: 1.8, halfD: 1.4, centerR: 0.9 },
    wind: { baseX: -3.8, gustAmp: 2.0, freq: 1.0, fanSide: 1 },
    obstacles: [
      { kind: 'cat', x: -1.0, y: 0.1, z: 6.6, r: 1.0 },
      { kind: 'ufo', x: 2.0, y: 4.6, z: 8.4, vx: -2.0, rangeX: 3.4, beamR: 1.0 }
    ],
    theme: 'rooftop',
    props: [{ kind: 'pillar', x: -2.4, z: 9.2, r: 0.9, h: 2.6, color: '#B8C4BE', mat: 'tank' }]
  },

  // ---------------------------------------------------------------- 24〜25 美術室
  {
    id: 23,
    nameJa: '美術室、油絵の具の鍋',
    protoName: 'PAINT POT',
    ruleType: 'dispose',
    ruleIcon: '🍳',
    target: { kind: 'pan', x: -1.0, y: 0.3, z: 9.6, r: 1.1, rimR: 1.6 },
    wind: { baseX: 2.6, gustAmp: 1.5, freq: 0.9, fanSide: -1 },
    obstacles: [
      { kind: 'cat', x: 2.2, y: 0.1, z: 6.8, r: 1.0 },
      { kind: 'roomba', x: 0, y: 0, z: 4.8, vx: 2.6, rangeX: 3.6, r: 0.7 }
    ],
    theme: 'artRoom',
    props: [
      { kind: 'board', x: 1.4, z: 7.2, w: 1.2, h: 1.8, color: '#D8C8A8', mat: 'canvas' },
      { kind: 'board', x: -3.6, z: 7.6, w: 1.2, h: 1.8, color: '#D8C8A8', mat: 'canvas' }
    ]
  },
  {
    id: 24,
    nameJa: '卒業制作、最後の一投',
    protoName: 'FINAL TOSS',
    ruleType: 'dispose',
    ruleIcon: '🗑',
    target: { kind: 'bin', x: 0.0, y: 0, z: 11.6, r: 0.7, h: 1.0 },
    wind: { baseX: -3.0, gustAmp: 2.0, freq: 1.0, fanSide: 1 },
    obstacles: [
      { kind: 'cat', x: -2.4, y: 0.1, z: 6.2, r: 1.0 },
      { kind: 'roomba', x: 0, y: 0, z: 4.6, vx: 2.8, rangeX: 3.6, r: 0.7 },
      { kind: 'ufo', x: 2.0, y: 4.6, z: 8.0, vx: -2.4, rangeX: 3.6, beamR: 1.0 }
    ],
    theme: 'artRoom',
    props: [
      { kind: 'board', x: -1.5, z: 8.6, w: 1.2, h: 1.7, color: '#D8C8A8', mat: 'canvas' },
      { kind: 'board', x: 1.5, z: 8.6, w: 1.2, h: 1.7, color: '#D8C8A8', mat: 'canvas' },
      { kind: 'pillar', x: 0.0, z: 9.9, r: 0.3, h: 1.3, color: '#EDE6D6', mat: 'plaster' }
    ]
  }
];

export const STAGE_COUNT = STAGES.length;

/** 本日の課題の土台にするステージ（WEB試遊と本編で同じ日に同じ課題になるよう、最初の5つに固定） */
const DAILY_BASE_COUNT = 5;

/**
 * 本日の課題：日付シードから「土台ステージ＋風＋ターゲット位置のずらし」を決める。
 * サーバー不要・全プレイヤー共通。
 */
export function buildDailyStage(seed: number): StageDef {
  const rng = new PRNG(seed);
  const base = STAGES[rng.int(0, DAILY_BASE_COUNT - 1)];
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

export { DESK as DESK_COLOR };
