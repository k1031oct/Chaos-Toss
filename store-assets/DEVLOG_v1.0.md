# DevLog — CHAOS TOSS 1.0 リリース（itch.io の Devlog にそのまま貼れます）

**タイトル案**: CHAOS TOSS 1.0 — 扇風機が敵になる紙くず投げ / The fan is the enemy

**種類**: Major Update（初回リリース）

---

## 日本語

SURREAL SCHOOL LAB シリーズの第2弾、**CHAOS TOSS** を公開しました。

丸めた紙を、3投以内に「的」へ投げ込むだけのゲームです。的は焼却炉、保健室の座布団、揚げ物実習中の鍋、学園祭のUFOが浮かぶ用水路、修学旅行の布団。

### 作るときに決めたこと

- **風は「演出」ではなく「物」にする**
  扇風機は飾りではなく、風を出す場所として計算しています。扇風機に近いほど強く、離れるほど弱い。だから同じ投げ方でも、通る場所によって曲がり方が変わります。炎と油の上には上昇気流、用水路には流れがあります。研究モード（🔬）を押すと、この空気の流れが矢印で見えます。
- **同じ入力なら、必ず同じ結果**
  物理は 1/60 秒の固定ステップで、乱数を使っていません。そのおかげで「リプレイURL」に入っているのは投げた強さと向きだけですが、開いた人の画面でもまったく同じ軌道・同じ点数になります。
- **文字で説明しない**
  ルールは記号（🔥 に入れる／◎ に止める）と、残り投数の丸3つだけ。遊び方の画面も絵です。
- **お邪魔キャラは段ボール**
  RULER FLICK と同じく、猫もロボット掃除機もUFOも見物のクラスメイトも、イラストを貼った段ボールの板です。

### 版の違い

- ブラウザ版：5ステージ、紙4種（ティッシュ・新聞紙・和紙・画用紙）
- Windows版（無料）：紙7種（クッキングシート・金の折り紙・アルミホイルを追加）、動物の折り紙、好きな画像を丸めて投げる機能

基本無料で、寄付で応援していただけるとシリーズの続きが早く出ます。次は第3弾 DROP GOLF の予定です。

---

## English

**CHAOS TOSS**, the second game in the SURREAL SCHOOL LAB series, is out.

Crumple a sheet of paper and get it into the target in three throws or fewer: an incinerator, a cushion in the nurse's office, a frying pan mid-cooking-class, a canal under a school-festival UFO, and a futon that the whole class is watching.

**What drove the design**

- **Wind is a thing, not an effect.** The desk fan is simulated as a wind source: strong up close, fading with distance. Flames and hot oil create updrafts, and the canal drags things sideways. Press 🔬 to see the airflow.
- **Same input, same result.** Fixed 1/60 s physics with no randomness. A replay URL only stores how hard and in which direction you threw, yet your friend sees the exact same flight and score.
- **No text rules.** Symbols (🔥 burn it, ◎ stop on it), three dots for your remaining throws, and a picture-only how-to.
- **Cardboard troublemakers.** The cat, the robot vacuum, the UFO and the onlookers are all cardboard cutouts, same as in RULER FLICK.

Browser: 5 stages, 4 papers. Windows (free): 7 papers, animal origami papers, and crumple-your-own-image.

Free to play, donations welcome. Next up: DROP GOLF (#03).
