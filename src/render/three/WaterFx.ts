import * as THREE from 'three';
import { fbmField, normalFromHeight } from './Surfaces';

/**
 * 床より下に映った景色（鏡像）を 1 回だけ描いておき、水面とツヤのある床で使う。
 * カメラは動かず部屋も動かないので、ステージを組んだときと画面サイズが変わったときだけ描けばよい
 * （毎フレームの負荷はテクスチャ参照だけ）。
 */
export class StaticReflection {
  public readonly target: THREE.WebGLRenderTarget;
  /** ワールド座標 → 鏡像テクスチャの UV */
  public readonly matrix = new THREE.Matrix4();
  private readonly cam = new THREE.PerspectiveCamera();

  public constructor(high: boolean) {
    this.target = new THREE.WebGLRenderTarget(high ? 1024 : 512, high ? 576 : 288, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter
    });
  }

  public capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, hide: ReadonlyArray<THREE.Object3D>): void {
    camera.updateMatrixWorld();
    const c = this.cam;
    c.position.copy(camera.position);
    c.position.y *= -1;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    dir.y *= -1;
    c.up.set(0, 1, 0);
    c.lookAt(dir.add(c.position));
    c.updateMatrixWorld();
    c.projectionMatrix.copy(camera.projectionMatrix);
    // 上下が裏返るので、投影も上下反転して元の画面と同じ範囲を写す
    c.projectionMatrix.elements[9] *= -1;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const shown = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(prev);
    hide.forEach((o, i) => (o.visible = shown[i]));
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }

  public dispose(): void {
    this.target.dispose();
  }
}

let ripple: THREE.DataTexture | null = null;
/** さざ波の法線（継ぎ目なし） */
export function rippleNormal(): THREE.DataTexture {
  if (ripple) return ripple;
  const n = 256;
  const t = new THREE.DataTexture(normalFromHeight(fbmField(n, 6, 4, 303), n, 34), n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  ripple = t;
  return t;
}

export interface WaterOptions {
  readonly width: number;
  readonly depth: number;
  readonly flowX: number;
  readonly sunDir: THREE.Vector3;
  readonly sunColor: THREE.Color;
  readonly ambient: THREE.Color;
}

/** 流れる水路の水面：映り込み・底の濁り・流れに乗るさざ波・岸の泡・日の照り返し */
export function createWater(o: WaterOptions, refl: StaticReflection): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlow: { value: o.flowX },
      uHalf: { value: o.depth / 2 },
      tNormal: { value: rippleNormal() },
      tReflect: { value: refl.target.texture },
      uReflect: { value: refl.matrix },
      uSunDir: { value: o.sunDir },
      uSun: { value: o.sunColor },
      uAmbient: { value: o.ambient }
    },
    vertexShader: /* glsl */ `
      uniform mat4 uReflect;
      varying vec3 vWorld; varying vec4 vRef; varying float vAcross;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vAcross = position.y;
        vRef = uReflect * vec4(w.x, 0.0, w.z, 1.0);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uFlow; uniform float uHalf;
      uniform sampler2D tNormal; uniform sampler2D tReflect;
      uniform vec3 uSunDir; uniform vec3 uSun; uniform vec3 uAmbient;
      varying vec3 vWorld; varying vec4 vRef; varying float vAcross;
      void main() {
        vec2 p = vec2(vWorld.x - uTime * uFlow, vWorld.z);
        vec4 n1 = texture2D(tNormal, p * vec2(0.13, 0.3));
        vec4 n2 = texture2D(tNormal, (p + vec2(uTime * uFlow * 0.38, uTime * 0.16)) * vec2(0.31, 0.62) + 0.37);
        vec2 s = (n1.xy + n2.xy - 1.0);
        vec3 n = normalize(vec3(s.x * 0.5, 1.0, s.y * 0.5));
        vec3 v = normalize(cameraPosition - vWorld);
        float f = 0.03 + 0.97 * pow(1.0 - max(dot(v, n), 0.0), 4.0);

        // 映り込み：波の傾きで縦に長く乱れる
        vec2 uv = vRef.xy / vRef.w + vec2(s.x * 0.035, s.y * 0.12);
        vec3 refl = texture2D(tReflect, clamp(uv, 0.002, 0.998), 1.0).rgb;

        // 水の色：岸に近いほど浅く、底の砂利が透ける
        float bank = uHalf - abs(vAcross);
        float deep = smoothstep(0.0, 1.1, bank + s.x * 0.12);
        float bed = texture2D(tNormal, vWorld.xz * 0.55 + s * 0.05).x;
        vec3 body = mix(vec3(0.20, 0.20, 0.12) * (0.6 + bed * 0.8), vec3(0.02, 0.13, 0.14), deep) * uAmbient;
        float slope = s.x * 0.6 + s.y * 0.8;
        body *= 1.0 + slope * 0.9;

        vec3 col = mix(body, refl, clamp(f, 0.0, 0.85));
        // 日の照り返し
        vec3 h = normalize(v + uSunDir);
        col += uSun * pow(max(dot(n, h), 0.0), 220.0) * 1.6;
        // 岸の泡と流れの筋
        float fo = texture2D(tNormal, p * vec2(0.42, 0.9)).y;
        float edgeFoam = smoothstep(0.2, 0.0, bank + (fo - 0.5) * 0.34);
        float streak = smoothstep(0.68, 0.8, n1.y * 0.55 + fo * 0.5) * 0.35;
        col = mix(col, uAmbient * 0.8, clamp(edgeFoam * 0.55 + streak, 0.0, 0.7));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.depth), mat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** ツヤのある床：標準マテリアルに、ぼけた映り込みを足す（strength 0..1） */
export function addFloorReflection(mat: THREE.MeshStandardMaterial, refl: StaticReflection, strength: number, blur: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tReflect = { value: refl.target.texture };
    sh.uniforms.uReflect = { value: refl.matrix };
    sh.uniforms.uReflK = { value: new THREE.Vector2(strength, blur) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflect; varying vec4 vRefl; varying vec3 vReflW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 rw = modelMatrix * vec4(transformed, 1.0); vReflW = rw.xyz; vRefl = uReflect * rw;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tReflect; uniform vec2 uReflK; varying vec4 vRefl; varying vec3 vReflW;')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 rv = normalize(cameraPosition - vReflW);
          float fr = 0.05 + 0.95 * pow(1.0 - max(rv.y, 0.0), 3.0);
          vec2 ruv = vRefl.xy / vRefl.w + (normal.xy - normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz).xy) * 0.02;
          float lod = uReflK.y * (0.5 + roughnessFactor);
          vec3 rc = texture2D(tReflect, clamp(ruv, 0.002, 0.998), lod).rgb;
          float k = clamp(uReflK.x * fr * (1.25 - roughnessFactor), 0.0, 0.9);
          outgoingLight = mix(outgoingLight, rc, k);
        }
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'floor-reflection';
  mat.needsUpdate = true;
}
