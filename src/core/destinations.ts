// Destinos além dos planetas: luas pousáveis, estações espaciais e anomalias.
// Tudo é gerado de forma determinística a partir do sistema, com um RNG próprio,
// para não mudar os planetas de saves antigos.
import { RNG, hash32 } from './rng';
import type { Planet, PlanetKind, Atmosphere, StarSystem } from './system';

/** Índices de destino: planetas usam 0..N, luas começam em 100 e a estação é 200. */
export const MOON_BASE = 100;
export const STATION_ID = 200;

// ---------------------------------------------------------------- luas

export type MoonTrait = 'criovulcanica' | 'vulcanica' | 'oceano' | 'poeira' | 'travada' | 'cristalina' | 'nevoa';

export interface Moon extends Planet {
  parent: number;
  trait: MoonTrait;
}

export const MOON_INFO: Record<MoonTrait, { label: string; desc: string; kind: PlanetKind; colors: [string, string]; icon: string }> = {
  criovulcanica: {
    label: 'Lua criovulcânica', icon: '❅', kind: 'gelado', colors: ['#e6f4ff', '#6f8fb0'],
    desc: 'Crosta de gelo rachada por gêiseres de água que congelam no ar. Gravidade quase nula: cada passo vira um salto.',
  },
  vulcanica: {
    label: 'Lua vulcânica', icon: '▲', kind: 'lava', colors: ['#f2d24a', '#7a3a10'],
    desc: 'Espremida pela maré do planeta gigante, esta lua derrete por dentro. Rios de lava e enxofre cobrem tudo.',
  },
  oceano: {
    label: 'Lua de oceano oculto', icon: '≈', kind: 'gelado', colors: ['#f4ecdc', '#9a6a4a'],
    desc: 'Uma casca de gelo sobre um oceano escuro. Fendas profundas mostram a água lá embaixo, e às vezes algo se move nela.',
  },
  poeira: {
    label: 'Lua de poeira', icon: '◌', kind: 'arido', colors: ['#c8c4bc', '#4a4844'],
    desc: 'Rocha cinza coberta de crateras, sem ar para frear os meteoros que ainda caem. Silêncio total.',
  },
  travada: {
    label: 'Lua travada por maré', icon: '◑', kind: 'deserto', colors: ['#e0a070', '#3a2018'],
    desc: 'Sempre mostra a mesma face ao planeta. Um lado ferve, o outro congela, e o pouso fica na faixa do crepúsculo.',
  },
  cristalina: {
    label: 'Lua cristalina', icon: '◇', kind: 'arido', colors: ['#c9b8ff', '#3a2f5a'],
    desc: 'Florestas de cristais brotam do chão. Ninguém sabe se cresceram sozinhos ou se foram plantados.',
  },
  nevoa: {
    label: 'Lua de névoa', icon: '≋', kind: 'toxico', colors: ['#e8b060', '#6a4020'],
    desc: 'Uma atmosfera densa e laranja de metano. Chove hidrocarboneto e o vento levanta tempestades de fuligem.',
  },
};

const ROMAN = ['I', 'II', 'III', 'IV'];

/** Luas reais do Sistema Solar. */
const KNOWN_MOONS: Record<string, [string, MoonTrait][]> = {
  Terra: [['Lua', 'poeira']],
  Marte: [['Fobos', 'poeira']],
  Júpiter: [['Io', 'vulcanica'], ['Europa', 'oceano']],
  Saturno: [['Titã', 'nevoa'], ['Encélado', 'criovulcanica']],
  Netuno: [['Tritão', 'criovulcanica']],
};

function makeMoon(rng: RNG, parent: Planet, trait: MoonTrait, name: string): Moon {
  const info = MOON_INFO[trait];
  let tempC = parent.tempC - rng.range(10, 40);
  let atm: Atmosphere = rng.chance(0.25) ? 'tenue' : 'nenhuma';
  let pressure = atm === 'tenue' ? rng.range(0.001, 0.02) : 0;
  let gravity = rng.range(0.08, 0.22);
  switch (trait) {
    case 'vulcanica': tempC = rng.range(40, 180); break;
    case 'oceano': tempC = Math.min(tempC, rng.range(-170, -110)); break;
    case 'criovulcanica': tempC = Math.min(tempC, rng.range(-200, -150)); break;
    case 'poeira': gravity = rng.range(0.05, 0.17); break;
    case 'travada': tempC = parent.tempC + rng.range(20, 60); gravity = rng.range(0.15, 0.3); break;
    case 'nevoa': tempC = Math.min(tempC, rng.range(-185, -160)); atm = 'metano'; pressure = rng.range(1.1, 1.6); gravity = 0.14; break;
  }
  tempC = Math.max(-230, Math.min(420, Math.round(tempC)));
  return {
    index: 0, name, kind: info.kind, orbit: parent.orbit, massE: gravity * 0.1, gravity: Math.round(gravity * 100) / 100,
    tempC, atm, pressure, water: trait === 'oceano' ? 0.9 : 0, magnetic: 0,
    radiation: parent.gas ? 2 : 1, gas: false, rings: false, moons: 0, size: rng.range(3, 4.5), inHZ: false,
    colors: info.colors, habit: 0, seed: Math.floor(rng.next() * 1e9), phase: rng.range(0, Math.PI * 2),
    parent: parent.index, trait,
  };
}

function pickTrait(rng: RNG, parent: Planet): MoonTrait {
  if (!parent.gas) return rng.pick(parent.tempC > 60 ? (['travada', 'poeira', 'cristalina'] as const) : (['poeira', 'poeira', 'cristalina', 'travada', 'oceano'] as const));
  const cold = parent.tempC < -60;
  const pool: MoonTrait[] = cold
    ? ['criovulcanica', 'oceano', 'nevoa', 'poeira', 'vulcanica', 'cristalina']
    : ['vulcanica', 'travada', 'poeira', 'cristalina', 'vulcanica'];
  return rng.pick(pool);
}

// ---------------------------------------------------------------- estações

export type StationKind = 'abandonada' | 'posto' | 'farol';

export interface StationSite {
  kind: StationKind;
  name: string;
  seed: number;
  /** Planeta que a estação orbita (só para o desenho do sistema). */
  orbitOf: number;
}

export const STATION_INFO: Record<StationKind, { label: string; icon: string; desc: string }> = {
  abandonada: {
    label: 'Estação abandonada', icon: '⌬',
    desc: 'Uma estação de pesquisa humana, de antes da Aurora. Sem energia, com vazamentos de radiação e drones de segurança que ainda patrulham os corredores. Os registros podem explicar o que aconteceu.',
  },
  posto: {
    label: 'Posto comercial alienígena', icon: '⇄',
    desc: 'Um entreposto de uma espécie que prefere negociar a conversar. Luzes acesas, gravidade artificial e um mercador que aceita materiais em troca de energia, reparos e recursos.',
  },
  farol: {
    label: 'Farol ancestral', icon: '✧',
    desc: 'Uma estrutura de cristal mais velha que o Sol. Sentinelas guardam o núcleo, que ainda transmite um mapa para quem souber ler.',
  },
};

const STATION_NAMES = ['Kepler', 'Halley', 'Tsiolkovsky', 'Sagan', 'Vega', 'Lumen', 'Osíris', 'Hipátia', 'Galileu', 'Tereshkova'];
const ALIEN_SYL = ['Ka', 'Vor', 'Ish', 'Tel', 'Ruun', 'Qa', 'Zeth', 'Om', 'Ylo', 'Xan'];

// ---------------------------------------------------------------- anomalias

export type AnomalyKind = 'fenda' | 'nuvem' | 'sinal' | 'geracional' | 'dyson' | 'lente';

export interface AnomalySite {
  kind: AnomalyKind;
  name: string;
  seed: number;
}

export const ANOMALY_INFO: Record<AnomalyKind, { label: string; icon: string; color: string; desc: string }> = {
  fenda: {
    label: 'Fenda temporal', icon: '⧗', color: '#8af0ff',
    desc: 'Um rasgo no espaço-tempo que brilha como vidro trincado. Do outro lado, o tempo corre diferente, e ninguém sabe para que lado.',
  },
  nuvem: {
    label: 'Nuvem cristalina', icon: '✧', color: '#c9a8ff',
    desc: 'Uma nuvem de cristais microscópicos que refletem a estrela em mil cores. Valiosos, e afiados como navalhas.',
  },
  sinal: {
    label: 'Sinal fantasma', icon: '⌇', color: '#7dffb0',
    desc: 'Uma transmissão que se repete há milênios, vinda de lugar nenhum. Às vezes é um mapa. Às vezes é uma isca.',
  },
  geracional: {
    label: 'Nave-geração à deriva', icon: '⊶', color: '#ffc890',
    desc: 'Uma nave colossal, lenta, construída para viagens de séculos. As luzes de bordo ainda piscam em alguns módulos.',
  },
  dyson: {
    label: 'Fragmento de esfera de Dyson', icon: '◠', color: '#ffd27a',
    desc: 'Um pedaço curvo de uma megaestrutura que um dia envolveu a estrela inteira. Os painéis ainda captam energia.',
  },
  lente: {
    label: 'Lente gravitacional', icon: '◎', color: '#a8c8ff',
    desc: 'Uma massa invisível curva a luz das estrelas distantes. Com o telescópio, dá para enxergar muito além do normal.',
  },
};

// ---------------------------------------------------------------- geração

export function addDestinations(sys: StarSystem, galaxySeed: number): void {
  if (sys.moons) return;
  const rng = new RNG(hash32(sys.star.id, galaxySeed, 9091));
  const moons: Moon[] = [];
  const home = !!sys.star.home;
  for (const p of sys.planets) {
    if (!home && moons.length >= 4) break;
    const known = home ? KNOWN_MOONS[p.name] : undefined;
    if (known) {
      for (const [name, trait] of known) moons.push(makeMoon(rng, p, trait, name));
      continue;
    }
    if (home || p.moons <= 0) continue;
    const n = p.gas ? (rng.chance(0.7) ? (rng.chance(0.35) ? 2 : 1) : 0) : rng.chance(0.3) ? 1 : 0;
    for (let i = 0; i < n && moons.length < 4; i++) {
      moons.push(makeMoon(rng, p, pickTrait(rng, p), `${p.name} ${ROMAN[i]}`));
    }
  }
  moons.forEach((m, i) => { m.index = MOON_BASE + i; });
  sys.moons = moons;

  sys.station = null;
  if (home || rng.chance(0.22)) {
    const kind: StationKind = home ? 'abandonada' : rng.pick(['abandonada', 'abandonada', 'posto', 'posto', 'farol'] as const);
    const name = home
      ? 'Estação Lunar Ártemis'
      : kind === 'abandonada'
        ? `Estação ${rng.pick(STATION_NAMES)}-${rng.int(2, 19)}`
        : kind === 'posto'
          ? `Posto ${rng.pick(ALIEN_SYL)}${rng.pick(ALIEN_SYL).toLowerCase()}`
          : `Farol ${rng.pick(['Ancestral', 'dos Vigias', 'Silente', 'Primordial'])}`;
    sys.station = { kind, name, seed: Math.floor(rng.next() * 1e9), orbitOf: rng.int(0, Math.max(0, sys.planets.length - 1)) };
  }

  sys.anomaly = null;
  if (!home && rng.chance(0.18)) {
    const kind = rng.pick(Object.keys(ANOMALY_INFO) as AnomalyKind[]);
    sys.anomaly = { kind, name: ANOMALY_INFO[kind].label, seed: Math.floor(rng.next() * 1e9) };
  }
}
