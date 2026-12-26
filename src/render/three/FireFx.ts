import * as THREE from 'three';

/**
 * 炎・煙・火の粉・コンロの火。
 *  ・炎は正面を向いた 2 枚の板に、GPU のノイズで揺らぎと温度の色（赤 → 橙 → 黄 → 白）を描く
 *  ・CPU 側は時刻を渡すだけ。low では 1 枚・ノイズの重ね数を減らす
 */
const NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
  float vn(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5; float s = 0.0;
    for (int i = 0; i < OCT; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
`;

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime; uniform float uSeed; uniform float uGain;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    float y = vUv.y;
    float x = (vUv.x - 0.5) * 2.0;
    float t = uTime;
    // 下は落ち着き、上ほど大きくあおられる
    float sway = (fbm(vec2(uSeed, y * 1.4 - t * 1.3)) - 0.47) * 1.5 * y;
    x += sway;
    vec2 q = vec2(x * 1.9 + uSeed, y * 2.1 - t * 2.1);
    float w = fbm(q);
    float n = fbm(q * vec2(1.7, 1.1) + vec2(w * 1.6, -t * 1.1));
    // 舌のように分かれた輪郭
    float tongues = fbm(vec2(x * 3.2 + uSeed * 2.0, y * 0.7 - t * 1.5));
    float width = 0.86 * pow(max(0.0, 1.0 - y), 0.62) * smoothstep(-0.12, 0.16, y);
    float body = 1.0 - abs(x) / max(width, 0.001);
    float d = body * 0.95 + (n - 0.5) * 1.9 + (tongues - 0.5) * 1.25 * smoothstep(0.1, 0.7, y) - y * 0.34;
    float heat = 1.15 * smoothstep(0.0, 1.45, d);
    if (heat < 0.004) discard;
    vec3 col = mix(vec3(0.55, 0.035, 0.004), vec3(1.0, 0.19, 0.015), smoothstep(0.02, 0.32, heat));
    col = mix(col, vec3(1.0, 0.5, 0.07), smoothstep(0.34, 0.8, heat));
    col = mix(col, vec3(1.0, 0.78, 0.32), smoothstep(0.8, 1.15, heat));
    float a = smoothstep(0.0, 0.3, heat) * (1.0 - smoothstep(0.8, 1.0, y)) * (1.0 - smoothstep(0.85, 1.0, abs(vUv.x - 0.5) * 2.0));
    // 縁は光だけ、芯は後ろを隠す（乗算済みアルファ）
    gl_FragColor = vec4(col * a * uGain * (0.75 + heat * 1.1), a * (0.3 + 0.6 * min(heat, 1.0)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SMOKE_FRAG = /* glsl */ `
  uniform float uTime; uniform vec3 uColor;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    float y = vUv.y;
    float x = (vUv.x - 0.5) * 2.0 + (fbm(vec2(3.0, y * 1.6 - uTime * 0.35)) - 0.47) * 1.3 * y;
    float n = fbm(vec2(x * 1.7, y * 2.2 - uTime * 0.55) + fbm(vec2(x * 1.3, y * 1.8 - uTime * 0.3)) * 1.4);
    float width = 0.28 + y * 0.6;
    float a = smoothstep(0.36, 0.78, n) * (1.0 - smoothstep(width * 0.35, width, abs(x))) * smoothstep(0.02, 0.3, y) * (1.0 - smoothstep(0.5, 1.0, y)) * (1.0 - smoothstep(0.8, 1.0, abs(vUv.x - 0.5) * 2.0));
    gl_FragColor = vec4(uColor * (0.6 + n * 0.7), a * 0.42);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BURNER_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    float k = vUv.x * 44.0;
    float jet = 1.0 - abs(fract(k) - 0.5) * 2.0;
    float hgt = 0.62 + 0.38 * vn(vec2(floor(k) * 3.7, uTime * 9.0));
    float a = smoothstep(0.05, 0.75, jet) * (1.0 - smoothstep(hgt * 0.35, hgt, vUv.y));
    vec3 col = mix(vec3(0.05, 0.22, 1.0), vec3(0.45, 0.75, 1.0), 1.0 - vUv.y);
    gl_FragColor = vec4(col * a * 1.3, a * 0.15);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const EMBER_VERT = /* glsl */ `
  uniform float uTime; uniform float uR; uniform float uH; uniform float uPx;
  attribute vec4 aSeed;
  varying float vLife;
  void main() {
    float life = fract(aSeed.x + uTime * (0.22 + aSeed.y * 0.3));
    float a = aSeed.z * 6.283;
    vec3 p = vec3(cos(a), 0.0, sin(a)) * uR * (0.35 + 0.4 * aSeed.w);
    p.y = life * uH;
    p.x += sin(life * 9.0 + aSeed.w * 20.0) * 0.16 * (0.4 + life) + (aSeed.y - 0.5) * life * 0.9;
    vLife = life;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uPx * (0.018 + 0.026 * aSeed.w) * (1.0 - life * 0.6) / -mv.z;
  }
`;
const EMBER_FRAG = /* glsl */ `
  varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
    vec3 col = mix(vec3(1.0, 0.62, 0.2), vec3(0.95, 0.16, 0.02), vLife);
    gl_FragColor = vec4(col * a * 1.8, 0.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

type Uniforms = Record<string, THREE.IUniform>;

export class FireFx {
  public readonly group = new THREE.Group();
  private readonly timed: Uniforms[] = [];
  private emberU: Uniforms | null = null;
  private readonly materials: THREE.Material[] = [];

  public constructor(private readonly high: boolean) {}

  private shader(frag: string, uniforms: Uniforms, vert = VERT, premultiplied = true): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uTime: { value: 0 }, ...uniforms },
      defines: { OCT: this.high ? 4 : 3 },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    if (premultiplied) {
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.OneFactor;
      m.blendDst = THREE.OneMinusSrcAlphaFactor;
    }
    this.timed.push(m.uniforms);
    this.materials.push(m);
    return m;
  }

  /** 焚き火（半径 r、根元の高さ y0）。位置は group ごと動かす */
  public addBonfire(r: number, y0: number): void {
    const w = r * 2.5;
    const h = r * 3.1;
    const layers = this.high ? [[-0.3, 1.7, 0.8], [0.3, 5.3, 1]] : [[0.1, 5.3, 1.15]];
    for (const [z, seed, k] of layers) {
      const geo = new THREE.PlaneGeometry(w * (0.85 + 0.15 * k), h * k);
      geo.translate(0, (h * k) / 2, 0);
      const m = new THREE.Mesh(geo, this.shader(FLAME_FRAG, { uSeed: { value: seed }, uGain: { value: 1.15 } }));
      m.position.set(0, y0, z * r);
      m.renderOrder = 4 + z;
      this.group.add(m);
    }
    const sg = new THREE.PlaneGeometry(r * 3.4, r * 4.4);
    sg.translate(0, r * 2.2, 0);
    const smoke = new THREE.Mesh(sg, this.shader(SMOKE_FRAG, { uColor: { value: new THREE.Color(0.17, 0.155, 0.145) } }, VERT, false));
    smoke.position.set(0, y0 + r * 1.5, -0.45 * r);
    smoke.renderOrder = 3;
    this.group.add(smoke);

    const n = this.high ? 42 : 18;
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = ((i * 0.61803398875 * (1 + (i % 4))) % 1 + 1) % 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    const em = this.shader(EMBER_FRAG, { uR: { value: r }, uH: { value: r * 4 }, uPx: { value: 500 } }, EMBER_VERT);
    this.emberU = em.uniforms;
    const pts = new THREE.Points(g, em);
    pts.position.y = y0 + 0.3;
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    this.group.add(pts);
  }

  /** ガスコンロの青い火（鍋の縁に沿った輪） */
  public addBurner(r: number, y0: number): void {
    const geo = new THREE.CylinderGeometry(r * 1.03, r, 0.15, 72, 1, true);
    geo.translate(0, 0.075, 0);
    const m = new THREE.Mesh(geo, this.shader(BURNER_FRAG, {}));
    m.position.y = y0;
    m.renderOrder = 2;
    this.group.add(m);
  }

  public update(time: number, focalPx: number): void {
    // 大きな値だと精度の低い GPU でノイズが荒れるので折り返す
    for (const u of this.timed) u.uTime.value = time % 600;
    if (this.emberU) this.emberU.uPx.value = focalPx;
  }

  public dispose(): void {
    for (const m of this.materials) m.dispose();
  }
}
