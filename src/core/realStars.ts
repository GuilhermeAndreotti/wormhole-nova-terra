// Vizinhança real do Sol na Via Láctea: estrelas e exoplanetas conhecidos.
// As posições usam a longitude galáctica real (l = 0° aponta para o centro da galáxia).
// As distâncias são comprimidas no mapa (senão tudo caberia num pixel ao redor do Sol);
// a distância real aparece no painel da estrela.
import type { StarClass } from './galaxy';
import type { Atmosphere, PlanetKind } from './system';

export interface PlanetSpec {
  name: string;
  kind: PlanetKind;
  orbit: number; // UA
  massE: number;
  gravity: number;
  tempC: number;
  atm: Atmosphere;
  pressure: number;
  water: number;
  magnetic: number;
  radiation: number;
  rings?: boolean;
  moons?: number;
  special?: 'terra';
  colors?: [string, string];
}

export interface RealStar {
  name: string;
  /** Longitude galáctica em graus. */
  l: number;
  /** Distância real da Terra em anos-luz. */
  ly: number;
  cls: StarClass;
  note: string;
  /** Luminosidade (Sol = 1), usada na zona habitável dos sistemas descritos. */
  L?: number;
  planets?: PlanetSpec[];
  belt?: number; // índice do cinturão (entre planets[i-1] e planets[i])
}

const gas = (name: string, orbit: number, massE: number, tempC: number, extra: Partial<PlanetSpec> = {}): PlanetSpec => ({
  name, kind: massE < 40 ? 'gelo_gigante' : 'gasoso', orbit, massE, gravity: massE < 40 ? 1.1 : 2.2, tempC,
  atm: 'h2he', pressure: 999, water: 0, magnetic: 2, radiation: 2, moons: 4, ...extra,
});

/** O Sistema Solar em 2150: a Terra está superaquecida e radioativa (por isso a missão). */
export const SOLAR_SYSTEM: PlanetSpec[] = [
  { name: 'Mercúrio', kind: 'arido', orbit: 0.39, massE: 0.055, gravity: 0.38, tempC: 167, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2, moons: 0 },
  { name: 'Vênus', kind: 'estufa', orbit: 0.72, massE: 0.815, gravity: 0.9, tempC: 464, atm: 'co2', pressure: 92, water: 0, magnetic: 0, radiation: 1, moons: 0 },
  { name: 'Terra', kind: 'terrestre', orbit: 1, massE: 1, gravity: 1, tempC: 47.6, atm: 'n2o2', pressure: 1.35, water: 0.34, magnetic: 1, radiation: 2, moons: 1, special: 'terra' },
  { name: 'Marte', kind: 'deserto', orbit: 1.52, massE: 0.107, gravity: 0.38, tempC: -55, atm: 'tenue', pressure: 0.006, water: 0, magnetic: 0, radiation: 2, moons: 2 },
  gas('Júpiter', 5.2, 318, -110, { moons: 95, gravity: 2.5 }),
  gas('Saturno', 9.58, 95, -140, { moons: 146, rings: true, gravity: 1.07 }),
  gas('Urano', 19.2, 14.5, -195, { moons: 28, rings: true, gravity: 0.9 }),
  gas('Netuno', 30.1, 17.1, -200, { moons: 16, gravity: 1.14 }),
];

export const REAL_STARS: RealStar[] = [
  {
    name: 'Próxima Centauri', l: 313.9, ly: 4.24, cls: 'M', L: 0.0017,
    note: 'A estrela mais próxima do Sol. Anã vermelha com erupções violentas que varrem seus planetas.',
    planets: [
      { name: 'Próxima d', kind: 'arido', orbit: 0.029, massE: 0.26, gravity: 0.6, tempC: 87, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 3 },
      { name: 'Próxima b', kind: 'gelado', orbit: 0.0485, massE: 1.07, gravity: 1.03, tempC: -39, atm: 'tenue', pressure: 0.08, water: 0.04, magnetic: 1, radiation: 3 },
    ],
  },
  {
    name: 'Alfa Centauri', l: 315.7, ly: 4.37, cls: 'G', L: 1.5,
    note: 'Sistema duplo (Rigil Kentaurus e Toliman), parecido com o Sol. Um gigante gasoso foi detectado na zona habitável de Alfa Centauri A.',
    planets: [
      { name: 'Alfa Centauri Ac', kind: 'arido', orbit: 0.55, massE: 0.6, gravity: 0.82, tempC: 160, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 1 },
      gas('Alfa Centauri Ab', 1.1, 90, 5, { moons: 6, radiation: 1 }),
      { name: 'Alfa Centauri Ad', kind: 'gelado', orbit: 2.4, massE: 0.8, gravity: 0.9, tempC: -95, atm: 'tenue', pressure: 0.04, water: 0.1, magnetic: 1, radiation: 1 },
    ],
    belt: 2,
  },
  {
    name: 'Estrela de Barnard', l: 31, ly: 5.96, cls: 'M', L: 0.0035,
    note: 'A estrela que se move mais rápido no céu da Terra. Quatro pequenos planetas rochosos, todos quentes demais.',
    planets: [
      { name: 'Barnard d', kind: 'lava', orbit: 0.019, massE: 0.26, gravity: 0.6, tempC: 160, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 3 },
      { name: 'Barnard b', kind: 'arido', orbit: 0.023, massE: 0.37, gravity: 0.7, tempC: 125, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 2 },
      { name: 'Barnard c', kind: 'arido', orbit: 0.027, massE: 0.33, gravity: 0.68, tempC: 100, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 2 },
      { name: 'Barnard e', kind: 'arido', orbit: 0.038, massE: 0.19, gravity: 0.55, tempC: 60, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 2 },
    ],
  },
  { name: 'Wolf 359', l: 244.1, ly: 7.9, cls: 'M', note: 'Uma das estrelas mais fracas que se conhece, famosa na ficção científica.' },
  { name: 'Lalande 21185', l: 185.1, ly: 8.3, cls: 'M', note: 'Anã vermelha brilhante o bastante para ser vista com binóculos da Terra.' },
  { name: 'Sírius', l: 227.2, ly: 8.6, cls: 'A', note: 'A estrela mais brilhante do céu noturno da Terra, com uma anã branca companheira (Sírius B).' },
  { name: 'Ross 154', l: 11.3, ly: 9.7, cls: 'M', note: 'Anã vermelha jovem e eruptiva na direção de Sagitário.' },
  {
    name: 'Épsilon Eridani', l: 195.8, ly: 10.5, cls: 'K', L: 0.34,
    note: 'Estrela jovem parecida com um Sol mais novo, cercada por cinturões de poeira e gelo.',
    planets: [
      { name: 'Épsilon Eridani c', kind: 'deserto', orbit: 0.6, massE: 0.9, gravity: 0.97, tempC: 18, atm: 'co2', pressure: 4, water: 0.03, magnetic: 1, radiation: 1 },
      gas('Épsilon Eridani b', 3.5, 210, -150, { moons: 12, radiation: 1 }),
    ],
    belt: 1,
  },
  {
    name: 'Ross 128', l: 270.1, ly: 11, cls: 'M', L: 0.0036,
    note: 'Uma anã vermelha calma, rara entre as vizinhas. Ross 128 b é um dos mundos temperados mais próximos.',
    planets: [
      { name: 'Ross 128 b', kind: 'gelado', orbit: 0.0496, massE: 1.4, gravity: 1.12, tempC: -22, atm: 'tenue', pressure: 0.12, water: 0.08, magnetic: 1, radiation: 2 },
    ],
  },
  { name: '61 Cygni', l: 82.3, ly: 11.4, cls: 'K', note: 'A primeira estrela a ter a distância medida (Bessel, 1838). Um par de anãs laranjas.' },
  { name: 'Prócion', l: 213.7, ly: 11.5, cls: 'F', note: 'Estrela branco-amarelada com uma anã branca companheira, na constelação do Cão Menor.' },
  {
    name: 'Tau Ceti', l: 173.1, ly: 11.9, cls: 'G', L: 0.52,
    note: 'Gêmea mais velha e fria do Sol, cercada por um disco de detritos dez vezes mais denso que o nosso.',
    planets: [
      { name: 'Tau Ceti g', kind: 'lava', orbit: 0.133, massE: 1.75, gravity: 1.2, tempC: 380, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Tau Ceti h', kind: 'arido', orbit: 0.243, massE: 1.83, gravity: 1.22, tempC: 210, atm: 'tenue', pressure: 0.05, water: 0, magnetic: 1, radiation: 1 },
      { name: 'Tau Ceti e', kind: 'estufa', orbit: 0.538, massE: 3.9, gravity: 1.6, tempC: 68, atm: 'co2', pressure: 9, water: 0.02, magnetic: 2, radiation: 1 },
      { name: 'Tau Ceti f', kind: 'gelado', orbit: 1.334, massE: 3.9, gravity: 1.6, tempC: -48, atm: 'co2', pressure: 1.6, water: 0.12, magnetic: 2, radiation: 1 },
    ],
    belt: 4,
  },
  {
    name: 'Épsilon Indi', l: 336.2, ly: 11.9, cls: 'K', L: 0.22,
    note: 'Anã laranja com um gigante gasoso frio fotografado diretamente, e um par de anãs marrons.',
    planets: [gas('Épsilon Indi Ab', 28, 2000, -170, { moons: 9, radiation: 0 })],
  },
  {
    name: 'Gliese 581', l: 351.6, ly: 20.5, cls: 'M', L: 0.013,
    note: 'Famoso pelas primeiras “super-Terras” anunciadas na zona habitável (algumas depois descartadas).',
    planets: [
      { name: 'Gliese 581 e', kind: 'lava', orbit: 0.028, massE: 1.7, gravity: 1.2, tempC: 320, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 3 },
      gas('Gliese 581 b', 0.041, 15.8, 150, { moons: 0 }),
      { name: 'Gliese 581 c', kind: 'estufa', orbit: 0.073, massE: 5.5, gravity: 1.9, tempC: 95, atm: 'co2', pressure: 12, water: 0, magnetic: 2, radiation: 2 },
    ],
  },
  { name: 'Vega', l: 67.4, ly: 25, cls: 'A', note: 'Estrela de referência da astronomia, girando tão rápido que é achatada nos polos.' },
  {
    name: 'TRAPPIST-1', l: 69.7, ly: 40.7, cls: 'M', L: 0.00055,
    note: 'Uma anã ultrafria com sete planetas do tamanho da Terra, três deles na zona habitável.',
    planets: [
      { name: 'TRAPPIST-1 b', kind: 'lava', orbit: 0.0115, massE: 1.37, gravity: 1.1, tempC: 230, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 3 },
      { name: 'TRAPPIST-1 c', kind: 'arido', orbit: 0.0158, massE: 1.31, gravity: 1.09, tempC: 110, atm: 'co2', pressure: 0.4, water: 0, magnetic: 0, radiation: 3 },
      { name: 'TRAPPIST-1 d', kind: 'deserto', orbit: 0.0223, massE: 0.39, gravity: 0.62, tempC: 28, atm: 'tenue', pressure: 0.1, water: 0.02, magnetic: 0, radiation: 2 },
      { name: 'TRAPPIST-1 e', kind: 'oceanico', orbit: 0.0293, massE: 0.69, gravity: 0.82, tempC: -8, atm: 'co2', pressure: 1.2, water: 0.6, magnetic: 1, radiation: 2 },
      { name: 'TRAPPIST-1 f', kind: 'gelado', orbit: 0.0385, massE: 1.04, gravity: 0.95, tempC: -54, atm: 'co2', pressure: 2, water: 0.5, magnetic: 1, radiation: 2 },
      { name: 'TRAPPIST-1 g', kind: 'gelado', orbit: 0.0469, massE: 1.32, gravity: 1.04, tempC: -78, atm: 'tenue', pressure: 0.3, water: 0.4, magnetic: 1, radiation: 2 },
      { name: 'TRAPPIST-1 h', kind: 'gelado', orbit: 0.0619, massE: 0.33, gravity: 0.57, tempC: -105, atm: 'nenhuma', pressure: 0, water: 0.2, magnetic: 0, radiation: 2 },
    ],
  },
  { name: 'Polaris', l: 123.3, ly: 433, cls: 'F', note: 'A Estrela Polar: supergigante que marca o norte no céu da Terra há séculos.' },
  { name: 'Betelgeuse', l: 199.8, ly: 550, cls: 'M', note: 'Supergigante vermelha no ombro de Órion, tão grande que engoliria a órbita de Júpiter. Pode virar supernova a qualquer momento.' },
  {
    name: 'Kepler-186', l: 76, ly: 580, cls: 'M', L: 0.055,
    note: 'Onde foi achado o primeiro planeta do tamanho da Terra na zona habitável de outra estrela.',
    planets: [
      { name: 'Kepler-186 b', kind: 'lava', orbit: 0.038, massE: 1.2, gravity: 1.05, tempC: 300, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-186 d', kind: 'arido', orbit: 0.086, massE: 2.5, gravity: 1.4, tempC: 140, atm: 'co2', pressure: 3, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-186 f', kind: 'gelado', orbit: 0.432, massE: 1.4, gravity: 1.12, tempC: -47, atm: 'co2', pressure: 2.5, water: 0.25, magnetic: 1, radiation: 1 },
    ],
  },
  {
    name: 'Kepler-452', l: 77.6, ly: 1800, cls: 'G', L: 1.2,
    note: 'Chamada de “prima da Terra”: uma estrela como o Sol, mais velha, com uma super-Terra na zona habitável.',
    planets: [
      { name: 'Kepler-452 b', kind: 'deserto', orbit: 1.05, massE: 5, gravity: 2, tempC: 44, atm: 'co2', pressure: 6, water: 0.06, magnetic: 2, radiation: 1 },
      gas('Kepler-452 c', 3.8, 160, -120, { moons: 30 }),
    ],
  },

  // ---------- exoplanetas famosos, mais longe ----------
  {
    name: 'TrES-2', l: 79.7, ly: 750, cls: 'G', L: 1.1,
    note: 'Lar do TrES-2b, o planeta mais escuro já encontrado: reflete menos de 1% da luz, mais preto que carvão.',
    planets: [gas('TrES-2b', 0.0356, 380, 1200, { moons: 0, radiation: 3, colors: ['#2a2224', '#050404'] })],
  },
  {
    name: 'HD 189733', l: 61, ly: 64.5, cls: 'K', L: 0.33,
    note: 'Seu planeta é azul-cobalto como a Terra vista do espaço, mas lá chove vidro de lado, com ventos de 8.700 km/h.',
    planets: [gas('HD 189733 b', 0.031, 360, 900, { moons: 0, radiation: 3, colors: ['#5a8cff', '#0c1f6e'] })],
  },
  {
    name: '51 Pegasi', l: 90.1, ly: 50.6, cls: 'G', L: 1.36,
    note: 'Onde foi descoberto (1995) o primeiro exoplaneta em torno de uma estrela como o Sol: Dimidium, um Júpiter quente.',
    planets: [gas('Dimidium (51 Peg b)', 0.052, 146, 1000, { moons: 0, radiation: 2 })],
  },
  {
    name: '55 Cancri', l: 206.4, ly: 41, cls: 'K', L: 0.6,
    note: 'Cinco planetas. O mais interno, Janssen (55 Cnc e), é um mundo de lava que pode ter o interior rico em carbono e diamante.',
    planets: [
      { name: 'Janssen (55 Cnc e)', kind: 'lava', orbit: 0.0154, massE: 8, gravity: 2.1, tempC: 2000, atm: 'co2', pressure: 3, water: 0, magnetic: 1, radiation: 3, colors: ['#ffd27a', '#2a1a2a'] },
      gas('Galileo (55 Cnc b)', 0.11, 265, 420, { moons: 2 }),
      gas('Brahe (55 Cnc c)', 0.24, 54, 210, { moons: 1 }),
      gas('Harriot (55 Cnc f)', 0.77, 47, -10, { moons: 5 }),
      gas('Lipperhey (55 Cnc d)', 5.5, 1230, -180, { moons: 14 }),
    ],
    belt: 4,
  },
  {
    name: 'Kepler-22', l: 79.3, ly: 640, cls: 'G', L: 0.79,
    note: 'Kepler-22b foi o primeiro planeta achado pelo Kepler na zona habitável: talvez um imenso oceano global.',
    planets: [{ name: 'Kepler-22 b', kind: 'oceanico', orbit: 0.85, massE: 9, gravity: 1.55, tempC: 22, atm: 'co2', pressure: 7, water: 0.97, magnetic: 2, radiation: 1 }],
  },
  {
    name: 'Kepler-16', l: 78.8, ly: 245, cls: 'K', L: 0.15,
    note: 'Duas estrelas no céu: Kepler-16b orbita um par de estrelas, com dois pores do sol por dia.',
    planets: [gas('Kepler-16 b', 0.7, 105, -80, { moons: 7, rings: true, radiation: 1 })],
  },
  {
    name: 'Kepler-10', l: 82.5, ly: 608, cls: 'G', L: 1,
    note: 'Kepler-10b foi o primeiro planeta rochoso confirmado fora do Sistema Solar: um mundo de lava colado à estrela.',
    planets: [
      { name: 'Kepler-10 b', kind: 'lava', orbit: 0.0168, massE: 3.3, gravity: 1.6, tempC: 1560, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 3 },
      { name: 'Kepler-10 c', kind: 'estufa', orbit: 0.24, massE: 7.4, gravity: 1.6, tempC: 310, atm: 'co2', pressure: 40, water: 0, magnetic: 2, radiation: 1 },
    ],
  },
  {
    name: 'GJ 1214', l: 27, ly: 48, cls: 'M', L: 0.0044,
    note: 'GJ 1214 b é um “mundo de vapor”: uma super-Terra envolta numa atmosfera densa e quente, possivelmente rica em água.',
    planets: [{ name: 'GJ 1214 b', kind: 'estufa', orbit: 0.0149, massE: 8.2, gravity: 0.92, tempC: 280, atm: 'toxica', pressure: 60, water: 0, magnetic: 1, radiation: 2 }],
  },
  {
    name: 'HD 209458', l: 76.8, ly: 159, cls: 'G', L: 1.6,
    note: 'Osíris (HD 209458 b) está evaporando: deixa para trás uma cauda de hidrogênio como um cometa.',
    planets: [gas('Osíris (HD 209458 b)', 0.047, 220, 1100, { moons: 0, radiation: 3 })],
  },
  {
    name: 'K2-18', l: 236, ly: 124, cls: 'M', L: 0.023,
    note: 'K2-18 b pode ser um mundo “hiceano”: oceano global sob uma atmosfera de hidrogênio. O telescópio James Webb detectou metano e CO₂ lá.',
    planets: [{ name: 'K2-18 b', kind: 'oceanico', orbit: 0.143, massE: 8.6, gravity: 1.27, tempC: 8, atm: 'metano', pressure: 6, water: 0.95, magnetic: 2, radiation: 1 }],
  },
  {
    name: 'LHS 1140', l: 176, ly: 48, cls: 'M', L: 0.0038,
    note: 'LHS 1140 b é uma super-Terra que pode ser um planeta “globo ocular”: gelo por toda parte e um oceano no ponto voltado para a estrela.',
    planets: [
      { name: 'LHS 1140 c', kind: 'arido', orbit: 0.027, massE: 1.9, gravity: 1.2, tempC: 150, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'LHS 1140 b', kind: 'gelado', orbit: 0.0957, massE: 5.6, gravity: 1.87, tempC: -45, atm: 'co2', pressure: 2, water: 0.4, magnetic: 2, radiation: 1 },
    ],
  },
  {
    name: 'Kepler-442', l: 72.3, ly: 1200, cls: 'K', L: 0.12,
    note: 'Kepler-442 b é uma das super-Terras com maior chance estimada de ser habitável entre as descobertas do Kepler.',
    planets: [{ name: 'Kepler-442 b', kind: 'gelado', orbit: 0.409, massE: 2.3, gravity: 1.3, tempC: -38, atm: 'co2', pressure: 2.2, water: 0.3, magnetic: 1, radiation: 1 }],
  },
  {
    name: 'Kepler-62', l: 70.8, ly: 1200, cls: 'K', L: 0.21,
    note: 'Cinco planetas, dois deles (e, f) na zona habitável. Kepler-62 f pode ser coberto de oceano congelado.',
    planets: [
      { name: 'Kepler-62 b', kind: 'lava', orbit: 0.056, massE: 2.1, gravity: 1.3, tempC: 480, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-62 c', kind: 'arido', orbit: 0.093, massE: 0.1, gravity: 0.4, tempC: 300, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 2 },
      { name: 'Kepler-62 d', kind: 'estufa', orbit: 0.12, massE: 5.5, gravity: 1.6, tempC: 240, atm: 'co2', pressure: 30, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-62 e', kind: 'oceanico', orbit: 0.427, massE: 4.5, gravity: 1.5, tempC: 2, atm: 'co2', pressure: 4, water: 0.8, magnetic: 2, radiation: 1 },
      { name: 'Kepler-62 f', kind: 'gelado', orbit: 0.718, massE: 2.8, gravity: 1.35, tempC: -65, atm: 'co2', pressure: 3, water: 0.6, magnetic: 2, radiation: 1 },
    ],
  },
  {
    name: 'WASP-12', l: 177.7, ly: 1410, cls: 'G', L: 2.2,
    note: 'WASP-12b está sendo devorado pela estrela: esticado em formato de ovo, perde matéria e espirala para a morte.',
    planets: [gas('WASP-12 b', 0.0234, 445, 2300, { moons: 0, radiation: 3, colors: ['#ffb070', '#7a1a08'] })],
  },
  {
    name: 'KELT-9', l: 83.4, ly: 670, cls: 'B', L: 53,
    note: 'KELT-9b é o planeta mais quente conhecido: 4.300 °C no lado diurno, mais quente que muitas estrelas.',
    planets: [gas('KELT-9 b', 0.035, 900, 4300, { moons: 0, radiation: 3, colors: ['#fff0c8', '#ff6a1a'] })],
  },
  {
    name: 'WASP-76', l: 137, ly: 640, cls: 'F', L: 4.6,
    note: 'Em WASP-76b o ferro evapora no lado do dia e chove ferro líquido no lado da noite.',
    planets: [gas('WASP-76 b', 0.033, 290, 2200, { moons: 0, radiation: 3 })],
  },
  {
    name: 'HR 8799', l: 94.4, ly: 133, cls: 'A', L: 4.9,
    note: 'O primeiro sistema com vários planetas fotografados diretamente: quatro gigantes jovens ainda brilhando com o calor da formação.',
    planets: [
      gas('HR 8799 e', 16, 2300, 830, { moons: 6 }),
      gas('HR 8799 d', 27, 2900, 830, { moons: 8 }),
      gas('HR 8799 c', 41, 2900, 830, { moons: 8 }),
      gas('HR 8799 b', 68, 1800, 600, { moons: 5 }),
    ],
    belt: 4,
  },
  {
    name: 'Beta Pictoris', l: 258.4, ly: 63, cls: 'A', L: 8.7,
    note: 'Estrela jovem com um enorme disco de poeira visto de lado e dois gigantes gasosos ainda em formação.',
    planets: [gas('Beta Pictoris c', 2.7, 2600, 900, { moons: 3 }), gas('Beta Pictoris b', 10, 3500, 1450, { moons: 4 })],
    belt: 2,
  },
  {
    name: 'PSR B1257+12', l: 311.3, ly: 2300, cls: 'D', L: 0.005,
    note: 'Não é uma anã branca, e sim um pulsar: uma estrela de nêutrons girando 160 vezes por segundo. Foram os primeiros exoplanetas descobertos (1992), banhados em radiação mortal.',
    planets: [
      { name: 'Draugr', kind: 'arido', orbit: 0.19, massE: 0.02, gravity: 0.2, tempC: -180, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 0, radiation: 3 },
      { name: 'Poltergeist', kind: 'gelado', orbit: 0.36, massE: 4.3, gravity: 1.5, tempC: -210, atm: 'nenhuma', pressure: 0, water: 0.1, magnetic: 1, radiation: 3 },
      { name: 'Phobetor', kind: 'gelado', orbit: 0.46, massE: 3.9, gravity: 1.45, tempC: -220, atm: 'nenhuma', pressure: 0, water: 0.1, magnetic: 1, radiation: 3 },
    ],
  },
  {
    name: 'Kepler-90', l: 85.2, ly: 2545, cls: 'G', L: 1.2,
    note: 'Um “mini Sistema Solar”: oito planetas, com os rochosos por dentro e os gigantes por fora, como o nosso.',
    planets: [
      { name: 'Kepler-90 b', kind: 'lava', orbit: 0.074, massE: 2, gravity: 1.3, tempC: 560, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-90 c', kind: 'lava', orbit: 0.089, massE: 1.8, gravity: 1.25, tempC: 520, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      { name: 'Kepler-90 i', kind: 'arido', orbit: 0.107, massE: 1.6, gravity: 1.2, tempC: 430, atm: 'tenue', pressure: 0.1, water: 0, magnetic: 1, radiation: 2 },
      gas('Kepler-90 d', 0.32, 8, 200, { moons: 1 }),
      gas('Kepler-90 e', 0.42, 7, 150, { moons: 1 }),
      gas('Kepler-90 f', 0.48, 9, 120, { moons: 2 }),
      gas('Kepler-90 g', 0.71, 15, 50, { moons: 4 }),
      gas('Kepler-90 h', 1.01, 200, 20, { moons: 12, rings: true }),
    ],
  },
  {
    name: 'TOI-700', l: 277.3, ly: 101, cls: 'M', L: 0.023,
    note: 'Descoberto pelo satélite TESS: TOI-700 d e e são planetas do tamanho da Terra na zona habitável.',
    planets: [
      { name: 'TOI-700 b', kind: 'arido', orbit: 0.068, massE: 1.1, gravity: 1, tempC: 140, atm: 'nenhuma', pressure: 0, water: 0, magnetic: 1, radiation: 2 },
      gas('TOI-700 c', 0.093, 7.5, 90, { moons: 0 }),
      { name: 'TOI-700 e', kind: 'deserto', orbit: 0.134, massE: 0.8, gravity: 0.92, tempC: 15, atm: 'co2', pressure: 1.2, water: 0.08, magnetic: 1, radiation: 2 },
      { name: 'TOI-700 d', kind: 'gelado', orbit: 0.163, massE: 1.6, gravity: 1.15, tempC: -28, atm: 'co2', pressure: 1.5, water: 0.2, magnetic: 1, radiation: 2 },
    ],
  },
];

/** Distância comprimida no mapa (unidades) para uma distância real em anos-luz. */
export function mapDistance(ly: number): number {
  return 25 + 55 * Math.log2(1 + ly / 4);
}

export const REAL_RADIUS = 240;
