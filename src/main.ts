/**
 * CHAOS TOSS エントリポイント（PC ブラウザ / itch.io iframe / スマホ / WebView2 共通）
 * 2D キャンバス：HUD と（?gfx=2d のときは）世界も描く。Three.js 版は world-canvas に描く。
 */
import { TossViewModel } from './viewmodel/TossViewModel';
import { WorldRenderer2D, type AimState } from './render/WorldRenderer2D';
import { TossHud } from './ui/TossHud';
import { TossAudio } from './audio/TossAudio';
import { GifExporter } from './render/GifExporter';
import { installCanvasSafetyGuards, safeFrameDelta } from './render/CanvasSafety';
import { SeriesShareKit, CHAOS_TOSS_SHARE_CONFIG } from './share/SeriesShareKit';
import { TossReplay } from './core/TossReplay';
import { TossSim } from './core/TossPhysics';
import { TOSS } from './core/TossConstants';
import { fitImageSize, enchantFromPixels, averageColor } from './core/ImageEnchant';
import { getEnchant, getPaper } from './data/PaperCatalog';
import { isWebTrial } from './data/EditionConfig';
import type { UiActionPayload } from './input/UiAction';

interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action: UiActionPayload | 'BLOCKED';
}

function detectMobile(): boolean {
  try {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const ua = navigator.userAgent ?? '';
    const small = Math.min(window.screen?.width ?? 9999, window.screen?.height ?? 9999) < 900;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (coarse && small);
  } catch {
    return false;
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const worldCanvas = document.getElementById('world-canvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('#game-canvas が見つかりません');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context が使えません');
  installCanvasSafetyGuards();

  const vm = new TossViewModel();
  const world2d = new WorldRenderer2D();
  const hud = new TossHud();
  const audio = new TossAudio();
  const gif = new GifExporter();
  const share = new SeriesShareKit(CHAOS_TOSS_SHARE_CONFIG, vm.replay, gif);
  const isMobile = detectMobile();
  const gfx = new URLSearchParams(window.location.search).get('gfx');
  const canImportImage = !isWebTrial();
  /** ストア用スクリーンショット撮影：?hud=0 で HUD を隠す */
  const hideHud = new URLSearchParams(window.location.search).get('hud') === '0';

  let world3d: { render(vm: TossViewModel, aim: AimState, dt: number): void; resize(w: number, h: number, dpr: number): void; canvas: HTMLCanvasElement } | null = null;
  let shareCopiedAt = -99;
  let gifExporting = false;
  let viewW = 960;
  let viewH = 540;
  let dpr = 1;

  if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
    (window as unknown as { __chaosToss?: unknown }).__chaosToss = { vm, world2d };
  }

  // 起動：?replay= があれば再生、なければ最後に解放したステージから
  const replayRaw = new URLSearchParams(window.location.search).get('replay');
  const replay = replayRaw ? TossReplay.parse(replayRaw) : null;
  if (replay) {
    vm.startReplay(replay);
  } else {
    vm.startStage(Math.max(0, vm.unlockedStage - 1));
    const st = vm.profile.getState();
    if (st.clearedStages.length === 0 && st.highScore === 0) vm.modal = 'TUTORIAL';
  }

  // ---------------------------------------------------------------------------
  // サイズ
  // ---------------------------------------------------------------------------
  const dprCap = isMobile ? 1.5 : 2.5;
  const resize = (): void => {
    viewW = canvas.clientWidth || window.innerWidth;
    viewH = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(dprCap, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    world2d.resize(viewW, viewH);
    world3d?.resize(viewW, viewH, dpr);
  };
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);
  resize();

  // ---------------------------------------------------------------------------
  // 2.5D（Three.js）遅延読み込み。?gfx=2d で 2D のまま。失敗しても 2D で続行
  // ---------------------------------------------------------------------------
  if (worldCanvas && gfx !== '2d') {
    void import('./render/three/TossWorld3D')
      .then(({ TossWorld3D }) => {
        if (!TossWorld3D.isSupported()) {
          worldCanvas.style.display = 'none';
          return;
        }
        const quality = gfx === 'high' ? 'high' : gfx === 'low' || isMobile ? 'low' : 'high';
        world3d = new TossWorld3D(worldCanvas, quality, world2d.cam);
        world2d.drawWorld = false;
        resize();
      })
      .catch((err) => {
        console.warn('[ChaosToss] 3D 表示を初期化できなかったため 2D で続行します', err);
        worldCanvas.style.display = 'none';
      });
  } else if (worldCanvas) {
    worldCanvas.style.display = 'none';
  }

  // ---------------------------------------------------------------------------
  // 入力
  // ---------------------------------------------------------------------------
  let hits: HitRect[] = [];
  const registerHit = (x: number, y: number, w: number, h: number, action: UiActionPayload | 'BLOCKED'): void => {
    hits.push({ x, y, w, h, action });
  };
  const hitAt = (px: number, py: number): HitRect | null => {
    for (let i = hits.length - 1; i >= 0; i--) {
      const r = hits[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r;
    }
    return null;
  };

  const aim = { active: false, sx: 0, sy: 0, dx: 0, dy: 0, power: 0, id: -1, downAt: 0, nextHoldAt: 0, held: false };
  /** これ以上指が動いたら「投げる構え」、以内なら「紙を押す」 */
  const TAP_SLOP_PX = 10;
  /** 長押しで連続して丸める：開始までと間隔 */
  const HOLD_START_MS = 260;
  const HOLD_EVERY_MS = 150;
  /** 画面ピクセル → 960×540 論理ピクセル（縦長画面でも指の短いスワイプで届くように） */
  const toLogical = (): number => 540 / Math.max(200, Math.min(viewH, viewW * 0.5625 * 1.15));

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.style.display = 'none';
  document.body.appendChild(fileInput);
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const { w, h } = fitImageSize(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const cx = c.getContext('2d', { willReadFrequently: true });
      URL.revokeObjectURL(url);
      if (!cx) return;
      cx.drawImage(img, 0, 0, w, h);
      const data = cx.getImageData(0, 0, w, h).data;
      const enchant = enchantFromPixels(data, w, h);
      const avg = averageColor(data);
      vm.setCustomImage({ canvas: c, enchant, avg: `rgb(${avg.r},${avg.g},${avg.b})` });
      vm.showToast(`🖼 → ${getEnchant(enchant)?.icon ?? ''}`);
      audio.crumple(0.9, false);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  });

  const handleDomAction = (a: UiActionPayload): void => {
    audio.click();
    switch (a.type) {
      case 'TOGGLE_MUTE':
        audio.muted = !audio.muted;
        return;
      case 'TOGGLE_FULLSCREEN':
        try {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen?.();
        } catch {
          // iframe で禁止されている場合は無視
        }
        return;
      case 'SHARE_REPLAY_URL':
        share.shareReplayUrl(isMobile);
        shareCopiedAt = vm.clock;
        vm.showToast('🔗 ✓');
        return;
      case 'EXPORT_BEST_GIF': {
        gifExporting = true;
        setTimeout(() => {
          const r = share.downloadBestGif();
          gifExporting = false;
          vm.showToast(r.ok ? '🎬 ✓' : '🎬 ✕');
        }, 30);
        return;
      }
      case 'SHARE_TO_X':
        share.shareToX(`${vm.stage.ruleIcon} ${vm.stage.nameJa} — CHAOS TOSS [02/06]`);
        return;
      case 'IMPORT_IMAGE':
        if (!canImportImage) {
          vm.openUpgrade('IMAGE');
          return;
        }
        fileInput.click();
        return;
      default:
        vm.dispatch(a);
    }
  };

  canvas.addEventListener(
    'pointerdown',
    (e) => {
      audio.unlock();
      try {
        canvas.focus({ preventScroll: true });
      } catch {
        // ignore
      }
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const hit = hitAt(px, py);
      if (hit) {
        if (hit.action !== 'BLOCKED') handleDomAction(hit.action);
        return;
      }
      if (vm.canAim && aim.id < 0) {
        // まだ「押す」か「はじく」か分からない：動かずに離せば紙をぎゅっ、動かせば投げる構え
        aim.id = e.pointerId;
        aim.active = false;
        aim.sx = px;
        aim.sy = py;
        aim.dx = 0;
        aim.dy = 0;
        aim.power = 0;
        aim.downAt = performance.now();
        aim.nextHoldAt = aim.downAt + HOLD_START_MS;
        aim.held = false;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    },
    { passive: true }
  );
  /** 押した画面位置 → 手元の紙の中での位置（中心 0、紙の端 ±1） */
  const squeezeAt = (px: number, py: number): void => {
    const b = vm.sim.balls[0];
    const p = world2d.cam.project(b.x, b.y, b.z);
    if (!p) return;
    const half = Math.max(24, b.radius * p.scale * 2.1);
    if (vm.squeezeSheet((px - p.x) / half, (py - p.y) / half)) {
      audio.crumple(vm.shape.t, getPaper(vm.paperId).id === 'foil');
    }
  };
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (aim.id < 0 || e.pointerId !== aim.id) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left - aim.sx;
      const my = e.clientY - rect.top - aim.sy;
      if (!aim.active && Math.hypot(mx, my) > TAP_SLOP_PX) aim.active = true;
      if (!aim.active) return;
      const k = toLogical();
      aim.dx = mx * k;
      aim.dy = my * k;
      aim.power = TossSim.powerOf({ dx: aim.dx, dy: aim.dy });
    },
    { passive: true }
  );
  const endAim = (e: PointerEvent, cancel: boolean): void => {
    if (aim.id < 0 || e.pointerId !== aim.id) return;
    aim.id = -1;
    const wasAiming = aim.active;
    aim.active = false;
    if (cancel) return;
    if (!wasAiming) {
      // タップ＝紙をぎゅっ（長押しで続けて押していた場合は追加しない）
      if (!aim.held) squeezeAt(aim.sx, aim.sy);
      return;
    }
    const dist = Math.hypot(aim.dx, aim.dy);
    if (dist < TOSS.MIN_DRAG_PX) return;
    if (vm.release(aim.dx, aim.dy)) {
      audio.throwWhoosh(aim.power);
      gif.clearBuffer();
    }
  };
  canvas.addEventListener('pointerup', (e) => endAim(e, false));
  canvas.addEventListener('pointercancel', (e) => endAim(e, true));

  const blocked = new Set([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
  window.addEventListener(
    'keydown',
    (e) => {
      audio.unlock();
      if (blocked.has(e.key)) e.preventDefault();
      if (e.key === 'r' || e.key === 'R') vm.dispatch({ type: 'RETRY_STAGE' });
      else if (e.key === 'm' || e.key === 'M') audio.muted = !audio.muted;
      else if (e.key === 'Escape') vm.dispatch({ type: 'CLOSE_MODAL' });
      else if (e.key === 'Enter' && vm.result) vm.dispatch(vm.result.outcome.success ? { type: 'NEXT_STAGE' } : { type: 'RETRY_STAGE' });
    },
    { passive: false }
  );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.muted = true;
  });

  // ---------------------------------------------------------------------------
  // ループ
  // ---------------------------------------------------------------------------
  let prev = performance.now();
  let hadResult = false;
  let errLogged = false;
  const loop = (now: number): void => {
    const dt = safeFrameDelta(now, prev);
    prev = Math.max(prev, now);
    // 長押し：その場所を続けてぎゅっ
    if (aim.id >= 0 && !aim.active && now >= aim.nextHoldAt) {
      aim.held = true;
      aim.nextHoldAt = now + HOLD_EVERY_MS;
      squeezeAt(aim.sx, aim.sy);
    }
    vm.update(dt);
    if (vm.frameEvents.length) {
      audio.onEvents(vm.frameEvents, getPaper(vm.sim.loadout.paper.id).id === 'foil');
      world2d.onEvents(vm.frameEvents);
    }
    if (vm.result && !hadResult) audio.result(vm.result.outcome.success);
    hadResult = Boolean(vm.result);

    const aimState: AimState = { active: aim.active && vm.canAim, dx: aim.dx, dy: aim.dy, power: aim.power };
    try {
      world3d?.render(vm, aimState, dt);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewW, viewH);
      world2d.render(ctx, vm, aimState, dt, dpr);
      hits = [];
      if (!hideHud) hud.render(ctx, viewW, viewH, vm, { muted: audio.muted, shareCopiedAt, gifExporting, canImportImage }, registerHit);
    } catch (err) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!errLogged) {
        errLogged = true;
        console.error('[ChaosToss] render error (loop continues):', err);
      }
    }
    if (vm.sim.phase !== 'ready' && !vm.result) gif.captureFrameIfDue(canvas, dt, undefined, world3d?.canvas ?? null);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootstrap();
