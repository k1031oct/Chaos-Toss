import { describe, expect, it } from 'vitest';
import { TossReplay } from '../src/core/TossReplay';
import { enchantFromPixels, fitImageSize } from '../src/core/ImageEnchant';
import { buildDailyStage } from '../src/data/StageData';

describe('T8 画像効果', () => {
  it('同じピクセル列からは必ず同じ効果', () => {
    const px = new Uint8ClampedArray(64 * 48 * 4);
    for (let i = 0; i < px.length; i++) px[i] = (i * 37) & 255;
    expect(enchantFromPixels(px, 64, 48)).toBe(enchantFromPixels(px.slice(), 64, 48));
  });
  it('大きい画像は面積上限に縮める（縦横比維持）', () => {
    const s = fitImageSize(1920, 1080);
    expect(s.w * s.h).toBeLessThanOrEqual(25600 + 200);
    expect(s.w / s.h).toBeCloseTo(1920 / 1080, 1);
  });
});

describe('T9 リプレイURL', () => {
  it('encode → decode で入力列が一致', () => {
    const r = new TossReplay();
    r.begin(3, 987654);
    r.record({ p: 'tissue', a: 'plain', c: 1, e: null, x: 12.4, y: -180.6, f: 77 });
    r.record({ p: 'foil', a: 'frog', c: 2, e: 'clone', x: -40, y: 90, f: 400 });
    const url = r.exportShareUrl('https://html-classic.itch.zone/html/1/index.html?old=1');
    const code = new URL(url).searchParams.get('replay')!;
    const p = TossReplay.parse(code)!;
    expect(p.st).toBe(3);
    expect(p.d).toBe(987654);
    expect(p.t[0]).toEqual({ p: 'tissue', a: 'plain', c: 1, e: null, x: 12, y: -181, f: 77 });
    expect(p.t[1].e).toBe('clone');
  });
  it('壊れたコードは null', () => {
    expect(TossReplay.parse('%%%')).toBeNull();
  });
});

describe('本日の課題', () => {
  it('同じシードなら同じステージ', () => {
    expect(buildDailyStage(42)).toEqual(buildDailyStage(42));
  });
});
