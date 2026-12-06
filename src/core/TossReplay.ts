/**
 * リプレイ記録と URL 共有（?replay=）
 * ペイロード：{ v, st, d, t:[{ p, a, c, e, x, y, f }] }
 *  st=ステージ番号（0〜4）／d=本日の課題のシード（あれば）
 *  p=紙 a=動物 s=丸めた形[締まり,偏り,平たさ(×100),回数] e=画像効果ID(画像そのものは入れない) x,y=ドラッグ量(論理px, 整数) f=投げた時刻(フレーム)
 *  u=紙の強化段階 w=凪の札（1）
 *  v=1（旧）は s の代わりに c=丸め段階(0..2)
 */
import { decodeBase64Url, encodeBase64Url } from './Base64Url';

export interface ThrowRecord {
  readonly p: string;
  readonly a: string;
  /** 旧形式（v1）の丸め段階 */
  readonly c?: number;
  /** 丸めた形（CrumpleShape を packShape したもの） */
  readonly s?: readonly [number, number, number, number];
  readonly e: string | null;
  /** 紙の強化段階 [重り, 丸め, 止まり]（強化なしなら省略） */
  readonly u?: readonly [number, number, number];
  /** 凪の札を使った投げなら 1 */
  readonly w?: 1;
  readonly x: number;
  readonly y: number;
  readonly f: number;
}

export interface TossReplayPayload {
  readonly v: 1 | 2;
  readonly st: number;
  readonly d: number | null;
  readonly t: ReadonlyArray<ThrowRecord>;
}

export class TossReplay {
  private stage = 0;
  private dailySeed: number | null = null;
  private throws: ThrowRecord[] = [];

  public begin(stage: number, dailySeed: number | null): void {
    this.stage = stage;
    this.dailySeed = dailySeed;
    this.throws = [];
  }

  public record(t: ThrowRecord): void {
    this.throws.push({ ...t, x: Math.round(t.x), y: Math.round(t.y) });
  }

  public getShots(): ReadonlyArray<ThrowRecord> {
    return this.throws;
  }

  public exportPayload(): TossReplayPayload {
    return { v: 2, st: this.stage, d: this.dailySeed, t: this.throws };
  }

  public exportShareUrl(baseHref?: string): string {
    const code = encodeBase64Url(JSON.stringify(this.exportPayload()));
    const base = (baseHref ?? '').split('?')[0].split('#')[0];
    return `${base}?replay=${code}`;
  }

  public static parse(raw: string): TossReplayPayload | null {
    const json = decodeBase64Url(raw);
    if (!json) return null;
    try {
      const p = JSON.parse(json) as TossReplayPayload;
      if ((p.v !== 1 && p.v !== 2) || !Array.isArray(p.t) || typeof p.st !== 'number') return null;
      return p;
    } catch {
      return null;
    }
  }
}
