import { describe, expect, it } from 'vitest';
import { TossSim, type Loadout } from '../src/core/TossPhysics';
import { getAnimal, getPaper, PAPER_MATERIALS, CRUMPLE_LEVELS } from '../src/data/PaperCatalog';
import { STAGES, STAGE_COUNT, buildDailyStage, type StageDef } from '../src/data/StageData';
import { THEMES } from '../src/data/ThemeData';
import { ROOM, propColliders, stageColliders, stageProps } from '../src/core/StageGeometry';
import { CHAOS_TOSS_STORE_BRIDGE, TRIAL_MAX_STAGE } from '../src/data/EditionConfig';
import { setSeriesEditionOverrideForTest } from '../src/store/StoreBridge';
import { cutRadius, rectRadius } from '../src/render/PaperArt';

const lo = (paper: string, crumple = 2): Loadout => ({ paper: getPaper(paper), animal: getAnimal('plain'), crumple: CRUMPLE_LEVELS[crumple], enchant: null });
const calm = (stage: StageDef): StageDef => ({ ...stage, wind: { ...stage.wind, baseX: 0, gustAmp: 0 }, obstacles: [] });

/** 紙くずを好きな位置・速度から飛ばして、毎フレームの位置を記録する */
function launch(stage: StageDef, at: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number }, paper = 'news') {
  const sim = new TossSim(stage, lo(paper), 2);
  const b = sim.balls[0];
  sim.phase = 'flying';
  b.status = 'flying';
  Object.assign(b, { vx: 0, vy: 0, vz: 0, ...at });
  const path: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < 600 && sim.phase === 'flying'; i++) {
    sim.step();
    path.push({ x: b.x, y: b.y, z: b.z });
  }
  return { sim, b, path };
}

describe('ステージの数と版の分け方', () => {
  it('全25ステージ、WEB試遊は最初の5つ', () => {
    expect(STAGE_COUNT).toBe(25);
    expect(TRIAL_MAX_STAGE).toBe(5);
    setSeriesEditionOverrideForTest('WEB_TRIAL');
    expect(CHAOS_TOSS_STORE_BRIDGE.isStageAvailable(5)).toBe(true);
    expect(CHAOS_TOSS_STORE_BRIDGE.isStageAvailable(6)).toBe(false);
    setSeriesEditionOverrideForTest('FULL');
    expect(CHAOS_TOSS_STORE_BRIDGE.isStageAvailable(25)).toBe(true);
    setSeriesEditionOverrideForTest(null);
    expect(new Set(STAGES.map((s) => s.id)).size).toBe(25);
  });
  it('紙は26種、WEB試遊で使えるのは6種', () => {
    expect(PAPER_MATERIALS.length).toBe(26);
    expect(PAPER_MATERIALS.filter((p) => p.inWebTrial).length).toBe(6);
    expect(new Set(PAPER_MATERIALS.map((p) => p.id)).size).toBe(26);
  });
  it('本日の課題は最初の5ステージから作る（WEB試遊と本編で同じ課題）', () => {
    for (let seed = 1; seed < 200; seed += 7) expect(buildDailyStage(seed).id - 100).toBeLessThan(5);
  });
});

describe('当たり判定（見えている物には当たる）', () => {
  it('置き物はすべて当たり判定を持つ', () => {
    for (const st of STAGES) {
      const cols = stageColliders(st);
      for (const p of stageProps(st)) {
        const mine = propColliders(p);
        expect(mine.length).toBeGreaterThan(0);
        for (const c of mine) expect(cols).toContainEqual(c);
      }
    }
  });
  it('奥の壁をすり抜けない（跳ね返る）', () => {
    const { path } = launch(calm(STAGES[0]), { x: 4, y: 3, z: 10, vz: 14, vy: 2 });
    expect(Math.max(...path.map((p) => p.z))).toBeLessThanOrEqual(ROOM.backZ);
  });
  it('左右の壁もすり抜けない', () => {
    const { path } = launch(calm(STAGES[1]), { x: 6, y: 2, z: 4, vx: 14, vz: 1 });
    expect(Math.max(...path.map((p) => p.x))).toBeLessThanOrEqual(ROOM.halfX);
  });
  it('家庭科室の調理台（段差）に当たる', () => {
    // 調理台：z=14 ±0.7、高さ 0.9
    const { path } = launch(calm(STAGES[2]), { x: 5, y: 0.4, z: 11, vz: 8 });
    expect(Math.max(...path.filter((p) => p.y < 0.85).map((p) => p.z))).toBeLessThan(14 - 0.7);
  });
  it('用水路の奥の塀に当たる', () => {
    const { path } = launch(calm(STAGES[3]), { x: 3, y: 0.5, z: 11.5, vz: 6 });
    expect(Math.max(...path.filter((p) => p.y < 0.95).map((p) => p.z))).toBeLessThan(12.2 - 0.15);
  });
  it('布団に横から潜り込んでも上へワープしない（側面に当たる）', () => {
    const st = calm(STAGES[4]);
    const t = st.target;
    if (t.kind !== 'bed') throw new Error('bed');
    const { sim, path } = launch(st, { x: t.x + t.halfW + 0.6, y: 0.3, z: t.z, vx: -6 });
    expect(Math.min(...path.filter((p) => p.y < t.y).map((p) => p.x))).toBeGreaterThan(t.x + t.halfW - 0.05);
    expect(sim.outcome?.success).toBe(false);
  });
  it('焼却炉のドラム缶の横からは入らない', () => {
    const st = calm(STAGES[0]);
    const t = st.target;
    if (t.kind !== 'flame') throw new Error('flame');
    const { sim } = launch(st, { x: t.x - t.r - 0.6, y: 0.45, z: t.z, vx: 7, vy: 0.5 });
    expect(sim.balls[0].status).not.toBe('burned');
  });
  it('机の天板の下をくぐれる（脚の間）', () => {
    const st = calm(STAGES[7]);
    // 机の天板は高さ 0.94〜1.0。低く転がせば下を通る
    const { path } = launch(st, { x: -1.2, y: 0.3, z: 5.4, vz: 8 });
    expect(Math.max(...path.map((p) => p.z))).toBeGreaterThan(8);
  });
  it('机の天板に上から落とすと乗る', () => {
    const st = calm(STAGES[5]);
    const { b } = launch(st, { x: -3.2, y: 2.0, z: 6.6, vy: -1 });
    expect(b.y).toBeGreaterThan(0.9);
    expect(b.status).toBe('failed');
  });
});

describe('ゴミ箱', () => {
  const st = calm(STAGES[5]);
  const t = st.target;
  if (t.kind !== 'bin') throw new Error('bin');
  it('上から入れると入る', () => {
    const { sim } = launch(st, { x: t.x, y: t.h + 0.8, z: t.z, vy: -2 });
    expect(sim.outcome?.success).toBe(true);
    expect(sim.balls[0].status).toBe('binned');
  });
  it('横から当てても入らない（壁で跳ね返る）', () => {
    const { sim } = launch(st, { x: t.x - t.r - 0.8, y: 0.45, z: t.z, vx: 6 });
    expect(sim.outcome?.success).toBe(false);
  });
  it('高いゴール（体育館）も上から入る', () => {
    const hoop = calm(STAGES[13]);
    const h = hoop.target;
    if (h.kind !== 'bin') throw new Error('bin');
    const { sim } = launch(hoop, { x: h.x, y: h.y + h.h + 0.6, z: h.z, vy: -1 });
    expect(sim.outcome?.success).toBe(true);
    expect(sim.outcome?.badges.some((x) => x.icon === '🏀')).toBe(true);
  });
});

describe('全ステージ', () => {
  it('テーマが定義されている', () => {
    for (const st of STAGES) expect(THEMES[st.theme]).toBeDefined();
  });
  it('決定論：本編ステージでも同じ入力で同じ結果', () => {
    for (const st of [STAGES[8], STAGES[21], STAGES[24]]) {
      const run = () => {
        const sim = new TossSim(st, lo('receipt', 1), 1, 0.77);
        sim.throwBall({ dx: -30, dy: -210 });
        for (let i = 0; i < 900; i++) sim.step();
        return sim.stateHash();
      };
      expect(run()).toBe(run());
    }
  });
  it('本編の紙でもどのステージも6秒以内に終わる', () => {
    for (const st of STAGES) {
      for (const paper of ['doily', 'cardboard', 'candy', 'sand']) {
        const sim = new TossSim(st, lo(paper, 1), 1);
        sim.throwBall({ dx: 60, dy: -260 });
        expect(sim.runToEnd(Math.ceil(6 * 60) + 2)).not.toBeNull();
      }
    }
  });
});

describe('紙の形（切り抜き）', () => {
  it('どの紙の輪郭も紙の長方形の中に収まり、つぶれていない', () => {
    for (const p of PAPER_MATERIALS) {
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const r = cutRadius(p.cut, a);
        expect(r, `${p.id} ${i}`).toBeGreaterThan(0.3);
        expect(r, `${p.id} ${i}`).toBeLessThanOrEqual(rectRadius(a) + 1e-6);
      }
    }
  });
  it('輪郭に欠け（1点だけへこむ所）がない', () => {
    for (const p of PAPER_MATERIALS) {
      if (p.cut === 'jagged' || p.cut === 'fold') continue;
      for (let i = 0; i < 512; i++) {
        const a = (i / 512) * Math.PI * 2;
        const d = 1 / 512 * Math.PI * 2;
        const mid = cutRadius(p.cut, a);
        const side = (cutRadius(p.cut, a - d) + cutRadius(p.cut, a + d)) / 2;
        expect(side - mid, `${p.id} ${i}`).toBeLessThan(0.12);
      }
    }
  });
  it('紙ごとに違う柄（design）を持つ', () => {
    expect(new Set(PAPER_MATERIALS.map((p) => p.design)).size).toBe(PAPER_MATERIALS.length);
  });
});
