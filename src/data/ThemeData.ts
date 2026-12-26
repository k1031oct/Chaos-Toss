/**
 * 背景テーマ（教室・図書室・体育館…）の見た目と、テーマに置いてある物。
 * 置き物はすべて当たり判定を持つ（src/core/StageGeometry.ts が StageDef.props と合わせて使う）。
 */
import type { PropDef, ThemeId } from './StageData';

export type FloorStyle = 'dirt' | 'concrete' | 'tile' | 'tatami' | 'wood' | 'gym';
export type WallStyle = 'brick' | 'windows' | 'fusuma' | 'plain' | 'blackboard' | 'shelves' | 'pegboard' | 'fence';
export type ThemeTime = 'morning' | 'noon' | 'afternoon' | 'sunset';

export interface ThemeDef {
  readonly time: ThemeTime;
  readonly floor: FloorStyle;
  readonly floorColor: string;
  readonly wall: WallStyle;
  readonly wallColor: string;
  /** 奥の壁の上（縦長画面で見える）。屋外は空の色 */
  readonly upperColor: string;
  readonly sideColor: string;
  /** 見物人の人数（1〜2） */
  readonly crowd: 1 | 2;
  readonly props: ReadonlyArray<PropDef>;
}

export const THEMES: Readonly<Record<ThemeId, ThemeDef>> = {
  incinerator: {
    time: 'afternoon',
    floor: 'dirt',
    floorColor: '#7A7066',
    wall: 'brick',
    wallColor: '#7B6A5C',
    upperColor: '#2A3A33',
    sideColor: '#2C3F37',
    crowd: 1,
    props: [
      { kind: 'box', x: 0, z: 14.4, w: 3.4, d: 2.0, h: 2.4, color: '#8A4B3A', mat: 'brick' },
      { kind: 'box', x: 0.9, z: 14.4, w: 0.7, d: 0.7, h: 6.0, y: 2.4, color: '#6F3B2E', mat: 'brick' }
    ]
  },
  infirmary: {
    time: 'afternoon',
    floor: 'tile',
    floorColor: '#BCD0C6',
    wall: 'windows',
    wallColor: '#DFE7E2',
    upperColor: '#2A3A33',
    sideColor: '#2C3F37',
    crowd: 1,
    props: [
      { kind: 'box', x: -5.4, z: 13, w: 3.2, d: 1.8, h: 0.95, color: '#E8ECE6', mat: 'bed' },
      { kind: 'pillar', x: -3.2, z: 12, r: 0.07, h: 3.6, color: '#B8C4BE' }
    ]
  },
  homeec: {
    time: 'noon',
    floor: 'tile',
    floorColor: '#D8D4C8',
    wall: 'windows',
    wallColor: '#E4DFD2',
    upperColor: '#2A3A33',
    sideColor: '#2C3F37',
    crowd: 2,
    props: [
      { kind: 'box', x: 0, z: 14, w: 16, d: 1.4, h: 0.9, color: '#C9C2B2', mat: 'counter' },
      { kind: 'box', x: -4, z: 15.7, w: 1.6, d: 0.2, h: 1.6, y: 3.4, color: '#6B7A74', mat: 'cabinet' }
    ]
  },
  canal: {
    time: 'afternoon',
    floor: 'dirt',
    floorColor: '#6F7D5E',
    wall: 'plain',
    wallColor: '#CFC8B4',
    upperColor: '#9FC4D8',
    sideColor: '#52604F',
    crowd: 1,
    props: [
      { kind: 'box', x: 0, z: 12.2, w: 18, d: 0.3, h: 1.0, color: '#7A8580', mat: 'concrete' },
      { kind: 'box', x: 0, z: 15.4, w: 18, d: 0.4, h: 7.0, color: '#D8D2C0', mat: 'building' }
    ]
  },
  tripRoom: {
    time: 'morning',
    floor: 'tatami',
    floorColor: '#B5B277',
    wall: 'fusuma',
    wallColor: '#D9C9A0',
    upperColor: '#2A3A33',
    sideColor: '#2C3F37',
    crowd: 2,
    props: [{ kind: 'box', x: 5.2, z: 13.6, w: 3.6, d: 1.2, h: 0.5, color: '#6B4A2E' }]
  },
  classroom: {
    time: 'morning',
    floor: 'wood',
    floorColor: '#B08A5A',
    wall: 'blackboard',
    wallColor: '#E6E0CC',
    upperColor: '#2A3A33',
    sideColor: '#3A4A40',
    crowd: 2,
    props: [{ kind: 'box', x: -6.5, z: 15.0, w: 3.0, d: 1.0, h: 1.4, color: '#8A6A40' }]
  },
  library: {
    time: 'afternoon',
    floor: 'wood',
    floorColor: '#8A6A48',
    wall: 'shelves',
    wallColor: '#D8CCB0',
    upperColor: '#2A3A33',
    sideColor: '#3A3428',
    crowd: 1,
    props: [{ kind: 'box', x: 0, z: 15.3, w: 18, d: 0.8, h: 3.4, color: '#6B4A2E', mat: 'shelf' }]
  },
  gym: {
    time: 'noon',
    floor: 'gym',
    floorColor: '#D6A866',
    wall: 'windows',
    wallColor: '#E8E2D2',
    upperColor: '#4A5A54',
    sideColor: '#B8AE96',
    crowd: 2,
    props: [
      { kind: 'box', x: 0, z: 15.4, w: 6.0, d: 1.0, h: 1.2, color: '#9A7A50', mat: 'stage' },
      { kind: 'box', x: 0, z: 15.4, w: 6.0, d: 0.2, h: 0.5, y: 1.2, color: '#C85A3A', mat: 'curtain' }
    ]
  },
  science: {
    time: 'noon',
    floor: 'tile',
    floorColor: '#C8D0CC',
    wall: 'windows',
    wallColor: '#DDE4E0',
    upperColor: '#2A3A33',
    sideColor: '#2C3F37',
    crowd: 1,
    props: [{ kind: 'box', x: 6.4, z: 14.8, w: 2.4, d: 1.0, h: 2.6, color: '#7A8A84', mat: 'cabinet' }]
  },
  music: {
    time: 'sunset',
    floor: 'wood',
    floorColor: '#9C7450',
    wall: 'pegboard',
    wallColor: '#EFE8D6',
    upperColor: '#2A3A33',
    sideColor: '#4A3A30',
    crowd: 2,
    props: [{ kind: 'box', x: 6.0, z: 14.6, w: 2.6, d: 1.2, h: 1.1, color: '#2E2A26', mat: 'lacquer' }]
  },
  rooftop: {
    time: 'sunset',
    floor: 'concrete',
    floorColor: '#9A9A94',
    wall: 'fence',
    wallColor: '#8FA9B8',
    upperColor: '#F0B07A',
    sideColor: '#6A7A80',
    crowd: 1,
    props: [{ kind: 'box', x: -6.2, z: 14.8, w: 2.4, d: 2.0, h: 2.2, color: '#B8C4BE', mat: 'concrete' }]
  },
  artRoom: {
    time: 'afternoon',
    floor: 'wood',
    floorColor: '#B99A70',
    wall: 'windows',
    wallColor: '#ECE6D8',
    upperColor: '#2A3A33',
    sideColor: '#4A4034',
    crowd: 1,
    props: [{ kind: 'box', x: 5.8, z: 14.6, w: 3.0, d: 1.2, h: 0.9, color: '#C9C2B2', mat: 'counter' }]
  }
};
