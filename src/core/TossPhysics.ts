/**
 * CHAOS TOSS 演算コア（純粋 TypeScript・DOM / Three.js 非依存）
 *
 * プロトタイプ（prototype/PAPER_TOSS_CHAOS_Prototype.html）の sampleSpatialPacket() / stepPhysics() /
 * pointerup の初速計算を移植し、次の点を変えている（仕様書 §4）：
 *  - 固定 dt = 1/60、Math.random() 不使用（決定論。リプレイの前提）
 *  - 扇風機を本当の風の発生源にする（プロトタイプでは飾り）
 *  - 初速は 960×540 の論理座標で計算（端末の画面サイズに依存しない）
 *  - 1投の最大飛行時間で必ず終わる
 *  - 描画・音のための出来事（TossEvent）を外へ通知する
 */
import { SCORE, TOSS } from './TossConstants';
import type { AnimalTemplate, EnchantId, PaperMaterial } from '../data/PaperCatalog';
import type { ObstacleDef, StageDef, TargetKind } from '../data/StageData';
import { ROOM, stageColliders, type Collider } from './StageGeometry';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type BallStatus = 'ready' | 'flying' | 'burned' | 'fried' | 'floating' | 'stopped' | 'failed' | 'abducted' | 'vacuumed' | 'binned';

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 見た目の回転角（2D 表示用）と、その速さ */
  rot: number;
  vrot: number;
  /** 角速度ベクトル ω（rad/s）。空気（マグヌス・回転抵抗）と接触の摩擦に効く */
  wx: number;
  wy: number;
  wz: number;
  radius: number;
  status: BallStatus;
  settleTimer: number;
  maxCurve: number;
  bounces: number;
  smashedCat: boolean;
  waterSkips: number;
  splitDone: boolean;
  /** 燃える・沈む・流れる演出用（1→0） */
  fade: number;
  /** 分身で生まれた紙くずか */
  isClone: boolean;
  /** 前のフレームで面（床・クッション・ベッド）の上に乗っていたか。乗っている間は風をあまり受けない */
  onSurface: boolean;
}

export interface ObstacleState {
  readonly def: ObstacleDef;
  x: number;
  y: number;
  z: number;
  vx: number;
  cooldown: number;
  swatAnim: number;
}

export interface Loadout {
  readonly paper: PaperMaterial;
  readonly animal: AnimalTemplate;
  /** 丸め具合（締まり）0（平らな紙）〜1（かたい玉）。CrumpleShape.t */
  readonly crumple: number;
  /** 偏り −1〜+1（CrumpleShape.l）。省略時 0 */
  readonly lop?: number;
  /** 平たさ 0〜1（CrumpleShape.f）。省略時 0 */
  readonly flat?: number;
  readonly enchant: EnchantId | null;
  /** 凪の札：この1投は風（扇風機を含む）が止まる */
  readonly calm?: boolean;
}

/** 投げ入力（960×540 の論理ピクセルでのドラッグ量。画面の下向きが +dy） */
export interface ThrowInput {
  readonly dx: number;
  readonly dy: number;
}

export type TossEventKind =
  | 'throw'
  | 'bounceFloor'
  | 'bounceSoft'
  | 'bounceWall'
  | 'bin'
  | 'burn'
  | 'fry'
  | 'float'
  | 'stop'
  | 'fireproofBounce'
  | 'rimHit'
  | 'oilSkip'
  | 'waterSkip'
  | 'catSwat'
  | 'catSmash'
  | 'vacuum'
  | 'abduct'
  | 'split'
  | 'outOfBounds'
  | 'timeout';

export interface TossEvent {
  readonly kind: TossEventKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly intensity: number;
}

export interface ScoreBadge {
  readonly icon: string;
  readonly points: number;
}

export interface TossOutcome {
  readonly success: boolean;
  readonly targetKind: TargetKind;
  /** 止める系のベッドで中心に止めたか */
  readonly bullseye: boolean;
  readonly score: number;
  readonly badges: ReadonlyArray<ScoreBadge>;
  readonly frames: number;
}

export interface FlowSample {
  flowX: number;
  flowY: number;
  flowZ: number;
  heat: number;
  vortex: number;
}

export class TossSim {
  public time = 0;
  public frame = 0;
  public windX = 0;
  public readonly obstacles: ObstacleState[];
  public balls: BallState[] = [];
  public events: TossEvent[] = [];
  public phase: 'ready' | 'flying' | 'resolved' = 'ready';
  public outcome: TossOutcome | null = null;
  private flightFrames = 0;
  /** 当たり判定のある物（置き物・ターゲット本体・段ボール板） */
  public readonly colliders: ReadonlyArray<Collider>;
  private readonly sample: FlowSample = { flowX: 0, flowY: 0, flowZ: 0, heat: 0, vortex: 0 };

  public constructor(
    public readonly stage: StageDef,
    public readonly loadout: Loadout,
    /** 何投目か（1〜3）。1投目ボーナス用 */
    public readonly throwIndex: number,
    /** 前の投げから続く時間（風の位相を投げごとに変えるため） */
    startTime = 0
  ) {
    this.time = startTime;
    this.colliders = stageColliders(stage);
    this.obstacles = stage.obstacles.map((o) => ({
      def: o,
      x: o.x,
      y: o.y,
      z: o.z,
      vx: 'vx' in o ? o.vx : 0,
      cooldown: 0,
      swatAnim: 0
    }));
    this.balls = [this.createReadyBall()];
    this.updateWind();
  }

  // ---------------------------------------------------------------------------
  // 紙くずの物理パラメータ（紙質 × 丸め × 動物 × 効果）
  // ---------------------------------------------------------------------------
  public get heavyMul(): number {
    return this.loadout.enchant === 'heavy' ? 2.0 : 1.0;
  }

  public get mass(): number {
    return this.loadout.paper.mass * (0.68 + this.loadout.crumple * 0.65) * this.heavyMul;
  }

  /** 空間結合定数 α（密度比） */
  public get alpha(): number {
    return ((this.loadout.paper.airAlpha * (1.42 - this.loadout.crumple * 0.72)) * (1 + TOSS.SHAPE.FLAT_ALPHA * (this.loadout.flat ?? 0))) / this.heavyMul;
  }

  public get bounceCoeff(): number {
    return Math.min(0.85, this.loadout.paper.bounce * this.loadout.animal.bounceMul * (0.68 + this.loadout.crumple * 0.45));
  }

  public get ballRadius(): number {
    return 0.34 - this.loadout.crumple * 0.13;
  }

  private createReadyBall(): BallState {
    return {
      x: TOSS.START.x,
      y: TOSS.START.y,
      z: TOSS.START.z,
      vx: 0,
      vy: 0,
      vz: 0,
      rot: 0,
      vrot: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      radius: this.ballRadius,
      status: 'ready',
      settleTimer: 0,
      maxCurve: 0,
      bounces: 0,
      smashedCat: false,
      waterSkips: 0,
      splitDone: false,
      fade: 1,
      isClone: false,
      onSurface: false
    };
  }

  // ---------------------------------------------------------------------------
  // 投げる
  // ---------------------------------------------------------------------------
  /**
   * 上へ弾く（dy<0）と、下へ引いて離す（dy>0、自動で反転）の両方を受け付ける。
   * 短すぎるドラッグは false を返して投げない。
   */
  public throwBall(input: ThrowInput): boolean {
    if (this.phase !== 'ready') return false;
    const dist = Math.hypot(input.dx, input.dy);
    if (dist < TOSS.MIN_DRAG_PX) return false;
    const h = TOSS.LOGICAL_H;
    const isFlickUp = input.dy < 0;
    const aimX = isFlickUp ? input.dx : -input.dx;
    const aimUp = Math.abs(input.dy);
    const normPower = TossSim.powerOf(input);
    const b = this.balls[0];
    const speedBoost = 0.85 + Math.min(0.45, normPower * 0.55);
    b.status = 'flying';
    const T = TOSS.THROW;
    b.vx = (aimX / Math.max(120, h * 0.42)) * T.VX_K;
    b.vy = T.VY_BASE + (aimUp / Math.max(120, h * 0.38)) * T.VY_K * speedBoost;
    b.vz = T.VZ_BASE + normPower * T.VZ_K;
    // 回転：手首で弾くとバックスピン（上が手前へ回る＝ωx<0）、横に狙うと横回転、偏った玉は自然に横回転がつく
    const SP = TOSS.SPIN;
    const side = Math.max(-1, Math.min(1, aimX / Math.max(120, h * 0.42)));
    b.wx = -(SP.BACK_BASE + SP.BACK_K * Math.min(1, normPower));
    b.wy = -side * SP.SIDE_K + (this.loadout.lop ?? 0) * SP.LOP_SIDE;
    b.wz = 0;
    b.vrot = (aimX >= 0 ? 1 : -1) * (5 + normPower * 10);
    if (this.loadout.paper.mass > 1.8) {
      b.vy *= 0.94;
      b.vz *= 1.08;
    }
    this.phase = 'flying';
    this.emit('throw', b, normPower);
    return true;
  }

  /** 強さサークル表示用 0.28〜1.18 */
  public static powerOf(input: ThrowInput): number {
    const dist = Math.hypot(input.dx, input.dy);
    return Math.max(0.28, Math.min(1.18, dist / (TOSS.LOGICAL_H * 0.34)));
  }

  // ---------------------------------------------------------------------------
  // 空間パケット場（風・上昇気流・渦・UFO光線）
  // ---------------------------------------------------------------------------
  private updateWind(): void {
    const w = this.stage.wind;
    this.windX = this.loadout.calm ? 0 : w.baseX + Math.sin(this.time * w.freq) * w.gustAmp;
  }

  /** 扇風機の風の当たり具合 0..1（本体の正面ほど強い） */
  public fanFactor(x: number, y: number, z: number): number {
    const fan = TOSS.FAN;
    const fx = this.stage.wind.fanSide * fan.x;
    const dz = z - fan.z;
    const dy = y - fan.y;
    const along = Math.max(0, 1 - Math.abs(x - fx) / fan.reachX);
    return Math.exp(-(dz * dz) / (2 * fan.sigmaZ * fan.sigmaZ)) * Math.exp(-(dy * dy) / (2 * fan.sigmaY * fan.sigmaY)) * along;
  }

  public sampleField(x: number, y: number, z: number, out: FlowSample = this.sample): FlowSample {
    const tgt = this.stage.target;
    const fan = TOSS.FAN;
    out.flowX = this.windX * (fan.ambientRatio + fan.coreRatio * this.fanFactor(x, y, z));
    out.flowY = 0;
    out.flowZ = 0;
    out.heat = 0;
    out.vortex = 0;

    if (tgt.kind === 'flame') {
      const d = Math.hypot(x - tgt.x, z - tgt.z);
      if (d < tgt.r * 1.45) {
        const f = Math.max(0, 1 - d / (tgt.r * 1.45));
        out.heat = f;
        out.flowY += tgt.updraft * f * (y < 4.5 ? 1.0 : 0.4);
        out.vortex += f * 2.2;
      }
    } else if (tgt.kind === 'pan') {
      const d = Math.hypot(x - tgt.x, z - tgt.z);
      if (d < tgt.rimR * 1.25 && y < 2.5) {
        const f = Math.max(0, 1 - d / (tgt.rimR * 1.25));
        out.heat = f * 0.7;
        out.flowY += 2.2 * f;
      }
    } else if (tgt.kind === 'river') {
      if (Math.abs(z - tgt.z) < tgt.halfDepth && y < 0.7) out.flowX += tgt.flowX * 0.65;
    }

    for (const o of this.obstacles) {
      if (o.def.kind !== 'ufo') continue;
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < o.def.beamR && y < o.y) {
        const f = 1 - d / o.def.beamR;
        out.flowY += 13.5 * f;
        out.flowX += (o.x - x) * 3.8 * f;
        out.flowZ += (o.z - z) * 3.8 * f;
        out.vortex += 4.0 * f;
      }
    }

    if (this.loadout.enchant === 'passion') {
      out.flowY += 2.8;
      out.heat = Math.max(out.heat, 0.8);
    } else if (this.loadout.enchant === 'cursed') {
      out.vortex += 3.0;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 1 フレーム進める
  // ---------------------------------------------------------------------------
  public step(): void {
    const dt = TOSS.DT;
    this.events = [];
    this.time += dt;
    this.frame++;
    this.updateWind();

    for (const o of this.obstacles) {
      if (o.def.kind === 'roomba' || o.def.kind === 'ufo') {
        o.x += o.vx * dt;
        if (o.x > o.def.rangeX) {
          o.x = o.def.rangeX;
          o.vx = -Math.abs(o.vx);
        }
        if (o.x < -o.def.rangeX) {
          o.x = -o.def.rangeX;
          o.vx = Math.abs(o.vx);
        }
      } else if (o.def.kind === 'cat') {
        if (o.cooldown > 0) o.cooldown = Math.max(0, o.cooldown - dt);
        if (o.swatAnim > 0) o.swatAnim = Math.max(0, o.swatAnim - dt * 3.5);
      }
    }

    // 演出（燃える・流れる）は結果確定後も続ける
    for (const b of this.balls) {
      if (b.status === 'burned' || b.status === 'fried' || b.status === 'floating') {
        b.fade = Math.max(0, b.fade - dt * 1.4);
        if (b.status === 'floating') b.x += (this.stage.target.kind === 'river' ? this.stage.target.flowX : 2.5) * dt;
      } else if (b.status === 'abducted') {
        b.y += 4.5 * dt;
        b.fade = Math.max(0, b.fade - dt * 0.8);
      } else if (b.status === 'binned') {
        // ゴミ箱の底まで落ちて残る
        const tg = this.stage.target;
        const floorY = (tg.kind === 'bin' ? tg.y : 0) + b.radius;
        if (b.y > floorY) {
          b.vy -= TOSS.GRAVITY * dt;
          b.y = Math.max(floorY, b.y + b.vy * dt);
        }
      } else if (b.status === 'vacuumed') {
        b.fade = Math.max(0, b.fade - dt * 3);
      }
    }

    if (this.phase !== 'flying') return;
    this.flightFrames++;

    let active = 0;
    let winner: { ball: BallState; badges: ScoreBadge[]; bullseye: boolean } | null = null;
    const count = this.balls.length;
    for (let i = 0; i < count; i++) {
      const b = this.balls[i];
      if (b.status !== 'flying') continue;
      active++;
      const won = this.stepBall(b, dt);
      if (won && !winner) winner = { ball: b, ...won };
    }

    if (winner) {
      this.resolve(true, winner.ball, winner.badges, winner.bullseye);
      return;
    }
    if (active === 0 || this.balls.every((b) => b.status !== 'flying')) {
      this.resolve(false, null, [], false);
      return;
    }
    if (this.flightFrames * dt >= TOSS.MAX_FLIGHT_SEC) {
      for (const b of this.balls) {
        if (b.status === 'flying') {
          b.status = 'failed';
          this.emit('timeout', b, 0);
        }
      }
      this.resolve(false, null, [], false);
    }
  }

  /** 1 個の紙くずを進める。成功したらバッジを返す */
  private stepBall(b: BallState, dt: number): { badges: ScoreBadge[]; bullseye: boolean } | null {
    const lo = this.loadout;
    const mat = lo.paper;
    const animal = lo.animal;

    // 分身（コピー＆ペースト）：途中で 3 つに分かれる
    if (lo.enchant === 'clone' && !b.splitDone && b.z > 4.2) {
      b.splitDone = true;
      for (const dvx of [-1.35, 1.35]) {
        this.balls.push({ ...b, vx: b.vx + dvx, vy: b.vy + 0.35, splitDone: true, isClone: true });
      }
      this.emit('split', b, 0.5);
    }

    const alpha = this.alpha;
    const bounce = this.bounceCoeff;
    const pkt = this.sampleField(b.x, b.y, b.z);
    const relVx = pkt.flowX - b.vx;
    const relVy = pkt.flowY * mat.thermalBoost - b.vy;
    const relVz = pkt.flowZ - b.vz;
    // 回転と空気：丸まっているほど回転が空気に効く（平たい紙は下のひらひらで表す）
    const SP = TOSS.SPIN;
    const spinEff = lo.crumple;
    const relSpeed = Math.hypot(relVx, relVy, relVz);
    const wMag = Math.hypot(b.wx, b.wy, b.wz);
    const spinRatio = relSpeed > 1e-6 ? Math.min(1.5, (b.radius * wMag) / relSpeed) : 0;
    const drag = TOSS.DRAG_K * alpha * (1 + SP.SPIN_DRAG_K * spinRatio * spinEff);
    // マグヌス力：ω × (紙くずの空気に対する速度) = ω × (−rel)
    const mk = SP.MAGNUS_K * alpha * b.radius * spinEff;
    const magX = mk * (b.wy * -relVz - b.wz * -relVy);
    const magY = mk * (b.wz * -relVx - b.wx * -relVz);
    const magZ = mk * (b.wx * -relVy - b.wy * -relVx);
    // 面に乗っている紙くずは接地摩擦で風に流されにくい（プロトタイプでは風で座布団から吹き飛ばされ、止める系がほぼ不可能だった）
    const surfaceMul = b.onSurface ? 0.1 : 1;
    b.onSurface = false;
    // 形：片寄った玉は前へ進むほど寄った側へ曲がる／平たい紙はひらひら左右に揺れる
    const lop = lo.lop ?? 0;
    const flat = lo.flat ?? 0;
    const airborne = surfaceMul === 1 && b.y > b.radius + 0.05;
    const shapeAx = !airborne
      ? 0
      : lop * TOSS.SHAPE.LOP_K * Math.max(0, b.vz) + flat * TOSS.SHAPE.FLUTTER_K * Math.sin(this.time * TOSS.SHAPE.FLUTTER_FREQ + this.throwIndex * 1.7);
    const air = airborne ? 1 : 0;
    const ax = relVx * drag * surfaceMul + shapeAx + magX * air;
    const ay = -TOSS.GRAVITY + relVy * drag + animal.glideLift * Math.max(0, b.vz) * (1.2 - lo.crumple * 0.6) + magY * air;
    const az = relVz * drag * TOSS.DRAG_Z_MUL * surfaceMul + magZ * air;
    // 空気で回転が少しずつ弱まる
    if (airborne) {
      const k = Math.exp(-SP.AIR_DECAY * alpha * dt);
      b.wx *= k;
      b.wy *= k;
      b.wz *= k;
    }
    b.maxCurve = Math.max(b.maxCurve, Math.abs(pkt.flowX * alpha));
    /** 動く前の高さ（ターゲットの上面に「上から」乗ったかどうかの判定用。横から潜り込んだら側面に当たる） */
    const prevY = b.y;
    const grip = mat.grip ?? 1;
    b.vx += ax * dt;
    b.vy += ay * dt;
    b.vz += az * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    // 見た目の回転は角速度の大きさに合わせる（向きは横回転・バックスピンの符号）
    if (wMag > 0.01) b.vrot = (b.wy - b.wx * 0.35 >= 0 ? 1 : -1) * wMag;
    b.rot += (b.vrot + pkt.vortex * 2.5) * dt;

    // ----- お邪魔キャラ -----
    const stealth = lo.enchant === 'stealth';
    const calmsCat = mat.catCalm || lo.enchant === 'cursed';
    const smashesCat = mat.smashCat || lo.enchant === 'heavy';
    for (const o of this.obstacles) {
      if (stealth) break;
      if (o.def.kind === 'cat') {
        if (calmsCat || o.cooldown > 0) continue;
        const d = Math.hypot(b.x - o.x, b.y - (o.y + 0.85), b.z - o.z);
        if (d < o.def.r + b.radius + 0.38) {
          o.cooldown = TOSS.CAT_COOLDOWN;
          o.swatAnim = 1;
          if (smashesCat) {
            b.smashedCat = true;
            this.emit('catSmash', b, 1);
          } else {
            b.vx = (b.x >= o.x ? 1 : -1) * 6.8;
            b.vy = 2.8;
            b.vz *= -0.35;
            b.vrot = 16;
            b.wy = (b.x >= o.x ? 1 : -1) * 16;
            b.wx = 6;
            this.emit('catSwat', b, 1);
          }
        }
      } else if (o.def.kind === 'roomba') {
        const d = Math.hypot(b.x - o.x, b.z - o.z);
        if (d < o.def.r + b.radius && b.y < 0.72) {
          b.status = 'vacuumed';
          this.emit('vacuum', b, 1);
          return null;
        }
      } else if (o.def.kind === 'ufo') {
        const d = Math.hypot(b.x - o.x, b.z - o.z);
        if (d < o.def.beamR * 0.78 && b.y > o.y - 1.35 && b.y < o.y + 0.6) {
          b.status = 'abducted';
          this.emit('abduct', b, 1);
          return null;
        }
      }
    }

    // ----- ターゲット -----
    const tgt = this.stage.target;
    if (tgt.kind === 'flame') {
      const d = Math.hypot(b.x - tgt.x, b.z - tgt.z);
      if (d < tgt.r * 0.88 && b.y <= 1.15 && b.y >= 0) {
        if (!mat.fireproof) {
          b.status = 'burned';
          this.emit('burn', b, 1);
          return { badges: [{ icon: '🔥', points: SCORE.TARGET_BONUS.flame }], bullseye: false };
        }
        if (b.vy < 5.2) {
          b.vy = 5.2;
          this.emit('fireproofBounce', b, 1);
        }
      }
    } else if (tgt.kind === 'pan') {
      const d = Math.hypot(b.x - tgt.x, b.z - tgt.z);
      if (b.y <= tgt.y + b.radius && b.y >= tgt.y - 0.4 && prevY >= tgt.y - 0.05 && d < tgt.rimR) {
        if (d <= tgt.r * 0.92) {
          const horiz = Math.hypot(b.vx, b.vz);
          if ((mat.waterproof || animal.skipMul > 1.3) && horiz > 6.2 && b.bounces === 0) {
            b.y = tgt.y + b.radius + 0.02;
            b.vy = Math.abs(b.vy) * 0.55 + 1.8;
            b.bounces++;
            this.emit('oilSkip', b, 1);
          } else {
            b.status = 'fried';
            this.emit('fry', b, 1);
            const badges: ScoreBadge[] = [{ icon: '🍳', points: SCORE.TARGET_BONUS.pan }];
            if (b.smashedCat) badges.push({ icon: '🐾', points: SCORE.CAT_SMASH });
            return { badges, bullseye: false };
          }
        } else {
          b.y = tgt.y + b.radius;
          b.vy = Math.abs(b.vy) * 0.5 + 1.5;
          b.vx += (b.x - tgt.x) * 2.5;
          b.bounces++;
          this.emit('rimHit', b, 1);
        }
      }
    } else if (tgt.kind === 'river') {
      if (Math.abs(b.z - tgt.z) <= tgt.halfDepth && b.y <= b.radius) {
        const horiz = Math.hypot(b.vx, b.vz);
        if ((mat.waterproof || animal.skipMul > 1.3) && horiz > 5.5 && b.waterSkips < 2) {
          b.y = b.radius + 0.02;
          b.vy = Math.abs(b.vy) * 0.52 + 1.4;
          b.bounces++;
          b.waterSkips++;
          this.emit('waterSkip', b, 1);
        } else {
          b.y = 0.08;
          b.status = 'floating';
          this.emit('float', b, 1);
          const badges: ScoreBadge[] = [{ icon: '🌊', points: SCORE.TARGET_BONUS.river }];
          if (b.waterSkips > 0) badges.push({ icon: '〰', points: SCORE.WATER_SKIP });
          return { badges, bullseye: false };
        }
      }
    } else if (tgt.kind === 'cushion') {
      // 座布団は四角（見た目と同じ一辺 1.76r）。上から乗ったときだけ止める判定、横からは側面に当たる
      const half = tgt.r * 0.88;
      const top = 0.36;
      const onTop = Math.abs(b.x - tgt.x) < half && Math.abs(b.z - tgt.z) < half;
      if (onTop && b.y <= top + b.radius && prevY >= top + b.radius - 0.03) {
        b.y = top + b.radius;
        if (Math.abs(b.vy) > 1.15) {
          const jn = Math.abs(b.vy) * (1 + bounce * 0.78);
          b.vy = Math.abs(b.vy) * bounce * 0.78;
          this.friction(b, 0, 1, 0, jn, TOSS.SPIN.MU.cushion * grip);
          b.vx *= 0.78;
          b.vz *= 0.78;
          b.bounces++;
          this.emit('bounceSoft', b, Math.min(1, Math.abs(b.vy) / 4));
        } else {
          b.vy = 0;
          b.onSurface = true;
          this.rollOn(b, TOSS.SPIN.MU.cushion * grip, dt);
          b.vx *= Math.pow(0.06, dt * grip);
          b.vz *= Math.pow(0.06, dt * grip);
          if (Math.hypot(b.vx, b.vz) < 0.32) {
            b.settleTimer += dt;
            if (b.settleTimer >= TOSS.PIN_SETTLE_SEC) {
              b.status = 'stopped';
              this.emit('stop', b, 1);
              const badges: ScoreBadge[] = [{ icon: '◎', points: SCORE.TARGET_BONUS.cushion }];
              if (b.bounces === 0) badges.push({ icon: '🪶', points: SCORE.CUSHION_NO_BOUNCE });
              return { badges, bullseye: false };
            }
          }
        }
      }
    } else if (tgt.kind === 'bed') {
      const inBed = Math.abs(b.x - tgt.x) < tgt.halfW && Math.abs(b.z - tgt.z) < tgt.halfD;
      const top = tgt.y + 0.25;
      if (inBed && b.y <= top + b.radius && prevY >= top + b.radius - 0.03) {
        b.y = top + b.radius;
        if (Math.abs(b.vy) > 1.1) {
          const e = bounce * 0.85 + 0.14;
          const jn = Math.abs(b.vy) * (1 + e);
          b.vy = Math.abs(b.vy) * e;
          this.friction(b, 0, 1, 0, jn, TOSS.SPIN.MU.bed * grip);
          b.vx *= 0.84;
          b.vz *= 0.84;
          b.bounces++;
          this.emit('bounceSoft', b, Math.min(1, Math.abs(b.vy) / 4));
        } else {
          b.vy = 0;
          b.onSurface = true;
          this.rollOn(b, TOSS.SPIN.MU.bed * grip, dt);
          b.vx *= Math.pow(0.08, dt * grip);
          b.vz *= Math.pow(0.08, dt * grip);
          if (Math.hypot(b.vx, b.vz) < 0.35) {
            b.settleTimer += dt;
            if (b.settleTimer >= TOSS.PIN_SETTLE_SEC) {
              const dc = Math.hypot(b.x - tgt.x, b.z - tgt.z);
              const center = dc < tgt.centerR;
              b.status = 'stopped';
              this.emit('stop', b, 1);
              return {
                badges: [{ icon: center ? '◎' : '○', points: center ? SCORE.TARGET_BONUS.bedCenter : SCORE.TARGET_BONUS.bedEdge }],
                bullseye: center
              };
            }
          }
        }
      }
    } else if (tgt.kind === 'bin') {
      // ゴミ箱：口の内側を、縁より下まで落ちたら入った（壁は当たり判定で跳ね返る）
      const d = Math.hypot(b.x - tgt.x, b.z - tgt.z);
      if (d < tgt.r && b.y < tgt.y + Math.max(tgt.h * 0.55, b.radius + 0.05) && b.y > tgt.y - 0.1) {
        b.status = 'binned';
        b.vx = 0;
        b.vz = 0;
        this.emit('bin', b, 1);
        const badges: ScoreBadge[] = [{ icon: tgt.y > 0.05 ? '🏀' : '🗑', points: SCORE.TARGET_BONUS.bin + (tgt.y > 0.05 ? SCORE.HOOP_BONUS : 0) }];
        if (b.smashedCat) badges.push({ icon: '🐾', points: SCORE.CAT_SMASH });
        return { badges, bullseye: false };
      }
    }

    // ----- 置き物・ターゲット本体・部屋の壁 -----
    this.collideSolids(b, bounce, grip, dt);
    if (b.status !== 'flying') return null;

    // ----- 床 -----
    if (b.y <= b.radius) {
      b.y = b.radius;
      if (Math.abs(b.vy) > 1.2) {
        const jn = Math.abs(b.vy) * (1 + bounce);
        b.vy = Math.abs(b.vy) * bounce;
        // 床との摩擦：すべりを止める向きの力積で、速度と回転が同時に変わる（バックスピンは手前へ戻る）
        this.friction(b, 0, 1, 0, jn, TOSS.SPIN.MU.floor * grip);
        b.vx *= 0.9;
        b.vz *= 0.9;
        b.bounces++;
        this.emit('bounceFloor', b, Math.min(1, Math.abs(b.vy) / 4));
      } else {
        b.vy = 0;
        b.onSurface = true;
        this.rollOn(b, TOSS.SPIN.MU.floor * grip, dt);
        b.vx *= Math.pow(0.05, dt * grip);
        b.vz *= Math.pow(0.05, dt * grip);
        if (Math.hypot(b.vx, b.vz) < 0.28) {
          b.settleTimer += dt;
          if (b.settleTimer > TOSS.FLOOR_SETTLE_SEC) b.status = 'failed';
        }
      }
    }

    const B = TOSS.BOUNDS;
    if (b.status === 'flying' && (b.z > B.maxZ || b.z < B.minZ || Math.abs(b.x) > B.maxAbsX || b.y > B.maxY)) {
      b.status = 'failed';
      this.emit('outOfBounds', b, 0);
    }
    return null;
  }

  /**
   * 固い物（置き物・ターゲット本体・段ボール板）と部屋の壁との当たり。
   * 紙くずを球として、いちばん近い面から押し出し、法線方向の速度を跳ね返す。
   * 上面にゆっくり乗ったら床と同じく「止まる」（止まったら失敗）。
   */
  private collideSolids(b: BallState, bounce: number, grip: number, dt: number): void {
    const r = b.radius;
    for (const c of this.colliders) {
      let nx = 0;
      let ny = 0;
      let nz = 0;
      let depth = 0;
      if (c.kind === 'box') {
        if (b.x < c.minX - r || b.x > c.maxX + r || b.y < c.minY - r || b.y > c.maxY + r || b.z < c.minZ - r || b.z > c.maxZ + r) continue;
        const dx = b.x - clamp(b.x, c.minX, c.maxX);
        const dy = b.y - clamp(b.y, c.minY, c.maxY);
        const dz = b.z - clamp(b.z, c.minZ, c.maxZ);
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 1e-9) {
          if (dist >= r) continue;
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
          depth = r - dist;
        } else {
          // 中心がめり込んだ：いちばん浅い面から出す
          const pens = [b.x - c.minX, c.maxX - b.x, b.y - c.minY, c.maxY - b.y, b.z - c.minZ, c.maxZ - b.z];
          let k = 0;
          for (let i = 1; i < 6; i++) if (pens[i] < pens[k]) k = i;
          const sgn = k % 2 === 0 ? -1 : 1;
          if (k < 2) nx = sgn;
          else if (k < 4) ny = sgn;
          else nz = sgn;
          depth = pens[k] + r;
        }
      } else {
        const ex = b.x - c.x;
        const ez = b.z - c.z;
        const d = Math.hypot(ex, ez);
        if (d > c.rOut + r || b.y < c.y0 - r || b.y > c.y1 + r) continue;
        if (c.rIn > 0 && d < c.rIn - r && b.y < c.y1) continue;
        const ux = d > 1e-9 ? ex / d : 1;
        const uz = d > 1e-9 ? ez / d : 0;
        const er = d - clamp(d, c.rIn, c.rOut);
        const ey = b.y - clamp(b.y, c.y0, c.y1);
        const dist = Math.hypot(er, ey);
        if (dist > 1e-9) {
          if (dist >= r) continue;
          nx = (ux * er) / dist;
          nz = (uz * er) / dist;
          ny = ey / dist;
          depth = r - dist;
        } else {
          const out = c.rOut - d;
          const inn = c.rIn > 0 ? d - c.rIn : Infinity;
          const up = c.y1 - b.y;
          const down = b.y - c.y0;
          const m = Math.min(out, inn, up, down);
          if (m === up) ny = 1;
          else if (m === down) ny = -1;
          else if (m === out) {
            nx = ux;
            nz = uz;
          } else {
            nx = -ux;
            nz = -uz;
          }
          depth = m + r;
        }
      }
      b.x += nx * depth;
      b.y += ny * depth;
      b.z += nz * depth;
      this.contact(b, nx, ny, nz, bounce, grip * TOSS.SPIN.MU.solid, dt);
    }

    // 部屋の壁（左右・奥）：すり抜けずに跳ね返る
    if (b.y < ROOM.height) {
      if (b.x > ROOM.halfX - r) {
        b.x = ROOM.halfX - r;
        this.contact(b, -1, 0, 0, bounce, grip * TOSS.SPIN.MU.wall, dt);
      } else if (b.x < -ROOM.halfX + r) {
        b.x = -ROOM.halfX + r;
        this.contact(b, 1, 0, 0, bounce, grip * TOSS.SPIN.MU.wall, dt);
      }
      if (b.z > ROOM.backZ - r) {
        b.z = ROOM.backZ - r;
        this.contact(b, 0, 0, -1, bounce, grip * TOSS.SPIN.MU.wall, dt);
      }
    }
  }

  /** 面に当たったときの速度の変化（n は面から外向きの単位ベクトル） */
  private contact(b: BallState, nx: number, ny: number, nz: number, bounce: number, mu: number, dt: number): void {
    const grip = mu / TOSS.SPIN.MU.solid;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn >= 0) return;
    if (ny > 0.6 && -vn < 1.2) {
      // 上面にそっと乗った：床と同じく止まる
      b.vx -= vn * nx;
      b.vy -= vn * ny;
      b.vz -= vn * nz;
      b.onSurface = true;
      this.rollOn(b, mu, dt, nx, ny, nz);
      const damp = Math.pow(0.05, dt * grip);
      b.vx *= damp;
      b.vz *= damp;
      if (Math.hypot(b.vx, b.vz) < 0.28) {
        b.settleTimer += dt;
        if (b.settleTimer > TOSS.FLOOR_SETTLE_SEC) b.status = 'failed';
      }
      return;
    }
    // 跳ね返り：法線成分は反発係数で反転。接線は摩擦の力積（回転も変わる）＋紙がつぶれる分だけ少し減る
    b.vx -= vn * (1 + bounce) * nx;
    b.vy -= vn * (1 + bounce) * ny;
    b.vz -= vn * (1 + bounce) * nz;
    this.friction(b, nx, ny, nz, -vn * (1 + bounce), mu);
    const vn2 = b.vx * nx + b.vy * ny + b.vz * nz;
    const keep = 0.92;
    b.vx = (b.vx - vn2 * nx) * keep + vn2 * nx;
    b.vy = (b.vy - vn2 * ny) * keep + vn2 * ny;
    b.vz = (b.vz - vn2 * nz) * keep + vn2 * nz;
    if (-vn > 0.8) {
      b.bounces++;
      this.emit(ny > 0.6 ? 'bounceFloor' : 'bounceWall', b, Math.min(1, -vn / 5));
    }
  }

  /**
   * 接触の摩擦（クーロン）。n は面から外向きの単位ベクトル、jn は法線方向の速度変化の大きさ。
   * 接触点（中心から −r·n）のすべり速度を止める向きに力積 J を入れ、|J| ≤ μ·jn。
   * 回転にも同じ力積がかかる：Δω = (r_c × J) / (k·r²)
   */
  private friction(b: BallState, nx: number, ny: number, nz: number, jn: number, mu: number): void {
    const r = b.radius;
    const k = TOSS.SPIN.INERTIA_K;
    // 接触点 r_c = −r·n
    const rcx = -r * nx;
    const rcy = -r * ny;
    const rcz = -r * nz;
    // 接触点の速度 v + ω × r_c
    let cx = b.vx + (b.wy * rcz - b.wz * rcy);
    let cy = b.vy + (b.wz * rcx - b.wx * rcz);
    let cz = b.vz + (b.wx * rcy - b.wy * rcx);
    const cn = cx * nx + cy * ny + cz * nz;
    cx -= cn * nx;
    cy -= cn * ny;
    cz -= cn * nz;
    const slip = Math.hypot(cx, cy, cz);
    if (slip < 1e-6 || mu <= 0 || jn <= 0) return;
    // すべりがちょうど止まる力積（転がりになる）と、摩擦の上限の小さい方
    const jMag = Math.min((slip * k) / (1 + k), mu * jn);
    const jx = (-cx / slip) * jMag;
    const jy = (-cy / slip) * jMag;
    const jz = (-cz / slip) * jMag;
    b.vx += jx;
    b.vy += jy;
    b.vz += jz;
    const inv = 1 / (k * r * r);
    b.wx += (rcy * jz - rcz * jy) * inv;
    b.wy += (rcz * jx - rcx * jz) * inv;
    b.wz += (rcx * jy - rcy * jx) * inv;
  }

  /**
   * 面に乗って転がっている間：重さで押し付けられた分の摩擦（μ·g·dt）で、すべりを止めつつ回転と速度を合わせる。
   * でこぼこの紙玉なので転がり抵抗で回転も弱まる。
   */
  private rollOn(b: BallState, mu: number, dt: number, nx = 0, ny = 1, nz = 0): void {
    this.friction(b, nx, ny, nz, TOSS.GRAVITY * Math.max(0.2, ny) * dt, mu);
    const k = Math.exp(-TOSS.SPIN.ROLL_DECAY * dt);
    b.wx *= k;
    b.wy *= k;
    b.wz *= k;
  }

  private resolve(success: boolean, ball: BallState | null, badges: ScoreBadge[], bullseye: boolean): void {
    this.phase = 'resolved';
    let score = 0;
    const all: ScoreBadge[] = [];
    if (success && ball) {
      all.push({ icon: '✓', points: SCORE.BASE });
      all.push(...badges);
      if (ball.maxCurve > SCORE.WIND_CURVE_THRESHOLD) all.push({ icon: '🌀', points: SCORE.WIND_CURVE });
      if (ball.bounces === 0) all.push({ icon: '⤵', points: SCORE.NO_BOUNCE });
      if (this.throwIndex === 1) all.push({ icon: '①', points: SCORE.FIRST_THROW });
      score = all.reduce((s, b) => s + b.points, 0);
      if (this.loadout.enchant) score = Math.round(score * SCORE.ENCHANT_MUL);
    }
    this.outcome = {
      success,
      targetKind: this.stage.target.kind,
      bullseye,
      score,
      badges: all,
      frames: this.frame
    };
  }

  private emit(kind: TossEventKind, p: Vec3, intensity: number): void {
    this.events.push({ kind, x: p.x, y: p.y, z: p.z, intensity });
  }

  /** テスト・リプレイ用：状態ハッシュ（決定論の確認） */
  public stateHash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      const q = Math.round(v * 1e6) | 0;
      h ^= q;
      h = Math.imul(h, 0x01000193) >>> 0;
    };
    mix(this.time);
    for (const b of this.balls) {
      mix(b.x);
      mix(b.y);
      mix(b.z);
      mix(b.vx);
      mix(b.vy);
      mix(b.vz);
      mix(b.wx);
      mix(b.wy);
      mix(b.wz);
    }
    for (const o of this.obstacles) mix(o.x);
    return h >>> 0;
  }

  /** 投げてから結果が出るまで回す（テスト・リプレイ検証用） */
  public runToEnd(maxFrames = 60 * 10): TossOutcome | null {
    let n = 0;
    while (this.phase === 'flying' && n < maxFrames) {
      this.step();
      n++;
    }
    return this.outcome;
  }
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
