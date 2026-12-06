/**
 * CHAOS TOSS の HUD・ドック・モーダル（キャンバス描画、文字は最小限）
 * 色・パネル・ボタン・リザルトはシリーズ共通 SeriesShell を使う。
 */
import { SeriesShell, SERIES_COLORS, SERIES_FONTS, chalkRoundRect } from './SeriesShell';
import type { RegisterHitFn, UiActionPayload } from '../input/UiAction';
import type { TossViewModel } from '../viewmodel/TossViewModel';
import { STAGES, STAGE_COUNT, type TargetKind } from '../data/StageData';
import { drawPaperThumb } from '../render/PaperArt';
import { getPaper, getAnimal, getEnchant } from '../data/PaperCatalog';
import { isWebTrial } from '../data/EditionConfig';
import { CHEERS, SHOP_TABS, TRAILS, UPGRADE_MAX, UPGRADE_TRACKS, upgradeCost, type CosmeticDef } from '../data/PointShop';

export interface HudExtras {
  readonly muted: boolean;
  readonly shareCopiedAt: number;
  readonly gifExporting: boolean;
  readonly canImportImage: boolean;
}

const TOP_H = 52;

/** 失敗・成功の一言（ブラックジョーク講評）。ターゲットの種類別 */
const QUIPS_OK: Readonly<Record<TargetKind, string>> = {
  flame: '手紙は灰になった。誰も読まない。',
  cushion: '座布団の上で静かに眠る紙くず。先生はまだ来ない。',
  pan: 'カラッと揚がった。食べないでください。',
  river: '用水路は今日も何でも流していく。',
  bed: 'ど真ん中。全員見てた。',
  bin: '証拠はゴミ箱の底へ。'
};
const QUIPS_NG: Readonly<Record<TargetKind, string>> = {
  flame: '焼け残った手紙が風に舞っている。',
  cushion: '座布団は紙くずを拒んだ。',
  pan: '油は待っている。',
  river: '川は流れ、紙くずは流れなかった。',
  bed: '布団の外で朝を迎えた。',
  bin: 'ゴミ箱の横に、拾われない紙くず。'
};

export class TossHud {
  public render(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, x: HudExtras, hit: RegisterHitFn): void {
    const compact = w < 560;
    this.drawTopBar(ctx, w, vm, x, hit, compact);
    if (!vm.result && vm.modal === 'NONE') {
      this.drawWindGauge(ctx, w, vm);
      this.drawDock(ctx, w, h, vm, x, hit, compact);
      this.drawStageCard(ctx, w, h, vm);
    }
    if (vm.mode === 'REPLAY' && !vm.result) this.drawReplayBadge(ctx, w, h, vm);
    if (vm.result && vm.modal === 'NONE') this.drawResult(ctx, w, h, vm, x, hit);
    switch (vm.modal) {
      case 'SHOP':
        this.drawShop(ctx, w, h, vm, x, hit);
        break;
      case 'STAGES':
        this.drawStages(ctx, w, h, vm, hit);
        break;
      case 'TUTORIAL':
        this.drawTutorial(ctx, w, h, vm, hit);
        break;
      case 'UPGRADE':
        vm.bridge.drawUpgradeAndDonateModal(ctx, w, h, vm.clock, upgradeReasonText(vm.upgradeReason), hit);
        break;
      default:
        break;
    }
    if (vm.toast && vm.clock - vm.toast.at < 2.4) SeriesShell.drawChalkToast(ctx, w, vm.toast.text, vm.clock - vm.toast.at, TOP_H + 44);
  }

  // ---------------------------------------------------------------------------
  // 上部バー
  // ---------------------------------------------------------------------------
  private drawTopBar(ctx: CanvasRenderingContext2D, w: number, vm: TossViewModel, x: HudExtras, hit: RegisterHitFn, compact: boolean): void {
    const y = 7;
    const bh = 38;
    ctx.save();
    ctx.fillStyle = 'rgba(22, 35, 30, 0.88)';
    ctx.fillRect(0, 0, w, TOP_H);
    ctx.strokeStyle = SERIES_COLORS.borderChalk;
    ctx.beginPath();
    ctx.moveTo(0, TOP_H);
    ctx.lineTo(w, TOP_H);
    ctx.stroke();

    // 左：ステージ選択
    SeriesShell.drawChalkButton(ctx, 8, y, 44, bh, '🗺', { fontSize: 17 }, { type: 'OPEN_MODAL', modal: 'STAGES' }, hit);
    let lx = 60;
    if (!compact) {
      ctx.fillStyle = SERIES_COLORS.textPrimary;
      ctx.font = `900 15px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('CHAOS TOSS', lx, y + bh * 0.5);
      ctx.fillStyle = SERIES_COLORS.accentPrimary;
      ctx.font = `700 10px ${SERIES_FONTS.mono}`;
      ctx.fillText('[02/06]', lx + 104, y + bh * 0.5);
      if (isWebTrial()) {
        ctx.fillStyle = SERIES_COLORS.accentDanger;
        ctx.fillText('DEMO', lx + 152, y + bh * 0.5);
      }
      lx += 190;
    }

    // 右：♪ ⛶ ? 🔬
    let rx = w - 46;
    SeriesShell.drawChalkButton(
      ctx,
      rx,
      y,
      38,
      bh,
      x.muted ? '✕' : '♪',
      { active: !x.muted, accent: x.muted ? SERIES_COLORS.accentDanger : SERIES_COLORS.accentSuccess, fontSize: 14 },
      { type: 'TOGGLE_MUTE' },
      hit
    );
    rx -= 42;
    if (!compact) {
      SeriesShell.drawChalkButton(ctx, rx, y, 38, bh, '⛶', { fontSize: 14 }, { type: 'TOGGLE_FULLSCREEN' }, hit);
      rx -= 42;
    }
    SeriesShell.drawChalkButton(ctx, rx, y, 38, bh, '?', { fontSize: 14, mono: true }, { type: 'OPEN_MODAL', modal: 'TUTORIAL' }, hit);
    rx -= 42;
    SeriesShell.drawChalkButton(
      ctx,
      rx,
      y,
      38,
      bh,
      '🔬',
      { active: vm.researchMode, accent: SERIES_COLORS.accentPhysics, fontSize: 15 },
      { type: 'TOGGLE_RESEARCH' },
      hit
    );

    // 中央：ルール記号・残り投数・PT
    const cw = Math.max(120, Math.min(300, rx - lx - 10));
    const cx = Math.max(lx, Math.min((w - cw) * 0.5, rx - 4 - cw));
    const fits = cx + cw <= rx - 4;
    if (fits) {
      ctx.fillStyle = SERIES_COLORS.bgPrimary;
      ctx.strokeStyle = SERIES_COLORS.borderChalk;
      ctx.lineWidth = 1.4;
      chalkRoundRect(ctx, cx, y, cw, bh, 10);
      ctx.fill();
      ctx.stroke();
      const midY = y + bh * 0.5;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = `800 16px ${SERIES_FONTS.sans}`;
      ctx.fillStyle = SERIES_COLORS.accentPrimary;
      ctx.fillText(vm.stage.ruleIcon, cx + 8, midY + 1);
      // 残り投数（紙くずの丸）
      const pipX = cx + 34;
      if (vm.mode === 'SANDBOX') {
        ctx.fillStyle = SERIES_COLORS.textSecondary;
        ctx.font = `700 14px ${SERIES_FONTS.mono}`;
        ctx.fillText('∞', pipX, midY);
      } else {
        for (let i = 0; i < vm.maxThrows; i++) {
          const used = i < vm.throwsUsed;
          ctx.beginPath();
          ctx.arc(pipX + 6 + i * 17, midY, 6, 0, Math.PI * 2);
          ctx.fillStyle = used ? 'rgba(184,196,190,0.25)' : SERIES_COLORS.textPrimary;
          ctx.fill();
          ctx.strokeStyle = used ? 'rgba(184,196,190,0.4)' : SERIES_COLORS.accentPrimary;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
      ctx.textAlign = 'right';
      ctx.fillStyle = SERIES_COLORS.accentPrimary;
      ctx.font = `700 13px ${SERIES_FONTS.mono}`;
      ctx.fillText(`${vm.profile.getState().points} PT`, cx + cw - 10, midY + 0.5);
      if (vm.mode === 'DAILY') {
        ctx.fillStyle = SERIES_COLORS.accentPhysics;
        ctx.font = `700 10px ${SERIES_FONTS.mono}`;
        ctx.textAlign = 'center';
        ctx.fillText('📅', cx + cw * 0.5 + 18, midY);
      }
    }
    ctx.restore();
  }

  /** 風の強さと向き（扇風機アイコン＋矢印）。投げる方向の矢印ではない */
  private drawWindGauge(ctx: CanvasRenderingContext2D, w: number, vm: TossViewModel): void {
    const wx = vm.sim.windX;
    const cx = w * 0.5;
    const y = TOP_H + 20;
    ctx.save();
    ctx.fillStyle = 'rgba(27,42,36,0.72)';
    chalkRoundRect(ctx, cx - 70, y - 13, 140, 26, 13);
    ctx.fill();
    ctx.strokeStyle = SERIES_COLORS.borderChalk;
    ctx.stroke();
    ctx.font = `13px ${SERIES_FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🌀', cx - 52, y + 1);
    const len = Math.max(-46, Math.min(46, wx * 11));
    const ax = cx + 6;
    ctx.strokeStyle = Math.abs(wx) > 2.6 ? SERIES_COLORS.accentDanger : SERIES_COLORS.accentPhysics;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax - len * 0.5, y);
    ctx.lineTo(ax + len * 0.5, y);
    ctx.stroke();
    if (Math.abs(len) > 4) {
      const dir = Math.sign(len);
      const tip = ax + len * 0.5;
      ctx.beginPath();
      ctx.moveTo(tip, y);
      ctx.lineTo(tip - dir * 7, y - 5);
      ctx.moveTo(tip, y);
      ctx.lineTo(tip - dir * 7, y + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 下部ドック：丸め方・紙・画像
  // ---------------------------------------------------------------------------
  private drawDock(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, x: HudExtras, hit: RegisterHitFn, compact: boolean): void {
    const bh = 46;
    const y = h - bh - 10;
    const pad = 10;
    // 新しい紙（丸めた紙を捨てて平らな紙に戻す）
    SeriesShell.drawChalkButton(ctx, pad, y, 46, bh, '', { active: false }, { type: 'NEW_SHEET' }, hit);
    drawNewSheetGlyph(ctx, pad + 23, y + bh * 0.5);
    // 手元の紙の形メーター（文字なし）：締まり＝リング、偏り＝左右の点、平たさ＝波
    drawShapeGauge(ctx, pad + 54, y, 112, bh, vm);
    // お助け道具（持っているときだけ）：凪の札・軌道ガイド
    let ix0 = pad + 54 + 112 + 8;
    for (const id of ['calm', 'guide'] as const) {
      const n = vm.itemCount(id);
      if (n <= 0 || vm.mode === 'REPLAY') continue;
      const armed = id === 'calm' ? vm.calmArmed : vm.guideArmed;
      SeriesShell.drawChalkButton(
        ctx,
        ix0,
        y,
        46,
        bh,
        id === 'calm' ? '🍃' : '🔭',
        { active: armed, accent: SERIES_COLORS.accentPhysics, fontSize: 18 },
        { type: 'TOGGLE_ITEM', itemId: id },
        hit
      );
      drawCountBadge(ctx, ix0 + 46, y, n);
      ix0 += 52;
    }
    // 紙（ショップ）
    const paper = getPaper(vm.paperId);
    const animal = getAnimal(vm.animalId);
    const shopW = compact ? 64 : 156;
    const sx = w - pad - shopW;
    SeriesShell.drawChalkButton(
      ctx,
      sx,
      y,
      shopW,
      bh,
      compact ? `${paper.icon}` : `${paper.icon} ${paper.nameJa}`,
      { active: true, accent: SERIES_COLORS.accentPrimary, fontSize: compact ? 20 : 12.5 },
      { type: 'OPEN_MODAL', modal: 'SHOP' },
      hit
    );
    // 燃えない紙で焼却炉 → 「燃えない」印（文字なし）
    if (paper.fireproof && vm.stage.target.kind === 'flame') {
      ctx.save();
      ctx.font = `13px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔥', sx + shopW - 8, y + 6);
      ctx.strokeStyle = SERIES_COLORS.accentDanger;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx + shopW - 16, y - 2);
      ctx.lineTo(sx + shopW, y + 14);
      ctx.stroke();
      ctx.restore();
    }
    if (animal.id !== 'plain') {
      ctx.font = `14px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.fillText(animal.icon, sx + 4, y + 4);
    }
    // 画像を丸める（本編のみ）
    if (x.canImportImage) {
      const ix = sx - 52;
      const ench = getEnchant(vm.customImage?.enchant);
      SeriesShell.drawChalkButton(
        ctx,
        ix,
        y,
        46,
        bh,
        ench ? ench.icon : '🖼',
        { active: Boolean(ench), accent: SERIES_COLORS.accentPhysics, fontSize: 18 },
        { type: 'IMPORT_IMAGE' },
        hit
      );
    }
  }

  private drawStageCard(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel): void {
    const age = vm.clock - vm.stageCardAt;
    if (age > 2.6 || vm.mode === 'SANDBOX') return;
    const a = age < 0.25 ? age / 0.25 : age > 2.1 ? Math.max(0, (2.6 - age) / 0.5) : 1;
    const cw = Math.min(w - 40, 460);
    const ch = 76;
    const cx = (w - cw) * 0.5;
    const cy = h * 0.3 - ch * 0.5;
    ctx.save();
    ctx.globalAlpha = a;
    SeriesShell.drawChalkPanel(ctx, cx, cy, cw, ch, 14, SERIES_COLORS.accentPrimary);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 28px ${SERIES_FONTS.sans}`;
    ctx.fillStyle = SERIES_COLORS.accentPrimary;
    ctx.fillText(vm.stage.ruleIcon, cx + 36, cy + ch * 0.5);
    ctx.fillStyle = SERIES_COLORS.textSecondary;
    ctx.font = `700 10.5px ${SERIES_FONTS.mono}`;
    const label = vm.mode === 'DAILY' ? '📅 DAILY' : `STAGE ${vm.stageIndex + 1}/${STAGE_COUNT}`;
    ctx.fillText(label, cx + cw * 0.5 + 18, cy + 20);
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.font = `800 ${cw < 380 ? 12.5 : 15}px ${SERIES_FONTS.sans}`;
    ctx.fillText(vm.stage.nameJa, cx + cw * 0.5 + 18, cy + 48, cw - 90);
    ctx.restore();
  }

  private drawReplayBadge(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel): void {
    const blink = 0.6 + 0.4 * Math.abs(Math.sin(vm.clock * 3));
    ctx.save();
    ctx.globalAlpha = blink;
    ctx.fillStyle = SERIES_COLORS.accentDanger;
    ctx.beginPath();
    ctx.arc(22, h - 30, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.font = `800 12px ${SERIES_FONTS.mono}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REPLAY', 36, h - 30);
    ctx.restore();
    void w;
  }

  // ---------------------------------------------------------------------------
  // リザルト
  // ---------------------------------------------------------------------------
  private drawResult(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, x: HudExtras, hit: RegisterHitFn): void {
    const r = vm.result;
    if (!r) return;
    const t = Math.min(1, (vm.clock - r.shownAt) / 0.7);
    ctx.save();
    ctx.fillStyle = `rgba(12, 20, 17, ${0.55 * t})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    const out = r.outcome;
    const kind = vm.stage.target.kind;
    const badges = out.badges.map((b) => b.icon).join(' ');
    const canNext = vm.mode === 'STAGE' && out.success && vm.stageIndex + 1 < STAGE_COUNT;
    const canExtra = vm.canUseExtraThrow;
    const nextAction: UiActionPayload = canNext ? { type: 'NEXT_STAGE' } : canExtra ? { type: 'USE_EXTRA_THROW' } : { type: 'RETRY_STAGE' };
    SeriesShell.drawGradingResultModal(ctx, {
      vw: w,
      vh: h,
      animProgress: t,
      isVictory: out.success,
      seriesIndexLabel: '02/06',
      headline: out.success ? (out.bullseye ? '花丸！ど真ん中' : '合格！') : '再提出',
      scoreLine: out.success ? `${out.score} PT  ${badges}${r.isNewBest ? '  ★NEW' : ''}` : `${r.throwsUsed}/${vm.maxThrows}`,
      quipLine: out.success ? QUIPS_OK[kind] : QUIPS_NG[kind],
      shareUrlCopied: vm.clock - x.shareCopiedAt < 2,
      gifExporting: x.gifExporting,
      primaryNextLabel: canNext ? '次へ ▶' : canExtra ? `🎟 +1  ×${vm.itemCount('extra')}` : 'もう一度 ↻',
      primaryNextAction: nextAction,
      secondaryLabel: canNext || canExtra ? '↻' : '🗺',
      secondaryAction: canNext || canExtra ? { type: 'RETRY_STAGE' } : { type: 'OPEN_MODAL', modal: 'STAGES' },
      registerHit: hit
    });
  }

  // ---------------------------------------------------------------------------
  // ステージ選択
  // ---------------------------------------------------------------------------
  private drawStages(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, hit: RegisterHitFn): void {
    const cols = 5;
    const mw = Math.min(560, w - 20);
    const gap = 6;
    const tileW = (mw - 28 - (cols - 1) * gap) / cols;
    const rows = Math.ceil(STAGE_COUNT / cols);
    const rowH = 50;
    const tileH = Math.max(40, Math.min(58, (h - TOP_H - 14 - 52 - rowH - 40 - (rows - 1) * gap) / rows));
    const mh = Math.min(h - TOP_H - 12, 52 + rows * (tileH + gap) + rowH + 24);
    const mx = (w - mw) * 0.5;
    const my = Math.max(TOP_H + 6, (h - mh) * 0.5);
    this.backdrop(ctx, w, h, hit);
    hit(mx, my, mw, mh, 'BLOCKED');
    SeriesShell.drawChalkPanel(ctx, mx, my, mw, mh, 16, SERIES_COLORS.accentPrimary);
    SeriesShell.drawChalkButton(ctx, mx + mw - 44, my + 10, 32, 32, '✕', { accent: SERIES_COLORS.accentDanger, fontSize: 14 }, { type: 'CLOSE_MODAL' }, hit);
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.font = `900 17px ${SERIES_FONTS.sans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('🗺', mx + 18, my + 27);
    // いま遊んでいるステージの名前
    if (vm.mode === 'STAGE') {
      ctx.fillStyle = SERIES_COLORS.textSecondary;
      ctx.font = `700 ${mw < 420 ? 10.5 : 12}px ${SERIES_FONTS.sans}`;
      ctx.fillText(`${vm.stageIndex + 1}. ${vm.stage.nameJa}`, mx + 46, my + 27, mw - 110);
    }
    const best = vm.profile.getState().custom.bestByStage;
    for (let i = 0; i < STAGE_COUNT; i++) {
      const st = STAGES[i];
      const tx = mx + 14 + (i % cols) * (tileW + gap);
      const ty = my + 52 + Math.floor(i / cols) * (tileH + gap);
      const inEdition = vm.bridge.isStageAvailable(i + 1);
      const unlocked = inEdition && i + 1 <= vm.unlockedStage;
      const active = vm.mode === 'STAGE' && vm.stageIndex === i;
      ctx.save();
      ctx.globalAlpha = unlocked ? 1 : 0.45;
      // 本編のステージ（WEB試遊）は押すとダウンロード版の案内
      const action: UiActionPayload | undefined = unlocked || !inEdition ? { type: 'SELECT_STAGE', stageIndex: i } : undefined;
      SeriesShell.drawChalkButton(ctx, tx, ty, tileW, tileH, '', { active }, action, hit);
      ctx.textAlign = 'center';
      ctx.font = `800 ${tileH < 48 ? 16 : 19}px ${SERIES_FONTS.sans}`;
      ctx.fillStyle = SERIES_COLORS.accentPrimary;
      ctx.fillText(unlocked ? st.ruleIcon : '🔒', tx + tileW * 0.5, ty + tileH * 0.42);
      ctx.fillStyle = SERIES_COLORS.textSecondary;
      ctx.font = `700 10px ${SERIES_FONTS.mono}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}`, tx + 5, ty + 10);
      const b = best[String(i)];
      if (b) {
        ctx.textAlign = 'center';
        ctx.fillStyle = SERIES_COLORS.accentPrimary;
        ctx.font = `700 9.5px ${SERIES_FONTS.mono}`;
        ctx.fillText(`★${b}`, tx + tileW * 0.5, ty + tileH - 9);
      } else if (!inEdition) {
        ctx.textAlign = 'center';
        ctx.fillStyle = SERIES_COLORS.accentDanger;
        ctx.font = `700 9px ${SERIES_FONTS.mono}`;
        ctx.fillText('DL', tx + tileW * 0.5, ty + tileH - 9);
      }
      ctx.restore();
    }
    // デイリー・練習
    const rw = mw - 28;
    const y = my + 52 + rows * (tileH + gap) + 4;
    const half = (rw - 8) / 2;
    SeriesShell.drawChalkButton(ctx, mx + 14, y, half, rowH, '📅 今日の一投', { accent: SERIES_COLORS.accentPhysics, active: vm.mode === 'DAILY' }, { type: 'START_DAILY' }, hit);
    SeriesShell.drawChalkButton(ctx, mx + 22 + half, y, half, rowH, '∞ 練習', { active: vm.mode === 'SANDBOX', accent: SERIES_COLORS.accentSuccess }, { type: 'NAVIGATE', route: 'HOME' }, hit);
  }

  // ---------------------------------------------------------------------------
  // ショップ（紙・動物）
  // ---------------------------------------------------------------------------
  private drawShop(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, x: HudExtras, hit: RegisterHitFn): void {
    const tab = vm.shopTab;
    const papers = vm.shopPapers;
    const cols = w < 520 ? 3 : 4;
    const mw = Math.min(620, w - 20);
    const gap = 8;
    const cellW = (mw - 28 - (cols - 1) * gap) / cols;
    const cellH = 92;
    const HEAD = 96;
    // 画面に入るだけの行数で、紙をページに分ける
    const fitRows = Math.max(1, Math.floor((h - TOP_H - 14 - HEAD - 74 - 6) / (cellH + gap)));
    const rows = Math.min(fitRows, Math.ceil(papers.length / cols));
    const perPage = rows * cols;
    const pages = tab === 'paper' ? Math.max(1, Math.ceil(papers.length / perPage)) : 1;
    const page = Math.min(vm.shopPage, pages - 1);
    const bodyH = tab === 'paper' ? rows * (cellH + gap) + 74 : tab === 'look' ? 2 * 104 + 12 : tab === 'item' ? 3 * 64 + 8 : 3 * 64 + 70;
    const mh = Math.min(h - TOP_H - 14, HEAD + bodyH);
    const mx = (w - mw) * 0.5;
    const my = Math.max(TOP_H + 6, (h - mh) * 0.5);
    this.backdrop(ctx, w, h, hit);
    hit(mx, my, mw, mh, 'BLOCKED');
    SeriesShell.drawChalkPanel(ctx, mx, my, mw, mh, 16, SERIES_COLORS.accentPrimary);
    SeriesShell.drawChalkButton(ctx, mx + mw - 44, my + 10, 32, 32, '✕', { accent: SERIES_COLORS.accentDanger, fontSize: 14 }, { type: 'CLOSE_MODAL' }, hit);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 17px ${SERIES_FONTS.sans}`;
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.fillText('🛒', mx + 18, my + 27);
    ctx.fillStyle = SERIES_COLORS.accentPrimary;
    ctx.font = `700 14px ${SERIES_FONTS.mono}`;
    ctx.fillText(`${vm.profile.getState().points} PT`, mx + 50, my + 27);
    if (pages > 1) {
      // ページ送り ◀ 1/4 ▶
      const px = mx + mw - 44 - 128;
      SeriesShell.drawChalkButton(ctx, px, my + 10, 36, 32, '◀', { fontSize: 13 }, page > 0 ? { type: 'SHOP_PAGE', delta: -1 } : undefined, hit);
      SeriesShell.drawChalkButton(ctx, px + 82, my + 10, 36, 32, '▶', { fontSize: 13 }, page < pages - 1 ? { type: 'SHOP_PAGE', delta: 1 } : undefined, hit);
      ctx.textAlign = 'center';
      ctx.fillStyle = SERIES_COLORS.textSecondary;
      ctx.font = `700 12px ${SERIES_FONTS.mono}`;
      ctx.fillText(`${page + 1}/${pages}`, px + 59, my + 27);
    }
    // タブ（紙／強化／道具／見た目）
    const tw = Math.min(110, (mw - 28 - 3 * 6) / 4);
    SHOP_TABS.forEach((t, i) => {
      SeriesShell.drawChalkButton(
        ctx,
        mx + 14 + i * (tw + 6),
        my + 48,
        tw,
        38,
        t.icon,
        { active: tab === t.id, fontSize: 18 },
        { type: 'SHOP_TAB', tab: t.id },
        hit
      );
    });
    const by = my + HEAD;
    if (tab === 'upgrade') this.drawShopUpgrade(ctx, mx, by, mw, vm, hit);
    else if (tab === 'item') this.drawShopItems(ctx, mx, by, mw, vm, hit);
    else if (tab === 'look') this.drawShopLook(ctx, mx, by, mw, vm, hit);
    else this.drawShopPapers(ctx, mx, my, mw, mh, by, cols, cellW, cellH, gap, perPage, page, vm, x, hit);
  }

  private drawShopPapers(
    ctx: CanvasRenderingContext2D,
    mx: number,
    my: number,
    mw: number,
    mh: number,
    by: number,
    cols: number,
    cellW: number,
    cellH: number,
    gap: number,
    perPage: number,
    page: number,
    vm: TossViewModel,
    x: HudExtras,
    hit: RegisterHitFn
  ): void {
    const papers = vm.shopPapers;
    const pts = vm.profile.getState().points;
    papers.slice(page * perPage, (page + 1) * perPage).forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const cx = mx + 14 + c * (cellW + gap);
      const cy = by + r * (cellH + gap);
      const owned = vm.owns('paper', p.id);
      const equipped = vm.paperId === p.id;
      const edition = vm.isAvailableInEdition('paper', p.id);
      ctx.save();
      ctx.globalAlpha = edition ? 1 : 0.5;
      SeriesShell.drawChalkButton(ctx, cx, cy, cellW, cellH, '', { active: equipped }, { type: 'BUY_PAPER', paperId: p.id }, hit);
      // 紙の形と柄（切り抜いた見本）
      drawPaperThumb(ctx, p, cx + cellW * 0.5, cy + 24, 36);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `14px ${SERIES_FONTS.sans}`;
      ctx.fillText(p.icon, cx + 14, cy + 14);
      ctx.fillStyle = SERIES_COLORS.textPrimary;
      ctx.font = `800 ${cellW < 130 ? 10 : 11.5}px ${SERIES_FONTS.sans}`;
      ctx.fillText(p.nameJa, cx + cellW * 0.5, cy + 51, cellW - 8);
      // 重さ・風・はね の 5段階ゲージ（記号のみ）
      drawStatBars(ctx, cx + cellW * 0.5 - 33, cy + 64, p.stats);
      ctx.font = `700 11px ${SERIES_FONTS.mono}`;
      if (!edition) {
        ctx.fillStyle = SERIES_COLORS.textSecondary;
        ctx.fillText('🔒', cx + cellW * 0.5, cy + 82);
      } else if (equipped) {
        ctx.fillStyle = SERIES_COLORS.accentSuccess;
        ctx.fillText('✓', cx + cellW * 0.5, cy + 82);
      } else if (!owned) {
        ctx.fillStyle = pts >= p.cost ? SERIES_COLORS.accentPrimary : SERIES_COLORS.accentDanger;
        ctx.fillText(`${p.cost} PT`, cx + cellW * 0.5, cy + 82);
      }
      // 特性の印（燃えない・水に強い・猫・止まる）
      const marks = `${p.fireproof ? '🔥' : ''}${p.waterproof ? '💧' : ''}${p.catCalm ? '🐱' : ''}${p.smashCat ? '💥' : ''}${p.grip > 1.4 ? '🧲' : ''}`;
      if (marks) {
        ctx.font = `10px ${SERIES_FONTS.sans}`;
        ctx.textAlign = 'right';
        ctx.fillText(marks, cx + cellW - 4, cy + 12);
      }
      ctx.restore();
    });

    // 動物用紙（本編のみ）
    const ay = my + mh - 60;
    const animals = vm.shopAnimals;
    const aw = Math.min(54, (mw - 28 - (animals.length - 1) * 6) / animals.length);
    animals.forEach((a, i) => {
      const ax = mx + 14 + i * (aw + 6);
      const available = vm.isAvailableInEdition('animal', a.id);
      ctx.save();
      ctx.globalAlpha = available ? 1 : 0.45;
      SeriesShell.drawChalkButton(
        ctx,
        ax,
        ay,
        aw,
        46,
        available ? a.icon : `${a.icon}`,
        { active: vm.animalId === a.id && !vm.customImage, fontSize: 20 },
        { type: 'SELECT_ANIMAL', animalId: a.id },
        hit
      );
      if (!available) {
        ctx.font = `10px ${SERIES_FONTS.sans}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('🔒', ax + aw - 3, ay + 3);
      }
      ctx.restore();
    });
    if (x.canImportImage) {
      const ix = mx + 14 + animals.length * (aw + 6) + 6;
      const ench = getEnchant(vm.customImage?.enchant);
      SeriesShell.drawChalkButton(ctx, ix, ay, 54, 46, ench ? ench.icon : '🖼', { active: Boolean(ench), accent: SERIES_COLORS.accentPhysics, fontSize: 20 }, { type: 'IMPORT_IMAGE' }, hit);
    } else if (isWebTrial()) {
      const ix = mx + 14 + animals.length * (aw + 6) + 6;
      if (ix + 54 < mx + mw - 10) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        SeriesShell.drawChalkButton(ctx, ix, ay, 54, 46, '🖼', { fontSize: 20 }, { type: 'OPEN_UPGRADE_MODAL', reason: 'IMAGE' }, hit);
        ctx.restore();
      }
    }
  }


  /** 強化タブ：今の紙の 3項目を段階ごとに上げる */
  private drawShopUpgrade(ctx: CanvasRenderingContext2D, mx: number, by: number, mw: number, vm: TossViewModel, hit: RegisterHitFn): void {
    const paper = getPaper(vm.paperId);
    const lv = vm.paperLevels();
    const pts = vm.profile.getState().points;
    // いま強化する紙
    drawPaperThumb(ctx, paper, mx + 44, by + 30, 40);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.font = `800 14px ${SERIES_FONTS.sans}`;
    ctx.fillText(`${paper.icon} ${paper.nameJa}`, mx + 80, by + 22);
    // 紙を選び直す（紙タブへ）
    SeriesShell.drawChalkButton(ctx, mx + 80, by + 34, 52, 24, '⇄', { fontSize: 12 }, { type: 'SHOP_TAB', tab: 'paper' }, hit);
    UPGRADE_TRACKS.forEach((t, i) => {
      const ry = by + 64 + i * 64;
      const cur = lv[t.index];
      const maxed = cur >= UPGRADE_MAX;
      const cost = upgradeCost(paper, cur);
      ctx.font = `20px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.fillText(t.icon, mx + 34, ry + 24);
      ctx.textAlign = 'left';
      ctx.fillStyle = SERIES_COLORS.textPrimary;
      ctx.font = `800 12.5px ${SERIES_FONTS.sans}`;
      ctx.fillText(t.nameJa, mx + 58, ry + 12, mw - 220);
      // 段階のマス
      for (let k = 0; k < UPGRADE_MAX; k++) {
        ctx.beginPath();
        chalkRoundRect(ctx, mx + 58 + k * 30, ry + 26, 24, 12, 3);
        ctx.fillStyle = k < cur ? SERIES_COLORS.accentPrimary : 'rgba(184,196,190,0.18)';
        ctx.fill();
      }
      SeriesShell.drawChalkButton(
        ctx,
        mx + mw - 14 - 120,
        ry + 4,
        120,
        40,
        maxed ? 'MAX' : `⬆ ${cost} PT`,
        { active: !maxed && pts >= cost, accent: pts >= cost ? SERIES_COLORS.accentPrimary : SERIES_COLORS.accentDanger, fontSize: 13 },
        maxed ? undefined : { type: 'BUY_UPGRADE', track: t.id },
        hit
      );
    });
  }

  /** 道具タブ：1回きりのお助け道具を買う */
  private drawShopItems(ctx: CanvasRenderingContext2D, mx: number, by: number, mw: number, vm: TossViewModel, hit: RegisterHitFn): void {
    const pts = vm.profile.getState().points;
    vm.itemsList.forEach((it, i) => {
      const ry = by + i * 64;
      const n = vm.itemCount(it.id);
      ctx.font = `24px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.icon, mx + 36, ry + 24);
      drawCountBadge(ctx, mx + 54, ry + 6, n);
      ctx.textAlign = 'left';
      ctx.fillStyle = SERIES_COLORS.textPrimary;
      ctx.font = `800 12.5px ${SERIES_FONTS.sans}`;
      ctx.fillText(it.nameJa, mx + 66, ry + 24, mw - 66 - 150);
      const full = n >= it.max;
      SeriesShell.drawChalkButton(
        ctx,
        mx + mw - 14 - 120,
        ry + 4,
        120,
        40,
        full ? 'MAX' : `＋ ${it.cost} PT`,
        { active: !full && pts >= it.cost, accent: pts >= it.cost ? SERIES_COLORS.accentPrimary : SERIES_COLORS.accentDanger, fontSize: 13 },
        full ? undefined : { type: 'BUY_ITEM', itemId: it.id },
        hit
      );
    });
  }

  /** 見た目タブ：軌跡と成功の演出 */
  private drawShopLook(ctx: CanvasRenderingContext2D, mx: number, by: number, mw: number, vm: TossViewModel, hit: RegisterHitFn): void {
    const pts = vm.profile.getState().points;
    const row = (list: ReadonlyArray<CosmeticDef>, ry: number, equippedId: string, head: string): void => {
      ctx.font = `16px ${SERIES_FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = SERIES_COLORS.textSecondary;
      ctx.fillText(head, mx + 26, ry + 46);
      const cw = Math.min(92, (mw - 56 - 14 - (list.length - 1) * 6) / list.length);
      list.forEach((c, i) => {
        const cx = mx + 46 + i * (cw + 6);
        const owned = vm.owns(c.kind, c.id);
        const avail = vm.isCosmeticAvailable(c);
        ctx.save();
        ctx.globalAlpha = avail ? 1 : 0.45;
        SeriesShell.drawChalkButton(ctx, cx, ry, cw, 92, '', { active: equippedId === c.id }, { type: 'BUY_COSMETIC', kind: c.kind, id: c.id }, hit);
        drawCosmeticSample(ctx, c, cx + cw * 0.5, ry + 28, cw - 16, vm.clock);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = SERIES_COLORS.textPrimary;
        ctx.font = `800 ${cw < 80 ? 9.5 : 10.5}px ${SERIES_FONTS.sans}`;
        ctx.fillText(c.nameJa, cx + cw * 0.5, ry + 58, cw - 6);
        ctx.font = `700 11px ${SERIES_FONTS.mono}`;
        if (!avail) {
          ctx.fillText('🔒', cx + cw * 0.5, ry + 78);
        } else if (equippedId === c.id) {
          ctx.fillStyle = SERIES_COLORS.accentSuccess;
          ctx.fillText('✓', cx + cw * 0.5, ry + 78);
        } else if (!owned) {
          ctx.fillStyle = pts >= c.cost ? SERIES_COLORS.accentPrimary : SERIES_COLORS.accentDanger;
          ctx.fillText(`${c.cost} PT`, cx + cw * 0.5, ry + 78);
        }
        ctx.restore();
      });
    };
    row(TRAILS, by, vm.trail.id, '〰');
    row(CHEERS, by + 104, vm.cheer.id, '🎉');
  }

  // ---------------------------------------------------------------------------
  // 遊び方（絵だけ）
  // ---------------------------------------------------------------------------
  private drawTutorial(ctx: CanvasRenderingContext2D, w: number, h: number, vm: TossViewModel, hit: RegisterHitFn): void {
    const mw = Math.min(520, w - 24);
    const mh = Math.min(h - TOP_H - 20, 330);
    const mx = (w - mw) * 0.5;
    const my = Math.max(TOP_H + 8, (h - mh) * 0.5);
    this.backdrop(ctx, w, h, hit);
    hit(mx, my, mw, mh, 'BLOCKED');
    SeriesShell.drawChalkPanel(ctx, mx, my, mw, mh, 16, SERIES_COLORS.accentPhysics);
    SeriesShell.drawChalkButton(ctx, mx + mw - 44, my + 10, 32, 32, '✕', { accent: SERIES_COLORS.accentDanger, fontSize: 14 }, { type: 'CLOSE_MODAL' }, hit);

    // 1) 上へはじく
    const col = mw / 2;
    const t = vm.clock % 1.6;
    const k = Math.min(1, t / 0.8);
    const ax = mx + col * 0.5;
    const by = my + 150;
    ctx.save();
    ctx.strokeStyle = SERIES_COLORS.borderChalkStrong;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(ax, by);
    ctx.quadraticCurveTo(ax + 10, by - 110, ax + 24, by - 70);
    ctx.stroke();
    ctx.setLineDash([]);
    // 指
    const fy = by + 30 - k * 70;
    ctx.font = `28px ${SERIES_FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👆', ax, fy + 22);
    // 紙くず
    const bk = t > 0.8 ? (t - 0.8) / 0.8 : 0;
    ctx.beginPath();
    ctx.arc(ax + bk * 24, by - Math.sin(bk * Math.PI) * 100 - bk * 0, 12 - bk * 6, 0, Math.PI * 2);
    ctx.fillStyle = SERIES_COLORS.textPrimary;
    ctx.fill();
    ctx.strokeStyle = SERIES_COLORS.bgPrimary;
    ctx.stroke();
    ctx.font = `24px ${SERIES_FONTS.sans}`;
    ctx.fillText('🔥', ax + 24, by - 52);

    // 2) 風を読む・扇風機
    const bx = mx + col * 1.5;
    ctx.fillText('🌀', bx - 40, by - 60);
    ctx.strokeStyle = SERIES_COLORS.accentPhysics;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const ww = 40 + Math.sin(vm.clock * 2) * 10;
    ctx.beginPath();
    ctx.moveTo(bx - 18, by - 60);
    ctx.lineTo(bx - 18 + ww, by - 60);
    ctx.lineTo(bx - 26 + ww, by - 66);
    ctx.moveTo(bx - 18 + ww, by - 60);
    ctx.lineTo(bx - 26 + ww, by - 54);
    ctx.stroke();
    ctx.font = `22px ${SERIES_FONTS.sans}`;
    ctx.fillText('🔥 ◎', bx, by - 10);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(bx - 17 + i * 17, by + 28, 6, 0, Math.PI * 2);
      ctx.fillStyle = SERIES_COLORS.textPrimary;
      ctx.fill();
      ctx.strokeStyle = SERIES_COLORS.accentPrimary;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // 下：短い日本語の説明（最小限）
    ctx.fillStyle = SERIES_COLORS.textSecondary;
    ctx.font = `700 12px ${SERIES_FONTS.sans}`;
    ctx.fillText('紙をトントン＝丸める', ax, my + mh - 112, col - 16);
    ctx.fillText('上へはじく＝投げる', ax, my + mh - 94, col - 16);
    ctx.fillText('偏ると曲がる・平たいと舞う', bx, my + mh - 112, col - 16);
    ctx.fillText('風を読んで 3投以内に', bx, my + mh - 94, col - 16);
    ctx.restore();
    SeriesShell.drawChalkButton(
      ctx,
      mx + (mw - 180) * 0.5,
      my + mh - 64,
      180,
      44,
      '▶',
      { active: true, accent: SERIES_COLORS.accentPrimary, fontSize: 18 },
      { type: 'CLOSE_MODAL' },
      hit
    );
  }

  private backdrop(ctx: CanvasRenderingContext2D, w: number, h: number, hit: RegisterHitFn): void {
    ctx.fillStyle = SERIES_COLORS.bgBackdrop;
    ctx.fillRect(0, 0, w, h);
    hit(0, 0, w, h, { type: 'CLOSE_MODAL' });
  }
}

function upgradeReasonText(reason: string): string {
  switch (reason) {
    case 'PAPER':
      return '🧾💌🍬📦 紙 26種';
    case 'ANIMAL':
      return '🦢🐸🐧🐱 動物の紙';
    case 'IMAGE':
      return '🖼 画像を丸める';
    case 'STAGE':
      return `全${STAGE_COUNT}ステージ`;
    case 'LOOK':
      return '✨🖋🌸☄️ 軌跡・演出';
    default:
      return reason;
  }
}

function drawNewSheetGlyph(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = SERIES_COLORS.textPrimary;
  ctx.strokeStyle = SERIES_COLORS.bgPrimary;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 9, y - 12);
  ctx.lineTo(x + 5, y - 12);
  ctx.lineTo(x + 9, y - 8);
  ctx.lineTo(x + 9, y + 12);
  ctx.lineTo(x - 9, y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 罫線
  ctx.strokeStyle = 'rgba(76,140,200,0.6)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 6 + i * 5);
    ctx.lineTo(x + 6, y - 6 + i * 5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawShapeGauge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, vm: TossViewModel): void {
  const s = vm.shape;
  const pulse = Math.max(0, 1 - (vm.clock - vm.lastSqueezeAt) * 5);
  ctx.save();
  ctx.fillStyle = 'rgba(27,42,36,0.82)';
  chalkRoundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = pulse > 0 ? `rgba(242,183,5,${0.4 + pulse * 0.6})` : SERIES_COLORS.borderChalk;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 締まり：リング
  const cx = x + 23;
  const cy = y + h * 0.5;
  const r = 14 + pulse * 1.5;
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(244,241,234,0.14)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = s.t > 0.85 ? SERIES_COLORS.accentDanger : SERIES_COLORS.accentPrimary;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.t);
  ctx.stroke();
  // 中の紙くず（締まるほど小さく丸く）
  ctx.fillStyle = SERIES_COLORS.textPrimary;
  ctx.beginPath();
  const n = 10;
  const rr = 9 - s.t * 3.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + Math.sin(i * 2.3 + s.n) * (0.25 - s.t * 0.15) * Math.min(1, s.n / 2);
    const sx = (1 + s.l * 0.35 * Math.sign(Math.cos(a))) * (1 + s.f * 0.3);
    const sy = 1 - s.f * 0.35;
    const px = cx + Math.cos(a) * rr * k * sx;
    const py = cy + Math.sin(a) * rr * k * sy;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  // 偏り：左右のバーと点
  const bx = x + 48;
  const bw = w - 58;
  const by = y + h * 0.33;
  ctx.strokeStyle = 'rgba(244,241,234,0.3)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bw, by);
  ctx.moveTo(bx + bw / 2, by - 4);
  ctx.lineTo(bx + bw / 2, by + 4);
  ctx.stroke();
  ctx.fillStyle = SERIES_COLORS.accentPhysics;
  ctx.beginPath();
  ctx.arc(bx + bw / 2 + (s.l * bw) / 2, by, 4, 0, Math.PI * 2);
  ctx.fill();
  // 平たさ：波（平たいほど大きく揺れる）
  const wy = y + h * 0.7;
  ctx.strokeStyle = s.f > 0.5 ? SERIES_COLORS.accentPhysics : 'rgba(244,241,234,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 20; i++) {
    const px = bx + (i / 20) * bw;
    const py = wy + Math.sin(i * 0.9 + vm.clock * 6) * 5 * s.f;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function drawStatBars(ctx: CanvasRenderingContext2D, x: number, y: number, s: { wt: number; air: number; bnc: number }): void {
  const rows: Array<[string, number, string]> = [
    ['⚖', s.wt, SERIES_COLORS.textPrimary],
    ['🌀', s.air, SERIES_COLORS.accentPhysics],
    ['↥', s.bnc, SERIES_COLORS.accentSuccess]
  ];
  // 3列の小さなゲージ（アイコン＋5マス）を横に並べる
  rows.forEach(([icon, v, color], i) => {
    const gx = x + i * 24;
    ctx.font = `9px ${SERIES_FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = SERIES_COLORS.textSecondary;
    ctx.fillText(icon, gx + 9, y);
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = k < v ? color : 'rgba(244,241,234,0.15)';
      ctx.fillRect(gx + 1 + k * 3.4, y + 6, 2.4, 3);
    }
  });
}

/** 持ち数の小さな丸 */
function drawCountBadge(ctx: CanvasRenderingContext2D, x: number, y: number, n: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x - 4, y + 4, 9, 0, Math.PI * 2);
  ctx.fillStyle = n > 0 ? SERIES_COLORS.accentPrimary : 'rgba(184,196,190,0.35)';
  ctx.fill();
  ctx.fillStyle = '#1B2A24';
  ctx.font = `800 10px ${SERIES_FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x - 4, y + 4.5);
  ctx.restore();
}

/** 着せ替えの見本（軌跡は波線、演出は小さな花火） */
function drawCosmeticSample(ctx: CanvasRenderingContext2D, c: CosmeticDef, cx: number, cy: number, w: number, t: number): void {
  ctx.save();
  if (c.kind === 'trail') {
    const n = 14;
    for (let i = 1; i < n; i++) {
      const k0 = (i - 1) / (n - 1);
      const k1 = i / (n - 1);
      const x0 = cx - w * 0.5 + k0 * w;
      const x1 = cx - w * 0.5 + k1 * w;
      const y0 = cy + 8 - Math.sin(k0 * Math.PI) * 18;
      const y1 = cy + 8 - Math.sin(k1 * Math.PI) * 18;
      ctx.strokeStyle = c.colors[i % c.colors.length];
      ctx.globalAlpha = 0.3 + k1 * 0.7;
      ctx.lineWidth = 1 + k1 * 3;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  } else {
    const k = (t * 0.8) % 1;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = 4 + k * 16;
      ctx.fillStyle = c.colors[i % c.colors.length];
      ctx.globalAlpha = 1 - k * 0.7;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.font = `16px ${SERIES_FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.icon, cx, cy);
  }
  ctx.restore();
}
