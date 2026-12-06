import { describe, expect, it } from 'vitest';
import { TossViewModel } from '../src/viewmodel/TossViewModel';
import { TOSS } from '../src/core/TossConstants';

function runUntil(vm: TossViewModel, cond: () => boolean, maxSec = 30): void {
  for (let i = 0; i < maxSec * 60 && !cond(); i++) vm.update(TOSS.DT);
}

describe('ViewModel 手元の紙', () => {
  it('投げるたびに新しい平らな紙になる', () => {
    const vm = new TossViewModel();
    vm.startStage(0);
    for (let k = 0; k < 4; k++) expect(vm.squeezeSheet(0, 0)).toBe(true);
    expect(vm.shape.n).toBe(4);
    expect(vm.sim.loadout.crumple).toBe(vm.shape.t);
    vm.release(-200, 10);
    expect(vm.squeezeSheet(0, 0)).toBe(false);
    runUntil(vm, () => vm.canAim || vm.result !== null);
    expect(vm.shape.n).toBe(0);
    expect(vm.shape.t).toBe(0);
  });
});

describe('ViewModel 紙の見た目', () => {
  it('画像を取り込んだあとに紙を選ぶと、画像は外れて選んだ紙になる', () => {
    const vm = new TossViewModel();
    vm.startStage(0);
    vm.setCustomImage({ canvas: {} as HTMLCanvasElement, enchant: 'heavy', avg: 'rgb(0,0,0)' });
    expect(vm.sim.loadout.enchant).toBe('heavy');
    vm.selectPaper('tissue');
    expect(vm.customImage).toBeNull();
    expect(vm.sim.loadout.enchant).toBeNull();
    expect(vm.sim.loadout.paper.id).toBe('tissue');
  });
});

describe('ViewModel 3投制', () => {
  it('外し続けると 3投で終わり、結果は1回だけ・ポイントは増えない', () => {
    const vm = new TossViewModel();
    vm.startStage(0);
    const before = vm.profile.getState().points;
    for (let k = 0; k < 3; k++) {
      runUntil(vm, () => vm.canAim);
      // 真横へ弱く：必ず外れる
      expect(vm.release(-200, 10)).toBe(true);
      runUntil(vm, () => vm.canAim || vm.result !== null);
    }
    expect(vm.result).not.toBeNull();
    expect(vm.result?.outcome.success).toBe(false);
    expect(vm.throwsUsed).toBe(3);
    // しばらく放置しても二重に数えない
    for (let i = 0; i < 600; i++) vm.update(TOSS.DT);
    expect(vm.throwsUsed).toBe(3);
    expect(vm.profile.getState().points).toBe(before);
  });

  it('成功したら加点は1回だけ', () => {
    const vm = new TossViewModel();
    vm.startStage(0);
    const before = vm.profile.getState().points;
    // 成功する入力を探す（物理は決定論）
    let ok = false;
    // 風上へ少しずらす量（dx）と強さ（dy）を順に試す
    for (let dx = 0; dx <= 60 && !ok; dx += 10) {
      for (let dy = -100; dy >= -220 && !ok; dy -= 10) {
        vm.startStage(0);
        runUntil(vm, () => vm.canAim);
        // 手元の紙を真ん中で4回ぎゅっと丸めてから投げる
        for (let k = 0; k < 4; k++) vm.squeezeSheet(0, 0);
        vm.release(dx, dy);
        runUntil(vm, () => vm.canAim || vm.result !== null);
        ok = vm.result?.outcome.success === true;
      }
    }
    expect(ok).toBe(true);
    const gained = vm.result!.pointsGained;
    for (let i = 0; i < 600; i++) vm.update(TOSS.DT);
    expect(vm.profile.getState().points).toBe(before + gained);
  });
});
