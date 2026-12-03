// Geradores de relevo da superfície. Só dados (grade + alturas): nada de Three.js aqui.
import type { SurfaceInfo } from './shipView';

/**
 * Formato do mapa de um pouso:
 *  aberto   terreno clássico (com os desafios), de contorno irregular
 *  caverna  superfície pequena com uma boca de caverna · gruta = o interior dela
 *  oceano   ilha cercada de mar: o fundo só é alcançado mergulhando
 *  copas    árvores gigantes com plataformas no alto, ligadas por galhos
 */
export type Layout = 'aberto' | 'caverna' | 'gruta' | 'oceano' | 'copas' | 'canion' | 'cratera' | 'ilhas';

export interface SurfaceMap {
  grid: string[];
  heights: number[][];
  /** Segunda camada (copas das árvores), por cima do chão. ' ' = nada. */
  grid2?: string[];
  heights2?: number[][];
  /** Troncos gigantes: centro em tiles, altura da plataforma e raio da copa. */
  trees?: { c: number; r: number; h: number; rad: number }[];
}

/** Maior degrau que se sobe andando (igual ao da ShipView: STEP × 1,2). */
export const MAX_STEP = 0.66;
/** Altura do chão a partir da qual o astronauta fica submerso. */
export const SWIM_H = -0.9;
/** Até onde se desce com cada nível do módulo de mergulho. */
export const DIVE_LIMIT = [-0.6, -3.2, -99];

export function makeRng(seed0: number): () => number {
  let seed = (seed0 >>> 0) || 1;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Contorno orgânico: raio que ondula com o ângulo. */
export function blobMask(rnd: () => number, mid: number, rMin: number, rMax: number): (c: number, r: number) => boolean {
  const p = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const stretch = rnd() * Math.PI;
  return (c, r) => {
    const th = Math.atan2(r - mid, c - mid);
    const w = 0.5 + 0.22 * Math.sin(2 * (th - stretch)) + 0.16 * Math.sin(3 * th + p[0]) + 0.12 * Math.sin(5 * th + p[1]) + 0.05 * Math.sin(9 * th + p[2]);
    return Math.hypot(c - mid, r - mid) < rMin + (rMax - rMin) * Math.max(0, Math.min(1, w));
  };
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

class Field {
  readonly mid: number;
  readonly g: string[][];
  readonly h: number[][];
  constructor(readonly N: number, fill: string, readonly rnd: () => number) {
    this.mid = Math.floor(N / 2);
    this.g = Array.from({ length: N }, () => new Array<string>(N).fill(fill));
    this.h = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  }

  inside(c: number, r: number): boolean {
    return c >= 2 && r >= 2 && c < this.N - 2 && r < this.N - 2;
  }

  each(fn: (c: number, r: number) => void): void {
    for (let r = 2; r < this.N - 2; r++) for (let c = 2; c < this.N - 2; c++) fn(c, r);
  }

  disc(x: number, z: number, rad: number, ch: string): void {
    this.each((c, r) => { if (Math.hypot(c - x, r - z) <= rad) this.g[r][c] = ch; });
  }

  /** Túnel torto de (x,z) até (tx,tz). */
  tunnel(x: number, z: number, tx: number, tz: number, rad: number): void {
    let a = Math.atan2(tz - z, tx - x);
    for (let i = 0; i < 300 && Math.hypot(tx - x, tz - z) > 1.2; i++) {
      const want = Math.atan2(tz - z, tx - x);
      const diff = Math.atan2(Math.sin(want - a), Math.cos(want - a));
      a += diff * 0.35 + (this.rnd() - 0.5) * 1.1;
      x += Math.cos(a) * 0.8;
      z += Math.sin(a) * 0.8;
      this.disc(x, z, rad + Math.sin(i * 0.7) * 0.4, '.');
    }
    this.disc(tx, tz, rad, '.');
  }

  lander(): void {
    const m = this.mid;
    for (const [c, r] of [[m - 1, m - 1], [m, m - 1], [m - 1, m], [m, m]]) this.g[r][c] = 'P';
  }

  /** Tiles alcançáveis a pé a partir do ponto de chegada. */
  reach(walk = '._sa'): Set<number> {
    const seen = new Set<number>();
    const stack: [number, number][] = [[this.mid, this.mid + 1]];
    while (stack.length) {
      const [c, r] = stack.pop()!;
      const k = r * this.N + c;
      if (seen.has(k)) continue;
      seen.add(k);
      for (const [dc, dr] of DIRS) {
        const ch = this.g[r + dr]?.[c + dc];
        if (ch && walk.includes(ch) && Math.abs(this.h[r + dr][c + dc] - this.h[r][c]) <= MAX_STEP) stack.push([c + dc, r + dr]);
      }
    }
    return seen;
  }

  /** Põe um objeto sólido num tile com os 8 vizinhos livres (para nunca fechar a passagem). */
  place(ch: string, pred: (c: number, r: number) => boolean, reach: Set<number>, slope = 0.01, minDist = 4): boolean {
    const spots: [number, number][] = [];
    this.each((c, r) => {
      if (this.g[r][c] !== '.' || !reach.has(r * this.N + c) || Math.hypot(c - this.mid, r - this.mid) < minDist || !pred(c, r)) return;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (this.g[r + dr][c + dc] !== '.' || Math.abs(this.h[r + dr][c + dc] - this.h[r][c]) > slope) return;
      }
      spots.push([c, r]);
    });
    if (!spots.length) return false;
    const [c, r] = spots[Math.floor(this.rnd() * spots.length)];
    this.g[r][c] = ch;
    return true;
  }

  /** Pedras soltas, longe do módulo. */
  scatter(p: number, clear: number, pred: (c: number, r: number) => boolean = () => true): void {
    this.each((c, r) => {
      if (this.g[r][c] === '.' && Math.hypot(c - this.mid, r - this.mid) > clear && pred(c, r) && this.rnd() < p) this.g[r][c] = '#';
    });
  }

  /** Fecha o que ficou inacessível. */
  seal(reach: Set<number>): void {
    this.each((c, r) => { if (this.g[r][c] === '.' && !reach.has(r * this.N + c)) this.g[r][c] = '#'; });
  }

  out(): SurfaceMap {
    return { grid: this.g.map((row) => row.join('')), heights: this.h };
  }
}

/** Mapa de um relevo especial; null = usar o gerador clássico da ShipView. */
export function genLayout(info: SurfaceInfo): SurfaceMap | null {
  const rnd = makeRng(info.seed ^ 0x3c6ef372);
  switch (info.layout) {
    case 'gruta': return genGrotto(info, rnd);
    case 'oceano': return genOcean(info, rnd);
    case 'copas': return genCanopy(info, rnd);
    case 'canion': return genCanyon(info, rnd);
    case 'cratera': return genCrater(info, rnd);
    case 'ilhas': return genIslands(info, rnd);
    default: return null;
  }
}

function genGrotto(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const f = new Field(38, '#', rnd);
  const m = f.mid;
  f.disc(m, m, 3, '.');
  const a0 = rnd() * 6.28;
  const n = 3 + Math.floor(rnd() * 2);
  const rooms: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * 6.28 + (rnd() - 0.5) * 0.5;
    const d = 9 + rnd() * 4;
    const x = Math.round(m + Math.cos(a) * d);
    const z = Math.round(m + Math.sin(a) * d);
    f.tunnel(m, m, x, z, 1.3);
    f.disc(x, z, 2.5 + rnd(), '.');
    rooms.push([x, z]);
  }
  // um atalho entre duas salas
  f.tunnel(...rooms[0], ...rooms[1], 1.2);
  f.g[m - 1][m] = 'E';
  let reach = f.reach();
  const inRoom = (i: number) => (c: number, r: number) => Math.hypot(c - rooms[i % n][0], r - rooms[i % n][1]) < 2.6;
  if (info.deeper && !f.place('V', inRoom(0), reach)) f.place('V', () => true, reach);
  for (let i = 0; i < info.deposits; i++) {
    reach = f.reach();
    if (!f.place('Q', inRoom(i + 1), reach)) f.place('Q', () => true, reach);
  }
  return f.out();
}

function genOcean(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const f = new Field(44, '.', rnd);
  const { N, mid: m, h } = f;
  const isle = blobMask(rnd, m, 5.2, 7.5);
  const a = rnd() * 6.28;
  const ax = m + Math.cos(a) * 14;
  const az = m + Math.sin(a) * 14;
  const p = rnd() * 6.28;
  const reef = (c: number, r: number) => -2.3 + 0.6 * Math.sin(c * 0.55 + p) * Math.cos(r * 0.48 - p);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const d = Math.hypot(c - ax, r - az);
      h[r][c] = isle(c, r) ? 0 : d < 8 ? -6.5 : reef(c, r);
      if (!f.inside(c, r)) f.g[r][c] = '#';
    }
  }
  // encosta sempre caminhável: sobe cada tile até no máximo meio metro abaixo do vizinho
  for (let pass = 0, moved = true; moved && pass < 60; pass++) {
    moved = false;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dc, dr] of DIRS) {
      const v = (h[r + dr]?.[c + dc] ?? -99) - 0.5;
      if (v > h[r][c] + 1e-6) { h[r][c] = v; moved = true; }
    }
  }
  f.scatter(0.05, 4, (c, r) => h[r][c] < -1);
  f.lander();
  let reach = f.reach();
  f.seal(reach);
  const deep = (c: number, r: number) => h[r][c] < DIVE_LIMIT[1] - 0.5;
  const shelf = (c: number, r: number) => h[r][c] < -1.4 && h[r][c] > DIVE_LIMIT[1] + 0.1;
  const dry = (c: number, r: number) => h[r][c] >= -0.01;
  // um depósito em terra firme: dá para pousar sem o equipamento
  f.place('O', dry, reach, 0.51, 3) || f.place('O', dry, reach, 0.51, 2.2);
  if (info.ruins) f.place('U', dry, f.reach(), 0.51, 3) || f.place('U', shelf, f.reach(), 0.6);
  f.place('O', shelf, f.reach(), 0.6);
  f.place('Q', shelf, f.reach(), 0.6);
  f.place('Q', deep, f.reach(), 1.05);
  // respiradouros: bolhas que recarregam o oxigênio
  const vents: [number, number][] = [];
  reach = f.reach();
  for (let i = 0; i < 600 && vents.length < 11; i++) {
    const c = 3 + Math.floor(rnd() * (N - 6));
    const r = 3 + Math.floor(rnd() * (N - 6));
    if (f.g[r][c] !== '.' || h[r][c] > -1.4 || !reach.has(r * N + c) || vents.some(([x, z]) => Math.hypot(c - x, r - z) < 6.5)) continue;
    f.g[r][c] = 'a';
    vents.push([c, r]);
  }
  return f.out();
}

function genCanopy(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const f = new Field(42, '#', rnd);
  const { N, mid: m } = f;
  const mask = blobMask(rnd, m, 13.5, 18.5);
  f.each((c, r) => { if (mask(c, r)) f.g[r][c] = '.'; });
  const g2 = Array.from({ length: N }, () => new Array<string>(N).fill(' '));
  const h2 = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const RAD = 3.4;
  // corrente de árvores em arco ao redor do módulo, cada uma um pouco mais alta
  const trees: { c: number; r: number; h: number; rad: number }[] = [];
  const a0 = rnd() * 6.28;
  const dir = rnd() < 0.5 ? 1 : -1;
  const n = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const a = a0 + dir * i * (0.86 + rnd() * 0.08);
    const d = 11.2 + rnd() * 1.6;
    const prev = trees[i - 1]?.h ?? 3.3;
    trees.push({ c: Math.round(m + Math.cos(a) * d), r: Math.round(m + Math.sin(a) * d), h: i ? prev + (rnd() < 0.75 ? 0.6 : -0.4) : prev, rad: RAD });
  }
  // galhos primeiro; as plataformas passam por cima
  for (let i = 1; i < n; i++) {
    const p = trees[i - 1];
    const q = trees[i];
    const len = Math.hypot(q.c - p.c, q.r - p.r);
    for (let s = 0; s <= len; s += 0.2) {
      const t = Math.max(0, Math.min(1, (s - RAD + 0.6) / Math.max(0.5, len - 2 * RAD + 1.2)));
      const x = p.c + ((q.c - p.c) * s) / len;
      const z = p.r + ((q.r - p.r) * s) / len;
      for (const [ox, oz] of [[0, 0], [0.5, 0.5], [-0.5, -0.5]]) {
        const c = Math.round(x + ox);
        const r = Math.round(z + oz);
        if (!f.inside(c, r) || g2[r][c] !== ' ') continue;
        g2[r][c] = 'b';
        h2[r][c] = p.h + (q.h - p.h) * t;
      }
    }
  }
  for (const t of trees) {
    f.each((c, r) => {
      const d = Math.hypot(c - t.c, r - t.r);
      if (d < t.rad) { g2[r][c] = '.'; h2[r][c] = t.h; }
      if (d < 4.6) f.g[r][c] = d < 1.5 ? '#' : '.';
    });
  }
  // cipós na primeira e na última árvore, do lado virado para o módulo
  for (const t of [trees[0], trees[n - 1]]) {
    const dx = m - t.c;
    const dz = m - t.r;
    const [vc, vr] = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    f.g[t.r + vr * 2][t.c + vc * 2] = 'Y';
    g2[t.r + vr * 2][t.c + vc * 2] = 'Y';
  }
  // depósitos no alto (ricos nas árvores do meio em diante) e um no chão
  trees.forEach((t, i) => { if (i === n - 1 || i === Math.ceil(n / 2)) g2[t.r][t.c] = 'Q'; });
  g2[trees[1].r][trees[1].c] = 'O';
  const nearTree = (c: number, r: number) => trees.some((t) => Math.hypot(c - t.c, r - t.r) < 4.7);
  f.scatter(0.09, 4, (c, r) => !nearTree(c, r));
  f.lander();
  const reach = f.reach();
  f.seal(reach);
  const open = (c: number, r: number) => !nearTree(c, r);
  f.place('O', open, reach) || f.place('O', () => true, reach, 0.01, 3);
  if (info.ruins) f.place('U', open, f.reach()) || f.place('U', () => true, f.reach(), 0.01, 3);
  return { ...f.out(), grid2: g2.map((row) => row.join('')), heights2: h2, trees };
}

function genCanyon(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const f = new Field(44, '#', rnd);
  const m = f.mid;
  f.disc(m, m, 4.4, '.');
  // um desfiladeiro principal que atravessa o mapa e braços laterais
  const a = rnd() * 6.28;
  const pt = (ang: number, d: number): [number, number] => [Math.round(m + Math.cos(ang) * d), Math.round(m + Math.sin(ang) * d)];
  const ends = [pt(a, 17), pt(a + Math.PI + (rnd() - 0.5) * 0.8, 17), pt(a + 1.6, 12 + rnd() * 4), pt(a - 1.6, 12 + rnd() * 4)];
  ends.forEach((e, i) => {
    f.tunnel(m, m, ...e, i < 2 ? 1.9 : 1.4);
    f.disc(...e, 2.7, '.');
  });
  f.tunnel(...ends[0], ...ends[2], 1.3);
  const p = rnd() * 6;
  for (let r = 0; r < f.N; r++) for (let c = 0; c < f.N; c++) {
    if (f.g[r][c] === '#') f.h[r][c] = 2.2 + 0.55 * Math.round(1 + Math.sin(c * 0.4 + p) + Math.cos(r * 0.37 - p));
  }
  f.lander();
  fillDeposits(f, info, (c, r) => ends.slice(1).some(([x, z]) => Math.hypot(c - x, r - z) < 2.8));
  return f.out();
}

function genCrater(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const f = new Field(46, '#', rnd);
  const { N, mid: m, h } = f;
  const a = rnd() * 6.28;
  const R = 8.6;
  const x = m + Math.round(Math.cos(a) * 11);
  const z = m + Math.round(Math.sin(a) * 11);
  const mask = blobMask(rnd, m, 8, 14);
  const lvl = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  f.each((c, r) => {
    const d = Math.hypot(c - x, r - z);
    if (mask(c, r) || d < R + 2) f.g[r][c] = '.';
    if (d < R) {
      lvl[r][c] = Math.min(3, 1 + Math.floor((R - d) / 2));
      h[r][c] = -1.1 * lvl[r][c];
    }
  });
  // uma rampa por terraço, cada uma de um lado
  for (let L = 0; L < 3; L++) {
    const th = a + Math.PI + L * 2.1;
    f.each((c, r) => {
      if (lvl[r][c] !== L + 1 || !DIRS.some(([dc, dr]) => lvl[r + dr][c + dc] === L)) return;
      const phi = Math.atan2(r - z, c - x) - th;
      if (Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi))) < 1.5 / Math.max(1.5, R - 2 * L)) h[r][c] = -1.1 * L - 0.55;
    });
  }
  f.scatter(0.07, 4, (c, r) => lvl[r][c] === 0 && Math.hypot(c - x, r - z) > R + 1.6);
  f.lander();
  fillDeposits(f, info, (c, r) => lvl[r][c] >= 2);
  return f.out();
}

function genIslands(info: SurfaceInfo, rnd: () => number): SurfaceMap {
  const sea = info.liquid ? '~' : 'v';
  const step = info.liquid ? 's' : '.';
  const f = new Field(44, '#', rnd);
  const m = f.mid;
  f.each((c, r) => { f.g[r][c] = sea; });
  const isles: [number, number, number][] = [[m - 0.5, m - 0.5, 4.6]];
  for (let i = 0; i < 400 && isles.length < 8; i++) {
    const a = rnd() * 6.28;
    const d = 8.5 + rnd() * 8;
    const rad = 2.3 + rnd() * 1.3;
    const x = m + Math.cos(a) * d;
    const z = m + Math.sin(a) * d;
    if (isles.every(([ix, iz, ir]) => Math.hypot(x - ix, z - iz) > ir + rad + 1.8)) isles.push([x, z, rad]);
  }
  // cada ilha se liga à mais próxima já ligada, por uma trilha de pedras
  const trail = (x0: number, z0: number, x1: number, z1: number) => {
    let c = Math.round(x0);
    let r = Math.round(z0);
    const tc = Math.round(x1);
    const tr = Math.round(z1);
    while (c !== tc || r !== tr) {
      if (f.g[r][c] === sea) f.g[r][c] = step;
      const alongC = Math.abs(tc - c) / (Math.abs(tc - c) + Math.abs(tr - r));
      if (rnd() < alongC) c += Math.sign(tc - c);
      else r += Math.sign(tr - r);
    }
  };
  for (const [x, z, rad] of isles) f.disc(x, z, rad, '.');
  isles.forEach(([x, z], i) => {
    if (!i) return;
    const near = isles.slice(0, i).sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z))[0];
    trail(x, z, near[0], near[1]);
  });
  f.lander();
  fillDeposits(f, info, (c, r) => Math.hypot(c - m, r - m) > 11, 6);
  return f.out();
}

/** Dois depósitos ricos na parte difícil e o resto espalhado. */
function fillDeposits(f: Field, info: SurfaceInfo, rich: (c: number, r: number) => boolean, minDist = 4): void {
  f.seal(f.reach());
  for (let i = 0; i < 2; i++) f.place('Q', rich, f.reach());
  for (let i = 2; i < Math.max(3, info.deposits); i++) {
    f.place('O', (c, r) => !rich(c, r) && Math.hypot(c - f.mid, r - f.mid) > minDist, f.reach()) || f.place('O', () => true, f.reach());
  }
  if (info.ruins) f.place('U', (c, r) => !rich(c, r), f.reach()) || f.place('U', () => true, f.reach(), 0.01, 3);
}
