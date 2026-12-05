import * as THREE from 'three';
import { CAMERA, type Camera } from '../Camera';
import { cardboardSprite, artSize, SPRITE_PAD, type CardboardArtKind } from '../CardboardArt';
import { aimOffsetPx, type AimState } from '../WorldRenderer2D';
import { LIGHTING_PRESETS } from './LightingPresets';
import { PostFx } from './PostFx';
import type { TossViewModel } from '../../viewmodel/TossViewModel';
import type { PropDef, StageDef } from '../../data/StageData';
import { THEMES } from '../../data/ThemeData';
import { BIN_WALL, BOARD_D, DESK, ROOM, stageProps, standeeSpots } from '../../core/StageGeometry';
import type { BallState, ObstacleState } from '../../core/TossPhysics';
import { getPaper, getAnimal } from '../../data/PaperCatalog';
import { TOSS } from '../../core/TossConstants';
import { createOffscreen } from '../fx/TextureKit';
import { crumpleGeometry, paperMap } from './CrumpleMesh';
import { ballness } from '../CrumpleOutline';
import { seededRandom } from '../fx/SeededNoise';

/**
 * CHAOS TOSS の 2.5D ワールド（Three.js / WebGL）
 *  ・カメラは Canvas 2D 版（Camera.ts）と同じ位置・傾き・焦点距離に合わせる → 2D の演出レイヤーとぴったり重なる
 *  ・座標：ゲーム (x 右, y 上, z 奥) → Three.js (X = x, Y = y, Z = -z)
 *  ・お邪魔キャラ・扇風機・見物人・手は「イラストを貼った段ボール」の板
 *  ・ターゲット（焼却炉・座布団・鍋・用水路・布団）と紙くずは立体
 *  ・ライト：ステージごとの時間帯＋炎や油の照り返し。後処理はシリーズ共通 PostFx
 */
export type GfxQuality = 'high' | 'low';

interface Standee {
  group: THREE.Group;
  front: THREE.Mesh;
  kind: CardboardArtKind;
  worldH: number;
  anchorY: number;
}



function g2t(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(x, y, -z);
}

export class TossWorld3D {
  public static isSupported(): boolean {
    try {
      const c = document.createElement('canvas');
      return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
    } catch {
      return false;
    }
  }

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 80);
  private readonly post: PostFx | null;
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.4);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.4);
  private readonly fireLight = new THREE.PointLight(0xff8a3a, 0, 9, 1.6);
  private stageRoot = new THREE.Group();
  private stageKey = '';
  private grade: readonly [number, number, number] = [1, 1, 1];
  private vignette = 0.3;
  /** sim.obstacles と同じ順番（投げるたびに sim が作り直されても添字で対応させる） */
  private obstacleStandees: Array<{ st: Standee; beam: THREE.Mesh | null }> = [];
  private catPaw: Standee | null = null;
  private fanBlades: THREE.Mesh | null = null;
  private flames: THREE.Mesh[] = [];
  private oil: THREE.Mesh | null = null;
  private waterTex: THREE.CanvasTexture | null = null;
  private readonly ballGroup = new THREE.Group();
  private readonly ballMeshes = new Map<BallState, THREE.Mesh>();
  private readonly ballGeo: THREE.BufferGeometry;
  private readonly texCache = new Map<CardboardArtKind, THREE.CanvasTexture>();
  private customTex: { src: HTMLCanvasElement; tex: THREE.CanvasTexture } | null = null;
  private time = 0;
  private w = 960;
  private h = 540;
  private impact = 0;

  public constructor(
    public readonly canvas: HTMLCanvasElement,
    private readonly quality: GfxQuality,
    private readonly cam2d: Camera
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x1b2a24);
    this.scene.fog = new THREE.Fog(0x1b2a24, 18, 40);

    this.scene.add(this.hemi);
    this.sun.castShadow = quality === 'high';
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -10;
    sc.right = 10;
    sc.top = 10;
    sc.bottom = -10;
    sc.near = 1;
    sc.far = 50;
    this.sun.shadow.bias = -0.0006;
    this.scene.add(this.sun, this.sun.target, this.fireLight);
    this.scene.add(this.stageRoot, this.ballGroup);

    // 紙くずの形：凸凹の多面体（物理には無関係の見た目だけ）
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const rnd = seededRandom(77);
    const v = new THREE.Vector3();
    const bumps = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
      let k = bumps.get(key);
      if (k === undefined) {
        k = 0.78 + rnd() * 0.36;
        bumps.set(key, k);
      }
      v.multiplyScalar(k);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    this.ballGeo = geo;


    this.post = quality === 'high' ? new PostFx(this.renderer, this.scene, this.camera, true) : null;
  }

  public resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    const pr = this.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, pr);
    this.updateCamera();
  }

  /** Camera.ts の投影と一致させる（主点が画面中央より上にあるので setViewOffset で合わせる） */
  private updateCamera(): void {
    const w = this.w;
    const h = this.h;
    this.cam2d.resize(w, h);
    const f = this.cam2d.focal;
    const cy = this.cam2d.centerY;
    const half = Math.max(cy, 1 - cy) * h;
    const fullH = half * 2;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half / f));
    this.camera.aspect = w / fullH;
    this.camera.setViewOffset(w, fullH, 0, half - cy * h, w, h);
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------------------
  // 段ボールの板
  // ---------------------------------------------------------------------------
  private spriteTexture(kind: CardboardArtKind): THREE.CanvasTexture {
    let t = this.texCache.get(kind);
    if (!t) {
      t = new THREE.CanvasTexture(cardboardSprite(kind));
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      this.texCache.set(kind, t);
    }
    return t;
  }

  private makeStandee(kind: CardboardArtKind, worldH: number, anchorY = 1): Standee {
    const spr = cardboardSprite(kind);
    const [, ah] = artSize(kind);
    const s = worldH / ah;
    const pw = spr.width * s;
    const ph = spr.height * s;
    const tex = this.spriteTexture(kind);
    const group = new THREE.Group();
    // 印刷面は少し自己発光させて、逆光でもイラストが読めるようにする
    const frontMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.38,
      alphaTest: 0.45,
      roughness: 0.92,
      metalness: 0,
      side: THREE.FrontSide
    });
    const geo = new THREE.PlaneGeometry(pw, ph);
    // 画像の上端 = アンカーから (PAD+ah)*anchorY + PAD*(1-anchorY) 上
    const top = ((SPRITE_PAD + ah) * anchorY + SPRITE_PAD * (1 - anchorY)) * s;
    geo.translate(0, top - ph / 2, 0);
    const front = new THREE.Mesh(geo, frontMat);
    front.castShadow = this.quality === 'high';
    group.add(front);
    // 裏のクラフト色の層（厚み）
    const backMat = new THREE.MeshStandardMaterial({ color: 0x9c7a4c, alphaMap: tex, alphaTest: 0.45, roughness: 1, side: THREE.BackSide });
    for (let i = 1; i <= 2; i++) {
      const b = new THREE.Mesh(geo, i === 2 ? backMat : frontMat.clone());
      if (i === 1) {
        const m1 = b.material as THREE.MeshStandardMaterial;
        m1.color.set(0x8a6a40);
        m1.emissiveIntensity = 0;
      }
      b.position.z = -0.012 * i;
      group.add(b);
    }
    return { group, front, kind, worldH, anchorY };
  }

  private placeStandee(st: Standee, x: number, y: number, z: number, rot = 0, flip = false): void {
    g2t(x, y, z, st.group.position);
    st.group.rotation.set(0, 0, -rot);
    st.group.scale.set(flip ? -1 : 1, 1, 1);
  }

  // ---------------------------------------------------------------------------
  // ステージ構築
  // ---------------------------------------------------------------------------
  private buildStage(stage: StageDef, obstacles: ReadonlyArray<ObstacleState>): void {
    this.scene.remove(this.stageRoot);
    this.stageRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.stageRoot = new THREE.Group();
    this.scene.add(this.stageRoot);
    this.obstacleStandees = [];
    this.flames = [];
    this.oil = null;
    this.waterTex = null;
    this.catPaw = null;

    const theme = THEMES[stage.theme];
    const preset = LIGHTING_PRESETS[theme.time];
    this.hemi.color.setHex(preset.skyColor);
    this.hemi.groundColor.setHex(preset.groundColor);
    this.hemi.intensity = preset.hemiIntensity * 0.75;
    this.sun.color.setHex(preset.sunColor);
    this.sun.intensity = preset.sunIntensity * 1.2;
    const az = preset.sunAzimuth;
    const el = preset.sunElevation;
    this.sun.position.set(Math.cos(az) * Math.cos(el) * 20, Math.sin(el) * 20, -6 + Math.sin(az) * Math.cos(el) * 8);
    this.sun.target.position.set(0, 0, -7);
    this.grade = preset.grade;
    this.vignette = preset.vignette;

    const root = this.stageRoot;
    const shadows = this.quality === 'high';

    // 床
    const floorTex = new THREE.CanvasTexture(paintFloor(stage.theme));
    floorTex.colorSpace = THREE.SRGBColorSpace;
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(4, 4);
    floorTex.anisotropy = 8;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(32, 32), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -10);
    floor.receiveShadow = shadows;
    root.add(floor);

    // 奥の壁（当たり判定の ROOM.backZ と同じ位置）
    const wallTex = new THREE.CanvasTexture(paintWall(stage.theme));
    wallTex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.halfX * 2 + 0.2, 12), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
    wall.position.set(0, 6, -ROOM.backZ);
    wall.receiveShadow = shadows;
    root.add(wall);
    // 壁の上（縦長画面で見える天井側。屋外は空）
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.upperColor), roughness: 1 }));
    upper.position.set(0, 18, -ROOM.backZ - 0.05);
    root.add(upper);
    // 横の壁（左右、当たり判定の ROOM.halfX と同じ位置）
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.sideColor), roughness: 1 }));
      sw.position.set(side * ROOM.halfX, 6, -3);
      sw.rotation.y = -side * Math.PI / 2;
      sw.receiveShadow = shadows;
      root.add(sw);
      // 腰の高さの帯（壁があることが分かるように）
      const band = new THREE.Mesh(new THREE.PlaneGeometry(30, 0.12), new THREE.MeshBasicMaterial({ color: 0xf4f1ea, transparent: true, opacity: 0.25 }));
      band.position.set(side * (ROOM.halfX - 0.01), 1.0, -3);
      band.rotation.y = -side * Math.PI / 2;
      root.add(band);
    }

    // 置き物（テーマ＋ステージ。すべて当たり判定あり）
    for (const p of stageProps(stage)) this.buildProp(p, root, shadows);
    this.buildTarget(stage, root, shadows);

    // 扇風機・見物人（段ボール。当たり判定あり）
    for (const s of standeeSpots(stage)) {
      const st = this.makeStandee(s.kind, s.h);
      this.placeStandee(st, s.x, 0, s.z, 0, s.flip);
      root.add(st.group);
    }
    const blades = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.55, 24, 1, 0, Math.PI * 1.2),
      new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide })
    );
    blades.position.copy(g2t(stage.wind.fanSide * TOSS.FAN.x, 1.42, TOSS.FAN.z - 0.08));
    root.add(blades);
    this.fanBlades = blades;

    // お邪魔キャラ
    for (const o of obstacles) {
      if (o.def.kind === 'cat') {
        const st = this.makeStandee('cat', 1.7);
        root.add(st.group);
        this.obstacleStandees.push({ st, beam: null });
        this.catPaw = this.makeStandee('catPaw', 0.45, 0.5);
        root.add(this.catPaw.group);
      } else if (o.def.kind === 'roomba') {
        const st = this.makeStandee('roomba', 0.75);
        root.add(st.group);
        this.obstacleStandees.push({ st, beam: null });
      } else if (o.def.kind === 'ufo') {
        const st = this.makeStandee('ufo', 1.2, 0.55);
        root.add(st.group);
        const beamH = o.def.y;
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, o.def.beamR, beamH, 24, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xfff0aa, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
        );
        root.add(beam);
        this.obstacleStandees.push({ st, beam });
      }
    }
  }

  /** 置き物（形は StageGeometry の当たり判定と同じ寸法） */
  private buildProp(p: PropDef, root: THREE.Group, shadows: boolean): void {
    const add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, rough = 0.85): THREE.Mesh => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: rough }));
      m.position.copy(g2t(x, y, z));
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      root.add(m);
      return m;
    };
    switch (p.kind) {
      case 'box': {
        const y0 = p.y ?? 0;
        add(new THREE.BoxGeometry(p.w, p.h, p.d), p.color, p.x, y0 + p.h / 2, p.z);
        // 上の縁のハイライト（段差が見えるように）
        const edge = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.01, 0.03, p.d + 0.01), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 }));
        edge.position.copy(g2t(p.x, y0 + p.h - 0.015, p.z));
        root.add(edge);
        break;
      }
      case 'board': {
        const y0 = p.y ?? 0;
        add(new THREE.BoxGeometry(p.w, p.h, BOARD_D), p.color, p.x, y0 + p.h / 2, p.z, 0.95);
        // 脚
        add(new THREE.BoxGeometry(0.06, Math.min(0.5, p.h * 0.3), 0.5), '#6B4A2E', p.x - p.w * 0.4, Math.min(0.25, p.h * 0.15), p.z + 0.2);
        add(new THREE.BoxGeometry(0.06, Math.min(0.5, p.h * 0.3), 0.5), '#6B4A2E', p.x + p.w * 0.4, Math.min(0.25, p.h * 0.15), p.z + 0.2);
        break;
      }
      case 'pillar': {
        const y0 = p.y ?? 0;
        add(new THREE.CylinderGeometry(p.r, p.r, p.h, 24), p.color, p.x, y0 + p.h / 2, p.z, 0.6);
        break;
      }
      case 'desk': {
        const w = p.w ?? DESK.w;
        const d = p.d ?? DESK.d;
        const h = p.h ?? DESK.h;
        const col = p.color ?? DESK.color;
        add(new THREE.BoxGeometry(w, DESK.top, d), col, p.x, h - DESK.top / 2, p.z, 0.7);
        const lx = w / 2 - DESK.leg;
        const lz = d / 2 - DESK.leg;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(DESK.leg, h - DESK.top, DESK.leg), '#8A9A94', p.x + sx * lx, (h - DESK.top) / 2, p.z + sz * lz, 0.5);
        break;
      }
    }
  }

  private buildTarget(stage: StageDef, root: THREE.Group, shadows: boolean): void {
    const t = stage.target;
    const add = (m: THREE.Mesh): THREE.Mesh => {
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      root.add(m);
      return m;
    };
    this.fireLight.intensity = 0;
    if (t.kind === 'flame') {
      const drum = add(new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.95, t.r * 0.9, 0.9, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x5a3a30, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide })));
      drum.position.copy(g2t(t.x, 0.45, t.z));
      const coal = add(new THREE.Mesh(new THREE.CircleGeometry(t.r * 0.9, 24), new THREE.MeshStandardMaterial({ color: 0x331a10, emissive: 0xff5a20, emissiveIntensity: 1.2 })));
      coal.rotation.x = -Math.PI / 2;
      coal.position.copy(g2t(t.x, 0.6, t.z));
      const fmat = (c: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      for (let i = 0; i < 6; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r * (0.32 - (i % 3) * 0.06), t.r * 1.6, 10, 1, true), fmat(i % 2 ? 0xf2b705 : 0xe05a47));
        const a = (i / 6) * Math.PI * 2;
        cone.position.copy(g2t(t.x + Math.cos(a) * t.r * 0.38, 0.6 + t.r * 0.8, t.z + Math.sin(a) * t.r * 0.38));
        cone.userData.base = cone.position.clone();
        cone.userData.phase = i * 1.3;
        root.add(cone);
        this.flames.push(cone);
      }
      this.fireLight.color.setHex(0xff8a3a);
      this.fireLight.position.copy(g2t(t.x, 1.6, t.z));
      this.fireLight.intensity = 3;
    } else if (t.kind === 'cushion') {
      const c = add(new THREE.Mesh(new THREE.BoxGeometry(t.r * 1.76, 0.36, t.r * 1.76), new THREE.MeshStandardMaterial({ color: 0xc85a78, roughness: 0.95 })));
      c.position.copy(g2t(t.x, 0.18, t.z));
      // 角の房
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf2b705 }));
      tuft.position.copy(g2t(t.x, 0.38, t.z));
      root.add(tuft);
      const ring = new THREE.Mesh(new THREE.RingGeometry(t.r * 0.42, t.r * 0.47, 40), new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.7 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(g2t(t.x, 0.37, t.z));
      root.add(ring);
    } else if (t.kind === 'pan') {
      const stove = add(new THREE.Mesh(new THREE.BoxGeometry(5.2, t.y - 0.02, 3.2), new THREE.MeshStandardMaterial({ color: 0xb8c4be, roughness: 0.5, metalness: 0.4 })));
      stove.position.copy(g2t(t.x, (t.y - 0.02) / 2, t.z));
      const pan = add(new THREE.Mesh(new THREE.CylinderGeometry(t.rimR, t.rimR * 0.86, 0.32, 36, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f3536, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide })));
      pan.position.copy(g2t(t.x, t.y + 0.06, t.z));
      const oil = new THREE.Mesh(new THREE.CircleGeometry(t.rimR * 0.92, 36), new THREE.MeshStandardMaterial({ color: 0xd09a10, emissive: 0xf2b705, emissiveIntensity: 0.5, roughness: 0.15, metalness: 0.2 }));
      oil.rotation.x = -Math.PI / 2;
      oil.position.copy(g2t(t.x, t.y + 0.1, t.z));
      root.add(oil);
      this.oil = oil;
      const handle = add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 0.16), new THREE.MeshStandardMaterial({ color: 0x3a2a20 })));
      handle.position.copy(g2t(t.x + t.rimR + 0.6, t.y + 0.18, t.z));
      // コンロの青い炎の輪
      const burner = new THREE.Mesh(new THREE.TorusGeometry(t.rimR * 0.7, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: 0x4c8cf0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }));
      burner.rotation.x = -Math.PI / 2;
      burner.position.copy(g2t(t.x, t.y - 0.06, t.z));
      root.add(burner);
      this.fireLight.color.setHex(0xffc060);
      this.fireLight.position.copy(g2t(t.x, t.y + 1.2, t.z));
      this.fireLight.intensity = 2.5;
    } else if (t.kind === 'river') {
      const wc = paintWater();
      const tex = new THREE.CanvasTexture(wc);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(6, 1);
      this.waterTex = tex;
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(22, t.halfDepth * 2),
        new THREE.MeshStandardMaterial({ map: tex, color: 0x8fdcf0, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.88 })
      );
      water.rotation.x = -Math.PI / 2;
      water.position.copy(g2t(0, 0.015, t.z));
      water.receiveShadow = shadows;
      root.add(water);
      for (const s of [-1, 1]) {
        const bank = add(new THREE.Mesh(new THREE.BoxGeometry(22, 0.16, 0.22), new THREE.MeshStandardMaterial({ color: 0x9aa39f })));
        bank.position.copy(g2t(0, 0.08, t.z + s * (t.halfDepth + 0.11)));
      }
    } else if (t.kind === 'bed') {
      const mattress = add(new THREE.Mesh(new THREE.BoxGeometry(t.halfW * 2, 0.25, t.halfD * 2), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 1 })));
      mattress.position.copy(g2t(t.x, t.y + 0.125, t.z));
      const cover = add(new THREE.Mesh(new THREE.BoxGeometry(t.halfW * 1.84, 0.08, t.halfD * 1.15), new THREE.MeshStandardMaterial({ color: 0x4c8cc8, roughness: 1 })));
      cover.position.copy(g2t(t.x, t.y + 0.29, t.z + t.halfD * 0.38));
      const pillow = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.0, 4, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 })));
      pillow.rotation.z = Math.PI / 2;
      pillow.position.copy(g2t(t.x, t.y + 0.4, t.z + t.halfD * 0.86));
      const ring = new THREE.Mesh(new THREE.RingGeometry(t.centerR * 0.92, t.centerR, 40), new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.8 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(g2t(t.x, t.y + 0.34, t.z));
      root.add(ring);
      if (t.y > 0.02) {
        // 敷布団の下の台（当たり判定は床から布団の上まで）
        const base = add(new THREE.Mesh(new THREE.BoxGeometry(t.halfW * 2, t.y, t.halfD * 2), new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 0.9 })));
        base.position.copy(g2t(t.x, t.y / 2, t.z));
      }
    } else if (t.kind === 'bin') {
      // ゴミ箱（網目の筒）。宙に浮いていればバスケットゴール
      const binTex = new THREE.CanvasTexture(paintMesh());
      binTex.colorSpace = THREE.SRGBColorSpace;
      binTex.wrapS = binTex.wrapT = THREE.RepeatWrapping;
      binTex.repeat.set(6, 2);
      const wallMat = new THREE.MeshStandardMaterial({ color: t.y > 0.05 ? 0xffffff : 0x8fb8a8, map: binTex, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide, transparent: true, alphaTest: 0.3 });
      const can = add(new THREE.Mesh(new THREE.CylinderGeometry(t.r + BIN_WALL, (t.r + BIN_WALL) * (t.y > 0.05 ? 0.8 : 0.92), t.h, 32, 1, true), wallMat));
      can.position.copy(g2t(t.x, t.y + t.h / 2, t.z));
      const rim = add(new THREE.Mesh(new THREE.TorusGeometry(t.r + BIN_WALL * 0.5, 0.045, 8, 40), new THREE.MeshStandardMaterial({ color: t.y > 0.05 ? 0xe05a47 : 0x5a6a64, roughness: 0.4, metalness: 0.5 })));
      rim.rotation.x = -Math.PI / 2;
      rim.position.copy(g2t(t.x, t.y + t.h, t.z));
      const glow = new THREE.Mesh(new THREE.RingGeometry(t.r * 0.2, t.r * 0.9, 32), new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.35, depthWrite: false }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.copy(g2t(t.x, t.y + 0.02, t.z));
      root.add(glow);
      if (t.y > 0.05) {
        const bottom = add(new THREE.Mesh(new THREE.CylinderGeometry(t.r + BIN_WALL, t.r + BIN_WALL, 0.06, 28), new THREE.MeshStandardMaterial({ color: 0x5a6a64 })));
        bottom.position.copy(g2t(t.x, t.y - 0.03, t.z));
        const pole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, t.y + 1.1, 12), new THREE.MeshStandardMaterial({ color: 0x3a4a44, metalness: 0.6, roughness: 0.4 })));
        pole.position.copy(g2t(t.x, (t.y + 1.1) / 2, t.z + t.r + 0.9));
        const board = add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.3, BOARD_D), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6 })));
        board.position.copy(g2t(t.x, t.y - 0.25 + 0.65, t.z + t.r + 0.3));
        const sq = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), new THREE.MeshBasicMaterial({ color: 0xe05a47, transparent: true, opacity: 0.8 }));
        sq.position.copy(g2t(t.x, t.y + 0.35, t.z + t.r + 0.3 - BOARD_D / 2 - 0.01));
        root.add(sq);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 毎フレーム
  // ---------------------------------------------------------------------------
  public render(vm: TossViewModel, aim: AimState, dt: number): void {
    this.time += dt;
    const sim = vm.sim;
    const key = `${vm.stage.id}:${vm.dailySeed ?? ''}:${vm.stage.theme}:${sim.obstacles.length}`;
    if (key !== this.stageKey) {
      this.stageKey = key;
      this.buildStage(vm.stage, sim.obstacles);
    }
    // カメラ（2D と同じ揺れ）
    this.camera.position.copy(g2t(CAMERA.x + this.cam2d.shakeX, CAMERA.y + this.cam2d.shakeY, CAMERA.z));
    this.camera.rotation.set(-CAMERA.tilt, 0, 0);
    if (this.cam2d.w !== this.w || this.cam2d.h !== this.h) this.updateCamera();

    // 炎のゆらめき
    for (const f of this.flames) {
      const ph = f.userData.phase as number;
      const s = 0.8 + Math.sin(this.time * 9 + ph) * 0.18 + Math.sin(this.time * 17 + ph * 2) * 0.08;
      f.scale.set(1, s, 1);
      const base = f.userData.base as THREE.Vector3;
      f.position.set(base.x + Math.sin(this.time * 6 + ph) * 0.05, base.y * (0.85 + s * 0.15), base.z);
    }
    if (this.flames.length) this.fireLight.intensity = 3 + Math.sin(this.time * 13) * 0.8 + Math.sin(this.time * 29) * 0.4;
    if (this.oil) (this.oil.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.45 + Math.sin(this.time * 7) * 0.08;
    if (this.waterTex && vm.stage.target.kind === 'river') this.waterTex.offset.x = -(this.time * vm.stage.target.flowX) / 22 * 6;
    if (this.fanBlades) this.fanBlades.rotation.z -= dt * (5 + Math.abs(sim.windX) * 2.5);

    // お邪魔キャラ
    for (let i = 0; i < sim.obstacles.length && i < this.obstacleStandees.length; i++) {
      const o = sim.obstacles[i];
      const { st, beam } = this.obstacleStandees[i];
      if (o.def.kind === 'cat') {
        const wob = o.swatAnim > 0 ? Math.sin(o.swatAnim * Math.PI * 3) * 0.12 : Math.sin(this.time * 1.3) * 0.015;
        this.placeStandee(st, o.x, o.y, o.z, wob);
        if (this.catPaw) {
          this.catPaw.group.visible = o.swatAnim > 0;
          if (o.swatAnim > 0) {
            const reach = Math.sin(o.swatAnim * Math.PI);
            const side = o.x > 0 ? -1 : 1;
            this.placeStandee(this.catPaw, o.x + side * (0.4 + reach * 1.2), o.y + 1.0, o.z - 0.05, -side * 0.3 * reach, side < 0);
          }
        }
      } else if (o.def.kind === 'roomba') {
        this.placeStandee(st, o.x, 0, o.z, 0, o.vx < 0);
      } else if (o.def.kind === 'ufo') {
        this.placeStandee(st, o.x, o.y - 0.4, o.z, Math.sin(this.time * 2.1) * 0.05);
        if (beam) {
          beam.position.copy(g2t(o.x, o.y / 2, o.z));
          (beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(this.time * 5) * 0.05;
        }
      }
    }

    this.updateBalls(vm, aim);

    for (const e of vm.frameEvents) {
      if (e.kind === 'burn' || e.kind === 'catSwat' || e.kind === 'catSmash') this.impact = 1;
      else if (e.kind === 'fry' || e.kind === 'float') this.impact = Math.max(this.impact, 0.6);
    }
    this.impact = Math.max(0, this.impact - dt * 3);

    if (this.post) {
      this.post.render({ time: this.time, grade: this.grade, vignette: this.vignette, aberration: this.impact, desat: 0 });
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateBalls(vm: TossViewModel, aim: AimState): void {
    const sim = vm.sim;
    const lo = sim.loadout;
    const paper = getPaper(lo.paper.id);
    const animal = getAnimal(lo.animal.id);
    const seen = new Set<BallState>();
    for (const b of sim.balls) {
      seen.add(b);
      let m = this.ballMeshes.get(b);
      if (!m) {
        m = new THREE.Mesh(this.ballGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true, transparent: true, side: THREE.DoubleSide }));
        m.castShadow = this.quality === 'high';
        this.ballGroup.add(m);
        this.ballMeshes.set(b, m);
      }
      const shape = { t: lo.crumple, l: lo.lop ?? 0, f: lo.flat ?? 0, n: vm.shape.n };
      const img = vm.customImage && lo.enchant ? vm.customImage.canvas : null;
      m.geometry = crumpleGeometry(shape, img ? 'rect' : paper.cut);
      const e = ballness(shape.t);
      const mat = m.material as THREE.MeshStandardMaterial;
      const prevMap = mat.map;
      if (img) {
        if (!this.customTex || this.customTex.src !== img) {
          this.customTex?.tex.dispose();
          const tex = new THREE.CanvasTexture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          this.customTex = { src: img, tex };
        }
        mat.map = this.customTex.tex;
      } else {
        // 紙ごとの柄（動物用紙なら動物の色と絵も刷ってある）
        mat.map = paperMap(paper, animal);
      }
      mat.color.set(0xffffff);
      const fin = img ? 'matte' : paper.finish;
      mat.metalness = fin === 'metal' ? 0.75 : fin === 'gloss' ? 0.15 : 0;
      mat.roughness = fin === 'metal' ? 0.3 : fin === 'gloss' ? 0.35 : 0.9;
      if (b.status === 'burned') mat.color.multiplyScalar(0.25);
      mat.opacity = b.fade * (fin === 'clear' ? 0.72 : 1);
      if (mat.map !== prevMap) mat.needsUpdate = true;
      m.visible = b.fade > 0.02;
      let x = b.x;
      let y = b.y;
      const z = b.z;
      if (b.status === 'ready' && aim.active) {
        const p = this.cam2d.project(b.x, b.y, b.z);
        if (p) {
          const off = aimOffsetPx(aim, this.h);
          x += off.x / p.scale;
          y -= off.y / p.scale;
        }
      }
      g2t(x, y, z, m.position);
      const pulse = b.status === 'ready' ? Math.max(0, 1 - (vm.clock - vm.lastSqueezeAt) * 6) : 0;
      const k = b.radius * (1 - pulse * 0.1);
      m.scale.set(k, k, k);
      // 手元の平らな紙はこちらを向いて少し寝ている。玉になるほど回転が見える
      const spin = b.rot * (0.3 + e * 0.7);
      if (b.status === 'ready') m.rotation.set(-0.5 * (1 - e), 0, 0.12 * (1 - e));
      else m.rotation.set(spin * 0.6, spin * 0.35, -spin);
    }
    for (const [b, m] of this.ballMeshes) {
      if (!seen.has(b)) {
        this.ballGroup.remove(m);
        (m.material as THREE.Material).dispose();
        this.ballMeshes.delete(b);
      }
    }
  }
}

// -----------------------------------------------------------------------------
// テクスチャ（コードで描く）
// -----------------------------------------------------------------------------
function paintFloor(themeId: StageDef['theme']): HTMLCanvasElement {
  const theme = THEMES[themeId];
  const { canvas, ctx } = createOffscreen(256, 256);
  const rnd = seededRandom(themeId.length * 97 + themeId.charCodeAt(0));
  ctx.fillStyle = theme.floorColor;
  ctx.fillRect(0, 0, 256, 256);
  switch (theme.floor) {
    case 'tatami':
      for (let y = 0; y < 256; y += 3) {
        ctx.fillStyle = `rgba(80,90,40,${0.08 + rnd() * 0.08})`;
        ctx.fillRect(0, y, 256, 1);
      }
      ctx.fillStyle = '#3a3a2a';
      ctx.fillRect(0, 0, 256, 6);
      ctx.fillRect(0, 128, 256, 6);
      break;
    case 'dirt':
    case 'concrete':
      for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.12})`;
        ctx.fillRect(rnd() * 256, rnd() * 256, 2, 2);
      }
      if (theme.floor === 'concrete') {
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, 256, 256);
      }
      break;
    case 'tile':
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= 256; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 256);
        ctx.moveTo(0, i);
        ctx.lineTo(256, i);
        ctx.stroke();
      }
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.06})`;
        ctx.fillRect(rnd() * 256, rnd() * 256, 2, 2);
      }
      break;
    case 'wood':
    case 'gym':
      // フローリング（板目）
      for (let y = 0; y < 256; y += 32) {
        ctx.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.06})`;
        ctx.fillRect(0, y, 256, 32);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(0, y, 256, 2);
        const seam = rnd() * 256;
        ctx.fillRect(seam, y, 2, 32);
        for (let k = 0; k < 6; k++) {
          ctx.fillStyle = `rgba(60,30,10,${rnd() * 0.08})`;
          ctx.fillRect(0, y + 4 + rnd() * 24, 256, 1);
        }
      }
      if (theme.floor === 'gym') {
        ctx.strokeStyle = 'rgba(224,90,71,0.7)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 200);
        ctx.lineTo(256, 200);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath();
        ctx.arc(128, 64, 50, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
  }
  return canvas;
}

function paintWall(themeId: StageDef['theme']): HTMLCanvasElement {
  const theme = THEMES[themeId];
  const { canvas, ctx } = createOffscreen(512, 192);
  const rnd = seededRandom(themeId.charCodeAt(1) * 31);
  ctx.fillStyle = theme.wallColor;
  ctx.fillRect(0, 0, 512, 192);
  const windows = (): void => {
    for (let i = 0; i < 3; i++) {
      const x = 70 + i * 140;
      const g = ctx.createLinearGradient(0, 40, 0, 130);
      g.addColorStop(0, theme.time === 'sunset' ? '#F0B07A' : '#9fd3f0');
      g.addColorStop(1, '#e8f4fa');
      ctx.fillStyle = g;
      ctx.fillRect(x, 40, 100, 90);
      ctx.strokeStyle = '#6b7a74';
      ctx.lineWidth = 5;
      ctx.strokeRect(x, 40, 100, 90);
      ctx.beginPath();
      ctx.moveTo(x + 50, 40);
      ctx.lineTo(x + 50, 130);
      ctx.stroke();
    }
  };
  switch (theme.wall) {
    case 'fusuma':
      ctx.strokeStyle = '#5a4630';
      ctx.lineWidth = 4;
      for (let i = 0; i < 4; i++) ctx.strokeRect(8 + i * 126, 30, 118, 160);
      break;
    case 'brick':
      ctx.strokeStyle = 'rgba(40,20,15,0.5)';
      ctx.lineWidth = 2;
      for (let y = 0; y < 192; y += 16) {
        for (let x = (y / 16) % 2 ? -16 : 0; x < 512; x += 32) ctx.strokeRect(x, y, 32, 16);
      }
      break;
    case 'windows':
      windows();
      ctx.fillStyle = 'rgba(60,70,60,0.35)';
      ctx.fillRect(0, 160, 512, 32);
      break;
    case 'plain':
      ctx.fillStyle = 'rgba(60,70,60,0.18)';
      for (let i = 0; i < 6; i++) ctx.fillRect(20 + i * 84, 30 + (i % 2) * 20, 60, 50);
      break;
    case 'blackboard':
      // 黒板と時間割
      ctx.fillStyle = '#2F453C';
      ctx.fillRect(96, 40, 320, 110);
      ctx.strokeStyle = '#8a6a40';
      ctx.lineWidth = 6;
      ctx.strokeRect(96, 40, 320, 110);
      ctx.strokeStyle = 'rgba(244,241,234,0.6)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(120, 64 + i * 20);
        ctx.lineTo(220 + rnd() * 120, 64 + i * 20 + (rnd() - 0.5) * 4);
        ctx.stroke();
      }
      ctx.fillStyle = '#F4F1EA';
      ctx.fillRect(430, 50, 56, 74);
      break;
    case 'shelves':
      // 本棚いっぱいの本
      for (let row = 0; row < 4; row++) {
        const y = 14 + row * 44;
        ctx.fillStyle = '#6B4A2E';
        ctx.fillRect(0, y + 38, 512, 6);
        for (let x = 4; x < 508; ) {
          const w = 8 + rnd() * 10;
          const hh = 26 + rnd() * 10;
          const cols = ['#C85A3A', '#4C8CC8', '#52B788', '#F2B705', '#8A5AA8', '#E8E2D2'];
          ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
          ctx.fillRect(x, y + 38 - hh, w, hh);
          x += w + 1;
        }
      }
      break;
    case 'pegboard':
      // 防音の穴あき壁と五線譜
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = 8; y < 192; y += 14) for (let x = 8; x < 512; x += 14) ctx.fillRect(x, y, 3, 3);
      ctx.strokeStyle = 'rgba(30,30,36,0.6)';
      ctx.lineWidth = 2;
      for (let l = 0; l < 5; l++) {
        ctx.beginPath();
        ctx.moveTo(60, 60 + l * 9);
        ctx.lineTo(452, 60 + l * 9);
        ctx.stroke();
      }
      break;
    case 'fence':
      // 屋上のフェンス越しの夕焼け
      {
        const g = ctx.createLinearGradient(0, 0, 0, 192);
        g.addColorStop(0, '#F0B07A');
        g.addColorStop(1, '#F8E0C0');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 512, 192);
        ctx.fillStyle = 'rgba(90,100,110,0.55)';
        for (let i = 0; i < 8; i++) ctx.fillRect(i * 70, 110 + rnd() * 30, 50 + rnd() * 20, 82);
        ctx.strokeStyle = 'rgba(70,80,90,0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = -192; k < 512; k += 16) {
          ctx.moveTo(k, 0);
          ctx.lineTo(k + 192, 192);
          ctx.moveTo(k + 192, 0);
          ctx.lineTo(k, 192);
        }
        ctx.stroke();
      }
      break;
  }
  return canvas;
}

/** ゴミ箱の網目 */
function paintMesh(): HTMLCanvasElement {
  const { canvas, ctx } = createOffscreen(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, 32, 32);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(32, 32);
  ctx.moveTo(32, 0);
  ctx.lineTo(0, 32);
  ctx.stroke();
  return canvas;
}

function paintWater(): HTMLCanvasElement {
  const { canvas, ctx } = createOffscreen(128, 64);
  ctx.fillStyle = '#3a9cc0';
  ctx.fillRect(0, 0, 128, 64);
  const rnd = seededRandom(5);
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.2 + rnd() * 0.35})`;
    ctx.lineWidth = 1.5;
    const x = rnd() * 128;
    const y = rnd() * 64;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 6, y - 2, x + 14, y);
    ctx.stroke();
  }
  return canvas;
}
