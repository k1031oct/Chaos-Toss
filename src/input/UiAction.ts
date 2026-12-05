/**
 * CHAOS TOSS の UI アクション（キャンバス上のボタン → ViewModel への指示）
 * SeriesShell（RULER FLICK から流用）が使う型もここで定義する。
 */
export type ActiveModal = 'NONE' | 'SHOP' | 'RESEARCH' | 'TUTORIAL' | 'UPGRADE' | 'STAGES';

export type UiActionPayload =
  | { readonly type: 'NAVIGATE'; readonly route: 'HOME' }
  | { readonly type: 'OPEN_MODAL'; readonly modal: ActiveModal }
  | { readonly type: 'OPEN_UPGRADE_MODAL'; readonly reason: string }
  | { readonly type: 'OPEN_DOWNLOAD_URL' }
  | { readonly type: 'OPEN_DONATE_URL' }
  | { readonly type: 'CLOSE_MODAL' }
  | { readonly type: 'TOGGLE_MUTE' }
  | { readonly type: 'TOGGLE_FULLSCREEN' }
  | { readonly type: 'TOGGLE_CALLOUTS' }
  | { readonly type: 'SHARE_REPLAY_URL' }
  | { readonly type: 'EXPORT_BEST_GIF' }
  | { readonly type: 'SHARE_TO_X' }
  | { readonly type: 'SELECT_STAGE'; readonly stageIndex: number }
  | { readonly type: 'START_DAILY' }
  | { readonly type: 'SELECT_PAPER'; readonly paperId: string }
  | { readonly type: 'BUY_PAPER'; readonly paperId: string }
  | { readonly type: 'NEW_SHEET' }
  | { readonly type: 'SHOP_PAGE'; readonly delta: number }
  | { readonly type: 'SELECT_ANIMAL'; readonly animalId: string }
  | { readonly type: 'IMPORT_IMAGE' }
  | { readonly type: 'RETRY_STAGE' }
  | { readonly type: 'NEXT_STAGE' }
  | { readonly type: 'TOGGLE_RESEARCH' };

export type RegisterHitFn = (x: number, y: number, w: number, h: number, action: UiActionPayload | 'BLOCKED') => void;
