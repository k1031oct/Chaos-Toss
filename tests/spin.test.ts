import { describe, expect, it } from 'vitest';
import { TossSim, type Loadout } from '../src/core/TossPhysics';
import { getAnimal, getPaper } from '../src/data/PaperCatalog';
import { STAGES, type StageDef } from '../src/data/StageData';

const lo = (crumple = 0.95, paper = 'news'): Loadout => ({ paper: getPaper(paper), animal: getAnimal('plain'), crumple, enchant: null });
/** 風なし・お邪魔なしのステージ */
const calm = (stage: StageDef): StageDef => ({ ...stage, wind: { ...stage.wind, baseX: 0, gustAmp: 0 }, obstacles: [] });
const STAGE = calm(STAGES[0]);

type Start = { x?: number; y?: number; z?: number; vx?: number; vy?: number; vz?: number; wx?: number; wy?: number; wz?: number };

function fly(at: Start, frames: number, loadout = lo()) {
  const sim = new TossSim(STAGE, loadout, 2);
  const b = sim.balls[0];
  sim.phase = 'flying';
  b.status = 'flying';
  Object.assign(b, { x: 0, y: 1.0, z: 1.5, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ...at });
  let maxY = b.y;
  const events: string[] = [];
  for (let i = 0; i < frames && b.status === 'flying'; i++) {
    sim.step();
    maxY = Math.max(maxY, b.y);
    for (const e of sim.events) events.push(e.kind);
  }
  return { sim, b, maxY, events };
}

describe('回転と空気', () => {
  it('バックスピンは浮き上がる力（マグヌス）で高く飛ぶ', () => {
    const plain = fly({ vy: 4, vz: 6 }, 40);
    const back = fly({ vy: 4, vz: 6, wx: -18 }, 40);
    expect(back.maxY).toBeGreaterThan(plain.maxY + 0.05);
  });

  it('トップスピンは早く落ちる', () => {
    const plain = fly({ vy: 4, vz: 6 }, 40);
    const top = fly({ vy: 4, vz: 6, wx: 18 }, 40);
    expect(top.maxY).toBeLessThan(plain.maxY - 0.05);
  });

  it('横回転は曲がる（ωy>0 で +x へ）', () => {
    const right = fly({ vy: 4, vz: 6, wy: 15 }, 40);
    const left = fly({ vy: 4, vz: 6, wy: -15 }, 40);
    expect(right.b.x).toBeGreaterThan(0.05);
    expect(left.b.x).toBeLessThan(-0.05);
    expect(right.b.x).toBeCloseTo(-left.b.x, 6);
  });

  it('速く回っているほど空気抵抗が増える（進む向きの軸の回転なので、ほとんど曲がらない）', () => {
    const plain = fly({ vy: 0.5, vz: 7, y: 3 }, 20);
    const spin = fly({ vy: 0.5, vz: 7, y: 3, wz: 30 }, 20);
    expect(spin.b.vz).toBeLessThan(plain.b.vz);
    expect(Math.abs(spin.b.x)).toBeLessThan(0.05);
  });

  it('平たい紙には回転の空気の効果がない（ひらひらで表す）', () => {
    const a = fly({ vy: 4, vz: 6 }, 30, lo(0));
    const b = fly({ vy: 4, vz: 6, wx: -18 }, 30, lo(0));
    expect(b.b.y).toBeCloseTo(a.b.y, 9);
  });

  it('空気で回転は少しずつ弱まる', () => {
    const r = fly({ vy: 4, vz: 6, wx: -18 }, 30);
    expect(Math.abs(r.b.wx)).toBeLessThan(18);
    expect(Math.abs(r.b.wx)).toBeGreaterThan(5);
  });
});

describe('接触の摩擦', () => {
  /** 床に斜めに落として、止まるまでに進んだ距離 */
  const slideDist = (wx: number, paper = 'news') => {
    const r = fly({ y: 0.6, vy: -3, vz: 4, wx }, 600, lo(0.95, paper));
    return r.b.z - 1.5;
  };

  it('床ではバックスピンは手前へ戻り、トップスピンは前へ転がる', () => {
    const back = slideDist(-25);
    const none = slideDist(0);
    const top = slideDist(25);
    expect(back).toBeLessThan(none);
    expect(top).toBeGreaterThan(none);
  });

  it('床に当たると、すべりが回転に変わる（回っていなかった玉が前へ転がる向きに回り出す）', () => {
    const sim = new TossSim(STAGE, lo(), 2);
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    Object.assign(b, { x: 0, y: b.radius + 0.02, z: 2, vx: 0, vy: -3, vz: 5, wx: 0, wy: 0, wz: 0 });
    for (let i = 0; i < 3; i++) sim.step();
    // +z へ進む玉の転がり：接地点が止まる向き → ωx > 0
    expect(b.wx).toBeGreaterThan(1);
    expect(b.vz).toBeLessThan(5);
  });

  it('止まりやすい紙（紙やすり）ほど床の摩擦で回転が速く変わる', () => {
    const hit = (paper: string) => {
      const sim = new TossSim(STAGE, lo(0.95, paper), 2);
      const b = sim.balls[0];
      sim.phase = 'flying';
      b.status = 'flying';
      Object.assign(b, { x: 0, y: b.radius + 0.01, z: 2, vx: 0, vy: -1.5, vz: 6, wx: -20, wy: 0, wz: 0 });
      sim.step();
      sim.step();
      return b.wx;
    };
    expect(hit('sand')).toBeGreaterThan(hit('photo'));
  });

  it('壁をこすると回転がつく', () => {
    // 右の壁へ、奥へ進みながら当てる
    const r = fly({ x: 9.6, y: 3, z: 4, vx: 6, vy: 0, vz: 5 }, 30);
    expect(r.events).toContain('bounceWall');
    expect(Math.abs(r.b.wy)).toBeGreaterThan(1);
  });

  it('同じ入力なら回転も含めて必ず同じ結果（決定論）', () => {
    const a = fly({ vy: 4, vz: 6, wx: -12, wy: 7 }, 300);
    const b = fly({ vy: 4, vz: 6, wx: -12, wy: 7 }, 300);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
  });
});

describe('投げたときの回転', () => {
  it('弾くとバックスピン、横へ狙うと横回転、強く弾くほど速く回る', () => {
    const sim1 = new TossSim(STAGE, lo(), 1);
    sim1.throwBall({ dx: 0, dy: -120 });
    const sim2 = new TossSim(STAGE, lo(), 1);
    sim2.throwBall({ dx: 0, dy: -200 });
    expect(sim1.balls[0].wx).toBeLessThan(0);
    expect(sim2.balls[0].wx).toBeLessThan(sim1.balls[0].wx);
    const sim3 = new TossSim(STAGE, lo(), 1);
    sim3.throwBall({ dx: 80, dy: -150 });
    expect(sim3.balls[0].wy).not.toBe(0);
  });
});
