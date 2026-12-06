/**
 * CHAOS TOSS ViewModel（MVVM）
 * 画面の状態・3投制・ステージ進行・ショップ・セーブ・本日の課題・リプレイ再生をまとめる。
 * 描画（Renderer）と入力（main.ts）はこのクラスの状態を読むだけ／メソッドを呼ぶだけ。
 */
import { TossSim, type Loadout, type TossEvent, type TossOutcome } from '../core/TossPhysics';
import { TOSS } from '../core/TossConstants';
import { FLAT_SHEET, packShape, shapeFromLegacyLevel, squeeze, unpackShape, type CrumpleShape } from '../core/CrumpleShape';
import { TossReplay, type TossReplayPayload } from '../core/TossReplay';
import { DailyChallengeEngine, hashStringFNV1a } from '../core/DailyChallengeEngine';
import {
  getAnimal,
  getPaper,
  PAPER_MATERIALS,
  ANIMAL_TEMPLATES,
  type EnchantId,
  type PaperId
} from '../data/PaperCatalog';
import { STAGES, STAGE_COUNT, buildDailyStage, type StageDef } from '../data/StageData';
import { SeriesProfileStore } from '../store/SeriesProfileStore';
import { CHAOS_TOSS_STORE_BRIDGE } from '../data/EditionConfig';
import type { ActiveModal, UiActionPayload } from '../input/UiAction';
import {
  CHEERS,
  ITEMS,
  NO_UPGRADES,
  TRAILS,
  UPGRADE_MAX,
  UPGRADE_TRACKS,
  getCosmetic,
  getItem,
  hasUpgrades,
  sanitizeLevels,
  upgradeCost,
  upgradedPaper,
  type CosmeticDef,
  type CosmeticKind,
  type ItemId,
  type ShopTab,
  type UpgradeLevels,
  type UpgradeTrack
} from '../data/PointShop';

export type PlayMode = 'SANDBOX' | 'STAGE' | 'DAILY' | 'REPLAY';

export interface TossCustomSave {
  readonly crumpleLevel: number;
  readonly bestByStage: Readonly<Record<string, number>>;
  /** 紙ごとの強化段階 [重り, 丸め, 止まり] */
  readonly paperLv: Readonly<Record<string, UpgradeLevels>>;
  /** お助け道具の持ち数 */
  readonly items: Readonly<Record<string, number>>;
}

export interface CustomImage {
  readonly canvas: HTMLCanvasElement;
  readonly enchant: EnchantId;
  readonly avg: string;
}

export interface ResultState {
  readonly outcome: TossOutcome;
  readonly throwsUsed: number;
  readonly isNewBest: boolean;
  readonly pointsGained: number;
  readonly shownAt: number;
}

/** 結果が出てから次の投げ（またはリザルト）までの間（演出を見せる時間） */
const AFTER_RESOLVE_FRAMES = 66;

export class TossViewModel {
  public readonly profile = new SeriesProfileStore<TossCustomSave>({
    gameId: 'chaos-toss',
    initialPoints: 0,
    maxStages: STAGE_COUNT,
    defaultEquippedMap: { paper: 'tissue', animal: 'plain' },
    defaultUnlockedIds: ['paper:tissue', 'animal:plain', 'trail:chalk', 'cheer:basic'],
    defaultCustom: { crumpleLevel: 1, bestByStage: {}, paperLv: {}, items: {} }
  });
  public readonly replay = new TossReplay();
  public readonly bridge = CHAOS_TOSS_STORE_BRIDGE;

  public mode: PlayMode = 'SANDBOX';
  public stageIndex = 0;
  public stage: StageDef = STAGES[0];
  public dailySeed: number | null = null;
  public sim: TossSim;
  /** ステージ開始からのフレーム数（風の位相・リプレイの時刻） */
  public stageFrame = 0;
  public throwsUsed = 0;
  public result: ResultState | null = null;
  public modal: ActiveModal = 'NONE';
  public upgradeReason = '';
  public researchMode = false;
  public customImage: CustomImage | null = null;
  public toast: { text: string; at: number } | null = null;
  /** ショップの紙の何ページ目か */
  public shopPage = 0;
  /** ショップのタブ（紙／強化／道具／見た目） */
  public shopTab: ShopTab = 'paper';
  /** 次の1投に凪の札を使う */
  public calmArmed = false;
  /** 次の1投に軌道ガイドを使う */
  public guideArmed = false;
  /** このステージで「もう1投」を使った回数 */
  public bonusThrows = 0;
  /** 画面全体の時計（秒・演出用） */
  public clock = 0;
  /** このフレームの物理イベント（描画・音用） */
  public frameEvents: TossEvent[] = [];
  /** ステージ開始カードの表示開始時刻 */
  public stageCardAt = 0;
  public stageClearedFlash = 0;

  private resolveWait = -1;
  private accum = 0;
  private replayQueue: TossReplayPayload['t'][number][] = [];
  private lastOutcome: TossOutcome | null = null;
  /** 結果処理済みの sim（同じ投てきを二重に数えない） */
  private handledSim: TossSim | null = null;

  public constructor() {
    this.sim = this.makeSim();
  }

  // ---------------------------------------------------------------------------
  // 装備
  // ---------------------------------------------------------------------------
  public get paperId(): PaperId {
    return getPaper(this.profile.getState().equippedMap.paper ?? 'tissue').id;
  }

  public get animalId(): string {
    return getAnimal(this.profile.getState().equippedMap.animal ?? 'plain').id;
  }

  /** 手元の紙の今の形（投げるたびに新しい平らな紙になる） */
  public shape: CrumpleShape = FLAT_SHEET;
  /** 最後に紙を押した時刻（演出用） */
  public lastSqueezeAt = -99;

  public owns(kind: 'paper' | 'animal' | CosmeticKind, id: string): boolean {
    return this.profile.getState().unlockedIds.includes(`${kind}:${id}`);
  }

  public isAvailableInEdition(kind: 'paper' | 'animal', id: string): boolean {
    return this.bridge.isShopItemAvailable(kind, id);
  }

  /** 紙の強化段階 */
  public paperLevels(id: string = this.paperId): UpgradeLevels {
    return sanitizeLevels(this.profile.getState().custom.paperLv?.[id] ?? NO_UPGRADES);
  }

  public itemCount(id: ItemId): number {
    return Math.max(0, Math.floor(this.profile.getState().custom.items?.[id] ?? 0));
  }

  public get trail(): CosmeticDef {
    return getCosmetic('trail', this.profile.getState().equippedMap.trail);
  }

  public get cheer(): CosmeticDef {
    return getCosmetic('cheer', this.profile.getState().equippedMap.cheer);
  }

  public currentLoadout(): Loadout {
    return {
      paper: upgradedPaper(getPaper(this.paperId), this.paperLevels()),
      calm: this.calmArmed,
      animal: getAnimal(this.animalId),
      crumple: this.shape.t,
      lop: this.shape.l,
      flat: this.shape.f,
      enchant: this.customImage?.enchant ?? null
    };
  }

  private makeSim(loadout: Loadout = this.currentLoadout()): TossSim {
    return new TossSim(this.stage, loadout, this.throwsUsed + 1, this.stageFrame * TOSS.DT);
  }

  /** 投げる前（ready）なら装備変更をすぐ反映 */
  private refreshReadySim(): void {
    if (this.sim.phase === 'ready') this.sim = this.makeSim();
  }

  /** このステージで投げられる回数（3投＋もう1投） */
  public get maxThrows(): number {
    return TOSS.THROWS_PER_STAGE + this.bonusThrows;
  }

  public get throwsLeft(): number {
    return this.mode === 'SANDBOX' ? Infinity : this.maxThrows - this.throwsUsed;
  }

  public get canAim(): boolean {
    return this.modal === 'NONE' && !this.result && this.mode !== 'REPLAY' && this.sim.phase === 'ready' && this.resolveWait < 0;
  }

  public get unlockedStage(): number {
    return this.profile.getState().unlockedStage;
  }

  // ---------------------------------------------------------------------------
  // ステージ
  // ---------------------------------------------------------------------------
  public enterSandbox(): void {
    this.mode = 'SANDBOX';
    this.loadStage(STAGES[0], 0, null);
  }

  public startStage(index: number): boolean {
    const n = index + 1;
    if (!this.bridge.isStageAvailable(n)) {
      this.openUpgrade('STAGE');
      return false;
    }
    if (n > this.unlockedStage) return false;
    this.mode = 'STAGE';
    this.loadStage(STAGES[index], index, null);
    return true;
  }

  public startDaily(dateKey = DailyChallengeEngine.formatLocalDateKey()): void {
    const seed = hashStringFNV1a(`${dateKey}:chaos-toss`);
    this.mode = 'DAILY';
    this.loadStage(buildDailyStage(seed), -1, seed);
  }

  private loadStage(stage: StageDef, index: number, dailySeed: number | null): void {
    this.stage = stage;
    this.stageIndex = index;
    this.dailySeed = dailySeed;
    this.stageFrame = 0;
    this.throwsUsed = 0;
    this.bonusThrows = 0;
    this.result = null;
    this.resolveWait = -1;
    this.lastOutcome = null;
    this.modal = 'NONE';
    this.shape = FLAT_SHEET;
    this.sim = this.makeSim();
    this.stageCardAt = this.clock;
    if (this.mode !== 'REPLAY') this.replay.begin(index, dailySeed);
  }

  public retry(): void {
    if (this.mode === 'REPLAY') {
      this.enterSandbox();
      return;
    }
    if (this.mode === 'DAILY' && this.dailySeed !== null) {
      this.mode = 'DAILY';
      this.loadStage(this.stage, -1, this.dailySeed);
    } else if (this.mode === 'STAGE') {
      this.loadStage(this.stage, this.stageIndex, null);
    } else {
      this.enterSandbox();
    }
  }

  public next(): void {
    if (this.mode === 'STAGE' && this.stageIndex + 1 < STAGE_COUNT && this.stageIndex + 1 < this.unlockedStage) {
      this.startStage(this.stageIndex + 1);
    } else {
      this.enterSandbox();
    }
  }

  // ---------------------------------------------------------------------------
  // 投げる
  // ---------------------------------------------------------------------------
  /** dx, dy は 960×540 論理ピクセルでのドラッグ量 */
  public release(dx: number, dy: number): boolean {
    if (!this.canAim) return false;
    const lo = this.currentLoadout();
    // 装備が ready 中に変わっている可能性があるので作り直してから投げる
    this.sim = this.makeSim(lo);
    const ok = this.sim.throwBall({ dx, dy });
    if (ok) {
      const lv = this.paperLevels();
      this.replay.record({
        p: lo.paper.id,
        a: lo.animal.id,
        s: packShape(this.shape),
        e: lo.enchant,
        ...(hasUpgrades(lv) ? { u: lv } : {}),
        ...(lo.calm ? { w: 1 as const } : {}),
        x: dx,
        y: dy,
        f: this.stageFrame
      });
      // 道具は投げた時点で使い切る
      if (this.calmArmed) this.consumeItem('calm');
      if (this.guideArmed) this.consumeItem('guide');
      this.calmArmed = false;
      this.guideArmed = false;
    }
    return ok;
  }

  // ---------------------------------------------------------------------------
  // 時間を進める（固定ステップ）
  // ---------------------------------------------------------------------------
  public update(dtSec: number): void {
    this.clock += dtSec;
    this.frameEvents = [];
    if (this.modal !== 'NONE' && this.mode !== 'REPLAY') {
      // モーダル中も風と演出は動かす
    }
    this.accum = Math.min(this.accum + dtSec, 0.25);
    while (this.accum >= TOSS.DT) {
      this.accum -= TOSS.DT;
      this.fixedStep();
    }
    if (this.stageClearedFlash > 0) this.stageClearedFlash = Math.max(0, this.stageClearedFlash - dtSec);
  }

  private fixedStep(): void {
    // リプレイ：記録された時刻に同じ入力で投げる
    if (this.mode === 'REPLAY' && this.sim.phase === 'ready' && this.resolveWait < 0 && this.replayQueue.length > 0) {
      const t = this.replayQueue[0];
      if (this.stageFrame >= t.f) {
        this.replayQueue.shift();
        const sh = unpackShape(t.s) ?? shapeFromLegacyLevel(t.c ?? 1);
        this.shape = sh;
        const lo: Loadout = {
          paper: upgradedPaper(getPaper(t.p), sanitizeLevels(t.u)),
          calm: t.w === 1,
          animal: getAnimal(t.a),
          crumple: sh.t,
          lop: sh.l,
          flat: sh.f,
          enchant: (t.e as EnchantId | null) ?? null
        };
        this.sim = this.makeSim(lo);
        this.sim.throwBall({ dx: t.x, dy: t.y });
      }
    }

    this.sim.step();
    this.stageFrame++;
    if (this.sim.events.length) this.frameEvents.push(...this.sim.events);

    if (this.sim.phase === 'resolved' && this.resolveWait < 0 && this.sim.outcome && this.handledSim !== this.sim) {
      this.handledSim = this.sim;
      this.lastOutcome = this.sim.outcome;
      this.throwsUsed++;
      this.resolveWait = AFTER_RESOLVE_FRAMES;
    }
    if (this.resolveWait >= 0) {
      this.resolveWait--;
      if (this.resolveWait < 0) this.afterResolve();
    }
  }

  private afterResolve(): void {
    const out = this.lastOutcome;
    if (!out) return;
    if (this.mode === 'SANDBOX') {
      this.throwsUsed = 0;
      this.shape = FLAT_SHEET;
      this.sim = this.makeSim();
      return;
    }
    const outOfThrows = this.mode === 'REPLAY' ? this.replayQueue.length === 0 : this.throwsUsed >= this.maxThrows;
    if (out.success || outOfThrows) {
      this.finishStage(out);
      return;
    }
    this.shape = FLAT_SHEET;
    this.sim = this.makeSim();
  }

  private finishStage(out: TossOutcome): void {
    let isNewBest = false;
    let gained = 0;
    if (this.mode === 'STAGE' && out.success) {
      const key = String(this.stageIndex);
      const prev = this.profile.getState().custom.bestByStage[key] ?? 0;
      isNewBest = out.score > prev;
      gained = out.score;
      this.profile.update((p) => ({
        ...p,
        points: p.points + gained,
        highScore: Math.max(p.highScore, out.score),
        unlockedStage: Math.max(p.unlockedStage, Math.min(STAGE_COUNT, this.stageIndex + 2)),
        clearedStages: p.clearedStages.includes(this.stageIndex) ? p.clearedStages : [...p.clearedStages, this.stageIndex],
        custom: { ...p.custom, bestByStage: { ...p.custom.bestByStage, [key]: Math.max(prev, out.score) } }
      }));
      this.stageClearedFlash = 1.2;
    } else if (this.mode === 'DAILY' && out.success) {
      gained = out.score;
      this.profile.addPoints(gained);
      isNewBest = this.profile.recordDailyScore(DailyChallengeEngine.formatLocalDateKey(), out.score, false);
    }
    this.result = { outcome: out, throwsUsed: this.throwsUsed, isNewBest, pointsGained: gained, shownAt: this.clock };
  }

  // ---------------------------------------------------------------------------
  // リプレイ（?replay=）
  // ---------------------------------------------------------------------------
  public startReplay(p: TossReplayPayload): void {
    this.mode = 'REPLAY';
    const stage = p.d !== null ? buildDailyStage(p.d) : STAGES[Math.max(0, Math.min(STAGE_COUNT - 1, p.st))];
    this.loadStage(stage, p.d !== null ? -1 : p.st, p.d);
    this.replayQueue = [...p.t];
    // 共有用に同じ内容を記録しておく
    this.replay.begin(this.stageIndex, p.d);
    p.t.forEach((t) => this.replay.record(t));
  }

  // ---------------------------------------------------------------------------
  // ショップ・装備
  // ---------------------------------------------------------------------------
  public selectPaper(id: string): void {
    if (!this.owns('paper', id)) return;
    this.profile.update((p) => ({ ...p, equippedMap: { ...p.equippedMap, paper: id } }));
    // 紙を選び直したら取り込んだ画像は外す（画像が残っていると選んだ紙の柄が見えないため）
    this.customImage = null;
    if (this.sim.phase === 'ready') this.shape = FLAT_SHEET;
    this.refreshReadySim();
  }

  public buyPaper(id: string): 'BOUGHT' | 'EQUIPPED' | 'LOCKED_EDITION' | 'NO_POINTS' {
    if (!this.isAvailableInEdition('paper', id)) {
      this.openUpgrade('PAPER');
      return 'LOCKED_EDITION';
    }
    if (this.owns('paper', id)) {
      this.selectPaper(id);
      return 'EQUIPPED';
    }
    const cost = getPaper(id).cost;
    if (this.profile.getState().points < cost) return 'NO_POINTS';
    this.profile.update((p) => ({
      ...p,
      points: p.points - cost,
      unlockedIds: [...p.unlockedIds, `paper:${id}`],
      equippedMap: { ...p.equippedMap, paper: id }
    }));
    this.customImage = null;
    if (this.sim.phase === 'ready') this.shape = FLAT_SHEET;
    this.refreshReadySim();
    return 'BOUGHT';
  }

  public selectAnimal(id: string): void {
    if (!this.isAvailableInEdition('animal', id)) {
      this.openUpgrade('ANIMAL');
      return;
    }
    // 動物用紙は本編では無料で使える
    this.profile.update((p) => ({
      ...p,
      unlockedIds: p.unlockedIds.includes(`animal:${id}`) ? p.unlockedIds : [...p.unlockedIds, `animal:${id}`],
      equippedMap: { ...p.equippedMap, animal: id }
    }));
    this.customImage = null;
    this.refreshReadySim();
  }

  /**
   * 手元の紙をぎゅっと1回押す（u,v は紙の中心からの位置 −1〜+1）。
   * 押せたら true（音と演出のため）。
   */
  public squeezeSheet(u: number, v: number): boolean {
    if (!this.canAim) return false;
    const next = squeeze(this.shape, u, v, getPaper(this.paperId));
    if (next === this.shape) return false;
    this.shape = next;
    this.lastSqueezeAt = this.clock;
    this.refreshReadySim();
    return true;
  }

  /** 丸めた紙を捨てて新しい平らな紙にする */
  public newSheet(): void {
    if (!this.canAim) return;
    this.shape = FLAT_SHEET;
    this.refreshReadySim();
  }

  public setCustomImage(img: CustomImage | null): void {
    this.customImage = img;
    this.refreshReadySim();
  }

  public openUpgrade(reason: string): void {
    this.upgradeReason = reason;
    this.modal = 'UPGRADE';
  }

  // ---------------------------------------------------------------------------
  // ポイントの使い道：強化・道具・着せ替え
  // ---------------------------------------------------------------------------
  private spend(cost: number): boolean {
    if (this.profile.getState().points < cost) {
      this.showToast('PT ✕');
      return false;
    }
    return true;
  }

  /** 今の紙の強化を 1段階上げる */
  public buyUpgrade(track: UpgradeTrack): 'BOUGHT' | 'MAX' | 'NOT_OWNED' | 'NO_POINTS' {
    const id = this.paperId;
    if (!this.owns('paper', id)) return 'NOT_OWNED';
    const def = UPGRADE_TRACKS.find((t) => t.id === track);
    if (!def) return 'MAX';
    const lv = this.paperLevels(id);
    if (lv[def.index] >= UPGRADE_MAX) return 'MAX';
    const cost = upgradeCost(getPaper(id), lv[def.index]);
    if (!this.spend(cost)) return 'NO_POINTS';
    const next = [...lv] as [number, number, number];
    next[def.index]++;
    this.profile.update((p) => ({
      ...p,
      points: p.points - cost,
      custom: { ...p.custom, paperLv: { ...(p.custom.paperLv ?? {}), [id]: next } }
    }));
    this.refreshReadySim();
    return 'BOUGHT';
  }

  public buyItem(id: ItemId): 'BOUGHT' | 'FULL' | 'NO_POINTS' {
    const def = getItem(id);
    if (this.itemCount(id) >= def.max) return 'FULL';
    if (!this.spend(def.cost)) return 'NO_POINTS';
    this.profile.update((p) => ({
      ...p,
      points: p.points - def.cost,
      custom: { ...p.custom, items: { ...(p.custom.items ?? {}), [id]: (p.custom.items?.[id] ?? 0) + 1 } }
    }));
    return 'BOUGHT';
  }

  private consumeItem(id: ItemId): void {
    this.profile.update((p) => ({
      ...p,
      custom: { ...p.custom, items: { ...(p.custom.items ?? {}), [id]: Math.max(0, (p.custom.items?.[id] ?? 0) - 1) } }
    }));
  }

  /** 凪の札・軌道ガイドを次の1投に使う／やめる（投げるまで減らない） */
  public toggleItem(id: 'calm' | 'guide'): void {
    if (!this.canAim) return;
    if (id === 'calm') {
      this.calmArmed = !this.calmArmed && this.itemCount('calm') > 0;
      this.refreshReadySim();
    } else {
      this.guideArmed = !this.guideArmed && this.itemCount('guide') > 0;
    }
  }

  /** 失敗で終わったステージを「もう1投」で続ける */
  public get canUseExtraThrow(): boolean {
    return (
      (this.mode === 'STAGE' || this.mode === 'DAILY') &&
      !!this.result &&
      !this.result.outcome.success &&
      this.itemCount('extra') > 0
    );
  }

  public useExtraThrow(): boolean {
    if (!this.canUseExtraThrow) return false;
    this.consumeItem('extra');
    this.bonusThrows++;
    this.result = null;
    this.shape = FLAT_SHEET;
    this.sim = this.makeSim();
    return true;
  }

  /** 着せ替えを買う（持っていれば着ける） */
  public buyCosmetic(kind: CosmeticKind, id: string): 'BOUGHT' | 'EQUIPPED' | 'LOCKED_EDITION' | 'NO_POINTS' {
    const def = (kind === 'trail' ? TRAILS : CHEERS).find((c) => c.id === id);
    if (!def) return 'EQUIPPED';
    if (!this.isCosmeticAvailable(def)) {
      this.openUpgrade('LOOK');
      return 'LOCKED_EDITION';
    }
    if (this.owns(kind, id)) {
      this.profile.update((p) => ({ ...p, equippedMap: { ...p.equippedMap, [kind]: id } }));
      return 'EQUIPPED';
    }
    if (!this.spend(def.cost)) return 'NO_POINTS';
    this.profile.update((p) => ({
      ...p,
      points: p.points - def.cost,
      unlockedIds: [...p.unlockedIds, `${kind}:${id}`],
      equippedMap: { ...p.equippedMap, [kind]: id }
    }));
    return 'BOUGHT';
  }

  public isCosmeticAvailable(def: CosmeticDef): boolean {
    return def.inWebTrial || !this.bridge.IS_WEB_DEMO;
  }

  /** 軌道ガイド：今のねらいで投げたらどう飛ぶか（同じ物理をその場で先に回す） */
  private guideCache: { key: string; pts: Array<{ x: number; y: number; z: number }> } | null = null;
  public previewPath(dx: number, dy: number): ReadonlyArray<{ x: number; y: number; z: number }> {
    if (!this.guideArmed || !this.canAim) return [];
    const key = `${Math.round(dx)},${Math.round(dy)},${this.stageFrame >> 2},${this.shape.t},${this.shape.l},${this.shape.f},${this.paperId}`;
    if (this.guideCache?.key === key) return this.guideCache.pts;
    const sim = this.makeSim(this.currentLoadout());
    const pts: Array<{ x: number; y: number; z: number }> = [];
    if (sim.throwBall({ dx, dy })) {
      for (let i = 0; i < 60 * 4 && sim.phase === 'flying'; i++) {
        sim.step();
        const b = sim.balls[0];
        if (i % 3 === 0 && b) pts.push({ x: b.x, y: b.y, z: b.z });
      }
    }
    this.guideCache = { key, pts };
    return pts;
  }

  public get itemsList() {
    return ITEMS;
  }

  public showToast(text: string): void {
    this.toast = { text, at: this.clock };
  }

  /** WEB試遊で使える紙だけ／本編は全部 */
  public get shopPapers() {
    return PAPER_MATERIALS;
  }

  public get shopAnimals() {
    return ANIMAL_TEMPLATES;
  }

  // ---------------------------------------------------------------------------
  // UI アクション
  // ---------------------------------------------------------------------------
  public dispatch(a: UiActionPayload): void {
    switch (a.type) {
      case 'NAVIGATE':
        this.enterSandbox();
        break;
      case 'OPEN_MODAL':
        if (a.modal === 'RESEARCH') this.researchMode = !this.researchMode;
        else this.modal = a.modal;
        break;
      case 'CLOSE_MODAL':
        this.modal = 'NONE';
        break;
      case 'OPEN_UPGRADE_MODAL':
        this.openUpgrade(a.reason);
        break;
      case 'OPEN_DOWNLOAD_URL':
        this.bridge.openDownloadSection();
        break;
      case 'OPEN_DONATE_URL':
        this.bridge.openDonatePage();
        break;
      case 'TOGGLE_RESEARCH':
      case 'TOGGLE_CALLOUTS':
        this.researchMode = !this.researchMode;
        break;
      case 'SELECT_STAGE':
        this.startStage(a.stageIndex);
        break;
      case 'START_DAILY':
        this.startDaily();
        break;
      case 'SELECT_PAPER':
        this.selectPaper(a.paperId);
        break;
      case 'BUY_PAPER': {
        const r = this.buyPaper(a.paperId);
        if (r === 'NO_POINTS') this.showToast('PT ✕');
        break;
      }
      case 'SHOP_PAGE':
        this.shopPage = Math.max(0, this.shopPage + a.delta);
        break;
      case 'SHOP_TAB':
        this.shopTab = a.tab;
        this.shopPage = 0;
        break;
      case 'BUY_UPGRADE':
        this.buyUpgrade(a.track);
        break;
      case 'BUY_ITEM': {
        const r = this.buyItem(a.itemId);
        if (r === 'FULL') this.showToast('MAX');
        break;
      }
      case 'TOGGLE_ITEM':
        this.toggleItem(a.itemId);
        break;
      case 'USE_EXTRA_THROW':
        this.useExtraThrow();
        break;
      case 'BUY_COSMETIC':
        this.buyCosmetic(a.kind, a.id);
        break;
      case 'NEW_SHEET':
        this.newSheet();
        break;
      case 'SELECT_ANIMAL':
        this.selectAnimal(a.animalId);
        break;
      case 'RETRY_STAGE':
        this.retry();
        break;
      case 'NEXT_STAGE':
        this.next();
        break;
      default:
        // TOGGLE_MUTE / FULLSCREEN / SHARE / GIF / IMPORT_IMAGE は main.ts（DOM 側）で処理
        break;
    }
  }
}
