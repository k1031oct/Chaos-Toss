import { describe, expect, it } from 'vitest';
import { FLAT_SHEET, squeeze, packShape, unpackShape, shapeFromLegacyLevel, MAX_SQUEEZES, type CrumpleShape } from '../src/core/CrumpleShape';
import { TossSim, type Loadout } from '../src/core/TossPhysics';
import { TossReplay } from '../src/core/TossReplay';
import { getAnimal, getPaper } from '../src/data/PaperCatalog';
import { STAGES, type StageDef } from '../src/data/StageData';

const press = (paper: string, taps: Array<[number, number]>): CrumpleShape =>
  taps.reduce((s, [u, v]) => squeeze(s, u, v, getPaper(paper)), FLAT_SHEET);
const center = (k: number): Array<[number, number]> => Array.from({ length: k }, () => [0, 0]);
const lo = (paper: string, s: CrumpleShape): Loadout => ({ paper: getPaper(paper), animal: getAnimal('plain'), crumple: s.t, lop: s.l, flat: s.f, enchant: null });
/** 風なし・お邪魔なし・的は遠く */
const open: StageDef = { ...STAGES[0], wind: { ...STAGES[0].wind, baseX: 0, gustAmp: 0 }, obstacles: [], target: { kind: 'cushion', x: 0, y: 0, z: 40, r: 0.1 } };

describe('丸める操作', () => {
  it('同じ押し方なら必ず同じ形（決定論）', () => {
    const taps: Array<[number, number]> = [[0.1, -0.3], [-0.8, 0.2], [0, 0], [0.5, 0.9]];
    expect(press('news', taps)).toEqual(press('news', taps));
  });
  it('押すほど締まり、平たさは消える。上限は紙ごとに違う', () => {
    const a = press('news', center(2));
    const b = press('news', center(8));
    expect(b.t).toBeGreaterThan(a.t);
    expect(b.f).toBeLessThan(a.f);
    expect(press('copy', center(MAX_SQUEEZES)).t).toBeLessThanOrEqual(getPaper('copy').maxTight);
    expect(press('foil', center(MAX_SQUEEZES)).t).toBeGreaterThan(press('copy', center(MAX_SQUEEZES)).t);
    expect(press('tissue', center(3)).t).toBeGreaterThan(press('copy', center(3)).t);
  });
  it('右端ばかり押すと右に偏る', () => {
    const s = press('news', [[1, 0], [0.9, 0.1], [1, -0.1], [0.8, 0]]);
    expect(s.l).toBeGreaterThan(0.3);
    expect(press('news', [[-1, 0], [-0.9, 0.1], [-1, -0.1]]).l).toBeLessThan(-0.3);
  });
  it('右に偏った玉は右へ曲がる', () => {
    const fly = (s: CrumpleShape): number => {
      const sim = new TossSim(open, lo('news', s), 1);
      sim.throwBall({ dx: 0, dy: -160 });
      for (let i = 0; i < 50; i++) sim.step();
      return sim.balls[0].x;
    };
    const even = press('news', center(6));
    const right = { ...even, l: 0.8 };
    const left = { ...even, l: -0.8 };
    expect(fly(right)).toBeGreaterThan(fly(even) + 0.2);
    expect(fly(left)).toBeLessThan(fly(even) - 0.2);
  });
  it('平らな紙は玉より手前に落ちる（空気をたくさん受ける）', () => {
    // 最初に床へ着いた奥行き（部屋の壁や置き物で跳ね返った後の位置ではなく）
    const land = (s: CrumpleShape): number => {
      const sim = new TossSim(open, lo('copy', s), 1);
      sim.throwBall({ dx: 0, dy: -160 });
      const b = sim.balls[0];
      for (let i = 0; i < 600 && sim.phase === 'flying'; i++) {
        sim.step();
        if (b.y <= b.radius + 0.001) return b.z;
      }
      return b.z;
    };
    expect(land(FLAT_SHEET)).toBeLessThan(land(press('copy', center(8))) - 0.5);
  });
  it('旧3段階は平たさ・偏りなし（以前と同じ飛び方）', () => {
    const s = shapeFromLegacyLevel(1);
    expect(s.t).toBe(0.6);
    expect(s.l).toBe(0);
    expect(s.f).toBe(0);
  });
});

describe('リプレイ v2', () => {
  it('形を含めて encode → decode で一致', () => {
    const s = press('washi', [[0.2, 0.1], [-0.6, 0.4], [0, 0]]);
    const r = new TossReplay();
    r.begin(2, null);
    r.record({ p: 'washi', a: 'plain', s: packShape(s), e: null, x: 12, y: -150, f: 33 });
    const p = TossReplay.parse(r.exportShareUrl('https://x/').split('?replay=')[1]);
    expect(p?.v).toBe(2);
    expect(unpackShape(p?.t[0].s)).toEqual(s);
  });
  it('旧 v1 の URL も読める', () => {
    const json = JSON.stringify({ v: 1, st: 0, d: null, t: [{ p: 'tissue', a: 'plain', c: 2, e: null, x: 0, y: -150, f: 10 }] });
    const code = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(TossReplay.parse(code)?.t[0].c).toBe(2);
  });
});
