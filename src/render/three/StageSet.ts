import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BIN_WALL, BOARD_D, DESK, ROOM, stageProps, standeeSpots } from '../../core/StageGeometry';
import type { PropDef, StageDef } from '../../data/StageData';
import { THEMES, type ThemeDef } from '../../data/ThemeData';
import { createOffscreen } from '../fx/TextureKit';
import { blackboardTexture, chainLinkTexture, contactTexture, foliageTexture, lightPatchTexture, skyTexture } from './SkyArt';
import { SURFACE_TILE, type MaterialOptions, type SurfaceId, type SurfaceLib } from './Surfaces';

/**
 * ステージの部屋・置き物・的の「動かない物」を組み立てる。
 *  ・形は当たり判定（StageGeometry）と同じ寸法。飾りは当たり判定の箱からはみ出さない（はみ出しても数 cm）
 *  ・同じ素材の形は 1 つにまとめて描く（描画命令の数を増やさない）
 */

/** ゲーム座標（z が奥）→ Three.js（-z が奥） */
const Z = (z: number): number => -z;

/** ワールド座標から UV を作る（素材の大きさがどの物でもそろう） */
export function worldUV(geo: THREE.BufferGeometry, tile: number): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const n = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const u = ay > ax && ay > az ? x : ax > az ? z : x;
    const v = ay > ax && ay > az ? z : y;
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** ふっくらした布物（座布団・布団・枕）。w×h×d の箱に収まる */
export function pillowGeometry(w: number, h: number, d: number, seg = 22, plump = 5, tuft = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 1, 2, seg, 6, seg);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    const y = p.getY(i);
    let z = p.getZ(i);
    const fall = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), plump)), 0.42) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z), plump)), 0.42);
    // 辺の中ほどは少しへこみ、角はとがる
    x *= 1 - 0.035 * (1 - z * z);
    z *= 1 - 0.035 * (1 - x * x);
    const wr = 0.03 * Math.sin(x * 9 + z * 4) * Math.sin(z * 8 - x * 3) * fall;
    const dip = tuft * Math.exp(-(x * x + z * z) * 34);
    const k = 0.24 + 0.76 * fall - (y > 0 ? dip : 0);
    p.setXYZ(i, (x * w) / 2, y > 0 ? y * h * (k - Math.abs(wr)) : y * h * (0.5 + 0.5 * fall), (z * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** 素材ごとに形をためて、最後に 1 つのメッシュへまとめる */
class Batch {
  private readonly parts = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  /** ここに行列を入れると、以後の形はその面（壁など）の座標で置ける */
  public frame: THREE.Matrix4 | null = null;

  public constructor(
    private readonly lib: SurfaceLib,
    private readonly shadows: boolean
  ) {}

  public add(mat: THREE.Material, geo: THREE.BufferGeometry, cast = true, receive = true): void {
    if (this.frame) geo.applyMatrix4(this.frame);
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    let p = this.parts.get(mat);
    if (!p) {
      p = { geos: [], cast, receive };
      this.parts.set(mat, p);
    }
    p.geos.push(g);
  }

  public surface(id: SurfaceId, opt: MaterialOptions, geo: THREE.BufferGeometry, keepUV = false, cast = true): void {
    if (this.frame) geo.applyMatrix4(this.frame);
    const f = this.frame;
    this.frame = null;
    if (!keepUV) worldUV(geo, SURFACE_TILE[id]);
    this.add(this.lib.material(id, opt), geo, cast);
    this.frame = f;
  }

  /** 中心 (x, y, z) の箱。座標は frame があればその面の座標、なければ Three.js 座標 */
  public box(id: SurfaceId, opt: MaterialOptions, w: number, h: number, d: number, x: number, y: number, z: number, cast = true): void {
    this.surface(id, opt, new THREE.BoxGeometry(w, h, d).translate(x, y, z), false, cast);
  }

  public cyl(id: SurfaceId, opt: MaterialOptions, r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 28, open = false): void {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const t = SURFACE_TILE[id];
    const round = Math.max(1, Math.round((2 * Math.PI * r0) / t));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, (uv.getY(i) * Math.max(h, 0.2)) / t);
    this.surface(id, opt, g.translate(x, y, z), true);
  }

  public flush(root: THREE.Object3D): void {
    for (const [mat, p] of this.parts) {
      const g = p.geos.length === 1 ? p.geos[0] : mergeGeometries(p.geos, false);
      if (!g) continue;
      if (p.geos.length > 1) p.geos.forEach((x) => x.dispose());
      const m = new THREE.Mesh(g, mat);
      m.castShadow = this.shadows && p.cast;
      m.receiveShadow = this.shadows && p.receive;
      root.add(m);
    }
    this.parts.clear();
  }
}

export interface StageSet {
  readonly floor: THREE.Mesh;
  /** 水平な飾り（影・光だまり）。鏡像を撮るとき隠す */
  readonly decals: THREE.Object3D[];
  readonly outdoor: boolean;
  /** ステージを替えるとき捨てるマテリアル */
  readonly own: THREE.Material[];
}

export class StageBuilder {
  private readonly B: Batch;
  private readonly theme: ThemeDef;
  private readonly own: THREE.Material[] = [];
  private readonly shadowGeos: THREE.BufferGeometry[] = [];
  private readonly outdoor: boolean;
  private static readonly basics = new Map<string, THREE.Material>();

  public constructor(
    private readonly stage: StageDef,
    private readonly lib: SurfaceLib,
    private readonly high: boolean,
    /** 太陽の向き（床 → 太陽、Three.js 座標） */
    private readonly sunDir: THREE.Vector3,
    private readonly sunColor: THREE.Color
  ) {
    this.B = new Batch(lib, high);
    this.theme = THEMES[stage.theme];
    this.outdoor = isOutdoor(stage);
  }

  public build(root: THREE.Group): StageSet {
    const floor = this.buildFloor(root);
    const decals: THREE.Object3D[] = [];
    if (this.outdoor) this.buildOutdoor(root);
    else this.buildRoom(root, decals);
    for (const p of stageProps(this.stage)) this.buildProp(p);
    this.buildTarget();
    for (const s of standeeSpots(this.stage)) this.contact(s.x, s.z, s.w, 0.3, 0.16);
    this.B.flush(root);

    if (this.shadowGeos.length) {
      const g = mergeGeometries(this.shadowGeos, false);
      this.shadowGeos.forEach((x) => x.dispose());
      if (g) {
        const m = new THREE.Mesh(g, this.shared('contact', () => new THREE.MeshBasicMaterial({ map: contactTexture(), color: 0x000000, transparent: true, opacity: this.high ? 0.5 : 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
        m.renderOrder = 1;
        root.add(m);
        decals.push(m);
      }
    }
    return { floor, decals, outdoor: this.outdoor, own: this.own };
  }

  private shared(key: string, make: () => THREE.Material): THREE.Material {
    let m = StageBuilder.basics.get(key);
    if (!m) {
      m = make();
      StageBuilder.basics.set(key, m);
    }
    return m;
  }

  /** 床との接地の影 */
  private contact(x: number, z: number, w: number, d: number, soft = 0.28): void {
    const g = new THREE.PlaneGeometry(w + soft * 2, d + soft * 2);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.012 + this.shadowGeos.length * 0.0002, Z(z));
    this.shadowGeos.push(g.toNonIndexed());
    g.dispose();
  }

  // ---------------------------------------------------------------------------
  // 床
  // ---------------------------------------------------------------------------
  private buildFloor(root: THREE.Group): THREE.Mesh {
    const [id, color] = this.floorSurface();
    const geo = new THREE.PlaneGeometry(32, 32);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -10);
    worldUV(geo, SURFACE_TILE[id]);
    const mat = this.lib.material(id, { color }).clone();
    this.own.push(mat);
    const floor = new THREE.Mesh(geo, mat);
    floor.receiveShadow = this.high;
    root.add(floor);
    if (this.theme.floor === 'gym') this.courtLines(root);
    return floor;
  }

  private floorSurface(): [SurfaceId, number] {
    switch (this.stage.theme) {
      case 'incinerator':
        return ['soil', 0xffffff];
      case 'canal':
        return ['grass', 0xffffff];
      case 'rooftop':
        return ['slab', 0xb4b2aa];
      case 'tripRoom':
        return ['tatami', 0xffffff];
      case 'gym':
        return ['gym', 0xdcb077];
      case 'library':
        return ['planks', 0x8e6a48];
      case 'music':
        return ['planks', 0xa27a54];
      case 'classroom':
        return ['planks', 0xb48c5e];
      case 'artRoom':
        return ['planks', 0xb89a72];
      case 'infirmary':
        return ['tile', 0xbccfc4];
      case 'homeec':
        return ['tile', 0xd6d0c0];
      case 'science':
        return ['tile', 0xc2cac6];
    }
  }

  /** 体育館のコートライン（床に塗った線） */
  private courtLines(root: THREE.Group): void {
    const geos: Record<'w' | 'r', THREE.BufferGeometry[]> = { w: [], r: [] };
    const flat = (g: THREE.BufferGeometry, x: number, z: number, c: 'w' | 'r'): void => {
      g.rotateX(-Math.PI / 2);
      g.translate(x, c === 'w' ? 0.006 : 0.005, Z(z));
      geos[c].push(g);
    };
    const line = (x0: number, z0: number, x1: number, z1: number, c: 'w' | 'r', t = 0.07): void =>
      flat(new THREE.PlaneGeometry(Math.abs(x1 - x0) + t, Math.abs(z1 - z0) + t), (x0 + x1) / 2, (z0 + z1) / 2, c);
    line(-7.6, 0.5, -7.6, 14.2, 'w');
    line(7.6, 0.5, 7.6, 14.2, 'w');
    line(-7.6, 14.2, 7.6, 14.2, 'w');
    line(-2.2, 9.6, -2.2, 14.2, 'w');
    line(2.2, 9.6, 2.2, 14.2, 'w');
    line(-2.2, 9.6, 2.2, 9.6, 'w');
    flat(new THREE.RingGeometry(1.73, 1.8, 56), 0, 9.6, 'w');
    flat(new THREE.RingGeometry(6.2, 6.27, 72, 1, Math.PI, Math.PI), 0, 12.6, 'w');
    line(-5.4, 0.5, -5.4, 12.4, 'r', 0.06);
    line(5.4, 0.5, 5.4, 12.4, 'r', 0.06);
    line(-5.4, 12.4, 5.4, 12.4, 'r', 0.06);
    line(-5.4, 5.2, 5.4, 5.2, 'r', 0.06);
    for (const c of ['w', 'r'] as const) {
      const g = mergeGeometries(geos[c], false);
      geos[c].forEach((x) => x.dispose());
      if (!g) continue;
      const mat = this.shared(`court-${c}`, () => {
        const o = { color: c === 'w' ? 0xe9e6da : 0xa8382a, transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
        return this.high ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.35 }) : new THREE.MeshLambertMaterial(o);
      });
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = this.high;
      root.add(m);
    }
  }

  // ---------------------------------------------------------------------------
  // 室内
  // ---------------------------------------------------------------------------
  private wallFrame(side: 'back' | 'left' | 'right'): THREE.Matrix4 {
    // 面の座標：x = 壁に沿った横、y = 高さ、z = 部屋の内側へ
    if (side === 'back') return new THREE.Matrix4().makeTranslation(0, 0, -ROOM.backZ);
    const s = side === 'left' ? -1 : 1;
    return new THREE.Matrix4().makeRotationY((-s * Math.PI) / 2).setPosition(s * ROOM.halfX, 0, 0);
  }

  private buildRoom(root: THREE.Group, decals: THREE.Object3D[]): void {
    const { B, theme } = this;
    const X = ROOM.halfX;
    const H = ROOM.height;
    const id: SurfaceId = theme.wall === 'pegboard' ? 'pegboard' : 'plaster';
    const wall: MaterialOptions = { color: theme.wall === 'fusuma' ? 0xcbb890 : theme.wallColor };
    const wood: MaterialOptions = { color: theme.wall === 'fusuma' ? 0x5c452e : 0x86603c, roughness: 0.9 };
    const sunSide: 'left' | 'right' = this.sunDir.x < 0 ? 'left' : 'right';

    // 面（奥・左右）
    for (const side of ['back', 'left', 'right'] as const) {
      B.frame = this.wallFrame(side);
      const w = side === 'back' ? X * 2 + 0.4 : 24;
      const x = side === 'back' ? 0 : side === 'left' ? 8 : -8;
      B.surface(id, wall, new THREE.PlaneGeometry(w, H).translate(x, H / 2, 0), false, false);
      // 巾木・腰壁の見切り・天井の回り縁
      B.box('wood', wood, w, 0.22, 0.05, x, 0.11, 0.025, false);
      if (theme.wall !== 'fusuma') {
        const low: MaterialOptions = { color: theme.wall === 'pegboard' ? 0x7a5a3c : new THREE.Color(theme.wallColor).multiplyScalar(0.62).getHex() };
        if (theme.wall === 'pegboard' || theme.wall === 'shelves' || theme.floor === 'gym') B.box('wood', { color: 0xa57c50 }, w, 1.9, 0.03, x, 1.05, 0.015, false);
        else B.box('paint', low, w, 1.6, 0.012, x, 0.95, 0.006, false);
        B.box('wood', wood, w, 0.09, 0.06, x, theme.floor === 'gym' || theme.wall === 'pegboard' || theme.wall === 'shelves' ? 2.0 : 1.78, 0.03, false);
      }
      B.box('wood', wood, w, 0.2, 0.12, x, H - 0.1, 0.06, false);
    }

    // 奥の壁
    B.frame = this.wallFrame('back');
    if (theme.wall === 'windows') {
      for (const x of [-5.6, 0, 5.6]) this.window(x, 6.1, 3.7, 3.4, this.stage.theme !== 'gym' && this.stage.theme !== 'science');
    } else if (theme.wall === 'blackboard') this.blackboard();
    else if (theme.wall === 'fusuma') this.fusuma();
    else if (theme.wall === 'shelves') {
      for (const x of [-5.6, 0, 5.6]) this.window(x, 6.4, 3.4, 3.0, false);
    } else if (theme.wall === 'pegboard') this.portraits();

    // 日の差す側の窓と、反対側の柱・掲示板
    const zs = [3.2, 7.6, 12];
    for (const side of ['left', 'right'] as const) {
      B.frame = this.wallFrame(side);
      const s = side === 'left' ? 1 : -1;
      if (theme.wall === 'fusuma') {
        for (let i = 0; i < 5; i++) this.shoji(s * (2.2 + i * 2.9), 2.9, 4.6);
        continue;
      }
      for (const z of [1, 5.4, 9.8, 14.4]) B.box('plaster', { color: theme.wallColor }, 0.5, H, 0.16, s * z, H / 2, 0.08);
      if (side === sunSide) for (const z of zs) this.window(s * z, 5.0, 3.2, 3.6, theme.floor !== 'gym');
      else {
        for (const z of [7.6, 12]) this.noticeBoard(s * z, 3.6);
        this.window(s * 3.2, 5.6, 3.2, 1.8, false);
      }
    }
    B.frame = null;

    // 天井と蛍光灯（縦長の画面で見える）
    const ceil = new THREE.PlaneGeometry(X * 2 + 0.4, 24);
    ceil.rotateX(Math.PI / 2);
    ceil.translate(0, H, -8);
    B.surface(theme.wall === 'fusuma' ? 'wood' : 'plaster', { color: theme.wall === 'fusuma' ? 0x8a6a48 : 0xd9d8cf }, ceil, false, false);
    const lamp = this.shared('lamp', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.5, 1.42) }));
    for (const x of [-5, 0, 5]) {
      for (const z of [6, 11]) {
        B.box('paint', { color: 0xe8e8e2 }, 2.8, 0.12, 0.5, x, H - 0.4, Z(z), false);
        B.add(lamp, new THREE.BoxGeometry(2.6, 0.06, 0.14).translate(x, H - 0.48, Z(z)), false, false);
      }
    }

    // 窓から床に落ちる光
    if (theme.wall !== 'fusuma') {
      const geos: THREE.BufferGeometry[] = [];
      const sx = sunSide === 'left' ? -X : X;
      const d = this.sunDir;
      for (const z of zs) {
        const g = new THREE.PlaneGeometry(1, 1);
        const p = g.attributes.position as THREE.BufferAttribute;
        const corners: Array<[number, number]> = [
          [z - 1.5, 6.7],
          [z + 1.5, 6.7],
          [z - 1.5, 3.3],
          [z + 1.5, 3.3]
        ];
        corners.forEach(([cz, cy], i) => p.setXYZ(i, sx - (d.x / d.y) * cy, 0.02, Z(cz) - (d.z / d.y) * cy));
        geos.push(g);
      }
      const g = mergeGeometries(geos, false);
      geos.forEach((x) => x.dispose());
      if (g) {
        const m = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({ map: lightPatchTexture(), color: this.sunColor.clone().multiplyScalar(0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
        );
        this.own.push(m.material as THREE.Material);
        root.add(m);
        decals.push(m);
      }
    }
  }

  /** 引き違い窓：外の景色・サッシ・窓台・（あれば）カーテン。座標は壁の面 */
  private window(x: number, y: number, w: number, h: number, curtain: boolean): void {
    const { B } = this;
    const time = this.theme.time;
    const sky = this.shared(`view-${time}`, () => new THREE.MeshBasicMaterial({ map: skyTexture(time), color: new THREE.Color(1.15, 1.15, 1.15) }));
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const u0 = Math.abs(Math.sin(x * 12.9)) % 1;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.3, 0.02 + uv.getY(i) * 0.5);
    B.add(sky, g.translate(x, y, 0.01), false, false);
    // 外の木立（窓の下のほう）
    const tree = this.shared('view-tree', () => new THREE.MeshLambertMaterial({ map: foliageTexture(), alphaTest: 0.5, color: 0xcfd6c8, emissive: 0x6d7a66, emissiveMap: foliageTexture() }));
    const tg = new THREE.PlaneGeometry(w, h * 0.42);
    const tuv = tg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < tuv.count; i++) tuv.setXY(i, u0 + tuv.getX(i) * 0.42, 0.05 + tuv.getY(i) * 0.85);
    B.add(tree, tg.translate(x, y - h / 2 + h * 0.21, 0.014), false, false);

    const al: MaterialOptions = { color: 0xb9bfc0, metalness: 0.5, roughness: 0.9 };
    const t = 0.09;
    B.box('paint', al, w + t * 2, t, 0.12, x, y + h / 2 + t / 2, 0.06);
    B.box('paint', al, w + t * 2, t, 0.12, x, y - h / 2 - t / 2, 0.06);
    B.box('paint', al, t, h, 0.12, x - w / 2 - t / 2, y, 0.06);
    B.box('paint', al, t, h, 0.12, x + w / 2 + t / 2, y, 0.06);
    B.box('paint', al, t, h, 0.08, x, y, 0.05);
    B.box('paint', al, w, t * 0.6, 0.05, x, y + h * 0.18, 0.04);
    B.box('wood', { color: 0xa8855c }, w + 0.5, 0.08, 0.24, x, y - h / 2 - t - 0.04, 0.12);
    if (!curtain) return;
    // 開けて束ねたカーテン
    const cloth: MaterialOptions = { color: this.theme.time === 'noon' ? 0xe8e2cf : 0xdcd2b4, doubleSide: true };
    B.cyl('steel', { color: 0x9a9a96, metalness: 0.7 }, 0.03, 0.03, 0.001, x, y + h / 2 + 0.26, 0.2, 6);
    B.box('paint', al, w + 1.2, 0.05, 0.05, x, y + h / 2 + 0.26, 0.2);
    for (const s of [-1, 1]) {
      const cw = 0.75;
      const ch = h + 0.5;
      const cg = new THREE.PlaneGeometry(cw, ch, this.high ? 40 : 20, 6);
      const p = cg.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i) / cw + 0.5;
        const v = p.getY(i) / ch + 0.5;
        // タッセルで絞った形
        const pinch = 1 - 0.42 * Math.exp(-Math.pow((v - 0.36) * 5, 2));
        p.setX(i, s * (w / 2 + 0.38) + (a - 0.5) * cw * pinch + s * (1 - pinch) * 0.12);
        p.setY(i, y + 0.0 + (v - 0.5) * ch);
        p.setZ(i, 0.2 + Math.sin(a * 6.283 * 5 + v * 1.4) * 0.055 * pinch);
      }
      cg.computeVertexNormals();
      B.surface('fabric', cloth, cg);
    }
  }

  private blackboard(): void {
    const { B } = this;
    const w = 11.6;
    const h = 4.0;
    const y = 5.0;
    const mat = this.shared('blackboard', () => (this.high ? new THREE.MeshStandardMaterial({ map: blackboardTexture(), roughness: 0.72 }) : new THREE.MeshLambertMaterial({ map: blackboardTexture() })));
    B.add(mat, new THREE.PlaneGeometry(w, h).translate(0, y, 0.07), false);
    const f: MaterialOptions = { color: 0x9a7348 };
    B.box('wood', f, w + 0.3, 0.16, 0.14, 0, y + h / 2 + 0.08, 0.07);
    B.box('wood', f, 0.16, h, 0.14, -w / 2 - 0.08, y, 0.07);
    B.box('wood', f, 0.16, h, 0.14, w / 2 + 0.08, y, 0.07);
    B.box('wood', f, w + 0.3, 0.1, 0.32, 0, y - h / 2 - 0.05, 0.16);
    // 粉受けの黒板消しとチョーク
    B.box('fabric', { color: 0x3b4a78 }, 0.42, 0.1, 0.16, 3.6, y - h / 2 + 0.05, 0.2);
    B.box('wood', { color: 0xc9a877 }, 0.42, 0.07, 0.14, 3.6, y - h / 2 + 0.13, 0.2);
    for (const [i, c] of [0xf4f1ea, 0xf4f1ea, 0xf0d070, 0xe89a96].entries()) B.box('paint', { color: c }, 0.2, 0.035, 0.035, -2.2 + i * 0.3, y - h / 2 + 0.02, 0.2);
    // スピーカーと時計
    B.box('wood', { color: 0x7a5636 }, 1.1, 0.8, 0.3, -3.2, 8.2, 0.15);
    B.box('fabric', { color: 0x3a332b }, 0.94, 0.64, 0.02, -3.2, 8.2, 0.31);
    this.clock(0, 8.2);
    B.box('wood', { color: 0xc09a68 }, 1.7, 2.6, 0.05, 7.7, 5.2, 0.025);
    this.papers(7.7, 5.2, 1.5, 2.3, 7);
    B.box('wood', { color: 0xc09a68 }, 1.7, 2.6, 0.05, -7.7, 5.2, 0.025);
    this.papers(-7.7, 5.2, 1.5, 2.3, 19);
  }

  private clock(x: number, y: number): void {
    const { B } = this;
    const c = (r: number, d: number, z: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, d, 36).rotateX(Math.PI / 2).translate(x, y, z);
    B.surface('paint', { color: 0x33373a }, c(0.52, 0.1, 0.05));
    B.surface('paint', { color: 0xf3f1e8 }, c(0.46, 0.02, 0.1));
    const hand = (a: number, l: number, w: number): void => B.surface('paint', { color: 0x1c1c1e }, new THREE.BoxGeometry(w, l, 0.01).translate(0, l / 2 - 0.04, 0).rotateZ(a).translate(x, y, 0.12));
    for (let i = 0; i < 12; i++) B.surface('paint', { color: 0x1c1c1e }, new THREE.BoxGeometry(0.022, i % 3 ? 0.05 : 0.09, 0.006).translate(0, 0.39, 0).rotateZ((i * Math.PI) / 6).translate(x, y, 0.113));
    hand(-2.1, 0.28, 0.04);
    hand(-4.4, 0.4, 0.026);
  }

  /** 掲示板に貼った紙 */
  private papers(x: number, y: number, w: number, h: number, seed: number): void {
    const cols = [0xf2eee2, 0xf4f0e6, 0xe9dcc0, 0xd8e2e2, 0xecd3cb];
    const nx = Math.max(1, Math.floor(w / 0.62));
    const ny = Math.max(1, Math.floor(h / 0.8));
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const r = Math.abs(Math.sin((i * 7 + j * 13 + seed) * 12.9898) * 43758.5453) % 1;
        if (r < 0.14) continue;
        const g = new THREE.PlaneGeometry(0.42 + r * 0.1, 0.58).rotateZ((r - 0.5) * 0.09);
        this.B.surface('washi', { color: cols[Math.floor(r * 97) % cols.length] }, g.translate(x - w / 2 + (w / nx) * (i + 0.5), y - h / 2 + (h / ny) * (j + 0.5), 0.065), false, false);
      }
    }
  }

  private noticeBoard(x: number, y: number): void {
    const { B } = this;
    B.box('fabric', { color: 0x6d7f63 }, 3.4, 1.9, 0.05, x, y, 0.025);
    for (const s of [-1, 1]) {
      B.box('wood', { color: 0x8a6540 }, 3.6, 0.1, 0.08, x, y + s * 1.0, 0.04);
      B.box('wood', { color: 0x8a6540 }, 0.1, 2.0, 0.08, x + s * 1.75, y, 0.04);
    }
    this.papers(x, y, 3.2, 1.7, Math.round(Math.abs(x) * 10));
  }

  private fusuma(): void {
    const { B } = this;
    const lac: MaterialOptions = { color: 0x2a1d14, roughness: 0.55 };
    const w = 4.7;
    const top = 6.2;
    // 鴨居・長押・小壁
    B.box('wood', { color: 0x6b4d31 }, 19.4, 0.26, 0.2, 0, top + 0.13, 0.1);
    B.box('wood', { color: 0x7a5a3a }, 19.4, 0.16, 0.1, 0, top + 0.9, 0.05);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * w;
      const z = i % 2 ? 0.12 : 0.05;
      B.surface('washi', { color: 0xe4d9bd }, new THREE.PlaneGeometry(w, top).translate(x, top / 2, z), false, false);
      B.box('wood', lac, 0.12, top, 0.05, x - w / 2 + 0.06, top / 2, z + 0.02);
      B.box('wood', lac, 0.12, top, 0.05, x + w / 2 - 0.06, top / 2, z + 0.02);
      B.box('wood', lac, w, 0.12, 0.05, x, 0.28, z + 0.02);
      B.box('wood', lac, w, 0.12, 0.05, x, top - 0.06, z + 0.02);
      // 引手
      const hx = x + (i % 2 ? -1 : 1) * (w / 2 - 0.42);
      B.surface('steel', { color: 0x8a6a3a, metalness: 0.8 }, new THREE.CylinderGeometry(0.13, 0.13, 0.03, 24).rotateX(Math.PI / 2).translate(hx, 2.5, z + 0.02));
      B.surface('steel', { color: 0x2b2119, metalness: 0.6 }, new THREE.CylinderGeometry(0.09, 0.09, 0.03, 24).rotateX(Math.PI / 2).translate(hx, 2.5, z + 0.026));
    }
    // 遠山の墨絵（ふすま 4 枚にまたがる）
    const ink = this.shared('fusuma-ink', () => new THREE.MeshBasicMaterial({ map: inkMountains(), transparent: true, depthWrite: false, opacity: 0.55 }));
    B.add(ink, new THREE.PlaneGeometry(18.6, 4.2).translate(0, 2.7, 0.128), false, false);
  }

  private shoji(x: number, w: number, h: number): void {
    const { B } = this;
    const glow = this.shared('shoji', () => {
      const o = { color: 0xf4efe0, emissive: 0xfff2d8, emissiveIntensity: 0.32 };
      return this.high ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.95 }) : new THREE.MeshLambertMaterial(o);
    });
    B.add(glow, new THREE.PlaneGeometry(w, h).translate(x, h / 2 + 0.2, 0.03), false, false);
    const f: MaterialOptions = { color: 0x8d6c46 };
    for (const s of [-1, 1]) B.box('wood', f, 0.1, h, 0.06, x + s * (w / 2 - 0.05), h / 2 + 0.2, 0.06, false);
    for (let i = 1; i < 4; i++) B.box('wood', f, 0.035, h, 0.03, x - w / 2 + (w / 4) * i, h / 2 + 0.2, 0.05, false);
    for (let j = 0; j <= 6; j++) B.box('wood', f, w, j % 6 ? 0.035 : 0.12, 0.03, x, 0.2 + (h / 6) * j, 0.05, false);
  }

  /** 音楽室：額入りの肖像（顔は描かず影絵）と五線黒板 */
  private portraits(): void {
    const { B } = this;
    const mat = this.shared('silhouette', () => (this.high ? new THREE.MeshStandardMaterial({ map: silhouettes(), roughness: 0.5 }) : new THREE.MeshLambertMaterial({ map: silhouettes() })));
    for (let i = 0; i < 5; i++) {
      const x = -6.4 + i * 3.2;
      const g = new THREE.PlaneGeometry(1.15, 1.5);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) / 5);
      B.add(mat, g.translate(x, 5.7, 0.07), false);
      for (const s of [-1, 1]) {
        B.box('wood', { color: 0x4a3018 }, 1.4, 0.13, 0.1, x, 5.7 + s * 0.8, 0.05);
        B.box('wood', { color: 0x4a3018 }, 0.13, 1.5, 0.1, x + s * 0.63, 5.7, 0.05);
      }
    }
    B.box('paint', { color: 0x2f4d40 }, 9.6, 1.9, 0.06, 0, 3.6, 0.03);
    for (let l = 0; l < 5; l++) B.box('paint', { color: 0xc9cdbf }, 9.2, 0.014, 0.004, 0, 3.24 + l * 0.18, 0.064, false);
    for (const s of [-1, 1]) B.box('wood', { color: 0x8a6540 }, 9.8, 0.1, 0.1, 0, 3.6 + s * 1.0, 0.05);
  }

  // ---------------------------------------------------------------------------
  // 屋外（焼却炉・用水路・屋上）
  // ---------------------------------------------------------------------------
  private buildOutdoor(root: THREE.Group): void {
    const { B, theme } = this;
    const X = ROOM.halfX;
    const sky = new THREE.Mesh(
      new THREE.CylinderGeometry(48, 48, 60, 40, 1, true),
      this.shared(`sky-${theme.time}`, () => {
        const t = skyTexture(theme.time).clone();
        t.repeat.set(3, 1);
        t.needsUpdate = true;
        return new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, color: new THREE.Color(1.1, 1.1, 1.1) });
      })
    );
    sky.position.set(0, 28, 0);
    root.add(sky);

    if (this.stage.theme === 'rooftop') {
      this.rooftopEdge();
      this.city();
      return;
    }
    const brick = this.stage.theme === 'incinerator';
    // 奥：校舎（焼却炉はれんが造り、用水路は置き物の建物がある）
    B.frame = this.wallFrame('back');
    if (brick) {
      B.surface('brick', { color: 0xe2d2c4 }, new THREE.PlaneGeometry(X * 2 + 0.4, 9.4).translate(0, 4.7, 0), false, false);
      B.box('concrete', { color: 0xb5afa4 }, X * 2 + 0.4, 0.7, 0.08, 0, 0.35, 0.04);
      B.box('concrete', { color: 0xb5afa4 }, X * 2 + 0.6, 0.3, 0.3, 0, 9.5, 0.1);
      B.box('concrete', { color: 0xaaa498 }, X * 2 + 0.4, 0.16, 0.07, 0, 3.4, 0.03);
      for (const x of [-7, -3.6, 3.6, 7]) this.window(x, 5.6, 2.1, 2.4, false);
      // 雨どい
      B.cyl('paint', { color: 0x6f6a60, metalness: 0.3 }, 0.09, 0.09, 9.4, -5.3, 4.7, 0.14, 12);
      for (const y of [1.2, 4.2, 7.4]) B.box('paint', { color: 0x55524a }, 0.3, 0.07, 0.24, -5.3, y, 0.12);
    }
    B.frame = null;
    // 左右のブロック塀と、その向こうの木立
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.3, 3.2, 24).translate(s * (X + 0.15), 1.6, -8);
      B.surface('block', { color: 0xc6c2b6 }, g);
      B.box('concrete', { color: 0xb8b4a8 }, 0.42, 0.14, 24, s * (X + 0.15), 3.26, -8);
      this.contact(s * (X - 0.05), 8, 0.1, 24, 0.35);
      this.trees(s * (X + 1.6), 3.9, -8, 26, 7, -s);
    }
    if (!brick) this.trees(0, 5.2, -19, 60, 10, 0);
  }

  private trees(x: number, y: number, z: number, w: number, h: number, face: number): void {
    const mat = this.shared('trees', () => {
      const o = { map: foliageTexture(), alphaTest: 0.45, side: THREE.DoubleSide };
      return new THREE.MeshLambertMaterial(o);
    });
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * w) / (h * 2) + x * 0.13);
    if (face) g.rotateY((face * Math.PI) / 2);
    // 葉は上からの光で一様に照らす
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, face * 0.3, 0.9, 0.3);
    this.B.add(mat, g.translate(x, y, z), false, false);
  }

  private rooftopEdge(): void {
    const { B } = this;
    const X = ROOM.halfX;
    const mesh = this.shared('chain', () => {
      const o = { map: chainLinkTexture(), alphaTest: 0.35, side: THREE.DoubleSide };
      return this.high ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.45, metalness: 0.5 }) : new THREE.MeshLambertMaterial(o);
    });
    const top = 4.6;
    for (const side of ['back', 'left', 'right'] as const) {
      B.frame = this.wallFrame(side);
      const len = side === 'back' ? X * 2 : 22;
      const x = side === 'back' ? 0 : side === 'left' ? 5 : -5;
      B.box('concrete', { color: 0xb9b5aa }, len, 0.7, 0.3, x, 0.35, -0.15);
      B.box('concrete', { color: 0xc4c0b6 }, len, 0.08, 0.38, x, 0.72, -0.15);
      const g = new THREE.PlaneGeometry(len, top - 0.75);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 0.26, (uv.getY(i) * (top - 0.75)) / 0.26);
      B.add(mesh, g.translate(x, (top + 0.75) / 2, -0.1), false, false);
      const pipe: MaterialOptions = { color: 0x9fb0a6, metalness: 0.4 };
      const n = Math.round(len / 2.4);
      for (let i = 0; i <= n; i++) B.cyl('paint', pipe, 0.05, 0.05, top - 0.7, x - len / 2 + (len / n) * i, (top + 0.7) / 2, -0.1, 10);
      for (const y of [0.95, 2.7, top]) B.surface('paint', pipe, new THREE.CylinderGeometry(0.04, 0.04, len, 8).rotateZ(Math.PI / 2).translate(x, y, -0.1));
      const at = side === 'back' ? [0, 15.9, X * 2, 0.1] : side === 'left' ? [-X + 0.05, 8, 0.1, 22] : [X - 0.05, 8, 0.1, 22];
      const f = B.frame;
      B.frame = null;
      this.contact(at[0], at[1], at[2], at[3], 0.3);
      B.frame = f;
    }
    B.frame = null;
  }

  /** 屋上から見える街並み */
  private city(): void {
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 46; i++) {
      const a = -1.25 + (i / 45) * 2.5;
      const dist = 29 + rnd() * 14;
      const w = 3 + rnd() * 4;
      const h = 4 + rnd() * 8;
      const tone = 0.6 + rnd() * 0.4;
      const g = new THREE.BoxGeometry(w, h + 8, w).translate(Math.sin(a) * dist * 1.1, h / 2 - 7.2, -Math.cos(a) * dist);
      this.B.surface('facade', { color: new THREE.Color(tone, tone * 0.96, tone * 0.92).getHex() & 0xf0f0f0 }, g, false, false);
    }
  }

  // ---------------------------------------------------------------------------
  // 置き物（形は StageGeometry の当たり判定と同じ寸法）
  // ---------------------------------------------------------------------------
  private buildProp(p: PropDef): void {
    const { B } = this;
    const y0 = p.kind === 'desk' ? 0 : (p.y ?? 0);
    const x = p.x;
    const z = Z(p.z);
    const onFloor = y0 < 0.02;
    switch (p.kind) {
      case 'desk': {
        const w = p.w ?? DESK.w;
        const d = p.d ?? DESK.d;
        const h = p.h ?? DESK.h;
        B.box('wood', { color: 0xc79c66 }, w, DESK.top, d, x, h - DESK.top / 2, z);
        const steel: MaterialOptions = { color: 0x7d8a88, metalness: 0.45 };
        const lx = w / 2 - DESK.leg;
        const lz = d / 2 - DESK.leg;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.cyl('paint', steel, DESK.leg / 2, DESK.leg / 2, h - DESK.top, x + sx * lx, (h - DESK.top) / 2, z + sz * lz, 10);
        for (const sx of [-1, 1]) B.box('paint', steel, 0.035, 0.035, lz * 2, x + sx * lx, 0.12, z);
        // 物入れ
        B.box('paint', { color: 0x6a7472, metalness: 0.35 }, w - 0.22, 0.14, d - 0.2, x, h - DESK.top - 0.07, z);
        this.contact(x, p.z, w, d, 0.2);
        return;
      }
      case 'pillar':
        this.pillar(p.mat, p.color, x, y0, z, p.r, p.h);
        if (onFloor) this.contact(x, p.z, p.r * 2, p.r * 2, 0.24);
        return;
      case 'board': {
        const canvas = p.mat === 'canvas';
        if (canvas) {
          // イーゼルに立てたカンバス
          B.box('fabric', { color: 0xe9e0cb }, p.w, p.h, BOARD_D * 0.7, x, y0 + p.h / 2, z);
          const paint = this.shared('painting', () => (this.high ? new THREE.MeshStandardMaterial({ map: painting(), roughness: 0.55 }) : new THREE.MeshLambertMaterial({ map: painting() })));
          B.add(paint, new THREE.PlaneGeometry(p.w * 0.94, p.h * 0.94).translate(x, y0 + p.h / 2, z + BOARD_D * 0.36), false);
          B.box('wood', { color: 0x9a7448 }, p.w * 1.02, 0.07, BOARD_D * 1.4, x, y0 + 0.05, z + 0.02);
        } else {
          B.box('wood', { color: p.color }, p.w, p.h, BOARD_D, x, y0 + p.h / 2, z);
          for (const s of [-1, 1]) B.box('wood', { color: 0x7a5a3a }, 0.09, p.h, BOARD_D + 0.02, x + s * (p.w / 2 - 0.045), y0 + p.h / 2, z);
          B.box('wood', { color: 0x7a5a3a }, p.w, 0.09, BOARD_D + 0.02, x, y0 + p.h - 0.045, z);
        }
        for (const s of [-1, 1]) B.box('wood', { color: 0x6b4a2e }, 0.06, Math.min(0.5, p.h * 0.3), 0.5, x + s * p.w * 0.4, Math.min(0.25, p.h * 0.15), z - 0.2);
        this.contact(x, p.z, p.w, BOARD_D, 0.24);
        return;
      }
      case 'box':
        this.boxProp(p, x, y0, z);
        if (onFloor) this.contact(x, p.z, p.w, p.d);
    }
  }

  private pillar(mat: PropDef['mat'], color: string, x: number, y0: number, z: number, r: number, h: number): void {
    const { B } = this;
    const cy = y0 + h / 2;
    if (mat === 'glass') {
      // メスシリンダー：ガラスと薬液
      const glass = this.shared('glass', () =>
        this.high ? new THREE.MeshStandardMaterial({ color: 0xcfe8ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }) : new THREE.MeshLambertMaterial({ color: 0xcfe8ee, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false })
      );
      const liquid = this.shared('liquid', () => (this.high ? new THREE.MeshStandardMaterial({ color: 0x2f8fae, roughness: 0.1, transparent: true, opacity: 0.85 }) : new THREE.MeshLambertMaterial({ color: 0x2f8fae, transparent: true, opacity: 0.85 })));
      B.add(liquid, new THREE.CylinderGeometry(r * 0.86, r * 0.86, h * 0.62, 28).translate(x, y0 + 0.05 + h * 0.31, z), false);
      B.add(glass, new THREE.CylinderGeometry(r * 0.94, r * 0.94, h - 0.06, 32, 1, true).translate(x, cy, z), false);
      B.surface('paint', { color: 0xe4eef0 }, new THREE.TorusGeometry(r * 0.95, 0.018, 6, 32).rotateX(Math.PI / 2).translate(x, y0 + h - 0.03, z));
      B.cyl('paint', { color: 0xd8e2e2 }, r, r, 0.06, x, y0 + 0.03, z);
      for (let i = 1; i < 9; i++) B.box('paint', { color: 0xf4f8f8 }, i % 2 ? 0.08 : 0.14, 0.01, 0.006, x, y0 + (h * i) / 10, z + r * 0.94, false);
      return;
    }
    if (mat === 'tank') {
      // 給水塔：鋼板のタンク、帯、はしご
      const steel: MaterialOptions = { color: 0xb9c1ba, metalness: 0.25 };
      B.cyl('paint', steel, r * 0.98, r * 0.98, h - 0.3, x, cy + 0.05, z, 44);
      B.cyl('paint', steel, r * 0.2, r * 0.98, 0.1, x, y0 + h - 0.05, z, 44);
      B.cyl('concrete', { color: 0xa9a59a }, r, r, 0.2, x, y0 + 0.1, z, 36);
      for (const k of [0.2, 0.5, 0.8]) B.cyl('rust', { color: 0xc9beb4 }, r, r, 0.06, x, y0 + h * k, z, 44);
      for (const s of [-1, 1]) B.box('steel', { color: 0x8a9290, metalness: 0.6 }, 0.04, h, 0.04, x + s * 0.17, cy, z + r * 0.98);
      for (let y = 0.25; y < h; y += 0.26) B.box('steel', { color: 0x8a9290, metalness: 0.6 }, 0.34, 0.03, 0.03, x, y0 + y, z + r * 0.98);
      return;
    }
    if (mat === 'plaster') {
      // 石こうの柱状の台座
      B.cyl('plaster', { color: 0xe9e3d6 }, r * 0.86, r * 0.92, h, x, cy, z, 40);
      B.cyl('plaster', { color: 0xe9e3d6 }, r, r, 0.12, x, y0 + 0.06, z, 40);
      B.cyl('plaster', { color: 0xe9e3d6 }, r, r * 0.88, 0.14, x, y0 + h - 0.07, z, 40);
      return;
    }
    B.cyl('steel', { color, metalness: 0.8 }, r, r, h, x, cy, z, 24);
    if (r < 0.1) {
      // 点滴台：上のフックと袋、足
      B.box('steel', { color, metalness: 0.8 }, 0.6, 0.03, 0.03, x, y0 + h - 0.05, z, false);
      B.surface('paint', { color: 0xdfe8e4 }, pillowGeometry(0.34, 0.12, 0.5, 8).rotateX(Math.PI / 2).translate(x + 0.26, y0 + h - 0.36, z));
      for (let i = 0; i < 5; i++) B.surface('steel', { color, metalness: 0.8 }, new THREE.BoxGeometry(0.4, 0.04, 0.05).translate(0.2, 0, 0).rotateY((i * Math.PI * 2) / 5).translate(x, 0.06, z));
    }
  }

  private boxProp(p: Extract<PropDef, { kind: 'box' }>, x: number, y0: number, z: number): void {
    const { B } = this;
    const { w, h, d } = p;
    const cy = y0 + h / 2;
    const zf = z + d / 2; // 手前の面
    const face = (id: SurfaceId, o: MaterialOptions, fw: number, fh: number, fx: number, fy: number, t = 0.03): void => B.box(id, o, fw, fh, t, fx, fy, zf + t / 2 - 0.005);
    switch (p.mat) {
      case 'brick':
        B.box('brick', { color: 0xe8cfc2 }, w, h, d, x, cy, z);
        if (w > 2) {
          // 焼却炉の本体：笠木と鉄の扉
          B.box('concrete', { color: 0xa39c90 }, w + 0.06, 0.16, d + 0.06, x, y0 + h - 0.08, z);
          face('rust', { metalness: 0.5 }, 1.3, 1.1, x - 0.7, y0 + 1.0, 0.06);
          for (const s of [-1, 1]) face('rust', { color: 0x9a8a80, metalness: 0.5 }, 1.34, 0.1, x - 0.7, y0 + 1.0 + s * 0.38, 0.09);
          face('steel', { color: 0x6a6460, metalness: 0.7 }, 0.08, 0.42, x - 0.16, y0 + 1.0, 0.13);
        }
        return;
      case 'bed': {
        // 保健室のベッド
        B.box('paint', { color: 0xdfe3de, metalness: 0.3 }, w, 0.12, d, x, y0 + 0.42, z);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.cyl('steel', { color: 0xc9cfcc, metalness: 0.8 }, 0.04, 0.04, h * 0.98, x + sx * (w / 2 - 0.05), y0 + h * 0.49, z + sz * (d / 2 - 0.05), 10);
        B.surface('fabric', { color: 0xeef0ea }, pillowGeometry(w * 0.96, 0.36, d * 0.95, 18, 12).translate(x, y0 + 0.64, z));
        B.surface('fabric', { color: 0xf6f6f2 }, pillowGeometry(0.8, 0.24, d * 0.55, 12).translate(x - w / 2 + 0.6, y0 + 0.83, z));
        B.surface('fabric', { color: 0xb4c9c6 }, pillowGeometry(w * 0.6, 0.12, d * 0.97, 14, 10).translate(x + w * 0.17, y0 + 0.86, z));
        return;
      }
      case 'counter': {
        B.box('wood', { color: 0xc4ab84 }, w, h - 0.08, d - 0.04, x, y0 + (h - 0.08) / 2, z - 0.02);
        B.box('steel', { color: 0xc6cbca, metalness: 0.85 }, w, 0.08, d, x, y0 + h - 0.04, z);
        const n = Math.max(1, Math.round(w / 1.6));
        const cw = w / n;
        for (let i = 0; i < n; i++) {
          const cx = x - w / 2 + cw * (i + 0.5);
          B.box('wood', { color: 0xd3bc96 }, cw - 0.06, h - 0.26, 0.03, cx, y0 + (h - 0.08) / 2 - 0.02, zf - 0.025);
          B.box('steel', { color: 0x8f9694, metalness: 0.8 }, 0.24, 0.03, 0.04, cx, y0 + h - 0.26, zf + 0.005);
        }
        return;
      }
      case 'lab': {
        B.box('wood', { color: 0xb08a5c }, w, h - 0.1, d - 0.06, x, y0 + (h - 0.1) / 2, z - 0.03);
        B.box('paint', { color: 0x23282a, roughness: 0.55 }, w, 0.1, d, x, y0 + h - 0.05, z);
        const n = Math.max(1, Math.round(w / 0.9));
        const cw = w / n;
        for (let i = 0; i < n; i++) {
          const cx = x - w / 2 + cw * (i + 0.5);
          B.box('wood', { color: 0xc39c6c }, cw - 0.07, 0.2, 0.03, cx, y0 + h - 0.26, zf - 0.045);
          B.box('wood', { color: 0xc39c6c }, cw - 0.07, h - 0.52, 0.03, cx, y0 + (h - 0.4) / 2, zf - 0.045);
          B.box('steel', { color: 0x9aa09e, metalness: 0.8 }, 0.16, 0.03, 0.03, cx, y0 + h - 0.26, zf - 0.02);
        }
        return;
      }
      case 'shelf': {
        // 本棚：木の枠の中に本がぎっしり
        const wood: MaterialOptions = { color: 0x7d5835 };
        const t = 0.09;
        B.box('books', {}, w - t, h - t, d - t, x, cy, z);
        B.box('wood', wood, w, t, d, x, y0 + h - t / 2, z);
        B.box('wood', wood, w, 0.16, d, x, y0 + 0.08, z);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box('wood', wood, t, h, t, x + sx * (w / 2 - t / 2), cy, z + sz * (d / 2 - t / 2));
        const long = Math.max(w, d);
        for (let a = -Math.floor(long / 4); a <= Math.floor(long / 4); a++) {
          const o = a * 2;
          if (Math.abs(o) > long / 2 - 0.3) continue;
          if (w >= d) B.box('wood', wood, t, h, d, x + o, cy, z);
          else B.box('wood', wood, w, h, t, x, cy, z + o);
        }
        return;
      }
      case 'bookStack': {
        // 返却期限切れの本の山（箱の寸法いっぱいに積む）
        const n = Math.max(4, Math.round(h / 0.13));
        const t = h / n;
        const cols = [p.color, '#7a3a2c', '#b9ab8c', '#33506b', '#4e6348', '#8a6a34'];
        for (let i = 0; i < n; i++) {
          const r = Math.abs(Math.sin((i + 1) * 91.7 + x * 7)) % 1;
          const bw = w * (0.86 + r * 0.14);
          const bd = d * (0.86 + ((r * 7) % 1) * 0.14);
          const by = y0 + t * (i + 0.5);
          const ox = (w - bw) * (r - 0.5);
          B.box('washi', { color: 0xe6dcc2 }, bw * 0.95, t * 0.74, bd * 0.96, x + ox + bw * 0.015, by, z);
          const cover: MaterialOptions = { color: cols[i % cols.length] };
          B.box('fabric', cover, bw, t * 0.13, bd, x + ox, by + t * 0.43, z);
          B.box('fabric', cover, bw, t * 0.13, bd, x + ox, by - t * 0.43, z);
          B.box('fabric', cover, bw * 0.03, t * 0.9, bd, x + ox - bw * 0.485, by, z);
        }
        return;
      }
      case 'vault': {
        // 跳び箱：段ごとの木枠と白い布張りの頭
        const n = 4;
        const top = 0.3;
        const sh = (h - top) / n;
        for (let i = 0; i < n; i++) {
          B.box('wood', { color: 0xcaa26c }, w, sh - 0.025, d, x, y0 + sh * (i + 0.5), z);
          B.box('paint', { color: 0x4a3522 }, 0.34, 0.09, 0.012, x, y0 + sh * (i + 0.62), zf + 0.002, false);
        }
        B.surface('fabric', { color: 0xe6e0d0 }, pillowGeometry(w, top * 1.9, d, 18, 14).translate(x, y0 + h - top * 0.95, z));
        return;
      }
      case 'curtain': {
        // 演台の幕（ひだ）
        const g = new THREE.PlaneGeometry(w, h, 160, 1);
        const pos = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 15) * 0.05 + Math.sin(pos.getX(i) * 6.1) * 0.02);
        g.computeVertexNormals();
        B.surface('fabric', { color: 0x8c2a26, doubleSide: true }, g.translate(x, cy, zf - 0.07));
        B.box('fabric', { color: 0x7a2420 }, w, h, d * 0.5, x, cy, z - d * 0.2);
        return;
      }
      case 'stage': {
        B.box('wood', { color: 0xa57c50 }, w, h, d, x, cy, z);
        B.box('wood', { color: 0xc99f69 }, w + 0.04, 0.1, d + 0.04, x, y0 + h - 0.05, z);
        for (let i = 0; i < 4; i++) face('wood', { color: 0x8a643e }, w / 4 - 0.16, h * 0.62, x - w / 2 + (w / 4) * (i + 0.5), y0 + h * 0.44, 0.03);
        return;
      }
      case 'lacquer': {
        // ピアノ：黒い鏡面塗装、鍵盤
        const lac: MaterialOptions = { color: 0x0e0d10, roughness: 0.22 };
        B.box('paint', lac, w, h * 0.42, d, x, y0 + h * 0.79, z);
        B.box('paint', lac, w, h * 0.6, d * 0.5, x, y0 + h * 0.3, z - d * 0.25);
        for (const s of [-1, 1]) B.box('paint', lac, 0.16, h * 0.6, 0.16, x + s * (w / 2 - 0.12), y0 + h * 0.3, zf - 0.12);
        const ky = y0 + h * 0.66;
        B.box('paint', { color: 0xf0ece0, roughness: 0.6 }, w * 0.86, 0.09, 0.02, x, ky, zf + 0.002);
        const keys = Math.round(w * 11);
        for (let i = 1; i < keys; i++) {
          const kx = x - w * 0.43 + (w * 0.86 * i) / keys;
          B.box('paint', { color: 0x1a1a1c }, i % 7 === 0 || i % 7 === 3 ? 0.006 : 0.036, i % 7 === 0 || i % 7 === 3 ? 0.088 : 0.056, 0.012, kx, ky + (i % 7 === 0 || i % 7 === 3 ? 0 : 0.016), zf + 0.012, false);
        }
        B.box('steel', { color: 0xb08a40, metalness: 0.9 }, 0.3, 0.05, 0.03, x, y0 + 0.06, zf - d * 0.45);
        return;
      }
      case 'cabinet': {
        B.box('paint', { color: 0x8d9a96, metalness: 0.3 }, w, h, d, x, cy, z);
        const n = Math.max(1, Math.round(w / 1.1));
        for (let i = 0; i < n; i++) {
          const cx = x - w / 2 + (w / n) * (i + 0.5);
          face('paint', { color: 0x9daaa5, metalness: 0.3 }, w / n - 0.07, h - 0.14, cx, cy, 0.025);
          face('steel', { color: 0x5f6664, metalness: 0.8 }, 0.03, 0.3, cx + (i % 2 ? -1 : 1) * (w / n / 2 - 0.16), cy, 0.05);
        }
        return;
      }
      case 'building': {
        B.surface('facade', {}, new THREE.BoxGeometry(w, h, d).translate(x, cy, z));
        B.box('concrete', { color: 0xc0baaa }, w + 0.1, 0.24, d + 0.16, x, y0 + h - 0.12, z);
        return;
      }
      case 'concrete': {
        B.box('concrete', { color: 0xb9b5a8 }, w, h, d, x, cy, z);
        B.box('concrete', { color: 0xc6c2b6 }, w + 0.04, 0.12, d + 0.08, x, y0 + h - 0.06, z);
        if (h > 2 && w < 4) {
          // 塔屋の鉄扉
          face('paint', { color: 0x7d8a84, metalness: 0.3 }, 0.95, 1.9, x, y0 + 0.97, 0.04);
          face('steel', { color: 0xb8bcb8, metalness: 0.8 }, 0.05, 0.18, x + 0.36, y0 + 0.95, 0.08);
        }
        return;
      }
      default: {
        B.box('wood', { color: p.color }, w, h, d, x, cy, z);
        if (h > 0.7) {
          // 教卓・机：天板の張り出しと框組みの前板
          B.box('wood', { color: new THREE.Color(p.color).multiplyScalar(1.25).getHex() }, w + 0.03, 0.07, d + 0.03, x, y0 + h - 0.035, z);
          const n = Math.max(1, Math.round(w / 1.3));
          for (let i = 0; i < n; i++) face('wood', { color: new THREE.Color(p.color).multiplyScalar(1.12).getHex() }, w / n - 0.18, h - 0.36, x - w / 2 + (w / n) * (i + 0.5), y0 + (h - 0.08) / 2, 0.025);
        } else B.box('wood', { color: new THREE.Color(p.color).multiplyScalar(1.2).getHex() }, w + 0.02, 0.06, d + 0.02, x, y0 + h - 0.03, z);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 的（動かない部分）。炎・水面・油は TossWorld3D 側
  // ---------------------------------------------------------------------------
  private buildTarget(): void {
    const { B } = this;
    const t = this.stage.target;
    const x = t.x;
    const z = Z(t.z);
    const ring = (r0: number, r1: number, y: number): void => {
      // 狙う場所の目印（遊びに必要なので残す。布に縫った糸のような細い輪）
      const g = new THREE.RingGeometry(r0, r1, 56).rotateX(-Math.PI / 2).translate(x, y, z);
      B.add(this.shared('ring', () => new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), g, false, false);
    };
    switch (t.kind) {
      case 'flame': {
        const R = t.r * 0.95;
        const drum: MaterialOptions = { metalness: 0.45, doubleSide: true };
        B.cyl('rust', drum, R - 0.02, R - 0.02, 0.9, x, 0.45, z, 48, true);
        B.cyl('rust', { color: 0x4a4038, doubleSide: true }, t.r * 0.9, t.r * 0.9, 0.86, x, 0.46, z, 48, true);
        // ドラム缶の補強の輪と口のふち
        for (const y of [0.03, 0.31, 0.6]) B.surface('rust', { metalness: 0.45 }, new THREE.TorusGeometry(R - 0.02, 0.028, 8, 56).rotateX(Math.PI / 2).translate(x, y, z), true);
        B.surface('steel', { color: 0x6e5a4e, metalness: 0.7 }, new THREE.TorusGeometry(t.r * 0.925, 0.035, 8, 56).rotateX(Math.PI / 2).translate(x, 0.89, z), true);
        // 空気穴（奥の火が見える）
        const hot = this.shared('hole', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.62, 0.1) }));
        for (let i = -3; i <= 3; i++) {
          const a = i * 0.36;
          B.add(hot, new THREE.CircleGeometry(0.05, 14).translate(0, 0, R + 0.002).rotateY(a).translate(x, 0.17, z), false, false);
        }
        // 薪と燃えさし
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4;
          const g = new THREE.CylinderGeometry(0.07, 0.08, t.r * 1.05, 9).rotateZ(1.15).rotateY(a).translate(x + Math.cos(a) * t.r * 0.26, 0.62, z + Math.sin(a) * t.r * 0.26);
          B.surface('wood', { color: 0x2a1c14 }, g);
        }
        this.contact(x, t.z, R * 2, R * 2, 0.4);
        break;
      }
      case 'cushion': {
        const s = t.r * 1.76;
        B.surface('fabric', { color: 0xb23a52 }, pillowGeometry(s, 0.4, s, 30, 5, 0.42).translate(x, 0.18, z));
        // 中央のとじ糸と四隅の房
        const thread: MaterialOptions = { color: 0xe0b24a };
        for (let i = 0; i < 4; i++) B.surface('fabric', thread, new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6).rotateZ(Math.PI / 2 - 0.12).translate(0.12, 0, 0).rotateY((i * Math.PI) / 2 + 0.78).translate(x, 0.27, z));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          B.surface('fabric', thread, new THREE.ConeGeometry(0.06, 0.26, 10).rotateZ(sx * 1.35).rotateY(-sx * sz * 0.78).translate(x + sx * s * 0.51, 0.13, z + sz * s * 0.51));
        }
        ring(t.r * 0.43, t.r * 0.47, 0.375);
        this.contact(x, t.z, s * 0.96, s * 0.96, 0.26);
        break;
      }
      case 'pan': {
        const h = t.y - 0.02;
        const w = 5.2;
        const d = 3.2;
        // コンロ台：ホーローの天板・前面のつまみ・五徳
        B.box('steel', { color: 0xaab0ae, metalness: 0.85 }, w, h - 0.05, d, x, (h - 0.05) / 2, z);
        B.box('steel', { color: 0xd2d6d4, metalness: 0.9 }, w, 0.05, d, x, h - 0.025, z);
        const kn = Math.min(0.09, h * 0.3);
        for (const k of [-1.9, -1.2, 1.2, 1.9]) {
          B.surface('paint', { color: 0x1f2224 }, new THREE.CylinderGeometry(kn, kn * 1.1, 0.06, 20).rotateX(Math.PI / 2).translate(x + k, h * 0.5, z + d / 2 + 0.03));
          B.box('paint', { color: 0xe6e4dc }, kn * 0.2, kn, 0.02, x + k, h * 0.5 + kn * 0.3, z + d / 2 + 0.065, false);
        }
        if (h > 0.6) for (const s of [-1, 1]) B.box('paint', { color: 0x6b7573, metalness: 0.3 }, w / 2 - 0.2, h - 0.42, 0.02, (x + (s * w) / 4), (h - 0.3) / 2, z + d / 2 + 0.01);
        for (let i = 0; i < 8; i++) {
          const g = new THREE.BoxGeometry(0.34, 0.05, 0.06).translate(t.rimR * 0.98, 0, 0).rotateY((i * Math.PI) / 4 + 0.39);
          B.surface('rust', { color: 0x4c4c4e, metalness: 0.5 }, g.translate(x, t.y - 0.0, z));
        }
        // 鉄のフライパン
        const prof = [
          [t.rimR * 0.84, -0.1],
          [t.rimR * 0.9, -0.04],
          [t.rimR, 0.22],
          [t.rimR * 0.985, 0.225],
          [t.rimR * 0.885, -0.02],
          [t.rimR * 0.82, -0.07]
        ].map(([r, y]) => new THREE.Vector2(r, y));
        const iron: MaterialOptions = { color: 0x34363a, metalness: 0.75, doubleSide: true };
        B.surface('steel', iron, new THREE.LatheGeometry(prof, 64).translate(x, t.y, z), true);
        B.surface('steel', iron, new THREE.BoxGeometry(0.7, 0.05, 0.16).rotateZ(0.12).translate(x + t.rimR + 0.28, t.y + 0.22, z));
        B.surface('wood', { color: 0x5a3a22 }, new THREE.CapsuleGeometry(0.085, 0.8, 6, 14).rotateZ(Math.PI / 2 + 0.06).translate(x + t.rimR + 0.95, t.y + 0.29, z));
        this.contact(x, t.z, w, d);
        break;
      }
      case 'river': {
        for (const s of [-1, 1]) {
          const bz = z + s * (t.halfDepth + 0.11);
          B.box('concrete', { color: 0xb2aea2 }, 22, 0.16, 0.22, 0, 0.08, bz);
          this.contact(0, t.z + s * (t.halfDepth + 0.24), 22, 0.06, 0.16);
        }
        break;
      }
      case 'bed': {
        const w = t.halfW * 2;
        const d = t.halfD * 2;
        if (t.y > 0.02) {
          B.box('wood', { color: 0x9a744a }, w, t.y, d, x, t.y / 2, z);
          for (let i = 0; i < 4; i++) B.box('wood', { color: 0x7c5b38 }, w / 4 - 0.1, t.y * 0.55, 0.02, x - w / 2 + (w / 4) * (i + 0.5), t.y * 0.5, z + d / 2 + 0.008);
        }
        const gym = this.stage.theme === 'gym';
        // 当たり判定の上面（t.y + 0.25）に布の上面をそろえる
        B.surface('fabric', { color: gym ? 0xd9d6cb : 0xefece2 }, pillowGeometry(w * 1.0, 0.27, d * 1.0, 26, 14).translate(x, t.y + 0.125, z));
        if (gym) {
          B.surface('fabric', { color: 0x2f6296 }, pillowGeometry(w * 0.99, 0.06, d * 0.98, 20, 20).translate(x, t.y + 0.245, z));
          for (const s of [-1, 1]) B.box('fabric', { color: 0xc9c3b2 }, 0.1, 0.05, 0.3, x + s * w * 0.3, t.y + 0.13, z + d / 2 + 0.01);
        } else {
          B.surface('fabric', { color: 0x3f6f9e }, pillowGeometry(w * 0.95, 0.16, d * 0.62, 26, 14).translate(x, t.y + 0.275, z + t.halfD * 0.33));
          B.surface('fabric', { color: 0xf1eee6 }, pillowGeometry(w * 0.94, 0.11, d * 0.12, 20, 8).translate(x, t.y + 0.3, z - t.halfD * 0.32));
          B.surface('fabric', { color: 0xf6f4ee }, pillowGeometry(1.35, 0.3, 0.56, 20, 4).translate(x, t.y + 0.38, z - t.halfD * 0.72));
        }
        ring(t.centerR * 0.94, t.centerR, t.y + (gym ? 0.285 : 0.35));
        this.contact(x, t.z, w, d, 0.3);
        break;
      }
      case 'bin': {
        const hoop = t.y > 0.05;
        const R = t.r + BIN_WALL;
        const wire = this.shared(hoop ? 'net' : 'wire', () => {
          const tex = chainLinkTexture().clone();
          tex.repeat.set(hoop ? 22 : 34, hoop ? 3 : 7);
          tex.needsUpdate = true;
          const o = { map: tex, alphaTest: 0.35, side: THREE.DoubleSide, color: hoop ? 0xf6f4ee : 0x9fb4aa };
          return this.high ? new THREE.MeshStandardMaterial({ ...o, roughness: hoop ? 0.9 : 0.4, metalness: hoop ? 0 : 0.5 }) : new THREE.MeshLambertMaterial(o);
        });
        const k = hoop ? 0.8 : 0.92;
        B.add(wire, new THREE.CylinderGeometry(R, R * k, t.h, 48, 1, true).translate(x, t.y + t.h / 2, z));
        const metal: MaterialOptions = hoop ? { color: 0xc8492e, metalness: 0.4 } : { color: 0x74857e, metalness: 0.6 };
        B.surface('paint', metal, new THREE.TorusGeometry(t.r + BIN_WALL * 0.5, 0.045, 10, 56).rotateX(Math.PI / 2).translate(x, t.y + t.h, z), true);
        if (!hoop) {
          B.surface('paint', metal, new THREE.TorusGeometry(R * k, 0.035, 8, 48).rotateX(Math.PI / 2).translate(x, 0.035, z), true);
          B.surface('paint', metal, new THREE.TorusGeometry(R * 0.965, 0.022, 8, 48).rotateX(Math.PI / 2).translate(x, t.h * 0.5, z), true);
          B.cyl('paint', { color: 0x55625d, metalness: 0.4 }, R * k, R * k, 0.03, x, 0.02, z, 40);
          this.contact(x, t.z, R * 1.9, R * 1.9, 0.26);
        } else {
          B.cyl('paint', { color: 0x5a6a64, metalness: 0.4 }, R, R, 0.06, x, t.y - 0.03, z);
          B.cyl('paint', { color: 0x39454a, metalness: 0.5 }, 0.08, 0.08, t.y + 1.1, x, (t.y + 1.1) / 2, Z(t.z + t.r + 0.9), 16);
          const bz = Z(t.z + t.r + 0.3);
          const by = t.y - 0.25 + 0.65;
          B.box('paint', { color: 0xf1efe8 }, 1.8, 1.3, BOARD_D, x, by, bz);
          const red: MaterialOptions = { color: 0xb8382a };
          const f = bz + BOARD_D / 2 + 0.004;
          for (const s of [-1, 1]) {
            B.box('paint', red, 0.74, 0.05, 0.008, x, t.y + 0.4 + s * 0.26, f, false);
            B.box('paint', red, 0.05, 0.52, 0.008, x + s * 0.345, t.y + 0.4, f, false);
            B.box('paint', { color: 0x2c3438 }, 1.8, 0.05, 0.01, x, by + s * 0.625, f, false);
            B.box('paint', { color: 0x2c3438 }, 0.05, 1.3, 0.01, x + s * 0.875, by, f, false);
          }
          B.box('steel', { color: 0x4a565a, metalness: 0.7 }, 0.12, 0.12, 0.6, x, t.y + 0.4, Z(t.z + t.r + 0.62));
          this.contact(x, t.z + t.r + 0.9, 0.5, 0.5, 0.2);
        }
        const g = new THREE.RingGeometry(t.r * 0.2, t.r * 0.9, 40).rotateX(-Math.PI / 2).translate(x, t.y + 0.045, z);
        B.add(this.shared('glow', () => new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.35, depthWrite: false })), g, false, false);
        break;
      }
    }
  }
}

export function isOutdoor(stage: StageDef): boolean {
  return stage.theme === 'incinerator' || stage.theme === 'canal' || stage.theme === 'rooftop';
}

// -----------------------------------------------------------------------------
// 絵（一度だけ描いて使い回す）
// -----------------------------------------------------------------------------
function tex(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** ふすまの墨絵：霞む山並み */
function inkMountains(): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const { canvas, ctx } = createOffscreen(W, H);
  for (let l = 0; l < 4; l++) {
    const base = 70 + l * 42;
    const g = ctx.createLinearGradient(0, base - 50, 0, base + 70);
    g.addColorStop(0, `rgba(52,54,58,${0.26 + l * 0.12})`);
    g.addColorStop(1, 'rgba(52,54,58,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) {
      const u = x / W;
      const y = base - 34 * Math.pow(Math.abs(Math.sin(u * 5.2 + l * 1.9)), 1.5) - 16 * Math.sin(u * 13 + l * 3.1) - 5 * Math.sin(u * 47 + l) - 2.5 * Math.sin(u * 121 + l * 5);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.fill();
  }
  return tex(canvas);
}

/** 音楽室の額：影絵の横顔 */
function silhouettes(): THREE.CanvasTexture {
  const { canvas, ctx } = createOffscreen(640, 170);
  for (let i = 0; i < 5; i++) {
    const x = i * 128 + 64;
    const g = ctx.createRadialGradient(x - 14, 60, 8, x, 84, 110);
    g.addColorStop(0, ['#a08a62', '#8a8468', '#9a7a58', '#86806c', '#9c8866'][i]);
    g.addColorStop(1, '#2e251b');
    ctx.fillStyle = g;
    ctx.fillRect(i * 128, 0, 128, 170);
    ctx.fillStyle = '#1d1712';
    ctx.beginPath();
    ctx.ellipse(x, 70, 21, 27, 0, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + (i % 2 ? 6 : -6), 58 + (i % 3) * 4, 29 - (i % 3) * 2, 25 + (i % 2) * 7, 0, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 58, 170);
    ctx.quadraticCurveTo(x - 44, 108, x, 104);
    ctx.quadraticCurveTo(x + 44, 108, x + 58, 170);
    ctx.fill();
    ctx.fillStyle = 'rgba(226,218,196,0.8)';
    ctx.beginPath();
    ctx.moveTo(x - 11, 104);
    ctx.lineTo(x + 11, 104);
    ctx.lineTo(x, 130);
    ctx.fill();
  }
  return tex(canvas);
}

/** 美術室のカンバス：油絵ふうの夕景 */
function painting(): THREE.CanvasTexture {
  const { canvas, ctx } = createOffscreen(192, 288);
  let s = 5;
  const rnd = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * 192;
    const y = (i / 2600) * 300;
    const v = y / 288;
    const hill = 0.55 + 0.07 * Math.sin(x * 0.04);
    let c: [number, number, number];
    if (v < hill) c = [118 + v * 210, 134 + v * 60, 168 - v * 110];
    else if (v < hill + 0.12) c = [74, 84, 72];
    else c = [150 - v * 60, 112 - v * 20, 58];
    const j = (rnd() - 0.5) * 46;
    ctx.strokeStyle = `rgb(${c[0] + j},${c[1] + j},${c[2] + j})`;
    ctx.lineWidth = 2 + rnd() * 4;
    const a = (rnd() - 0.5) * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
    ctx.stroke();
  }
  ctx.fillStyle = '#f6d79a';
  ctx.beginPath();
  ctx.arc(126, 104, 13, 0, 7);
  ctx.fill();
  return tex(canvas);
}
