import { StoreBridge, getSeriesBuildEdition, isWebDemoBuild } from '../store/StoreBridge';
import { PAPER_MATERIALS } from './PaperCatalog';

/** WEB試遊で遊べるステージ数（5ステージ全部） */
export const TRIAL_MAX_STAGE = 5;

export const CHAOS_TOSS_STORE_BRIDGE = new StoreBridge({
  gameId: 'chaos-toss',
  gameTitle: 'CHAOS TOSS',
  seriesNumber: '02/06',
  storeBaseUrl: 'https://k1031oct.itch.io/chaos-toss',
  demoMaxStage: TRIAL_MAX_STAGE,
  demoUnlockedByCategory: {
    paper: new Set(PAPER_MATERIALS.filter((p) => p.inWebTrial).map((p) => p.id)),
    animal: new Set(['plain'])
  },
  fullFeaturesList: ['🧻×7', '🦢🐸🐧🐱', '🖼️✨', '🪟 60fps']
});

export function isWebTrial(): boolean {
  return isWebDemoBuild();
}

export function editionLabel(): string {
  return getSeriesBuildEdition();
}
