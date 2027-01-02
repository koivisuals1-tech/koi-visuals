import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { asset } from '../data/site';
import { scrollToSection } from './Header';

const SKINS: [number, number, number][] = [
  [227, 18, 29],
  [240, 160, 20],
  [40, 120, 235],
  [225, 60, 150],
];

const VERT = `attribute vec2 p;uniform float t,head,rot,amp,sc;uniform vec2 tilt;varying vec2 uv;
void main(){uv=p;vec2 d=p-.5;float r=length(d),a=atan(d.y,d.x);
float s=mod(a-head+1.2,6.28318)-1.2;float k=clamp(s/3.,0.,1.);
r+=sin(s*2.6-t*3.)*amp*(.004+.026*k*k);
r+=sin(s*7.-t*4.)*.006*smoothstep(.06,.14,abs(r-.29));
a+=rot+sin(t*1.5-s)*.025*k;
vec2 q=vec2(cos(a),sin(a))*r*sc;q+=tilt*(.025+q.yx*0.);
float z=1.+dot(q,tilt)*.35;gl_Position=vec4(q.x*2.,-q.y*2.,0.,z);}`;

const FRAG = `precision mediump float;uniform sampler2D tx;uniform vec3 c;varying vec2 uv;
void main(){vec4 x=texture2D(tx,uv);vec3 v=x.rgb/max(x.a,.001);
float red=smoothstep(.08,.45,v.r-max(v.g,v.b));
v=mix(v,c*(v.r*1.1)+max(v.g-.15,0.)*.5,red);gl_FragColor=vec4(v*x.a,x.a);}`;

const UNIFORM_NAMES = ['t', 'head', 'rot', 'amp', 'sc', 'tilt', 'c'] as const;

/**
 * The original KoiVisuals first screen: two WebGL koi circling in yin-yang,
 * a translucent canvas FX layer (trail, ripples, sparks) and click-to-recolor.
 */
export function KoiHero() {
  const fxRef = useRef<HTMLCanvasElement>(null);
  const koiRef = useRef<HTMLCanvasElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const fx = fxRef.current;
    const koi = koiRef.current;
    if (!fx || !koi) return;

    let disposed = false;
    const root = document.documentElement;
    const prevAccent = root.style.getPropertyValue('--accent');
    const prevAccentHi = root.style.getPropertyValue('--accent-hi');
    const prevAccentInk = root.style.getPropertyValue('--accent-ink');

    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const on = { trail: true, ripple: true };
    let skin = 0;
    let col = [...SKINS[0]];
    const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, seen: 0 };
    const sm = { x: 0, y: 0 };
    let trail: { x: number; y: number; l: number }[] = [];
    let waves: { x: number; y: number; r: number; l: number }[] = [];
    let sparks: { x: number; y: number; vx: number; vy: number; l: number }[] = [];
    let boost = 0;
    let pulse = 0;

    const c = fx.getContext('2d');
    const gl = koi.getContext('webgl', { premultipliedAlpha: true }) as WebGLRenderingContext | null;

    const applyAccent = () => {
      const rgb = SKINS[skin];
      root.style.setProperty('--accent', `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
      root.style.setProperty('--accent-hi', `rgb(${Math.min(255, rgb[0] + 20)}, ${Math.min(255, rgb[1] + 32)}, ${Math.min(255, rgb[2] + 32)})`);
      root.style.setProperty('--accent-ink', rgb[0] > 170 && rgb[1] > 140 ? '#120c00' : '#ffffff');
    };
    applyAccent();

    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.seen = 1;
      if (on.trail && !calm) trail.push({ x: e.clientX, y: e.clientY, l: 1 });
    };
    const onDown = (e: PointerEvent) => {
      if (!on.ripple) return;
      const x = e.clientX;
      const y = e.clientY;
      waves.push({ x, y, r: 0, l: 1 });
      if (!calm) {
        for (let i = 0; i < 22; i++) {
          const a = Math.random() * 6.28;
          const s = 1 + Math.random() * 5;
          sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 1 });
        }
      }
    };
    const poke = () => {
      skin = (skin + 1) % SKINS.length;
      boost = calm ? 0 : 3.2;
      pulse = 1;
      applyAccent();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        poke();
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    koi.addEventListener('click', poke);
    koi.addEventListener('keydown', onKey);

    let U: Partial<Record<(typeof UNIFORM_NAMES)[number], WebGLUniformLocation | null>> = {};
    let program: WebGLProgram | null = null;
    const textures: { t?: WebGLTexture }[] = [{}, {}];

    if (gl) {
      const compile = (type: number, src: string) => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        return sh;
      };
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      program = gl.createProgram();
      if (vs && fs && program) {
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.useProgram(program);
          const N = 64;
          const v: number[] = [];
          for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
              for (const [i, j] of [
                [0, 0],
                [1, 0],
                [0, 1],
                [0, 1],
                [1, 0],
                [1, 1],
              ]) {
                v.push((x + i) / N, (y + j) / N);
              }
            }
          }
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
          const loc = gl.getAttribLocation(program, 'p');
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
          for (const n of UNIFORM_NAMES) U[n] = gl.getUniformLocation(program, n);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        } else {
          program = null;
        }
      }
    }

    const sources = [asset('media/koi-a.webp'), asset('media/koi-b.webp')];
    const imgs = sources.map((src, idx) => {
      const im = new Image();
      im.onload = () => {
        if (disposed || !gl || !program) return;
        const t = gl.createTexture();
        if (!t) return;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        textures[idx].t = t;
      };
      im.src = src;
      return im;
    });

    let W = 0;
    let H = 0;
    const size = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      fx.width = Math.round(W * d);
      fx.height = Math.round(H * d);
      c?.setTransform(d, 0, 0, d, 0, 0);
      koi.width = koi.height = Math.round(koi.clientWidth * d);
    };
    size();
    window.addEventListener('resize', size);

    let raf = 0;
    let last = 0;
    let rot = 0;
    let t = 0;
    let onScreen = true;

    const frame = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
      last = now;
      if (!onScreen || document.hidden) return;
      const f = dt * 60;
      boost *= Math.pow(0.97, f);
      pulse *= Math.pow(0.94, f);
      t += dt * (calm ? 0.25 : 1 + boost);
      rot -= dt * (calm ? 0 : 0.12 + boost);
      const e = 1 - Math.pow(0.94, f);
      sm.x += ((mouse.seen ? mouse.x / Math.max(W, 1) - 0.5 : 0) - sm.x) * e;
      sm.y += ((mouse.seen ? mouse.y / Math.max(H, 1) - 0.5 : 0) - sm.y) * e;
      col = col.map((v, i) => v + (SKINS[skin][i] - v) * e * 1.5);

      if (gl && program) {
        gl.viewport(0, 0, koi.width, koi.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(U.t ?? null, t);
        gl.uniform1f(U.rot ?? null, rot + sm.x * 0.7);
        gl.uniform1f(U.amp ?? null, (calm ? 0.3 : 1) + boost * 0.4);
        gl.uniform1f(U.sc ?? null, 0.96 + pulse * 0.07 - pulse * pulse * 0.12);
        gl.uniform2f(U.tilt ?? null, calm ? 0 : sm.x, calm ? 0 : sm.y);
        gl.uniform3f(U.c ?? null, col[0] / 255, col[1] / 255, col[2] / 255);
        textures.forEach((o, i) => {
          if (!o.t) return;
          gl.bindTexture(gl.TEXTURE_2D, o.t);
          gl.uniform1f(U.head ?? null, 2.88 + i * 3.14159);
          gl.drawArrays(gl.TRIANGLES, 0, 24576);
        });
      }

      if (c) {
        c.clearRect(0, 0, W, H);
        const rgb = col.map(Math.round);
        c.lineCap = 'round';
        trail.forEach((p) => (p.l -= dt * 2.4));
        trail = trail.filter((p) => p.l > 0);
        for (let i = 1; i < trail.length; i++) {
          const a = trail[i - 1];
          const b = trail[i];
          c.strokeStyle = `rgba(${rgb},${b.l * 0.5})`;
          c.lineWidth = b.l * 3;
          c.beginPath();
          c.moveTo(a.x, a.y);
          c.lineTo(b.x, b.y);
          c.stroke();
        }
        for (const w of waves) {
          w.r += f * 5;
          w.l -= dt * 0.9;
          for (let i = 0; i < 3; i++) {
            const r = w.r - i * 26;
            if (r > 0) {
              c.strokeStyle = `rgba(255,255,255,${Math.max(w.l, 0) * (0.5 - i * 0.14)})`;
              c.lineWidth = 1.5;
              c.beginPath();
              c.arc(w.x, w.y, r, 0, 7);
              c.stroke();
            }
          }
        }
        waves = waves.filter((w) => w.l > 0);
        for (const s of sparks) {
          s.x += s.vx * f;
          s.y += s.vy * f;
          s.vx *= 0.96;
          s.vy *= 0.96;
          s.l -= dt * 1.4;
          c.fillStyle = `rgba(${rgb},${Math.max(s.l, 0)})`;
          c.beginPath();
          c.arc(s.x, s.y, 3 * Math.max(s.l, 0), 0, 7);
          c.fill();
        }
        sparks = sparks.filter((s) => s.l > 0);
      }
    };
    raf = requestAnimationFrame(frame);

    let io: IntersectionObserver | undefined;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entries) => {
          onScreen = entries.some((en) => en.isIntersecting);
          if (onScreen) last = 0;
        },
        { threshold: 0 },
      );
      io.observe(koi);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      io?.disconnect();
      window.removeEventListener('resize', size);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      koi.removeEventListener('click', poke);
      koi.removeEventListener('keydown', onKey);
      imgs.forEach((im) => {
        im.onload = null;
      });
      if (gl) {
        textures.forEach((o) => o.t && gl.deleteTexture(o.t));
        if (program) gl.deleteProgram(program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      root.style.setProperty('--accent', prevAccent || '#e3121d');
      root.style.setProperty('--accent-hi', prevAccentHi || '#ff3b45');
      root.style.setProperty('--accent-ink', prevAccentInk || '#ffffff');
    };
  }, []);

  return (
    <header className="koi-hero" id="top">
      <canvas className="koi-fx" ref={fxRef} aria-hidden="true" />
      <canvas
        className="koi-canvas"
        ref={koiRef}
        tabIndex={0}
        role="button"
        aria-label="Два кои. Нажмите, чтобы сменить окрас"
      />
      <h1 aria-label="KoiVisuals">
        {'KoiVisuals'.split('').map((ch, i) => (
          <span key={i} aria-hidden="true" style={{ animationDelay: `${(i * 0.07).toFixed(2)}s` }}>
            {ch}
          </span>
        ))}
      </h1>
      <p className="koi-hero__sub">Визуальный клиент для Minecraft 1.21.11. Нажмите на кои.</p>
      <button type="button" className="koi-hero__btn" onClick={() => scrollToSection('download', navigate, pathname)}>
        Скачать клиент
      </button>
    </header>
  );
}
