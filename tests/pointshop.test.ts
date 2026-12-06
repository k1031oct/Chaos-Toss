import { describe, expect, it } from 'vitest';
import { TossViewModel } from '../src/viewmodel/TossViewModel';
import { TOSS } from '../src/core/TossConstants';
import { TossReplay } from '../src/core/TossReplay';
import { getPaper } from '../src/data/PaperCatalog';
import { upgradeCost, upgradedPaper } from '../src/data/PointShop';

function runUntil(vm: TossViewModel, cond: () => boolean, maxSec = 30): void {
  for (let i = 0; i < maxSec * 60 && !cond(); i++) vm.update(TOSS.DT);
}

function rich(points = 5000): TossViewModel {
  const vm = new TossViewModel();
  vm.profile.update((p) => ({ ...p, points }));
  return vm;
}

describe('ポイントの使い道：紙の強化', () => {
  it('PT を払って段階が上がり、紙の性質に効く。3段階で打ち止め', () => {
    const vm = rich();
    vm.startStage(0);
    const base = getPaper('tissue');
    const cost = upgradeCost(base, 0);
    expect(vm.buyUpgrade('wt')).toBe('BOUGHT');
    expect(vm.profile.getState().points).toBe(5000 - cost);
    expect(vm.paperLevels()).toEqual([1, 0, 0]);
    expect(vm.sim.loadout.paper.airAlpha).toBeLessThan(base.airAlpha);
    vm.buyUpgrade('wt');
    vm.buyUpgrade('wt');
    expect(vm.buyUpgrade('wt')).toBe('MAX');
    expect(vm.paperLevels()).toEqual([3, 0, 0]);
  });

  it('PT が足りなければ買えない', () => {
    const vm = rich(0);
    expect(vm.buyUpgrade('st')).toBe('NO_POINTS');
    expect(vm.paperLevels()).toEqual([0, 0, 0]);
  });

  it('強化しても値はふつうの範囲に収まる', () => {
    const p = upgradedPaper(getPaper('graph'), [3, 3, 3]);
    expect(p.maxTight).toBeLessThanOrEqual(0.98);
    expect(p.bounce).toBeGreaterThan(0);
    expect(p.airAlpha).toBeGreaterThan(0);
  });
});

describe('ポイントの使い道：お助け道具', () => {
  it('凪の札は次の1投だけ風を止め、投げると1枚減る', () => {
    const vm = rich();
    vm.startStage(0);
    expect(vm.buyItem('calm')).toBe('BOUGHT');
    expect(vm.itemCount('calm')).toBe(1);
    vm.toggleItem('calm');
    expect(vm.calmArmed).toBe(true);
    expect(vm.sim.windX).toBe(0);
    vm.release(-200, 10);
    expect(vm.itemCount('calm')).toBe(0);
    expect(vm.calmArmed).toBe(false);
    expect(vm.replay.getShots()[0].w).toBe(1);
    runUntil(vm, () => vm.canAim || vm.result !== null);
    expect(vm.sim.windX).not.toBe(0);
  });

  it('持っていない道具は使えない', () => {
    const vm = rich(0);
    vm.startStage(0);
    vm.toggleItem('guide');
    expect(vm.guideArmed).toBe(false);
  });

  it('もう1投：3投で失敗したあとに4投目が投げられる', () => {
    const vm = rich();
    vm.startStage(0);
    vm.buyItem('extra');
    for (let k = 0; k < 3; k++) {
      runUntil(vm, () => vm.canAim);
      vm.release(-200, 10);
      runUntil(vm, () => vm.canAim || vm.result !== null);
    }
    expect(vm.result?.outcome.success).toBe(false);
    expect(vm.canUseExtraThrow).toBe(true);
    expect(vm.useExtraThrow()).toBe(true);
    expect(vm.itemCount('extra')).toBe(0);
    expect(vm.result).toBeNull();
    expect(vm.throwsLeft).toBe(1);
    runUntil(vm, () => vm.canAim);
    expect(vm.release(-200, 10)).toBe(true);
    runUntil(vm, () => vm.result !== null);
    expect(vm.result?.throwsUsed).toBe(4);
    expect(vm.canUseExtraThrow).toBe(false);
  });

  it('軌道ガイドの道すじは、実際に投げた紙くずの通り道と一致する', () => {
    const vm = rich();
    vm.startStage(0);
    vm.buyItem('guide');
    vm.toggleItem('guide');
    for (let k = 0; k < 4; k++) vm.squeezeSheet(0, 0);
    const path = vm.previewPath(0, -160);
    expect(path.length).toBeGreaterThan(5);
    vm.release(0, -160);
    expect(vm.itemCount('guide')).toBe(0);
    const seen: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < 60 * 4 && vm.sim.phase === 'flying'; i++) {
      vm.update(TOSS.DT);
      const b = vm.sim.balls[0];
      if (i % 3 === 0) seen.push({ x: b.x, y: b.y, z: b.z });
    }
    const n = Math.min(path.length, seen.length, 20);
    for (let i = 0; i < n; i++) {
      expect(seen[i].x).toBeCloseTo(path[i].x, 6);
      expect(seen[i].z).toBeCloseTo(path[i].z, 6);
    }
  });
});

describe('ポイントの使い道：リプレイ', () => {
  it('強化・凪の札・もう1投を使った投げも、リプレイで同じ結果になる', () => {
    const vm = rich();
    vm.profile.update((p) => ({ ...p, unlockedStage: 2 }));
    expect(vm.startStage(1)).toBe(true);
    vm.buyUpgrade('wt');
    vm.buyUpgrade('cr');
    vm.buyItem('calm');
    vm.buyItem('extra');
    const throws: Array<[number, number]> = [
      [-200, 10],
      [-210, 10],
      [-190, 12],
      [0, -150]
    ];
    throws.forEach(([dx, dy], k) => {
      if (k === 3) {
        expect(vm.useExtraThrow()).toBe(true);
        vm.toggleItem('calm');
      }
      runUntil(vm, () => vm.canAim);
      for (let j = 0; j < 3; j++) vm.squeezeSheet(0, 0);
      vm.release(dx, dy);
      runUntil(vm, () => vm.canAim || vm.result !== null);
    });
    const original = vm.result!;
    expect(original.throwsUsed).toBe(4);
    const shots = vm.replay.getShots();
    expect(shots[0].u).toEqual([1, 1, 0]);
    expect(shots[3].w).toBe(1);

    const url = vm.replay.exportShareUrl('https://example.test/');
    const payload = TossReplay.parse(url.split('?replay=')[1])!;
    const other = new TossViewModel();
    other.startReplay(payload);
    runUntil(other, () => other.result !== null, 60);
    expect(other.result?.throwsUsed).toBe(4);
    expect(other.result?.outcome.success).toBe(original.outcome.success);
    expect(other.result?.outcome.score).toBe(original.outcome.score);
    expect(other.result?.outcome.frames).toBe(original.outcome.frames);
  });
});

describe('ポイントの使い道：着せ替え', () => {
  it('軌跡を買うと着け替わり、物理は変わらない', () => {
    const vm = rich();
    vm.startStage(0);
    const before = vm.sim.stateHash();
    expect(vm.trail.id).toBe('chalk');
    expect(vm.buyCosmetic('trail', 'rainbow')).toBe('BOUGHT');
    expect(vm.trail.id).toBe('rainbow');
    expect(vm.buyCosmetic('cheer', 'confetti')).toBe('BOUGHT');
    expect(vm.cheer.id).toBe('confetti');
    expect(vm.buyCosmetic('trail', 'chalk')).toBe('EQUIPPED');
    expect(vm.trail.id).toBe('chalk');
    expect(vm.sim.stateHash()).toBe(before);
  });
});
