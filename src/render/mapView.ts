import { Game, LY_PER_UNIT } from '../game/game';
import { Star, STAR_INFO, GALAXY_SIZE } from '../core/galaxy';
import { habitColor } from '../core/habitability';

export class MapView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private game: Game;
  view = { cx: GALAXY_SIZE / 2, cy: GALAXY_SIZE / 2, scale: 0.08 };
  target: { x: number; y: number } | null = null;
  hover: Star | null = null;
  onTarget?: (x: number, y: number, star: Star | null) => void;
  onHover?: (star: Star | null) => void;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
  private buf: Star[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; scale: number } | null = null;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.game = game;
    this.bind();
  }

  setGame(g: Game): void {
    this.game = g;
    this.target = null;
    this.hover = null;
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
  }

  fit(): void {
    this.view.cx = GALAXY_SIZE / 2;
    this.view.cy = GALAXY_SIZE / 2;
    this.view.scale = (Math.min(this.w, this.h) / GALAXY_SIZE) * 0.95 || 0.08;
  }

  centerOn(x: number, y: number, scale?: number): void {
    this.view.cx = x;
    this.view.cy = y;
    if (scale) this.view.scale = scale;
  }

  private sx(x: number): number {
    return (x - this.view.cx) * this.view.scale + this.w / 2;
  }
  private sy(y: number): number {
    return (y - this.view.cy) * this.view.scale + this.h / 2;
  }
  toWorld(px: number, py: number): { x: number; y: number } {
    return { x: (px - this.w / 2) / this.view.scale + this.view.cx, y: (py - this.h / 2) / this.view.scale + this.view.cy };
  }

  private zoomAt(px: number, py: number, factor: number): void {
    const before = this.toWorld(px, py);
    const minS = (Math.min(this.w, this.h) / GALAXY_SIZE) * 0.6;
    this.view.scale = Math.min(8, Math.max(minS, this.view.scale * factor));
    const after = this.toWorld(px, py);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
  }

  zoom(factor: number): void {
    this.zoomAt(this.w / 2, this.h / 2, factor);
  }

  private pickStar(px: number, py: number, touch = false): Star | null {
    const w = this.toWorld(px, py);
    return this.game.galaxy.nearestStar(w.x, w.y, Math.max((touch ? 24 : 12) / this.view.scale, 1));
  }

  private bind(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.view.scale };
        this.drag = null;
        return;
      }
      this.drag = { x: e.offsetX, y: e.offsetY, cx: this.view.cx, cy: this.view.cy, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const target = this.pinch.scale * (d / this.pinch.d);
        this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / this.view.scale);
        return;
      }
      if (this.drag) {
        const dx = e.offsetX - this.drag.x;
        const dy = e.offsetY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > (e.pointerType === 'mouse' ? 5 : 10)) this.drag.moved = true;
        if (this.drag.moved) {
          this.view.cx = this.drag.cx - dx / this.view.scale;
          this.view.cy = this.drag.cy - dy / this.view.scale;
        }
        return;
      }
      const s = this.pickStar(e.offsetX, e.offsetY);
      if (s !== this.hover) {
        this.hover = s;
        this.onHover?.(s);
      }
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.drag && !this.drag.moved && e.type === 'pointerup') {
        const s = this.pickStar(e.offsetX, e.offsetY, e.pointerType !== 'mouse');
        const w = this.toWorld(e.offsetX, e.offsetY);
        const x = Math.round(s ? s.x : Math.max(0, Math.min(GALAXY_SIZE, w.x)));
        const y = Math.round(s ? s.y : Math.max(0, Math.min(GALAXY_SIZE, w.y)));
        this.target = { x, y };
        this.onTarget?.(x, y, s);
        if (s) {
          this.hover = s;
          this.onHover?.(s);
        }
      }
      this.drag = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => {
      if (!this.drag && this.hover) {
        this.hover = null;
        this.onHover?.(null);
      }
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.18 : 1 / 1.18);
    }, { passive: false });
  }

  draw(t: number): void {
    if (this.w < 10 || this.canvas.clientWidth !== Math.round(this.w) || this.canvas.clientHeight !== Math.round(this.h)) this.resize();
    if (this.w < 10) return;
    const ctx = this.ctx;
    const g = this.game;
    const gal = g.galaxy;
    const s = this.view.scale;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#02030a';
    ctx.fillRect(0, 0, this.w, this.h);

    // Brilho da galáxia
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.95;
    ctx.drawImage(gal.texture(), this.sx(0), this.sy(0), GALAXY_SIZE * s, GALAXY_SIZE * s);
    ctx.globalAlpha = 1;

    // Grade de setores
    ctx.strokeStyle = 'rgba(120,170,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const x = Math.round(this.sx(i * 1000)) + 0.5;
      const y = Math.round(this.sy(i * 1000)) + 0.5;
      ctx.moveTo(x, this.sy(0));
      ctx.lineTo(x, this.sy(GALAXY_SIZE));
      ctx.moveTo(this.sx(0), y);
      ctx.lineTo(this.sx(GALAXY_SIZE), y);
    }
    ctx.stroke();
    if (s * 1000 > 70) {
      ctx.fillStyle = 'rgba(140,180,255,0.35)';
      ctx.font = '11px ui-monospace, monospace';
      for (let i = 0; i < 10; i++) {
        for (let j = 0; j < 10; j++) {
          ctx.fillText(`${'ABCDEFGHIJ'[i]}${j}`, this.sx(i * 1000) + 5, this.sy(j * 1000) + 14);
        }
      }
    }

    // Estrelas visíveis
    const tl = this.toWorld(-20, -20);
    const br = this.toWorld(this.w + 20, this.h + 20);
    const stars = gal.starsInRect(tl.x, tl.y, br.x, br.y, this.buf);
    const zoomF = Math.min(2.6, Math.max(0.45, s * 5));
    for (const st of stars) {
      const info = STAR_INFO[st.cls];
      const x = this.sx(st.x);
      const y = this.sy(st.y);
      const r = info.size * zoomF;
      ctx.fillStyle = info.color;
      if (st.cls === 'X') {
        // buraco negro giratório: anel laranja com centro escuro
        const R = Math.max(2.2, r);
        ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.arc(x, y, R * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = info.color;
        ctx.lineWidth = Math.max(1.2, R * 0.45);
        ctx.beginPath();
        ctx.ellipse(x, y, R * 1.9, R * 0.6, -0.25, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(x, y, R * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,160,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }
      if (r < 1.2) {
        ctx.globalAlpha = 0.55 + 0.3 * (info.size / 2.3);
        ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = 0.13;
        ctx.beginPath();
        ctx.arc(x, y, r * 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Buracos negros
    for (const bh of gal.blackHoles) {
      const x = this.sx(bh.x);
      const y = this.sy(bh.y);
      const R = bh.r * s;
      if (x < -R - 40 || y < -R - 40 || x > this.w + R + 40 || y > this.h + R + 40) continue;
      const core = Math.max(2.5, bh.core * s);
      const zone = ctx.createRadialGradient(x, y, core, x, y, Math.max(R, core + 2));
      zone.addColorStop(0, 'rgba(255,80,60,0.16)');
      zone.addColorStop(1, 'rgba(255,80,60,0.02)');
      ctx.fillStyle = zone;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(R, core + 2), 0, Math.PI * 2);
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,90,74,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      const disk = ctx.createRadialGradient(x, y, core * 0.9, x, y, core * 2.2);
      disk.addColorStop(0, 'rgba(255,240,200,0.95)');
      disk.addColorStop(0.25, 'rgba(255,150,60,0.75)');
      disk.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = disk;
      ctx.beginPath();
      ctx.ellipse(x, y, core * 2.2, core * 0.9, -0.35 + t * 0.00005, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(x, y, core, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,220,170,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, core * 1.08, 0, Math.PI * 2);
      ctx.stroke();
      if (R > 18 || bh.supermassive) {
        ctx.fillStyle = 'rgba(255,140,120,0.85)';
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText(`● ${bh.name}`, x + Math.max(R, 8) * 0.72 + 4, y - Math.max(R, 8) * 0.72);
      }
    }

    // Nomes com zoom alto (as estrelas reais da vizinhança aparecem antes)
    ctx.font = '11px system-ui, sans-serif';
    const boxes: [number, number, number, number][] = [];
    const ordered = [...stars].sort((a, b) => Number(!!b.real) - Number(!!a.real) || (b.real ? a.real!.ly - b.real.ly : 0));
    for (const st of ordered) {
      if (!(s > 0.55 || (st.real && s > 0.12))) continue;
      const x = this.sx(st.x) + 7;
      const y = this.sy(st.y) + 4;
      const w = ctx.measureText(st.name).width;
      // pula rótulos que encostariam em outro (vizinhança densa com zoom baixo)
      if (boxes.some(([bx, by, bw]) => x < bx + bw + 4 && x + w + 4 > bx && Math.abs(y - by) < 12)) continue;
      boxes.push([x, y, w, 12]);
      ctx.fillStyle = st.real ? 'rgba(255,225,170,0.9)' : 'rgba(200,215,255,0.7)';
      ctx.fillText(st.name, x, y);
    }

    // Sistemas visitados
    for (const idStr of Object.keys(g.state.visited)) {
      const v = g.state.visited[+idStr];
      const st = gal.stars[+idStr];
      const x = this.sx(st.x);
      const y = this.sy(st.y);
      if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) continue;
      ctx.strokeStyle = habitColor(v.best ?? (v.estBest !== null ? Math.min(v.estBest, 60) : null));
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(4, 5 * zoomF), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pistas
    ctx.save();
    for (const c of g.state.clues) {
      if (c.kind === 'circle') {
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = 'rgba(255,205,90,0.75)';
        ctx.fillStyle = 'rgba(255,205,90,0.05)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(this.sx(c.x), this.sy(c.y), c.r * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,215,120,0.9)';
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText(c.label, this.sx(c.x) - c.r * s * 0.7, this.sy(c.y) - c.r * s - 6);
      } else {
        const x = this.sx(c.x);
        const y = this.sy(c.y);
        const len = c.dist * 1.25 * s;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, len);
        grad.addColorStop(0, 'rgba(80,230,255,0.22)');
        grad.addColorStop(1, 'rgba(80,230,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, len, c.angle - c.spread / 2, c.angle + c.spread / 2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(80,230,255,0.6)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(c.angle) * c.dist * s, y + Math.sin(c.angle) * c.dist * s);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(80,230,255,0.9)';
        ctx.beginPath();
        ctx.arc(x + Math.cos(c.angle) * c.dist * s, y + Math.sin(c.angle) * c.dist * s, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Sol / Terra
    const home = gal.home;
    ctx.fillStyle = '#ffe9a0';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('☉ Terra', this.sx(home.x) + 8, this.sy(home.y) - 6);

    // Alvo
    const pos = g.state.pos;
    if (this.target) {
      const tx = this.sx(this.target.x);
      const ty = this.sy(this.target.y);
      const pv = g.preview(this.target.x, this.target.y);
      const danger = !pv.canAfford || pv.bhRisk > 0;
      ctx.strokeStyle = danger ? 'rgba(255,110,90,0.85)' : 'rgba(120,200,255,0.7)';
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -t * 0.03;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(this.sx(pos.x), this.sy(pos.y));
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      const rr = Math.max(pv.radius * s, 3);
      ctx.fillStyle = danger ? 'rgba(255,110,90,0.1)' : 'rgba(120,200,255,0.08)';
      ctx.beginPath();
      ctx.arc(tx, ty, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tx - 10, ty); ctx.lineTo(tx - 3, ty);
      ctx.moveTo(tx + 3, ty); ctx.lineTo(tx + 10, ty);
      ctx.moveTo(tx, ty - 10); ctx.lineTo(tx, ty - 3);
      ctx.moveTo(tx, ty + 3); ctx.lineTo(tx, ty + 10);
      ctx.stroke();
    }

    // Hover
    if (this.hover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(this.sx(this.hover.x), this.sy(this.hover.y), 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Régua de escala (anos-luz)
    const targetPx = 140;
    const units = targetPx / s;
    const ly = units * LY_PER_UNIT;
    const mag = Math.pow(10, Math.floor(Math.log10(ly)));
    const nice = [1, 2, 5, 10].map((m) => m * mag).reverse().find((v) => v <= ly) ?? mag;
    const barPx = (nice / LY_PER_UNIT) * s;
    const bx = this.w - barPx - 20;
    const by = this.h - 22;
    ctx.strokeStyle = 'rgba(200,215,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by - 5); ctx.lineTo(bx, by); ctx.lineTo(bx + barPx, by); ctx.lineTo(bx + barPx, by - 5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(200,215,255,0.8)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${nice.toLocaleString('pt-BR')} anos-luz`, bx + barPx / 2, by - 8);
    ctx.textAlign = 'left';

    // Nave
    const px = this.sx(pos.x);
    const py = this.sy(pos.y);
    const pulse = (Math.sin(t / 300) + 1) / 2;
    ctx.strokeStyle = `rgba(90,240,255,${0.35 + pulse * 0.5})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, py, 10 + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#5af0ff';
    ctx.beginPath();
    ctx.moveTo(px, py - 7);
    ctx.lineTo(px + 5, py + 5);
    ctx.lineTo(px, py + 2);
    ctx.lineTo(px - 5, py + 5);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText('AURORA', px + 12, py + 14);
  }
}
