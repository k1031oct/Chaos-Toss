/**
 * CHAOS TOSS 物理定数（プロトタイプ値。仕様書 §4）
 * 数値はすべて初期値。調整はこのファイルだけで行う。
 */
export const TOSS = {
  /** 固定タイムステップ */
  DT: 1 / 60,
  GRAVITY: 9.4,
  /** 1投の最大飛行時間（これを超えたら 1投消費）。仕様書 T6 の 6 秒保証 */
  MAX_FLIGHT_SEC: 6,
  /** 1ステージの投数 */
  THROWS_PER_STAGE: 3,

  /** 投げ入力の論理解像度（端末差をなくすため 960×540 基準に正規化） */
  LOGICAL_W: 960,
  LOGICAL_H: 540,
  /** この距離未満のドラッグは投げない（誤タップ防止） */
  MIN_DRAG_PX: 22,

  /**
   * 初速（プロトタイプは最弱でも z≈8 まで飛び、ターゲットに届く強さの幅がほぼ無かったので調整）
   * vx = aimX/(0.42H)·VX_K、vy = VY_BASE + aimUp/(0.38H)·VY_K·boost、vz = VZ_BASE + power·VZ_K
   */
  THROW: { VX_K: 7.5, VY_BASE: 3.2, VY_K: 4.4, VZ_BASE: 3.0, VZ_K: 6.4 },

  /** 紙くずの初期位置（プレイヤーの手元） */
  START: { x: 0.0, y: 1.05, z: 1.55 },

  /** 空気抵抗の係数（0.85·α） */
  DRAG_K: 0.85,
  /** 奥行き方向の抵抗は弱め */
  DRAG_Z_MUL: 0.45,

  /** 扇風機（仕様決定：本当の風の発生源） */
  FAN: {
    x: 4.2,
    y: 1.55,
    z: 6.2,
    /** 画面全体に残る弱い横風（窓の隙間風）の割合 */
    ambientRatio: 0.35,
    /** 扇風機の正面で吹く強さ（横風の基準値に対する倍率） */
    coreRatio: 1.25,
    /** 扇風機の風の太さ（奥行き・高さ方向の広がり） */
    sigmaZ: 3.2,
    sigmaY: 2.6,
    /** 扇風機から遠ざかるほど弱まる距離 */
    reachX: 11
  },

  /** 床で止まったとみなす時間 */
  FLOOR_SETTLE_SEC: 0.5,
  /** 止める系で止まったとみなす時間 */
  PIN_SETTLE_SEC: 0.42,

  /** 猫パンチのクールダウン */
  CAT_COOLDOWN: 1.2,

  /** 場外判定 */
  BOUNDS: { maxZ: 17.5, minZ: -1.0, maxAbsX: 10.5, maxY: 14.0 },
  /** 手元で丸めた形の効き（CrumpleShape） */
  SHAPE: {
    /** 平たさ 1 のとき空気の受け方 ×(1+この値) */
    FLAT_ALPHA: 0.8,
    /** 偏り 1・前進速度 1m/s あたりの横加速度 */
    LOP_K: 0.26,
    /** 平たさ 1 のときのひらひら横揺れの強さ（m/s²）と速さ（rad/s） */
    FLUTTER_K: 2.4,
    FLUTTER_FREQ: 7.3
  },
  /**
   * 回転（角速度ベクトル ω, rad/s）
   *  空気：マグヌス力 a = MAGNUS_K·α·r·(ω × v_相対) と、回転が速いほど増える抵抗 ×(1 + SPIN_DRAG_K·S)
   *        S = r|ω| / |v_相対|（スピン比）。丸まっているほど（締まり t）よく効く。平たい紙はひらひら側で表す
   *  接触：クーロン摩擦。接触点のすべりを止める向きに、|J| ≤ μ·(法線の速度変化) の力積を入れ、回転も同時に変わる
   */
  SPIN: {
    /** 弾いた強さ 0..1 に応じたバックスピン（rad/s） */
    BACK_BASE: 6,
    BACK_K: 14,
    /** 横へ狙った量 −1..+1 に応じた横回転（rad/s） */
    SIDE_K: 9,
    /** 偏った玉は投げると横回転がつく（rad/s） */
    LOP_SIDE: 10,
    MAGNUS_K: 0.16,
    SPIN_DRAG_K: 0.4,
    /** 空気で回転が弱まる速さ（α あたり 1/s） */
    AIR_DECAY: 1.1,
    /** 慣性モーメント I = k·m·r²（中空の球 2/3 と中身の詰まった球 2/5 の間） */
    INERTIA_K: 0.55,
    /** 面の摩擦係数 μ（紙の止まりやすさ grip を掛ける） */
    MU: { floor: 0.42, wall: 0.36, solid: 0.4, cushion: 0.75, bed: 0.65 },
    /** 面の上で転がるときの転がり抵抗（でこぼこの紙玉は大きい, 1/s） */
    ROLL_DECAY: 1.6
  }
} as const;

/** スコア（仕様書 §7） */
export const SCORE = {
  BASE: 120,
  WIND_CURVE: 40,
  WIND_CURVE_THRESHOLD: 2.2,
  NO_BOUNCE: 30,
  FIRST_THROW: 60,
  ENCHANT_MUL: 1.25,
  TARGET_BONUS: {
    flame: 120,
    pan: 140,
    river: 130,
    cushion: 150,
    bedCenter: 200,
    bedEdge: 130,
    bin: 110
  },
  /** 宙に浮いたゴミ箱（バスケットゴール）に入れた */
  HOOP_BONUS: 60,
  WATER_SKIP: 50,
  CAT_SMASH: 50,
  CUSHION_NO_BOUNCE: 50
} as const;
