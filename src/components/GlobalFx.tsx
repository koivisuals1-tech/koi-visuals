import { useEffect, useRef } from 'react';

type TrailPoint = { x: number; y: number; l: number };
type Wave = { x: number; y: number; r: number; l: number };
type Spark = { x: number; y: number; vx: number; vy: number; l: number };

/** UI panels and cards are a dead zone: no trail, ripples or sparks over them. */
const DEAD_ZONE = [
  '.panel',
  '.tile',
  '.feat',
  '.steps > li',
  '.dl',
  '.dl__hash',
  '.faq details',
  '.join',
  '.lightbox__in',
  '.site-announce',
].join(',');

function inDeadZone(e: PointerEvent): boolean {
  const t = e.target;
  return t instanceof Element && t.closest(DEAD_ZONE) !== null;
}

function readAccent(): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return [227, 18, 29];
}

/**
 * Full-page background layer from the original KoiVisuals first screen:
 * an accent-colored pointer trail, click ripples and sparks behind the content.
 * Works on every page, follows the active koi accent, and only runs while
 * there is something to animate.
 */
export function GlobalFx() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = window.innerWidth;
    let H = window.innerHeight;
    let dpr = 1;
    let accent: [number, number, number] = readAccent();
    let trail: TrailPoint[] = [];
    let waves: Wave[] = [];
    let sparks: Spark[] = [];
    let raf = 0;
    let last = 0;
    let running = false;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const frame = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
      last = now;
      const f = dt * 60;
      c.clearRect(0, 0, W, H);
      const rgb = accent.map(Math.round);
      c.lineCap = 'round';

      if (trail.length > 1) {
        for (let i = 1; i < trail.length; i++) {
          trail[i - 1].l -= dt * 2.4;
          const prev = trail[i - 2];
          const a = trail[i - 1];
          const b = trail[i];
          if (a.l <= 0) continue;
          // Smooth curve through the midpoints instead of hard polyline corners.
          const x0 = prev ? (prev.x + a.x) / 2 : a.x;
          const y0 = prev ? (prev.y + a.y) / 2 : a.y;
          const x1 = (a.x + b.x) / 2;
          const y1 = (a.y + b.y) / 2;
          c.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.l * 0.5})`;
          c.lineWidth = a.l * 3;
          c.beginPath();
          c.moveTo(x0, y0);
          c.quadraticCurveTo(a.x, a.y, x1, y1);
          c.stroke();
        }
        const tailPrev = trail[trail.length - 2];
        const tail = trail[trail.length - 1];
        if (tail.l > 0) {
          c.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${tail.l * 0.5})`;
          c.lineWidth = tail.l * 3;
          c.beginPath();
          c.moveTo((tailPrev.x + tail.x) / 2, (tailPrev.y + tail.y) / 2);
          c.lineTo(tail.x, tail.y);
          c.stroke();
        }
        tail.l -= dt * 2.4;
      }
      trail = trail.filter((p) => p.l > 0);

      for (const w of waves) {
        w.r += f * 5;
        w.l -= dt * 0.9;
        for (let i = 0; i < 3; i++) {
          const r = w.r - i * 26;
          if (r > 0) {
            c.strokeStyle = `rgba(255,255,255,${Math.max(w.l, 0) * (0.5 - i * 0.14)})`;
            c.lineWidth = 1.5;
            c.beginPath();
            c.arc(w.x, w.y, r, 0, Math.PI * 2);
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
        if (s.l <= 0) continue;
        c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${s.l})`;
        c.beginPath();
        c.arc(s.x, s.y, 3 * s.l, 0, Math.PI * 2);
        c.fill();
      }
      sparks = sparks.filter((s) => s.l > 0);

      if (trail.length || waves.length || sparks.length) {
        raf = requestAnimationFrame(frame);
      } else {
        running = false;
        last = 0;
        c.clearRect(0, 0, W, H);
      }
    };

    const kick = () => {
      if (running) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      if (calm) return;
      if (inDeadZone(e)) {
        // Break the trail over panels so it never draws a line jumping across them.
        trail = [];
        return;
      }
      accent = readAccent();
      trail.push({ x: e.clientX, y: e.clientY, l: 1 });
      if (trail.length > 180) trail.splice(0, trail.length - 180);
      kick();
    };

    const onDown = (e: PointerEvent) => {
      if (inDeadZone(e)) return;
      accent = readAccent();
      waves.push({ x: e.clientX, y: e.clientY, r: 0, l: 1 });
      if (!calm) {
        for (let i = 0; i < 22; i++) {
          const a = Math.random() * Math.PI * 2;
          const s = 1 + Math.random() * 5;
          sparks.push({ x: e.clientX, y: e.clientY, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 1 });
        }
      }
      kick();
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      c.clearRect(0, 0, W, H);
    };
  }, []);

  return <canvas ref={ref} className="global-fx" aria-hidden="true" />;
}
