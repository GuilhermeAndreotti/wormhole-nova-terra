import { Game } from '../game/game';
import { STAR_INFO } from '../core/galaxy';
import { planetLook, Planet, StarSystem } from '../core/system';
import { habitColor } from '../core/habitability';
import { RNG } from '../core/rng';
import { MOON_INFO, ANOMALY_INFO, STATION_INFO } from '../core/destinations';

const TILT = 0.5;

interface Hit {
  x: number;
  y: number;
  r: number;
  idx: number;
}

export class SystemView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private game: Game;
  selected: number | null = null;
  hover: number | null = null;
  onSelect?: (idx: number | null) => void;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private hits: Hit[] = [];
  private bgStars: { x: number; y: number; a: number; s: number }[] = [];
  private beltDots: { a: number; r: number; s: number }[] = [];
  private lastSys: StarSystem | null = null;
  /** Superfície pré-desenhada de cada planeta (gerada uma vez, reaproveitada a cada quadro). */
  private surfaces = new Map<string, HTMLCanvasElement>();
  private time = 0;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.game = game;
    const rng = new RNG(1234);
    for (let i = 0; i < 260; i++) this.bgStars.push({ x: rng.next(), y: rng.next(), a: rng.range(0.15, 0.8), s: rng.range(0.5, 1.6) });
    canvas.addEventListener('pointermove', (e) => {
      const h = this.hitTest(e.offsetX, e.offsetY);
      this.hover = h;
      canvas.style.cursor = h !== null ? 'pointer' : 'default';
    });
    canvas.addEventListener('pointerdown', (e) => {
      const h = this.hitTest(e.offsetX, e.offsetY, e.pointerType !== 'mouse');
      this.selected = h;
      this.onSelect?.(h);
    });
  }

  setGame(g: Game): void {
    this.game = g;
    this.selected = null;
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
  }

  private hitTest(x: number, y: number, touch = false): number | null {
    let best: number | null = null;
    let bd = Infinity;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < Math.max(h.r + (touch ? 14 : 6), touch ? 26 : 14) && d < bd) {
        bd = d;
        best = h.idx;
      }
    }
    return best;
  }

  private orbitRadii(sys: StarSystem, maxR: number, starR: number): number[] {
    const n = sys.planets.length + (sys.belt ? 1 : 0);
    const inner = starR + 34;
    const step = (maxR - inner) / Math.max(1, n);
    const radii: number[] = [];
    let slot = 0;
    for (let i = 0; i < sys.planets.length; i++) {
      if (sys.belt && i === sys.beltIndex) slot++;
      radii.push(inner + step * (slot + 0.6));
      slot++;
    }
    return radii;
  }

  private auToPx(au: number, sys: StarSystem, radii: number[]): number {
    const orbits = sys.planets.map((p) => p.orbit);
    if (orbits.length === 1) return radii[0] * (au / orbits[0]);
    const la = Math.log(au);
    for (let i = 0; i < orbits.length - 1; i++) {
      const l0 = Math.log(orbits[i]);
      const l1 = Math.log(orbits[i + 1]);
      if (la <= l1 || i === orbits.length - 2) {
        const t = (la - l0) / (l1 - l0);
        return radii[i] + (radii[i + 1] - radii[i]) * t;
      }
    }
    return radii[radii.length - 1];
  }

  draw(dt: number): void {
    this.time += dt;
    if (this.w < 60 || this.h < 60 || this.canvas.clientWidth !== Math.round(this.w) || this.canvas.clientHeight !== Math.round(this.h)) this.resize();
    if (this.w < 60 || this.h < 60) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#03040b';
    ctx.fillRect(0, 0, this.w, this.h);
    for (const s of this.bgStars) {
      ctx.globalAlpha = s.a * (0.75 + 0.25 * Math.sin(this.time / 900 + s.x * 40));
      ctx.fillStyle = '#cfd8ff';
      ctx.fillRect(s.x * this.w, s.y * this.h, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    this.hits = [];

    const sys = this.game.currentSystem;
    if (!sys) {
      this.drawDeepSpace();
      return;
    }
    if (sys !== this.lastSys) {
      this.lastSys = sys;
      this.selected = null;
      const rng = new RNG(sys.star.id + 77);
      this.beltDots = [];
      for (let i = 0; i < 420; i++) this.beltDots.push({ a: rng.range(0, Math.PI * 2), r: rng.range(-9, 9), s: rng.range(0.6, 1.8) });
    }

    const info = STAR_INFO[sys.star.cls];
    const cx = this.w / 2;
    const cy = this.h / 2;
    const pad = this.w < 500 ? 18 : 40;
    const maxR = Math.min(this.w / 2 - pad, (this.h / 2 - pad) / TILT);
    const starR = Math.max(10, Math.min(40, 14 * info.size));
    const radii = this.orbitRadii(sys, maxR, starR);

    // Zona habitável
    const hz0 = this.auToPx(sys.hz[0], sys, radii);
    const hz1 = this.auToPx(sys.hz[1], sys, radii);
    if (hz1 > starR && hz0 < maxR * 1.3) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, TILT);
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(hz1, starR + 4), 0, Math.PI * 2);
      ctx.arc(0, 0, Math.max(hz0, starR + 2), 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(80,255,160,0.06)';
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(110,255,180,0.45)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText('ZONA HABITÁVEL', cx + (hz0 + hz1) / 2 - 42, cy - ((hz0 + hz1) / 2) * TILT - 4);
    }

    // Órbitas
    ctx.strokeStyle = 'rgba(140,170,255,0.16)';
    ctx.lineWidth = 1;
    for (const r of radii) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * TILT, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cinturão
    if (sys.belt) {
      const br = sys.beltIndex < radii.length
        ? (radii[sys.beltIndex - 1] + radii[sys.beltIndex]) / 2
        : radii[radii.length - 1] + (maxR - radii[radii.length - 1]) * 0.71;
      ctx.fillStyle = 'rgba(190,175,160,0.55)';
      for (const d of this.beltDots) {
        const a = d.a + this.time * 0.00002;
        ctx.fillRect(cx + Math.cos(a) * (br + d.r), cy + Math.sin(a) * (br + d.r) * TILT, d.s, d.s);
      }
    }

    // Posições
    const pos = sys.planets.map((p, i) => {
      const speed = 0.00018 / Math.pow(i + 1, 1.2);
      const a = p.phase + this.time * speed;
      return { p, x: cx + Math.cos(a) * radii[i], y: cy + Math.sin(a) * radii[i] * TILT, back: Math.sin(a) < 0 };
    });

    for (const q of pos) if (q.back) this.drawPlanet(q.p, q.x, q.y, cx, cy);
    if (sys.star.cls === 'X') this.drawHole(cx, cy, starR);
    else this.drawStar(cx, cy, starR, info.color);
    for (const q of pos) if (!q.back) this.drawPlanet(q.p, q.x, q.y, cx, cy);

    // Luas orbitando os planetas, estação e anomalia
    const moonsOf = new Map<number, number>();
    for (const m of sys.moons ?? []) {
      const q = pos[m.parent];
      if (!q) continue;
      const k = moonsOf.get(m.parent) ?? 0;
      moonsOf.set(m.parent, k + 1);
      const rr = m.parent >= 0 ? q.p.size + 6 + k * 5 : 10;
      const a = m.phase + this.time * (0.0012 / (k + 1));
      const mx = q.x + Math.cos(a) * rr;
      const my = q.y + Math.sin(a) * rr * 0.45;
      ctx.fillStyle = MOON_INFO[m.trait].colors[0];
      ctx.beginPath();
      ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sys.station) {
      const q = pos[sys.station.orbitOf] ?? pos[0];
      if (q) {
        const a = this.time * 0.0007 + sys.station.seed;
        const sx = q.x + Math.cos(a) * (q.p.size + 14);
        const sy2 = q.y + Math.sin(a) * (q.p.size + 14) * 0.45;
        const blink = Math.sin(this.time / 300) > 0;
        ctx.fillStyle = blink ? '#ffc14d' : '#8a6a2a';
        ctx.save();
        ctx.translate(sx, sy2);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-3, -3, 6, 6);
        ctx.restore();
        ctx.fillStyle = 'rgba(255,200,120,0.75)';
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillText(`${STATION_INFO[sys.station.kind].icon} ${sys.station.name}`, sx + 6, sy2 - 4);
      }
    }
    if (sys.anomaly) {
      const info = ANOMALY_INFO[sys.anomaly.kind];
      const a = (sys.anomaly.seed % 628) / 100;
      const ar = maxR * 0.93;
      const ax = cx + Math.cos(a) * ar;
      const ay = cy + Math.sin(a) * ar * TILT;
      const t = this.time / 1000;
      const halo = ctx.createRadialGradient(ax, ay, 0, ax, ay, 22);
      halo.addColorStop(0, hexA(info.color, 0.55));
      halo.addColorStop(1, hexA(info.color, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(ax, ay, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexA(info.color, 0.9);
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(ax, ay, 6 + i * 4, (6 + i * 4) * 0.6, t * (0.6 + i * 0.3), 0, Math.PI * 1.4);
        ctx.stroke();
      }
      ctx.fillStyle = hexA(info.color, 0.85);
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(info.label.toUpperCase(), ax - 30, ay + 30);
    }

    // Rótulos e marcadores
    const visit = this.game.currentVisit;
    for (const q of pos) {
      const p = q.p;
      const sel = this.selected === p.index;
      const hov = this.hover === p.index;
      const known = visit?.probed.includes(p.index);
      const scanned = visit?.scans[p.index] !== undefined;
      if (sel || hov) {
        ctx.strokeStyle = sel ? '#5af0ff' : 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(q.x, q.y, p.size + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.font = sel ? 'bold 12px system-ui, sans-serif' : '11px system-ui, sans-serif';
      ctx.fillStyle = sel ? '#e8fbff' : 'rgba(200,215,255,0.75)';
      const label = p.name.split(' ').pop() ?? p.name;
      ctx.fillText(p.special === 'terra' ? 'Terra' : label, q.x - 6, q.y + p.size + 16);
      if (known) {
        ctx.fillStyle = habitColor(p.habit);
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.fillText(`${Math.round(p.habit)}%`, q.x + p.size + 4, q.y - p.size);
      } else if (scanned) {
        ctx.fillStyle = 'rgba(160,190,255,0.8)';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText('◈', q.x + p.size + 3, q.y - p.size);
      }
      this.hits.push({ x: q.x, y: q.y, r: p.size, idx: p.index });
    }

    ctx.fillStyle = 'rgba(200,215,255,0.55)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`${sys.star.name} · ${info.label}`, 16, this.h - 16);
  }

  /** Buraco negro giratório: disco de acreção inclinado + anel de luz curvada por cima. */
  private drawHole(x: number, y: number, r: number): void {
    const ctx = this.ctx;
    const t = this.time / 1000;
    const R = r * 1.1;
    // brilho difuso
    const halo = ctx.createRadialGradient(x, y, R * 0.6, x, y, R * 4.2);
    halo.addColorStop(0, 'rgba(255,170,80,0.35)');
    halo.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, R * 4.2, 0, Math.PI * 2);
    ctx.fill();
    const disk = (y0: number, ry: number, alpha: number) => {
      const g = ctx.createRadialGradient(x, y0, R * 1.05, x, y0, R * 3.2);
      g.addColorStop(0, `rgba(255,240,200,${alpha})`);
      g.addColorStop(0.35, `rgba(255,170,80,${alpha * 0.85})`);
      g.addColorStop(1, 'rgba(255,110,40,0)');
      ctx.save();
      ctx.translate(x, y0);
      ctx.scale(1, ry);
      ctx.beginPath();
      ctx.arc(0, 0, R * 3.2, 0, Math.PI * 2);
      ctx.arc(0, 0, R * 1.05, 0, Math.PI * 2, true);
      ctx.restore();
      ctx.fillStyle = g;
      ctx.fill();
    };
    // metade de trás do disco (luz curvada passa por cima do horizonte)
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - R * 4, y - R * 4, R * 8, R * 4);
    ctx.clip();
    disk(y, 0.22, 0.9);
    ctx.restore();
    // anel de fótons (o disco de trás visto "por cima" do buraco)
    ctx.strokeStyle = 'rgba(255,220,160,0.85)';
    ctx.lineWidth = Math.max(2, R * 0.16);
    ctx.beginPath();
    ctx.ellipse(x, y, R * 1.25, R * 1.25, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();
    // horizonte de eventos
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,130,0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // metade da frente do disco
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - R * 4, y, R * 8, R * 4);
    ctx.clip();
    disk(y, 0.22, 1);
    ctx.restore();
    // grumos girando no disco
    ctx.fillStyle = 'rgba(255,235,190,0.8)';
    for (let i = 0; i < 14; i++) {
      const a = i * 2.39 + t * (0.9 + (i % 3) * 0.25);
      const rr = R * (1.4 + (i % 5) * 0.35);
      const py = y + Math.sin(a) * rr * 0.22;
      if (Math.sin(a) < 0 && Math.abs(Math.cos(a) * rr) < R) continue;
      ctx.fillRect(x + Math.cos(a) * rr, py, 1.6, 1.2);
    }
  }

  private drawStar(x: number, y: number, r: number, color: string): void {
    const ctx = this.ctx;
    const pulse = 1 + Math.sin(this.time / 700) * 0.03;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4.5 * pulse);
    g.addColorStop(0, color);
    g.addColorStop(0.18, color);
    g.addColorStop(0.3, hexA(color, 0.35));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 4.5 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawPlanet(p: Planet, x: number, y: number, sx: number, sy: number): void {
    const ctx = this.ctx;
    const r = p.size;
    const ang = Math.atan2(sy - y, sx - x);
    if (p.rings) {
      ctx.strokeStyle = 'rgba(230,210,170,0.45)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.9, r * 0.55, -0.35, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    // superfície facetada (cache) + sombra do lado oposto à estrela
    const surf = this.planetSurface(p, r);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(surf, x - r, y - r, r * 2, r * 2);
    const lx = x + Math.cos(ang) * r * 0.55;
    const ly = y + Math.sin(ang) * r * 0.55;
    const g = ctx.createRadialGradient(lx, ly, r * 0.15, x - Math.cos(ang) * r * 0.2, y - Math.sin(ang) * r * 0.2, r * 1.25);
    g.addColorStop(0, 'rgba(255,255,255,0.12)');
    g.addColorStop(0.45, 'rgba(0,0,0,0)');
    g.addColorStop(0.8, 'rgba(3,4,12,0.62)');
    g.addColorStop(1, 'rgba(3,4,12,0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
    if (p.special === 'eden' || p.kind === 'terrestre' || p.kind === 'oceanico') {
      ctx.strokeStyle = 'rgba(150,210,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 1.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (p.rings) {
      ctx.strokeStyle = 'rgba(230,210,170,0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.9, r * 0.55, -0.35, 0, Math.PI);
      ctx.stroke();
    }
  }

  /** Desenha a superfície do planeta uma vez: faixas, continentes, crateras ou rachaduras em facetas low-poly. */
  private planetSurface(p: Planet, r: number): HTMLCanvasElement {
    const key = `${p.seed}:${p.kind}:${Math.round(r)}`;
    const hit = this.surfaces.get(key);
    if (hit) return hit;
    const k = planetLook(p);
    const S = Math.max(16, Math.ceil(r * 2 * this.dpr * 1.5));
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const rng = new RNG(p.seed % 2147483647 || 7);
    const mix = (t: number) => lerpHex(k.c1, k.c2, t);
    g.fillStyle = mix(0.35);
    g.fillRect(0, 0, S, S);
    // facetas: grade triangular com tons levemente diferentes (visual low-poly)
    const cells = p.gas ? 6 : 7;
    const step = S / cells;
    const jit = (i: number, j: number): [number, number] => {
      const h = Math.sin(i * 12.9898 + j * 78.233 + p.seed) * 43758.5453;
      const f = h - Math.floor(h);
      return [i * step + (f - 0.5) * step * 0.6, j * step + (((f * 7) % 1) - 0.5) * step * 0.6];
    };
    for (let j = -1; j <= cells; j++) {
      for (let i = -1; i <= cells; i++) {
        const a = jit(i, j), b = jit(i + 1, j), cc = jit(i, j + 1), d = jit(i + 1, j + 1);
        for (const tri of [[a, b, cc], [b, d, cc]]) {
          const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3 / S;
          let t: number;
          if (p.gas) t = 0.5 + 0.5 * Math.sin(cy * 22 + Math.sin(i * 0.7) * 0.6 + (p.seed % 7));
          else t = 0.25 + rng.next() * 0.35;
          g.fillStyle = mix(Math.round(t * 5) / 5);
          g.beginPath();
          g.moveTo(...tri[0]);
          g.lineTo(...tri[1]);
          g.lineTo(...tri[2]);
          g.closePath();
          g.fill();
        }
      }
    }
    const blob = (cx: number, cy: number, rad: number, color: string, sides = 7) => {
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const rr = rad * (0.65 + rng.next() * 0.5);
        const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
        if (i) g.lineTo(px, py); else g.moveTo(px, py);
      }
      g.closePath();
      g.fill();
    };
    switch (p.kind) {
      case 'terrestre':
      case 'oceanico': {
        g.fillStyle = k.c2;
        g.fillRect(0, 0, S, S);
        const n = p.kind === 'oceanico' ? 3 : 6;
        for (let i = 0; i < n; i++) blob(rng.next() * S, rng.next() * S, S * (0.1 + rng.next() * 0.18), k.c1);
        g.globalAlpha = 0.55;
        for (let i = 0; i < 5; i++) g.fillRect(rng.next() * S, rng.next() * S, S * (0.2 + rng.next() * 0.3), Math.max(1, S * 0.025));
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(240,248,255,.85)';
        g.fillRect(0, 0, S, S * 0.08);
        g.fillRect(0, S * 0.93, S, S * 0.07);
        break;
      }
      case 'gelado':
        g.strokeStyle = lerpHex(k.c2, '#ffffff', 0.2);
        g.lineWidth = Math.max(1, S * 0.015);
        for (let i = 0; i < 6; i++) {
          g.beginPath();
          g.moveTo(rng.next() * S, rng.next() * S);
          for (let s = 0; s < 3; s++) g.lineTo(rng.next() * S, rng.next() * S);
          g.stroke();
        }
        break;
      case 'lava':
        g.fillStyle = k.c2;
        g.fillRect(0, 0, S, S);
        g.strokeStyle = k.c1;
        g.lineWidth = Math.max(1, S * 0.03);
        for (let i = 0; i < 7; i++) {
          g.beginPath();
          g.moveTo(rng.next() * S, rng.next() * S);
          for (let s = 0; s < 3; s++) g.lineTo(rng.next() * S, rng.next() * S);
          g.stroke();
        }
        break;
      case 'arido':
      case 'deserto':
        for (let i = 0; i < 7; i++) {
          const cx = rng.next() * S, cy = rng.next() * S, rad = S * (0.04 + rng.next() * 0.07);
          blob(cx, cy, rad, 'rgba(0,0,0,.22)', 6);
          blob(cx - rad * 0.2, cy - rad * 0.2, rad * 0.6, 'rgba(255,255,255,.08)', 6);
        }
        break;
      case 'toxico':
      case 'estufa':
        g.globalAlpha = 0.35;
        for (let i = 0; i < 6; i++) g.fillRect(0, rng.next() * S, S, S * (0.04 + rng.next() * 0.06));
        g.globalAlpha = 1;
        break;
    }
    this.surfaces.set(key, c);
    if (this.surfaces.size > 120) this.surfaces.delete(this.surfaces.keys().next().value!);
    return c;
  }

  private drawBlackHole(name: string, supermassive: boolean): void {
    const ctx = this.ctx;
    const cx = this.w / 2;
    const cy = this.h / 2;
    const R = Math.min(this.w, this.h) * (supermassive ? 0.16 : 0.11);
    const t = this.time / 1000;
    // lente gravitacional (anel de Einstein)
    const halo = ctx.createRadialGradient(cx, cy, R, cx, cy, R * 4);
    halo.addColorStop(0, 'rgba(255,170,90,0.25)');
    halo.addColorStop(0.4, 'rgba(160,90,255,0.08)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.w, this.h);
    const drawDisk = (back: boolean) => {
      for (let i = 0; i < 26; i++) {
        const rr = R * (1.5 + i * 0.09);
        const a = 1 - i / 26;
        ctx.strokeStyle = `rgba(${255},${Math.round(140 + 100 * a)},${Math.round(60 + 140 * a * a)},${0.08 + a * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rr, rr * 0.18, -0.12, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI);
        ctx.stroke();
      }
    };
    drawDisk(true);
    // disco "dobrado" por cima do horizonte
    ctx.strokeStyle = 'rgba(255,200,140,0.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy - R * 0.15, R * 1.35, R * 1.2, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,235,200,${0.75 + 0.2 * Math.sin(t * 2)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
    ctx.stroke();
    drawDisk(false);
    ctx.fillStyle = 'rgba(255,170,150,0.85)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(name.toUpperCase(), cx, this.h - 48);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(200,190,230,0.7)';
    ctx.fillText('Borda da zona de captura · o tempo aqui corre devagar', cx, this.h - 28);
    ctx.textAlign = 'left';
  }

  private drawDeepSpace(): void {
    const near = this.game.nearBlackHole();
    if (near) {
      this.drawBlackHole(near.bh.name, near.bh.supermassive);
      return;
    }
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(200,215,255,0.8)';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VAZIO INTERESTELAR', this.w / 2, this.h / 2 - 10);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(170,185,230,0.7)';
    ctx.fillText('Nenhuma estrela ao alcance dos sensores. Abra o mapa e salte novamente.', this.w / 2, this.h / 2 + 16);
    ctx.textAlign = 'left';
  }
}

function lerpHex(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((x >> s) & 255) + ((((y >> s) & 255) - ((x >> s) & 255)) * t));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
