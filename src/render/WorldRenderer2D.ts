/**
 * Canvas 2D の世界描画（?gfx=2d・軽量版、および Three.js が使えない環境のフォールバック）
 * プロトタイプの描画を移植し、お邪魔キャラ・扇風機・見物人を段ボール立て看板スプライトにした。
 */
import { Camera, type Projected } from './Camera';
import { cardboardSprite, SPRITE_PAD, artSize, type CardboardArtKind } from './CardboardArt';
import { bakeChalkboardBackdrop, createOffscreen } from './fx/TextureKit';
import type { TossViewModel } from '../viewmodel/TossViewModel';
import type { BallState, TossEvent, TossSim } from '../core/TossPhysics';
import { getPaper, getAnimal } from '../data/PaperCatalog';
import type { PropDef, StageDef } from '../data/StageData';
import { THEMES } from '../data/ThemeData';
import { BIN_WALL, BOARD_D, DESK, ROOM, stageProps, standeeSpots } from '../core/StageGeometry';
import { paperTexture, SHEET_HALF_H, SHEET_HALF_W } from './PaperArt';
import { seededRandom } from './fx/SeededNoise';
import { crumpleOutline, ballness } from './CrumpleOutline';

export interface AimState {
  readonly active: boolean;
  /** 論理ピクセルのドラッグ量 */
  readonly dx: number;
  readonly dy: number;
  readonly power: number;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  r: number;
  color: string;
  gravity: number;
}

const PARTICLE_CAP = 360;

/** 構え中の紙くずの画面上のずれ（2D・3D 共通） */
export function aimOffsetPx(aim: AimState, viewH: number): { x: number; y: number } {
  const scale = viewH / 540;
  return {
    x: Math.max(-45, Math.min(45, aim.dx * 0.25 * scale)),
    y: Math.max(-45, Math.min(45, aim.dy * 0.25 * scale))
  };
}

const SERIES_COLORS_GUIDE = '#7FDBFF';

export class WorldRenderer2D {
  public readonly cam = new Camera();
  private backdrop: HTMLCanvasElement | null = null;
  private backdropKey = '';
  private particles: Particle[] = [];
  private trails = new Map<BallState, Array<{ x: number; y: number; z: number }>>();
  private readonly rnd = seededRandom(20261205);
  private readonly p0: Projected = { x: 0, y: 0, scale: 0, depth: 0 };
  private readonly p1: Projected = { x: 0, y: 0, scale: 0, depth: 0 };
  private readonly outline: Array<[number, number]> = [];
  private shake = 0;
  /** 世界（床・ターゲット等）を描くか。Three.js 版では false にしてエフェクトと紙くずの影だけ描く */
  public drawWorld = true;

  public resize(w: number, h: number): void {
    this.cam.resize(w, h);
  }

  public kick(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  // ---------------------------------------------------------------------------
  // パーティクル（演出用。物理とは無関係の乱数）
  // ---------------------------------------------------------------------------
  public spawn(x: number, y: number, z: number, color: string, count: number, speed = 1, up = 0.8, gravity = 2.2): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= PARTICLE_CAP) this.particles.shift();
      const a = this.rnd() * Math.PI * 2;
      const s = (0.6 + this.rnd() * 2.2) * speed;
      const life = 0.45 + this.rnd() * 0.55;
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(a) * s,
        vy: (this.rnd() * 1.6 + up) * speed,
        vz: Math.sin(a) * s,
        life,
        max: life,
        r: 0.05 + this.rnd() * 0.08,
        color,
        gravity
      });
    }
  }

  /** 成功の演出（着せ替え）。表示用の乱数のみ */
  private cheeredSim: TossSim | null = null;
  private cheer(vm: TossViewModel): void {
    const sim = vm.sim;
    if (sim.phase !== 'resolved' || !sim.outcome?.success || this.cheeredSim === sim) return;
    this.cheeredSim = sim;
    const b = sim.balls[0];
    if (!b) return;
    const c = vm.cheer;
    const col = (i: number) => c.colors[i % c.colors.length];
    switch (c.id) {
      case 'confetti':
        for (let i = 0; i < 5; i++) this.spawn(b.x, b.y + 0.4, b.z, col(i), 14, 1.3, 3.2, 1.2);
        break;
      case 'hanamaru':
        // 花丸：紙くずの上に輪を描く
        for (let ring = 0; ring < 2; ring++) {
          for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2;
            const r = 0.9 + ring * 0.35;
            this.pushParticle(b.x + Math.cos(a) * r, b.y + 1.4 + Math.sin(a) * r, b.z, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0, 1.3, col(ring), 0);
          }
        }
        break;
      case 'fireworks':
        for (let k = 0; k < 3; k++) {
          const ox = (k - 1) * 1.6;
          const oy = 2.4 + (k % 2) * 0.8;
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            this.pushParticle(b.x + ox, b.y + oy, b.z, Math.cos(a) * 2.2, Math.sin(a) * 2.2, 0, 1.1, col(k + i), 0.9);
          }
        }
        break;
      case 'stars':
        for (let i = 0; i < 30; i++) {
          const a = this.rnd() * Math.PI * 2;
          this.pushParticle(b.x + Math.cos(a) * 0.5, b.y + 0.2, b.z + Math.sin(a) * 0.5, Math.cos(a) * 0.5, 1.6 + this.rnd() * 1.8, Math.sin(a) * 0.5, 1.4, col(i), -0.2);
        }
        break;
      default:
        break;
    }
  }

  private pushParticle(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: string, gravity: number): void {
    if (this.particles.length >= PARTICLE_CAP) this.particles.shift();
    this.particles.push({ x, y, z, vx, vy, vz, life, max: life, r: 0.07 + this.rnd() * 0.05, color, gravity });
  }

  public onEvents(events: ReadonlyArray<TossEvent>): void {
    for (const e of events) {
      switch (e.kind) {
        case 'burn':
          this.spawn(e.x, e.y + 0.2, e.z, '#E05A47', 22, 1.6, 2.2);
          this.spawn(e.x, e.y + 0.2, e.z, '#F2B705', 14, 1.2, 2.5);
          this.spawn(e.x, e.y + 0.6, e.z, 'rgba(60,60,60,0.8)', 10, 0.6, 2.8, -0.4);
          this.kick(0.5);
          break;
        case 'fry':
          this.spawn(e.x, e.y + 0.15, e.z, '#F2B705', 22, 1.4, 1.6);
          this.spawn(e.x, e.y + 0.15, e.z, '#F4F1EA', 12, 0.9, 1.8);
          this.kick(0.35);
          break;
        case 'float':
        case 'waterSkip':
          this.spawn(e.x, 0.1, e.z, '#4CC9F0', e.kind === 'float' ? 20 : 12, 1.3, 1.4);
          break;
        case 'oilSkip':
          this.spawn(e.x, e.y, e.z, '#F2B705', 10, 1.1, 1.2);
          break;
        case 'fireproofBounce':
          this.spawn(e.x, e.y, e.z, '#F2B705', 8, 1.2, 1.5);
          break;
        case 'catSwat':
        case 'catSmash':
          this.spawn(e.x, e.y, e.z, '#F2B705', 10, 1.4, 1.0);
          this.kick(0.55);
          break;
        case 'vacuum':
          this.spawn(e.x, 0.2, e.z, '#B8C4BE', 12, 1.0, 0.6);
          break;
        case 'abduct':
          this.spawn(e.x, e.y, e.z, '#4CC9F0', 14, 1.2, 1.5);
          break;
        case 'split':
          this.spawn(e.x, e.y, e.z, '#4CC9F0', 10, 1.1, 0.5);
          break;
        case 'bounceSoft':
          this.spawn(e.x, e.y, e.z, '#F4F1EA', 6, 0.6, 0.5);
          break;
        case 'stop':
          this.spawn(e.x, e.y + 0.3, e.z, '#52B788', 14, 0.8, 1.2, 0.8);
          break;
        default:
          break;
      }
    }
  }

  private updateParticles(dt: number, stage: StageDef, t: number): void {
    // 炎・油の泡の常時パーティクル（3D 版は火の粉と泡を 3D 側で描く）
    const tgt = stage.target;
    if (this.drawWorld && this.rnd() < dt * 16) {
      if (tgt.kind === 'flame') {
        const a = this.rnd() * Math.PI * 2;
        const rr = this.rnd() * tgt.r * 0.7;
        this.spawn(tgt.x + Math.cos(a) * rr, 0.1, tgt.z + Math.sin(a) * rr, this.rnd() > 0.4 ? '#F2B705' : '#E05A47', 1, 0.9, 2.2);
      } else if (tgt.kind === 'pan') {
        const a = this.rnd() * Math.PI * 2;
        const rr = this.rnd() * tgt.r * 0.75;
        this.spawn(tgt.x + Math.cos(a) * rr, tgt.y + 0.15, tgt.z + Math.sin(a) * rr, '#F2B705', 1, 0.35, 0.9);
      }
    }
    void t;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= p.gravity * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // 描画
  // ---------------------------------------------------------------------------
  public render(ctx: CanvasRenderingContext2D, vm: TossViewModel, aim: AimState, dt: number, dpr: number): void {
    const { w, h } = this.cam;
    const sim = vm.sim;
    this.shake = Math.max(0, this.shake - dt * 2.8);
    // 画面揺れは演出なので表示用の乱数で良い
    this.cam.shakeX = this.shake > 0 ? (this.rnd() - 0.5) * this.shake * 0.22 : 0;
    this.cam.shakeY = this.shake > 0 ? (this.rnd() - 0.5) * this.shake * 0.22 : 0;
    this.updateParticles(dt, vm.stage, vm.clock);
    this.updateTrails(sim);
    this.cheer(vm);
    this.trailSparks(vm);

    if (this.drawWorld) {
      this.drawBackdrop(ctx, w, h, dpr, vm.stage);
      this.drawThemeProps(ctx, vm.stage, vm.clock);
      this.drawFloor(ctx, vm.stage);
      if (vm.researchMode) this.drawResearch(ctx, sim);
      this.drawTarget(ctx, vm.stage, vm.clock);
      this.drawFan(ctx, vm.stage, sim, vm.clock);
      this.drawSpectators();
      this.drawWindRibbons(ctx, sim, vm.clock, vm.researchMode);
    } else if (vm.researchMode) {
      this.drawResearch(ctx, sim);
    }

    // 奥から手前の順に：お邪魔キャラと紙くずを深さで並べて描く
    const items: Array<{ z: number; draw: () => void }> = [];
    if (this.drawWorld) {
      for (const o of sim.obstacles) items.push({ z: o.z, draw: () => this.drawObstacle(ctx, o, vm.clock) });
      for (const p of stageProps(vm.stage)) items.push({ z: p.z, draw: () => this.drawProp(ctx, p) });
    }
    for (const b of sim.balls) items.push({ z: b.z, draw: () => this.drawBall(ctx, b, vm, aim) });
    items.sort((a, b) => b.z - a.z);
    for (const it of items) it.draw();

    this.drawParticles(ctx);
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, stage: StageDef): void {
    const key = `${w}x${h}@${dpr}:${stage.theme}`;
    if (!this.backdrop || this.backdropKey !== key) {
      this.backdrop = bakeChalkboardBackdrop(w, h, Math.min(dpr, 1.5), 1234 + stage.id, {
        center: '#2a4038',
        base: '#1f3129',
        edge: '#14201b'
      });
      this.backdropKey = key;
    }
    ctx.drawImage(this.backdrop, 0, 0, w, h);
  }

  private line(ctx: CanvasRenderingContext2D, a: [number, number, number], b: [number, number, number]): boolean {
    const p = this.cam.project(a[0], a[1], a[2], this.p0);
    const q = this.cam.project(b[0], b[1], b[2], this.p1);
    if (!p || !q) return false;
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    return true;
  }

  private poly(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<[number, number, number]>): boolean {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = this.cam.project(pts[i][0], pts[i][1], pts[i][2], this.p0);
      if (!p) return false;
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    return true;
  }

  /** 部屋の壁（当たり判定の ROOM と同じ位置）と窓 */
  private drawThemeProps(ctx: CanvasRenderingContext2D, stage: StageDef, t: number): void {
    void t;
    const theme = THEMES[stage.theme];
    const X = ROOM.halfX;
    const Z = ROOM.backZ;
    ctx.save();
    ctx.strokeStyle = 'rgba(244,241,234,0.22)';
    ctx.lineWidth = 1.5;
    // 奥の壁と左右の壁の線
    ctx.beginPath();
    this.line(ctx, [-X, 0, Z], [X, 0, Z]);
    this.line(ctx, [-X, 0, Z], [-X, 6, Z]);
    this.line(ctx, [X, 0, Z], [X, 6, Z]);
    this.line(ctx, [-X, 0, 1.2], [-X, 0, Z]);
    this.line(ctx, [X, 0, 1.2], [X, 0, Z]);
    this.line(ctx, [-X, 1, 2], [-X, 1, Z]);
    this.line(ctx, [X, 1, 2], [X, 1, Z]);
    ctx.stroke();
    if (theme.wall === 'windows' || theme.wall === 'blackboard' || theme.wall === 'fence') {
      const n = theme.wall === 'blackboard' ? 1 : 3;
      for (let i = 0; i < n; i++) {
        const x0 = n === 1 ? -3.5 : -6 + i * 4.4;
        const w = n === 1 ? 7 : 3;
        if (this.poly(ctx, [
          [x0, 2.2, Z],
          [x0 + w, 2.2, Z],
          [x0 + w, 4.8, Z],
          [x0, 4.8, Z]
        ])) {
          ctx.fillStyle = theme.wall === 'blackboard' ? 'rgba(20,40,30,0.35)' : 'rgba(76,201,240,0.05)';
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  /** 置き物（3D 版・当たり判定と同じ寸法） */
  private drawProp(ctx: CanvasRenderingContext2D, p: PropDef): void {
    ctx.save();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(244,241,234,0.7)';
    switch (p.kind) {
      case 'box':
        this.drawBox(ctx, p.x, p.y ?? 0, p.z, p.w, p.h, p.d, p.color);
        break;
      case 'board':
        this.drawBox(ctx, p.x, p.y ?? 0, p.z, p.w, p.h, BOARD_D, p.color);
        break;
      case 'desk': {
        const w = p.w ?? DESK.w;
        const d = p.d ?? DESK.d;
        const h = p.h ?? DESK.h;
        ctx.beginPath();
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.line(ctx, [p.x + sx * (w / 2 - DESK.leg), 0, p.z + sz * (d / 2 - DESK.leg)], [p.x + sx * (w / 2 - DESK.leg), h, p.z + sz * (d / 2 - DESK.leg)]);
        ctx.strokeStyle = 'rgba(184,196,190,0.8)';
        ctx.lineWidth = 2;
        ctx.stroke();
        this.drawBox(ctx, p.x, h - DESK.top, p.z, w, DESK.top, d, p.color ?? DESK.color);
        break;
      }
      case 'pillar': {
        const y0 = p.y ?? 0;
        const b = this.cam.project(p.x, y0, p.z - p.r, this.p0);
        if (!b) break;
        const bx = b.x;
        const by = b.y;
        const rw = p.r * b.scale;
        const tp = this.cam.project(p.x, y0 + p.h, p.z - p.r, this.p1);
        if (!tp) break;
        ctx.beginPath();
        ctx.rect(bx - rw, tp.y, rw * 2, by - tp.y);
        ctx.fillStyle = withAlpha(p.color, 0.45);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(tp.x, tp.y, rw, rw * 0.3, 0, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(p.color, 0.65);
        ctx.fill();
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }

  /** 箱：見える面（上・手前・カメラ側の横）を塗る */
  private drawBox(ctx: CanvasRenderingContext2D, cx: number, y0: number, cz: number, w: number, h: number, d: number, color: string): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const y1 = y0 + h;
    const faces: Array<{ pts: Array<[number, number, number]>; a: number }> = [];
    if (x1 < 0) faces.push({ pts: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], a: 0.32 });
    if (x0 > 0) faces.push({ pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], a: 0.32 });
    if (y1 < 2.15) faces.push({ pts: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], a: 0.6 });
    faces.push({ pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], a: 0.45 });
    for (const f of faces) {
      if (!this.poly(ctx, f.pts)) continue;
      ctx.fillStyle = withAlpha(color, f.a);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawFloor(ctx: CanvasRenderingContext2D, stage: StageDef): void {
    ctx.save();
    const tatami = stage.theme === 'tripRoom';
    for (let gz = 2; gz <= 14; gz += 2) {
      ctx.beginPath();
      this.line(ctx, [-7, 0, gz], [7, 0, gz]);
      ctx.strokeStyle = tatami ? 'rgba(184,196,120,0.16)' : 'rgba(244, 241, 234, 0.11)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    for (let gx = -6; gx <= 6; gx += 2) {
      ctx.beginPath();
      this.line(ctx, [gx, 0, 1.2], [gx, 0, 14.5]);
      ctx.strokeStyle = gx === 0 ? 'rgba(242, 183, 5, 0.16)' : 'rgba(244, 241, 234, 0.09)';
      ctx.lineWidth = gx === 0 ? 1.5 : 1;
      ctx.stroke();
    }
    const hp = this.cam.project(0, 0, 15, this.p0);
    if (hp) {
      ctx.beginPath();
      ctx.moveTo(0, hp.y);
      ctx.lineTo(this.cam.w, hp.y);
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawResearch(ctx: CanvasRenderingContext2D, sim: TossSim): void {
    ctx.save();
    const s = { flowX: 0, flowY: 0, flowZ: 0, heat: 0, vortex: 0 };
    for (let gz = 2.5; gz <= 12; gz += 1.5) {
      for (let gx = -4.2; gx <= 4.2; gx += 1.4) {
        const p = this.cam.project(gx, 1.2, gz, this.p0);
        if (!p) continue;
        sim.sampleField(gx, 1.2, gz, s);
        if (s.heat > 0.08) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(4, 24 * s.heat), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(224, 90, 71, ${s.heat * 0.35})`;
          ctx.fill();
        }
        const q = this.cam.project(gx + s.flowX * 0.18, 1.2 + s.flowY * 0.14, gz, this.p1);
        if (!q) continue;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.strokeStyle = s.flowY > 2 ? '#E05A47' : '#4CC9F0';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(q.x, q.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawTarget(ctx: CanvasRenderingContext2D, stage: StageDef, t: number): void {
    const tgt = stage.target;
    ctx.save();
    if (tgt.kind === 'flame') {
      const c = this.cam.project(tgt.x, 0, tgt.z, this.p0);
      if (c) {
        const rx = Math.max(10, tgt.r * c.scale);
        const ry = Math.max(5, rx * 0.36);
        // 焼却炉のドラム缶
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(224, 90, 71, 0.32)';
        ctx.fill();
        ctx.strokeStyle = '#E05A47';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        const glow = ctx.createRadialGradient(c.x, c.y - rx * 0.6, rx * 0.2, c.x, c.y - rx * 0.6, rx * 2.2);
        glow.addColorStop(0, 'rgba(242,183,5,0.35)');
        glow.addColorStop(1, 'rgba(242,183,5,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(c.x - rx * 2.4, c.y - rx * 3, rx * 4.8, rx * 3.6);
        for (let f = 0; f < 5; f++) {
          const sway = Math.sin(t * 8 + f * 1.4) * rx * 0.22;
          const fh = rx * (1.25 + (f % 2) * 0.55 + Math.sin(t * 11 + f) * 0.16);
          ctx.beginPath();
          ctx.moveTo(c.x - rx * 0.55 + f * rx * 0.26, c.y);
          ctx.quadraticCurveTo(c.x + sway, c.y - fh * 0.6, c.x + sway * 0.6, c.y - fh);
          ctx.quadraticCurveTo(c.x + rx * 0.18, c.y - fh * 0.45, c.x - rx * 0.25 + f * rx * 0.26, c.y);
          ctx.fillStyle = f % 2 === 0 ? 'rgba(224, 90, 71, 0.72)' : 'rgba(242, 183, 5, 0.78)';
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(242, 183, 5, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath();
        ctx.moveTo(c.x - rx * 0.6, c.y - rx * 0.3);
        ctx.lineTo(c.x - rx * 0.75, c.y - rx * 2.1);
        ctx.moveTo(c.x + rx * 0.6, c.y - rx * 0.3);
        ctx.lineTo(c.x + rx * 0.75, c.y - rx * 2.1);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (tgt.kind === 'cushion') {
      const c = this.cam.project(tgt.x, 0.18, tgt.z, this.p0);
      if (c) {
        const rx = Math.max(12, tgt.r * c.scale);
        const ry = Math.max(6, rx * 0.42);
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + ry * 0.55, rx * 1.05, ry * 0.9, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.fill();
        // 座布団（四角い）
        const k = 0.88;
        if (this.poly(ctx, [
          [tgt.x - tgt.r * k, 0.36, tgt.z - tgt.r * k],
          [tgt.x + tgt.r * k, 0.36, tgt.z - tgt.r * k],
          [tgt.x + tgt.r * k, 0.36, tgt.z + tgt.r * k],
          [tgt.x - tgt.r * k, 0.36, tgt.z + tgt.r * k]
        ])) {
          ctx.fillStyle = 'rgba(200, 90, 120, 0.55)';
          ctx.fill();
          ctx.strokeStyle = '#F4F1EA';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        const cc = this.cam.project(tgt.x, 0.37, tgt.z, this.p1);
        if (cc) {
          ctx.beginPath();
          ctx.ellipse(cc.x, cc.y, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2);
          ctx.strokeStyle = '#F2B705';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    } else if (tgt.kind === 'pan') {
      const c = this.cam.project(tgt.x, tgt.y, tgt.z, this.p0);
      if (c) {
        const rx = Math.max(12, tgt.rimR * c.scale);
        const ry = Math.max(6, rx * 0.38);
        const orx = Math.max(8, tgt.r * c.scale);
        const ory = Math.max(4, orx * 0.38);
        // コンロ
        if (this.poly(ctx, [
          [tgt.x - 2.6, 0, tgt.z - 1.6],
          [tgt.x + 2.6, 0, tgt.z - 1.6],
          [tgt.x + 2.6, tgt.y - 0.02, tgt.z - 1.6],
          [tgt.x - 2.6, tgt.y - 0.02, tgt.z - 1.6]
        ])) {
          ctx.fillStyle = 'rgba(184,196,190,0.25)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(244,241,234,0.5)';
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + ry * 0.72, rx * 0.92, ry * 0.7, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(76, 140, 240, 0.8)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = t * 20;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(c.x + rx * 0.85, c.y);
        ctx.lineTo(c.x + rx * 1.9, c.y - ry * 0.35);
        ctx.strokeStyle = '#B8C4BE';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#2F453C';
        ctx.fill();
        ctx.strokeStyle = '#F4F1EA';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, orx, ory, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(242, 183, 5, 0.55)';
        ctx.fill();
        ctx.strokeStyle = '#F2B705';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        // 泡
        for (let i = 0; i < 6; i++) {
          const a = i * 1.7 + t * 0.6;
          const k = (t * 1.5 + i * 0.37) % 1;
          ctx.beginPath();
          ctx.arc(c.x + Math.cos(a) * orx * 0.6, c.y + Math.sin(a) * ory * 0.6, 1.5 + k * 3, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(244,241,234,${0.6 * (1 - k)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    } else if (tgt.kind === 'river') {
      if (this.poly(ctx, [
        [-9, 0, tgt.z - tgt.halfDepth],
        [9, 0, tgt.z - tgt.halfDepth],
        [9, 0, tgt.z + tgt.halfDepth],
        [-9, 0, tgt.z + tgt.halfDepth]
      ])) {
        ctx.fillStyle = 'rgba(76, 201, 240, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#4CC9F0';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.45)';
      ctx.lineWidth = 1.6;
      for (let r = 0; r < 9; r++) {
        const wx = (((t * tgt.flowX + r * 2.4) % 14) + 14) % 14 - 7;
        const wz = tgt.z + ((r % 3) - 1) * 0.85;
        ctx.beginPath();
        this.line(ctx, [wx, 0.02, wz], [wx + 0.75, 0.02, wz]);
        ctx.stroke();
      }
    } else if (tgt.kind === 'bed') {
      // 布団（敷布団＋掛け布団）
      if (this.poly(ctx, [
        [tgt.x - tgt.halfW, tgt.y + 0.25, tgt.z - tgt.halfD],
        [tgt.x + tgt.halfW, tgt.y + 0.25, tgt.z - tgt.halfD],
        [tgt.x + tgt.halfW, tgt.y + 0.25, tgt.z + tgt.halfD],
        [tgt.x - tgt.halfW, tgt.y + 0.25, tgt.z + tgt.halfD]
      ])) {
        ctx.fillStyle = 'rgba(244, 241, 234, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#F4F1EA';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      if (this.poly(ctx, [
        [tgt.x - tgt.halfW * 0.92, tgt.y + 0.27, tgt.z - tgt.halfD * 0.2],
        [tgt.x + tgt.halfW * 0.92, tgt.y + 0.27, tgt.z - tgt.halfD * 0.2],
        [tgt.x + tgt.halfW * 0.92, tgt.y + 0.27, tgt.z + tgt.halfD * 0.95],
        [tgt.x - tgt.halfW * 0.92, tgt.y + 0.27, tgt.z + tgt.halfD * 0.95]
      ])) {
        ctx.fillStyle = 'rgba(76, 140, 200, 0.35)';
        ctx.fill();
      }
      const bc = this.cam.project(tgt.x, tgt.y + 0.28, tgt.z, this.p0);
      if (bc) {
        const br = Math.max(8, tgt.centerR * bc.scale);
        ctx.beginPath();
        ctx.ellipse(bc.x, bc.y, br, br * 0.42, 0, 0, Math.PI * 2);
        ctx.strokeStyle = '#F2B705';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 枕
      const pl = this.cam.project(tgt.x, tgt.y + 0.4, tgt.z + tgt.halfD * 0.9, this.p1);
      if (pl) {
        ctx.beginPath();
        ctx.ellipse(pl.x, pl.y, 0.7 * pl.scale, 0.18 * pl.scale, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244,241,234,0.75)';
        ctx.fill();
      }
    } else if (tgt.kind === 'bin') {
      const R = tgt.r + BIN_WALL;
      const top = this.cam.project(tgt.x, tgt.y + tgt.h, tgt.z, this.p0);
      const bot = this.cam.project(tgt.x, tgt.y, tgt.z, this.p1);
      if (top && bot) {
        const rt = R * top.scale;
        const rb = R * bot.scale * (tgt.y > 0.05 ? 0.8 : 0.92);
        if (tgt.y > 0.05) {
          // バスケットゴール：支柱と板
          const pole = this.cam.project(tgt.x, 0, tgt.z + tgt.r + 0.9);
          const brd = this.cam.project(tgt.x, tgt.y + 1.05, tgt.z + tgt.r + 0.3);
          if (pole && brd) {
            ctx.beginPath();
            ctx.moveTo(pole.x, pole.y);
            ctx.lineTo(pole.x, brd.y);
            ctx.strokeStyle = 'rgba(184,196,190,0.8)';
            ctx.lineWidth = 3;
            ctx.stroke();
            const bw = 0.9 * brd.scale;
            ctx.fillStyle = 'rgba(244,241,234,0.3)';
            ctx.fillRect(brd.x - bw, brd.y, bw * 2, 1.3 * brd.scale);
            ctx.strokeStyle = '#F4F1EA';
            ctx.strokeRect(brd.x - bw, brd.y, bw * 2, 1.3 * brd.scale);
          }
        }
        ctx.beginPath();
        ctx.moveTo(top.x - rt, top.y);
        ctx.lineTo(bot.x - rb, bot.y);
        ctx.ellipse(bot.x, bot.y, rb, rb * 0.36, 0, Math.PI, 0, true);
        ctx.lineTo(top.x + rt, top.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(143,184,168,0.35)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(244,241,234,0.7)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(top.x, top.y, rt, rt * 0.36, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(20,30,26,0.55)';
        ctx.fill();
        ctx.strokeStyle = tgt.y > 0.05 ? '#E05A47' : '#F2B705';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawSprite(ctx: CanvasRenderingContext2D, kind: CardboardArtKind, x: number, y: number, z: number, worldH: number, opts?: { rot?: number; flip?: boolean; alpha?: number; anchorY?: number }): Projected | null {
    const p = this.cam.project(x, y, z, this.p0);
    if (!p) return null;
    const spr = cardboardSprite(kind);
    const [aw, ah] = artSize(kind);
    const hPx = worldH * p.scale;
    const s = hPx / ah;
    const dw = spr.width * s;
    const dh = spr.height * s;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (opts?.rot) ctx.rotate(opts.rot);
    if (opts?.flip) ctx.scale(-1, 1);
    ctx.globalAlpha = opts?.alpha ?? 1;
    const anchorY = opts?.anchorY ?? 1;
    // 接地影
    ctx.beginPath();
    ctx.ellipse(0, 0, aw * s * 0.42, aw * s * 0.08, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    if (anchorY === 1) ctx.fill();
    ctx.drawImage(spr, -dw / 2, -(SPRITE_PAD + ah) * s * anchorY - SPRITE_PAD * s * (1 - anchorY), dw, dh);
    ctx.restore();
    return p;
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, o: TossSim['obstacles'][number], t: number): void {
    if (o.def.kind === 'roomba') {
      this.drawSprite(ctx, 'roomba', o.x, 0, o.z, 0.75, { flip: o.vx < 0 });
    } else if (o.def.kind === 'cat') {
      // 段ボールの猫。はたくときは看板ごとグラッと揺れ、前足パーツが伸びる
      const wob = o.swatAnim > 0 ? Math.sin(o.swatAnim * Math.PI * 3) * 0.12 : Math.sin(t * 1.3) * 0.015;
      this.drawSprite(ctx, 'cat', o.x, o.y, o.z, 1.7, { rot: wob });
      if (o.swatAnim > 0) {
        const reach = Math.sin(o.swatAnim * Math.PI);
        const side = o.x > 0 ? -1 : 1;
        this.drawSprite(ctx, 'catPaw', o.x + side * (0.4 + reach * 1.2), o.y + 1.0, o.z - 0.05, 0.45, {
          flip: side < 0,
          rot: -side * 0.3 * reach,
          anchorY: 0.5
        });
      }
    } else if (o.def.kind === 'ufo') {
      const g = this.cam.project(o.x, 0.02, o.z, this.p1);
      const p = this.cam.project(o.x, o.y, o.z, this.p0);
      if (p && g) {
        const beamW = Math.max(18, o.def.beamR * g.scale);
        const top = p.y + 0.3 * p.scale;
        const grad = ctx.createLinearGradient(p.x, top, g.x, g.y);
        grad.addColorStop(0, 'rgba(255, 240, 170, 0.42)');
        grad.addColorStop(1, 'rgba(255, 240, 170, 0.04)');
        ctx.beginPath();
        ctx.moveTo(p.x - 0.12 * p.scale, top);
        ctx.lineTo(p.x + 0.12 * p.scale, top);
        ctx.lineTo(g.x + beamW, g.y);
        ctx.lineTo(g.x - beamW, g.y);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }
      this.drawSprite(ctx, 'ufo', o.x, o.y - 0.4, o.z, 1.2, { rot: Math.sin(t * 2.1) * 0.05, anchorY: 0.55 });
    }
  }

  private drawFan(ctx: CanvasRenderingContext2D, stage: StageDef, sim: TossSim, t: number): void {
    // 扇風機と見物人（段ボール板。当たり判定と同じ位置）
    for (const s of standeeSpots(stage)) {
      const p = this.drawSprite(ctx, s.kind, s.x, 0, s.z, s.h, { flip: s.flip, rot: s.kind === 'fan' ? 0 : Math.sin(t * 0.9 + s.x) * 0.02 });
      if (s.kind !== 'fan' || !p) continue;
      // 回る羽の残像
      const r = 0.55 * p.scale;
      const cy = p.y - 1.42 * p.scale;
      ctx.save();
      ctx.translate(p.x, cy);
      ctx.rotate(t * (5 + Math.abs(sim.windX) * 2.5));
      ctx.strokeStyle = 'rgba(76,201,240,0.35)';
      ctx.lineWidth = Math.max(1, r * 0.1);
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.7, 0, 0.9);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawSpectators(): void {
    // 見物人は drawFan で扇風機と一緒に描く（standeeSpots）
  }

  private drawWindRibbons(ctx: CanvasRenderingContext2D, sim: TossSim, t: number, research: boolean): void {
    ctx.save();
    const n = research ? 14 : 8;
    const s = { flowX: 0, flowY: 0, flowZ: 0, heat: 0, vortex: 0 };
    for (let i = 0; i < n; i++) {
      const z = 2.6 + (i % 7) * 1.4;
      const y = 0.6 + ((i * 0.7) % 2.8);
      const drift = (((t * sim.windX * 1.4 + i * 2.1) % 12) + 12) % 12 - 6;
      sim.sampleField(drift, y, z, s);
      const len = s.flowX * 0.32;
      ctx.beginPath();
      if (!this.line(ctx, [drift, y, z], [drift + len, y + Math.sin(t * 4 + i) * 0.1, z])) continue;
      const strength = Math.min(1, Math.abs(s.flowX) / 3);
      ctx.strokeStyle = research ? 'rgba(76, 201, 240, 0.6)' : `rgba(244, 241, 234, ${0.08 + strength * 0.22})`;
      ctx.lineWidth = research ? 2 : 1.3;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** きらきら・桜・ほうき星の軌跡は飛んでいる間に小さな粒も落とす */
  private sparkTick = 0;
  private trailSparks(vm: TossViewModel): void {
    const look = vm.trail;
    if (look.id !== 'sparkle' && look.id !== 'sakura' && look.id !== 'fire') return;
    this.sparkTick++;
    if (this.sparkTick % 3 !== 0) return;
    for (const b of vm.sim.balls) {
      if (b.status !== 'flying') continue;
      const c = look.colors[this.sparkTick % look.colors.length];
      if (look.id === 'sakura') this.pushParticle(b.x, b.y, b.z, (this.rnd() - 0.5) * 0.6, -0.2, (this.rnd() - 0.5) * 0.6, 1.2, c, 0.3);
      else if (look.id === 'fire') this.pushParticle(b.x, b.y, b.z, (this.rnd() - 0.5) * 0.4, 0.3, -0.5, 0.5, c, -0.4);
      else this.pushParticle(b.x, b.y, b.z, (this.rnd() - 0.5) * 0.8, (this.rnd() - 0.5) * 0.8, 0, 0.6, c, 0);
    }
  }

  private updateTrails(sim: TossSim): void {
    for (const b of sim.balls) {
      let tr = this.trails.get(b);
      if (!tr) {
        tr = [];
        this.trails.set(b, tr);
      }
      if (b.status === 'flying') {
        tr.push({ x: b.x, y: b.y, z: b.z });
        if (tr.length > 28) tr.shift();
      } else if (b.status === 'ready') {
        tr.length = 0;
      } else if (tr.length) {
        tr.shift();
      }
    }
    // 古い紙くずの軌跡を捨てる
    if (this.trails.size > 12) {
      for (const k of this.trails.keys()) if (!sim.balls.includes(k)) this.trails.delete(k);
    }
  }

  private drawBall(ctx: CanvasRenderingContext2D, b: BallState, vm: TossViewModel, aim: AimState): void {
    if (b.fade <= 0.02) return;
    // 影
    const sh = this.cam.project(b.x, 0.02, b.z, this.p1);
    if (sh && b.y > 0 && this.drawWorld) {
      const k = Math.max(0.25, 1 / (1 + b.y * 0.38));
      const r = Math.max(4, b.radius * sh.scale * k);
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.38 * k * b.fade})`;
      ctx.fill();
    }
    // 軌跡
    const tr = this.trails.get(b);
    if (tr && tr.length > 1) {
      ctx.save();
      for (let i = 1; i < tr.length; i++) {
        ctx.beginPath();
        if (!this.line(ctx, [tr[i - 1].x, tr[i - 1].y, tr[i - 1].z], [tr[i].x, tr[i].y, tr[i].z])) continue;
        const k = i / tr.length;
        const look = vm.trail;
        if (look.id === 'chalk') {
          ctx.strokeStyle = `rgba(244, 241, 234, ${k * 0.36})`;
          ctx.lineWidth = Math.max(1, k * 3.5);
        } else {
          ctx.strokeStyle = look.colors[i % look.colors.length];
          ctx.globalAlpha = k * (look.id === 'ink' ? 0.75 : 0.6);
          ctx.lineWidth = Math.max(1, k * (look.id === 'ink' ? 7 : look.id === 'fire' ? 6 : 4.5));
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // 軌道ガイド（道具）：今のねらいで投げたときの道すじを点で描く
    if (b.status === 'ready' && aim.active && vm.guideArmed) {
      const pts = vm.previewPath(aim.dx, aim.dy);
      ctx.save();
      ctx.fillStyle = SERIES_COLORS_GUIDE;
      for (let i = 0; i < pts.length; i++) {
        const q = this.cam.project(pts[i].x, pts[i].y, pts[i].z, this.p1);
        if (!q) continue;
        ctx.globalAlpha = 0.85 * (1 - i / (pts.length + 8));
        ctx.beginPath();
        ctx.arc(q.x, q.y, Math.min(5, Math.max(1.6, 0.05 * q.scale)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    const p = this.cam.project(b.x, b.y, b.z, this.p0);
    if (!p) return;
    let x = p.x;
    let y = p.y;
    const scale = this.cam.h / 540;
    if (b.status === 'ready' && aim.active) {
      const off = aimOffsetPx(aim, this.cam.h);
      x += off.x;
      y += off.y;
      // 強さサークル（方向矢印なし）
      const pulse = Math.max(12, (34 + aim.power * 54) * scale + Math.sin(vm.clock * 12) * 3);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = aim.power > 0.85 ? 'rgba(224, 90, 71, 0.85)' : 'rgba(242, 183, 5, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let k = 1; k <= 5; k++) {
        if (aim.power * 5 / 1.18 < k - 0.5) break;
        ctx.beginPath();
        ctx.arc(x, y, pulse * (k / 6), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(242,183,5,${0.12 + k * 0.05})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }
    const r = Math.max(6, b.radius * p.scale);
    if (this.drawWorld) this.drawBallBody(ctx, b, vm, x, y, r);
    // 投げる前のヒント（上へ動く点：文字なし）
    if (b.status === 'ready' && !aim.active && vm.canAim && vm.shape.n === 0) {
      // まだ平らな紙：トントン（押す）を促す波紋（文字なし）
      const k = (vm.clock * 1.2) % 1;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.3 + k * 0.9), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(242, 183, 5, ${(1 - k) * 0.9})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (b.status === 'ready' && !aim.active && vm.canAim) {
      const k = (vm.clock * 1.4) % 1;
      ctx.beginPath();
      ctx.arc(x, y - r - 12 - k * 44 * scale, Math.max(2, 4.5 * (1 - k * 0.5)), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 183, 5, ${(1 - k) * 0.85})`;
      ctx.fill();
    }
  }

  private drawBallBody(ctx: CanvasRenderingContext2D, b: BallState, vm: TossViewModel, x: number, y: number, r: number): void {
    const lo = vm.sim.loadout;
    const mat = getPaper(lo.paper.id);
    const animal = getAnimal(lo.animal.id);
    const img = vm.customImage && lo.enchant ? vm.customImage : null;
    const shape = { t: lo.crumple, l: lo.lop ?? 0, f: lo.flat ?? 0, n: vm.shape.n };
    const pts = crumpleOutline(shape, this.outline, img ? 'rect' : mat.cut);
    const e = ballness(shape.t);
    // 押した瞬間にきゅっと縮む
    const pulse = b.status === 'ready' ? Math.max(0, 1 - (vm.clock - vm.lastSqueezeAt) * 6) : 0;
    ctx.save();
    ctx.globalAlpha = b.fade * (mat.finish === 'clear' && !img ? 0.8 : 1);
    if (b.status === 'burned') ctx.filter = 'brightness(0.4)';
    ctx.translate(x, y);
    // 平らな紙は手元でほぼ正面を向き、玉になるほど回転が見える
    ctx.rotate(b.rot * (0.3 + e * 0.7) + (b.status === 'ready' ? -0.12 * (1 - e) : 0));
    ctx.scale(1 - pulse * 0.1, 1 - pulse * 0.1);
    const path = new Path2D();
    for (let i = 0; i < pts.length; i++) {
      const vx = pts[i][0] * r;
      const vy = pts[i][1] * r;
      if (i === 0) path.moveTo(vx, vy);
      else path.lineTo(vx, vy);
    }
    path.closePath();
    ctx.save();
    ctx.clip(path);
    if (img) {
      ctx.drawImage(img.canvas, -r * SHEET_HALF_W, -r * SHEET_HALF_H, r * SHEET_HALF_W * 2, r * SHEET_HALF_H * 2);
    } else {
      // 紙ごとの柄（丸めるほど柄は小さく・暗く、しわに隠れる）
      ctx.fillStyle = mat.color;
      ctx.fill(path);
      const k = 1 - e * 0.35;
      ctx.drawImage(paperTexture(mat, animal), -r * SHEET_HALF_W * k, -r * SHEET_HALF_H * k, r * SHEET_HALF_W * 2 * k, r * SHEET_HALF_H * 2 * k);
    }
    if (e > 0) {
      ctx.fillStyle = `rgba(27,42,36,${0.22 * e})`;
      ctx.fill(path);
    }
    // しわ：押した回数ぶん
    const lines = Math.min(12, shape.n);
    ctx.strokeStyle = mat.shade;
    ctx.lineWidth = Math.max(1, r * 0.055);
    for (let i = 0; i < lines; i++) {
      const a1 = (i * 2.1) % (Math.PI * 2);
      const a2 = a1 + 2.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a1) * r * 0.85, Math.sin(a1) * r * 0.85);
      ctx.lineTo(Math.cos(a1 + 1.1) * r * 0.22, Math.sin(a1 + 1.1) * r * 0.22);
      ctx.lineTo(Math.cos(a2) * r * 0.85, Math.sin(a2) * r * 0.85);
      ctx.stroke();
    }
    // 金属・つやのある紙の光沢
    if (!img && (mat.finish === 'metal' || mat.finish === 'gloss')) {
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.45, `rgba(255,255,255,${mat.finish === 'metal' ? 0.55 : 0.35})`);
      g.addColorStop(0.55, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(-r * 2, -r * 2, r * 4, r * 4);
    }
    ctx.restore();
    ctx.strokeStyle = '#1B2A24';
    ctx.lineWidth = Math.max(1.5, r * 0.07);
    ctx.stroke(path);
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    const soft = !this.drawWorld;
    for (const pt of this.particles) {
      const p = this.cam.project(pt.x, pt.y, pt.z, this.p0);
      if (!p) continue;
      const life = Math.max(0, pt.life / pt.max);
      if (soft) {
        this.drawSoftParticle(ctx, pt, p, life);
        continue;
      }
      const r = Math.max(1.5, pt.r * p.scale * life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.min(1, life);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 3D 版：煙はふくらんで薄れ、火の粉は光り、水や油は粒の形に見えるように描く */
  private drawSoftParticle(ctx: CanvasRenderingContext2D, pt: Particle, p: Projected, life: number): void {
    const look = PARTICLE_LOOK[pt.color] ?? 'plain';
    let r = pt.r * p.scale;
    ctx.globalCompositeOperation = look === 'glow' ? 'lighter' : 'source-over';
    if (look === 'smoke') {
      r *= 2.4 + (1 - life) * 5;
      ctx.globalAlpha = life * 0.4;
    } else if (look === 'glow') {
      r *= 1.7 * (0.4 + life * 0.6);
      ctx.globalAlpha = life;
    } else if (look === 'drop') {
      r *= 0.85;
      ctx.globalAlpha = Math.min(1, life * 1.4) * 0.9;
    } else {
      r *= 0.4 + life * 0.7;
      ctx.globalAlpha = Math.min(1, life * 1.3);
    }
    r = Math.max(1.5, r);
    ctx.drawImage(particleSprite(pt.color, look), p.x - r, p.y - r, r * 2, r * 2);
  }
}

type ParticleLook = 'plain' | 'glow' | 'smoke' | 'drop';
const PARTICLE_LOOK: Readonly<Record<string, ParticleLook>> = {
  '#E05A47': 'glow',
  '#F2B705': 'glow',
  'rgba(60,60,60,0.8)': 'smoke',
  '#B8C4BE': 'smoke',
  '#4CC9F0': 'drop'
};

const spriteCache = new Map<string, HTMLCanvasElement>();
/** 粒の絵は色ごとに 1 度だけ描く */
function particleSprite(color: string, look: ParticleLook): HTMLCanvasElement {
  let c = spriteCache.get(color);
  if (c) return c;
  const n = 64;
  const o = createOffscreen(n, n);
  c = o.canvas;
  const g = o.ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  if (look === 'drop') {
    // 水しぶき：縁が明るく中が透ける、左上に照り
    g.addColorStop(0, 'rgba(206,232,238,0.35)');
    g.addColorStop(0.55, 'rgba(190,222,230,0.5)');
    g.addColorStop(0.8, 'rgba(240,250,252,0.95)');
    g.addColorStop(1, 'rgba(240,250,252,0)');
  } else if (look === 'glow') {
    g.addColorStop(0, '#fff2cf');
    g.addColorStop(0.22, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    o.ctx.fillStyle = color;
    g.addColorStop(0, color);
    g.addColorStop(look === 'smoke' ? 0.1 : 0.7, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
  }
  o.ctx.fillStyle = g;
  o.ctx.fillRect(0, 0, n, n);
  if (look === 'drop') {
    o.ctx.fillStyle = 'rgba(255,255,255,0.95)';
    o.ctx.beginPath();
    o.ctx.arc(n * 0.36, n * 0.34, n * 0.08, 0, Math.PI * 2);
    o.ctx.fill();
  }
  spriteCache.set(color, c);
  return c;
}

/** '#RRGGBB' → rgba(…, a) */
function withAlpha(hex: string, a: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}
