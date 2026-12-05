/**
 * プレイヤーの後ろ・やや上から奥を見る透視カメラ（プロトタイプ project3D と同じ値）
 * Canvas 2D 版の投影と、入力・HUD の位置合わせに使う。Three.js 版も同じカメラ位置・画角に合わせる。
 */
export const CAMERA = {
  x: 0,
  y: 2.15,
  z: -0.35,
  /** 下向きの傾き (rad) */
  tilt: 0.16,
  /** 画面中心の縦位置（画面高さに対する割合） */
  centerY: 0.44,
  /** 焦点距離 = min(w,h) × この値 */
  fovK: 0.96
} as const;

export interface Projected {
  x: number;
  y: number;
  scale: number;
  depth: number;
}

export class Camera {
  public w = 960;
  public h = 540;
  public shakeX = 0;
  public shakeY = 0;
  /** 縦長画面では少し引いて全体が入るようにする */
  public get focal(): number {
    const base = Math.min(this.w, this.h) * CAMERA.fovK;
    const aspect = this.w / this.h;
    return aspect < 1 ? base * Math.max(0.6, aspect * 1.2) : base;
  }

  /** 画面中心（消失点付近）の縦位置。縦長画面では少し下げて手前の床を減らす */
  public get centerY(): number {
    return this.w / this.h < 1 ? 0.5 : CAMERA.centerY;
  }

  public resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  public project(wx: number, wy: number, wz: number, out?: Projected): Projected | null {
    const dz = wz - CAMERA.z;
    if (dz <= 0.15) return null;
    const relY = wy - (CAMERA.y + this.shakeY);
    const c = Math.cos(CAMERA.tilt);
    const s = Math.sin(CAMERA.tilt);
    const ry = relY * c + dz * s;
    const rz = -relY * s + dz * c;
    if (rz <= 0.15) return null;
    const f = this.focal;
    const o = out ?? { x: 0, y: 0, scale: 0, depth: 0 };
    o.x = this.w * 0.5 + ((wx - (CAMERA.x + this.shakeX)) / rz) * f;
    o.y = this.h * this.centerY - (ry / rz) * f;
    o.scale = f / rz;
    o.depth = rz;
    return o;
  }
}
