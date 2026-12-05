import { describe, expect, it } from 'vitest';
import { TossSim, type Loadout } from '../src/core/TossPhysics';
import { TOSS } from '../src/core/TossConstants';
import { getAnimal, getPaper, CRUMPLE_LEVELS } from '../src/data/PaperCatalog';
import { STAGES, type StageDef, buildDailyStage } from '../src/data/StageData';

function lo(paper: string, crumple = 1, enchant: Loadout['enchant'] = null, animal = 'plain'): Loadout {
  return { paper: getPaper(paper), animal: getAnimal(animal), crumple: CRUMPLE_LEVELS[crumple], enchant };
}

/** 風なし・お邪魔なしの検証用ステージ */
function calm(stage: StageDef): StageDef {
  return { ...stage, wind: { ...stage.wind, baseX: 0, gustAmp: 0 }, obstacles: [] };
}

describe('T1 風の影響', () => {
  it('同じ投げ方でティッシュはアルミより風下へ大きくずれる', () => {
    const stage: StageDef = { ...STAGES[0], wind: { ...STAGES[0].wind, gustAmp: 0 }, target: { kind: 'cushion', x: 0, y: 0, z: 40, r: 0.1 } };
    const input = { dx: 0, dy: -160 };
    const a = new TossSim(stage, lo('tissue'), 2);
    const b = new TossSim(stage, lo('foil'), 2);
    a.throwBall(input);
    b.throwBall(input);
    for (let i = 0; i < 24; i++) {
      a.step();
      b.step();
    }
    // baseX < 0 なので左（-x）へ流される
    expect(a.balls[0].x).toBeLessThan(b.balls[0].x - 0.1);
  });

  it('扇風機の正面ほど風が強い（本当の風の発生源）', () => {
    const sim = new TossSim(STAGES[0], lo('tissue'), 1);
    expect(sim.fanFactor(2, 1.55, 6.2)).toBeGreaterThan(sim.fanFactor(-4, 1.55, 6.2));
    expect(sim.fanFactor(2, 1.55, 6.2)).toBeGreaterThan(sim.fanFactor(2, 1.55, 0));
  });
});

describe('T2 炎', () => {
  const stage = calm(STAGES[0]);
  const drop = (paper: string) => {
    const sim = new TossSim(stage, lo(paper), 2);
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    b.x = stage.target.x;
    b.z = stage.target.z;
    b.y = 1.1;
    b.vy = -3;
    sim.runToEnd();
    return sim;
  };
  it('炎の真上から入れたティッシュは燃える', () => {
    const sim = drop('tissue');
    expect(sim.outcome?.success).toBe(true);
    expect(sim.balls[0].status).toBe('burned');
  });
  it('アルミ（耐火）は燃えずに跳ね返る', () => {
    const sim = drop('foil');
    expect(sim.balls[0].status).not.toBe('burned');
    expect(sim.outcome?.success).toBe(false);
  });
});

describe('T3 水切り', () => {
  const stage = calm(STAGES[3]);
  const skim = (paper: string) => {
    const sim = new TossSim(stage, lo(paper), 2);
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    b.x = 0;
    b.z = stage.target.z - 1.6;
    b.y = 0.4;
    b.vz = 7.5;
    b.vy = -2;
    let skips = 0;
    for (let i = 0; i < 600 && sim.phase === 'flying'; i++) {
      sim.step();
      skips += sim.events.filter((e) => e.kind === 'waterSkip').length;
    }
    return { sim, skips };
  };
  it('耐水紙を速く低く投げると川で跳ねる', () => {
    expect(skim('baking').skips).toBeGreaterThanOrEqual(1);
  });
  it('ティッシュは跳ねずに沈んで流れる', () => {
    const r = skim('tissue');
    expect(r.skips).toBe(0);
    expect(r.sim.balls[0].status).toBe('floating');
  });
});

describe('T4 止める', () => {
  const stage = calm(STAGES[1]);
  const land = (vy: number, paper = 'washi') => {
    const sim = new TossSim(stage, lo(paper, 0), 2);
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    b.x = stage.target.x;
    b.z = stage.target.z;
    b.y = 0.36 + b.radius + 0.05;
    b.vy = vy;
    return sim.runToEnd();
  };
  it('低速で着地するとクリア', () => {
    expect(land(-0.8)?.success).toBe(true);
  });
  it('画用紙を高速でぶつけると跳ねて外へ出る', () => {
    const sim = new TossSim(stage, lo('copy', 2), 2);
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    b.x = stage.target.x + 1.2;
    b.z = stage.target.z;
    b.y = 0.7;
    b.vy = -9;
    b.vx = 3.5;
    const out = sim.runToEnd();
    expect(sim.balls[0].bounces).toBeGreaterThan(0);
    expect(out?.success).toBe(false);
  });
});

describe('T5 お邪魔', () => {
  const stage: StageDef = { ...calm(STAGES[2]), obstacles: STAGES[2].obstacles };
  const nearCat = (paper: string) => {
    const sim = new TossSim(stage, lo(paper), 2);
    const cat = sim.obstacles[0];
    const b = sim.balls[0];
    sim.phase = 'flying';
    b.status = 'flying';
    b.x = cat.x;
    b.y = cat.y + 0.85;
    b.z = cat.z - 0.6;
    b.vz = 2;
    sim.step();
    return sim;
  };
  it('猫に近づいた紙ははたかれる', () => {
    expect(nearCat('tissue').events.some((e) => e.kind === 'catSwat')).toBe(true);
  });
  it('和紙なら猫は大人しい', () => {
    expect(nearCat('washi').events.some((e) => e.kind === 'catSwat')).toBe(false);
  });
});

describe('T6 終了保証', () => {
  it('どの入力でも 6 秒以内に結果が出る', () => {
    const inputs = [
      { dx: 0, dy: -200 },
      { dx: 300, dy: -30 },
      { dx: -260, dy: 240 },
      { dx: 10, dy: -400 },
      { dx: -500, dy: -500 }
    ];
    for (const st of [...STAGES, buildDailyStage(12345)]) {
      for (const inp of inputs) {
        for (const paper of ['tissue', 'foil', 'gold']) {
          for (const enchant of [null, 'clone', 'passion'] as const) {
            const sim = new TossSim(st, lo(paper, 1, enchant), 1);
            expect(sim.throwBall(inp)).toBe(true);
            const out = sim.runToEnd(Math.ceil(TOSS.MAX_FLIGHT_SEC * 60) + 2);
            expect(out).not.toBeNull();
          }
        }
      }
    }
  });
  it('短すぎるドラッグは投げない', () => {
    const sim = new TossSim(STAGES[0], lo('tissue'), 1);
    expect(sim.throwBall({ dx: 5, dy: -10 })).toBe(false);
    expect(sim.phase).toBe('ready');
  });
});

describe('T7 決定論', () => {
  it('同条件・同入力で 1,800 フレーム後の状態ハッシュが一致', () => {
    const run = () => {
      const sim = new TossSim(STAGES[4], lo('news', 1, 'clone'), 1, 1.234);
      sim.throwBall({ dx: 40, dy: -190 });
      for (let i = 0; i < 1800; i++) sim.step();
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});

describe('遊べることの確認', () => {
  it('各ステージで、どれかの紙と投げ方でクリアできる', () => {
    for (const st of STAGES) {
      let cleared = false;
      outer: for (const paper of ['tissue', 'news', 'washi', 'copy']) {
        for (let c = 0; c < 3; c++) {
          for (let dx = -240; dx <= 240 && !cleared; dx += 24) {
            for (let dy = -60; dy >= -420; dy -= 24) {
              const sim = new TossSim(st, lo(paper, c), 2);
              sim.throwBall({ dx, dy });
              if (sim.runToEnd()?.success) {
                cleared = true;
                break outer;
              }
            }
          }
        }
      }
      expect(cleared, `stage ${st.id} ${st.protoName}`).toBe(true);
    }
  });

  it('1投目の成功にはボーナスが付く', () => {
    const st = STAGES[0];
    for (let dx = -240; dx <= 240; dx += 12) {
      for (let dy = -60; dy >= -420; dy -= 12) {
        const a = new TossSim(st, lo('tissue'), 1);
        a.throwBall({ dx, dy });
        const oa = a.runToEnd();
        if (oa?.success) {
          const b = new TossSim(st, lo('tissue'), 2);
          b.throwBall({ dx, dy });
          const ob = b.runToEnd();
          expect(oa.score - (ob?.score ?? 0)).toBe(60);
          return;
        }
      }
    }
    throw new Error('stage 0 not clearable');
  });
});
