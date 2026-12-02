import { RNG, hash32, clamp } from './rng';
import { Galaxy, Star, STAR_INFO } from './galaxy';
import { habitability } from './habitability';
import { SOLAR_SYSTEM, PlanetSpec } from './realStars';
import type { Moon, StationSite, AnomalySite } from './destinations';

export type PlanetKind =
  | 'gasoso' | 'gelo_gigante' | 'lava' | 'deserto' | 'oceanico'
  | 'terrestre' | 'gelado' | 'arido' | 'toxico' | 'estufa';

export type Atmosphere = 'nenhuma' | 'tenue' | 'co2' | 'n2o2' | 'toxica' | 'metano' | 'h2he';

export const ATM_LABEL: Record<Atmosphere, string> = {
  nenhuma: 'Nenhuma',
  tenue: 'Tênue (traços)',
  co2: 'Dióxido de carbono',
  n2o2: 'Nitrogênio / Oxigênio',
  toxica: 'Tóxica (enxofre/amônia)',
  metano: 'Metano',
  h2he: 'Hidrogênio / Hélio',
};

/** Cores do planeta: as próprias (se houver) ou as do tipo. */
export function planetLook(p: Planet): { label: string; c1: string; c2: string } {
  const k = KIND_INFO[p.kind];
  return p.colors ? { label: k.label, c1: p.colors[0], c2: p.colors[1] } : k;
}

export const KIND_INFO: Record<PlanetKind, { label: string; c1: string; c2: string }> = {
  gasoso: { label: 'Gigante gasoso', c1: '#e8c28f', c2: '#7a4a2e' },
  gelo_gigante: { label: 'Gigante de gelo', c1: '#aee6f5', c2: '#2f5f92' },
  lava: { label: 'Mundo de lava', c1: '#ff9a40', c2: '#4a1006' },
  deserto: { label: 'Deserto', c1: '#ecc48c', c2: '#7d5226' },
  oceanico: { label: 'Mundo oceânico', c1: '#5cb4ff', c2: '#0a2766' },
  terrestre: { label: 'Terrestre', c1: '#72c98e', c2: '#173f75' },
  gelado: { label: 'Mundo gelado', c1: '#f0f8ff', c2: '#7090b0' },
  arido: { label: 'Rochoso árido', c1: '#b8afa6', c2: '#403a36' },
  toxico: { label: 'Mundo tóxico', c1: '#dbe46f', c2: '#4d5c0c' },
  estufa: { label: 'Estufa infernal', c1: '#f3dc96', c2: '#8f5f24' },
};

export const RADIATION_LABEL = ['Baixa', 'Moderada', 'Alta', 'Extrema'];
export const MAGNETIC_LABEL = ['Ausente', 'Fraco', 'Forte'];

export interface Planet {
  index: number;
  name: string;
  kind: PlanetKind;
  orbit: number; // UA
  massE: number; // massas terrestres
  gravity: number; // g
  tempC: number;
  atm: Atmosphere;
  pressure: number; // atm
  water: number; // fração da superfície
  magnetic: number; // 0..2
  radiation: number; // 0..3
  gas: boolean;
  rings: boolean;
  moons: number;
  size: number; // tamanho visual
  inHZ: boolean;
  special?: 'terra' | 'eden';
  /** Sistemas de buraco negro: anos que passam na Terra a cada minuto na superfície. */
  dilation?: number;
  /** Cores próprias (exoplanetas famosos com aparência conhecida). */
  colors?: [string, string];
  habit: number;
  seed: number;
  phase: number;
}

export interface StarSystem {
  star: Star;
  planets: Planet[];
  belt: boolean;
  beltIndex: number;
  hz: [number, number];
  luminosity: number;
  /** Destinos extras (preenchidos por addDestinations). */
  moons?: Moon[];
  station?: StationSite | null;
  anomaly?: AnomalySite | null;
}

const LETTERS = 'bcdefghijk';

/** Sistemas reais conhecidos (Sistema Solar, Próxima Centauri, TRAPPIST-1…). */
function knownSystem(star: Star, specs: PlanetSpec[], L: number, beltIdx: number | undefined, rng: RNG): StarSystem {
  const sqL = Math.sqrt(L);
  const hz: [number, number] = [0.95 * sqL, 1.5 * sqL];
  const planets: Planet[] = specs.map((sp, i) => {
    const p: Planet = {
      index: i, name: sp.name, kind: sp.kind, orbit: sp.orbit, massE: sp.massE, gravity: sp.gravity, tempC: sp.tempC,
      atm: sp.atm, pressure: sp.pressure, water: sp.water, magnetic: sp.magnetic, radiation: sp.radiation,
      gas: sp.atm === 'h2he', rings: !!sp.rings, moons: sp.moons ?? 0,
      size: sp.atm === 'h2he' ? clamp(10 + 3 * Math.log10(sp.massE), 11, 21) : clamp(4 + 6 * Math.pow(sp.massE, 0.35), 4, 12),
      inHZ: sp.orbit >= hz[0] && sp.orbit <= hz[1], habit: 0,
      seed: Math.floor(rng.next() * 1e9), phase: rng.range(0, Math.PI * 2),
      special: sp.special,
      colors: sp.colors,
    };
    p.habit = habitability(p, star.cls);
    // exoplanetas reais: nenhum é a Nova Terra (ela está bem mais longe)
    if (!p.special) p.habit = Math.min(p.habit, 62);
    return p;
  });
  return { star, planets, belt: beltIdx !== undefined, beltIndex: beltIdx ?? 0, hz, luminosity: L };
}

export function generateSystem(star: Star, galaxy: Galaxy): StarSystem {
  const rng = new RNG(hash32(star.id, star.x, star.y, galaxy.seed, 4242));
  if (star.home) return knownSystem(star, SOLAR_SYSTEM, 1, 4, rng);
  if (star.real?.planets) return knownSystem(star, star.real.planets, star.real.L ?? STAR_INFO[star.cls].L, star.real.belt, rng);
  const info = STAR_INFO[star.cls];
  const L = info.L * rng.range(0.75, 1.3);
  const sqL = Math.sqrt(L);
  const hz: [number, number] = [0.95 * sqL, 1.5 * sqL];
  const frost = 2.7 * sqL;

  let count: number;
  if (star.cls === 'X') count = rng.int(2, 4);
  else if (star.cls === 'M' || star.cls === 'D') count = rng.int(1, 5);
  else if (star.cls === 'O' || star.cls === 'B') count = rng.int(1, 4);
  else count = rng.int(2, 8);
  if (star.home) count = Math.max(count, 5);
  if (star.eden >= 0) count = Math.max(count, 3);

  let a = sqL * rng.range(0.3, 0.55);
  let planets: Planet[] = [];
  for (let i = 0; i < count; i++) {
    const orbit = a;
    a *= rng.range(1.45, 1.95);
    planets.push(makePlanet(rng, i, orbit, L, frost, star));
  }

  if (star.home) applySpecial(planets, hz, rng, 'terra');
  if (star.eden >= 0) applySpecial(planets, hz, rng, 'eden');

  planets.sort((p, q) => p.orbit - q.orbit);
  planets = planets.map((p, i) => ({
    ...p,
    index: i,
    name: p.special === 'terra' ? 'Terra' : `${star.name} ${LETTERS[i]}`,
  }));

  // perto do horizonte o tempo se arrasta: o planeta mais interno é o pior
  if (star.cls === 'X') {
    const DIL = [7, 2.5, 0.8, 0.3];
    let k = 0;
    for (const p of planets) if (!p.gas) p.dilation = DIL[Math.min(k++, DIL.length - 1)];
  }

  for (const p of planets) {
    p.inHZ = p.orbit >= hz[0] && p.orbit <= hz[1];
    p.habit = habitability(p, star.cls);
    if (!p.special && p.habit >= 86 && rng.chance(0.85)) {
      // Mundos quase perfeitos costumam esconder um defeito.
      const flaw = rng.int(0, 3);
      if (flaw === 0) p.radiation = Math.max(p.radiation, 1) + (rng.chance(0.5) ? 1 : 0);
      else if (flaw === 1) p.tempC = Math.round((p.tempC + rng.range(12, 22)) * 10) / 10;
      else if (flaw === 2) p.water = rng.range(0.01, 0.05);
      else p.pressure = p.pressure * rng.range(2.2, 3.2);
      p.kind = classify(p);
      p.habit = habitability(p, star.cls);
    }
  }

  const belt = rng.chance(0.38);
  const beltIndex = rng.int(1, planets.length);
  return { star, planets, belt, beltIndex, hz, luminosity: L };
}

function makePlanet(rng: RNG, i: number, orbit: number, L: number, frost: number, star: Star): Planet {
  const info = STAR_INFO[star.cls];
  const Teq = (255 * Math.pow(L, 0.25)) / Math.sqrt(orbit);
  const gas = rng.chance(orbit > frost ? 0.65 : 0.12);
  const p: Planet = {
    index: i, name: '', kind: 'arido', orbit, massE: 1, gravity: 1, tempC: 0,
    atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 0, gas,
    rings: false, moons: 0, size: 6, inHZ: false, habit: 0,
    seed: Math.floor(rng.next() * 1e9), phase: rng.range(0, Math.PI * 2),
  };

  if (gas) {
    const ice = rng.chance(0.4);
    p.massE = ice ? rng.range(10, 35) : rng.logRange(40, 1500);
    p.kind = ice ? 'gelo_gigante' : 'gasoso';
    p.atm = 'h2he';
    p.pressure = 999;
    p.gravity = ice ? rng.range(0.9, 1.3) : rng.range(1.1, 2.8);
    p.tempC = Math.round(Teq - 273 + 15);
    p.magnetic = 2;
    p.radiation = clamp(info.baseRadiation + 1, 0, 3);
    p.rings = rng.chance(0.35);
    p.moons = rng.int(2, 40);
    p.size = ice ? rng.range(11, 14) : rng.range(14, 21);
    return p;
  }

  p.massE = rng.logRange(0.05, 6);
  p.gravity = Math.pow(p.massE, 0.45) * rng.range(0.92, 1.08);

  if (p.massE < 0.12) {
    p.atm = rng.chance(0.3) ? 'tenue' : 'nenhuma';
  } else if (Teq > 200 && Teq < 320) {
    p.atm = rng.weighted<Atmosphere>([['n2o2', 0.09], ['co2', 0.38], ['toxica', 0.18], ['metano', 0.09], ['tenue', 0.17], ['nenhuma', 0.09]]);
  } else if (Teq >= 320) {
    p.atm = rng.weighted<Atmosphere>([['co2', 0.45], ['toxica', 0.25], ['tenue', 0.15], ['nenhuma', 0.15]]);
  } else {
    p.atm = rng.weighted<Atmosphere>([['metano', 0.27], ['n2o2', 0.04], ['co2', 0.27], ['tenue', 0.25], ['nenhuma', 0.17]]);
  }

  const mScale = Math.min(2, Math.sqrt(p.massE));
  switch (p.atm) {
    case 'nenhuma': p.pressure = 0; break;
    case 'tenue': p.pressure = rng.range(0.005, 0.15); break;
    case 'co2': p.pressure = rng.logRange(0.3, 120) * mScale; break;
    case 'n2o2': p.pressure = rng.logRange(0.35, 3.5) * mScale; break;
    case 'toxica': p.pressure = rng.logRange(0.5, 60) * mScale; break;
    case 'metano': p.pressure = rng.logRange(0.3, 8) * mScale; break;
    default: break;
  }

  let greenhouse = 0;
  if (p.atm === 'n2o2') greenhouse = 33 * Math.pow(p.pressure, 0.35);
  else if (p.atm === 'co2') greenhouse = 60 * Math.log(1 + p.pressure);
  else if (p.atm === 'toxica') greenhouse = 45 * Math.log(1 + p.pressure);
  else if (p.atm === 'metano') greenhouse = 25 * Math.log(1 + p.pressure);
  else if (p.atm === 'tenue') greenhouse = 3;
  p.tempC = Math.round((Teq + greenhouse - 273) * 10) / 10;

  if (p.atm !== 'nenhuma' && p.atm !== 'tenue' && p.tempC > 0 && p.tempC < 100) {
    p.water = p.atm === 'n2o2' ? rng.range(0.15, 0.92) : rng.range(0, 0.9) * (p.massE > 0.3 ? 1 : 0.4);
  }

  if (p.massE > 0.6) p.magnetic = rng.weighted([[2, 0.55], [1, 0.3], [0, 0.15]]);
  else if (p.massE > 0.2) p.magnetic = rng.weighted([[2, 0.2], [1, 0.4], [0, 0.4]]);
  else p.magnetic = rng.weighted([[1, 0.25], [0, 0.75]]);

  let rad = info.baseRadiation + (star.region === 'nucleo' ? 1 : 0);
  if (p.magnetic === 2) rad -= 1;
  if (p.pressure > 0.5) rad -= 1;
  if (p.magnetic === 0 && p.pressure < 0.1) rad += 1;
  if (star.cls === 'M' && orbit < 0.25) rad += 1;
  p.radiation = clamp(rad, 0, 3);

  p.kind = classify(p);
  p.size = clamp(4 + 6 * Math.pow(p.massE, 0.35), 4, 12);
  p.moons = rng.int(0, 3);
  return p;
}

export function classify(p: Planet): PlanetKind {
  if (p.gas) return p.massE < 36 ? 'gelo_gigante' : 'gasoso';
  if (p.tempC > 400) return 'lava';
  if (p.atm === 'toxica' && p.pressure > 2) return 'toxico';
  if (p.atm === 'co2' && p.pressure > 10 && p.tempC > 150) return 'estufa';
  if (p.tempC < -40) return 'gelado';
  if (p.water > 0.65) return 'oceanico';
  if (p.water >= 0.08 && (p.atm === 'n2o2' || p.atm === 'co2')) return 'terrestre';
  if (p.atm === 'nenhuma' || p.atm === 'tenue') return 'arido';
  if (p.tempC > 40) return 'deserto';
  return 'arido';
}

function applySpecial(planets: Planet[], hz: [number, number], rng: RNG, kind: 'terra' | 'eden'): void {
  const center = Math.sqrt(hz[0] * hz[1]);
  let best = planets[0];
  for (const p of planets) {
    if (Math.abs(Math.log(p.orbit / center)) < Math.abs(Math.log(best.orbit / center))) best = p;
  }
  const p = best;
  p.special = kind;
  p.gas = false;
  p.rings = false;
  p.orbit = center * rng.range(0.97, 1.03);
  p.atm = 'n2o2';
  p.magnetic = kind === 'eden' ? 2 : 1;
  if (kind === 'eden') {
    p.massE = rng.range(0.75, 1.35);
    p.gravity = Math.pow(p.massE, 0.45);
    p.pressure = rng.range(0.8, 1.3);
    p.tempC = Math.round(rng.range(11, 24) * 10) / 10;
    p.water = rng.range(0.45, 0.74);
    p.radiation = 0;
  } else {
    p.massE = 1;
    p.gravity = 1;
    p.pressure = 1.35;
    p.tempC = 47.6;
    p.water = 0.34;
    p.radiation = 2;
  }
  p.kind = 'terrestre';
  p.size = clamp(4 + 6 * Math.pow(p.massE, 0.35), 4, 12);
  p.moons = kind === 'terra' ? 1 : rng.int(0, 2);
}
