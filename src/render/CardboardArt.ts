/**
 * 段ボール立て看板に印刷するイラスト（コードで描く。外部画像ゼロ）
 * シリーズ方針：人物・お邪魔キャラは「イラストを貼ったペラペラの段ボール」。
 * ここでは透明背景のキャンバスに絵だけを描き、段ボールの縁・白フチは CardboardCompositor が付ける。
 * 実在の製品・キャラクターに寄せない汎用デザイン。
 */
import { createOffscreen } from './fx/TextureKit';
import { CardboardCompositor } from './fx/CardboardCutout';

export type CardboardArtKind = 'cat' | 'catPaw' | 'roomba' | 'ufo' | 'fan' | 'kidA' | 'kidB' | 'hand';

const INK = '#2a2420';

function outline(ctx: CanvasRenderingContext2D, w = 4): void {
  ctx.lineWidth = w;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function blob(ctx: CanvasRenderingContext2D, fill: string, f: () => void, w = 4): void {
  ctx.beginPath();
  f();
  ctx.fillStyle = fill;
  ctx.fill();
  outline(ctx, w);
}

/** 猫（箱座り・正面）。256×256 */
function drawCat(ctx: CanvasRenderingContext2D): void {
  // 段ボール箱（猫は箱に入っている）
  blob(ctx, '#d9b27c', () => ctx.rect(36, 150, 184, 92));
  ctx.beginPath();
  ctx.moveTo(36, 150);
  ctx.lineTo(14, 128);
  ctx.lineTo(70, 128);
  ctx.lineTo(80, 150);
  ctx.moveTo(220, 150);
  ctx.lineTo(242, 128);
  ctx.lineTo(186, 128);
  ctx.lineTo(176, 150);
  ctx.fillStyle = '#c99c62';
  ctx.fill();
  outline(ctx, 4);
  ctx.fillStyle = 'rgba(42,36,32,0.55)';
  ctx.font = '900 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('みかん', 128, 212);
  // 体
  blob(ctx, '#f0a64a', () => ctx.ellipse(128, 140, 66, 40, 0, Math.PI, 0));
  // 頭
  blob(ctx, '#f0a64a', () => ctx.ellipse(128, 94, 62, 54, 0, 0, Math.PI * 2));
  // 耳
  for (const s of [-1, 1]) {
    blob(ctx, '#f0a64a', () => {
      ctx.moveTo(128 + s * 26, 50);
      ctx.lineTo(128 + s * 54, 22);
      ctx.lineTo(128 + s * 60, 70);
      ctx.closePath();
    });
    ctx.beginPath();
    ctx.moveTo(128 + s * 34, 52);
    ctx.lineTo(128 + s * 51, 34);
    ctx.lineTo(128 + s * 54, 62);
    ctx.closePath();
    ctx.fillStyle = '#f7c7b5';
    ctx.fill();
  }
  // しま
  ctx.strokeStyle = '#c4702a';
  ctx.lineWidth = 6;
  for (const x of [-18, 0, 18]) {
    ctx.beginPath();
    ctx.moveTo(128 + x, 44);
    ctx.lineTo(128 + x * 0.8, 62);
    ctx.stroke();
  }
  // 目（半目でこちらを見ている）
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(128 + s * 24, 92, 13, 9, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f9e27a';
    ctx.fill();
    outline(ctx, 3);
    ctx.beginPath();
    ctx.ellipse(128 + s * 24, 92, 3.5, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(128 + s * 10, 86);
    ctx.lineTo(128 + s * 38, 84);
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  // 鼻と口
  ctx.beginPath();
  ctx.moveTo(122, 108);
  ctx.lineTo(134, 108);
  ctx.lineTo(128, 115);
  ctx.closePath();
  ctx.fillStyle = '#e07a7a';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(128, 115);
  ctx.quadraticCurveTo(120, 124, 112, 118);
  ctx.moveTo(128, 115);
  ctx.quadraticCurveTo(136, 124, 144, 118);
  outline(ctx, 3);
  // ひげ
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    for (const dy of [-4, 4]) {
      ctx.beginPath();
      ctx.moveTo(128 + s * 30, 112 + dy);
      ctx.lineTo(128 + s * 70, 106 + dy * 2);
      ctx.stroke();
    }
  }
}

/** 猫の前足（猫パンチ用の別パーツ）。128×64 */
function drawCatPaw(ctx: CanvasRenderingContext2D): void {
  blob(ctx, '#f0a64a', () => {
    ctx.moveTo(6, 38);
    ctx.quadraticCurveTo(40, 16, 96, 22);
    ctx.ellipse(100, 32, 22, 18, 0, -Math.PI / 2, Math.PI / 2);
    ctx.quadraticCurveTo(40, 54, 6, 50);
    ctx.closePath();
  });
  ctx.fillStyle = '#f7c7b5';
  for (const [x, y] of [
    [108, 26],
    [112, 36],
    [104, 44]
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 掃除ロボ（学校の備品。名前は手描きの「そうじ」）。256×128 */
function drawRoomba(ctx: CanvasRenderingContext2D): void {
  blob(ctx, '#3d4a52', () => ctx.ellipse(128, 76, 112, 42, 0, 0, Math.PI * 2));
  blob(ctx, '#56656e', () => ctx.ellipse(128, 64, 104, 36, 0, 0, Math.PI * 2));
  blob(ctx, '#e9e4d8', () => ctx.ellipse(128, 58, 46, 16, 0, 0, Math.PI * 2), 3);
  ctx.fillStyle = INK;
  ctx.font = '900 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('そうじ', 128, 66);
  ctx.beginPath();
  ctx.arc(196, 56, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#e05a47';
  ctx.fill();
  outline(ctx, 2);
  // ブラシ
  ctx.strokeStyle = '#2a2420';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(30 + i * 4, 98);
    ctx.lineTo(18 + i * 2, 116);
    ctx.stroke();
  }
}

/** 学園祭の小道具 UFO（段ボール＋銀紙＋吊り糸）。256×160 */
function drawUfo(ctx: CanvasRenderingContext2D): void {
  // 吊り糸
  ctx.strokeStyle = 'rgba(244,241,234,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(70, 0);
  ctx.lineTo(90, 70);
  ctx.moveTo(186, 0);
  ctx.lineTo(166, 70);
  ctx.stroke();
  // ドーム
  blob(ctx, '#9fe3f5', () => ctx.ellipse(128, 76, 46, 40, 0, Math.PI, 0));
  ctx.beginPath();
  ctx.ellipse(112, 58, 10, 14, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fill();
  // 皿（銀紙）
  blob(ctx, '#c9d2d8', () => ctx.ellipse(128, 92, 120, 30, 0, 0, Math.PI * 2));
  ctx.strokeStyle = 'rgba(120,144,156,0.9)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(30 + i * 24, 84 + (i % 2) * 6);
    ctx.lineTo(42 + i * 24, 98 - (i % 2) * 4);
    ctx.stroke();
  }
  // ライト
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(52 + i * 38, 104, 7, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 ? '#f2b705' : '#e05a47';
    ctx.fill();
    outline(ctx, 2);
  }
  // 懐中電灯（光線の元）
  blob(ctx, '#2f3b40', () => ctx.rect(116, 116, 24, 22), 3);
}

/** 扇風機。192×256 */
function drawFan(ctx: CanvasRenderingContext2D): void {
  // 台
  blob(ctx, '#e9e4d8', () => ctx.ellipse(96, 236, 70, 16, 0, 0, Math.PI * 2));
  blob(ctx, '#e9e4d8', () => ctx.rect(88, 120, 16, 112));
  // ガード
  blob(ctx, '#bcd9e6', () => ctx.arc(96, 86, 80, 0, Math.PI * 2));
  // 羽
  ctx.fillStyle = '#4CC9F0';
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(96, 86);
    ctx.rotate((i / 3) * Math.PI * 2);
    ctx.beginPath();
    ctx.ellipse(0, -38, 18, 34, 0.35, 0, Math.PI * 2);
    ctx.fill();
    outline(ctx, 3);
    ctx.restore();
  }
  // 網
  ctx.strokeStyle = 'rgba(42,36,32,0.55)';
  ctx.lineWidth = 2;
  for (let r = 20; r <= 76; r += 14) {
    ctx.beginPath();
    ctx.arc(96, 86, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(96, 86);
    ctx.lineTo(96 + Math.cos(a) * 80, 86 + Math.sin(a) * 80);
    ctx.stroke();
  }
  blob(ctx, '#e9e4d8', () => ctx.arc(96, 86, 14, 0, Math.PI * 2), 3);
  // スイッチ
  for (let i = 0; i < 3; i++) blob(ctx, i === 2 ? '#e05a47' : '#b8c4be', () => ctx.rect(62 + i * 24, 226, 16, 8), 2);
}

/** 見物するクラスメイト（上半身）。192×256 */
function drawKid(ctx: CanvasRenderingContext2D, variant: 'A' | 'B'): void {
  const shirt = variant === 'A' ? '#3b5d8f' : '#2f2f3a';
  const hair = variant === 'A' ? '#2a2420' : '#5a3a22';
  // 体（制服）
  blob(ctx, shirt, () => {
    ctx.moveTo(26, 256);
    ctx.quadraticCurveTo(30, 150, 96, 146);
    ctx.quadraticCurveTo(162, 150, 166, 256);
    ctx.closePath();
  });
  // 襟
  blob(ctx, '#f4f1ea', () => {
    ctx.moveTo(70, 150);
    ctx.lineTo(96, 188);
    ctx.lineTo(122, 150);
    ctx.closePath();
  }, 3);
  if (variant === 'A') {
    blob(ctx, '#e05a47', () => {
      ctx.moveTo(90, 160);
      ctx.lineTo(102, 160);
      ctx.lineTo(96, 196);
      ctx.closePath();
    }, 2);
  }
  // 首・顔
  blob(ctx, '#f2cfa8', () => ctx.rect(84, 128, 24, 24), 3);
  blob(ctx, '#f6d7b3', () => ctx.ellipse(96, 92, 50, 54, 0, 0, Math.PI * 2));
  // 髪
  blob(ctx, hair, () => {
    if (variant === 'A') {
      ctx.moveTo(44, 96);
      ctx.quadraticCurveTo(40, 30, 96, 32);
      ctx.quadraticCurveTo(152, 30, 148, 96);
      ctx.quadraticCurveTo(130, 60, 96, 62);
      ctx.quadraticCurveTo(62, 60, 44, 96);
    } else {
      ctx.moveTo(40, 130);
      ctx.quadraticCurveTo(30, 28, 96, 30);
      ctx.quadraticCurveTo(162, 28, 152, 130);
      ctx.lineTo(140, 130);
      ctx.quadraticCurveTo(144, 66, 96, 64);
      ctx.quadraticCurveTo(48, 66, 52, 130);
    }
    ctx.closePath();
  });
  // 目（じっと見ている）
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(96 + s * 18, 96, 5, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
  }
  // 口
  ctx.beginPath();
  if (variant === 'A') ctx.arc(96, 118, 7, 0, Math.PI);
  else {
    ctx.moveTo(88, 120);
    ctx.lineTo(104, 120);
  }
  outline(ctx, 3);
  // ほっぺ
  ctx.fillStyle = 'rgba(224,90,71,0.25)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(96 + s * 32, 110, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** プレイヤーの手（手前、紙くずを持つ）。256×192 */
function drawHand(ctx: CanvasRenderingContext2D): void {
  // 袖
  blob(ctx, '#2f2f3a', () => {
    ctx.moveTo(40, 192);
    ctx.lineTo(70, 110);
    ctx.lineTo(150, 120);
    ctx.lineTo(140, 192);
    ctx.closePath();
  });
  blob(ctx, '#f4f1ea', () => {
    ctx.moveTo(66, 118);
    ctx.lineTo(72, 100);
    ctx.lineTo(154, 110);
    ctx.lineTo(150, 128);
    ctx.closePath();
  }, 3);
  // 手
  blob(ctx, '#f2cfa8', () => {
    ctx.moveTo(76, 104);
    ctx.quadraticCurveTo(70, 50, 110, 40);
    ctx.quadraticCurveTo(170, 30, 196, 70);
    ctx.quadraticCurveTo(204, 96, 172, 100);
    ctx.quadraticCurveTo(160, 116, 150, 112);
    ctx.closePath();
  });
  ctx.beginPath();
  ctx.moveTo(130, 54);
  ctx.quadraticCurveTo(150, 60, 160, 80);
  ctx.moveTo(150, 46);
  ctx.quadraticCurveTo(170, 54, 182, 72);
  outline(ctx, 3);
}

const ART_SIZE: Record<CardboardArtKind, [number, number]> = {
  cat: [256, 256],
  catPaw: [128, 64],
  roomba: [256, 128],
  ufo: [256, 160],
  fan: [192, 256],
  kidA: [192, 256],
  kidB: [192, 256],
  hand: [256, 192]
};

export function artSize(kind: CardboardArtKind): [number, number] {
  return ART_SIZE[kind];
}

/** 透明背景のキャンバスへ絵を描く */
export function paintArt(ctx: CanvasRenderingContext2D, kind: CardboardArtKind): void {
  ctx.save();
  switch (kind) {
    case 'cat':
      drawCat(ctx);
      break;
    case 'catPaw':
      drawCatPaw(ctx);
      break;
    case 'roomba':
      drawRoomba(ctx);
      break;
    case 'ufo':
      drawUfo(ctx);
      break;
    case 'fan':
      drawFan(ctx);
      break;
    case 'kidA':
      drawKid(ctx, 'A');
      break;
    case 'kidB':
      drawKid(ctx, 'B');
      break;
    case 'hand':
      drawHand(ctx);
      break;
  }
  ctx.restore();
}

const PAD = 14;
const spriteCache = new Map<CardboardArtKind, HTMLCanvasElement>();
let compositor: CardboardCompositor | null = null;

/**
 * 段ボール立て看板のスプライト（Canvas 2D 版で使う）。一度だけ合成してキャッシュする。
 * 戻り値のキャンバスは絵の周りに PAD px の余白を持つ。
 */
export function cardboardSprite(kind: CardboardArtKind): HTMLCanvasElement {
  const hit = spriteCache.get(kind);
  if (hit) return hit;
  const [w, h] = ART_SIZE[kind];
  const art = createOffscreen(w + PAD * 2, h + PAD * 2);
  art.ctx.translate(PAD, PAD);
  paintArt(art.ctx, kind);
  const out = createOffscreen(w + PAD * 2, h + PAD * 2 + 6);
  compositor = compositor ?? new CardboardCompositor(0.5);
  compositor.compose(out.ctx, art.canvas, { margin: 5, rim: 3, thickness: 4 });
  spriteCache.set(kind, out.canvas);
  return out.canvas;
}

export const SPRITE_PAD = PAD;
