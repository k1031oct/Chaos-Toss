import * as THREE from 'three';
import { CAMERA, type Camera } from '../Camera';
import { cardboardSprite, artSize, SPRITE_PAD, type CardboardArtKind } from '../CardboardArt';
import { aimOffsetPx, type AimState } from '../WorldRenderer2D';
import { LIGHTING_PRESETS } from './LightingPresets';
import { PostFx } from './PostFx';
import type { TossViewModel } from '../../viewmodel/TossViewModel';
import type { StageDef } from '../../data/StageData';
import { THEMES } from '../../data/ThemeData';
import { standeeSpots } from '../../core/StageGeometry';
import type { BallState, ObstacleState } from '../../core/TossPhysics';
import { getPaper, getAnimal } from '../../data/PaperCatalog';
import { TOSS } from '../../core/TossConstants';
import { crumpleGeometry, paperMap } from './CrumpleMesh';
import { ballness } from '../CrumpleOutline';
import { seededRandom } from '../fx/SeededNoise';
import { SurfaceLib } from './Surfaces';
import { StageBuilder, isOutdoor } from './StageSet';
import { FireFx } from './FireFx';
import { SKY, contactTexture } from './SkyArt';
import { StaticReflection, addFloorReflection, createWater, rippleNormal } from './WaterFx';

/**
 * CHAOS TOSS の 2.5D ワールド（Three.js / WebGL）
 *  ・カメラは Canvas 2D 版（Camera.ts）と同じ位置・傾き・焦点距離に合わせる → 2D の演出レイヤーとぴったり重なる
 *  ・座標：ゲーム (x 右, y 上, z 奥) → Three.js (X = x, Y = y, Z = -z)
 *  ・お邪魔キャラ・扇風機・見物人・手は「イラストを貼った段ボール」の板
 *  ・ターゲット（焼却炉・座布団・鍋・用水路・布団）と紙くずは立体
 *  ・段ボール以外（床・壁・空・火・水・家具）は写実寄り：部屋は StageSet、素材は Surfaces、炎は FireFx、水面は WaterFx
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

/** 光の柱：上ほど濃く、床に近いほど薄れる */
let beamTex: THREE.DataTexture | null = null;
function beamAlpha(): THREE.DataTexture {
  if (beamTex) return beamTex;
  const n = 64;
  const d = new Uint8Array(n * 4);
  for (let y = 0; y < n; y++) {
    const v = y / (n - 1);
    d.fill(Math.round(255 * Math.min(1, 0.22 + v * v * 0.95)), y * 4, y * 4 + 4);
  }
  beamTex = new THREE.DataTexture(d, 1, n);
  beamTex.magFilter = beamTex.minFilter = THREE.LinearFilter;
  beamTex.needsUpdate = true;
  return beamTex;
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
  private fire: FireFx | null = null;
  private fireBase = 0;
  private oil: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | null = null;
  private bubbles: THREE.InstancedMesh | null = null;
  private water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null;
  private readonly surfaces: SurfaceLib;
  private readonly reflection: StaticReflection;
  private reflectionDirty = false;
  /** 鏡像を撮るとき隠す物（床・水面・床の飾り） */
  private reflectionHide: THREE.Object3D[] = [];
  private readonly pmrem: THREE.PMREMGenerator | null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private stageMaterials: THREE.Material[] = [];
  private ballBlobs: THREE.Mesh[] = [];
  /** 重い端末で自動的に落とす画質の段階（0 = そのまま） */
  private loadStep = 0;
  private slowSec = 0;
  private dpr = 1;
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

    this.surfaces = new SurfaceLib(quality === 'high', this.renderer.capabilities.getMaxAnisotropy());
    this.reflection = new StaticReflection(quality === 'high');
    this.pmrem = quality === 'high' ? new THREE.PMREMGenerator(this.renderer) : null;

    this.scene.add(this.hemi);
    this.sun.castShadow = quality === 'high';
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -10;
    sc.right = 10;
    sc.top = 10;
    sc.bottom = -10;
    sc.near = 1;
    sc.far = 50;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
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
    this.dpr = dpr;
    const pr = (this.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1)) * (this.loadStep >= 2 ? 0.75 : 1);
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
    this.reflectionDirty = true;
  }

  /**
   * フレームが続けて重いときだけ、見た目に響きにくい順に負荷を下げる（遊びの滑らかさを優先）
   *  1：光のにじみを止める → 2：描画解像度を 3/4 にする → 3：影を止める
   */
  private watchLoad(dt: number): void {
    this.slowSec = dt > 1 / 42 ? this.slowSec + dt : Math.max(0, this.slowSec - dt * 2);
    // 影は距離感に関わるので、30fps も出ないときだけ止める
    if (this.slowSec < 2 || this.loadStep >= 3 || (this.loadStep === 2 && dt < 1 / 27)) return;
    this.slowSec = 0;
    this.loadStep++;
    if (this.post) this.post.bloomOff = true;
    if (this.loadStep === 2) this.resize(this.w, this.h, this.dpr);
    if (this.loadStep === 3) this.sun.castShadow = false;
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
    this.stageMaterials.forEach((m) => m.dispose());
    this.stageMaterials = [];
    this.stageRoot = new THREE.Group();
    this.scene.add(this.stageRoot);
    this.obstacleStandees = [];
    this.fire?.dispose();
    this.fire = null;
    this.bubbles?.dispose();
    this.bubbles = null;
    this.oil?.normalMap?.dispose();
    this.oil = null;
    this.water?.material.dispose();
    this.water = null;
    this.catPaw = null;

    const theme = THEMES[stage.theme];
    const preset = LIGHTING_PRESETS[theme.time];
    const outdoor = isOutdoor(stage);
    const high = this.quality === 'high';
    this.hemi.color.setHex(preset.skyColor);
    // 屋外の夕方は、日陰に青みのある空の光が入る
    if (outdoor && theme.time === 'sunset') this.hemi.color.setHex(0xdcd2cc);
    this.hemi.groundColor.setHex(preset.groundColor).lerp(new THREE.Color(theme.floorColor), 0.45);
    this.hemi.intensity = preset.hemiIntensity * (high ? 1.3 : 1.35);
    this.sun.color.setHex(preset.sunColor);
    this.sun.intensity = preset.sunIntensity * (outdoor ? 1.55 : 1.1);
    const az = preset.sunAzimuth;
    const el = preset.sunElevation;
    this.sun.position.set(Math.cos(az) * Math.cos(el) * 20, Math.sin(el) * 20, -6 + Math.sin(az) * Math.cos(el) * 8);
    this.sun.target.position.set(0, 0, -7);
    this.grade = outdoor && theme.time === 'sunset' ? [1.04, 0.98, 0.94] : preset.grade;
    this.vignette = preset.vignette;
    const haze = new THREE.Color(outdoor ? SKY[theme.time].horizon : theme.wallColor);
    (this.scene.fog as THREE.Fog).color.copy(haze);
    (this.scene.fog as THREE.Fog).near = outdoor ? 16 : 30;
    (this.scene.fog as THREE.Fog).far = outdoor ? 62 : 90;
    (this.scene.background as THREE.Color).copy(haze);

    const root = this.stageRoot;
    const sunDir = this.sun.position.clone().sub(this.sun.target.position).normalize();

    // 床・壁・空・置き物・的（当たり判定と同じ寸法）
    const set = new StageBuilder(stage, this.surfaces, high, sunDir, this.sun.color).build(root);
    this.stageMaterials.push(...set.own);
    this.reflectionHide = [set.floor, ...set.decals];
    if (high) {
      // ツヤのある床には部屋を映す
      const gloss = { gym: [0.9, 1.6], tile: [0.75, 2.6], wood: [0.6, 3.2], tatami: [0.12, 4.5], concrete: [0.1, 5], dirt: [0, 0] }[theme.floor];
      if (gloss[0] > 0) addFloorReflection(set.floor.material as THREE.MeshStandardMaterial, this.reflection, gloss[0], gloss[1]);
    }
    this.buildLiveTarget(stage, root, sunDir);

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
          new THREE.MeshBasicMaterial({ color: 0xfff0aa, alphaMap: beamAlpha(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
        );
        root.add(beam);
        this.obstacleStandees.push({ st, beam });
      }
    }
  }

  /** 的の動く部分：炎・油・水面 */
  private buildLiveTarget(stage: StageDef, root: THREE.Group, sunDir: THREE.Vector3): void {
    const t = stage.target;
    const high = this.quality === 'high';
    this.fireLight.intensity = 0;
    this.fireBase = 0;
    if (t.kind === 'flame') {
      const fire = new FireFx(high);
      fire.addBonfire(t.r, 0.5);
      g2t(t.x, 0, t.z, fire.group.position);
      root.add(fire.group);
      this.fire = fire;
      this.fireLight.color.setHex(0xff7a2a);
      // 手前側に置いて、ドラム缶の前の地面も照らす
      this.fireLight.position.copy(g2t(t.x, 1.9, t.z - 0.5));
      this.fireBase = 11;
    } else if (t.kind === 'pan') {
      const fire = new FireFx(high);
      fire.addBurner(t.rimR * 0.93, t.y - 0.01);
      g2t(t.x, 0, t.z, fire.group.position);
      root.add(fire.group);
      this.fire = fire;
      // 熱した油：細かく揺れる面と、縁に寄る泡
      const paint = stage.theme === 'artRoom';
      const color = paint ? 0x9a4a22 : 0xb87412;
      const normal = rippleNormal().clone();
      normal.repeat.set(1.6, 1.6);
      normal.needsUpdate = true;
      this.oil = high
        ? new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.22, roughness: 0.07, metalness: 0.15, normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35) })
        : new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35, normalMap: normal });
      this.stageMaterials.push(this.oil);
      const oil = new THREE.Mesh(new THREE.CircleGeometry(t.rimR * 0.945, 56), this.oil);
      oil.rotation.x = -Math.PI / 2;
      oil.position.copy(g2t(t.x, t.y + 0.1, t.z));
      oil.receiveShadow = high;
      root.add(oil);
      const bm = high
        ? new THREE.MeshStandardMaterial({ color: 0xf2c46a, roughness: 0.08, transparent: true, opacity: 0.55 })
        : new THREE.MeshLambertMaterial({ color: 0xf2c46a, transparent: true, opacity: 0.55 });
      this.stageMaterials.push(bm);
      const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), bm, high ? 110 : 40);
      bubbles.position.copy(oil.position);
      bubbles.userData.r = t.rimR * 0.9;
      bubbles.frustumCulled = false;
      root.add(bubbles);
      this.bubbles = bubbles;
      this.fireLight.color.setHex(0xffc060);
      this.fireLight.position.copy(g2t(t.x, t.y + 1.2, t.z));
      this.fireLight.intensity = 2.2;
    } else if (t.kind === 'river') {
      const outdoor = isOutdoor(stage);
      const ambient = this.hemi.color.clone().multiplyScalar(outdoor ? 1.0 : 0.6);
      const water = createWater({ width: 22, depth: t.halfDepth * 2, flowX: t.flowX, sunDir, sunColor: this.sun.color.clone().multiplyScalar(outdoor ? 1 : 0.35), ambient }, this.reflection);
      water.position.copy(g2t(0, 0.05, t.z));
      root.add(water);
      this.water = water;
      this.reflectionHide.push(water);
    }
  }

  /** 部屋を 1 度だけ撮って、金属や塗装の映り込み（high）と床・水面の映り込みに使う */
  private captureStage(): void {
    this.reflectionDirty = false;
    const moving = [this.ballGroup, ...this.obstacleStandees.flatMap((o) => (o.beam ? [o.st.group, o.beam] : [o.st.group]))];
    if (this.catPaw) moving.push(this.catPaw.group);
    if (this.pmrem && !this.envTarget) {
      const shown = moving.map((o) => o.visible);
      moving.forEach((o) => (o.visible = false));
      const at = new THREE.Vector3(0, 2.4, -7.5);
      this.envTarget = this.pmrem.fromScene(this.scene, 0.02, 0.1, 80, { size: 128, position: at });
      this.surfaces.setEnvironment(this.envTarget.texture);
      if (this.oil instanceof THREE.MeshStandardMaterial) this.oil.envMap = this.envTarget.texture;
      moving.forEach((o, i) => (o.visible = shown[i]));
    }
    if (this.water || this.quality === 'high') this.reflection.capture(this.renderer, this.scene, this.camera, [...this.reflectionHide, ...moving]);
  }

  private readonly bubbleM = new THREE.Matrix4();
  private updateBubbles(): void {
    const b = this.bubbles;
    if (!b) return;
    const R = b.userData.r as number;
    for (let i = 0; i < b.count; i++) {
      const a0 = (i * 0.61803398875) % 1;
      const k = this.time * (0.7 + a0 * 0.9) + i * 0.37;
      const life = k - Math.floor(k);
      const n = Math.floor(k) * 7.13 + i;
      const a = n * 2.39996;
      const rr = R * Math.sqrt(0.12 + 0.88 * ((n * 0.7548) % 1));
      const s = (0.012 + a0 * 0.03) * Math.sin(Math.min(1, life * 1.15) * Math.PI);
      this.bubbleM.makeScale(s, s * 0.8, s).setPosition(Math.cos(a) * rr, 0, Math.sin(a) * rr);
      b.setMatrixAt(i, this.bubbleM);
    }
    b.instanceMatrix.needsUpdate = true;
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
      this.surfaces.setEnvironment(null);
      this.envTarget?.dispose();
      this.envTarget = null;
      this.reflectionDirty = true;
    }
    this.watchLoad(dt);
    // カメラ（2D と同じ揺れ）
    this.camera.position.copy(g2t(CAMERA.x + this.cam2d.shakeX, CAMERA.y + this.cam2d.shakeY, CAMERA.z));
    this.camera.rotation.set(-CAMERA.tilt, 0, 0);
    if (this.cam2d.w !== this.w || this.cam2d.h !== this.h) this.updateCamera();

    // 炎・油・水面
    this.fire?.update(this.time, this.cam2d.focal * this.renderer.getPixelRatio());
    if (this.fireBase > 0) this.fireLight.intensity = this.fireBase * (1 + Math.sin(this.time * 13) * 0.12 + Math.sin(this.time * 29) * 0.07 + Math.sin(this.time * 5.3) * 0.08);
    if (this.oil?.normalMap) this.oil.normalMap.offset.set(Math.sin(this.time * 0.5) * 0.06, this.time * 0.05);
    this.updateBubbles();
    if (this.water) this.water.material.uniforms.uTime.value = this.time;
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
    if (this.reflectionDirty) this.captureStage();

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
    this.updateBallBlobs(vm);
    for (const [b, m] of this.ballMeshes) {
      if (!seen.has(b)) {
        this.ballGroup.remove(m);
        (m.material as THREE.Material).dispose();
        this.ballMeshes.delete(b);
      }
    }
  }

  /** 影を描かない設定（low・負荷を下げたとき）でも、紙くずの真下に影を置いて距離感を残す */
  private updateBallBlobs(vm: TossViewModel): void {
    const on = !this.sun.castShadow;
    const balls = vm.sim.balls;
    while (on && this.ballBlobs.length < balls.length) {
      const g = new THREE.PlaneGeometry(2.6, 2.6);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: contactTexture(), color: 0x000000, transparent: true, depthWrite: false }));
      m.renderOrder = 2;
      this.ballGroup.add(m);
      this.ballBlobs.push(m);
    }
    this.ballBlobs.forEach((m, i) => {
      const b = balls[i];
      m.visible = on && Boolean(b) && b.status === 'flying' && b.y < 6;
      if (!m.visible) return;
      const k = 1 / (1 + b.y * 0.35);
      g2t(b.x, 0.03, b.z, m.position);
      m.scale.setScalar(b.radius * (0.7 + k * 0.4));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.5 * k * b.fade;
    });
  }
}
