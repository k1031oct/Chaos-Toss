/**
 * CHAOS TOSS のプロシージャル音（外部音声ファイルゼロ）
 * プロトタイプ ChaosAudioEngine の音を移植し、紙・水などの物の音はシリーズ共通 SeriesAudioKit と合わせる。
 * 音の乱数は演出用（物理の決定論とは無関係）。
 */
import { SeriesAudioKit } from './SeriesAudioKit';
import type { TossEvent } from '../core/TossPhysics';

export class TossAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly kit = new SeriesAudioKit();
  public muted = false;
  private lastBounceAt = 0;

  /** ユーザー操作のタイミングで呼ぶ（ブラウザの自動再生制限対策） */
  public unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
          | typeof AudioContext
          | undefined;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
        this.kit.attachContext(this.ctx, this.master);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.master) return null;
    return this.ctx;
  }

  private noiseBuffer(ac: AudioContext, dur: number, shape: (t: number, i: number) => number): AudioBuffer {
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = shape(i / len, i);
    return buf;
  }

  private playBuffer(buf: AudioBuffer, filter: BiquadFilterType, freq: number, q: number, gain: number, dur: number, freqEnd?: number): void {
    const ac = this.ready();
    if (!ac || !this.master) return;
    const now = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, now);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(now);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0, linear = false): void {
    const ac = this.ready();
    if (!ac || !this.master) return;
    const now = ac.currentTime + delay;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, now);
    if (linear) o.frequency.linearRampToValueAtTime(f1, now + dur * 0.9);
    else o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), now + dur * 0.9);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.008, now + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + dur + 0.02);
  }

  /** 紙を丸める音（かたいほど長く高い。アルミは金属的） */
  public crumple(tightness: number, metallic: boolean): void {
    const ac = this.ready();
    if (!ac) return;
    const dur = 0.14 + tightness * 0.12;
    const buf = this.noiseBuffer(ac, dur, (t, i) => {
      const crinkle = Math.sin(i * (metallic ? 0.36 : 0.19)) * 0.4 + (Math.random() * 2 - 1) * 0.6;
      const burst = Math.sin(t * 28) > 0.1 ? 1 : 0.35;
      return crinkle * burst * Math.sin(t * Math.PI);
    });
    this.playBuffer(buf, 'bandpass', metallic ? 2600 : 1200 + tightness * 900, metallic ? 3.5 : 1.8, 0.36, dur);
  }

  public throwWhoosh(power: number): void {
    const ac = this.ready();
    if (!ac) return;
    const buf = this.noiseBuffer(ac, 0.18, (t) => (Math.random() * 2 - 1) * Math.sin(t * Math.PI));
    this.playBuffer(buf, 'bandpass', 320 + power * 280, 1.4, 0.28 + power * 0.14, 0.18, 980);
  }

  public bounce(soft: boolean, intensity: number): void {
    const ac = this.ready();
    if (!ac) return;
    // 連続バウンドで音が重ならないように間引く
    if (ac.currentTime - this.lastBounceAt < 0.05) return;
    this.lastBounceAt = ac.currentTime;
    this.tone('sine', soft ? 130 : 210, soft ? 52 : 75, 0.12, (soft ? 0.25 : 0.3) * (0.5 + intensity * 0.5));
    this.kit.playMaterialHit('paper', 0.35 + intensity * 0.4);
  }

  public sizzle(fire: boolean): void {
    const ac = this.ready();
    if (!ac) return;
    const dur = fire ? 0.42 : 0.36;
    const buf = this.noiseBuffer(ac, dur, (t) => (Math.random() * 2 - 1) * Math.pow(1 - t, 1.1));
    this.playBuffer(buf, fire ? 'bandpass' : 'highpass', fire ? 650 : 2800, 1, 0.45, dur);
  }

  public splash(): void {
    const ac = this.ready();
    if (!ac) return;
    const buf = this.noiseBuffer(ac, 0.28, (t) => (Math.random() * 2 - 1) * Math.pow(1 - t, 1.5));
    this.playBuffer(buf, 'bandpass', 900, 1, 0.38, 0.28, 340);
    this.kit.playMaterialHit('water', 0.6);
  }

  public catSwat(): void {
    this.tone('sawtooth', 640, 520, 0.24, 0.22);
    this.kit.playMaterialHit('wood', 0.5);
  }

  public cardboardThud(): void {
    this.tone('sine', 120, 60, 0.12, 0.3);
    this.kit.playMaterialHit('paper', 0.8);
  }

  public ufoBeam(): void {
    this.tone('sine', 360, 840, 0.34, 0.24, 0, true);
  }

  public vacuum(): void {
    const ac = this.ready();
    if (!ac) return;
    const buf = this.noiseBuffer(ac, 0.45, (t) => (Math.random() * 2 - 1) * (0.4 + t * 0.6));
    this.playBuffer(buf, 'bandpass', 500, 2, 0.32, 0.45, 2200);
  }

  public result(success: boolean): void {
    if (success) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.18, i * 0.08));
      this.kit.playHanamaruStamp();
    } else {
      [220, 174.6].forEach((f, i) => this.tone('sawtooth', f, f, 0.22, 0.14, i * 0.08));
    }
  }

  public click(): void {
    this.tone('triangle', 880, 660, 0.06, 0.08);
  }

  /** 物理イベントから音を鳴らす */
  public onEvents(events: ReadonlyArray<TossEvent>, metallic: boolean): void {
    for (const e of events) {
      switch (e.kind) {
        case 'throw':
          this.throwWhoosh(e.intensity);
          break;
        case 'bounceFloor':
        case 'bounceWall':
        case 'rimHit':
          this.bounce(false, e.intensity);
          break;
        case 'bounceSoft':
          this.bounce(true, e.intensity);
          break;
        case 'bin':
          // ゴミ箱の底に落ちる：鈍い音を2回
          this.bounce(false, 0.7);
          this.bounce(true, 0.5);
          break;
        case 'burn':
        case 'fireproofBounce':
          this.sizzle(true);
          break;
        case 'fry':
        case 'oilSkip':
          this.sizzle(false);
          break;
        case 'float':
        case 'waterSkip':
          this.splash();
          break;
        case 'catSwat':
          this.catSwat();
          break;
        case 'catSmash':
          this.cardboardThud();
          break;
        case 'abduct':
          this.ufoBeam();
          break;
        case 'vacuum':
          this.vacuum();
          break;
        case 'split':
          this.crumple(0.5, metallic);
          break;
        default:
          break;
      }
    }
  }
}
