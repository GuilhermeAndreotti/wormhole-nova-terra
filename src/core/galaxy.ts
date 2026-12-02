import { RNG, hash32, fbm, clamp, smoothstep } from './rng';
import { REAL_STARS, RealStar, mapDistance, REAL_RADIUS } from './realStars';

export const GALAXY_SIZE = 10000;
export const CELL = 50;
export const GRID = GALAXY_SIZE / CELL;
export const CENTER = GALAXY_SIZE / 2;

export type StarClass = 'O' | 'B' | 'A' | 'F' | 'G' | 'K' | 'M' | 'D' | 'X';

export interface StarClassInfo {
  label: string;
  L: number;
  color: string;
  size: number;
  stability: number;
  baseRadiation: number;
  desc: string;
}

export const STAR_INFO: Record<StarClass, StarClassInfo> = {
  O: { label: 'Gigante azul (O)', L: 20000, color: '#9bb0ff', size: 2.3, stability: 0.15, baseRadiation: 3, desc: 'Colossal e violenta. Vive pouco e banha tudo em radiação.' },
  B: { label: 'Estrela azul-branca (B)', L: 400, color: '#aabfff', size: 1.9, stability: 0.25, baseRadiation: 2, desc: 'Jovem e muito quente. Ventos estelares intensos.' },
  A: { label: 'Estrela branca (A)', L: 12, color: '#d4deff', size: 1.6, stability: 0.5, baseRadiation: 1, desc: 'Brilhante, com forte emissão ultravioleta.' },
  F: { label: 'Estrela branco-amarelada (F)', L: 2.5, color: '#f8f7ff', size: 1.4, stability: 0.85, baseRadiation: 1, desc: 'Um pouco mais quente que o Sol. Promissora.' },
  G: { label: 'Anã amarela (G)', L: 1, color: '#fff1b8', size: 1.3, stability: 1, baseRadiation: 0, desc: 'Gêmea do Sol. Estável por bilhões de anos.' },
  K: { label: 'Anã laranja (K)', L: 0.35, color: '#ffc98f', size: 1.15, stability: 0.95, baseRadiation: 0, desc: 'Calma e longeva. Excelente candidata.' },
  M: { label: 'Anã vermelha (M)', L: 0.04, color: '#ff8a5c', size: 0.95, stability: 0.55, baseRadiation: 1, desc: 'Comum e fria. Erupções estelares frequentes.' },
  D: { label: 'Anã branca (D)', L: 0.01, color: '#e8f0ff', size: 0.7, stability: 0.3, baseRadiation: 2, desc: 'Cadáver estelar. Raios X residuais.' },
  X: { label: 'Buraco negro giratório (X)', L: 0.45, color: '#ffb35a', size: 1.7, stability: 0.6, baseRadiation: 2, desc: 'Não há sol: um buraco negro supermassivo girando quase à velocidade da luz, cercado por um disco de acreção que aquece os planetas. Perto dele o tempo passa mais devagar.' },
};

export const STAR_ORDER: StarClass[] = ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'D', 'X'];

export type Region = 'nucleo' | 'braco' | 'nebulosa' | 'disco' | 'halo';

export const REGION_INFO: Record<Region, { label: string; desc: string }> = {
  nucleo: { label: 'Núcleo galáctico', desc: 'Denso e brilhante. Radiação intensa castiga cascos e corpos.' },
  braco: { label: 'Braço espiral', desc: 'Berçário estelar, cheio de estrelas jovens e parecidas com o Sol.' },
  nebulosa: { label: 'Nebulosa', desc: 'Gás ionizado: rica em energia exótica, mas distorce os saltos.' },
  disco: { label: 'Disco galáctico', desc: 'Região estável entre os braços espirais.' },
  halo: { label: 'Halo externo', desc: 'Periferia escura e esparsa da galáxia.' },
};

export interface BlackHole {
  id: number;
  x: number;
  y: number;
  r: number; // zona de captura (unidades do mapa)
  core: number; // horizonte de eventos efetivo
  name: string;
  supermassive: boolean;
}

export interface Star {
  id: number;
  x: number;
  y: number;
  cls: StarClass;
  name: string;
  region: Region;
  eden: number; // -1 = não é Éden
  home: boolean;
  /** Estrela real da vizinhança solar (nome, distância real, sistema conhecido). */
  real?: RealStar;
}

const CLASS_WEIGHTS: Record<Region, [StarClass, number][]> = {
  disco: [['O', 0.003], ['B', 0.012], ['A', 0.035], ['F', 0.08], ['G', 0.13], ['K', 0.2], ['M', 0.47], ['D', 0.07]],
  braco: [['O', 0.01], ['B', 0.035], ['A', 0.06], ['F', 0.1], ['G', 0.15], ['K', 0.18], ['M', 0.4], ['D', 0.065]],
  nucleo: [['O', 0.004], ['B', 0.015], ['A', 0.03], ['F', 0.06], ['G', 0.1], ['K', 0.25], ['M', 0.46], ['D', 0.08]],
  nebulosa: [['O', 0.02], ['B', 0.05], ['A', 0.07], ['F', 0.1], ['G', 0.13], ['K', 0.17], ['M', 0.4], ['D', 0.06]],
  halo: [['B', 0.002], ['A', 0.02], ['F', 0.06], ['G', 0.1], ['K', 0.2], ['M', 0.52], ['D', 0.1]],
};

const SYL = ['ka', 'ri', 'to', 'ze', 'lu', 'mar', 've', 'no', 'sa', 'qui', 'dra', 'el', 'ul', 'tor', 'pha', 'xi', 'ne', 'bel', 'gor', 'tha', 'is', 'an', 'or', 'vy', 'ce', 'mu', 'ra', 'den', 'sol', 'ky'];
const CATALOG = ['HD', 'GJ', 'KOI', 'TYC', 'NTR', 'AEU', 'HIP', 'LHS'];

export class Galaxy {
  readonly seed: number;
  readonly stars: Star[] = [];
  readonly grid: Int32Array;
  readonly edens: Star[] = [];
  readonly blackHoles: BlackHole[] = [];
  home!: Star;
  private rot: number;
  private tex: HTMLCanvasElement | null = null;

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.rot = (this.seed % 6283) / 1000;
    this.grid = new Int32Array(GRID * GRID).fill(-1);
    this.placeBlackHoles();
    this.generate();
    this.placeHome();
    this.placeRealStars();
    this.placeEdens();
    this.placeSpinningHoles();
  }

  /** Muito raro: alguns sistemas orbitam um buraco negro giratório em vez de uma estrela. */
  private placeSpinningHoles(): void {
    const rng = new RNG(hash32(this.seed, 23));
    const cands = this.stars.filter((s) => !s.home && !s.real && s.eden < 0 && s.region !== 'halo'
      && Math.hypot(s.x - this.home.x, s.y - this.home.y) > 600 && !this.blackHoleAt(s.x, s.y, 300));
    const chosen: Star[] = [];
    for (let tries = 0; tries < 400 && chosen.length < 5 && cands.length; tries++) {
      const s = rng.pick(cands);
      if (chosen.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 1400)) continue;
      chosen.push(s);
    }
    for (const s of chosen) s.cls = 'X';
  }

  radius(x: number, y: number): number {
    return Math.hypot(x - CENTER, y - CENTER);
  }

  armFactor(x: number, y: number): number {
    const dx = x - CENTER;
    const dy = y - CENTER;
    const r = Math.hypot(dx, dy);
    if (r < 1) return 0;
    const theta = Math.atan2(dy, dx);
    const phase = theta - Math.log(r / 300) * 2.1 + this.rot;
    const a = (Math.cos(2 * phase) + 1) / 2;
    const wobble = fbm(x / 900, y / 900, this.seed + 7, 3);
    return Math.pow(a, 4) * (0.5 + wobble);
  }

  density(x: number, y: number): number {
    const r = this.radius(x, y);
    if (r > GALAXY_SIZE * 0.49) return 0.004;
    const core = 0.85 * Math.exp(-((r / 650) ** 2));
    const disk = 0.1 * Math.exp(-r / 3000);
    const arm = 0.75 * this.armFactor(x, y) * Math.exp(-r / 4200) * smoothstep(300, 900, r);
    const edge = 1 - smoothstep(4300, 4900, r);
    return clamp((core + disk + arm) * edge + 0.008, 0, 0.95);
  }

  nebulaValue(x: number, y: number): number {
    return fbm(x / 650, y / 650, this.seed + 31, 4);
  }

  isNebula(x: number, y: number): boolean {
    const r = this.radius(x, y);
    return r < 4700 && r > 700 && this.nebulaValue(x, y) > 0.64;
  }

  regionAt(x: number, y: number): Region {
    const r = this.radius(x, y);
    if (r < 900) return 'nucleo';
    if (r > 4600) return 'halo';
    if (this.isNebula(x, y)) return 'nebulosa';
    if (this.armFactor(x, y) * smoothstep(300, 900, r) > 0.3) return 'braco';
    return 'disco';
  }

  private makeName(rng: RNG): string {
    const style = rng.next();
    if (style < 0.55) {
      const n = rng.int(2, 3);
      let s = '';
      for (let i = 0; i < n; i++) s += rng.pick(SYL);
      s = s[0].toUpperCase() + s.slice(1);
      return rng.chance(0.5) ? `${s}-${rng.int(1, 999)}` : s;
    }
    return `${rng.pick(CATALOG)} ${rng.int(100, 99999)}`;
  }

  /**
   * A vizinhança do Sol é a nossa de verdade: Próxima Centauri, Sírius, TRAPPIST-1…
   * As estrelas aleatórias perto de casa saem do mapa e as reais entram na direção
   * certa (longitude galáctica), com distâncias comprimidas.
   */
  private placeRealStars(): void {
    const home = this.home;
    const hc = Math.floor(home.x / CELL);
    const hr = Math.floor(home.y / CELL);
    // tira as estrelas aleatórias da vizinhança
    for (let cy = hr - 6; cy <= hr + 6; cy++) {
      for (let cx = hc - 6; cx <= hc + 6; cx++) {
        if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) continue;
        const id = this.grid[cy * GRID + cx];
        if (id < 0 || this.stars[id].home) continue;
        const s = this.stars[id];
        if (Math.hypot(s.x - home.x, s.y - home.y) < REAL_RADIUS) this.grid[cy * GRID + cx] = -1;
      }
    }
    const toCenter = Math.atan2(CENTER - home.y, CENTER - home.x);
    const taken = new Set<number>([hr * GRID + hc]);
    for (const r of REAL_STARS) {
      const ang = toCenter - (r.l * Math.PI) / 180;
      const d = mapDistance(r.ly);
      let placed = false;
      // estrelas quase na mesma direção (Próxima e Alfa Centauri, o campo do Kepler) vão para células vizinhas
      const offs: [number, number][] = [[0, 0]];
      for (const k of [1, 2, 3]) for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) offs.push([a * 40 * k, b * 40 * k]);
      for (const [dr, off] of offs) {
        const x = Math.round(clamp(home.x + Math.cos(ang) * (d + dr) - Math.sin(ang) * off, 0, GALAXY_SIZE - 1));
        const y = Math.round(clamp(home.y + Math.sin(ang) * (d + dr) + Math.cos(ang) * off, 0, GALAXY_SIZE - 1));
        const cell = Math.floor(y / CELL) * GRID + Math.floor(x / CELL);
        if (taken.has(cell)) continue;
        taken.add(cell);
        const old = this.grid[cell];
        let star: Star;
        if (old >= 0 && !this.stars[old].home) {
          star = this.stars[old];
        } else {
          star = { id: this.stars.length, x, y, cls: r.cls, name: r.name, region: 'disco', eden: -1, home: false };
          this.stars.push(star);
        }
        star.x = x;
        star.y = y;
        star.cls = r.cls;
        star.name = r.name;
        star.region = this.regionAt(x, y);
        star.real = r;
        this.grid[cell] = star.id;
        placed = true;
        break;
      }
      if (!placed) continue;
    }
  }

  private placeBlackHoles(): void {
    const rng = new RNG(hash32(this.seed, 777));
    this.blackHoles.push({ id: 0, x: CENTER, y: CENTER, r: 380, core: 130, name: 'Sagitário A*', supermassive: true });
    let tries = 0;
    while (this.blackHoles.length < 15 && tries++ < 4000) {
      const x = rng.range(600, GALAXY_SIZE - 600);
      const y = rng.range(600, GALAXY_SIZE - 600);
      const rr = this.radius(x, y);
      if (rr < 1200 || rr > 4500) continue;
      if (rng.next() > this.density(x, y) * 3 + 0.05) continue;
      const r = rng.range(55, 105);
      if (this.blackHoles.some((b) => Math.hypot(b.x - x, b.y - y) < b.r + r + 700)) continue;
      const name = `${rng.pick(['Abismo', 'Poço', 'Olho', 'Garganta', 'Vórtice'])} ${rng.pick(SYL).toUpperCase()}${rng.int(10, 99)}`;
      this.blackHoles.push({ id: this.blackHoles.length, x: Math.round(x), y: Math.round(y), r: Math.round(r), core: Math.round(r * 0.3), name, supermassive: false });
    }
  }

  /** Buraco negro cuja zona de captura contém o ponto (ou null). */
  blackHoleAt(x: number, y: number, margin = 0): { bh: BlackHole; d: number } | null {
    for (const bh of this.blackHoles) {
      const d = Math.hypot(bh.x - x, bh.y - y);
      if (d < bh.r + margin) return { bh, d };
    }
    return null;
  }

  private generate(): void {
    for (let cy = 0; cy < GRID; cy++) {
      for (let cx = 0; cx < GRID; cx++) {
        const u = hash32(cx, cy, this.seed) / 4294967296;
        const px = (cx + 0.5) * CELL;
        const py = (cy + 0.5) * CELL;
        if (u >= this.density(px, py)) continue;
        const rng = new RNG(hash32(cx, cy, this.seed, 99));
        const x = Math.round(cx * CELL + rng.range(6, CELL - 6));
        const y = Math.round(cy * CELL + rng.range(6, CELL - 6));
        if (this.blackHoleAt(x, y, 10)) continue;
        const region = this.regionAt(x, y);
        const cls = rng.weighted(CLASS_WEIGHTS[region]);
        const star: Star = { id: this.stars.length, x, y, cls, name: this.makeName(rng), region, eden: -1, home: false };
        this.grid[cy * GRID + cx] = star.id;
        this.stars.push(star);
      }
    }
  }

  private placeHome(): void {
    const rng = new RNG(hash32(this.seed, 5));
    let cands = this.stars.filter((s) => {
      const r = this.radius(s.x, s.y);
      return s.cls === 'G' && (s.region === 'braco' || s.region === 'disco') && r > 2600 && r < 3800 && !this.blackHoleAt(s.x, s.y, 500);
    });
    if (cands.length === 0) cands = this.stars.filter((s) => Math.abs(this.radius(s.x, s.y) - 3200) < 600);
    const home = rng.pick(cands);
    home.cls = 'G';
    home.name = 'Sol';
    home.home = true;
    this.home = home;
  }

  private placeEdens(): void {
    const rng = new RNG(hash32(this.seed, 11));
    const cands = this.stars.filter((s) => {
      const r = this.radius(s.x, s.y);
      return (
        !s.home &&
        (s.cls === 'G' || s.cls === 'K') &&
        (s.region === 'braco' || s.region === 'disco') &&
        r > 1400 && r < 4500 &&
        Math.hypot(s.x - this.home.x, s.y - this.home.y) >= 3200 &&
        !this.blackHoleAt(s.x, s.y, 200)
      );
    });
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [cands[i], cands[j]] = [cands[j], cands[i]];
    }
    for (const minSep of [2500, 1500, 0]) {
      for (const c of cands) {
        if (this.edens.length >= 3) break;
        if (this.edens.includes(c)) continue;
        if (this.edens.every((e) => Math.hypot(e.x - c.x, e.y - c.y) >= minSep)) {
          c.eden = this.edens.length;
          this.edens.push(c);
        }
      }
    }
  }

  starAtCell(cx: number, cy: number): Star | null {
    if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) return null;
    const id = this.grid[cy * GRID + cx];
    return id >= 0 ? this.stars[id] : null;
  }

  nearestStar(x: number, y: number, maxDist: number): Star | null {
    const r = Math.ceil(maxDist / CELL);
    const ccx = Math.floor(x / CELL);
    const ccy = Math.floor(y / CELL);
    let best: Star | null = null;
    let bd = maxDist;
    for (let cy = ccy - r; cy <= ccy + r; cy++) {
      for (let cx = ccx - r; cx <= ccx + r; cx++) {
        const s = this.starAtCell(cx, cy);
        if (!s) continue;
        const d = Math.hypot(s.x - x, s.y - y);
        if (d <= bd) {
          bd = d;
          best = s;
        }
      }
    }
    return best;
  }

  starsInRect(x0: number, y0: number, x1: number, y1: number, out: Star[] = []): Star[] {
    out.length = 0;
    const cx0 = Math.max(0, Math.floor(x0 / CELL));
    const cy0 = Math.max(0, Math.floor(y0 / CELL));
    const cx1 = Math.min(GRID - 1, Math.floor(x1 / CELL));
    const cy1 = Math.min(GRID - 1, Math.floor(y1 / CELL));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const id = this.grid[cy * GRID + cx];
        if (id >= 0) out.push(this.stars[id]);
      }
    }
    return out;
  }

  nearestEden(x: number, y: number): Star {
    let best = this.edens[0];
    let bd = Infinity;
    for (const e of this.edens) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  sectorName(x: number, y: number): string {
    const c = clamp(Math.floor(x / 1000), 0, 9);
    const r = clamp(Math.floor(y / 1000), 0, 9);
    return `${'ABCDEFGHIJ'[c]}${r}`;
  }

  texture(): HTMLCanvasElement {
    if (this.tex) return this.tex;
    const N = 320;
    const cv = document.createElement('canvas');
    cv.width = N;
    cv.height = N;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    const k = GALAXY_SIZE / N;
    for (let py = 0; py < N; py++) {
      for (let px = 0; px < N; px++) {
        const x = (px + 0.5) * k;
        const y = (py + 0.5) * k;
        const r = this.radius(x, y);
        const d = this.density(x, y);
        const glow = Math.min(1, d * 1.5);
        const warm = Math.exp(-r / 1300);
        let R = glow * (150 + 105 * warm) * 0.55;
        let G = glow * (165 + 55 * warm) * 0.55;
        let B = glow * (255 - 85 * warm) * 0.55;
        const neb = this.nebulaValue(x, y);
        if (neb > 0.56 && r < 4800) {
          const t = clamp((neb - 0.56) / 0.18, 0, 1) * (1 - smoothstep(4200, 4800, r));
          const hue = fbm(x / 1800, y / 1800, this.seed + 77, 2);
          const nr = 170 * hue + 30 * (1 - hue);
          const ng = 50 * hue + 150 * (1 - hue);
          const nb = 210 * hue + 190 * (1 - hue);
          R += nr * t * 0.42;
          G += ng * t * 0.42;
          B += nb * t * 0.42;
        }
        const i = (py * N + px) * 4;
        img.data[i] = clamp(R, 0, 255);
        img.data[i + 1] = clamp(G, 0, 255);
        img.data[i + 2] = clamp(B, 0, 255);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.tex = cv;
    return cv;
  }
}
