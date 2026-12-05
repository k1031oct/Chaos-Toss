/**
 * ステージの「固い物」の形（当たり判定）。描画（2D・3D）もここの寸法を使って描くので、
 * 見えている段差・壁・置き物には必ず当たる。
 *
 *  ・部屋の壁：左右 x=±ROOM.halfX、奥 z=ROOM.backZ（跳ね返る）
 *  ・テーマの置き物（ThemeData）とステージの置き物（StageDef.props）
 *  ・ターゲットの本体（焼却炉のドラム缶の壁、コンロ、座布団や布団の側面、用水路の縁石、ゴミ箱の壁）
 *  ・扇風機と見物人の段ボール板
 */
import { TOSS } from './TossConstants';
import { THEMES } from '../data/ThemeData';
import type { PropDef, StageDef, TargetDef } from '../data/StageData';

export const ROOM = {
  /** 左右の壁の位置（内側の面） */
  halfX: 9.5,
  /** 奥の壁の位置（内側の面） */
  backZ: 16.0,
  /** 壁の高さ（これより上は場外へ抜ける） */
  height: 12
} as const;

export interface BoxCollider {
  readonly kind: 'box';
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** 縦向きの円柱。rIn > 0 なら中が空洞の筒（ドラム缶・ゴミ箱の壁） */
export interface CylCollider {
  readonly kind: 'cyl';
  readonly x: number;
  readonly z: number;
  readonly rIn: number;
  readonly rOut: number;
  readonly y0: number;
  readonly y1: number;
}

export type Collider = BoxCollider | CylCollider;

/** 学習机の寸法 */
export const DESK = { w: 1.2, d: 0.8, h: 1.0, top: 0.06, leg: 0.07, color: '#B08A5A' } as const;
/** 立て板の厚み */
export const BOARD_D = 0.12;

/** 段ボールの扇風機と見物人の板（描画と同じ位置・大きさ） */
export interface StandeeSpot {
  readonly kind: 'fan' | 'kidA' | 'kidB';
  readonly x: number;
  readonly z: number;
  readonly h: number;
  readonly w: number;
  readonly flip: boolean;
}

export function standeeSpots(stage: StageDef): StandeeSpot[] {
  const side = -stage.wind.fanSide;
  const spots: StandeeSpot[] = [
    { kind: 'fan', x: stage.wind.fanSide * TOSS.FAN.x, z: TOSS.FAN.z, h: 2.1, w: 0.9, flip: stage.wind.fanSide > 0 },
    { kind: 'kidA', x: side * 6.2, z: 12.5, h: 2.6, w: 1.1, flip: false }
  ];
  if (THEMES[stage.theme].crowd > 1) spots.push({ kind: 'kidB', x: side * 4.6, z: 13.4, h: 2.4, w: 1.0, flip: true });
  return spots;
}

function box(cx: number, y0: number, cz: number, w: number, h: number, d: number): BoxCollider {
  return { kind: 'box', minX: cx - w / 2, maxX: cx + w / 2, minY: y0, maxY: y0 + h, minZ: cz - d / 2, maxZ: cz + d / 2 };
}

export function propColliders(p: PropDef): Collider[] {
  switch (p.kind) {
    case 'box':
      return [box(p.x, p.y ?? 0, p.z, p.w, p.h, p.d)];
    case 'board':
      return [box(p.x, p.y ?? 0, p.z, p.w, p.h, BOARD_D)];
    case 'pillar':
      return [{ kind: 'cyl', x: p.x, z: p.z, rIn: 0, rOut: p.r, y0: p.y ?? 0, y1: (p.y ?? 0) + p.h }];
    case 'desk': {
      const w = p.w ?? DESK.w;
      const d = p.d ?? DESK.d;
      const h = p.h ?? DESK.h;
      const out: Collider[] = [box(p.x, h - DESK.top, p.z, w, DESK.top, d)];
      const lx = w / 2 - DESK.leg;
      const lz = d / 2 - DESK.leg;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(p.x + sx * lx, 0, p.z + sz * lz, DESK.leg, h - DESK.top, DESK.leg));
      return out;
    }
  }
}

/** ゴミ箱の壁の厚み */
export const BIN_WALL = 0.07;

export function targetColliders(t: TargetDef): Collider[] {
  switch (t.kind) {
    case 'flame':
      // 焼却炉のドラム缶（高さ 0.9 の筒）。中に落ちれば燃える
      return [{ kind: 'cyl', x: t.x, z: t.z, rIn: t.r * 0.9, rOut: t.r * 0.95, y0: 0, y1: 0.9 }];
    case 'cushion':
      // 座布団の側面（上面はターゲット側で止める判定をする）
      return [box(t.x, 0, t.z, t.r * 1.76, 0.36, t.r * 1.76)];
    case 'pan':
      // コンロ台（鍋の外に落ちたら台の上に乗る）
      return [box(t.x, 0, t.z, 5.2, Math.max(0.02, t.y - 0.02), 3.2)];
    case 'bed':
      return [box(t.x, 0, t.z, t.halfW * 2, t.y + 0.25, t.halfD * 2)];
    case 'river': {
      const out: Collider[] = [];
      for (const s of [-1, 1]) out.push(box(0, 0, t.z + s * (t.halfDepth + 0.11), 22, 0.16, 0.22));
      return out;
    }
    case 'bin': {
      const out: Collider[] = [{ kind: 'cyl', x: t.x, z: t.z, rIn: t.r, rOut: t.r + BIN_WALL, y0: t.y, y1: t.y + t.h }];
      if (t.y > 0.05) {
        // 宙に浮いたゴミ箱：底板・支柱・後ろの板（バスケットゴール）
        out.push({ kind: 'cyl', x: t.x, z: t.z, rIn: 0, rOut: t.r + BIN_WALL, y0: t.y - 0.06, y1: t.y });
        out.push({ kind: 'cyl', x: t.x, z: t.z + t.r + 0.9, rIn: 0, rOut: 0.08, y0: 0, y1: t.y + 1.1 });
        out.push(box(t.x, t.y - 0.25, t.z + t.r + 0.3, 1.8, 1.3, BOARD_D));
      }
      return out;
    }
  }
}

const cache = new WeakMap<StageDef, ReadonlyArray<Collider>>();

/** ステージの固い物すべて（壁は別：ROOM） */
export function stageColliders(stage: StageDef): ReadonlyArray<Collider> {
  const hit = cache.get(stage);
  if (hit) return hit;
  const out: Collider[] = [];
  for (const p of THEMES[stage.theme].props) out.push(...propColliders(p));
  for (const p of stage.props ?? []) out.push(...propColliders(p));
  out.push(...targetColliders(stage.target));
  for (const s of standeeSpots(stage)) out.push(box(s.x, 0, s.z, s.w, s.h, BOARD_D));
  cache.set(stage, out);
  return out;
}

/** すべての置き物（テーマ＋ステージ）。描画用 */
export function stageProps(stage: StageDef): ReadonlyArray<PropDef> {
  return [...THEMES[stage.theme].props, ...(stage.props ?? [])];
}
