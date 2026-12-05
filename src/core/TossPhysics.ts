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

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type BallStatus = 'ready' | 'flying' | 'burned' | 'fried' | 'floating' | 'stopped' | 'failed' | 'abducted' | 'vacuumed';

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  vrot: number;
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
    this.windX = w.baseX + Math.sin(this.time * w.freq) * w.gustAmp;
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
    const drag = TOSS.DRAG_K * alpha;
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
    const ax = relVx * drag * surfaceMul + shapeAx;
    const ay = -TOSS.GRAVITY + relVy * drag + animal.glideLift * Math.max(0, b.vz) * (1.2 - lo.crumple * 0.6);
    const az = relVz * drag * TOSS.DRAG_Z_MUL * surfaceMul;
    b.maxCurve = Math.max(b.maxCurve, Math.abs(pkt.flowX * alpha));
    b.vx += ax * dt;
    b.vy += ay * dt;
    b.vz += az * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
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
      if (b.y <= tgt.y + b.radius && b.y >= tgt.y - 0.4 && d < tgt.rimR) {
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
      const d = Math.hypot(b.x - tgt.x, b.z - tgt.z);
      const top = 0.36;
      if (d < tgt.r && b.y <= top + b.radius) {
        b.y = top + b.radius;
        if (Math.abs(b.vy) > 1.15) {
          b.vy = Math.abs(b.vy) * bounce * 0.78;
          b.vx *= 0.62;
          b.vz *= 0.62;
          b.bounces++;
          this.emit('bounceSoft', b, Math.min(1, Math.abs(b.vy) / 4));
        } else {
          b.vy = 0;
          b.onSurface = true;
          b.vx *= Math.pow(0.06, dt);
          b.vz *= Math.pow(0.06, dt);
          b.vrot *= Math.pow(0.05, dt);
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
      if (inBed && b.y <= top + b.radius) {
        b.y = top + b.radius;
        if (Math.abs(b.vy) > 1.1) {
          b.vy = Math.abs(b.vy) * (bounce * 0.85 + 0.14);
          b.vx *= 0.68;
          b.vz *= 0.68;
          b.bounces++;
          this.emit('bounceSoft', b, Math.min(1, Math.abs(b.vy) / 4));
        } else {
          b.vy = 0;
          b.onSurface = true;
          b.vx *= Math.pow(0.08, dt);
          b.vz *= Math.pow(0.08, dt);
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
    }

    // ----- 床 -----
    if (b.y <= b.radius) {
      b.y = b.radius;
      if (Math.abs(b.vy) > 1.2) {
        b.vy = Math.abs(b.vy) * bounce;
        b.vx *= 0.74;
        b.vz *= 0.74;
        b.bounces++;
        this.emit('bounceFloor', b, Math.min(1, Math.abs(b.vy) / 4));
      } else {
        b.vy = 0;
        b.onSurface = true;
        b.vx *= Math.pow(0.05, dt);
        b.vz *= Math.pow(0.05, dt);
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
