# CHAOS TOSS（SURREAL SCHOOL LAB シリーズ）

紙を丸めて、風（扇風機）を読んで、シュールな学園の的へ投げ込む物理マイクロゲーム。

- 仕様書: `02_企画仕様書_CHAOS_TOSS.md`（元のプロトタイプ: `prototype/`）
- 技術: TypeScript + Vite + Canvas 2D（HUD・演出）+ Three.js（2.5D ワールド）+ Web Audio（音声ファイルなし）
- 物理は固定 1/60 秒・乱数なしの決定論。`?replay=` で同じ投てきを再生できる

## 現在の状態

- itch.io で公開中（WEB 試遊版）
- 最新の更新は 2026-12-26（背景の写実化を main にマージ）

## コマンド

```bash
npm install
npm run dev        # 開発サーバー
npm test           # Vitest
npm run build      # 型チェック + WEB 試遊版（dist/web）
npm run build:win  # Windows 本編（WebView2 ラッパー）
```

## URL パラメータ

- `?gfx=2d` … Three.js を使わず 2D で描く / `?gfx=low` 軽量 3D / `?gfx=high` 高画質を強制（スマホは既定で軽量）
- `?replay=...` … 共有されたリプレイを再生

## 版の違い

- WEB 試遊（itch.io html5）: 5 ステージ、紙 4 種（ティッシュ・新聞紙・和紙・画用紙）
- Windows 本編: 紙 7 種、動物の紙、画像を丸める（画像から特殊効果）
