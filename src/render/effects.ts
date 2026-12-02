// Animação do salto pelo buraco de minhoca + campo estelar da tela de título.

export function playWormhole(canvas: HTMLCanvasElement, duration: number, onMid?: () => void): Promise<void> {
  return new Promise((resolve) => {
    const ctx = canvas.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.display = 'block';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const streaks = Array.from({ length: 220 }, () => ({ a: Math.random() * Math.PI * 2, z: Math.random(), sp: 0.4 + Math.random() }));
    const start = performance.now();
    let midDone = false;
    const frame = (now: number) => {
      const t = Math.max(0, (now - start) / duration);
      if (t >= 0.5 && !midDone) {
        midDone = true;
        onMid?.();
      }
      const intensity = Math.sin(Math.min(1, t) * Math.PI);
      ctx.fillStyle = `rgba(2,2,10,${0.35})`;
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2 + Math.sin(t * 9) * 40 * intensity;
      const cy = h / 2 + Math.cos(t * 7) * 30 * intensity;
      const maxR = Math.hypot(w, h) * 0.6;

      // anéis do túnel
      for (let i = 0; i < 26; i++) {
        const z = ((i / 26 + t * 2.2) % 1);
        const r = Math.pow(z, 2.4) * maxR;
        const hue = 200 + 80 * Math.sin(i * 0.6 + t * 6);
        ctx.strokeStyle = `hsla(${hue},90%,${55 + 20 * z}%,${z * 0.6 * intensity + 0.05})`;
        ctx.lineWidth = 1 + z * 6;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.92, t * 2 + i * 0.1, 0, Math.PI * 2);
        ctx.stroke();
      }
      // riscos
      for (const s of streaks) {
        s.z += 0.012 * s.sp * (0.5 + intensity * 2.5);
        if (s.z > 1) {
          s.z = 0.02;
          s.a = Math.random() * Math.PI * 2;
        }
        const r0 = Math.pow(s.z, 2) * maxR;
        const r1 = Math.pow(Math.min(1, s.z + 0.05 * (0.5 + intensity)), 2) * maxR;
        ctx.strokeStyle = `rgba(200,230,255,${s.z * intensity})`;
        ctx.lineWidth = 1 + s.z * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(s.a) * r0, cy + Math.sin(s.a) * r0);
        ctx.lineTo(cx + Math.cos(s.a) * r1, cy + Math.sin(s.a) * r1);
        ctx.stroke();
      }
      // núcleo
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 120 + 80 * intensity);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * intensity})`);
      g.addColorStop(0.3, `rgba(160,120,255,${0.4 * intensity})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // flash final
      if (t > 0.85) {
        ctx.fillStyle = `rgba(230,245,255,${(t - 0.85) / 0.15})`;
        ctx.fillRect(0, 0, w, h);
      }
      if (t < 1) requestAnimationFrame(frame);
      else {
        canvas.style.display = 'none';
        ctx.clearRect(0, 0, w, h);
        resolve();
      }
    };
    ctx.fillStyle = '#02020a';
    ctx.fillRect(0, 0, w, h);
    requestAnimationFrame(frame);
  });
}

export class Starfield {
  private ctx: CanvasRenderingContext2D;
  private stars = Array.from({ length: 400 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
  private raf = 0;
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }
  start(): void {
    const loop = () => {
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  stop(): void {
    cancelAnimationFrame(this.raf);
  }
  private draw(): void {
    const c = this.canvas;
    const w = (c.width = c.clientWidth);
    const h = (c.height = c.clientHeight);
    const ctx = this.ctx;
    ctx.fillStyle = '#02030a';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w * 0.7, h * 0.3, 0, w * 0.7, h * 0.3, Math.max(w, h) * 0.7);
    g.addColorStop(0, 'rgba(90,60,170,0.25)');
    g.addColorStop(0.5, 'rgba(20,60,120,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const s of this.stars) {
      s.z -= 0.0012;
      if (s.z <= 0.01) {
        s.z = 1;
        s.x = Math.random() * 2 - 1;
        s.y = Math.random() * 2 - 1;
      }
      const px = w / 2 + (s.x / s.z) * w * 0.5;
      const py = h / 2 + (s.y / s.z) * h * 0.5;
      if (px < 0 || py < 0 || px > w || py > h) continue;
      const size = (1 - s.z) * 2.2;
      ctx.fillStyle = `rgba(210,225,255,${1 - s.z})`;
      ctx.fillRect(px, py, size, size);
    }
  }
}
