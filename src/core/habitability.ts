import { RNG, hash32 } from './rng';
import { StarClass, STAR_INFO } from './galaxy';
import type { Atmosphere, Planet } from './system';

export type AttrKey = 'temp' | 'atm' | 'pressure' | 'water' | 'gravity' | 'radiation' | 'magnetic' | 'star';

export const ATTR_LABEL: Record<AttrKey, string> = {
  temp: 'Temperatura',
  atm: 'Atmosfera',
  pressure: 'Pressão',
  water: 'Água líquida',
  gravity: 'Gravidade',
  radiation: 'Radiação',
  magnetic: 'Campo magnético',
  star: 'Estabilidade estelar',
};

const W: Record<AttrKey, number> = {
  temp: 1.6, atm: 2, pressure: 1, water: 1.2, gravity: 1, radiation: 1.3, magnetic: 0.8, star: 0.8,
};

function band(v: number, lo0: number, lo1: number, hi1: number, hi0: number): number {
  if (v <= lo0 || v >= hi0) return 0;
  if (v < lo1) return (v - lo0) / (lo1 - lo0);
  if (v > hi1) return (hi0 - v) / (hi0 - hi1);
  return 1;
}

const ATM_SCORE: Record<Atmosphere, number> = {
  n2o2: 1, co2: 0.22, metano: 0.12, toxica: 0.04, tenue: 0.05, nenhuma: 0, h2he: 0,
};

export const SUB = {
  temp: (c: number) => band(c, -35, 2, 30, 55),
  atm: (a: Atmosphere) => ATM_SCORE[a],
  pressure: (p: number) => band(p, 0.1, 0.7, 1.6, 5),
  water: (w: number) => (w <= 0 ? 0.08 : w < 0.1 ? 0.08 + (w / 0.1) * 0.92 : w <= 0.85 ? 1 : 1 - ((w - 0.85) / 0.15) * 0.5),
  gravity: (g: number) => band(g, 0.3, 0.8, 1.25, 2.4),
  radiation: (r: number) => [1, 0.45, 0.08, 0][r] ?? 0,
  magnetic: (m: number) => [0.3, 0.65, 1][m] ?? 0.3,
};

export type Subscores = Record<AttrKey, number>;

export function subscores(p: Planet, cls: StarClass): Subscores {
  return {
    temp: SUB.temp(p.tempC),
    atm: SUB.atm(p.atm),
    pressure: SUB.pressure(p.pressure),
    water: SUB.water(p.water),
    gravity: SUB.gravity(p.gravity),
    radiation: SUB.radiation(p.radiation),
    magnetic: SUB.magnetic(p.magnetic),
    star: STAR_INFO[cls].stability,
  };
}

export function scoreFrom(s: Subscores): number {
  let tot = 0;
  let sw = 0;
  for (const k of Object.keys(W) as AttrKey[]) {
    if (s[k] <= 0) return 0;
    tot += W[k] * Math.log(s[k]);
    sw += W[k];
  }
  return 100 * Math.exp(tot / sw);
}

export function habitability(p: Planet, cls: StarClass): number {
  if (p.gas) return 0;
  return Math.round(scoreFrom(subscores(p, cls)) * 10) / 10;
}

// ---------- Leituras de scanner (com erro) ----------

export interface ScanReading {
  level: number;
  gas: boolean;
  temp: [number, number];
  gravity: [number, number];
  atm: { value: Atmosphere; conf: number };
  pressure?: [number, number];
  water?: [number, number];
  radiation?: number;
  magnetic?: number;
  estimate: [number, number];
}

const TEMP_ERR = [20, 10, 4];
const GRAV_ERR = [0.25, 0.12, 0.05];
const PRES_ERR = [0.4, 0.2, 0.08];
const WATER_ERR = [0.25, 0.15, 0.06];
const MISREAD = [0.22, 0.1, 0.02];
const CONF = [0.74, 0.87, 0.97];
const ATMS: Atmosphere[] = ['nenhuma', 'tenue', 'co2', 'n2o2', 'toxica', 'metano'];

function rangeOf(f: (v: number) => number, est: number, err: number): [number, number] {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i <= 6; i++) {
    const v = f(est - err + (2 * err * i) / 6);
    mn = Math.min(mn, v);
    mx = Math.max(mx, v);
  }
  return [mn, mx];
}

export function scanPlanet(p: Planet, cls: StarClass, level: number): ScanReading {
  const rng = new RNG(hash32(p.seed, level, 777));
  const te = TEMP_ERR[level];
  const ge = GRAV_ERR[level];
  const r: ScanReading = {
    level,
    gas: p.gas,
    temp: [p.tempC + rng.range(-te * 0.8, te * 0.8), te],
    gravity: [Math.max(0.05, p.gravity + rng.range(-ge * 0.8, ge * 0.8)), ge],
    atm: { value: p.atm, conf: Math.min(0.99, CONF[level] + rng.range(-0.04, 0.03)) },
    estimate: [0, 0],
  };
  if (p.gas) {
    r.estimate = [0, 0];
    return r;
  }
  if (rng.chance(MISREAD[level])) {
    const others = ATMS.filter((a) => a !== p.atm);
    r.atm.value = p.atm !== 'n2o2' && rng.chance(0.5) ? 'n2o2' : rng.pick(others);
  }
  if (level >= 1) {
    const pe = PRES_ERR[level];
    const we = WATER_ERR[level];
    r.pressure = [p.pressure * (1 + rng.range(-pe * 0.8, pe * 0.8)), pe];
    r.water = [Math.max(0, Math.min(1, p.water + rng.range(-we * 0.8, we * 0.8))), we];
    r.radiation = p.radiation;
  }
  if (level >= 2) r.magnetic = p.magnetic;

  const mins = {} as Subscores;
  const maxs = {} as Subscores;
  [mins.temp, maxs.temp] = rangeOf(SUB.temp, r.temp[0], r.temp[1]);
  [mins.gravity, maxs.gravity] = rangeOf(SUB.gravity, r.gravity[0], r.gravity[1]);
  mins.atm = maxs.atm = SUB.atm(r.atm.value);
  if (r.pressure) {
    [mins.pressure, maxs.pressure] = rangeOf(SUB.pressure, r.pressure[0], r.pressure[0] * r.pressure[1]);
  } else {
    mins.pressure = 0.25; maxs.pressure = 1;
  }
  if (r.water) {
    [mins.water, maxs.water] = rangeOf(SUB.water, r.water[0], r.water[1]);
  } else {
    mins.water = 0.15; maxs.water = 1;
  }
  if (r.radiation !== undefined) mins.radiation = maxs.radiation = SUB.radiation(r.radiation);
  else { mins.radiation = 0.3; maxs.radiation = 1; }
  if (r.magnetic !== undefined) mins.magnetic = maxs.magnetic = SUB.magnetic(r.magnetic);
  else { mins.magnetic = 0.4; maxs.magnetic = 1; }
  mins.star = maxs.star = STAR_INFO[cls].stability;
  for (const k of Object.keys(mins) as AttrKey[]) mins[k] = Math.max(mins[k], 0);
  r.estimate = [Math.round(scoreFrom(mins)), Math.round(scoreFrom(maxs))];
  return r;
}

export function habitColor(h: number | null | undefined): string {
  if (h === null || h === undefined) return '#7d8aa8';
  if (h >= 90) return '#4dffb0';
  if (h >= 70) return '#9be35a';
  if (h >= 40) return '#ffc14d';
  return '#ff6b5a';
}
