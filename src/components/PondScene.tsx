import { useEffect, useRef } from 'react';
import type * as THREE_NS from 'three';
import { FISH_FACTS, type Season } from '../data/site';

type Tone = 'fact' | 'food' | 'gold';
type Props = {
  season: Season;
  onCycle: () => void;
  onToast: (text: string, tone: Tone) => void;
};

type Palette = {
  deep: string;
  shallow: string;
  glow: string;
  light: string;
  edge: string;
  hemiSky: string;
  hemiGround: string;
  hemiInt: number;
  dirColor: string;
  dirInt: number;
  accent: string;
  fog: string;
  atmo: string;
  atmoKind: 'none' | 'fireflies' | 'petals' | 'snow';
};

const PALETTES: Record<Season, Palette> = {
  day: {
    deep: '#04161b', shallow: '#12414c', glow: '#ffb48f', light: '#c8ecf2', edge: '#071013',
    hemiSky: '#eaf7ff', hemiGround: '#0c2b30', hemiInt: 1.15, dirColor: '#fff1dc', dirInt: 2.6,
    accent: '#ffcf9e', fog: '#071013', atmo: '#ffffff', atmoKind: 'none',
  },
  night: {
    deep: '#040817', shallow: '#10214a', glow: '#8fb2ff', light: '#93b4ff', edge: '#060a15',
    hemiSky: '#8ea9ff', hemiGround: '#050914', hemiInt: 0.7, dirColor: '#b8ccff', dirInt: 1.55,
    accent: '#6f93ff', fog: '#060a15', atmo: '#ffe6a6', atmoKind: 'fireflies',
  },
  sakura: {
    deep: '#180a13', shallow: '#48202f', glow: '#ff9fc4', light: '#ffdbe8', edge: '#130910',
    hemiSky: '#ffe0ec', hemiGround: '#2a1019', hemiInt: 1.0, dirColor: '#fff0f4', dirInt: 2.15,
    accent: '#ff9fc4', fog: '#130910', atmo: '#ffa5c8', atmoKind: 'petals',
  },
  winter: {
    deep: '#071824', shallow: '#1d4758', glow: '#a8e6f5', light: '#e4f7ff', edge: '#08121a',
    hemiSky: '#e6f6ff', hemiGround: '#0d2029', hemiInt: 1.05, dirColor: '#eaf7ff', dirInt: 2.05,
    accent: '#9fe2f2', fog: '#08121a', atmo: '#ffffff', atmoKind: 'snow',
  },
};

const WATER_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uGlow;
uniform vec3 uLight;
uniform vec3 uEdge;
uniform vec2 uPointer;
uniform float uPointerAmp;
uniform vec4 uRipples[6];
varying vec2 vP;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vP;
  float t = uTime;
  vec2 q = p + 0.22 * vec2(sin(p.y * 0.9 + t * 0.22), cos(p.x * 0.8 - t * 0.19));
  float c1 = fbm(q * 0.72 + vec2(t * 0.03, -t * 0.022));
  float c2 = fbm(q * 1.85 - vec2(t * 0.05, t * 0.04));
  float depth = smoothstep(1.0, 0.0, length(p) / 4.8);
  vec3 col = mix(uShallow, uDeep, depth * 0.88);
  float sky = smoothstep(0.2, 4.8, p.y + 1.1 * sin(p.x * 0.35 + t * 0.08));
  col = mix(col, uLight, 0.13 * sky + 0.03);
  float caust = smoothstep(0.46, 0.8, c1 * 0.65 + c2 * 0.35);
  col += uGlow * caust * (0.085 + 0.075 * (1.0 - depth));

  float h = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 r = uRipples[i];
    float age = t - r.z;
    if (age > 0.0 && age < 3.2 && r.w > 0.0) {
      float d = length(p - r.xy);
      float wave = sin((d - age * 2.15) * 10.5) * exp(-age * 1.35) * exp(-d * 0.38) * r.w;
      wave *= smoothstep(age * 2.6 + 0.5, age * 2.6, d);
      h += wave;
    }
  }
  float pd = length(p - uPointer);
  float ptr = sin(pd * 16.0 - t * 5.0) * exp(-pd * 2.7) * uPointerAmp;
  h += ptr * 0.75;
  float hl = clamp(h, -1.2, 1.4);
  col += (uLight * 0.5 + uGlow * 0.35) * max(hl, 0.0) * 0.42;
  col *= 1.0 - 0.28 * max(-hl, 0.0);

  float glint = smoothstep(0.93, 1.0, fbm(p * 3.1 + vec2(t * 0.16, -t * 0.11)) + h * 0.22);
  col += uLight * glint * 0.12;

  float r = length(p);
  float vig = smoothstep(5.38, 2.7, r);
  col = mix(uEdge, col, vig);
  col *= 1.0 - 0.28 * smoothstep(2.4, 5.2, r);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

const WATER_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = vec2(position.x, -position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function makeBodyTexture(golden: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = golden ? '#f4c552' : '#f7f2ea';
  g.fillRect(0, 0, 512, 256);
  // subtle scales
  for (let y = 0; y < 256; y += 13) {
    for (let x = (y / 13) % 2 ? 6 : 0; x < 512; x += 12) {
      g.strokeStyle = golden ? 'rgba(120,70,0,0.10)' : 'rgba(120,110,100,0.10)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x, y, 6, 0.15, Math.PI - 0.15);
      g.stroke();
    }
  }
  const patch = (x: number, y: number, rx: number, ry: number, rot: number, color: string) => {
    for (const dy of [-256, 0, 256]) {
      g.save();
      g.translate(x, y + dy);
      g.rotate(rot);
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = golden ? 'rgba(255,225,130,0.35)' : 'rgba(255,140,100,0.30)';
      g.beginPath();
      g.ellipse(-rx * 0.18, -ry * 0.2, rx * 0.55, ry * 0.45, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  };
  const main = golden ? '#d9820f' : '#e63a24';
  const hot = golden ? '#f09a1c' : '#f2532f';
  const spots: Array<[number, number, number, number, number]> = golden
    ? [[372, 68, 46, 48, 0.3], [236, 76, 30, 36, -0.3], [110, 72, 40, 42, 0.1], [440, 100, 22, 26, 0.5], [300, 92, 18, 22, -0.2], [170, 100, 16, 20, 0.2]]
    : [[372, 64, 50, 52, 0.25], [286, 86, 22, 30, -0.4], [214, 70, 32, 38, 0.25], [112, 72, 40, 44, -0.1], [446, 92, 20, 24, 0.4], [26, 78, 22, 30, 0.15], [158, 96, 16, 20, 0.2]];
  spots.forEach(([x, y, rx, ry, rot], i) => patch(x, y, rx, ry, rot, i % 3 === 1 ? hot : main));
  // nose blush
  g.fillStyle = golden ? 'rgba(120,60,0,0.18)' : 'rgba(255,120,90,0.22)';
  g.fillRect(486, 0, 26, 256);
  return c;
}

function makeFinTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.96)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.78)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0.42)');
  grad.addColorStop(1, 'rgba(255,255,255,0.06)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  for (let y = 10; y < 128; y += 14) {
    g.strokeStyle = 'rgba(255,255,255,0.20)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, y);
    g.quadraticCurveTo(130, y + (y - 64) * 0.15, 250, y + (y - 64) * 0.3);
    g.stroke();
  }
  return c;
}

function makeDotTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

type BendUniforms = {
  time: { value: number };
  swim: { value: number };
  phase: { value: number };
};

const BEND_GLSL = /* glsl */ `
  float koiBend = pow(clamp((0.9 - position.x) / 1.9, 0.0, 1.0), 1.55);
  transformed.z += sin(uTime * 2.7 + uPhase - position.x * 2.15) * uSwim * koiBend;
`;

function addBend<T extends THREE_NS.Material>(mat: T, u: BendUniforms): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = u.time;
    shader.uniforms.uSwim = u.swim;
    shader.uniforms.uPhase = u.phase;
    shader.vertexShader = `uniform float uTime;\nuniform float uSwim;\nuniform float uPhase;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND_GLSL}`);
  };
  mat.customProgramCacheKey = () => 'koi-bend';
  return mat;
}

export function PondScene({ season, onCycle, onToast }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const seasonRef = useRef(season);
  const cycleRef = useRef(onCycle);
  const toastRef = useRef(onToast);

  useEffect(() => {
    seasonRef.current = season;
    cycleRef.current = onCycle;
    toastRef.current = onToast;
  }, [season, onCycle, onToast]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;

    void (async () => {
      try {
        const THREE = await import('three');
        if (cancelled) return;

        const qs = new URLSearchParams(window.location.search).get('pond');
        const nav = navigator as Navigator & { deviceMemory?: number };
        const coarse = window.matchMedia('(pointer: coarse)').matches;
        const lite =
          qs === 'lite' ||
          (qs !== 'full' &&
            (coarse || window.innerWidth < 760 || (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 4));
        document.documentElement.dataset.pond = lite ? 'lite' : 'full';

        const canvas = document.createElement('canvas');
        canvas.className = 'pond__canvas';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'Пруд с двумя карпами. Клик по карпу показывает функцию мода, клик по воде даёт корм, центр меняет сезон.');
        host.appendChild(canvas);

        const renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: !lite,
          alpha: false,
          powerPreference: lite ? 'low-power' : 'high-performance',
        });
        renderer.setClearColor(0x071013, 1);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
        const baseCam = new THREE.Vector3(0, 7.5, 6.0);

        // Environment map from a tiny gradient studio for rich clearcoat highlights.
        if (!lite) {
          try {
            const pmrem = new THREE.PMREMGenerator(renderer);
            const envScene = new THREE.Scene();
            const gradGeo = new THREE.SphereGeometry(20, 24, 16);
            const pos = gradGeo.attributes.position;
            const colors = new Float32Array(pos.count * 3);
            const top = new THREE.Color('#bcd9ee');
            const mid = new THREE.Color('#3c5a6c');
            const bot = new THREE.Color('#05090d');
            const tmpC = new THREE.Color();
            for (let i = 0; i < pos.count; i++) {
              const y = pos.getY(i) / 20;
              if (y > 0) tmpC.copy(mid).lerp(top, Math.min(1, y * 1.4));
              else tmpC.copy(mid).lerp(bot, Math.min(1, -y * 2.2));
              colors[i * 3] = tmpC.r;
              colors[i * 3 + 1] = tmpC.g;
              colors[i * 3 + 2] = tmpC.b;
            }
            gradGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            envScene.add(new THREE.Mesh(gradGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
            const soft = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.0, 2.7) });
            const b1 = new THREE.Mesh(new THREE.PlaneGeometry(10, 6), soft);
            b1.position.set(4, 12, 2);
            b1.lookAt(0, 0, 0);
            envScene.add(b1);
            const b2 = new THREE.Mesh(new THREE.PlaneGeometry(6, 9), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.2, 1.6) }));
            b2.position.set(-10, 4, -6);
            b2.lookAt(0, 0, 0);
            envScene.add(b2);
            scene.environment = pmrem.fromScene(envScene, 0.04).texture;
            scene.environmentIntensity = 0.85;
            pmrem.dispose();
            gradGeo.dispose();
          } catch {
            /* environment is optional */
          }
        }

        // Lights
        const hemi = new THREE.HemisphereLight(0xeaf7ff, 0x0c2b30, 1.15);
        scene.add(hemi);
        const dir = new THREE.DirectionalLight(0xfff1dc, 2.6);
        dir.position.set(3.5, 9, 4.5);
        scene.add(dir);
        const accentLight = new THREE.PointLight(0xffcf9e, 16, 16, 1.8);
        accentLight.position.set(0, 2.6, 0);
        scene.add(accentLight);
        const rim = new THREE.DirectionalLight(0x9fd8ff, 0.7);
        rim.position.set(-5, 3, -6);
        scene.add(rim);

        const fog = new THREE.FogExp2(0x071013, 0.022);
        scene.fog = fog;

        // ----- Water -----
        const rippleCenters: Array<{ x: number; y: number; start: number; strength: number }> = Array.from({ length: 6 }, () => ({ x: 0, y: 0, start: -100, strength: 0 }));
        const waterUniforms = {
          uTime: { value: 0 },
          uDeep: { value: new THREE.Color(PALETTES.day.deep) },
          uShallow: { value: new THREE.Color(PALETTES.day.shallow) },
          uGlow: { value: new THREE.Color(PALETTES.day.glow) },
          uLight: { value: new THREE.Color(PALETTES.day.light) },
          uEdge: { value: new THREE.Color(PALETTES.day.edge) },
          uPointer: { value: new THREE.Vector2(99, 99) },
          uPointerAmp: { value: 0 },
          uRipples: { value: rippleCenters.map(() => new THREE.Vector4(0, 0, -100, 0)) },
        };
        const waterGeo = new THREE.CircleGeometry(5.42, lite ? 44 : 72);
        const waterMat = new THREE.ShaderMaterial({
          uniforms: waterUniforms,
          vertexShader: WATER_VERT,
          fragmentShader: WATER_FRAG,
        });
        const water = new THREE.Mesh(waterGeo, waterMat);
        water.rotation.x = -Math.PI / 2;
        scene.add(water);

        const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x071013 }));
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.05;
        scene.add(ground);

        // Soft rim around the pond so the edge reads as a shore, not a cut-out.
        const rimRing = new THREE.Mesh(
          new THREE.RingGeometry(5.36, 5.95, 72),
          new THREE.MeshBasicMaterial({ color: 0x0b1a1e, transparent: true, opacity: 0.55, depthWrite: false }),
        );
        rimRing.rotation.x = -Math.PI / 2;
        rimRing.position.y = -0.015;
        scene.add(rimRing);

        // ----- Textures -----
        const makeTex = (el: HTMLCanvasElement) => {
          const tex = new THREE.CanvasTexture(el);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
          return tex;
        };
        const bodyNormalTex = makeTex(makeBodyTexture(false));
        const bodyGoldTex = makeTex(makeBodyTexture(true));
        const finTex = makeTex(makeFinTexture());
        const dotTex = new THREE.CanvasTexture(makeDotTexture());

        // ----- Geometry builders -----
        const buildBody = (): THREE_NS.BufferGeometry => {
          const stations: Array<[number, number]> = [
            [-1.0, 0.055], [-0.86, 0.115], [-0.62, 0.2], [-0.3, 0.275], [0.05, 0.31], [0.4, 0.305], [0.7, 0.26], [0.93, 0.185], [1.08, 0.105], [1.17, 0.02],
          ];
          const rings = lite ? 12 : 20;
          const rad = lite ? 9 : 14;
          const positions: number[] = [];
          const uvs: number[] = [];
          const indices: number[] = [];
          const sample = (t: number) => {
            const f = t * (stations.length - 1);
            const i = Math.min(stations.length - 2, Math.floor(f));
            const k = f - i;
            const s = k * k * (3 - 2 * k);
            return [stations[i][0] + (stations[i + 1][0] - stations[i][0]) * k, stations[i][1] + (stations[i + 1][1] - stations[i][1]) * s] as const;
          };
          for (let i = 0; i <= rings; i++) {
            const t = i / rings;
            const [x, r] = sample(t);
            for (let j = 0; j <= rad; j++) {
              const a = (j / rad) * Math.PI * 2;
              positions.push(x, Math.cos(a) * r * 0.84, Math.sin(a) * r);
              uvs.push(t, j / rad + 0.25 + (j === rad ? -1 : 0));
            }
          }
          for (let i = 0; i < rings; i++) {
            for (let j = 0; j < rad; j++) {
              const a = i * (rad + 1) + j;
              const b = a + rad + 1;
              indices.push(a, a + 1, b, b, a + 1, b + 1);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
          geo.setIndex(indices);
          geo.computeVertexNormals();
          return geo;
        };

        const buildFin = (len: number, width: number, droop: number): THREE_NS.BufferGeometry => {
          const seg = lite ? 4 : 6;
          const across = 4;
          const positions: number[] = [];
          const uvs: number[] = [];
          const indices: number[] = [];
          for (let i = 0; i <= seg; i++) {
            const s = i / seg;
            const half = width * Math.pow(Math.sin(Math.PI * (0.13 + 0.87 * s)), 0.8) * (1 - 0.12 * s);
            for (let j = 0; j <= across; j++) {
              const v = j / across;
              const z = (v - 0.5) * 2 * half;
              positions.push(-len * s, droop * s * s + Math.sin(v * Math.PI) * 0.035 * s, z);
              uvs.push(s, v);
            }
          }
          for (let i = 0; i < seg; i++) {
            for (let j = 0; j < across; j++) {
              const a = i * (across + 1) + j;
              const b = a + across + 1;
              indices.push(a, b, a + 1, a + 1, b, b + 1);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
          geo.setIndex(indices);
          geo.computeVertexNormals();
          return geo;
        };

        const bodyGeo = buildBody();
        const tailGeoA = buildFin(1.18, 0.36, 0.06);
        const tailGeoC = buildFin(0.92, 0.28, 0.02);
        const pectoralGeo = buildFin(0.7, 0.19, 0.05);
        const pelvicGeo = buildFin(0.5, 0.14, 0.03);
        const dorsalGeo = buildFin(0.74, 0.22, 0.05);
        const shadowGeo = new THREE.CircleGeometry(1, 20);

        type Koi = {
          root: THREE_NS.Group;
          inner: THREE_NS.Group;
          bodyMat: THREE_NS.MeshPhysicalMaterial;
          goldMat: THREE_NS.MeshPhysicalMaterial;
          finMat: THREE_NS.MeshPhysicalMaterial;
          finGoldMat: THREE_NS.MeshPhysicalMaterial;
          pectorals: Array<{ mesh: THREE_NS.Mesh; base: number; side: number }>;
          uniforms: BendUniforms;
          pos: THREE_NS.Vector3;
          heading: number;
          phase: number;
          radius: number;
          jump: number;
          jumpDur: number;
          gold: boolean;
          clicks: number[];
          boost: number;
        };

        const createKoi = (index: number): Koi => {
          const uniforms: BendUniforms = { time: { value: 0 }, swim: { value: 1 }, phase: { value: index * 1.7 + 0.4 } };
          const root = new THREE.Group();
          const inner = new THREE.Group();
          root.add(inner);

          const bodyMat = addBend(
            new THREE.MeshPhysicalMaterial({
              map: bodyNormalTex, roughness: 0.34, metalness: 0.02, clearcoat: 0.85, clearcoatRoughness: 0.22,
              emissive: new THREE.Color('#2a0a05'), emissiveIntensity: 0.12, envMapIntensity: 1.1,
            }),
            uniforms,
          );
          const goldMat = addBend(
            new THREE.MeshPhysicalMaterial({
              map: bodyGoldTex, color: new THREE.Color('#ffe2a0'), roughness: 0.24, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.15,
              emissive: new THREE.Color('#5a3200'), emissiveIntensity: 0.3, envMapIntensity: 1.5,
            }),
            uniforms,
          );
          const finMat = addBend(
            new THREE.MeshPhysicalMaterial({
              map: finTex, color: new THREE.Color('#fff1ec'), transparent: true, opacity: 0.8, roughness: 0.28, metalness: 0,
              clearcoat: 0.35, clearcoatRoughness: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.9,
            }),
            uniforms,
          );
          const finGoldMat = addBend(
            new THREE.MeshPhysicalMaterial({
              map: finTex, color: new THREE.Color('#ffd27a'), transparent: true, opacity: 0.86, roughness: 0.24, metalness: 0.35,
              clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2,
              emissive: new THREE.Color('#7a4400'), emissiveIntensity: 0.25,
            }),
            uniforms,
          );

          const body = new THREE.Mesh(bodyGeo, bodyMat);
          inner.add(body);

          const addFin = (geo: THREE_NS.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number, rz: number, mat: THREE_NS.Material = finMat) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            m.rotation.set(rx, ry, rz);
            inner.add(m);
            return m;
          };

          // Flowing tail: three overlapping lobes
          addFin(tailGeoA, -0.9, 0.03, 0.05, 0.12, 0.32, 0.05);
          addFin(tailGeoA, -0.9, 0.02, -0.05, -0.12, -0.32, -0.05).scale.set(0.96, 1, 0.96);
          addFin(tailGeoC, -0.88, 0.0, 0, 0.05, 0.0, 0.0);

          // Pectoral fins sweep out to both sides and flutter
          const pectR = addFin(pectoralGeo, 0.6, -0.04, 0.24, 0.12, 1.0, -0.12);
          const pectL = addFin(pectoralGeo, 0.6, -0.04, -0.24, -0.12, Math.PI - 1.0, 0.12);
          // Pelvic fins
          addFin(pelvicGeo, -0.18, -0.08, 0.18, 0.1, 0.72, 0.1);
          addFin(pelvicGeo, -0.18, -0.08, -0.18, -0.1, Math.PI - 0.72, -0.1);
          // Dorsal fin leaning back
          addFin(dorsalGeo, 0.38, 0.22, 0, -0.42, 0, 0);

          // Eyes
          const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0e, roughness: 0.08, clearcoat: 1 });
          const eyeGeo = new THREE.SphereGeometry(0.036, 8, 6);
          const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
          eyeR.position.set(0.94, 0.075, 0.155);
          const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
          eyeL.position.set(0.94, 0.075, -0.155);
          inner.add(eyeR, eyeL);

          // Barbels (whiskers)
          const barbelMat = new THREE.MeshBasicMaterial({ color: 0xfff0e8, transparent: true, opacity: 0.85 });
          for (const side of [1, -1]) {
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(1.12, -0.02, side * 0.06),
              new THREE.Vector3(1.28, -0.08, side * 0.17),
              new THREE.Vector3(1.38, -0.16, side * 0.22),
            );
            inner.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.011, 4, false), barbelMat));
          }

          // Soft shadow under the fish
          const shadow = new THREE.Mesh(
            shadowGeo,
            new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }),
          );
          shadow.rotation.x = -Math.PI / 2;
          shadow.scale.set(1.55, 0.72, 1);
          shadow.position.set(-0.15, 0.025, 0);
          root.add(shadow);

          scene.add(root);
          return {
            root, inner, bodyMat, goldMat, finMat, finGoldMat,
            pectorals: [{ mesh: pectR, base: 1.0, side: 1 }, { mesh: pectL, base: Math.PI - 1.0, side: -1 }],
            uniforms,
            pos: new THREE.Vector3(index === 0 ? 1.7 : -1.5, 0, index === 0 ? 0 : 0.65),
            heading: index * Math.PI,
            phase: index * Math.PI + (index === 0 ? 0 : 0.12),
            radius: index === 0 ? 1.62 : 1.78,
            jump: -1,
            jumpDur: 0.82,
            gold: false,
            clicks: [],
            boost: 0,
          };
        };

        const kois: Koi[] = [createKoi(0), createKoi(1)];

        // ----- Food pellets -----
        const pelletGeo = new THREE.SphereGeometry(0.075, lite ? 8 : 12, 8);
        const pelletMat = new THREE.MeshStandardMaterial({ color: 0xd99a4e, roughness: 0.55, emissive: 0x4a2a08, emissiveIntensity: 0.55 });
        type Pellet = { mesh: THREE_NS.Mesh; x: number; z: number; life: number; alive: boolean; phase: number };
        const pellets: Pellet[] = Array.from({ length: 12 }, (_, i) => {
          const mesh = new THREE.Mesh(pelletGeo, pelletMat);
          mesh.visible = false;
          scene.add(mesh);
          return { mesh, x: 0, z: 0, life: 0, alive: false, phase: i * 1.3 };
        });

        // ----- Splash particles -----
        const MAX_SPLASH = lite ? 70 : 160;
        const splashPos = new Float32Array(MAX_SPLASH * 3);
        const splashVel = new Float32Array(MAX_SPLASH * 3);
        const splashLife = new Float32Array(MAX_SPLASH);
        for (let i = 0; i < MAX_SPLASH; i++) splashPos[i * 3 + 1] = -50;
        const splashGeo = new THREE.BufferGeometry();
        splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPos, 3));
        const splashMat = new THREE.PointsMaterial({ size: 0.1, map: dotTex, transparent: true, opacity: 0.95, depthWrite: false, color: 0xe8fbff, sizeAttenuation: true });
        const splash = new THREE.Points(splashGeo, splashMat);
        splash.frustumCulled = false;
        scene.add(splash);
        let splashCursor = 0;
        const spawnSplash = (x: number, z: number, count: number, power = 1) => {
          for (let n = 0; n < count; n++) {
            const i = splashCursor;
            splashCursor = (splashCursor + 1) % MAX_SPLASH;
            const a = Math.random() * Math.PI * 2;
            const r = (0.15 + Math.random() * 0.5) * power;
            splashPos[i * 3] = x + Math.cos(a) * r * 0.4;
            splashPos[i * 3 + 1] = 0.5;
            splashPos[i * 3 + 2] = z + Math.sin(a) * r * 0.4;
            splashVel[i * 3] = Math.cos(a) * (0.5 + Math.random() * 1.3) * power;
            splashVel[i * 3 + 1] = (1.8 + Math.random() * 2.4) * power;
            splashVel[i * 3 + 2] = Math.sin(a) * (0.5 + Math.random() * 1.3) * power;
            splashLife[i] = 0.9 + Math.random() * 0.4;
          }
        };

        // ----- Atmosphere particles (fireflies / petals / snow) -----
        const ATMO = lite ? 46 : 130;
        const atmoPos = new Float32Array(ATMO * 3);
        const atmoSeed = new Float32Array(ATMO);
        for (let i = 0; i < ATMO; i++) {
          atmoPos[i * 3] = (Math.random() - 0.5) * 10.5;
          atmoPos[i * 3 + 1] = 0.3 + Math.random() * 3.8;
          atmoPos[i * 3 + 2] = (Math.random() - 0.5) * 7;
          atmoSeed[i] = Math.random() * 10;
        }
        const atmoGeo = new THREE.BufferGeometry();
        atmoGeo.setAttribute('position', new THREE.BufferAttribute(atmoPos, 3));
        const atmoMat = new THREE.PointsMaterial({ size: 0.11, map: dotTex, transparent: true, opacity: 0.85, depthWrite: false, color: PALETTES.day.atmo });
        const atmo = new THREE.Points(atmoGeo, atmoMat);
        atmo.frustumCulled = false;
        atmo.visible = false;
        scene.add(atmo);

        // ----- State -----
        const pal = PALETTES.day;
        const cur = {
          deep: new THREE.Color(pal.deep), shallow: new THREE.Color(pal.shallow), glow: new THREE.Color(pal.glow),
          light: new THREE.Color(pal.light), edge: new THREE.Color(pal.edge), hemiSky: new THREE.Color(pal.hemiSky),
          hemiGround: new THREE.Color(pal.hemiGround), dirColor: new THREE.Color(pal.dirColor), accent: new THREE.Color(pal.accent),
          fog: new THREE.Color(pal.fog), atmo: new THREE.Color(pal.atmo),
        };
        let seasonKey: Season = seasonRef.current;
        const applyTargets = () => {
          const p = PALETTES[seasonKey];
          waterUniforms.uDeep.value.copy(cur.deep);
          waterUniforms.uShallow.value.copy(cur.shallow);
          waterUniforms.uGlow.value.copy(cur.glow);
          waterUniforms.uLight.value.copy(cur.light);
          waterUniforms.uEdge.value.copy(cur.edge);
          hemi.color.copy(cur.hemiSky);
          hemi.groundColor.copy(cur.hemiGround);
          hemi.intensity = p.hemiInt;
          dir.color.copy(cur.dirColor);
          dir.intensity = p.dirInt;
          accentLight.color.copy(cur.accent);
          rim.color.copy(cur.glow);
          fog.color.copy(cur.fog);
          renderer.setClearColor(cur.fog, 1);
          (ground.material as THREE_NS.MeshBasicMaterial).color.copy(cur.edge);
          (rimRing.material as THREE_NS.MeshBasicMaterial).color.copy(cur.fog).multiplyScalar(1.65);
          atmoMat.color.copy(cur.atmo);
          atmoMat.opacity = p.atmoKind === 'fireflies' ? 0.9 : p.atmoKind === 'none' ? 0 : 0.75;
          atmoMat.size = p.atmoKind === 'fireflies' ? 0.1 : p.atmoKind === 'petals' ? 0.14 : 0.085;
          atmo.visible = p.atmoKind !== 'none';
        };
        applyTargets();

        const pointer = new THREE.Vector2(0, 0); // world x/z
        const pointerTarget = new THREE.Vector2(0, 0);
        let pointerAmp = 0;
        let pointerAmpTarget = 0;
        const clockStart = performance.now();
        let elapsed = 8;
        let paused = false;
        let onScreen = true;
        let raf = 0;
        let lastFrame = 0;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        const addRipple = (wx: number, wz: number, strength = 1) => {
          let oldest = 0;
          let oldestStart = Infinity;
          for (let i = 0; i < 6; i++) {
            const age = elapsed - rippleCenters[i].start;
            if (rippleCenters[i].strength < 0.05 || age > 3.2) {
              oldest = i;
              oldestStart = -1;
              break;
            }
            if (rippleCenters[i].start < oldestStart) {
              oldestStart = rippleCenters[i].start;
              oldest = i;
            }
          }
          const r = rippleCenters[oldest];
          r.x = wx;
          r.y = -wz;
          r.start = elapsed;
          r.strength = strength;
          const u = waterUniforms.uRipples.value[oldest];
          u.set(r.x, r.y, r.start, r.strength);
        };

        const showFact = () => {
          const facts = FISH_FACTS;
          return facts[Math.floor(Math.random() * facts.length)];
        };

        const handleFishClick = (k: Koi, now: number) => {
          if (k.jump < 0) {
            k.jump = 0;
            k.jumpDur = lite ? 0.72 : 0.84;
            k.boost = 1.7;
            addRipple(k.pos.x, k.pos.z, 1.0);
            spawnSplash(k.pos.x, k.pos.z, lite ? 10 : 24, 1.05);
          }
          k.clicks = k.clicks.filter((t) => now - t < 2600);
          k.clicks.push(now);
          if (!k.gold && k.clicks.length >= 5) {
            k.gold = true;
            k.clicks = [];
            const body = k.inner.children[0] as THREE_NS.Mesh;
            body.material = k.goldMat;
            for (const child of k.inner.children) {
              const m = child as THREE_NS.Mesh;
              if (m.material === k.finMat) m.material = k.finGoldMat;
            }
            spawnSplash(k.pos.x, k.pos.z, lite ? 16 : 44, 1.25);
            toastRef.current('Золотой карп! Пять кликов подряд — и он золотой.', 'gold');
            return;
          }
          toastRef.current(showFact(), 'fact');
        };

        // ----- Pointer interaction -----
        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const hitPoint = new THREE.Vector3();
        const proj = new THREE.Vector3();
        let rect = canvas.getBoundingClientRect();

        const waterFromEvent = (clientX: number, clientY: number): THREE_NS.Vector3 | null => {
          rect = canvas.getBoundingClientRect();
          ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
          raycaster.setFromCamera(ndc, camera);
          const p = raycaster.ray.intersectPlane(waterPlane, hitPoint);
          return p;
        };

        const hitFish = (clientX: number, clientY: number): number => {
          rect = canvas.getBoundingClientRect();
          const lx = clientX - rect.left;
          const ly = clientY - rect.top;
          const threshold = Math.max(34, Math.min(rect.width, rect.height) * 0.088);
          let best = -1;
          let bestD = threshold;
          kois.forEach((k, i) => {
            proj.set(k.pos.x, 0.48, k.pos.z).project(camera);
            const sx = (proj.x * 0.5 + 0.5) * rect.width;
            const sy = (-proj.y * 0.5 + 0.5) * rect.height;
            const d = Math.hypot(lx - sx, ly - sy);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          });
          return best;
        };

        const spawnFood = (wx: number, wz: number) => {
          const count = 4;
          let spawned = 0;
          for (const p of pellets) {
            if (spawned >= count) break;
            if (p.alive) continue;
            const a = Math.random() * Math.PI * 2;
            const r = 0.15 + Math.random() * 0.55;
            p.x = Math.max(-4.3, Math.min(4.3, wx + Math.cos(a) * r));
            p.z = Math.max(-4.1, Math.min(4.1, wz + Math.sin(a) * r));
            p.life = 16;
            p.alive = true;
            p.mesh.visible = true;
            p.mesh.position.set(p.x, 0.07, p.z);
            spawned++;
          }
          addRipple(wx, wz, 1.0);
          spawnSplash(wx, wz, lite ? 4 : 8, 0.55);
          toastRef.current('Корм на воде — карпы подплывают.', 'food');
        };

        const onPointerDown = (e: PointerEvent) => {
          if (e.button !== 0) return;
          rect = canvas.getBoundingClientRect();
          const lx = e.clientX - rect.left;
          const ly = e.clientY - rect.top;
          const cx = rect.width / 2;
          const cy = rect.height / 2;
          const centerR = Math.min(rect.width, rect.height) * 0.16;
          if (Math.hypot(lx - cx, ly - cy) < centerR) {
            cycleRef.current();
            addRipple(0, 0, 0.9);
            return;
          }
          const fi = hitFish(e.clientX, e.clientY);
          if (fi >= 0) {
            handleFishClick(kois[fi], performance.now());
            return;
          }
          const p = waterFromEvent(e.clientX, e.clientY);
          if (!p) return;
          if (Math.hypot(p.x, p.z) > 4.5) return;
          spawnFood(p.x, p.z);
          pointer.set(p.x, p.z);
          pointerTarget.set(p.x * 0.32, p.z * 0.28);
          pointerAmp = 0.95;
          pointerAmpTarget = 0.0;
        };

        let moveThrottle = 0;
        const onPointerMove = (e: PointerEvent) => {
          const p = waterFromEvent(e.clientX, e.clientY);
          if (!p) return;
          pointer.set(p.x, p.z);
          pointerAmpTarget = 0.5;
          // fish follow the pointer, softly
          pointerTarget.set(
            Math.max(-1.5, Math.min(1.5, p.x * 0.26)),
            Math.max(-1.4, Math.min(1.4, p.z * 0.24)),
          );
          const now = performance.now();
          if (now - moveThrottle > 130 && Math.hypot(p.x, p.z) < 4.8) {
            moveThrottle = now;
            addRipple(p.x, p.z, 0.38);
          }
        };
        const onPointerLeave = () => {
          pointerAmpTarget = 0;
          pointerAmp = 0;
          pointerTarget.set(0, 0);
        };

        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerleave', onPointerLeave);

        // ----- Resize & framerate -----
        const resize = () => {
          const w = Math.max(1, host.clientWidth);
          const h = Math.max(1, host.clientHeight);
          const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
          renderer.setPixelRatio(dpr);
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          const zoom = Math.max(1, 0.98 / camera.aspect);
          camera.position.copy(baseCam).multiplyScalar(zoom);
          camera.lookAt(0, 0.15, 0);
          camera.updateProjectionMatrix();
        };
        let resizeObs: ResizeObserver | undefined;
        if (typeof ResizeObserver !== 'undefined') {
          resizeObs = new ResizeObserver(resize);
          resizeObs.observe(host);
        } else {
          window.addEventListener('resize', resize);
        }
        resize();

        // ----- Pause when off-screen / hidden -----
        let io: IntersectionObserver | undefined;
        if ('IntersectionObserver' in window) {
          io = new IntersectionObserver(
            (entries) => {
              onScreen = entries.some((en) => en.isIntersecting);
              if (onScreen) lastFrame = 0;
            },
            { threshold: 0.02 },
          );
          io.observe(host);
        }
        const onVisibility = () => {
          if (document.hidden) paused = true;
          else {
            paused = false;
            lastFrame = 0;
          }
        };
        document.addEventListener('visibilitychange', onVisibility);
        const onContextLost = (ev: Event) => {
          ev.preventDefault();
          cancelAnimationFrame(raf);
        };
        canvas.addEventListener('webglcontextlost', onContextLost);

        // ----- Frame loop -----
        const tmpTarget = new THREE.Vector3();
        const update = (dt: number, _timeSec: number) => {
          const p = PALETTES[seasonKey];
          // palette interpolation
          const k = Math.min(1, dt * 2.6);
          cur.deep.lerp(new THREE.Color(p.deep), k);
          cur.shallow.lerp(new THREE.Color(p.shallow), k);
          cur.glow.lerp(new THREE.Color(p.glow), k);
          cur.light.lerp(new THREE.Color(p.light), k);
          cur.edge.lerp(new THREE.Color(p.edge), k);
          cur.hemiSky.lerp(new THREE.Color(p.hemiSky), k);
          cur.hemiGround.lerp(new THREE.Color(p.hemiGround), k);
          cur.dirColor.lerp(new THREE.Color(p.dirColor), k);
          cur.accent.lerp(new THREE.Color(p.accent), k);
          cur.fog.lerp(new THREE.Color(p.fog), k);
          cur.atmo.lerp(new THREE.Color(p.atmo), k);
          applyTargets();

          elapsed += dt;
          waterUniforms.uTime.value = elapsed;
          pointerAmp += (pointerAmpTarget - pointerAmp) * Math.min(1, dt * 8);
          if (pointerAmpTarget === 0 && pointerAmp < 0.02) pointerAmp = 0;
          waterUniforms.uPointer.value.set(pointer.x, -pointer.y);
          waterUniforms.uPointerAmp.value = pointerAmp;
          for (let i = 0; i < 6; i++) {
            const r = rippleCenters[i];
            waterUniforms.uRipples.value[i].set(r.x, r.y, r.start, r.strength);
          }

          const activePellets = pellets.filter((pe) => pe.alive);
          kois.forEach((koi, idx) => {
            koi.uniforms.time.value = elapsed;
            koi.uniforms.swim.value = 0.85 + (koi.boost > 0 ? 0.6 : 0) + (koi.jump >= 0 ? 0.35 : 0) + Math.sin(elapsed * 0.9 + koi.phase) * 0.15;

            // pick nearest pellet
            let pellet: Pellet | null = null;
            let bestD = Infinity;
            for (const pe of activePellets) {
              const d = (pe.x - koi.pos.x) ** 2 + (pe.z - koi.pos.z) ** 2;
              if (d < bestD) {
                bestD = d;
                pellet = pe;
              }
            }
            const speedBase = 0.8 + koi.boost * 0.65;
            if (pellet) {
              tmpTarget.set(pellet.x + Math.cos(elapsed * 1.5 + koi.phase) * 0.32, 0, pellet.z + Math.sin(elapsed * 1.5 + koi.phase) * 0.32);
              if (Math.hypot(pellet.x - koi.pos.x, pellet.z - koi.pos.z) < 0.38) {
                pellet.alive = false;
                pellet.mesh.visible = false;
                addRipple(pellet.x, pellet.z, 0.7);
                spawnSplash(pellet.x, pellet.z, lite ? 4 : 10, 0.7);
                koi.boost = Math.max(koi.boost, 0.55);
              }
            } else {
              const theta = elapsed * (reduced ? 0.12 : 0.43) + koi.phase;
              const rad = koi.radius + Math.sin(elapsed * 0.37 + idx * 2.1) * 0.1;
              tmpTarget.set(pointerTarget.x + Math.cos(theta) * rad, 0, pointerTarget.y + Math.sin(theta) * rad);
            }
            const dx = tmpTarget.x - koi.pos.x;
            const dz = tmpTarget.z - koi.pos.z;
            if (Math.hypot(dx, dz) > 0.04) {
              const desired = Math.atan2(-dz, dx);
              let diff = desired - koi.heading;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              const rate = 2.7 + (pellet ? 1.4 : 0);
              koi.heading += Math.max(-rate * dt, Math.min(rate * dt, diff));
            }
            const sp = speedBase * (reduced ? 0.35 : 1) * (pellet ? 1.35 : 1);
            koi.pos.x += Math.cos(koi.heading) * sp * dt;
            koi.pos.z += -Math.sin(koi.heading) * sp * dt;
            // keep inside the pond
            const dCenter = Math.hypot(koi.pos.x, koi.pos.z);
            if (dCenter > 3.9) {
              koi.pos.x *= 3.9 / dCenter;
              koi.pos.z *= 3.9 / dCenter;
            }
            koi.boost = Math.max(0, koi.boost - dt * 1.15);

            // jumping arc
            let jumpY = 0;
            let pitch = 0;
            if (koi.jump >= 0) {
              koi.jump += dt;
              const jp = Math.min(1, koi.jump / koi.jumpDur);
              jumpY = Math.sin(Math.PI * jp) * (koi.gold ? 1.25 : 1.05);
              pitch = Math.sin(Math.PI * jp) * 0.62;
              if (koi.jump >= koi.jumpDur) {
                spawnSplash(koi.pos.x, koi.pos.z, lite ? 8 : 20, 0.85);
                addRipple(koi.pos.x, koi.pos.z, 1.0);
                koi.jump = -1;
              }
            }
            koi.root.position.set(koi.pos.x, 0, koi.pos.z);
            koi.root.rotation.y = koi.heading;
            koi.inner.position.y = 0.42 + Math.sin(elapsed * 1.6 + koi.phase) * 0.03 + jumpY;
            koi.inner.rotation.z = pitch;
            koi.inner.rotation.x = 0.1 + Math.sin(elapsed * 1.1 + koi.phase) * 0.06;

            // golden sparkle
            if (koi.gold) {
              (koi.goldMat.emissiveIntensity as number) = 0.34 + Math.sin(elapsed * 4 + koi.phase) * 0.12;
              koi.goldMat.emissive.setRGB(0.45, 0.27, 0.03);
            }
            // pectoral flutter
            for (const pec of koi.pectorals) {
              const flutter = Math.sin(elapsed * 3.1 + koi.phase + pec.side) * 0.13;
              pec.mesh.rotation.y = pec.base + pec.side * flutter;
            }
          });

          // pellets bob & expire
          for (const pe of pellets) {
            if (!pe.alive) continue;
            pe.life -= dt;
            pe.mesh.position.y = 0.065 + Math.sin(elapsed * 2.2 + pe.phase) * 0.018;
            if (pe.life <= 0) {
              pe.alive = false;
              pe.mesh.visible = false;
            }
          }

          // splash particles
          let anySplash = false;
          for (let i = 0; i < MAX_SPLASH; i++) {
            if (splashLife[i] <= 0) continue;
            anySplash = true;
            splashLife[i] -= dt;
            splashVel[i * 3 + 1] -= 6.5 * dt;
            splashPos[i * 3] += splashVel[i * 3] * dt;
            splashPos[i * 3 + 1] += splashVel[i * 3 + 1] * dt;
            splashPos[i * 3 + 2] += splashVel[i * 3 + 2] * dt;
            if (splashPos[i * 3 + 1] < 0.02 || splashLife[i] <= 0) {
              splashLife[i] = 0;
              splashPos[i * 3 + 1] = -50;
            }
          }
          if (anySplash) (splashGeo.attributes.position as THREE_NS.BufferAttribute).needsUpdate = true;
          splashMat.color.copy(cur.light);

          // atmosphere
          if (atmo.visible && p.atmoKind !== 'none') {
            const kind = p.atmoKind;
            for (let i = 0; i < ATMO; i++) {
              const s = atmoSeed[i];
              if (kind === 'fireflies') {
                atmoPos[i * 3] += Math.sin(elapsed * 0.7 + s) * 0.004;
                atmoPos[i * 3 + 1] += Math.sin(elapsed * 0.9 + s * 2.0) * 0.0035;
                atmoPos[i * 3 + 2] += Math.cos(elapsed * 0.6 + s) * 0.004;
              } else if (kind === 'petals') {
                atmoPos[i * 3] += (0.28 + Math.sin(s) * 0.18) * dt;
                atmoPos[i * 3 + 1] -= (0.42 + Math.sin(s * 3) * 0.16) * dt;
                atmoPos[i * 3 + 2] += Math.sin(elapsed * 0.8 + s) * 0.22 * dt;
                if (atmoPos[i * 3 + 1] < 0.05) {
                  atmoPos[i * 3 + 1] = 3.8 + Math.random() * 0.5;
                  atmoPos[i * 3] = -5.5 + Math.random() * 6;
                }
                if (atmoPos[i * 3] > 5.5) atmoPos[i * 3] = -5.5;
              } else {
                atmoPos[i * 3] += Math.sin(elapsed * 0.5 + s) * 0.12 * dt;
                atmoPos[i * 3 + 1] -= (0.38 + (s % 1) * 0.3) * dt;
                if (atmoPos[i * 3 + 1] < 0.02) {
                  atmoPos[i * 3 + 1] = 3.9 + Math.random() * 0.4;
                  atmoPos[i * 3] = (Math.random() - 0.5) * 10.5;
                }
              }
            }
            (atmoGeo.attributes.position as THREE_NS.BufferAttribute).needsUpdate = true;
          }
        };

        const draw = () => renderer.render(scene, camera);

        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          if (paused || !onScreen) return;
          if (now - lastFrame < 31) return; // ~30 fps cap: calm water, low CPU
          const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0.016;
          lastFrame = now;
          if (seasonRef.current !== seasonKey) seasonKey = seasonRef.current;
          update(dt, (now - clockStart) / 1000);
          draw();
        };

        // initial simulation so the pond looks alive on first paint
        for (let i = 0; i < 120; i++) update(0.016, 0);
        draw();
        lastFrame = 0;
        raf = requestAnimationFrame(loop);

        dispose = () => {
          cancelAnimationFrame(raf);
          resizeObs?.disconnect();
          if (!resizeObs) window.removeEventListener('resize', resize);
          io?.disconnect();
          document.removeEventListener('visibilitychange', onVisibility);
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerleave', onPointerLeave);
          canvas.removeEventListener('webglcontextlost', onContextLost);
          bodyGeo.dispose();
          tailGeoA.dispose();
          tailGeoC.dispose();
          pectoralGeo.dispose();
          pelvicGeo.dispose();
          dorsalGeo.dispose();
          shadowGeo.dispose();
          pelletGeo.dispose();
          waterGeo.dispose();
          waterMat.dispose();
          bodyNormalTex.dispose();
          bodyGoldTex.dispose();
          finTex.dispose();
          dotTex.dispose();
          splashGeo.dispose();
          atmoGeo.dispose();
          scene.environment?.dispose?.();
          renderer.dispose();
          canvas.remove();
        };
      } catch (err) {
        if (!cancelled) {
          document.documentElement.dataset.pond = 'failed';
          host.dataset.error = '1';
          console.warn('Pond scene unavailable', err);
        }
      }
    })();

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return <div className="pond__host" ref={hostRef} />;
}
