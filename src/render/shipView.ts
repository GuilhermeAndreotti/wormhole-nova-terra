import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { floorTextures, wallTextures, hullTextures, hazardTexture, horizonTexture, nebulaTexture, soilTexture, liquidTexture, stationTextures, robeTexture, signTexture, ringTexture, GroundKind } from './textures';
import { planetCanvas } from './planetTex';
import { Layout, SurfaceMap, genLayout, blobMask, DIVE_LIMIT, SWIM_H } from './terrain';

/** Qualidade alta (sombras + bloom) em telas com mouse; celulares ficam no modo leve. */
const HQ = typeof matchMedia === 'function' ? !matchMedia('(pointer: coarse)').matches : true;

/**
 * Interior 3D da Aurora: o astronauta anda pela nave e interage com estações
 * físicas (console de navegação, máquinas de upgrade, eclusa, casco externo…).
 *
 * O mapa é uma grade de tiles de 1 m. Cada caractere:
 *   '#' parede/vazio · 'W' janela · '.' piso · letras/dígitos = estações (sólidas)
 */

export type StationId =
  | 'nav' | 'sensor' | 'comms' | 'feixe' | 'scanner' | 'sondas' | 'crio' | 'locker' | 'airlock'
  | 'estabilizador' | 'amortecedor' | 'tanque' | 'terminal'
  | 'hatch' | 'blindagem' | 'coletor' | 'telescopio' | 'repair'
  | 'lander' | 'liftoff' | 'ore' | 'oreRich' | 'workbench' | 'ruin'
  | 'crate' | 'crateRich' | 'logterm' | 'trader' | 'cave' | 'portal' | 'caveExit' | 'vine';

export type Challenge = 'none' | 'river' | 'mountain' | 'ice' | 'geysers' | 'meteors' | 'storm' | 'spores';
/** Flora e relevo da superfície. */
export type Biome = 'floresta' | 'fungos' | 'gelo' | 'obsidiana' | 'enxofre' | 'mesas' | 'cristais';
/** Espécie nativa de cada tipo de mundo. */
export type AlienSpecies = 'aranha' | 'serpente' | 'medusa' | 'golem' | 'salamandra' | 'drone' | 'sentinela';
/** Tipo de estação (quando o destino é uma estação, não um planeta). */
export type StationKind = 'abandonada' | 'posto' | 'farol';
export type Liquid = 'lava' | 'acid' | 'water';

export type AreaId = 'in' | 'out' | 'surf';

/** Dados do planeta onde o módulo de pouso desce. */
export interface SurfaceInfo {
  name: string;
  seed: number;
  ground: string; // cor clara do solo
  ground2: string; // cor escura do solo
  sky: string | null; // cor do céu (null = sem atmosfera)
  gravity: number;
  hot: boolean; // mundo de lava: rachaduras incandescentes
  deposits: number;
  challenge: Challenge;
  challengeName: string;
  liquid?: Liquid; // rios e gêiseres
  aliens: number; // raramente > 0: criaturas hostis patrulhando
  species?: AlienSpecies;
  biome?: Biome;
  /** Formato do mapa (ausente = aberto). */
  layout?: Layout;
  /** Nível do módulo de mergulho (define a profundidade alcançável). */
  dive?: number;
  /** Dentro da caverna: andar atual e se há outro abaixo. */
  depth?: number;
  deeper?: boolean;
  /** Destino é uma estação espacial: corredores em vez de terreno. */
  station?: StationKind;
  /** Pousando numa lua: o planeta-mãe aparece gigante no céu. */
  parentPlanet?: DistantPlanet;
  /** Segredo de Io: 'io' tem a fenda; 'cave' é a caverna do portal. */
  secret?: 'io' | 'cave';
  ruins: boolean; // raro: ruínas alienígenas na área de pouso
  /** Sistema de buraco negro: anos na Terra por minuto na superfície. */
  dilation?: number;
  tempC: number;
  /** Desgaste térmico do traje por segundo (0 = confortável). */
  thermal: number;
  /** 0 = dia claro, 1 = noite eterna (planetas muito distantes da estrela). */
  dark: number;
}

/** Alcance e meio-ângulo da visão dos alienígenas. */
const ALIEN_SIGHT = 7;
const ALIEN_FOV = 0.85;

/** Cada espécie enxerga, anda e ataca de um jeito. */
const ALIEN_SPEC: Record<AlienSpecies, { name: string; sight: number; fov: number; speed: number; dmg: number }> = {
  aranha: { name: 'Uma aranha-de-rocha', sight: ALIEN_SIGHT, fov: ALIEN_FOV, speed: 1, dmg: 20 },
  serpente: { name: 'Uma serpente das marés', sight: 8.5, fov: 0.55, speed: 1.2, dmg: 16 },
  medusa: { name: 'Uma medusa tóxica', sight: 5.5, fov: 1.5, speed: 0.75, dmg: 24 },
  golem: { name: 'Um golem de gelo', sight: 6, fov: 0.8, speed: 0.7, dmg: 32 },
  salamandra: { name: 'Uma salamandra de magma', sight: 6.5, fov: 1.0, speed: 1.1, dmg: 22 },
  drone: { name: 'Um drone de segurança', sight: 6.5, fov: 0.7, speed: 0.95, dmg: 18 },
  sentinela: { name: 'Uma sentinela de cristal', sight: 7.5, fov: 1.1, speed: 0.8, dmg: 26 },
};
const ALIEN_WALK = new Set(['.', '_', 'g', 's']);

interface Alien {
  kind: AlienSpecies;
  spec: (typeof ALIEN_SPEC)[AlienSpecies];
  g: THREE.Group;
  legs: THREE.Object3D[];
  pos: THREE.Vector3;
  y: number;
  heading: number;
  state: 'patrol' | 'suspect' | 'chase' | 'search';
  home: THREE.Vector3;
  wps: THREE.Vector3[];
  wp: number;
  sus: number; // desconfiança 0–1
  lost: number;
  lastSeen: THREE.Vector3;
  cd: number;
  wait: number;
  phase: number;
  cone: THREE.Group;
  coneMat: THREE.MeshBasicMaterial;
  mark: THREE.Mesh;
  markMat: THREE.MeshStandardMaterial;
  /** Caminho em tiles até o alvo atual (sem o tile onde está). */
  path: [number, number][];
  pathKey: number;
  pathT: number;
  /** Tempo sem progresso real (detecta quando ficou preso). */
  stuckT: number;
}

/** Dano ao traje por segundo dentro de cada líquido. */
const LIQUID_DRAIN: Record<Liquid, number> = { lava: 48, acid: 26, water: 7 };

const INTERIOR = [
  '#######WWWWWWWWW#######', // 0  ponte
  '#####WW....N....WW#####', // 1
  '####W.............W####', // 2
  '####W.S.........C.W####', // 3
  '####W.............W####', // 4
  '#####W....F......W#####', // 5
  '#######.........#######', // 6
  '##########...##########', // 7  corredor
  '##########...##########', // 8
  '##W....MM#...#......W##', // 9  laboratório (M = bancada de construção) | criogenia
  '##W.1....#...#...K..W##', // 10
  '##W.................W##', // 11
  '##W.2....#...#......W##', // 12
  '##W......#...#......W##', // 13
  '##########...##########', // 14
  '##########...##L#E#####', // 15 eclusa: L = armário, E = porta para o casco (de frente)
  '##########...#.....PP##', // 16 P = módulo de pouso (2×2)
  '##########.........PP##', // 17
  '##########...#.......##', // 18
  '##########...#.......##', // 19
  '##########...##########', // 20
  '#######.........#######', // 21 engenharia
  '#####.............#####', // 20
  '####..3.........4..####', // 21
  '####.....RRRRR.....####', // 22
  '####.....RRRRR.....####', // 23
  '####..T............####', // 24
  '#####.............#####', // 25
  '#######.........#######', // 26
  '#######################', // 27
];

const EXTERIOR = [
  '#####...#####', // 0 proa
  '####.....####', // 1
  '###...Y...###', // 2
  '###.......###', // 3
  '##.........##', // 4
  '##.B.....Z.##', // 5
  '##.........##', // 6
  '.............', // 7 asas
  '.............', // 8
  '.............', // 9
  '##....H....##', // 10
  '##.........##', // 11
  '##..X......##', // 12
  '##.........##', // 13
  '###.......###', // 14
  '###.......###', // 15
];

const CHAR_STATION: Record<AreaId, Record<string, StationId>> = {
  in: {
    N: 'nav', S: 'sensor', C: 'comms', F: 'feixe', '1': 'scanner', '2': 'sondas', K: 'crio', L: 'locker',
    E: 'airlock', P: 'lander', M: 'workbench', '3': 'estabilizador', '4': 'amortecedor', R: 'tanque', T: 'terminal',
  },
  out: { H: 'hatch', B: 'blindagem', X: 'coletor', Y: 'telescopio', Z: 'repair' },
  surf: { P: 'liftoff', O: 'ore', Q: 'oreRich', U: 'ruin', C: 'crate', X: 'crateRich', L: 'logterm', T: 'trader', V: 'cave', G: 'portal', E: 'caveExit', Y: 'vine' },
};

/** Estações que instalam upgrades → quantos níveis cada uma tem. */
export const STATION_UPGRADE: Partial<Record<StationId, string>> = {
  feixe: 'feixe', scanner: 'scanner', sondas: 'sondas', crio: 'crio', estabilizador: 'estabilizador',
  amortecedor: 'amortecedor', tanque: 'tanque', blindagem: 'blindagem', coletor: 'coletor', telescopio: 'telescopio',
  workbench: 'robo',
};

interface Area {
  id: AreaId;
  grid: string[];
  W: number;
  H: number;
  ox: number;
  oz: number;
  group: THREE.Group;
  h?: number[][]; // altura de cada tile (relevo da superfície)
  /** Segunda camada: plataformas no alto das árvores. */
  g2?: string[];
  h2?: number[][];
  trees?: SurfaceMap['trees'];
}

interface StationObj {
  id: StationId;
  n: number; // índice (para estações repetidas, como depósitos de minério)
  baseY: number; // altura do chão sob a estação
  area: AreaId;
  tiles: [number, number][]; // [c, r]
  center: THREE.Vector3;
  label: HTMLElement;
  pips: THREE.Mesh[];
  marker: THREE.Mesh;
  root: THREE.Group;
  /** Cipó: altura da plataforma e onde o astronauta pisa ao chegar. */
  top?: number;
  dest?: [number, number];
}

export interface StationLabel {
  name: string;
  icon: string;
}

export interface ShipHooks {
  /** Jogador apertou "usar" perto de uma estação. */
  use(id: StationId, n: number): void;
  /** Texto curto exibido no prompt de interação. */
  describe(id: StationId, n: number): { name: string; icon: string; sub: string; ok: boolean };
  /** Movimento bloqueado (modal aberto, salto em andamento…). */
  blocked(): boolean;
  /** O traje rompeu na superfície: resgate de emergência. */
  breach(): void;
  notify(msg: string, tone: 'bad' | 'info'): void;
}

export interface ShipSync {
  levels: Record<string, number>;
  maxLevels: Record<string, number>;
  ready: Set<StationId>;
  hullDamaged: boolean;
  starColor: string | null;
  /** O sistema orbita um buraco negro giratório (em vez de uma estrela). */
  blackHole: boolean;
  /** Nome que o jogador deu ao robô minerador. */
  robotName: string;
  /** Pintura laranja e branca (nome secreto). */
  robotSkin: 'padrao' | 'laranja';
  /** Segredo de Io: traje Type-Nokio (escuro, com costuras de essência). */
  nokio?: boolean;
  /** Avarias ativas: estação onde consertar e texto do alarme. */
  faults: { station: StationId; text: string }[];
  /** Identifica o sistema atual (para reconstruir os planetas ao longe). */
  systemKey: string;
  /** Planetas do sistema atual, vistos ao longe do lado de fora da nave. */
  planets: DistantPlanet[];
  /** Cor da anomalia do sistema (aparece no céu), se houver. */
  anomalyColor?: string | null;
}

export interface DistantPlanet {
  kind: string;
  seed: number;
  c1: string;
  c2: string;
  size: number;
  gas: boolean;
  rings: boolean;
}

const OUT_X = 600;
const SURF_X = -600;
const SURF_SIZE = 34;
/** Meio degrau: diferença máxima de altura que dá pra subir andando é ~1 STEP. */
const STEP = 0.55;
/** Tiles onde se pode pisar (alguns perigosos). */
const WALK = new Set(['.', '_', '~', 's', 'v', 'g', 'k', 'z', 'a']);
/** Tiles da segunda camada onde se pisa (plataforma e galho). */
const DECK = new Set(['.', 'b']);
const ZONES: [string, (c: number, r: number) => boolean][] = [
  ['Ponte de comando', (_c, r) => r <= 6],
  ['Laboratório', (c, r) => r >= 9 && r <= 13 && c < 10],
  ['Criogenia', (c, r) => r >= 9 && r <= 13 && c > 12],
  ['Eclusa de ar', (c, r) => r >= 15 && r <= 19 && c > 13],
  ['Engenharia', (_c, r) => r >= 21],
  ['Corredor central', () => true],
];

const mat = (color: number, opts: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.2, ...opts });
/**
 * Mapeia a textura pela posição no mundo (e não por tile): o chão vira uma superfície contínua,
 * sem o desenho se repetir a cada quadradinho.
 */
function worldUV<T extends THREE.MeshStandardMaterial>(m: T, scale: number): T {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      vec4 wuvP = vec4(position, 1.0);
      vec3 wuvN = normal;
      #ifdef USE_INSTANCING
        wuvP = instanceMatrix * wuvP;
        wuvN = mat3(instanceMatrix) * wuvN;
      #endif
      wuvP = modelMatrix * wuvP;
      wuvN = normalize(mat3(modelMatrix) * wuvN);
      vec2 wuv = (abs(wuvN.y) > 0.5 ? wuvP.xz : vec2(abs(wuvN.x) > 0.5 ? wuvP.z : wuvP.x, wuvP.y)) * ${scale.toFixed(4)};
      #ifdef USE_MAP
        vMapUv = (mapTransform * vec3(wuv, 1.0)).xy;
      #endif
      #ifdef USE_EMISSIVEMAP
        vEmissiveMapUv = (emissiveMapTransform * vec3(wuv, 1.0)).xy;
      #endif
      #ifdef USE_BUMPMAP
        vBumpMapUv = (bumpMapTransform * vec3(wuv, 1.0)).xy;
      #endif`);
  };
  m.customProgramCacheKey = () => `wuv${scale}`;
  return m;
}

/** Solo que combina com o bioma. */
function soilOf(info: SurfaceInfo): GroundKind {
  if (info.layout === 'oceano') return 'areia';
  switch (info.biome) {
    case 'floresta': return 'grama';
    case 'fungos': return 'musgo';
    case 'gelo': return 'gelo';
    case 'obsidiana': return 'basalto';
    case 'mesas': return 'areia';
    case 'enxofre':
    case 'cristais': return 'rocha';
    default: return 'regolito';
  }
}

const glow = (color: number, intensity = 1.6) =>
  new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: intensity });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 20): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.2, 'rgba(255,255,255,.75)');
  grd.addColorStop(0.5, 'rgba(255,255,255,.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let portalTex: THREE.CanvasTexture | null = null;
/** Espiral do portal: braços de luz girando em volta de um centro branco. */
function portalTexture(): THREE.CanvasTexture {
  if (portalTex) return portalTex;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const bg = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  bg.addColorStop(0, 'rgba(255,255,255,1)');
  bg.addColorStop(0.18, 'rgba(170,230,255,0.95)');
  bg.addColorStop(0.55, 'rgba(120,70,255,0.75)');
  bg.addColorStop(1, 'rgba(20,0,60,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'lighter';
  for (let arm = 0; arm < 5; arm++) {
    for (let i = 0; i < 140; i++) {
      const f = i / 140;
      const a = arm * (Math.PI * 2 / 5) + f * 5.2;
      const r = 8 + f * (S / 2 - 12);
      ctx.fillStyle = `rgba(${arm % 2 ? '140,255,240' : '210,170,255'},${0.35 * (1 - f)})`;
      ctx.beginPath();
      ctx.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 2 + f * 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  portalTex = new THREE.CanvasTexture(cv);
  portalTex.colorSpace = THREE.SRGBColorSpace;
  return portalTex;
}

function instanced(geo: THREE.BufferGeometry, m: THREE.Material, pts: [number, number, number][]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, m, Math.max(1, pts.length));
  mesh.count = pts.length;
  const o = new THREE.Object3D();
  pts.forEach((p, i) => {
    o.position.set(p[0], p[1], p[2]);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// ===================== Astronauta =====================

class Astronaut {
  root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private helmet: THREE.Mesh;
  private visor: THREE.Mesh;
  private pack: THREE.Mesh;
  private hair: THREE.Mesh;
  private limbs: THREE.Mesh[] = [];
  private suitMat = mat(0xe9edf5, { roughness: 0.55 });
  private suitTrim = mat(0xf0a640, { roughness: 0.5 });
  private nokioOn = false;
  private uniMat = mat(0x24345f, { roughness: 0.75 });
  private phase = 0;
  private suitParts: THREE.Object3D[] = [];
  private uniParts: THREE.Object3D[] = [];
  private blob!: THREE.Mesh;

  constructor() {
    const skin = mat(0xc99a78, { roughness: 0.8 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.34, 6, 14), this.uniMat);
    torso.position.y = 1.05;
    this.limbs.push(torso);
    const belt = cyl(0.205, 0.205, 0.06, glow(0x5af0ff, 1.2), 0, 0.86, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 14), skin);
    head.position.y = 1.54;
    this.hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(0x2b1d14));
    this.hair.position.set(0, 1.56, -0.01);
    this.hair.rotation.x = -0.25;
    this.helmet = new THREE.Mesh(new THREE.SphereGeometry(0.23, 22, 16),
      new THREE.MeshStandardMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.4 }));
    this.helmet.position.y = 1.55;
    this.visor = new THREE.Mesh(new THREE.SphereGeometry(0.235, 22, 16, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.28, Math.PI * 0.32),
      mat(0xffc26a, { metalness: 0.9, roughness: 0.15, emissive: 0x442200, emissiveIntensity: 0.4 }));
    this.visor.position.y = 1.55;
    this.pack = box(0.34, 0.44, 0.17, this.suitMat, 0, 1.1, -0.24);
    const packLight = box(0.08, 0.08, 0.02, glow(0x4dffb0, 2), 0.09, 1.22, -0.33);
    this.pack.add(packLight);
    packLight.position.set(0.09, 0.12, -0.09);

    const limb = (len: number, r: number) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), this.uniMat);
      m.position.y = -len / 2 - r * 0.5;
      this.limbs.push(m);
      return m;
    };
    this.legL.position.set(-0.1, 0.74, 0);
    this.legR.position.set(0.1, 0.74, 0);
    this.legL.add(limb(0.48, 0.085));
    this.legR.add(limb(0.48, 0.085));
    this.armL.position.set(-0.29, 1.3, 0);
    this.armR.position.set(0.29, 1.3, 0);
    this.armL.add(limb(0.4, 0.065));
    this.armR.add(limb(0.4, 0.065));
    const boots = mat(0x1a1f2e);
    for (const leg of [this.legL, this.legR]) leg.add(box(0.16, 0.1, 0.24, boots, 0, -0.68, 0.04));
    // detalhes do traje (só aparecem com o traje vestido)
    const trim = this.suitTrim;
    const padMat = mat(0xb9c2d4, { roughness: 0.6, flatShading: true });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 6, 14), mat(0x8a94aa, { metalness: 0.7, roughness: 0.3 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.36;
    const chest = box(0.2, 0.12, 0.06, mat(0x2a3044, { roughness: 0.4 }), 0, 1.12, 0.19);
    chest.add(box(0.04, 0.03, 0.01, glow(0x4dffb0, 1.6), -0.05, 0.02, 0.035), box(0.04, 0.03, 0.01, glow(0xffc14d, 1.6), 0.03, 0.02, 0.035));
    const stripe = cyl(0.207, 0.207, 0.04, trim, 0, 1.24, 0, 14);
    this.suitParts.push(ring, chest, stripe);
    for (const arm of [this.armL, this.armR]) {
      const pad = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), padMat);
      pad.scale.set(1, 0.7, 1);
      const glove = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), mat(0x3a4256, { flatShading: true }));
      glove.position.y = -0.56;
      const band = cyl(0.07, 0.07, 0.04, trim, 0, -0.3, 0, 10);
      arm.add(pad, glove, band);
      this.suitParts.push(pad, glove, band);
    }
    for (const leg of [this.legL, this.legR]) {
      const knee = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), padMat);
      knee.position.set(0, -0.32, 0.06);
      knee.scale.set(1, 0.8, 0.7);
      leg.add(knee);
      this.suitParts.push(knee);
    }
    // uniforme: gola e insígnia
    const collar = cyl(0.13, 0.15, 0.06, mat(0x18223f), 0, 1.38, 0, 12);
    const badge = box(0.06, 0.06, 0.02, mat(0xffc14d, { metalness: 0.8, roughness: 0.3, emissive: 0x332200, emissiveIntensity: 0.4 }), 0.09, 1.2, 0.19);
    this.uniParts.push(collar, badge);

    this.body.add(torso, belt, head, this.hair, this.helmet, this.visor, this.pack, this.legL, this.legR, this.armL, this.armR, ring, chest, stripe, collar, badge);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    this.blob = shadow;
    this.root.add(this.body, shadow);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
    this.setSuit(false);
  }

  /** Traje Type-Nokio: escuro, com costuras roxas brilhando. */
  setNokio(on: boolean): void {
    if (on === this.nokioOn) return;
    this.nokioOn = on;
    this.suitMat.color.setHex(on ? 0x2a2440 : 0xe9edf5);
    this.suitMat.emissive.setHex(on ? 0x1a0a3a : 0x000000);
    this.suitTrim.color.setHex(on ? 0xb58bff : 0xf0a640);
    this.suitTrim.emissive.setHex(on ? 0x8a5aff : 0x000000);
    this.suitTrim.emissiveIntensity = on ? 1.6 : 1;
  }

  setSuit(on: boolean): void {
    for (const l of this.limbs) l.material = on ? this.suitMat : this.uniMat;
    this.helmet.visible = on;
    this.visor.visible = on;
    this.pack.visible = on;
    this.hair.visible = !on;
    for (const o of this.suitParts) o.visible = on;
    for (const o of this.uniParts) o.visible = !on;
  }

  /** Sombra real (sol direcional) em vez da sombra redonda falsa. */
  setRealShadow(on: boolean): void {
    this.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = on; });
    this.blob.visible = !on;
  }

  animate(dt: number, speed: number, working: boolean, floating: boolean): void {
    this.phase += dt * (working ? 9 : 2 + speed * 3.2);
    const s = Math.sin(this.phase);
    if (working) {
      this.legL.rotation.x = -0.25;
      this.legR.rotation.x = 0.1;
      this.armL.rotation.x = -1.25 + Math.sin(this.phase) * 0.18;
      this.armR.rotation.x = -1.15 + Math.cos(this.phase * 1.3) * 0.22;
      this.body.position.y = -0.04;
      return;
    }
    const amp = Math.min(1, speed / 3) * (floating ? 0.45 : 0.75);
    this.legL.rotation.x = s * amp;
    this.legR.rotation.x = -s * amp;
    this.armL.rotation.x = -s * amp * 0.8;
    this.armR.rotation.x = s * amp * 0.8;
    this.body.position.y = speed > 0.1 ? Math.abs(Math.cos(this.phase)) * 0.05 : Math.sin(this.phase * 0.5) * 0.008;
  }
}

// ===================== Nave =====================

export class ShipView {
  readonly el: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  area: AreaId = 'in';
  suit = false;

  private hooks: ShipHooks;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
  private areas: { in: Area; out: Area; surf?: Area };
  private labelsMap: Record<StationId, StationLabel>;
  surface: SurfaceInfo | null = null;
  private minedOres = new Set<number>();
  private ruinDone = false;
  /** Andares acima do atual (para subir de volta) e o que já foi feito em cada um. */
  private above: { info: SurfaceInfo; pos: THREE.Vector3 }[] = [];
  private floors = new Map<string, { mined: Set<number>; ruin: boolean }>();
  /** Altura do piso onde o astronauta está (distingue o chão das copas). */
  private level = 0;
  private climbing: { from: number; to: number; x: number; z: number } | null = null;
  private deckMats: THREE.Material[] = [];
  private npcs: { head: THREE.Group; arms: THREE.Group[]; body: THREE.Group; phase: number; look: boolean }[] = [];
  private submerged = false;
  private seaMesh: THREE.Mesh | null = null;
  private bubbles: THREE.Points | null = null;
  private surfaceLook: { bg: THREE.Color; near: number; far: number } | null = null;
  private diveWarned = -9;
  private faultFx = new Map<StationObj, { light: THREE.PointLight; sparks: THREE.Mesh[]; flare: THREE.Sprite }>();
  private alarmEl!: HTMLElement;
  private geysers: { c: number; r: number; x: number; z: number; phase: number; col: THREE.Mesh; vent: THREE.MeshStandardMaterial; glowI: number }[] = [];
  /** Poucas luzes compartilhadas pelos gêiseres em erupção (uma luz por gêiser pesava demais). */
  private geyserLights: THREE.PointLight[] = [];
  private liquidMat: THREE.MeshStandardMaterial | null = null;
  private aliens: Alien[] = [];
  private suitHP = 100;
  private invuln = 0;
  private falling = 0;
  private breaching = false;
  private lastSafe = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private playerY = 0;
  private o2El!: HTMLElement;
  private hurtEl!: HTMLElement;
  private stations: StationObj[] = [];
  private player = new Astronaut();
  private pos = new THREE.Vector3();
  private heading = 0;
  private yaw = 0;
  private pitch = 0.95;
  private dist = 9;
  private camPos = new THREE.Vector3();
  private keys = new Set<string>();
  private joy = { x: 0, y: 0 };
  private nearest: StationObj | null = null;
  private active = false;
  private work: { t: number; dur: number; label: string; done: () => void; st: StationObj | null } | null = null;
  private fading = false;
  private time = 0;

  private stars!: THREE.Points;
  private sun!: THREE.Sprite;
  private hole!: THREE.Group;
  private headlamp!: THREE.SpotLight;
  private thermalWarned = 0;
  private holeDisk!: THREE.Mesh;
  private sunLight!: THREE.DirectionalLight;
  private surfSun: THREE.DirectionalLight | null = null;
  private reactorRings: THREE.Mesh[] = [];
  private screens: THREE.MeshStandardMaterial[] = [];
  private blinkers: { m: THREE.MeshStandardMaterial; off: number }[] = [];
  private armorPlates: THREE.Mesh[] = [];
  private dish!: THREE.Group;
  private robot!: THREE.Group;
  private robotParts: THREE.Object3D[][] = [];
  private robotBodyMat!: THREE.MeshStandardMaterial;
  private robotHeadMat!: THREE.MeshStandardMaterial;
  private robotFree = false;
  private robotPath: [number, number][] = [];
  private robotWait = 2;
  private robotHeading = 0;
  private robotLabel!: HTMLElement;
  private robotSkin = '';
  private scope!: THREE.Mesh;
  private damage!: THREE.Group;
  private sparkLight!: THREE.PointLight;
  private workLight = new THREE.PointLight(0xffb060, 0, 4);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private nebula!: THREE.Mesh;
  private bigStars!: THREE.Points;
  private planets = new THREE.Group();
  // desafios novos da superfície
  private hazardField: [number, number] | null = null;
  private meteors: { ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; rock: THREE.Mesh; x: number; z: number; t: number; sx: number; sz: number }[] = [];
  private meteorCd = 1;
  private impactLight: THREE.PointLight | null = null;
  private pods: { x: number; z: number; g: THREE.Group; mat: THREE.MeshStandardMaterial; state: 'idle' | 'swell' | 'gone'; t: number; cloud: THREE.Sprite }[] = [];
  private dust: THREE.Points | null = null;
  private stormT = 0;
  private stormWarned = false;
  private stormDir = new THREE.Vector2(1, 0);
  private baseFog: { near: number; far: number } | null = null;
  private flickers: { l: THREE.PointLight; base: number }[] = [];
  private radWarned = 0;
  private skyGiant: THREE.Group | null = null;
  private giantDir = new THREE.Vector3();
  private planetKey = '';
  private sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();

  // DOM
  private labelsEl: HTMLElement;
  private promptEl: HTMLElement;
  private zoneEl: HTMLElement;
  private workEl: HTMLElement;
  private fadeEl: HTMLElement;
  private useBtn: HTMLButtonElement;
  private suitEl: HTMLElement;

  constructor(host: HTMLElement, hooks: ShipHooks, labels: Record<StationId, StationLabel>) {
    this.hooks = hooks;
    this.el = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ship-canvas';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(Math.min(HQ ? 2 : 1.5, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = HQ;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0x02030a);
    // reflexos suaves nos metais (mapa de ambiente gerado uma vez)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();
    if (HQ) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.9);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    const div = (cls: string, html = '') => {
      const d = document.createElement('div');
      d.className = cls;
      d.innerHTML = html;
      return d;
    };
    this.labelsEl = div('ship-labels');
    this.robotLabel = div('st-label robot-label');
    this.robotLabel.style.display = 'none';
    this.labelsEl.appendChild(this.robotLabel);
    this.zoneEl = div('ship-zone');
    this.suitEl = div('ship-suit');
    this.alarmEl = div('ship-alarm');
    this.promptEl = div('ship-prompt');
    this.workEl = div('ship-work', '<div class="sw-label"></div><div class="sw-bar"><span></span></div>');
    this.fadeEl = div('ship-fade');
    this.o2El = div('ship-o2', '<span>Traje</span><div class="o2-bar"><i></i></div><b>100%</b>');
    this.hurtEl = div('ship-hurt');
    this.useBtn = document.createElement('button');
    this.useBtn.className = 'ship-use';
    this.useBtn.textContent = 'USAR';
    this.useBtn.addEventListener('click', () => this.interact());
    const help = div('ship-help', '<b>WASD</b> / setas andar · <b>E</b> usar · arraste para girar a câmera · roda para zoom');
    const joy = this.buildJoystick();
    host.append(this.canvas, this.hurtEl, this.o2El, this.labelsEl, this.zoneEl, this.suitEl, this.alarmEl, this.promptEl, this.workEl, this.fadeEl, this.useBtn, joy, help);

    this.labelsMap = labels;
    this.areas = {
      in: this.buildArea('in', INTERIOR, 0, 0),
      out: this.buildArea('out', EXTERIOR, OUT_X, 0),
    };
    this.buildInteriorDetails();
    this.buildExteriorDetails();
    this.buildSky();
    this.scene.add(this.player.root, this.workLight);
    // lanterna do capacete (planetas escuros)
    this.headlamp = new THREE.SpotLight(0xfff2d8, 30, 14, 0.55, 0.45, 1.2);
    this.headlamp.position.set(0, 1.6, 0.2);
    this.headlamp.target.position.set(0, 0, 4);
    this.headlamp.visible = false;
    this.player.root.add(this.headlamp, this.headlamp.target);
    this.reset();
    this.bindInput();
  }

  // ---------- construção ----------

  private tileCenter(a: Area, c: number, r: number): [number, number] {
    return [a.ox + c - a.W / 2 + 0.5, a.oz + r - a.H / 2 + 0.5];
  }

  private get cur(): Area {
    return this.areas[this.area]!;
  }

  private walkable(a: Area, c: number, r: number): boolean {
    const ch = a.grid[r]?.[c];
    return ch !== undefined && WALK.has(ch);
  }

  /** Dá pra passar do ponto (x0,z0) para (x1,z1) sem subir/descer um penhasco? */
  private stepOk(a: Area, x0: number, z0: number, x1: number, z1: number): boolean {
    if (!a.h) return true;
    const [c0, r0] = this.tileOf(a, x0, z0);
    const [c1, r1] = this.tileOf(a, x1, z1);
    if (c0 === c1 && r0 === r1) return true;
    const h0 = this.hAt(a, c0, r0);
    const h1 = this.hAt(a, c1, r1);
    if (Math.abs(h1 - h0) > STEP * 1.2) return false;
    // atravessando na diagonal: os dois tiles laterais também precisam ser compatíveis
    if (c0 !== c1 && r0 !== r1) {
      for (const [c, r] of [[c1, r0], [c0, r1]]) {
        if (Math.abs(this.hAt(a, c, r) - h0) > STEP * 1.2 && Math.abs(this.hAt(a, c, r) - h1) > STEP * 1.2) return false;
      }
    }
    return true;
  }

  private hAt(a: Area, c: number, r: number): number {
    return a.h?.[r]?.[c] ?? 0;
  }

  private tileOf(a: Area, x: number, z: number): [number, number] {
    return [Math.floor(x - a.ox + a.W / 2), Math.floor(z - a.oz + a.H / 2)];
  }

  private buildArea(id: AreaId, grid: string[], ox: number, oz: number, h?: number[][], extra?: Partial<SurfaceMap>): Area {
    const W = grid[0].length;
    const H = grid.length;
    const group = new THREE.Group();
    const a: Area = { id, grid, W, H, ox, oz, group, h, g2: extra?.grid2, h2: extra?.heights2, trees: extra?.trees };
    this.scene.add(group);
    const isFloor = (c: number, r: number) => {
      const ch = grid[r]?.[c];
      return ch !== undefined && ch !== '#' && ch !== 'W' && !(id === 'in' && ch === 'E');
    };

    const floor: [number, number, number][] = [];
    const walls: [number, number, number][] = [];
    const caps: [number, number, number][] = [];
    const winLow: [number, number, number][] = [];
    const glass: [number, number, number][] = [];
    const stTiles = new Map<string, { sid: StationId; tiles: [number, number][]; deck?: boolean }>();

    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const ch = grid[r][c];
        const [x, z] = this.tileCenter(a, c, r);
        const st = CHAR_STATION[id][ch];
        if (st) {
          // depósitos de minério são estações individuais; as demais juntam seus tiles
          const key = st === 'ore' || st === 'oreRich' || st === 'vine' ? `${st}:${c},${r}` : st;
          if (!stTiles.has(key)) stTiles.set(key, { sid: st, tiles: [] });
          stTiles.get(key)!.tiles.push([c, r]);
        }
        const up = a.g2 && a.g2[r][c] !== 'Y' ? CHAR_STATION[id][a.g2[r][c]] : undefined;
        if (up) stTiles.set(`2:${c},${r}`, { sid: up, tiles: [[c, r]], deck: true });
        if (isFloor(c, r)) floor.push([x, 0, z]);
        if (id !== 'in') continue;
        let nearFloor = false;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (isFloor(c + dc, r + dr)) nearFloor = true;
        if (!nearFloor) continue;
        if (ch === '#') {
          walls.push([x, 1.1, z]);
          caps.push([x, 2.22, z]);
        } else if (ch === 'W') {
          winLow.push([x, 0.4, z]);
          glass.push([x, 1.5, z]);
          caps.push([x, 2.22, z]);
        }
      }
    }

    if (id === 'in') {
      const ft = floorTextures();
      const floorMat = mat(0xffffff, { map: ft.map, roughnessMap: ft.rough, roughness: 1, metalness: 0.25 });
      group.add(instanced(new THREE.BoxGeometry(1, 0.1, 1), floorMat, floor.map(([x, , z]) => [x, -0.05, z])));
      const wt = wallTextures();
      const wallMat = mat(0xffffff, { map: wt.map, roughnessMap: wt.rough, roughness: 1, metalness: 0.2 });
      group.add(instanced(new THREE.BoxGeometry(1, 2.2, 1), wallMat, walls));
      group.add(instanced(new THREE.BoxGeometry(1, 0.8, 1), wallMat, winLow));
      group.add(instanced(new THREE.BoxGeometry(1.0, 0.06, 1.0), mat(0x222a42, { emissive: 0x0a1230, emissiveIntensity: 0.4, roughness: 0.6, metalness: 0.4 }), caps));
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.6, depthWrite: false });
      group.add(instanced(new THREE.BoxGeometry(0.96, 1.4, 0.96), glassMat, glass));
    } else if (id === 'surf') {
      this.buildGround(a, floor);
    } else {
      const ht = hullTextures();
      const hullMat = mat(0xffffff, { map: ht.map, roughnessMap: ht.rough, roughness: 1, metalness: 0.3 });
      group.add(instanced(new THREE.BoxGeometry(1, 0.3, 1), hullMat, floor.map(([x, , z]) => [x, -0.15, z])));
    }

    // estações
    let n = 0;
    for (const { sid, tiles, deck } of stTiles.values()) {
      let cx = 0;
      let cz = 0;
      for (const [c, r] of tiles) {
        const [x, z] = this.tileCenter(a, c, r);
        cx += x / tiles.length;
        cz += z / tiles.length;
      }
      // vira a frente da estação para o piso vizinho
      let fx = 0;
      let fz = 0;
      for (const [c, r] of tiles) {
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (this.walkable(a, c + dc, r + dr)) {
            fx += dc;
            fz += dr;
          }
        }
      }
      const baseY = deck ? a.h2![tiles[0][1]][tiles[0][0]] : this.hAt(a, tiles[0][0], tiles[0][1]);
      // estações de vários tiles olham num eixo reto
      if (tiles.length > 1 && fx && fz) {
        if (Math.abs(fx) > Math.abs(fz)) fz = 0;
        else fx = 0;
      }
      const root = new THREE.Group();
      root.position.set(cx, baseY, cz);
      root.rotation.y = Math.atan2(fx, fz);
      group.add(root);
      const label = document.createElement('div');
      label.className = 'st-label';
      const l = this.labelsMap[sid];
      const lname = sid === 'cave' && this.surface?.layout ? 'Boca da caverna' : sid === 'logterm' && this.surface?.station === 'farol' ? 'Núcleo do farol' : l.name;
      label.innerHTML = `<span>${l.icon}</span>${lname}`;
      this.labelsEl.appendChild(label);
      const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), glow(0x5af0ff, 2.4));
      marker.position.set(cx, 2.55 + baseY, cz);
      marker.visible = false;
      group.add(marker);
      const st: StationObj = { id: sid, n: n++, baseY, area: id, tiles, center: new THREE.Vector3(cx, 0, cz), label, pips: [], marker, root };
      if (sid === 'vine' && a.g2 && a.trees) {
        // pisa do lado de fora do tronco
        const [c, r] = tiles[0];
        const t = a.trees.reduce((p, q) => (Math.hypot(q.c - c, q.r - r) < Math.hypot(p.c - c, p.r - r) ? q : p));
        st.top = t.h;
        st.dest = this.tileCenter(a, c + Math.sign(c - t.c), r + Math.sign(r - t.r));
      }
      this.stations.push(st);
      this.buildStation(st);
    }
    if (HQ && id !== 'in') {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mm = m.material as THREE.Material;
        if (mm.transparent || (mm as THREE.MeshBasicMaterial).isMeshBasicMaterial || m.userData.noShadow) return;
        m.castShadow = true;
        m.receiveShadow = true;
      });
    }
    return a;
  }

  private addPips(st: StationObj, n: number, y: number, z = 0): void {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const p = box(0.12, 0.05, 0.05, glow(0x5af0ff, 0), (i - (n - 1) / 2) * 0.17, y, z);
      g.add(p);
      st.pips.push(p);
    }
    st.root.add(g);
  }

  private screen(color: number, w: number, h: number): THREE.Mesh {
    const m = glow(color, 1.3);
    this.screens.push(m);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  }

  private blinker(color: number, x: number, y: number, z: number, r = 0.04): THREE.Mesh {
    const m = glow(color, 2);
    this.blinkers.push({ m, off: Math.random() * 10 });
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), m);
    s.position.set(x, y, z);
    return s;
  }

  private buildStation(st: StationObj): void {
    const R = st.root;
    const dark = mat(0x1e263c, { metalness: 0.5, roughness: 0.5 });
    const metal = mat(0x6d7896, { metalness: 0.7, roughness: 0.35 });
    const white = mat(0xd8deea, { metalness: 0.3, roughness: 0.5 });
    const console_ = (color: number, wide = 0.9) => {
      R.add(box(wide, 0.8, 0.6, dark, 0, 0.4, -0.1));
      const top = box(wide, 0.08, 0.7, metal, 0, 0.84, 0);
      top.rotation.x = 0.35;
      R.add(top);
      const scr = this.screen(color, wide * 0.8, 0.5);
      scr.position.set(0, 1.25, -0.25);
      scr.rotation.x = -0.25;
      R.add(box(wide * 0.86, 0.58, 0.05, dark, 0, 1.25, -0.29), scr);
      R.add(this.blinker(0x4dffb0, -wide * 0.35, 0.9, 0.1), this.blinker(0xffc14d, wide * 0.35, 0.9, 0.1));
    };
    switch (st.id) {
      case 'nav': {
        console_(0x5af0ff, 1.6);
        const holo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 8, 40), glow(0xa98bff, 2));
        holo.position.set(0, 1.75, -0.2);
        holo.rotation.x = Math.PI / 2;
        this.reactorRings.push(holo);
        R.add(holo);
        break;
      }
      case 'sensor': console_(0x4dffb0); break;
      case 'comms': console_(0xffc14d); R.add(cyl(0.02, 0.02, 0.6, metal, 0.35, 1.8, -0.3, 6)); break;
      case 'terminal': console_(0x8fb0ff, 1.1); break;
      case 'feixe': {
        R.add(box(0.8, 1.9, 0.6, dark, 0, 0.95, 0));
        for (let i = 0; i < 5; i++) R.add(box(0.7, 0.05, 0.02, glow(0x5af0ff, 0.6), 0, 0.5 + i * 0.28, 0.31));
        this.addPips(st, 1, 2.05);
        break;
      }
      case 'scanner': {
        R.add(cyl(0.45, 0.5, 0.6, dark, 0, 0.3, 0));
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), mat(0x2affc8, { emissive: 0x0a8a6a, emissiveIntensity: 1.1, transparent: true, opacity: 0.8 }));
        lens.position.y = 0.95;
        R.add(lens, cyl(0.38, 0.38, 0.05, metal, 0, 0.62, 0));
        this.addPips(st, 2, 1.55);
        break;
      }
      case 'sondas': {
        R.add(box(0.9, 1.1, 0.8, dark, 0, 0.55, 0));
        R.add(box(0.5, 0.5, 0.05, glow(0xff9a5a, 0.8), 0, 0.6, 0.41));
        R.add(cyl(0.12, 0.12, 0.5, white, 0.25, 1.35, 0, 12));
        R.add(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 12), white).translateX(0.25).translateY(1.71));
        this.addPips(st, 1, 1.25, 0.3);
        break;
      }
      case 'crio': {
        const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.1, 6, 16), new THREE.MeshStandardMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.35, roughness: 0.1, emissive: 0x2a6a9a, emissiveIntensity: 0.5 }));
        pod.rotation.x = Math.PI / 2;
        pod.position.y = 0.65;
        R.add(box(0.9, 0.3, 1.9, dark, 0, 0.15, 0), pod);
        this.addPips(st, 1, 1.35);
        break;
      }
      case 'locker': {
        R.add(box(0.9, 2.0, 0.55, dark, 0, 1.0, -0.15));
        // traje pendurado
        const suit = new THREE.Group();
        suit.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.3, 4, 10), white).translateY(1.2));
        suit.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), new THREE.MeshStandardMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.5 })).translateY(1.62));
        suit.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.45, 4, 8), white).translateX(-0.09).translateY(0.65));
        suit.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.45, 4, 8), white).translateX(0.09).translateY(0.65));
        suit.position.z = 0.05;
        suit.name = 'suit';
        R.add(suit);
        break;
      }
      case 'airlock': {
        const stripe = glow(0xffc14d, 1.2);
        R.add(box(1, 2.2, 0.3, mat(0x3a4050, { metalness: 0.6 }), 0, 1.1, 0));
        R.add(box(0.7, 1.9, 0.08, mat(0x8a93a8, { metalness: 0.7, roughness: 0.3 }), 0, 1.0, 0.18));
        R.add(box(0.06, 1.9, 0.1, stripe, -0.38, 1.0, 0.2), box(0.06, 1.9, 0.1, stripe, 0.38, 1.0, 0.2));
        R.add(this.blinker(0xff5a4a, 0, 2.05, 0.22, 0.06));
        break;
      }
      case 'estabilizador': {
        R.add(cyl(0.5, 0.55, 0.3, dark, 0, 0.15, 0));
        const gyro = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 8, 32), glow(0x5af0ff, 1.4));
        gyro.position.y = 1.0;
        const gyro2 = gyro.clone();
        gyro2.rotation.y = Math.PI / 2;
        this.reactorRings.push(gyro, gyro2);
        R.add(gyro, gyro2, cyl(0.06, 0.06, 1.2, metal, 0, 0.7, 0, 8));
        this.addPips(st, 3, 1.75);
        break;
      }
      case 'amortecedor': {
        R.add(box(0.8, 1.4, 0.8, dark, 0, 0.7, 0));
        for (let i = 0; i < 4; i++) R.add(cyl(0.42, 0.42, 0.06, glow(0xa98bff, 0.8), 0, 0.3 + i * 0.3, 0));
        this.addPips(st, 2, 1.6);
        break;
      }
      case 'tanque': {
        R.rotation.y = 0;
        R.add(cyl(1.1, 1.3, 0.4, dark, 0, 0.2, 0, 28));
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.0, 24), mat(0x7c6bff, { emissive: 0x6a50ff, emissiveIntensity: 1.6, transparent: true, opacity: 0.85 }));
        core.position.y = 1.3;
        R.add(core);
        for (let i = 0; i < 3; i++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.06, 10, 36), metal);
          ring.position.y = 0.7 + i * 0.6;
          ring.rotation.x = Math.PI / 2;
          this.reactorRings.push(ring);
          R.add(ring);
        }
        const l = new THREE.PointLight(0x8a6bff, 6, 9);
        l.position.y = 1.4;
        R.add(l);
        this.addPips(st, 3, 2.6, 0);
        break;
      }
      case 'workbench': {
        // mesa com ferramentas e holograma do projeto
        R.add(box(1.25, 0.08, 0.8, metal, -0.38, 0.86, 0));
        for (const lx of [-0.95, 0.2]) for (const lz of [-0.33, 0.33]) R.add(box(0.06, 0.84, 0.06, dark, lx, 0.42, lz));
        R.add(box(1.15, 0.05, 0.7, dark, -0.38, 0.3, 0));
        R.add(box(0.3, 0.12, 0.2, mat(0xd8a43a), -0.75, 0.96, -0.15), cyl(0.04, 0.04, 0.35, metal, -0.2, 0.95, 0.15, 6).rotateZ(Math.PI / 2));
        const holo = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), new THREE.MeshStandardMaterial({ color: 0x5af0ff, emissive: 0x5af0ff, emissiveIntensity: 1.6, wireframe: true }));
        holo.position.set(-0.4, 1.3, 0);
        this.reactorRings.push(holo);
        R.add(holo, new THREE.PointLight(0x5af0ff, 1.5, 3).translateX(-0.4).translateY(1.3));
        // base de recarga do robô
        R.add(cyl(0.38, 0.42, 0.06, mat(0x3a4152, { metalness: 0.7 }), 0.55, 0.03, 0, 20));
        R.add(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.025, 6, 24), glow(0x4dffb0, 1.4)).rotateX(Math.PI / 2).translateZ(-0.065).translateX(0.55));
        this.robot = this.buildRobot();
        this.robot.position.set(0.55, 0.06, 0);
        R.add(this.robot);
        this.addPips(st, 3, 1.75, 0);
        break;
      }
      case 'lander':
      case 'liftoff': {
        // módulo de pouso: atracado na eclusa (menor) ou pousado no planeta
        const k = st.id === 'lander' ? 0.72 : 1;
        const pod = new THREE.Group();
        const bodyMat = mat(0xd5dbe8, { metalness: 0.5, roughness: 0.4 });
        pod.add(cyl(0.75, 1.0, 1.0, bodyMat, 0, 1.25, 0, 16));
        pod.add(new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.7, 16), bodyMat).translateY(2.1));
        pod.add(cyl(1.0, 0.7, 0.35, mat(0x3a4152, { metalness: 0.7 }), 0, 0.6, 0, 16));
        const win = box(0.5, 0.25, 0.05, glow(0x9fe8ff, 1.4), 0, 1.45, 0.86);
        win.rotation.x = -0.24;
        pod.add(win, this.blinker(0xff5a4a, 0, 2.5, 0, 0.06));
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const leg = cyl(0.05, 0.05, 1.1, mat(0x6d7896, { metalness: 0.8 }), Math.sin(ang) * 1.05, 0.45, Math.cos(ang) * 1.05, 6);
          leg.rotation.set(Math.cos(ang) * 0.45, 0, -Math.sin(ang) * 0.45);
          const foot = cyl(0.18, 0.2, 0.06, mat(0x6d7896), Math.sin(ang) * 1.3, 0.03, Math.cos(ang) * 1.3, 10);
          pod.add(leg, foot);
        }
        // rampa
        const ramp = box(0.55, 0.05, 0.9, mat(0x8a93a8, { metalness: 0.6 }), 0, 0.3, 1.25);
        ramp.rotation.x = 0.55;
        pod.add(ramp, box(0.06, 0.06, 0.9, glow(0xffc14d, 1.2), -0.28, 0.33, 1.25).rotateX(0.55), box(0.06, 0.06, 0.9, glow(0xffc14d, 1.2), 0.28, 0.33, 1.25).rotateX(0.55));
        pod.scale.setScalar(k);
        R.add(pod);
        break;
      }
      case 'ore':
      case 'oreRich': {
        const hot = this.surface?.hot;
        const color = st.id === 'oreRich' ? 0xd88bff : hot ? 0xffb347 : 0x4dfff0;
        if (st.id === 'oreRich') R.scale.setScalar(1.25);
        R.add(new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), mat(0x3a3a44, { flatShading: true, roughness: 0.9 })).translateY(0.15));
        const crystals = new THREE.Group();
        crystals.name = 'crystals';
        const cm = mat(color, { emissive: color, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 });
        const shards: [number, number, number, number, number][] = [[0, 0, 0.9, 0, 0], [0.22, 0.1, 0.6, 0.4, 0.3], [-0.2, -0.1, 0.7, -0.35, -0.2], [0.05, -0.25, 0.5, 0.1, -0.5], [-0.1, 0.25, 0.45, -0.2, 0.45]];
        for (const [x, z, hgt, rx, rz] of shards) {
          const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), cm);
          sh.scale.set(1, hgt * 3.2, 1);
          sh.position.set(x, 0.35 + hgt * 0.4, z);
          sh.rotation.set(rz, 0, rx);
          crystals.add(sh);
        }
        const l = new THREE.PointLight(color, 2.2, 4);
        l.position.y = 0.9;
        crystals.add(l);
        R.add(crystals);
        break;
      }
      case 'crate':
      case 'crateRich': {
        const rich = st.id === 'crateRich';
        const shell = mat(rich ? 0x3a3450 : 0x4a5468, { metalness: 0.6, roughness: 0.45 });
        R.add(box(0.8, 0.55, 0.6, shell, 0, 0.28, 0), box(0.84, 0.06, 0.64, mat(0x2a3044, { metalness: 0.7, roughness: 0.4 }), 0, 0.58, 0));
        const lit = new THREE.Group();
        lit.name = 'crystals';
        const col = rich ? 0xd88bff : 0xffc14d;
        lit.add(box(0.5, 0.04, 0.02, glow(col, 1.8), 0, 0.42, 0.31), box(0.08, 0.08, 0.02, glow(col, 2.4), 0.3, 0.2, 0.31));
        if (rich) lit.add(box(0.3, 0.12, 0.3, mat(col, { emissive: col, emissiveIntensity: 0.8, flatShading: true }), 0, 0.68, 0));
        R.add(lit);
        break;
      }
      case 'caveExit': {
        // corda e guincho: volta para o andar de cima
        R.rotation.y = 0;
        const iron = mat(0x8a929e, { metalness: 0.7, roughness: 0.4 });
        R.add(cyl(0.4, 0.46, 0.12, iron, 0, 0.06, 0, 12), cyl(0.02, 0.02, 7, mat(0xffc14d, { emissive: 0x6a4a10, emissiveIntensity: 0.6 }), 0, 3.5, 0, 5));
        R.add(this.blinker(0x4dffb0, 0.3, 0.2, 0.3, 0.06));
        const day = new THREE.PointLight(0xcfe4ff, 9, 9, 1.3);
        day.position.y = 3;
        R.add(day);
        break;
      }
      case 'vine': {
        R.rotation.y = 0;
        const top = st.top ?? 3;
        const green = mat(0x4f9a3a, { roughness: 0.9, flatShading: true, emissive: 0x1a4a10, emissiveIntensity: 0.5 });
        for (const [x, z] of [[-0.16, 0], [0.16, 0.06], [0, -0.14]]) R.add(cyl(0.045, 0.06, top + 0.5, green, x, (top + 0.5) / 2, z, 5));
        for (let y = 0.35; y < top + 0.3; y += 0.42) R.add(box(0.46, 0.06, 0.08, green, 0, y, 0.03));
        break;
      }
      case 'cave': {
        // fenda no chão: buraco escuro com um brilho roxo lá no fundo
        R.rotation.y = 0;
        const io = this.surface?.secret === 'io';
        const rock = mat(io ? 0x6a5a2a : new THREE.Color(this.surface?.ground2 ?? '#555').getHex(), { roughness: 1, flatShading: true });
        if (!io) R.scale.setScalar(1.35);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const s = 0.22 + (i % 3) * 0.08;
          const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock);
          m.position.set(Math.cos(a) * 0.62, s * 0.5, Math.sin(a) * 0.62);
          m.rotation.set(i, i * 2, 0);
          R.add(m);
        }
        const pit = new THREE.Mesh(new THREE.CircleGeometry(0.55, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x050208 }));
        pit.position.y = 0.012;
        pit.userData.noShadow = true;
        R.add(pit);
        const deep = new THREE.Mesh(new THREE.CircleGeometry(0.28, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8a5aff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
        deep.position.y = 0.02;
        deep.userData.noShadow = true;
        R.add(deep);
        const l = new THREE.PointLight(0x9a6bff, 2.2, 4);
        l.position.y = 0.3;
        R.add(l);
        // estaca e cabo para descer
        const post = mat(0x8a929e, { metalness: 0.7, roughness: 0.4 });
        R.add(cyl(0.04, 0.04, 0.8, post, 0.75, 0.4, 0.2, 6), cyl(0.012, 0.012, 0.8, mat(0xffc14d), 0.42, 0.25, 0.1, 4));
        break;
      }
      case 'portal': {
        // anel gigante deixado pela entidade
        const stone = mat(0x1a1428, { roughness: 0.5, metalness: 0.6, flatShading: true });
        const rune = glow(0x8af0ff, 2.4);
        R.add(cyl(3.0, 3.2, 0.18, mat(0x241c36, { roughness: 0.8, flatShading: true }), 0, 0.09, 0, 10));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.3, 6, 28), stone);
        ring.position.y = 2.75;
        R.add(ring);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const rb = box(0.14, 0.34, 0.66, rune, Math.cos(a) * 2.3, 2.75 + Math.sin(a) * 2.3, 0);
          rb.rotation.z = a;
          R.add(rb);
        }
        const swirl = new THREE.MeshBasicMaterial({ map: portalTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        for (const sx of [1, -1]) {
          const disc = new THREE.Mesh(new THREE.CircleGeometry(2.05, 40), swirl);
          disc.position.set(0, 2.75, sx * 0.02);
          disc.scale.x = sx;
          disc.userData.noShadow = true;
          this.reactorRings.push(disc);
          R.add(disc);
        }
        // obeliscos e fragmentos flutuando
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i * Math.PI) / 2;
          const ob = new THREE.Mesh(new THREE.ConeGeometry(0.28, 2.2, 4), stone);
          ob.position.set(Math.cos(a) * 3.3, 1.1, Math.sin(a) * 2.2);
          R.add(ob);
          const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mat(0xd9c2ff, { emissive: 0x9a6bff, emissiveIntensity: 2 }));
          shard.position.set(Math.cos(a) * 3.3, 2.6, Math.sin(a) * 2.2);
          this.reactorRings.push(shard);
          R.add(shard);
        }
        const l = new THREE.PointLight(0x9a7bff, 14, 16, 1.3);
        l.position.set(0, 2.8, 1.2);
        R.add(l);
        break;
      }
      case 'logterm':
      case 'trader': {
        if (st.id === 'trader') {
          this.buildTrader(R);
          break;
        }
        const farol = this.surface?.station === 'farol';
        if (st.id === 'logterm' && farol) {
          // núcleo de cristal do farol
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), mat(0xc9a8ff, { emissive: 0xa98bff, emissiveIntensity: 1.6, flatShading: true, roughness: 0.1 }));
          core.position.y = 1.4;
          core.scale.y = 1.6;
          this.reactorRings.push(core as unknown as THREE.Mesh);
          R.add(cyl(0.5, 0.65, 0.5, mat(0x2a2440, { flatShading: true }), 0, 0.25, 0, 6), core);
          break;
        }
        const col = 0x8fb0ff;
        R.add(box(0.9, 0.9, 0.5, mat(0x1e263c, { metalness: 0.5, roughness: 0.5 }), 0, 0.45, -0.05));
        const scr = this.screen(col, 0.7, 0.45);
        scr.position.set(0, 1.25, -0.15);
        scr.rotation.x = -0.25;
        R.add(box(0.8, 0.55, 0.05, mat(0x1e263c), 0, 1.25, -0.2), scr);
        break;
      }
      case 'ruin': {
        R.rotation.y = 0;
        const stone = mat(0x4a4458, { roughness: 0.95, flatShading: true });
        const glyph = mat(0x000000, { emissive: 0xb58bff, emissiveIntensity: 2 });
        // monólito central
        R.add(box(0.7, 2.4, 0.35, stone, 0, 1.2, 0));
        const glowG = new THREE.Group();
        glowG.name = 'ruinGlow';
        for (let i = 0; i < 5; i++) glowG.add(box(0.36 - (i % 2) * 0.14, 0.04, 0.02, glyph, (i % 2) * 0.06, 0.6 + i * 0.32, 0.18));
        for (let i = 0; i < 5; i++) glowG.add(box(0.36 - ((i + 1) % 2) * 0.14, 0.04, 0.02, glyph, 0, 0.6 + i * 0.32, -0.18));
        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), mat(0xd9c2ff, { emissive: 0xb58bff, emissiveIntensity: 2.2, transparent: true, opacity: 0.9 }));
        orb.position.y = 2.85;
        this.reactorRings.push(orb);
        const l = new THREE.PointLight(0xb58bff, 4, 7);
        l.position.y = 2.2;
        glowG.add(orb, l);
        R.add(glowG);
        // anel de colunas quebradas (decorativo)
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2 + 0.3;
          const hgt = [1.9, 0.7, 1.5, 0.4, 2.1, 1.1, 0.6][i];
          const col = box(0.32, hgt, 0.32, stone, Math.sin(a) * 1.75, hgt / 2, Math.cos(a) * 1.75);
          col.rotation.y = a;
          col.rotation.z = (i % 3 - 1) * 0.06;
          R.add(col);
          if (hgt > 1.4) R.add(box(0.5, 0.12, 0.5, stone, Math.sin(a) * 1.75, hgt + 0.06, Math.cos(a) * 1.75));
        }
        // laje no chão
        R.add(cyl(1.25, 1.3, 0.06, mat(0x3a3548, { roughness: 1 }), 0, 0.03, 0, 7));
        break;
      }
      // ----- exterior -----
      case 'hatch': {
        R.add(cyl(0.48, 0.55, 0.25, mat(0x3a4050, { metalness: 0.6 }), 0, 0.12, 0));
        R.add(cyl(0.38, 0.38, 0.08, mat(0x9aa3b8, { metalness: 0.7 }), 0, 0.28, 0));
        R.add(new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 30), glow(0xffc14d, 1.2)).rotateX(Math.PI / 2).translateZ(-0.27));
        break;
      }
      case 'blindagem': {
        R.add(box(0.9, 0.2, 0.7, dark, 0, 0.1, 0));
        for (let i = 0; i < 4; i++) R.add(box(0.8, 0.06, 0.6, mat(0x5a6074, { metalness: 0.8, roughness: 0.3 }), 0, 0.25 + i * 0.08, 0));
        R.add(cyl(0.04, 0.04, 1.4, metal, -0.4, 0.8, -0.3, 6));
        R.add(box(0.8, 0.05, 0.05, metal, 0, 1.5, -0.3));
        this.addPips(st, 2, 1.7, -0.3);
        break;
      }
      case 'coletor': {
        R.add(cyl(0.3, 0.4, 0.3, dark, 0, 0.15, 0));
        R.add(cyl(0.06, 0.06, 1.0, metal, 0, 0.75, 0, 8));
        this.dish = new THREE.Group();
        const dish = new THREE.Mesh(new THREE.SphereGeometry(0.8, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), mat(0xd9b46a, { metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }));
        dish.rotation.x = Math.PI;
        dish.position.y = 0.8;
        this.dish.add(dish, cyl(0.03, 0.03, 0.6, metal, 0, 0.55, 0, 6), this.blinker(0xffc14d, 0, 0.9, 0, 0.07));
        this.dish.position.y = 1.15;
        this.dish.rotation.x = -0.5;
        R.add(this.dish);
        this.addPips(st, 1, 0.42, 0.42);
        break;
      }
      case 'telescopio': {
        R.add(cyl(0.35, 0.45, 0.35, dark, 0, 0.17, 0));
        R.add(box(0.12, 0.7, 0.12, metal, 0, 0.6, 0));
        this.scope = cyl(0.17, 0.22, 1.2, white, 0, 1.05, 0.1);
        this.scope.rotation.x = -0.9;
        R.add(this.scope);
        this.addPips(st, 2, 0.45, 0.48);
        break;
      }
      case 'repair': {
        this.damage = new THREE.Group();
        const scorch = box(0.95, 0.04, 0.95, mat(0x24201c, { roughness: 1 }), 0, 0.01, 0);
        const crack = box(0.6, 0.05, 0.08, glow(0xff7a3a, 1.8), 0, 0.03, 0);
        crack.rotation.y = 0.6;
        const crack2 = box(0.4, 0.05, 0.06, glow(0xff7a3a, 1.8), 0.1, 0.03, 0.1);
        crack2.rotation.y = -0.7;
        this.sparkLight = new THREE.PointLight(0xff8a40, 0, 4);
        this.sparkLight.position.y = 0.4;
        this.damage.add(scorch, crack, crack2, this.sparkLight);
        R.add(this.damage, box(0.4, 0.3, 0.3, mat(0xd8a43a), 0.6, 0.15, 0.6));
        break;
      }
    }
  }

  /** Robô minerador: ganha um braço extra no nível 2 e broca + antena no nível 3. */
  private buildRobot(): THREE.Group {
    const g = new THREE.Group();
    const shell = mat(0xe0b040, { metalness: 0.5, roughness: 0.4 });
    const headMat = mat(0xe0b040, { metalness: 0.5, roughness: 0.4 });
    this.robotBodyMat = shell;
    this.robotHeadMat = headMat;
    const dark = mat(0x2a3040, { metalness: 0.6 });
    const lv1: THREE.Object3D[] = [];
    const lv2: THREE.Object3D[] = [];
    const lv3: THREE.Object3D[] = [];
    // esteiras, corpo e cabeça
    lv1.push(box(0.14, 0.16, 0.5, dark, -0.2, 0.08, 0), box(0.14, 0.16, 0.5, dark, 0.2, 0.08, 0));
    lv1.push(box(0.42, 0.34, 0.4, shell, 0, 0.36, 0));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), headMat);
    head.position.y = 0.53;
    const eye = box(0.22, 0.06, 0.04, glow(0x5af0ff, 2.2), 0, 0.6, 0.15);
    lv1.push(head, eye);
    const arm = (side: number) => {
      const a = new THREE.Group();
      a.position.set(side * 0.26, 0.42, 0.05);
      a.add(cyl(0.035, 0.035, 0.32, dark, 0, -0.1, 0.1, 6).rotateX(1.1));
      a.add(box(0.08, 0.06, 0.1, headMat, 0, -0.2, 0.25));
      return a;
    };
    lv1.push(arm(-1));
    lv2.push(arm(1));
    const drill = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 10), mat(0x9aa3b8, { metalness: 0.9, roughness: 0.2 }));
    drill.rotation.x = Math.PI / 2;
    drill.position.set(0, 0.28, 0.32);
    lv3.push(drill, cyl(0.012, 0.012, 0.3, dark, 0.1, 0.8, -0.05, 4), this.blinker(0xff5a4a, 0.1, 0.96, -0.05, 0.035));
    for (const o of [...lv1, ...lv2, ...lv3]) g.add(o);
    this.robotParts = [lv1, lv2, lv3];
    g.visible = false;
    return g;
  }

  private buildInteriorDetails(): void {
    const a = this.areas.in;
    const at = (c: number, r: number, y = 2.0) => {
      const [x, z] = this.tileCenter(a, c, r);
      return new THREE.Vector3(x, y, z);
    };
    const hemi = new THREE.HemisphereLight(0x9fb4ff, 0x1a1428, 1.1);
    a.group.add(hemi);
    const lights: [number, number, number, number][] = [
      [11, 3, 0x9fd8ff, 9], [6, 11, 0x7dffc8, 7], [17, 11, 0x9fd0ff, 7], [11, 11, 0xbfc8ff, 4],
      [16, 17, 0xffc890, 6], [19, 18, 0xffc890, 3], [11, 24, 0xa98bff, 5],
    ];
    for (const [c, r, col, int] of lights) {
      const l = new THREE.PointLight(col, int, 11, 1.4);
      l.position.copy(at(c, r, 2.1));
      a.group.add(l);
    }
    // faixas de luz no piso do corredor
    const strip = glow(0x5af0ff, 0.9);
    for (let r = 7; r <= 20; r++) {
      const [x, z] = this.tileCenter(a, 11, r);
      a.group.add(box(0.06, 0.02, 0.6, strip, x - 1.35, 0.01, z), box(0.06, 0.02, 0.6, strip, x + 1.35, 0.01, z));
    }
    // faixas de perigo no piso: frente da eclusa e em volta do reator
    const hz = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1 });
    const stripeAt = (c: number, r: number, w: number, d: number) => {
      const p = at(c, r, 0.004);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), hz);
      m.rotation.x = -Math.PI / 2;
      m.position.copy(p);
      a.group.add(m);
    };
    stripeAt(17, 16, 1.6, 0.22);
    stripeAt(11, 24.5, 6.4, 0.18);
    stripeAt(11, 26.5, 6.4, 0.18);
    // cadeira do comandante
    const seat = new THREE.Group();
    const chairMat = mat(0x3a2f4f, { roughness: 0.6 });
    seat.add(cyl(0.08, 0.2, 0.45, mat(0x555e78, { metalness: 0.7 }), 0, 0.22, 0, 10), box(0.6, 0.12, 0.6, chairMat, 0, 0.5, 0), box(0.6, 0.7, 0.12, chairMat, 0, 0.9, 0.28));
    seat.position.copy(at(11, 4, 0));
    a.group.add(seat);
    // canos na engenharia
    const pipe = mat(0x5a6480, { metalness: 0.8, roughness: 0.35 });
    for (const c of [5, 17]) {
      for (let r = 22; r <= 27; r++) {
        const p = at(c, r, 0);
        const side = c < 11 ? -0.42 : 0.42;
        a.group.add(cyl(0.08, 0.08, 1, pipe, p.x + side * 1.4, 1.6, p.z, 8).rotateX(Math.PI / 2));
      }
    }
  }

  private buildExteriorDetails(): void {
    const a = this.areas.out;
    const g = a.group;
    // corpo da nave sob o deck
    const hullDark = mat(0x4a5266, { metalness: 0.6, roughness: 0.45 });
    const [cx, cz] = [a.ox, a.oz];
    const body = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 3.4, a.H + 2, 10, 1), hullDark);
    body.rotation.x = Math.PI / 2;
    body.scale.set(1.15, 1, 0.55);
    body.position.set(cx, -2.6, cz + 0.6);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(4.2, 5, 10), hullDark);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1.15, 1, 0.55);
    nose.position.set(cx, -2.6, cz - a.H / 2 - 3.4);
    const wings = box(a.W + 6, 0.5, 4, mat(0x3a4152, { metalness: 0.3, roughness: 0.85 }), cx, -0.6, cz + 0.5);
    g.add(body, nose, wings);
    // motores
    for (const dx of [-2.6, 0, 2.6]) {
      const eng = cyl(0.9, 1.1, 2.4, mat(0x2e3446, { metalness: 0.7 }), cx + dx, -2.2, cz + a.H / 2 + 1.6, 20);
      eng.rotation.x = Math.PI / 2;
      const flame = cyl(0.75, 0.75, 0.1, glow(0x5ab8ff, 3), cx + dx, -2.2, cz + a.H / 2 + 2.85, 20);
      flame.rotation.x = Math.PI / 2;
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x5ab8ff, blending: THREE.AdditiveBlending, depthWrite: false }));
      spr.scale.set(4, 4, 1);
      spr.position.set(cx + dx, -2.2, cz + a.H / 2 + 3.3);
      g.add(eng, flame, spr);
    }
    // luzes de borda
    for (let r = 0; r < a.H; r++) {
      for (let c = 0; c < a.W; c++) {
        if (a.grid[r][c] === '#') continue;
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => (a.grid[r + dr]?.[c + dc] ?? '#') === '#');
        if (!edge || (r + c) % 2) continue;
        const [x, z] = this.tileCenter(a, c, r);
        g.add(this.blinker(c < a.W / 2 ? 0xff4a4a : 0x4dff7a, x, 0.06, z, 0.05));
      }
    }
    // placas de blindagem (aparecem por nível)
    const plate = mat(0x3c4256, { metalness: 0.85, roughness: 0.3 });
    const spots: [number, number][] = [[2, 4], [10, 4], [2, 13], [10, 13], [4, 1], [8, 1], [0, 8], [12, 8]];
    for (const [c, r] of spots) {
      const [x, z] = this.tileCenter(a, c, r);
      const p = box(0.9, 0.08, 0.9, plate, x, 0.04, z);
      p.visible = false;
      this.armorPlates.push(p);
      g.add(p);
    }
    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sunLight.position.set(cx - 30, 40, cz - 25);
    this.sunLight.target.position.set(cx, 0, cz);
    if (HQ) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      const sc = this.sunLight.shadow.camera;
      sc.left = sc.bottom = -16;
      sc.right = sc.top = 16;
      sc.near = 1;
      sc.far = 120;
      this.sunLight.shadow.bias = -0.0006;
      this.sunLight.shadow.normalBias = 0.03;
    }
    g.add(this.sunLight, this.sunLight.target, new THREE.AmbientLight(0x6070a0, 0.4));
  }

  private buildSky(): void {
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(t) * 800, u * 800, s * Math.sin(t) * 800], i * 3);
      const k = 0.55 + Math.random() * 0.45;
      const tint = Math.random();
      col.set(tint < 0.15 ? [k, k * 0.8, k * 0.6] : tint < 0.3 ? [k * 0.7, k * 0.8, k] : [k, k, k], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false, fog: false }));
    this.stars.renderOrder = -2;
    // estrelas mais brilhantes, poucas e maiores
    const nb = 220;
    const bp = new Float32Array(nb * 3);
    for (let i = 0; i < nb; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      bp.set([s * Math.cos(t) * 790, u * 790, s * Math.sin(t) * 790], i * 3);
    }
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    this.bigStars = new THREE.Points(bgeo, new THREE.PointsMaterial({ size: 3.2, sizeAttenuation: false, map: glowTexture(), color: 0xe8eeff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.bigStars.renderOrder = -2;
    this.stars.add(this.bigStars);
    // nebulosa e faixa da galáxia ao fundo
    this.nebula = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.MeshBasicMaterial({ map: nebulaTexture(), side: THREE.BackSide, depthWrite: false, fog: false }));
    this.nebula.renderOrder = -4;
    this.nebula.rotation.z = 0.35;
    this.scene.add(this.nebula, this.planets);
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0c0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sun.scale.set(140, 140, 1);
    this.sun.renderOrder = -1;
    this.scene.add(this.stars, this.sun);
    this.hole = this.buildHole();
    this.scene.add(this.hole);
  }

  // ---------- entrada ----------

  private buildJoystick(): HTMLElement {
    const base = document.createElement('div');
    base.className = 'ship-joy';
    const knob = document.createElement('div');
    base.appendChild(knob);
    let id: number | null = null;
    const R = 46;
    const move = (e: PointerEvent) => {
      const r = base.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > R) {
        dx *= R / d;
        dy *= R / d;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joy.x = dx / R;
      this.joy.y = -dy / R;
    };
    base.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      base.setPointerCapture(id);
      move(e);
      e.preventDefault();
    });
    base.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      knob.style.transform = '';
      this.joy.x = this.joy.y = 0;
    };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
    return base;
  }

  private bindInput(): void {
    const movement = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift']);
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (movement.has(k)) {
        this.keys.add(k);
        if (k.startsWith('arrow')) e.preventDefault();
      } else if ((k === 'e' || k === ' ' || k === 'enter') && !e.repeat && !this.hooks.blocked()) {
        e.preventDefault();
        this.interact();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const before = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX;
        p.y = e.clientY;
        const after = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.dist = THREE.MathUtils.clamp(this.dist * (before / Math.max(1, after)), 5, 16);
        pinch = after;
        return;
      }
      this.yaw -= (e.clientX - p.x) * 0.008;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - p.y) * 0.004, 0.45, 1.3);
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = THREE.MathUtils.clamp(this.dist * (e.deltaY > 0 ? 1.1 : 0.9), 5, 16);
    }, { passive: false });
  }

  interact(): void {
    if (this.work || this.fading || this.hooks.blocked() || !this.nearest) return;
    this.hooks.use(this.nearest.id, this.nearest.n);
  }

  // ---------- API ----------

  setActive(on: boolean): void {
    this.active = on;
    if (!on) {
      this.keys.clear();
      this.joy.x = this.joy.y = 0;
    }
    if (on) this.resize();
  }

  reset(): void {
    this.area = 'in';
    this.setSuit(false);
    const a = this.areas.in;
    const [x, z] = this.tileCenter(a, 11, 3);
    this.pos.set(x, 0, z);
    this.heading = Math.PI;
    this.yaw = 0;
    this.work = null;
    this.updateAreaVisibility();
    this.snapCamera();
  }

  setSuit(on: boolean): void {
    this.suit = on;
    this.player.setSuit(on);
    const locker = this.stations.find((s) => s.id === 'locker');
    const hanging = locker?.root.getObjectByName('suit');
    if (hanging) hanging.visible = !on;
    this.suitEl.textContent = on ? '☊ Traje EVA vestido' : '';
    this.suitEl.style.display = on ? 'block' : 'none';
  }

  /** Executa uma tarefa física na estação mais próxima (barra de progresso). */
  doWork(seconds: number, label: string): Promise<void> {
    return new Promise((resolve) => {
      this.work = { t: 0, dur: seconds, label, done: resolve, st: this.nearest };
      (this.workEl.querySelector('.sw-label') as HTMLElement).textContent = label;
      this.workEl.classList.add('on');
      if (this.nearest) this.faceTo(this.nearest);
    });
  }

  /** Atravessa a eclusa: interior ↔ casco externo. */
  async travel(to: AreaId, at?: THREE.Vector3): Promise<void> {
    if (this.fading) return;
    this.fading = true;
    this.fadeEl.classList.add('on');
    await new Promise((r) => setTimeout(r, 650));
    const from = this.area;
    this.area = to;
    const a = this.cur;
    const mid = Math.floor(a.W / 2);
    const [c, r] = to === 'out' ? [6, 9] : to === 'surf' ? [mid, mid + 1] : from === 'surf' ? [19, 18] : [17, 16];
    const [x, z] = this.tileCenter(a, c, r);
    if (at) this.pos.copy(at);
    else this.pos.set(x, 0, z);
    this.lastSafe.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.level = this.hAt(a, ...this.tileOf(a, this.pos.x, this.pos.z));
    this.playerY = this.level;
    this.climbing = null;
    this.falling = 0;
    this.breaching = false;
    this.heading = to === 'in' ? 0 : Math.PI;
    this.dist = to === 'in' ? 9 : 11;
    this.updateAreaVisibility();
    this.snapCamera();
    await new Promise((r2) => setTimeout(r2, 250));
    this.fadeEl.classList.remove('on');
    this.fading = false;
  }

  /** Desce com o módulo de pouso até a superfície de um planeta. */
  async land(info: SurfaceInfo): Promise<void> {
    if (this.fading) return;
    this.above = [];
    this.floors.clear();
    this.suitHP = 100;
    await this.loadSurface(info);
  }

  private floorKey(info: SurfaceInfo): string {
    return `${info.seed}:${info.depth ?? 0}:${info.secret ?? ''}`;
  }

  /** Monta a superfície (ou um andar da caverna), lembrando o que já foi extraído nele. */
  private async loadSurface(info: SurfaceInfo, at?: THREE.Vector3): Promise<void> {
    this.disposeSurface();
    this.surface = info;
    const key = this.floorKey(info);
    const done = this.floors.get(key) ?? { mined: new Set<number>(), ruin: false };
    this.floors.set(key, done);
    this.minedOres = new Set();
    this.ruinDone = false;
    const map = this.genSurface(info);
    this.areas.surf = this.buildArea('surf', map.grid, SURF_X, 0, map.heights, map);
    const first = Math.min(...this.stations.filter((s) => s.area === 'surf').map((s) => s.n));
    for (const n of done.mined) this.markOre(first + n);
    if (done.ruin) this.markRuin();
    this.spawnAliens(info.aliens);
    this.buildSkyGiant(info.parentPlanet);
    this.precompile(this.areas.surf.group);
    this.areas.surf.group.visible = false;
    await this.travel('surf', at);
  }

  private async changeFloor(info: SurfaceInfo, at?: THREE.Vector3): Promise<void> {
    // escurece antes de trocar o cenário
    this.fading = true;
    this.fadeEl.classList.add('on');
    await new Promise((r) => setTimeout(r, 550));
    this.fading = false;
    await this.loadSurface(info, at);
  }

  /** Desce para o próximo andar da caverna (o traje não recarrega). */
  async enterCave(info: SurfaceInfo): Promise<void> {
    if (this.fading || !this.surface) return;
    this.above.push({ info: this.surface, pos: this.pos.clone() });
    await this.changeFloor(info);
  }

  /** Sobe pela corda até o andar de cima, no ponto por onde desceu. */
  async exitCave(): Promise<void> {
    if (this.fading) return;
    const up = this.above.pop();
    if (up) await this.changeFloor(up.info, up.pos);
  }

  /** Há uma caverna aqui em que o jogador ainda não entrou? */
  get caveUnexplored(): boolean {
    return this.surface?.layout === 'caverna' && this.floors.size < 2;
  }

  /** Sobe ou desce pelo cipó mais próximo. */
  async climb(): Promise<void> {
    const st = this.nearest;
    if (!st?.dest || st.top === undefined) return;
    const up = this.level < st.top / 2;
    const to = up ? st.top : 0;
    this.climbing = { from: this.level, to, x: st.center.x, z: st.center.z };
    await this.doWork(0.6 + st.top * 0.4, up ? 'Escalando a árvore…' : 'Descendo pelo cipó…');
    this.climbing = null;
    this.level = this.playerY = to;
    this.pos.set(st.dest[0], 0, st.dest[1]);
  }

  /** O cipó mais próximo leva para cima? */
  get vineUp(): boolean {
    return this.level < 1.5;
  }

  /**
   * Compila de uma vez os shaders de tudo que começa escondido (jatos dos gêiseres,
   * meteoros, nuvens de esporos…). Sem isso, a primeira aparição de cada um travava o jogo.
   */
  private precompile(group: THREE.Object3D): void {
    const hidden: THREE.Object3D[] = [];
    group.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    // só as luzes da superfície contam (é com elas que o jogo vai renderizar)
    const others = [this.areas.in.group, this.areas.out.group].map((g) => [g, g.visible] as const);
    for (const [g] of others) g.visible = false;
    group.visible = true;
    this.renderer.compile(this.scene, this.camera);
    for (const [g, v] of others) g.visible = v;
    for (const o of hidden) o.visible = false;
  }

  get oresLeft(): number {
    return this.stations.filter((s) => (s.id === 'ore' || s.id === 'oreRich' || s.id === 'crate' || s.id === 'crateRich') && !this.minedOres.has(s.n)).length;
  }

  oreMined(n: number): boolean {
    return this.minedOres.has(n);
  }

  markOre(n: number): void {
    this.minedOres.add(n);
    const first = Math.min(...this.stations.filter((s) => s.area === 'surf').map((s) => s.n));
    if (this.surface) this.floors.get(this.floorKey(this.surface))?.mined.add(n - first);
    const st = this.stations.find((s) => s.area === 'surf' && s.n === n);
    if (!st) return;
    const crystals = st.root.getObjectByName('crystals');
    if (crystals) this.hideKeepLights(crystals);
    st.label.classList.add('spent');
    st.label.innerHTML = st.id === 'crate' || st.id === 'crateRich' ? '<span>·</span>Vazio' : '<span>·</span>Depósito esgotado';
  }

  /**
   * Esconde um enfeite sem tirar luzes da cena: só apaga a intensidade delas.
   * (Mudar o número de luzes visíveis faz o Three.js recompilar todos os materiais = travada.)
   */
  private hideKeepLights(o: THREE.Object3D): void {
    o.traverse((c) => {
      if ((c as THREE.Light).isLight) (c as THREE.Light).intensity = 0;
      else if ((c as THREE.Mesh).isMesh) c.visible = false;
    });
  }

  get ruinExplored(): boolean {
    return this.ruinDone;
  }

  markRuin(): void {
    this.ruinDone = true;
    const done = this.surface && this.floors.get(this.floorKey(this.surface));
    if (done) done.ruin = true;
    const st = this.stations.find((s) => s.area === 'surf' && s.id === 'ruin');
    if (!st) return;
    const glow = st.root.getObjectByName('ruinGlow');
    if (glow) this.hideKeepLights(glow);
    st.label.classList.add('spent');
    st.label.innerHTML = '<span>⟁</span>Ruínas exploradas';
  }

  private disposeSurface(): void {
    const a = this.areas.surf;
    if (!a) return;
    this.scene.remove(a.group);
    a.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mm of mats) mm.dispose();
    });
    for (const st of this.stations.filter((x) => x.area === 'surf')) st.label.remove();
    this.stations = this.stations.filter((x) => x.area !== 'surf');
    this.areas.surf = undefined;
    this.meteors = [];
    this.pods = [];
    this.geyserLights = [];
    this.flickers = [];
    this.dust = null;
    this.deckMats = [];
    this.npcs = [];
    this.seaMesh = null;
    this.bubbles = null;
    this.geysers = [];
    this.impactLight = null;
    this.hazardField = null;
    this.stormT = 0;
  }

  private genSurface(info: SurfaceInfo): SurfaceMap {
    if (info.station) return this.genStation(info);
    if (info.secret === 'cave') return this.genCave(info);
    const special = genLayout(info);
    if (special) return special;
    let seed = (info.seed >>> 0) || 1;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const N = SURF_SIZE;
    const mid = Math.floor(N / 2);
    const ang = rnd() * Math.PI * 2;
    // contorno orgânico (nada de quadrado), sempre com espaço para o desafio do lado dele
    const blob = blobMask(rnd, mid, info.layout === 'caverna' ? 8 : 10.5, info.layout === 'caverna' ? 12.5 : 16.5);
    const fx = mid + Math.cos(ang) * 9;
    const fz = mid + Math.sin(ang) * 9;
    const inside = (c: number, r: number) => c >= 2 && r >= 2 && c < N - 2 && r < N - 2
      && (blob(c, r) || (info.challenge !== 'none' && Math.hypot(c - fx, r - fz) < 9));
    const g: string[][] = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => (inside(c, r) ? '.' : '#')));
    const hts: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
    const feature = new Set<number>(); // tiles reservados (sem rochas soltas)
    const K = (c: number, r: number) => r * N + c;
    const set = (c: number, r: number, ch: string) => { if (inside(c, r)) g[r][c] = ch; };
    // onde ficam os depósitos ricos (atrás do desafio)
    let rich: (c: number, r: number) => boolean = () => false;
    // coordenadas "através" (u) e "ao longo" (t) de uma faixa vertical ou horizontal
    const vertical = Math.abs(Math.cos(ang)) > Math.abs(Math.sin(ang));
    const sign = (vertical ? Math.sign(Math.cos(ang)) : Math.sign(Math.sin(ang))) || 1;
    const toCR = (u: number, t: number): [number, number] => (vertical ? [u, t] : [t, u]);
    const toUT = (c: number, r: number): [number, number] => (vertical ? [c, r] : [r, c]);
    let geyserField: [number, number] | null = null;
    this.hazardField = null;

    switch (info.challenge) {
      case 'river': {
        const ph = rnd() * 6;
        const center = (t: number) => mid + sign * 7 + Math.round(2 * Math.sin(t * 0.33 + ph));
        for (let t = 2; t < N - 2; t++) {
          const u0 = center(t);
          for (let u = u0 - 1; u <= u0 + 1; u++) set(...toCR(u, t), '~');
          for (let u = u0 - 3; u <= u0 + 3; u++) feature.add(K(...toCR(u, t)));
        }
        // duas travessias de pedras em zigue-zague; a segunda tem uma pedra faltando
        const crossings = [mid - 2 + Math.floor(rnd() * 5), rnd() < 0.5 ? 4 + Math.floor(rnd() * 3) : N - 7 + Math.floor(rnd() * 3)];
        crossings.forEach((t0, i) => {
          const u0 = center(t0);
          const path: [number, number][] = [[u0 - 1, t0], [u0, t0], [u0, t0 + 1], [u0 + 1, t0 + 1]];
          path.forEach(([u, t], j) => {
            if (i === 1 && j === 1) return;
            const [c, r] = toCR(u, t);
            if (g[r]?.[c] === '~') g[r][c] = 's';
          });
        });
        rich = (c, r) => {
          const [u, t] = toUT(c, r);
          return sign * (u - center(t)) > 2;
        };
        break;
      }
      case 'mountain': {
        const mx = mid + Math.round(Math.cos(ang) * 9);
        const my = mid + Math.round(Math.sin(ang) * 9);
        const R = 6.8;
        const lvl: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
        for (let r = 2; r < N - 2; r++) {
          for (let c = 2; c < N - 2; c++) {
            const d = Math.hypot(c - mx, r - my);
            if (d < R + 2) feature.add(K(c, r));
            if (d >= R) continue;
            lvl[r][c] = Math.min(3, 1 + Math.floor((R - d) / 1.6));
            hts[r][c] = lvl[r][c] * STEP * 2;
          }
        }
        // rampas: uma por terraço, cada uma num lado diferente da montanha
        for (let L = 0; L < 3; L++) {
          const th = ang + Math.PI + L * 2.1;
          for (let r = 2; r < N - 2; r++) {
            for (let c = 2; c < N - 2; c++) {
              if (lvl[r][c] !== L + 1) continue;
              const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => lvl[r + dr]?.[c + dc] === L);
              if (!edge) continue;
              const phi = Math.atan2(r - my, c - mx);
              const diff = Math.abs(Math.atan2(Math.sin(phi - th), Math.cos(phi - th)));
              if (diff < 1.5 / Math.max(1.5, R - 1.6 * L)) hts[r][c] = (L * 2 + 1) * STEP;
            }
          }
        }
        rich = (c, r) => lvl[r][c] >= 2;
        break;
      }
      case 'ice': {
        const u1 = mid + sign * 4;
        const u2 = mid + sign * 7;
        const [lo, hi] = [Math.min(u1, u2), Math.max(u1, u2)];
        for (let t = 2; t < N - 2; t++) {
          for (let u = lo - 3; u <= hi + 3; u++) {
            const [c, r] = toCR(u, t);
            if (!inside(c, r)) continue;
            g[r][c] = u >= lo && u <= hi ? 'v' : '_';
            feature.add(K(c, r));
          }
        }
        // pontes de gelo estreitas e tortas
        for (const t0 of [mid - 3 + Math.floor(rnd() * 7), rnd() < 0.5 ? 5 : N - 6]) {
          let t = t0;
          for (let u = lo; u <= hi; u++) {
            set(...toCR(u, t), '_');
            if (u < hi && rnd() < 0.6) {
              t += rnd() < 0.5 ? -1 : 1;
              set(...toCR(u, t), '_');
            }
          }
        }
        rich = (c, r) => {
          const [u] = toUT(c, r);
          return sign * (u - (sign > 0 ? hi : lo)) > 3;
        };
        break;
      }
      case 'meteors':
      case 'spores': {
        // cratera (meteoros) ou campo de casulos (esporos) longe do módulo
        const f: [number, number] = [mid + Math.round(Math.cos(ang) * 9), mid + Math.round(Math.sin(ang) * 9)];
        this.hazardField = f;
        for (let r = 2; r < N - 2; r++) for (let c = 2; c < N - 2; c++) if (Math.hypot(c - f[0], r - f[1]) < 7.5) feature.add(K(c, r));
        rich = (c, r) => Math.hypot(c - f[0], r - f[1]) < 3.5;
        break;
      }
      case 'storm': {
        // os depósitos ricos ficam longe: é preciso atravessar a área entre as rajadas
        rich = (c, r) => Math.hypot(c - mid, r - mid) > 11;
        break;
      }
      case 'geysers': {
        geyserField = [mid + Math.round(Math.cos(ang) * 9), mid + Math.round(Math.sin(ang) * 9)];
        const [fc, fr] = geyserField;
        for (let r = 2; r < N - 2; r++) for (let c = 2; c < N - 2; c++) if (Math.hypot(c - fc, r - fr) < 8) feature.add(K(c, r));
        rich = (c, r) => Math.hypot(c - fc, r - fr) < 3;
        break;
      }
    }

    // módulo de pouso (2×2) no centro e área livre em volta
    const nearLander = (c: number, r: number) => Math.hypot(c - mid + 0.5, r - mid + 0.5) < 4;
    for (let r = 2; r < N - 2; r++) {
      for (let c = 2; c < N - 2; c++) {
        if (g[r][c] === '.' && hts[r][c] === 0 && !feature.has(K(c, r)) && !nearLander(c, r) && rnd() < (info.challenge === 'storm' ? 0.12 : 0.07)) g[r][c] = '#';
      }
    }
    for (const [c, r] of [[mid - 1, mid - 1], [mid, mid - 1], [mid - 1, mid], [mid, mid]]) g[r][c] = 'P';

    const placeDeposit = (ch: string, pred: (c: number, r: number) => boolean, reach: Set<number> | null) => {
      for (let tries = 0; tries < 1500; tries++) {
        const c = 3 + Math.floor(rnd() * (N - 6));
        const r = 3 + Math.floor(rnd() * (N - 6));
        if (Math.hypot(c - mid, r - mid) < 5.5 || !pred(c, r) || (reach && !reach.has(K(c, r)))) continue;
        let ok = true;
        for (let dr = -2; dr <= 2 && ok; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const n = g[r + dr]?.[c + dc];
            const near = Math.abs(dr) <= 1 && Math.abs(dc) <= 1;
            if (n === 'O' || n === 'Q' || (near && ((n !== '.' && n !== '_') || hts[r + dr][c + dc] !== hts[r][c]))) {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        g[r][c] = ch;
        return true;
      }
      return false;
    };

    // gêiseres: os depósitos ricos vêm primeiro, depois o campo em volta deles
    if (geyserField) {
      const [fc, fr] = geyserField;
      placeDeposit('Q', rich, null);
      placeDeposit('Q', rich, null);
      for (let r = 2; r < N - 2; r++) {
        for (let c = 2; c < N - 2; c++) {
          if (g[r][c] !== '.' || Math.hypot(c - fc, r - fr) > 6.5 || rnd() > 0.4) continue;
          let nearOre = false;
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (g[r + dr][c + dc] === 'Q') nearOre = true;
          if (!nearOre) g[r][c] = 'g';
        }
      }
    }

    // alcance a pé (respeita degraus; fendas não contam como caminho)
    const reach = new Set<number>();
    const stack: [number, number][] = [[mid, mid + 1]];
    while (stack.length) {
      const [c, r] = stack.pop()!;
      const k = K(c, r);
      if (reach.has(k)) continue;
      reach.add(k);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc;
        const nr = r + dr;
        const ch = g[nr]?.[nc];
        if (!ch || !WALK.has(ch) || ch === 'v') continue;
        if (Math.abs(hts[nr][nc] - hts[r][c]) > STEP * 1.2) continue;
        stack.push([nc, nr]);
      }
    }
    for (let r = 2; r < N - 2; r++) for (let c = 2; c < N - 2; c++) if ((g[r][c] === '.' || g[r][c] === '_') && !reach.has(K(c, r))) g[r][c] = '#';

    if (info.challenge !== 'none' && !geyserField) {
      placeDeposit('Q', rich, reach);
      placeDeposit('Q', rich, reach);
    }
    const total = () => g.flat().filter((ch) => ch === 'O' || ch === 'Q').length;
    while (total() < info.deposits) {
      if (!placeDeposit('O', (c, r) => !rich(c, r), reach) && !placeDeposit('O', () => true, reach)) break;
    }
    // ruínas: longe do módulo, num platô aberto (precisa de espaço para as colunas)
    if (info.ruins) {
      const open = (c: number, r: number) => {
        if (Math.hypot(c - mid, r - mid) < 7) return false;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
          const n = g[r + dr]?.[c + dc];
          if (n !== '.' && n !== '_') return false;
          if (hts[r + dr][c + dc] !== hts[r][c]) return false;
        }
        return true;
      };
      if (!placeDeposit('U', open, reach)) placeDeposit('U', () => true, reach);
    }
    // Io (segredo): uma fenda perto do módulo leva à caverna do portal
    if (info.secret === 'io' || info.layout === 'caverna') {
      if (!placeDeposit('V', (c, r) => Math.hypot(c - mid, r - mid) < 10, reach)) placeDeposit('V', () => true, reach);
    }
    // casulos de esporos: espalhados no campo, nunca colados nos depósitos
    if (info.challenge === 'spores' && this.hazardField) {
      const [fc, fr] = this.hazardField;
      for (let r = 2; r < N - 2; r++) {
        for (let c = 2; c < N - 2; c++) {
          if (g[r][c] !== '.' || Math.hypot(c - fc, r - fr) > 6.5 || rnd() > 0.3) continue;
          let near = false;
          for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if ('OQUk'.includes(g[r + dr][c + dc])) near = true;
          if (!near) g[r][c] = 'k';
        }
      }
    }
    return { grid: g.map((row) => row.join('')), heights: hts };
  }

  /**
   * Planta de uma estação: salas numa grade 3×3 ligadas por corredores
   * (árvore a partir da sala central, onde o módulo acopla, mais alguns atalhos).
   */
  private genStation(info: SurfaceInfo): { grid: string[]; heights: number[][] } {
    let seed = (info.seed >>> 0) || 1;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t2 = seed;
      t2 = Math.imul(t2 ^ (t2 >>> 15), t2 | 1);
      t2 ^= t2 + Math.imul(t2 ^ (t2 >>> 7), t2 | 61);
      return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296;
    };
    const N = SURF_SIZE;
    const mid = Math.floor(N / 2);
    const g: string[][] = Array.from({ length: N }, () => new Array<string>(N).fill('#'));
    const hts: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
    const C = [mid - 10, mid, mid + 10];
    type Room = { i: number; j: number; cx: number; cz: number; w: number; h: number; depth: number };
    const rooms: (Room | null)[][] = [0, 1, 2].map((i) => [0, 1, 2].map((j) => {
      const center = i === 1 && j === 1;
      if (!center && rnd() < 0.18) return null;
      return { i, j, cx: C[i], cz: C[j], w: center ? 3 : 2 + Math.floor(rnd() * 2), h: center ? 3 : 2 + Math.floor(rnd() * 2), depth: -1 };
    }));
    const corridors: [number, number][][] = [];
    const link = (a: Room, b: Room) => {
      const tiles: [number, number][] = [];
      if (a.cz === b.cz) {
        for (let x = Math.min(a.cx, b.cx); x <= Math.max(a.cx, b.cx); x++) for (const d of [-1, 0]) tiles.push([x, a.cz + d]);
      } else {
        for (let z = Math.min(a.cz, b.cz); z <= Math.max(a.cz, b.cz); z++) for (const d of [-1, 0]) tiles.push([a.cx + d, z]);
      }
      corridors.push(tiles);
    };
    const center = rooms[1][1]!;
    center.depth = 0;
    const queue: Room[] = [center];
    while (queue.length) {
      const r = queue.shift()!;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => rnd() - 0.5);
      for (const [di, dj] of dirs) {
        const n = rooms[r.i + di]?.[r.j + dj];
        if (!n) continue;
        if (n.depth < 0) {
          n.depth = r.depth + 1;
          link(r, n);
          queue.push(n);
        } else if (n.depth >= r.depth && rnd() < 0.25) link(r, n);
      }
    }
    const live = rooms.flat().filter((r): r is Room => !!r && r.depth >= 0);
    const inRoom = (c: number, r: number) => live.some((rm) => Math.abs(c - rm.cx) <= rm.w && Math.abs(r - rm.cz) <= rm.h);
    for (const rm of live) for (let z = rm.cz - rm.h; z <= rm.cz + rm.h; z++) for (let x = rm.cx - rm.w; x <= rm.cx + rm.w; x++) g[z][x] = '.';
    for (const cor of corridors) for (const [x, z] of cor) g[z][x] = '.';
    // vazamentos de radiação (estação abandonada): um corredor e um canto de sala
    if (info.station === 'abandonada') {
      const pool = corridors.filter((cor) => cor.some(([x, z]) => !inRoom(x, z)));
      const leak = pool[Math.floor(rnd() * pool.length)];
      if (leak) for (const [x, z] of leak) if (!inRoom(x, z)) g[z][x] = 'z';
      const far = live.filter((r) => r.depth > 0);
      const rm = far[Math.floor(rnd() * far.length)];
      if (rm) for (let z = rm.cz - rm.h; z <= rm.cz - rm.h + 1; z++) for (let x = rm.cx + rm.w - 1; x <= rm.cx + rm.w; x++) g[z][x] = 'z';
    }
    for (const [c, r] of [[mid - 1, mid - 1], [mid, mid - 1], [mid - 1, mid], [mid, mid]]) g[r][c] = 'P';
    const free = (c: number, r: number) => {
      if (g[r][c] !== '.' || Math.hypot(c - mid + 0.5, r - mid + 0.5) < 2.8) return false;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (g[r + dr]?.[c + dc] !== '.') return false;
      return true;
    };
    const place = (ch: string, pool: Room[]) => {
      for (let k = 0; k < 400 && pool.length; k++) {
        const rm = pool[Math.floor(rnd() * pool.length)];
        const c = rm.cx - rm.w + 1 + Math.floor(rnd() * Math.max(1, rm.w * 2 - 1));
        const r = rm.cz - rm.h + 1 + Math.floor(rnd() * Math.max(1, rm.h * 2 - 1));
        if (!free(c, r)) continue;
        g[r][c] = ch;
        return true;
      }
      return false;
    };
    const maxDepth = Math.max(...live.map((r) => r.depth));
    const deep = live.filter((r) => r.depth === maxDepth && r.depth > 0);
    const others = live.filter((r) => r.depth > 0);
    if (info.station === 'posto') {
      // balcão do mercador: três tiles de frente e o espaço dele atrás, num canto da sala central
      for (let z = mid - 3; z <= mid - 2; z++) for (let x = mid + 1; x <= mid + 3; x++) g[z][x] = 'T';
    }
    if (info.station !== 'posto') place('L', deep.length ? deep : others);
    place('X', deep.length ? deep : others);
    if (info.station !== 'posto') place('X', others);
    let crates = 0;
    while (crates < info.deposits && place('C', others.length ? others : [center])) crates++;
    // mobília: ocupa o tile, mas só onde sobra passagem em volta
    for (const rm of others) for (let k = 0; k < 2; k++) place('D', [rm]);
    return { grid: g.map((row) => row.join('')), heights: hts };
  }

  /** Corredores da estação: piso e paredes da nave, luzes por sala e vazamentos de radiação. */
  private buildStationGround(a: Area, floor: [number, number, number][]): void {
    const info = this.surface!;
    const g = a.group;
    const kind = info.station!;
    this.surfSun = null;
    this.liquidMat = null;
    this.geysers = [];
    const st = stationTextures(kind);
    g.add(instanced(new THREE.BoxGeometry(1, 0.1, 1), worldUV(mat(0xffffff, { map: st.floor, bumpMap: st.floor, bumpScale: 1, roughness: kind === 'farol' ? 0.35 : 0.8, metalness: 0.15 }), 0.5), floor.map(([x, , z]) => [x, -0.05, z])));
    const walls: [number, number, number][] = [];
    const caps: [number, number, number][] = [];
    const rad: [number, number, number][] = [];
    const debris: [number, number, number][] = [];
    let seed = (info.seed * 7 + 3) >>> 0;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let r = 0; r < a.H; r++) {
      for (let c = 0; c < a.W; c++) {
        const ch = a.grid[r][c];
        const [x, z] = this.tileCenter(a, c, r);
        if (ch === '#') {
          let near = false;
          for (let dr = -1; dr <= 1 && !near; dr++) for (let dc = -1; dc <= 1; dc++) if ((a.grid[r + dr]?.[c + dc] ?? '#') !== '#') { near = true; break; }
          if (near) { walls.push([x, 1.1, z]); caps.push([x, 2.22, z]); }
        } else if (ch === 'z') rad.push([x, 0.006, z]);
        else if (ch === '.' && kind === 'abandonada' && rnd() < 0.07) debris.push([x + (rnd() - 0.5) * 0.6, 0.06, z + (rnd() - 0.5) * 0.6]);
      }
    }
    const wallMat = mat(0xffffff, { map: st.wall, bumpMap: st.wall, bumpScale: 1, roughness: kind === 'farol' ? 0.3 : 0.8, metalness: 0.1, ...(kind === 'farol' ? { emissive: 0x2a1a5a, emissiveIntensity: 0.35 } : {}) });
    g.add(instanced(new THREE.BoxGeometry(1, 2.2, 1), wallMat, walls));
    g.add(instanced(new THREE.BoxGeometry(1, 0.06, 1), mat(kind === 'farol' ? 0x2e2650 : kind === 'posto' ? 0x3a3028 : 0x222a42, { emissive: kind === 'farol' ? 0x1a0a4a : kind === 'posto' ? 0x2a1806 : 0x0a1230, emissiveIntensity: 0.45, roughness: 0.6, metalness: 0.4 }), caps));
    if (rad.length) {
      const rm = new THREE.MeshStandardMaterial({ map: hazardTexture(), color: 0x9aff3a, emissive: 0x4a9a10, emissiveIntensity: 0.9, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1 });
      const plane = new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2);
      g.add(instanced(plane, rm, rad));
      const avg = rad.reduce((s, q) => [s[0] + q[0] / rad.length, 0, s[2] + q[2] / rad.length], [0, 0, 0]);
      const l = new THREE.PointLight(0x9aff3a, 4, 9);
      l.position.set(avg[0], 1.2, avg[2]);
      g.add(l);
    }
    if (debris.length) {
      const dm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.12, 0.2), mat(0x5a6278, { metalness: 0.6, roughness: 0.5, flatShading: true }), debris.length);
      const o = new THREE.Object3D();
      debris.forEach(([x, y, z], i) => {
        o.position.set(x, y, z);
        o.rotation.set(rnd() * 0.4, rnd() * 3, rnd() * 0.4);
        o.scale.setScalar(0.6 + rnd() * 0.9);
        o.updateMatrix();
        dm.setMatrixAt(i, o.matrix);
      });
      g.add(dm);
    }
    this.buildStationDecor(g, a, kind, rnd);
    // uma luz por sala (no máximo 6): a estação abandonada pisca
    const lightCol = kind === 'farol' ? 0xb08bff : kind === 'posto' ? 0xffc890 : 0x9fb8e0;
    const base = kind === 'abandonada' ? 3.2 : kind === 'posto' ? 7 : 5;
    const mid = Math.floor(a.W / 2);
    let nl = 0;
    for (const cz of [mid, mid - 10, mid + 10]) {
      for (const cx of [mid, mid - 10, mid + 10]) {
        if (nl >= 6 || a.grid[cz]?.[cx] === '#' || a.grid[cz]?.[cx] === undefined) continue;
        const [x, z] = this.tileCenter(a, cx, cz);
        const l = new THREE.PointLight(lightCol, base, 12, 1.4);
        // na sala central a luz fica à frente do módulo, para não estourar no topo dele
        l.position.set(x, 2.1, cx === mid && cz === mid ? z + 2.4 : z);
        g.add(l);
        if (kind === 'abandonada') this.flickers.push({ l, base });
        nl++;
      }
    }
    g.add(new THREE.HemisphereLight(0x8090c0, 0x101018, kind === 'abandonada' ? 0.3 : 0.75));
  }

  /** Mobília e enfeites que dão a cara de cada estação. */
  private buildStationDecor(g: THREE.Group, a: Area, kind: StationKind, rnd: () => number): void {
    const wood = mat(0x7a4a2a, { roughness: 0.9, flatShading: true });
    const brass = mat(0xd8a850, { metalness: 0.7, roughness: 0.35 });
    const steel = mat(0x5a6474, { metalness: 0.6, roughness: 0.5 });
    const CLOTH = [0xd8573f, 0x2f9a94, 0xe8b04a, 0x8a5ac0];
    const gem = mat(0xb79aff, { emissive: 0x8a5aff, emissiveIntensity: 0.9, roughness: 0.15, flatShading: true });
    const ball = (r: number, m: THREE.Material, x: number, y: number, z: number) => {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), m);
      s.position.set(x, y, z);
      return s;
    };
    let i = Math.floor(rnd() * 4);
    let visitors = 0;
    a.grid.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch !== 'D') return;
      const [x, z] = this.tileCenter(a, c, r);
      const p = new THREE.Group();
      p.position.set(x, 0, z);
      const v = i++ % 4;
      if (kind === 'posto') {
        const cloth = mat(CLOTH[v], { roughness: 0.9, side: THREE.DoubleSide });
        if (v === 0) {
          // barraca de frutas com toldo
          p.add(box(0.95, 0.5, 0.7, wood, 0, 0.25, 0));
          for (let k = 0; k < 12; k++) p.add(ball(0.09, mat(CLOTH[k % 4], { roughness: 0.6 }), -0.36 + (k % 4) * 0.24, 0.57, -0.2 + Math.floor(k / 4) * 0.2));
          for (const px of [-0.45, 0.45]) p.add(cyl(0.025, 0.025, 1.6, brass, px, 0.8, -0.3, 6));
          const top = box(1.15, 0.05, 0.8, cloth, 0, 1.62, -0.05);
          top.rotation.x = 0.3;
          p.add(top);
        } else if (v === 1) {
          // barris e fardos
          for (const [bx, bz, h] of [[-0.22, -0.15, 0.75], [0.26, 0.1, 0.6]]) p.add(cyl(0.22, 0.2, h, wood, bx, h / 2, bz, 10), cyl(0.235, 0.235, 0.05, brass, bx, h * 0.75, bz, 10), cyl(0.225, 0.225, 0.05, brass, bx, h * 0.25, bz, 10));
          p.add(box(0.4, 0.28, 0.3, cloth, -0.15, 0.14, 0.32));
        } else if (v === 2 && visitors < 3) {
          // visitante alienígena sentado à mesa
          visitors++;
          p.add(cyl(0.34, 0.34, 0.05, wood, 0.22, 0.62, 0.1, 12), cyl(0.05, 0.12, 0.6, brass, 0.22, 0.3, 0.1, 8), cyl(0.05, 0.04, 0.12, brass, 0.2, 0.71, 0.12, 8));
          const who = this.buildVisitor([0x6fc7a0, 0xd88a9a, 0x7aa8e0][visitors - 1], CLOTH[(visitors + 1) % 4]);
          who.position.set(-0.22, 0, -0.1);
          who.rotation.y = 0.8;
          p.add(who);
        } else {
          // tapetes enrolados e vaso com planta
          for (let k = 0; k < 3; k++) {
            const roll = cyl(0.09, 0.09, 1.1, mat(CLOTH[(k + v) % 4], { roughness: 1 }), -0.25 + k * 0.17, 0.55, -0.2, 9);
            roll.rotation.z = (k - 1) * 0.08;
            p.add(roll);
          }
          p.add(cyl(0.18, 0.12, 0.3, mat(0xb0603a, { flatShading: true }), 0.2, 0.15, 0.2, 8));
          for (let k = 0; k < 6; k++) {
            const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.6, 4), mat(0x4fae6a, { flatShading: true }));
            leaf.position.set(0.2 + Math.cos(k) * 0.12, 0.55, 0.2 + Math.sin(k) * 0.12);
            leaf.rotation.set(Math.sin(k) * 0.5, 0, -Math.cos(k) * 0.5);
            p.add(leaf);
          }
        }
      } else if (kind === 'farol') {
        for (let k = 0; k < 5; k++) {
          const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), gem);
          cr.scale.y = 2.2 + rnd() * 3.2;
          cr.position.set(k ? Math.cos(k * 1.6) * 0.3 : 0, 0.3, k ? Math.sin(k * 1.6) * 0.3 : 0);
          cr.rotation.set((rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5);
          p.add(cr);
        }
      } else if (v % 2) {
        // console quebrado, tombado
        const con = box(0.8, 0.8, 0.45, steel, 0, 0.36, 0);
        con.rotation.z = v === 1 ? 0.14 : -0.3;
        p.add(con, box(0.5, 0.3, 0.03, mat(0x0a0c10, { roughness: 0.2 }), 0, 0.55, 0.25), box(0.12, 0.03, 0.02, glow(0xff5a3a, 1.6), 0.12, 0.6, 0.27));
      } else {
        // beliche / canos soltos
        p.add(box(0.85, 0.08, 0.55, steel, 0, 0.35, 0), box(0.8, 0.12, 0.5, mat(0x5a5248, { roughness: 1 }), 0, 0.44, 0), box(0.85, 0.08, 0.55, steel, 0, 1.15, 0));
        for (const px of [-0.4, 0.4]) p.add(cyl(0.03, 0.03, 1.3, steel, px, 0.65, -0.24, 6));
        const pipe = cyl(0.05, 0.05, 1, mat(0x9a5a34, { roughness: 0.9 }), 0.1, 0.1, 0.38, 7);
        pipe.rotation.z = Math.PI / 2 - 0.1;
        p.add(pipe);
      }
      g.add(p);
    }));
    if (kind !== 'posto') return;
    // tapete da praça, varais de lanternas e estandartes
    const mid = Math.floor(a.W / 2);
    const [x0, z0] = this.tileCenter(a, mid, mid);
    const rug = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.7, 8).rotateX(-Math.PI / 2), mat(0x9a3a34, { roughness: 1 }));
    rug.position.set(x0 - 0.5, 0.012, z0 - 0.5);
    const trim = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.58, 8).rotateX(-Math.PI / 2), mat(0xe8b04a, { roughness: 1 }));
    trim.position.set(x0 - 0.5, 0.018, z0 - 0.5);
    g.add(rug, trim);
    const lamps: [number, number, number][][] = [[], [], []];
    for (const cz of [mid - 10, mid, mid + 10]) for (const cx of [mid - 10, mid, mid + 10]) {
      if ((a.grid[cz]?.[cx] ?? '#') === '#') continue;
      let w = 0;
      while ((a.grid[cz - 2]?.[cx + w + 1] ?? '#') !== '#' && w < 4) w++;
      const [x, z] = this.tileCenter(a, cx, cz);
      for (let k = -4; k <= 4; k++) lamps[(k + 4) % 3].push([x + (k / 4) * w, 2.25 - (1 - (k / 4) ** 2) * 0.35, z - (cx === mid && cz === mid ? 3.35 : 2.2)]); // na praça, rente à parede: atrás do mercador
    }
    [0xffc860, 0x5af0d8, 0xff7a6a].forEach((col, k) => {
      if (lamps[k].length) g.add(instanced(new THREE.IcosahedronGeometry(0.1, 1), glow(col, 1.5), lamps[k]));
    });
  }

  /** Corpo baixo, cabeça grande e olhos escuros: cliente do posto. */
  private buildVisitor(skin: number, cloth: number): THREE.Group {
    const v = new THREE.Group();
    const sk = mat(skin, { roughness: 0.6 });
    const cl = mat(cloth, { roughness: 0.9, flatShading: true });
    v.add(cyl(0.14, 0.28, 0.85, cl, 0, 0.42, 0, 9), cyl(0.06, 0.07, 0.14, sk, 0, 0.9, 0, 8));
    const head = new THREE.Group();
    head.position.y = 1.1;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), sk);
    skull.scale.set(1.15, 0.95, 1);
    head.add(skull);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mat(0x0a0a14, { roughness: 0.1 }));
      eye.position.set(s * 0.1, 0.02, 0.165);
      const ant = cyl(0.012, 0.016, 0.22, sk, s * 0.1, 0.25, 0, 5);
      ant.rotation.z = -s * 0.35;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), glow(0xffe08a, 1.2));
      tip.position.set(s * 0.14, 0.36, 0);
      head.add(eye, ant, tip);
    }
    v.add(head);
    this.npcs.push({ head, arms: [], body: v, phase: skin % 7, look: false });
    return v;
  }

  /** O mercador: figura alta de manto metálico, quatro braços e três olhos. */
  private buildTrader(R: THREE.Group): void {
    const skin = mat(0x4fa8a0, { roughness: 0.5 });
    const robe = mat(0xffffff, { map: robeTexture(), metalness: 0.45, roughness: 0.4, side: THREE.DoubleSide });
    const gold = mat(0xe0b860, { metalness: 0.8, roughness: 0.3 });
    const wood = mat(0x7a4a2a, { roughness: 0.85 });
    // balcão
    R.add(box(2.9, 0.8, 0.55, wood, 0, 0.4, 0.55), box(3, 0.08, 0.72, mat(0xb07a44, { roughness: 0.6 }), 0, 0.84, 0.55));
    for (const x of [-1.2, -0.4, 0.4, 1.2]) R.add(box(0.6, 0.5, 0.03, mat(0x2f9a94, { roughness: 0.8 }), x, 0.42, 0.84), box(0.22, 0.22, 0.04, gold, x, 0.42, 0.85).rotateZ(Math.PI / 4));
    // mercadorias
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), mat([0x5af0ff, 0xd88bff, 0x7affc0][k], { emissive: [0x5af0ff, 0xd88bff, 0x7affc0][k], emissiveIntensity: 0.7, roughness: 0.15 }));
      c.position.set(-1.2 + k * 0.24, 1.02, 0.6);
      c.scale.y = 1.5;
      R.add(c);
    }
    R.add(cyl(0.11, 0.09, 0.24, mat(0xd8573f, { roughness: 0.4 }), 0.85, 1, 0.5, 10), cyl(0.05, 0.1, 0.16, gold, 1.15, 0.96, 0.62, 10), box(0.3, 0.12, 0.22, mat(0x5a6474, { metalness: 0.6, roughness: 0.5 }), 0.4, 0.94, 0.66));
    // prateleira ao fundo, toldo listrado e letreiro
    for (const y of [0.9, 1.45]) R.add(box(2.8, 0.05, 0.25, wood, 0, y, -0.85));
    for (let k = 0; k < 14; k++) {
      const h = 0.18 + (k % 3) * 0.07;
      R.add(cyl(0.07, 0.08, h, mat([0xd8573f, 0x2f9a94, 0xe8b04a, 0x8a5ac0][k % 4], { roughness: 0.5 }), -1.2 + (k % 7) * 0.4, (k < 7 ? 0.93 : 1.48) + h / 2, -0.85, 8));
    }
    for (const x of [-1.42, 1.42]) R.add(cyl(0.04, 0.04, 2.5, gold, x, 1.25, 0.8, 8));
    for (let k = 0; k < 8; k++) {
      const s = box(0.37, 0.04, 0.6, mat(k % 2 ? 0xf0e2c0 : 0xd8573f, { roughness: 0.95 }), -1.295 + k * 0.37, 2.56, -0.72);
      s.rotation.x = 0.18;
      R.add(s);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48), new THREE.MeshBasicMaterial({ map: signTexture('POSTO DE TROCAS', '#ffb04a') }));
    sign.position.set(0, 2.85, -0.4);
    sign.rotation.x = -0.35;
    R.add(sign);
    // corpo
    const body = new THREE.Group();
    body.position.set(0, 0, -0.1);
    const prof = [[0.5, 0], [0.42, 0.4], [0.3, 1], [0.34, 1.35], [0.26, 1.58], [0.1, 1.68]].map(([x, y]) => new THREE.Vector2(x, y));
    body.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 18), robe));
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 20).rotateX(Math.PI / 2), gold);
    collar.position.y = 1.62;
    body.add(collar, cyl(0.07, 0.09, 0.26, skin, 0, 1.75, 0, 10));
    const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), glow(0x5af0d8, 1.6));
    pendant.position.set(0, 1.36, 0.36);
    body.add(pendant);
    const head = new THREE.Group();
    head.position.y = 2.02;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), skin);
    skull.scale.set(0.9, 1.3, 1);
    head.add(skull);
    for (const [x, y] of [[-0.09, 0], [0.09, 0], [0, 0.13]]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), glow(0xffd070, 1.7));
      eye.position.set(x, y, 0.175);
      const pupil = box(0.012, 0.05, 0.01, mat(0x120808), x, y, 0.217);
      head.add(eye, pupil);
    }
    // capuz aberto na frente e tentáculos no queixo
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.3, 18, 12, Math.PI * 0.72, Math.PI * 1.56), robe);
    hood.scale.set(0.95, 1.25, 1);
    hood.position.z = -0.03;
    head.add(hood);
    for (let k = 0; k < 4; k++) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.26, 6), skin);
      t.position.set(-0.09 + k * 0.06, -0.3, 0.13);
      t.rotation.x = Math.PI - 0.25;
      head.add(t);
    }
    body.add(head);
    // quatro braços: dois apoiados no balcão, dois erguendo a mercadoria holográfica
    const arms: THREE.Group[] = [];
    for (const [s, y, bend] of [[-1, 1.18, 0.95], [1, 1.18, 0.95], [-1, 1.45, 1.75], [1, 1.45, 1.75]]) {
      const arm = new THREE.Group();
      arm.position.set(s * 0.28, y, 0.06);
      arm.rotation.set(-bend, 0, s * 0.28);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), skin);
      hand.position.y = -0.66;
      arm.add(cyl(0.1, 0.06, 0.42, robe, 0, -0.21, 0, 9), cyl(0.04, 0.04, 0.26, skin, 0, -0.52, 0, 8), hand, cyl(0.062, 0.062, 0.04, gold, 0, -0.44, 0, 9));
      for (let f = -1; f <= 1; f++) arm.add(cyl(0.014, 0.02, 0.13, skin, f * 0.04, -0.75, 0, 5));
      arm.userData.base = arm.rotation.x;
      arms.push(arm);
      body.add(arm);
    }
    const holo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 0), new THREE.MeshBasicMaterial({ color: 0x7af0ff, wireframe: true }));
    holo.position.set(0, 1.62, 0.95);
    this.reactorRings.push(holo);
    const l = new THREE.PointLight(0xffc890, 5, 5, 1.4);
    l.position.set(0, 2.3, 1.1);
    R.add(body, holo, l);
    this.npcs.push({ head, arms, body, phase: 0, look: true });
  }

  /** Respiração, gestos e o olhar do mercador seguindo o astronauta. */
  private updateNpcs(dt: number): void {
    if (this.area !== 'surf') return;
    const w = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const n of this.npcs) {
      const t = this.time + n.phase;
      n.body.scale.y = 1 + Math.sin(t * 1.5) * 0.012;
      n.arms.forEach((arm, i) => { arm.rotation.x = (arm.userData.base as number) + Math.sin(t * 1.1 + i * 1.7) * (i > 1 ? 0.1 : 0.04); });
      let yaw = Math.sin(t * 0.5) * 0.5;
      if (n.look) {
        w.setFromMatrixPosition(n.body.matrixWorld);
        const near = Math.hypot(this.pos.x - w.x, this.pos.z - w.z) < 6;
        const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(n.body.getWorldQuaternion(q));
        const d = Math.atan2(this.pos.x - w.x, this.pos.z - w.z) - Math.atan2(facing.x, facing.z);
        if (near) yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(d), Math.cos(d)), -1.1, 1.1);
      }
      n.head.rotation.y += (yaw - n.head.rotation.y) * Math.min(1, dt * 3);
      n.head.rotation.z = Math.sin(t * 0.7) * 0.09;
    }
  }

  /** Caverna sob Io: um túnel sinuoso do módulo até a câmara do portal. */
  private genCave(info: SurfaceInfo): { grid: string[]; heights: number[][] } {
    let seed = (info.seed >>> 0) || 1;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const N = SURF_SIZE;
    const mid = Math.floor(N / 2);
    const g: string[][] = Array.from({ length: N }, () => new Array<string>(N).fill('#'));
    const hts: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
    const carve = (x: number, z: number, rad: number) => {
      for (let r = Math.floor(z - rad); r <= Math.ceil(z + rad); r++) for (let c = Math.floor(x - rad); c <= Math.ceil(x + rad); c++) {
        if (r < 2 || c < 2 || r >= N - 2 || c >= N - 2) continue;
        if (Math.hypot(c - x, r - z) <= rad) g[r][c] = '.';
      }
    };
    const walk = (x: number, z: number, tx: number, tz: number, rad: number) => {
      let a = Math.atan2(tz - z, tx - x);
      for (let i = 0; i < 200 && Math.hypot(tx - x, tz - z) > 1.5; i++) {
        const want = Math.atan2(tz - z, tx - x);
        a += (want - a) * 0.35 + (rnd() - 0.5) * 1.1;
        x += Math.cos(a) * 0.8;
        z += Math.sin(a) * 0.8;
        carve(x, z, rad + Math.sin(i * 0.7) * 0.4);
      }
    };
    carve(mid - 0.5, mid - 0.5, 3.2);
    const ang = rnd() * Math.PI * 2;
    const px = Math.round(mid + Math.cos(ang) * 11);
    const pz = Math.round(mid + Math.sin(ang) * 11);
    walk(mid, mid, px, pz, 1.6);
    carve(px, pz, 4.6);
    // dois bolsões laterais com cristais
    const pockets: [number, number][] = [];
    for (let k = 0; k < 2; k++) {
      const b = ang + (k ? 1.9 : -1.9) + (rnd() - 0.5) * 0.6;
      const qx = mid + Math.cos(b) * 9;
      const qz = mid + Math.sin(b) * 9;
      walk(mid, mid, qx, qz, 1.3);
      carve(qx, qz, 2.4);
      pockets.push([Math.round(qx), Math.round(qz)]);
    }
    for (const [c, r] of [[mid - 1, mid - 1], [mid, mid - 1], [mid - 1, mid], [mid, mid]]) g[r][c] = 'P';
    g[pz][px] = 'G';
    // a câmara do portal fica limpa; os cristais vão nos bolsões
    let placed = 0;
    for (const [qc, qr] of pockets) {
      for (let k = 0; k < 30 && placed < info.deposits; k++) {
        const c = qc + Math.round((rnd() - 0.5) * 3);
        const r = qr + Math.round((rnd() - 0.5) * 3);
        let ok = g[r]?.[c] === '.';
        for (let dr = -1; dr <= 1 && ok; dr++) for (let dc = -1; dc <= 1; dc++) if (g[r + dr]?.[c + dc] !== '.') ok = false;
        if (!ok) continue;
        g[r][c] = 'Q';
        placed++;
        break;
      }
    }
    return { grid: g.map((row) => row.join('')), heights: hts };
  }

  /** Piso de basalto, paredes de rocha, rachaduras de lava e pouca luz. */
  private buildCaveGround(a: Area, floor: [number, number, number][]): void {
    const info = this.surface!;
    const g = a.group;
    this.surfSun = null;
    this.liquidMat = null;
    this.geysers = [];
    let seed = (info.seed * 31 + 7) >>> 0;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    const gt = soilTexture(info.hot || info.secret ? 'basalto' : info.biome === 'gelo' ? 'gelo' : 'rocha');
    // cada caverna puxa as cores do planeta e dos cristais que crescem nela
    const io = info.secret === 'cave';
    const lava = io || info.hot;
    const floorCol = io ? 0x4a3a2a : new THREE.Color(info.ground).lerp(new THREE.Color(info.ground2), 0.6).multiplyScalar(0.8).getHex();
    const rockCol = io ? 0x3a2e24 : new THREE.Color(info.ground2).multiplyScalar(0.75).getHex();
    const gem = io ? 0xf2e24a : [0x5af0ff, 0xa98bff, 0x7affc0, 0xff7ad0][info.seed % 4];
    g.add(instanced(new THREE.BoxGeometry(1, 0.1, 1), worldUV(mat(floorCol, { map: gt, bumpMap: gt, bumpScale: 1.5, roughness: 0.95 }), 0.16), floor.map(([x, , z]) => [x, -0.05, z])));
    // paredes: blocos de rocha irregulares em todo tile sólido perto do túnel
    const rocks: THREE.Matrix4[] = [];
    const cracks: [number, number, number][] = [];
    const glows: [number, number, number][] = [];
    const o = new THREE.Object3D();
    for (let r = 0; r < a.H; r++) {
      for (let c = 0; c < a.W; c++) {
        const ch = a.grid[r][c];
        const [x, z] = this.tileCenter(a, c, r);
        if (ch === '#') {
          let d = 9;
          for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) if ((a.grid[r + dr]?.[c + dc] ?? '#') !== '#') d = Math.min(d, Math.max(Math.abs(dr), Math.abs(dc)));
          if (d > 3) continue;
          const hgt = 1.5 + rnd() * 0.9 + (d - 1) * 0.25;
          o.position.set(x + (rnd() - 0.5) * 0.3, hgt / 2 - 0.1, z + (rnd() - 0.5) * 0.3);
          o.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
          o.scale.set(1.15 + rnd() * 0.3, hgt, 1.15 + rnd() * 0.3);
          o.updateMatrix();
          rocks.push(o.matrix.clone());
          if (d === 1 && rnd() < (io ? 0.08 : 0.16)) glows.push([x, 0.3 + rnd() * 1.2, z]);
        } else if (lava && ch === '.' && rnd() < 0.09) cracks.push([x + (rnd() - 0.5) * 0.4, 0.006, z + (rnd() - 0.5) * 0.4]);
      }
    }
    const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.62, 0), mat(rockCol, { map: soilTexture('rocha'), roughness: 1, flatShading: true }), rocks.length);
    rocks.forEach((m, i) => rockMesh.setMatrixAt(i, m));
    g.add(rockMesh);
    if (cracks.length) {
      const cm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.7, 0.08).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a20 }), cracks.length);
      cracks.forEach(([x, y, z], i) => {
        o.position.set(x, y, z);
        o.rotation.set(0, rnd() * Math.PI, 0);
        o.scale.set(0.6 + rnd(), 1, 1);
        o.updateMatrix();
        cm.setMatrixAt(i, o.matrix);
      });
      cm.userData.noShadow = true;
      g.add(cm);
    }
    if (glows.length) g.add(instanced(new THREE.OctahedronGeometry(0.16, 0), mat(gem, { emissive: io ? 0xc8a020 : gem, emissiveIntensity: 1.4, flatShading: true }), glows));
    // poucas luzes: laranja ao longo do túnel (a câmara do portal tem a dela)
    let nl = 0;
    for (let i = 0; i < floor.length && nl < 3; i += Math.max(1, Math.floor(floor.length / 3))) {
      const [x, , z] = floor[i];
      const l = new THREE.PointLight(lava ? 0xff8a3a : gem, lava ? 2.2 : 4, 8, 1.6);
      l.position.set(x, 0.6, z);
      g.add(l);
      nl++;
    }
    g.add(new THREE.HemisphereLight(0x6a5a8a, 0x100808, 0.35));
  }

  private buildGround(a: Area, floor: [number, number, number][]): void {
    const info = this.surface!;
    const g = a.group;
    if (info.secret === 'cave' || info.layout === 'gruta') {
      this.buildCaveGround(a, floor);
      return;
    }
    if (info.station) {
      this.buildStationGround(a, floor);
      return;
    }
    const c1 = new THREE.Color(info.ground);
    const c2 = new THREE.Color(info.ground2);
    const rand = (() => {
      let x = (info.seed * 9301 + 49297) % 233280;
      return () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    })();
    // cada planeta puxa a paleta um pouco para um lado (mesma família de cores)
    const shift = (rand() - 0.5) * 0.07;
    c1.offsetHSL(shift, (rand() - 0.5) * 0.1, 0);
    c2.offsetHSL(shift, 0, 0);
    const flora: { x: number; y: number; z: number; s: number }[] = [];
    const tmp = new THREE.Color();
    const ground: [number, number, number][] = [];
    const cols: { x: number; z: number; h: number }[] = [];
    const ice: [number, number, number][] = [];
    const liquid: [number, number, number][] = [];
    const stones: [number, number, number][] = [];
    const abyss: [number, number, number][] = [];
    const rocks: { x: number; y: number; z: number; s: number }[] = [];
    const ocean = info.layout === 'oceano';
    const lowest = a.h ? Math.min(...a.h.map((row) => Math.min(...row))) : 0;
    const base = lowest < 0 ? lowest - 0.5 : -0.2; // relevo afundado: as colunas descem até o ponto mais baixo
    const vents: [number, number, number][] = [];
    this.geysers = [];
    for (let r = 0; r < a.H; r++) {
      for (let c = 0; c < a.W; c++) {
        const ch = a.grid[r][c];
        const h = this.hAt(a, c, r);
        const [x, z] = this.tileCenter(a, c, r);
        if (ch === '#' && info.layout === 'ilhas' && (r < 2 || c < 2 || r >= a.H - 2 || c >= a.W - 2)) {
          // o mar continua até o horizonte, sem muro na borda
          if (info.liquid) liquid.push([x, -0.16, z]);
          else abyss.push([x, -0.1, z]);
          continue;
        }
        if (ch === '~' || ch === 's') {
          liquid.push([x, -0.16, z]);
          if (ch === 's') stones.push([x, -0.02, z]);
        } else if (ch === 'v') abyss.push([x, -0.1, z]);
        else if (ch === '_') ice.push([x, -0.1, z]);
        else if (h !== 0 || lowest < 0) cols.push({ x, z, h });
        else ground.push([x, -0.1, z]);
        if (ch === '#') {
          const inner = r > 1 && c > 1 && r < a.H - 2 && c < a.W - 2;
          if (info.layout === 'canion' && rand() < 0.75) continue;
          // rochas só contornam a área andável; mais longe, o terreno fica quase limpo
          let edge = false;
          for (let dr = -2; dr <= 2 && !edge; dr++) for (let dc = -2; dc <= 2; dc++) if ((a.grid[r + dr]?.[c + dc] ?? '#') !== '#') { edge = true; break; }
          if (!edge && rand() < 0.88) continue;
          if (info.biome && inner && rand() < 0.45) flora.push({ x: x + (rand() - 0.5) * 0.2, y: h, z: z + (rand() - 0.5) * 0.2, s: 0.8 + rand() * 0.5 });
          else rocks.push({ x: x + (rand() - 0.5) * 0.3, y: h, z: z + (rand() - 0.5) * 0.3, s: 0.55 + rand() * 0.45 });
        }
        if (ch === 'a') vents.push([x, h, z]);
        if (ch === 'g') this.addGeyser(g, x, z, c, r, rand() * 5);
      }
    }
    const groundMap = soilTexture(soilOf(info));
    const tiles = instanced(new THREE.BoxGeometry(1, 0.2, 1), worldUV(mat(0xffffff, { map: groundMap, bumpMap: groundMap, bumpScale: 1.5, roughness: 0.95, metalness: 0.02 }), 0.14), ground);
    ground.forEach((_, i) => tiles.setColorAt(i, tmp.copy(c1).lerp(c2, 0.28 + rand() * 0.1)));
    g.add(tiles);
    // terraços da montanha: colunas que sobem do chão
    if (cols.length) {
      const colMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), worldUV(mat(0xffffff, { map: groundMap, bumpMap: groundMap, bumpScale: 1.5, roughness: 0.92 }), 0.14), cols.length);
      const o = new THREE.Object3D();
      cols.forEach((cl, i) => {
        o.position.set(cl.x, (cl.h + base) / 2, cl.z);
        o.scale.set(1, cl.h - base, 1);
        o.updateMatrix();
        colMesh.setMatrixAt(i, o.matrix);
        colMesh.setColorAt(i, tmp.copy(c1).lerp(c2, THREE.MathUtils.clamp(0.42 - cl.h * 0.05, 0, 0.9) + rand() * 0.06));
      });
      g.add(colMesh);
    }
    if (ice.length) g.add(instanced(new THREE.BoxGeometry(1, 0.2, 1), mat(0xcfe6ff, { roughness: 0.12, metalness: 0.15 }), ice));
    if (abyss.length) {
      g.add(instanced(new THREE.BoxGeometry(1, 0.2, 1), new THREE.MeshBasicMaterial({ color: 0x02050c }), abyss));
      g.add(instanced(new THREE.BoxGeometry(1.02, 0.02, 1.02), mat(0x6a9ad0, { emissive: 0x0a2040, emissiveIntensity: 0.6, transparent: true, opacity: 0.35 }), abyss.map(([x, , z]) => [x, -0.03, z])));
    }
    if (liquid.length) {
      const L = info.liquid ?? 'water';
      const spec = L === 'lava'
        ? { color: 0xff5a10, emissive: 0xff3a00, emissiveIntensity: 1.6 }
        : L === 'acid'
          ? { color: 0x10c060, emissive: 0x0a9a40, emissiveIntensity: 0.7, transparent: true, opacity: 0.95 }
          : { color: 0x2a6fd0, emissive: 0x0a2a60, emissiveIntensity: 0.5, transparent: true, opacity: 0.85, metalness: 0.3, roughness: 0.1 };
      const lt = liquidTexture(L === 'lava');
      this.liquidMat = worldUV(mat(spec.color, { roughness: 0.3, map: lt, ...(L === 'lava' ? { emissiveMap: lt } : {}), ...spec }), 0.16);
      if (info.layout === 'ilhas') {
        // mar inteiro até o horizonte: opaco e sem reflexo estourado do sol
        this.liquidMat.roughness = 0.85;
        this.liquidMat.transparent = false;
      }
      g.add(instanced(new THREE.BoxGeometry(1, 0.08, 1), this.liquidMat, liquid));
      const stoneMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), mat(0x55504c, { roughness: 0.9, flatShading: true }), Math.max(1, stones.length));
      stoneMesh.count = stones.length;
      const o = new THREE.Object3D();
      stones.forEach(([x, y, z], i) => {
        o.position.set(x, y, z);
        o.rotation.set(0, rand() * 3, 0);
        o.scale.set(0.9, 0.22, 0.9);
        o.updateMatrix();
        stoneMesh.setMatrixAt(i, o.matrix);
      });
      g.add(stoneMesh);
      g.add(new THREE.PointLight(L === 'lava' ? 0xff6a20 : L === 'acid' ? 0x00ffa6 : 0x4a8aff, L === 'water' ? 0 : 3, 30));
    } else this.liquidMat = null;
    // o terreno continua até o horizonte
    const hor = horizonTexture();
    const seaAround = info.layout === 'ilhas' && info.liquid;
    const planeMat = seaAround && this.liquidMat
      ? this.liquidMat
      : mat(tmp.copy(c1).lerp(c2, 0.4).getHex(), { map: hor, roughness: 1 });
    let planeGeo: THREE.BufferGeometry = new THREE.CircleGeometry(160, 48);
    if (lowest < 0) {
      // buraco no horizonte para o relevo afundado
      const shape = new THREE.Shape().absarc(0, 0, 160, 0, Math.PI * 2, false);
      const k = a.W / 2 - 0.05;
      shape.holes.push(new THREE.Path([new THREE.Vector2(-k, -k), new THREE.Vector2(-k, k), new THREE.Vector2(k, k), new THREE.Vector2(k, -k)]));
      planeGeo = new THREE.ShapeGeometry(shape, 48);
      const uv = planeGeo.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 320 + 0.5, uv.getY(i) / 320 + 0.5);
    }
    const plane = new THREE.Mesh(planeGeo, planeMat);
    plane.userData.noShadow = true;
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(a.ox, ocean ? -2.4 : -0.15, a.oz); // no oceano, é o fundo do mar além do mapa
    g.add(plane);
    // rochas: bloqueiam os tiles '#' e decoram o horizonte
    for (let i = 0; i < (ocean || seaAround ? 35 : 140); i++) {
      const an = rand() * Math.PI * 2;
      const d = a.W * 0.65 + rand() * 60;
      rocks.push({ x: a.ox + Math.cos(an) * d, y: 0, z: a.oz + Math.sin(an) * d, s: 0.8 + rand() * 3 });
    }
    const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.6, 0), mat(0xffffff, { map: soilTexture('rocha'), roughness: 0.9, flatShading: true }), rocks.length);
    const o = new THREE.Object3D();
    rocks.forEach((rk, i) => {
      o.position.set(rk.x, rk.y + rk.s * 0.25, rk.z);
      o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      o.scale.set(rk.s, rk.s * (0.6 + rand() * 0.5), rk.s);
      o.updateMatrix();
      rockMesh.setMatrixAt(i, o.matrix);
      rockMesh.setColorAt(i, tmp.copy(c2).lerp(c1, rand() * 0.3).multiplyScalar(0.8));
    });
    g.add(rockMesh);
    if (info.biome) {
      const giant = info.layout === 'copas' ? 3 : 1;
      for (let i = 0; i < (ocean || seaAround ? 0 : 70); i++) {
        const an = rand() * Math.PI * 2;
        const d = a.W * (giant > 1 ? 0.72 : 0.6) + rand() * 45;
        flora.push({ x: a.ox + Math.cos(an) * d, y: 0, z: a.oz + Math.sin(an) * d, s: (1.2 + rand() * 1.8) * giant });
      }
      // debaixo d'água crescem corais luminosos no lugar das plantas
      this.buildFlora(g, info.biome, flora.filter((p) => !ocean || p.y > -0.4), c1, c2, rand);
      if (ocean) this.buildFlora(g, 'fungos', flora.filter((p) => p.y <= -0.4), c1, c2, rand);
    }
    if (ocean) this.buildSea(g, a, vents);
    if (a.g2) this.buildCanopy(g, a, info, rand);
    this.buildChallengeFx(a, info, rand);
    // pedrinhas soltas e rachaduras (só decoração, no chão plano)
    const flat = floor.filter(([x, , z]) => {
      const [c, r] = this.tileOf(a, x, z);
      return a.grid[r][c] === '.' && this.hAt(a, c, r) === 0;
    });
    const pebbles: [number, number, number][] = [];
    for (const [x, , z] of flat) if (rand() < 0.18) pebbles.push([x + (rand() - 0.5) * 0.7, 0.03, z + (rand() - 0.5) * 0.7]);
    g.add(instanced(new THREE.DodecahedronGeometry(0.08, 0), mat(c2.getHex(), { roughness: 1, flatShading: true }), pebbles));
    if (info.hot) {
      const cracks: [number, number, number][] = [];
      for (const [x, , z] of flat) if (rand() < 0.1) cracks.push([x + (rand() - 0.5) * 0.5, 0.005, z + (rand() - 0.5) * 0.5]);
      g.add(instanced(new THREE.BoxGeometry(0.7, 0.02, 0.06), glow(0xff6a20, 2.2), cracks));
    }
    const sky = info.sky ? new THREE.Color(info.sky) : new THREE.Color(0x404a66);
    const dim = 1 - (info.dark ?? 0) * 0.88;
    g.add(new THREE.HemisphereLight(sky, c2, (info.sky ? 1.2 : 0.6) * Math.max(0.18, dim)));
    this.surfSun = new THREE.DirectionalLight(0xffffff, 2.6 * dim);
    this.surfSun.position.set(a.ox - 20, 30, a.oz - 14);
    this.surfSun.target.position.set(a.ox, 0, a.oz);
    if (HQ) {
      this.surfSun.castShadow = true;
      this.surfSun.shadow.mapSize.set(1024, 1024);
      const sc = this.surfSun.shadow.camera;
      sc.left = sc.bottom = -15;
      sc.right = sc.top = 15;
      sc.near = 1;
      sc.far = 100;
      this.surfSun.shadow.bias = -0.0006;
      this.surfSun.shadow.normalBias = 0.03;
    }
    g.add(this.surfSun, this.surfSun.target);
    this.surfSun.color.copy(this.sunLight.color);
    // frio extremo: cristais de gelo espalhados; calor extremo: rachaduras incandescentes
    const t = info.tempC ?? 0;
    if (t < -120) {
      const frost: [number, number, number][] = [];
      for (const [x, , z] of flat) if (rand() < 0.14) frost.push([x + (rand() - 0.5) * 0.6, 0.06, z + (rand() - 0.5) * 0.6]);
      g.add(instanced(new THREE.OctahedronGeometry(0.09, 0), mat(0xdff4ff, { emissive: 0x5a8ab0, emissiveIntensity: 0.6, roughness: 0.1 }), frost));
    } else if (t > 200 && !info.hot) {
      const cracks: [number, number, number][] = [];
      for (const [x, , z] of flat) if (rand() < 0.07) cracks.push([x + (rand() - 0.5) * 0.5, 0.005, z + (rand() - 0.5) * 0.5]);
      g.add(instanced(new THREE.BoxGeometry(0.6, 0.02, 0.05), glow(0xff7a30, 1.4), cracks));
    }
  }

  /** Superfície do mar e colunas de bolhas dos respiradouros. */
  private buildSea(g: THREE.Group, a: Area, vents: [number, number, number][]): void {
    const m = mat(0x3a8fe0, { map: liquidTexture(false), transparent: true, opacity: 0.62, roughness: 0.55, metalness: 0, emissive: 0x08264a, emissiveIntensity: 0.6, depthWrite: false });
    worldUV(m, 0.13);
    const sea = new THREE.Mesh(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), m);
    sea.position.set(a.ox, -0.14, a.oz);
    sea.userData.noShadow = true;
    this.seaMesh = sea;
    g.add(sea);
    if (!vents.length) return;
    g.add(instanced(new THREE.CylinderGeometry(0.22, 0.42, 0.24, 8), mat(0x1c5a5a, { emissive: 0x4dffe0, emissiveIntensity: 0.9 }), vents.map(([x, y, z]) => [x, y + 0.1, z])));
    const per = 16;
    const pos = new Float32Array(vents.length * per * 3);
    vents.forEach(([x, y, z], i) => {
      for (let k = 0; k < per; k++) pos.set([x + Math.sin(k * 2.4) * 0.28, y + (k / per) * -y, z + Math.cos(k * 3.1) * 0.28], (i * per + k) * 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.bubbles = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xc8fff4, size: 0.13, transparent: true, opacity: 0.8, depthWrite: false }));
    this.bubbles.frustumCulled = false;
    this.bubbles.userData.floor = vents.flatMap(([, y]) => new Array<number>(per).fill(y));
    g.add(this.bubbles);
  }

  /** Troncos colossais, plataformas e galhos (somem quando o astronauta está embaixo). */
  private buildCanopy(g: THREE.Group, a: Area, info: SurfaceInfo, rand: () => number): void {
    const fungus = info.biome === 'fungos';
    const bark = mat(fungus ? 0xd8ccb4 : 0x5a3d2a, { roughness: 1, flatShading: true });
    const leafCol = new THREE.Color(fungus ? [0xb04fa0, 0x4f8fdf, 0xd9862f][info.seed % 3] : [0x3f9f5f, 0x6fae3f, 0x2f8f7f][info.seed % 3]);
    const seeThrough = (color: number) => {
      const m = mat(color, { roughness: 0.9, flatShading: true, transparent: true });
      this.deckMats.push(m);
      return m;
    };
    const leaf = seeThrough(leafCol.getHex());
    const wood = seeThrough(0x8a6240);
    for (const t of a.trees ?? []) {
      const [x, z] = this.tileCenter(a, t.c, t.r);
      g.add(cyl(1.15, 1.5, t.h - 0.3, bark, x, (t.h - 0.3) / 2, z, 9));
      for (let i = 0; i < 5; i++) {
        const an = (i / 5) * Math.PI * 2 + rand();
        const root = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.5, 5), bark);
        root.position.set(x + Math.cos(an) * 1.3, 0.5, z + Math.sin(an) * 1.3);
        g.add(root);
      }
      // folhagem na borda
      for (let i = 0; i < 12; i++) {
        const an = (i / 12) * Math.PI * 2;
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5 + rand() * 0.35, 0), leaf);
        puff.position.set(x + Math.cos(an) * (t.rad + 0.35), t.h - 0.45, z + Math.sin(an) * (t.rad + 0.35));
        g.add(puff);
      }
    }
    const decks: [number, number, number][] = [];
    const limbs: [number, number, number][] = [];
    a.g2!.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === ' ' || ch === 'Y') return;
      const [x, z] = this.tileCenter(a, c, r);
      (ch === 'b' ? limbs : decks).push([x, a.h2![r][c] - 0.12, z]);
    }));
    g.add(instanced(new THREE.BoxGeometry(1, 0.24, 1), leaf, decks), instanced(new THREE.BoxGeometry(1, 0.24, 1), wood, limbs));
  }

  /** Flora/relevo low-poly do bioma: substitui parte das rochas e enfeita o horizonte. */
  private buildFlora(g: THREE.Group, biome: Biome, pts: { x: number; y: number; z: number; s: number }[], c1: THREE.Color, c2: THREE.Color, rand: () => number): void {
    if (!pts.length) return;
    const FOLIAGE = [0x3fbf8f, 0xc04f9f, 0xd9862f, 0x6fcf4f, 0x4f8fdf];
    const leaf = FOLIAGE[Math.floor(rand() * FOLIAGE.length)];
    const GLOW = [0x7affc0, 0xff7ad0, 0x7ab8ff, 0xffd27a];
    const glowCol = GLOW[Math.floor(rand() * GLOW.length)];
    type Part = { geo: THREE.BufferGeometry; m: THREE.Material; y: (h: number) => number; sy: (h: number) => number; sxz?: number; dx?: number };
    const flat = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => mat(color, { flatShading: true, roughness: 0.8, ...o });
    let parts: Part[];
    switch (biome) {
      case 'floresta':
        parts = [
          { geo: new THREE.CylinderGeometry(0.07, 0.11, 1, 5), m: flat(0x5a3a2a), y: (h) => h / 2, sy: (h) => h },
          { geo: new THREE.IcosahedronGeometry(0.55, 0), m: flat(leaf, { roughness: 0.7 }), y: (h) => h + 0.25, sy: () => 0.9 },
          { geo: new THREE.IcosahedronGeometry(0.38, 0), m: flat(new THREE.Color(leaf).offsetHSL(0, 0, 0.08).getHex()), y: (h) => h + 0.7, sy: () => 0.9, dx: 0.12 },
        ];
        break;
      case 'fungos':
        parts = [
          { geo: new THREE.CylinderGeometry(0.08, 0.14, 1, 6), m: flat(0xe8dcc8), y: (h) => h / 2, sy: (h) => h },
          { geo: new THREE.SphereGeometry(0.55, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), m: flat(glowCol, { emissive: glowCol, emissiveIntensity: 0.55 }), y: (h) => h - 0.05, sy: () => 0.8 },
        ];
        break;
      case 'gelo':
        parts = [
          { geo: new THREE.ConeGeometry(0.3, 1, 5), m: flat(0xcfeaff, { emissive: 0x2a5a8a, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.1 }), y: (h) => h * 0.9, sy: (h) => h * 1.8 },
          { geo: new THREE.ConeGeometry(0.18, 1, 5), m: flat(0xe8f6ff, { roughness: 0.2 }), y: (h) => h * 0.45, sy: (h) => h * 0.9, dx: 0.28 },
        ];
        break;
      case 'obsidiana':
        parts = [
          { geo: new THREE.ConeGeometry(0.26, 1, 4), m: flat(0x17131c, { roughness: 0.2, metalness: 0.6 }), y: (h) => h * 0.75, sy: (h) => h * 1.5 },
          { geo: new THREE.OctahedronGeometry(0.12, 0), m: glow(0xff6a20, 1.8), y: () => 0.08, sy: () => 0.5, dx: 0.22 },
        ];
        break;
      case 'enxofre':
        parts = [
          { geo: new THREE.OctahedronGeometry(0.3, 0), m: flat(0xe8d84a, { emissive: 0x6a5a00, emissiveIntensity: 0.4, roughness: 0.4 }), y: (h) => h * 0.5, sy: (h) => h * 1.6 },
          { geo: new THREE.OctahedronGeometry(0.18, 0), m: flat(0xf3e98a, { roughness: 0.4 }), y: (h) => h * 0.3, sy: (h) => h, dx: 0.26 },
        ];
        break;
      case 'cristais': {
        const cc = rand() < 0.5 ? 0xa98bff : 0x5af0ff;
        parts = [
          { geo: new THREE.OctahedronGeometry(0.28, 0), m: flat(cc, { emissive: cc, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.2 }), y: (h) => h * 0.65, sy: (h) => h * 3 },
          { geo: new THREE.OctahedronGeometry(0.17, 0), m: flat(cc, { emissive: cc, emissiveIntensity: 0.7, roughness: 0.15 }), y: (h) => h * 0.35, sy: (h) => h * 1.8, dx: 0.3 },
        ];
        break;
      }
      default: // mesas: colunas de rocha com topo plano
        parts = [
          { geo: new THREE.CylinderGeometry(0.42, 0.58, 1, 6), m: flat(new THREE.Color(c2).lerp(c1, 0.25).getHex()), y: (h) => (h * 1.4) / 2, sy: (h) => h * 1.4 },
          { geo: new THREE.CylinderGeometry(0.5, 0.44, 0.22, 6), m: flat(new THREE.Color(c1).lerp(c2, 0.3).getHex()), y: (h) => h * 1.4 + 0.1, sy: () => 1 },
        ];
    }
    const o = new THREE.Object3D();
    const meta = pts.map((p) => ({ ...p, h: (0.9 + rand() * 0.8) * p.s, rot: rand() * Math.PI * 2, tilt: (rand() - 0.5) * 0.12 }));
    for (const part of parts) {
      const mesh = new THREE.InstancedMesh(part.geo, part.m, meta.length);
      meta.forEach((p, i) => {
        const dx = (part.dx ?? 0) * p.s;
        o.position.set(p.x + Math.cos(p.rot) * dx, p.y + part.y(p.h), p.z + Math.sin(p.rot) * dx);
        o.rotation.set(p.tilt, p.rot, p.tilt * 0.6);
        const sxz = (part.sxz ?? 1) * p.s;
        o.scale.set(sxz, part.sy(p.h), sxz);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      g.add(mesh);
    }
  }

  /** Objetos dos desafios novos: meteoros, casulos de esporos e poeira da tempestade. */
  private buildChallengeFx(a: Area, info: SurfaceInfo, rand: () => number): void {
    const g = a.group;
    if (info.challenge === 'meteors' && this.hazardField) {
      // borda da cratera
      const [fx, fz] = this.tileCenter(a, ...this.hazardField);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.35, 4, 28), mat(new THREE.Color(info.ground2).multiplyScalar(0.7).getHex(), { flatShading: true, roughness: 1 }));
      rim.rotation.x = Math.PI / 2;
      rim.scale.z = 0.5;
      rim.position.set(fx, 0, fz);
      rim.userData.noShadow = true;
      g.add(rim);
      for (let i = 0; i < 6; i++) {
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0, depthWrite: false });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.05, 24), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.visible = false;
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mat(0x3a2a22, { flatShading: true, emissive: 0xff6a20, emissiveIntensity: 1.4 }));
        rock.visible = false;
        g.add(ring, rock);
        this.meteors.push({ ring, ringMat, rock, x: 0, z: 0, t: -1, sx: 0, sz: 0 });
      }
      this.impactLight = new THREE.PointLight(0xffa050, 0, 9);
      g.add(this.impactLight);
      this.meteorCd = 1.5;
    }
    if (info.challenge === 'spores') {
      const col = rand() < 0.5 ? 0x9aff5a : 0xff6ad0;
      for (let r = 0; r < a.H; r++) {
        for (let c = 0; c < a.W; c++) {
          if (a.grid[r][c] !== 'k') continue;
          const [x, z] = this.tileCenter(a, c, r);
          const pg = new THREE.Group();
          const m = mat(col, { flatShading: true, emissive: col, emissiveIntensity: 0.6, roughness: 0.5 });
          const pod = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), m);
          pod.position.y = 0.32;
          pod.scale.set(1, 1.2, 1);
          const stem = cyl(0.05, 0.09, 0.2, mat(0x4a3a2a, { flatShading: true }), 0, 0.1, 0, 5);
          pg.add(pod, stem);
          pg.position.set(x, 0, z);
          const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: col, transparent: true, opacity: 0, depthWrite: false }));
          cloud.position.set(x, 0.6, z);
          cloud.visible = false;
          g.add(pg, cloud);
          this.pods.push({ x, z, g: pg, mat: m, state: 'idle', t: rand() * 3, cloud });
        }
      }
    }
    if (info.challenge === 'storm') {
      const n = 900;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) pos.set([(rand() - 0.5) * 30, rand() * 4, (rand() - 0.5) * 30], i * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color(info.ground).lerp(new THREE.Color(0xffffff), 0.3), size: 0.09, transparent: true, opacity: 0, depthWrite: false }));
      this.dust.frustumCulled = false;
      g.add(this.dust);
      const an = rand() * Math.PI * 2;
      this.stormDir.set(Math.cos(an), Math.sin(an));
      this.stormT = 0;
      this.stormWarned = false;
    }
  }

  /** Meteoros caem na cratera (e às vezes perto de você): o círculo vermelho avisa onde. */
  private updateMeteors(dt: number): void {
    if (!this.meteors.length || !this.hazardField) return;
    const a = this.cur;
    const FALL = 1.7;
    this.meteorCd -= dt;
    const [fx, fz] = this.tileCenter(a, ...this.hazardField);
    const inField = Math.hypot(this.pos.x - fx, this.pos.z - fz) < 9;
    if (this.meteorCd <= 0) {
      const free = this.meteors.find((m) => m.t < 0);
      if (free) {
        let x = 0;
        let z = 0;
        for (let k = 0; k < 20; k++) {
          const nearPlayer = inField && Math.random() < 0.4;
          const ang = Math.random() * Math.PI * 2;
          const d = nearPlayer ? Math.random() * 1.6 : Math.random() * 6.5;
          x = (nearPlayer ? this.pos.x : fx) + Math.cos(ang) * d;
          z = (nearPlayer ? this.pos.z : fz) + Math.sin(ang) * d;
          const [c, r] = this.tileOf(a, x, z);
          if (this.walkable(a, c, r)) break;
        }
        free.x = x;
        free.z = z;
        free.t = 0;
        free.sx = (Math.random() - 0.5) * 14;
        free.sz = (Math.random() - 0.5) * 14;
        free.ring.position.set(x, this.hAt(a, ...this.tileOf(a, x, z)) + 0.03, z);
        free.ring.visible = true;
        free.rock.visible = true;
      }
      this.meteorCd = inField ? 0.55 + Math.random() * 0.5 : 0.9 + Math.random() * 0.8;
    }
    if (this.impactLight) this.impactLight.intensity = Math.max(0, this.impactLight.intensity - dt * 30);
    for (const m of this.meteors) {
      if (m.t < 0) continue;
      m.t += dt;
      const k = Math.min(1, m.t / FALL);
      m.ringMat.opacity = 0.25 + 0.5 * k + Math.sin(m.t * 18) * 0.15 * k;
      m.ring.scale.setScalar(1.25 - k * 0.25);
      const gy = m.ring.position.y;
      m.rock.position.set(m.x + m.sx * (1 - k), gy + 22 * (1 - k) * (1 - k) + 0.2, m.z + m.sz * (1 - k));
      m.rock.rotation.x += dt * 6;
      if (k >= 1) {
        m.t = -1;
        m.ring.visible = false;
        m.rock.visible = false;
        if (this.impactLight) {
          this.impactLight.position.set(m.x, gy + 1, m.z);
          this.impactLight.intensity = 14;
        }
        if (Math.hypot(this.pos.x - m.x, this.pos.z - m.z) < 1.1 && this.invuln <= 0) {
          this.invuln = 0.8;
          this.hurt(18, 'Um meteoro caiu em cima de você!');
        }
      }
    }
  }

  /** Casulos incham quando você chega perto e estouram logo depois; voltam a crescer com o tempo. */
  private updatePods(dt: number): void {
    for (const p of this.pods) {
      p.t += dt;
      const d = Math.hypot(this.pos.x - p.x, this.pos.z - p.z);
      const cm = p.cloud.material as THREE.SpriteMaterial;
      if (p.cloud.visible) {
        cm.opacity = Math.max(0, cm.opacity - dt * 1.2);
        p.cloud.scale.setScalar(p.cloud.scale.x + dt * 3);
        if (cm.opacity <= 0) p.cloud.visible = false;
      }
      if (p.state === 'idle') {
        const s = 1 + Math.sin(p.t * 2.2) * 0.05;
        p.g.scale.setScalar(Math.min(1, p.g.scale.x + dt) * s);
        p.mat.emissiveIntensity = 0.5 + Math.sin(p.t * 2.2) * 0.2;
        if (d < 1.25) {
          p.state = 'swell';
          p.t = 0;
        }
      } else if (p.state === 'swell') {
        const k = Math.min(1, p.t / 0.9);
        p.g.scale.setScalar(1 + k * 0.6 + Math.sin(p.t * 40) * 0.04 * k);
        p.mat.emissiveIntensity = 0.6 + k * 2.4;
        if (k >= 1) {
          p.state = 'gone';
          p.t = 0;
          p.g.visible = false;
          p.cloud.visible = true;
          p.cloud.scale.setScalar(1.2);
          cm.opacity = 0.85;
          if (d < 1.7 && this.invuln <= 0) {
            this.invuln = 0.8;
            this.hurt(20, 'Um casulo de esporos estourou perto de você!');
          }
        }
      } else if (p.t > 10 && d > 2.5) {
        p.state = 'idle';
        p.t = 0;
        p.g.visible = true;
        p.g.scale.setScalar(0.05);
      }
    }
  }

  /** Tempestade de poeira: escurece, empurra e desgasta o traje de quem não está abrigado. */
  private updateStorm(dt: number): void {
    if (!this.dust) return;
    const CALM = 10;
    const WARN = 2.2;
    const BLOW = 4.5;
    this.stormT = (this.stormT + dt) % (CALM + WARN + BLOW);
    const t = this.stormT;
    const warn = t > CALM && t <= CALM + WARN;
    const blow = t > CALM + WARN;
    const k = blow ? 1 : warn ? (t - CALM) / WARN : 0;
    if (warn && !this.stormWarned) {
      this.stormWarned = true;
      this.hooks.notify('≈ Tempestade chegando! Fique colado a uma rocha até o vento passar.', 'bad');
    }
    if (!warn && !blow) this.stormWarned = false;
    // partículas de poeira acompanham o astronauta e correm com o vento
    const dm = this.dust.material as THREE.PointsMaterial;
    dm.opacity = k * 0.75;
    this.dust.visible = k > 0.01;
    if (this.dust.visible) {
      const arr = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
      const sp = (4 + k * 14) * dt;
      for (let i = 0; i < arr.count; i++) {
        let x = arr.getX(i) + this.stormDir.x * sp;
        let z = arr.getZ(i) + this.stormDir.y * sp;
        if (x > 15) x -= 30; else if (x < -15) x += 30;
        if (z > 15) z -= 30; else if (z < -15) z += 30;
        arr.setXYZ(i, x, arr.getY(i), z);
      }
      arr.needsUpdate = true;
      this.dust.position.set(this.pos.x, this.playerY, this.pos.z);
    }
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog && this.baseFog) {
      fog.near = THREE.MathUtils.lerp(this.baseFog.near, 1.5, k);
      fog.far = THREE.MathUtils.lerp(this.baseFog.far, 11, k);
    }
    if (!blow) return;
    // abrigo: alguma rocha (ou paredão mais alto) colada no seu tile
    const a = this.cur;
    const [pc, pr] = this.tileOf(a, this.pos.x, this.pos.z);
    const h0 = this.hAt(a, pc, pr);
    let shelter = false;
    for (let dr = -1; dr <= 1 && !shelter; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const ch = a.grid[pr + dr]?.[pc + dc];
        if (ch === '#' || ch === 'P' || this.hAt(a, pc + dc, pr + dr) > h0 + 0.5) { shelter = true; break; }
      }
    }
    if (shelter) return;
    this.hurt(9 * dt);
    const nx = this.pos.x + this.stormDir.x * 0.9 * dt;
    const nz = this.pos.z + this.stormDir.y * 0.9 * dt;
    if (!this.blocked(nx, nz)) this.pos.set(nx, 0, nz);
  }

  private addGeyser(g: THREE.Group, x: number, z: number, c: number, r: number, phase: number): void {
    const lava = this.surface?.liquid === 'lava';
    const crater = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.1, 8, 18), mat(0x2a2522, { roughness: 1 }));
    crater.rotation.x = Math.PI / 2;
    crater.position.set(x, 0.02, z);
    const vent = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), glow(lava ? 0xff5a10 : 0x9fd8ff, 0.6));
    vent.rotation.x = -Math.PI / 2;
    vent.position.set(x, 0.015, z);
    const colMat = new THREE.MeshStandardMaterial({
      color: lava ? 0xff7a30 : 0xe8f4ff, emissive: lava ? 0xff4a10 : 0x6a8aa0, emissiveIntensity: lava ? 1.6 : 0.4,
      transparent: true, opacity: 0.75, depthWrite: false,
    });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 1, 12, 1, true), colMat);
    col.position.set(x, 0.5, z);
    col.visible = false;
    if (!this.geyserLights.length) {
      for (let i = 0; i < 2; i++) {
        const l = new THREE.PointLight(lava ? 0xff6a20 : 0xbfe6ff, 0, 5);
        g.add(l);
        this.geyserLights.push(l);
      }
    }
    g.add(crater, vent, col);
    this.geysers.push({ c, r, x, z, phase, col, vent: vent.material as THREE.MeshStandardMaterial, glowI: 0 });
  }

  sync(s: ShipSync): void {
    for (const st of this.stations) {
      const up = STATION_UPGRADE[st.id];
      const lvl = up ? s.levels[up] ?? 0 : 0;
      st.pips.forEach((p, i) => {
        (p.material as THREE.MeshStandardMaterial).emissiveIntensity = i < lvl ? 2.2 : 0.08;
      });
      const broken = s.faults.some((f) => f.station === st.id);
      st.marker.visible = s.ready.has(st.id) && !broken;
      st.label.classList.toggle('ready', s.ready.has(st.id) && !broken);
      st.label.classList.toggle('fault', broken);
      this.setFaultFx(st, broken);
    }
    this.alarmEl.innerHTML = s.faults.map((f) => `<div>⚠︎ ${f.text}</div>`).join('');
    this.alarmEl.style.display = s.faults.length ? 'block' : 'none';
    const armor = s.levels.blindagem ?? 0;
    this.armorPlates.forEach((p, i) => { p.visible = i < armor * 4; });
    if (this.dish) this.dish.visible = (s.levels.coletor ?? 0) > 0;
    const robo = s.levels.robo ?? 0;
    if (this.robot) {
      this.robot.visible = robo > 0;
      this.robotParts.forEach((parts, i) => parts.forEach((o) => { o.visible = robo > i; }));
      if (robo > 0 && !this.robotFree) this.freeRobot();
      this.robotLabel.innerHTML = `<span>⚙︎</span>${s.robotName.replace(/[<>&]/g, '')}`;
      if (this.robotSkin !== s.robotSkin) {
        this.robotSkin = s.robotSkin;
        const orange = s.robotSkin === 'laranja';
        this.robotBodyMat.color.setHex(orange ? 0xf1efe8 : 0xe0b040);
        this.robotHeadMat.color.setHex(orange ? 0xf0781e : 0xe0b040);
      }
    }
    this.player.setNokio(!!s.nokio);
    if (this.scope) this.scope.scale.set(1, 0.6 + (s.levels.telescopio ?? 0) * 0.35, 1);
    if (this.damage) this.damage.visible = s.hullDamaged;
    const color = new THREE.Color(s.starColor ?? '#9aa8c8');
    (this.sun.material as THREE.SpriteMaterial).color.copy(color);
    this.sun.visible = !!s.starColor && !s.blackHole;
    this.hole.visible = s.blackHole;
    this.sunLight.color.copy(color).lerp(new THREE.Color(0xffffff), 0.5);
    this.sunLight.intensity = s.starColor ? 2.0 : 0.8;
    this.surfSun?.color.copy(this.sunLight.color);
    const key = `${s.systemKey}:${s.planets.length}:${s.anomalyColor ?? ''}`;
    if (key !== this.planetKey) {
      this.planetKey = key;
      this.buildPlanets(s.planets);
      if (s.anomalyColor) this.planets.add(this.anomalyMesh(s.anomalyColor));
    }
  }

  /** Planeta com superfície procedural girando; a luz do sol vai embutida nos vértices (sem custo de luz na cena). */
  private planetMesh(p: DistantPlanet, r: number, big = false): THREE.Group {
    const lit = (geo: THREE.BufferGeometry, f: (l: number) => number) => {
      const pos = geo.getAttribute('position');
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const len = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)) || 1;
        cols.fill(f((pos.getX(i) * this.sunDir.x + pos.getY(i) * this.sunDir.y + pos.getZ(i) * this.sunDir.z) / len), i * 3, i * 3 + 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return geo;
    };
    const tex = new THREE.CanvasTexture(planetCanvas(p, big ? 768 : 256));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    const body = new THREE.Mesh(
      lit(new THREE.SphereGeometry(r, big ? 64 : 40, big ? 40 : 24), (l) => 0.05 + 1.05 * THREE.MathUtils.smoothstep(l, -0.18, 0.95)),
      new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, fog: false }),
    );
    body.userData.spin = p.gas ? 0.006 : 0.0025;
    const holder = new THREE.Group();
    holder.add(body);
    // atmosfera: casca maior, vista só pela borda
    if (p.gas || ['terrestre', 'oceanico', 'toxico', 'estufa'].includes(p.kind)) {
      const color = new THREE.Color(p.kind === 'terrestre' || p.kind === 'oceanico' ? '#7ab8ff' : p.c1);
      for (const [k, o] of [[1.025, 0.3], [1.055, 0.14]]) {
        const shell = new THREE.Mesh(
          lit(new THREE.SphereGeometry(r * k, 40, 24), (l) => Math.max(0, l * 0.8 + 0.3)),
          new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: o, side: THREE.BackSide, blending: THREE.AdditiveBlending, fog: false, depthWrite: false }),
        );
        holder.add(shell);
      }
    }
    if (p.rings) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.35, r * 2.1, 72, 1), new THREE.MeshBasicMaterial({ map: ringTexture(), color: new THREE.Color(p.c1).lerp(new THREE.Color(0xe6d2aa), 0.5), transparent: true, opacity: 0.85, side: THREE.DoubleSide, fog: false, depthWrite: false }));
      ring.rotation.x = Math.PI / 2 - 0.35;
      holder.add(ring);
    }
    return holder;
  }

  /** Libera um planeta do céu (a textura do corpo é só dele; a dos anéis é compartilhada). */
  private disposePlanet(o: THREE.Object3D): void {
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      mesh.geometry?.dispose();
      const mm = mesh.material as THREE.MeshBasicMaterial | undefined;
      if (mesh.userData.spin && mm?.map) mm.map.dispose();
      mm?.dispose();
    });
  }

  /** Na superfície de uma lua, o planeta-mãe ocupa um bom pedaço do céu. */
  private buildSkyGiant(parent?: DistantPlanet): void {
    if (this.skyGiant) {
      this.scene.remove(this.skyGiant);
      this.disposePlanet(this.skyGiant);
      this.skyGiant = null;
    }
    if (!parent) return;
    const r = parent.gas ? 150 : 85;
    this.skyGiant = this.planetMesh(parent, r, true);
    const az = Math.atan2(this.sunDir.x, this.sunDir.z) + 2.3;
    const el = 0.2;
    this.giantDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(640);
    this.skyGiant.rotation.z = 0.25;
    this.skyGiant.visible = false;
    this.scene.add(this.skyGiant);
  }

  /** Anomalia no céu: brilho e anéis girando (vista do casco ou de mundos sem ar). */
  private anomalyMesh(color: string): THREE.Group {
    const g = new THREE.Group();
    const c = new THREE.Color(color);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    spr.scale.set(140, 140, 1);
    g.add(spr);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(22 + i * 12, 1.2, 4, 40, Math.PI * 1.5), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7 - i * 0.15, fog: false, depthWrite: false }));
      ring.rotation.set(0.4 + i * 0.5, i, 0);
      ring.userData.spin = 0.15 + i * 0.1;
      g.add(ring);
    }
    const sunAz = Math.atan2(this.sunDir.x, this.sunDir.z);
    const at = (el: number) => new THREE.Vector3(Math.sin(sunAz - 1.4) * Math.cos(el), Math.sin(el), Math.cos(sunAz - 1.4) * Math.cos(el)).multiplyScalar(560);
    g.userData.out = at(-0.45);
    g.userData.surf = at(0.25);
    g.userData.anomaly = true;
    g.position.copy(this.area === 'surf' ? g.userData.surf : g.userData.out);
    return g;
  }

  /** Planetas low-poly do sistema, pendurados no céu longe da nave. */
  private buildPlanets(list: DistantPlanet[]): void {
    for (const o of [...this.planets.children]) {
      this.planets.remove(o);
      this.disposePlanet(o);
    }
    if (!list.length) return;
    const sunAz = Math.atan2(this.sunDir.x, this.sunDir.z);
    const n = list.length;
    list.forEach((p, i) => {
      const r = 10 + p.size * (p.gas ? 2.8 : 2.4);
      const holder = this.planetMesh(p, r);
      // espalha pelo céu, longe da direção do sol
      const az = sunAz + Math.PI * 0.35 + (i + 0.5) * ((Math.PI * 1.3) / n);
      const d = 520 - (i % 3) * 60;
      const at = (el: number) => new THREE.Vector3(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
      // no espaço também há planetas "abaixo" do casco (visíveis com a câmera de cima)
      holder.userData.out = at(i % 2 ? -0.35 - ((i * 0.29) % 1) * 0.35 : 0.05 + ((i * 0.37) % 1) * 0.25);
      holder.userData.surf = at(0.08 + ((i * 0.37) % 1) * 0.3);
      holder.position.copy(this.area === 'surf' ? holder.userData.surf : holder.userData.out);
      this.planets.add(holder);
    });
  }

  /** Buraco negro giratório no céu: horizonte escuro, disco de acreção e anel de luz curvada. */
  private buildHole(): THREE.Group {
    const g = new THREE.Group();
    const noFog = { fog: false, depthWrite: false } as const;
    const tex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const x = c.getContext('2d')!;
      const gr = x.createRadialGradient(128, 128, 40, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,250,225,1)');
      gr.addColorStop(0.25, 'rgba(255,200,120,0.95)');
      gr.addColorStop(0.6, 'rgba(255,130,50,0.5)');
      gr.addColorStop(1, 'rgba(255,90,30,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, 256, 256);
      // estrias do disco
      x.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 40; i++) {
        x.strokeStyle = `rgba(0,0,0,${0.08 + Math.random() * 0.2})`;
        x.lineWidth = 1 + Math.random() * 3;
        x.beginPath();
        x.arc(128, 128, 45 + Math.random() * 80, 0, Math.PI * 2);
        x.stroke();
      }
      return new THREE.CanvasTexture(c);
    })();
    const diskMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...noFog });
    // disco inclinado (quase de lado)
    this.holeDisk = new THREE.Mesh(new THREE.RingGeometry(34, 120, 96, 1), diskMat);
    const tilt = new THREE.Group();
    tilt.rotation.x = -Math.PI / 2 + 0.16;
    tilt.add(this.holeDisk);
    // anel de fótons: a parte de trás do disco, curvada por cima e por baixo do horizonte
    const halo = new THREE.Mesh(new THREE.RingGeometry(31, 46, 96, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, ...noFog }));
    const glowSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffa050, blending: THREE.AdditiveBlending, ...noFog }));
    glowSpr.scale.set(420, 420, 1);
    const horizon = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
    horizon.position.z = 0.5;
    glowSpr.renderOrder = -3;
    halo.renderOrder = -2;
    tilt.renderOrder = -2;
    horizon.renderOrder = -1;
    g.add(glowSpr, halo, tilt, horizon);
    g.visible = false;
    return g;
  }

  /** Depois de construído, o robô sai da bancada e passeia pela nave. */
  private freeRobot(): void {
    const a = this.areas.in;
    a.group.attach(this.robot);
    this.robot.rotation.set(0, 0, 0);
    this.robot.scale.setScalar(1.15);
    this.robotFree = true;
    this.robotWait = 1.5;
    this.robotPath = [];
  }

  private updateRobot(dt: number): void {
    const a = this.areas.in;
    const p = this.robot.position;
    if (this.robotPath.length === 0) {
      this.robotWait -= dt;
      this.robotHeading += dt * 0.6; // olha em volta
      this.robot.rotation.y = this.robotHeading;
      if (this.robotWait > 0) return;
      this.robotPath = this.robotRoute();
      this.robotWait = 2 + Math.random() * 4;
      return;
    }
    // espera o astronauta passar
    if (this.area === 'in' && Math.hypot(this.pos.x - p.x, this.pos.z - p.z) < 0.75) return;
    const [c, r] = this.robotPath[0];
    const [tx, tz] = this.tileCenter(a, c, r);
    const dx = tx - p.x;
    const dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.06) {
      this.robotPath.shift();
      return;
    }
    const want = Math.atan2(dx, dz);
    let diff = want - this.robotHeading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.robotHeading += diff * Math.min(1, dt * 7);
    this.robot.rotation.y = this.robotHeading;
    const step = Math.min(d, dt * 1.1);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
  }

  /** Escolhe um passeio: um ponto aleatório da nave ou de volta para a base de recarga. */
  private robotRoute(): [number, number][] {
    const a = this.areas.in;
    const [c0, r0] = this.tileOf(a, this.robot.position.x, this.robot.position.z);
    const W = a.W;
    const prev = new Map<number, number>([[r0 * W + c0, -1]]);
    const q: [number, number][] = [[c0, r0]];
    const reach: number[] = [];
    while (q.length) {
      const [c, r] = q.shift()!;
      reach.push(r * W + c);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc;
        const nr = r + dr;
        const k = nr * W + nc;
        if (prev.has(k) || !this.walkable(a, nc, nr)) continue;
        prev.set(k, r * W + c);
        q.push([nc, nr]);
      }
    }
    // às vezes volta para perto da bancada; senão, passeia até 9 tiles
    const bench = this.stations.find((s) => s.id === 'workbench');
    let goal = -1;
    if (bench && Math.random() < 0.3) {
      const [bc, br] = this.tileOf(a, bench.center.x, bench.center.z + 1);
      if (prev.has(br * W + bc)) goal = br * W + bc;
    }
    if (goal < 0) {
      const near = reach.filter((k) => {
        const c = k % W;
        const r = Math.floor(k / W);
        const dd = Math.abs(c - c0) + Math.abs(r - r0);
        return dd >= 3 && dd <= 9;
      });
      if (!near.length) return [];
      goal = near[Math.floor(Math.random() * near.length)];
    }
    const path: [number, number][] = [];
    for (let k = goal; k !== -1 && k !== r0 * W + c0; k = prev.get(k)!) path.unshift([k % W, Math.floor(k / W)]);
    return path;
  }

  /** Faíscas e luz vermelha piscando numa estação avariada. */
  private setFaultFx(st: StationObj, on: boolean): void {
    let fx = this.faultFx.get(st);
    if (!on) {
      if (fx) {
        st.root.remove(fx.light, fx.flare, ...fx.sparks);
        this.faultFx.delete(st);
      }
      return;
    }
    if (fx) return;
    const light = new THREE.PointLight(0xff3a2a, 10, 7, 1.2);
    light.position.set(0, 1.6, 0.6);
    const sparks: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), glow(i % 3 ? 0xffd27a : 0xffffff, 4));
      sparks.push(sp);
    }
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    flare.position.set(0, 1.4, 0.3);
    flare.scale.set(2.6, 2.6, 1);
    fx = { light, sparks, flare };
    st.root.add(light, flare, ...sparks);
    this.faultFx.set(st, fx);
  }

  resize(): void {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    if (this.composer && this.bloom) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      // bloom em meia resolução: bonito e barato
      this.bloom.resolution.set(w / 2, h / 2);
    }
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 62 : 50;
    this.camera.updateProjectionMatrix();
  }

  // ---------- simulação ----------

  private updateAreaVisibility(): void {
    this.areas.in.group.visible = this.area === 'in';
    this.areas.out.group.visible = this.area === 'out';
    if (this.areas.surf) this.areas.surf.group.visible = this.area === 'surf';
    const surf = this.area === 'surf' ? this.surface : null;
    const sky = surf?.sky ?? null;
    const dark = surf?.dark ?? 0;
    const temp = surf?.tempC ?? 0;
    if (sky) {
      const c = new THREE.Color(sky).multiplyScalar(0.55 * (1 - dark * 0.85));
      if (temp > 200) c.lerp(new THREE.Color(0x5a1a08), Math.min(0.6, (temp - 200) / 400));
      this.scene.background = c;
      this.scene.fog = dark > 0.3 ? new THREE.Fog(c, 6 + (1 - dark) * 16, 20 + (1 - dark) * 55) : new THREE.Fog(c, 22, 75);
    } else {
      const c = new THREE.Color(0x02030a);
      if (surf && temp > 200) c.lerp(new THREE.Color(0x2a0a04), Math.min(0.8, (temp - 200) / 300));
      this.scene.background = c;
      this.scene.fog = surf ? (dark > 0.3 ? new THREE.Fog(c, 7 + (1 - dark) * 18, 22 + (1 - dark) * 70) : new THREE.Fog(c, 40, 110)) : null;
    }
    this.submerged = false;
    this.player.root.rotation.x = 0;
    if (surf?.layout === 'gruta') this.scene.background = new THREE.Color(0x050508);
    const f = this.scene.fog as THREE.Fog | null;
    this.surfaceLook = f ? { bg: (this.scene.background as THREE.Color).clone(), near: f.near, far: f.far } : null;
    this.baseFog = f ? { near: f.near, far: f.far } : null;
    const open = !sky && surf?.layout !== 'gruta';
    this.stars.visible = open;
    this.nebula.visible = open;
    // planetas do sistema: no casco externo e em mundos sem atmosfera
    this.planets.visible = this.area === 'out' || (this.area === 'surf' && open);
    if (this.skyGiant) this.skyGiant.visible = this.area === 'surf' && open;
    for (const pl of this.planets.children) {
      const v = pl.userData[this.area === 'surf' ? 'surf' : 'out'] as THREE.Vector3 | undefined;
      if (v) pl.position.copy(v);
    }
    this.player.setRealShadow(HQ && this.area !== 'in');
    this.scene.environmentIntensity = this.area === 'surf' ? 0.25 * (1 - dark * 0.8) : this.area === 'out' ? 0.45 : 0.35;
    this.headlamp.visible = !!surf && (dark > 0.3 || surf.layout === 'oceano');
    this.zoneEl.textContent = this.zoneName();
  }

  private zoneName(): string {
    if (this.area === 'out') return 'Casco externo · vácuo';
    if (this.area === 'surf') {
      const ch = this.surface?.challengeName;
      const chased = this.aliens.some((al) => al.state === 'chase');
      const dil = this.surface?.dilation;
      const t = this.surface?.tempC;
      return `${this.surface?.name ?? ''}${t !== undefined ? ` · ℃ ${Math.round(t)} °C` : ''}${ch ? ` · ${ch}` : ''} · ${this.oresLeft} depósito(s)${dil ? ` · ⧗ 1 min aqui = ${String(dil).replace('.', ',')} anos na Terra` : ''}${chased ? ' · ◬ PERSEGUIÇÃO' : ''}`;
    }
    const a = this.areas.in;
    const c = Math.floor(this.pos.x - a.ox + a.W / 2);
    const r = Math.floor(this.pos.z - a.oz + a.H / 2);
    return ZONES.find(([, f]) => f(c, r))![0];
  }

  private blocked(x: number, z: number): boolean {
    const a = this.cur;
    const rad = 0.26;
    if (a.g2) return this.blockedLayers(a, x, z, rad);
    if (this.area === 'surf' && this.surface?.layout === 'oceano') {
      const h = this.hAt(a, ...this.tileOf(a, x, z));
      const lvl = this.surface.dive ?? 0;
      if (h < DIVE_LIMIT[lvl] && h < this.hAt(a, ...this.tileOf(a, this.pos.x, this.pos.z))) {
        if (this.time - this.diveWarned > 4) {
          this.diveWarned = this.time;
          this.hooks.notify(lvl ? '≈ Pressão demais para este equipamento: o abismo exige o Módulo de Mergulho nível 2.' : '≈ Fundo demais: você precisa do Módulo de Mergulho (armário da eclusa).', 'info');
        }
        return true;
      }
    }
    for (const [dx, dz] of [[-rad, -rad], [rad, -rad], [-rad, rad], [rad, rad]]) {
      const [c, r] = this.tileOf(a, x + dx, z + dz);
      if (!this.walkable(a, c, r)) return true;
    }
    // penhascos: o degrau é medido pelo centro (de onde estou → para onde vou).
    // Medir pelos cantos podia prender o jogador na borda de um terraço.
    return !this.stepOk(a, this.pos.x, this.pos.z, x, z);
  }

  /** Altura do piso deste tile mais próxima de `ref`, entre o chão e a copa (null = nenhum ao alcance). */
  private floorAt(a: Area, c: number, r: number, ref: number, tol: number): number | null {
    let best: number | null = null;
    const tryH = (h: number) => {
      if (Math.abs(h - ref) <= tol && (best === null || Math.abs(h - ref) < Math.abs(best - ref))) best = h;
    };
    if (this.walkable(a, c, r)) tryH(this.hAt(a, c, r));
    if (a.g2 && DECK.has(a.g2[r]?.[c] ?? ' ')) tryH(a.h2![r][c]);
    return best;
  }

  /** Colisão com duas camadas. Na borda da copa o astronauta para; correndo, ele cai. */
  private blockedLayers(a: Area, x: number, z: number, rad: number): boolean {
    const corners = [[-rad, -rad], [rad, -rad], [-rad, rad], [rad, rad]].map(([dx, dz]) => this.tileOf(a, x + dx, z + dz));
    const [c, r] = this.tileOf(a, x, z);
    if (this.floorAt(a, c, r, this.level, STEP * 1.2) !== null && corners.every(([cc, cr]) => this.floorAt(a, cc, cr, this.level, STEP * 2.4) !== null)) return false;
    const onDeck = this.level > 1.5;
    const over = onDeck && a.g2![r]?.[c] === ' ';
    if (onDeck && this.keys.has('shift')) {
      // perto da borda: pode avançar se os cantos caírem em copa ou em chão livre
      const ok = corners.every(([cc, cr]) => this.floorAt(a, cc, cr, this.level, STEP * 2.4) !== null || (a.g2![cr]?.[cc] === ' ' && this.walkable(a, cc, cr)));
      if (ok && (over || this.floorAt(a, c, r, this.level, STEP * 1.2) !== null)) return false;
    }
    return true;
  }

  /** Atualiza a camada em que o astronauta está; sem piso ao alcance, ele cai no chão. */
  private updateLevel(): void {
    const a = this.cur;
    const [c, r] = this.tileOf(a, this.pos.x, this.pos.z);
    if (!a.g2) {
      this.level = this.hAt(a, c, r);
      return;
    }
    if (this.climbing) return;
    const f = this.floorAt(a, c, r, this.level, STEP * 1.2);
    if (f !== null) this.level = f;
    else if (this.level > 1.5 && this.walkable(a, c, r)) {
      const drop = this.level - this.hAt(a, c, r);
      this.level = this.hAt(a, c, r);
      this.hurt(Math.round(drop * 7 * Math.sqrt(Math.max(0.2, this.surface?.gravity ?? 1))), 'Você despencou da copa! Ande sem correr perto das bordas.');
    }
  }

  /** Entra/sai da água: troca a névoa, o céu e esconde a superfície do mar. */
  private setSubmerged(on: boolean): void {
    if (this.submerged === on) return;
    this.submerged = on;
    if (this.seaMesh) this.seaMesh.visible = !on;
    const f = this.scene.fog as THREE.Fog | null;
    const look = this.surfaceLook;
    if (!f || !look) return;
    const c = on ? new THREE.Color(0x06304f) : look.bg;
    (this.scene.background as THREE.Color).copy(c);
    f.color.copy(c);
    f.near = on ? 2 : look.near;
    f.far = on ? 23 : look.far;
    if (this.surfSun) this.surfSun.intensity *= on ? 0.45 : 1 / 0.45;
    if (!this.surface?.sky) this.stars.visible = this.nebula.visible = !on;
  }

  private faceTo(st: StationObj): void {
    this.heading = Math.atan2(st.center.x - this.pos.x, st.center.z - this.pos.z);
  }

  private findNearest(): StationObj | null {
    let best: StationObj | null = null;
    let bd = 0.8;
    const a = this.cur;
    for (const st of this.stations) {
      if (st.area !== this.area) continue;
      if (a.g2 && st.id !== 'vine' && Math.abs(st.baseY - this.level) > 1.6) continue;
      for (const [c, r] of st.tiles) {
        const [x, z] = this.tileCenter(a, c, r);
        const dx = Math.max(0, Math.abs(this.pos.x - x) - 0.5);
        const dz = Math.max(0, Math.abs(this.pos.z - z) - 0.5);
        const d = Math.hypot(dx, dz);
        if (d < bd) {
          bd = d;
          best = st;
        }
      }
    }
    return best;
  }

  private tileChar(): string {
    const a = this.cur;
    const [c, r] = this.tileOf(a, this.pos.x, this.pos.z);
    return a.grid[r]?.[c] ?? '#';
  }

  private hurt(amount: number, msg?: string): void {
    this.suitHP -= amount;
    if (amount >= 1 || !this.hurtEl.classList.contains('on')) {
      this.hurtEl.classList.add('on');
      clearTimeout((this.hurtEl as unknown as { t?: number }).t);
      (this.hurtEl as unknown as { t?: number }).t = window.setTimeout(() => this.hurtEl.classList.remove('on'), 260);
    }
    if (msg) this.hooks.notify(msg, 'bad');
  }

  /** Perigos da superfície: líquidos, fendas, gêiseres; recarga perto do módulo. */
  private updateHazards(dt: number): void {
    const ch = this.tileChar();
    this.invuln = Math.max(0, this.invuln - dt);
    if (this.falling) {
      this.falling += dt;
      if (this.falling > 0.75) {
        this.falling = 0;
        this.hurt(26, 'Você caiu numa fenda! O cabo de segurança te puxou de volta.');
        this.pos.copy(this.lastSafe);
        this.playerY = this.hAt(this.cur, ...this.tileOf(this.cur, this.pos.x, this.pos.z));
        this.vel.set(0, 0, 0);
      }
    } else if (ch === 'v') {
      this.falling = 0.001;
    } else if (ch === '~') {
      const L = this.surface?.liquid ?? 'water';
      if (this.invuln <= 0) {
        this.hurt(LIQUID_DRAIN[L] * dt);
        if (this.suitHP > 0 && Math.floor((this.suitHP + LIQUID_DRAIN[L] * dt) / 20) !== Math.floor(this.suitHP / 20)) {
          this.hooks.notify(L === 'lava' ? 'A lava está derretendo o traje!' : L === 'acid' ? 'O ácido está corroendo o traje!' : 'A água gelada está congelando o traje.', 'bad');
        }
      }
    } else if (ch === 'z') {
      // vazamento de radiação da estação
      if (this.invuln <= 0) this.hurt(12 * dt);
      if (this.time - this.radWarned > 5) {
        this.radWarned = this.time;
        this.hooks.notify('☢︎ Radiação! O traje está absorvendo a dose. Saia da área iluminada.', 'bad');
      }
    } else if (ch === '.' || ch === 's' || ch === '_') {
      this.lastSafe.copy(this.pos);
    }
    // gêiseres: borbulham, depois explodem por ~1 s
    const [pc, pr] = this.tileOf(this.cur, this.pos.x, this.pos.z);
    for (const gy of this.geysers) {
      const t = (this.time + gy.phase) % 5;
      const warn = t > 3.3 && t <= 4;
      const erupt = t > 4;
      gy.col.visible = warn || erupt;
      const hgt = erupt ? 3.2 + Math.sin(this.time * 30) * 0.2 : 0.35 + Math.random() * 0.15;
      gy.col.scale.set(erupt ? 1 : 0.6, hgt, erupt ? 1 : 0.6);
      gy.col.position.y = hgt / 2;
      gy.vent.emissiveIntensity = erupt ? 2.5 : warn ? 1.2 + Math.random() * 0.6 : 0.4;
      gy.glowI = erupt ? 6 : warn ? 1.2 : 0;
      if (erupt && gy.c === pc && gy.r === pr && this.invuln <= 0) {
        this.invuln = 1.2;
        this.hurt(22, 'Um gêiser explodiu debaixo de você!');
        // arremessa o astronauta para longe do jato
        const ax = this.pos.x - gy.x || 0.01;
        const az = this.pos.z - gy.z || 0.01;
        const d = Math.hypot(ax, az);
        for (let i = 0; i < 6; i++) {
          const nx = this.pos.x + (ax / d) * 0.2;
          const nz = this.pos.z + (az / d) * 0.2;
          if (!this.blocked(nx, nz)) this.pos.set(nx, 0, nz);
        }
      }
    }
    if (this.geyserLights.length) {
      // as luzes vão para os gêiseres ativos mais próximos do astronauta
      const lit = this.geysers.filter((gy) => gy.glowI > 0)
        .sort((p, q) => Math.hypot(p.x - this.pos.x, p.z - this.pos.z) - Math.hypot(q.x - this.pos.x, q.z - this.pos.z));
      this.geyserLights.forEach((l, i) => {
        const gy = lit[i];
        l.intensity = gy ? gy.glowI : 0;
        if (gy) l.position.set(gy.x, 1.2, gy.z);
      });
    }
    // perto do módulo de pouso o traje recarrega; longe dele, frio/calor extremo desgasta
    const lander = this.stations.find((st) => st.id === 'liftoff' || st.id === 'caveExit');
    const nearLander = !!lander && Math.hypot(lander.center.x - this.pos.x, lander.center.z - this.pos.z) < 2.6;
    if (nearLander) {
      this.suitHP = Math.min(100, this.suitHP + dt * 30);
    } else if (this.submerged) {
      // mergulho: o oxigênio acaba; os respiradouros recarregam
      const [vc, vr] = this.tileOf(this.cur, this.pos.x, this.pos.z);
      let air = false;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (this.cur.grid[vr + dr]?.[vc + dc] === 'a') air = true;
      const before = this.suitHP;
      if (air) this.suitHP = Math.min(100, this.suitHP + dt * 28);
      else this.suitHP -= dt * ((this.surface?.dive ?? 0) >= 2 ? 1.3 : 2) * (1 + Math.max(0, -this.level - 3) * 0.18);
      for (const lim of [50, 25]) if (before > lim && this.suitHP <= lim) this.hooks.notify(`≈ Oxigênio em ${lim}%. Procure as bolhas de um respiradouro ou volte à ilha.`, 'bad');
    } else if ((this.surface?.thermal ?? 0) > 0) {
      const before = this.suitHP;
      this.suitHP -= this.surface!.thermal * dt; // desgaste lento: sem flash de dano
      const hot = (this.surface!.tempC ?? 0) > 0;
      if (Math.floor(before / 25) !== Math.floor(this.suitHP / 25) && this.time - this.thermalWarned > 4) {
        this.thermalWarned = this.time;
        this.hooks.notify(hot ? '℃ O calor está sobrecarregando a refrigeração do traje.' : '❄︎ O frio está vencendo os aquecedores do traje.', 'bad');
      }
    }
    this.updateMeteors(dt);
    this.updatePods(dt);
    this.updateStorm(dt);
    this.updateAliens(dt);
    if (this.suitHP <= 0 && !this.breaching) {
      this.breaching = true;
      this.suitHP = 0;
      this.hooks.breach();
    }
  }

  // ---------- alienígenas da superfície ----------

  private spawnAliens(n: number): void {
    this.aliens = [];
    if (n <= 0 || !this.areas.surf) return;
    const a = this.areas.surf;
    let seed = ((this.surface?.seed ?? 1) * 7919) >>> 0 || 1;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    const isRich = (id: StationId) => id === 'oreRich' || id === 'crateRich' || id === 'logterm';
    const deps = this.stations.filter((s) => s.area === 'surf' && (isRich(s.id) || s.id === 'ore' || s.id === 'crate'))
      .sort((x, y) => (isRich(x.id) ? -1 : 0) - (isRich(y.id) ? -1 : 0));
    if (!deps.length) return;
    const tileOk = (c: number, r: number, h: number) => ALIEN_WALK.has(a.grid[r]?.[c] ?? '#') && this.hAt(a, c, r) === h;
    const pickNear = (c0: number, r0: number, h: number, rMin: number, rMax: number): [number, number] | null => {
      for (let i = 0; i < 200; i++) {
        const ang = rnd() * Math.PI * 2;
        const d = rMin + rnd() * (rMax - rMin);
        const c = Math.round(c0 + Math.cos(ang) * d);
        const r = Math.round(r0 + Math.sin(ang) * d);
        if (tileOk(c, r, h)) return [c, r];
      }
      return null;
    };
    for (let i = 0; i < n; i++) {
      const dep = deps[i % deps.length];
      const [dc, dr] = dep.tiles[0];
      const h = this.hAt(a, dc, dr);
      const home = pickNear(dc, dr, h, 2, 3.5);
      if (!home) continue;
      const wps: THREE.Vector3[] = [];
      const reach = this.alienReach(home[0], home[1]);
      for (let k = 0; k < 12 && wps.length < 4; k++) {
        const w = pickNear(home[0], home[1], h, 2, 5.5);
        if (w && reach.has(w[1] * a.W + w[0])) wps.push(new THREE.Vector3(...this.xz3(a, w[0], w[1])));
      }
      if (!wps.length) continue;
      const pos = new THREE.Vector3(...this.xz3(a, home[0], home[1]));
      this.aliens.push(this.buildAlien(a.group, pos, h, wps, rnd() * 6));
    }
  }

  private xz3(a: Area, c: number, r: number): [number, number, number] {
    const [x, z] = this.tileCenter(a, c, r);
    return [x, 0, z];
  }

  private buildAlien(group: THREE.Group, pos: THREE.Vector3, y: number, wps: THREE.Vector3[], phase: number): Alien {
    const kind: AlienSpecies = this.surface?.species ?? 'aranha';
    const spec = ALIEN_SPEC[kind];
    const g = new THREE.Group();
    const legs: THREE.Object3D[] = [];
    let lightCol = 0x7a5aff;
    const eyes = (color: number, pts: [number, number, number][], r = 0.045) => {
      const em = glow(color, 2.6);
      for (const [ex, ey, ez] of pts) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), em);
        e.position.set(ex, ey, ez);
        g.add(e);
      }
    };
    switch (kind) {
      case 'serpente': {
        // corpo segmentado e baixo, cabeça com crista: rápida e de visão estreita
        const skin = mat(0x1f5a52, { flatShading: true, roughness: 0.4, emissive: 0x08261f, emissiveIntensity: 0.5 });
        const belly = mat(0xd8c070, { flatShading: true });
        for (let i = 0; i < 6; i++) {
          const s = 0.3 - i * 0.035;
          const seg = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), i % 2 ? skin : belly);
          seg.position.set(0, 0.3, 0.45 - i * 0.32);
          seg.scale.set(1, 0.75, 1.2);
          g.add(seg);
          legs.push(seg);
        }
        const head = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 5), skin);
        head.rotation.x = Math.PI / 2;
        head.position.set(0, 0.36, 0.85);
        const crest = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.45, 4), glow(0x5affd0, 1.4));
        crest.position.set(0, 0.62, 0.6);
        crest.rotation.x = -0.6;
        g.add(head, crest);
        eyes(0xffe14a, [[-0.1, 0.45, 0.95], [0.1, 0.45, 0.95]]);
        lightCol = 0x5affd0;
        break;
      }
      case 'medusa': {
        // flutua: sino translúcido e tentáculos; enxerga quase em volta toda
        const bell = new THREE.Mesh(new THREE.SphereGeometry(0.55, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0xc05aff, emissive: 0x6a1a9a, emissiveIntensity: 0.9, transparent: true, opacity: 0.8, flatShading: true, roughness: 0.3 }));
        bell.position.y = 1.1;
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), glow(0xff7af0, 2));
        core.position.y = 1.15;
        g.add(bell, core);
        const tm = mat(0xe08aff, { emissive: 0x5a1a7a, emissiveIntensity: 0.6, flatShading: true });
        for (let i = 0; i < 6; i++) {
          const a2 = (i / 6) * Math.PI * 2;
          const pivot = new THREE.Group();
          pivot.position.set(Math.cos(a2) * 0.35, 1.1, Math.sin(a2) * 0.35);
          pivot.add(cyl(0.035, 0.01, 0.85, tm, 0, -0.42, 0, 4));
          g.add(pivot);
          legs.push(pivot);
        }
        eyes(0xfff27a, [[-0.14, 1.2, 0.42], [0.14, 1.2, 0.42]], 0.05);
        lightCol = 0xd05aff;
        break;
      }
      case 'golem': {
        // blocos de gelo empilhados: lento, mas bate forte
        const ice = mat(0xa8d8f0, { flatShading: true, roughness: 0.2, metalness: 0.1, emissive: 0x1a4a7a, emissiveIntensity: 0.4 });
        const dark = mat(0x5a7a9a, { flatShading: true, roughness: 0.5 });
        const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), ice);
        torso.position.y = 1.0;
        torso.scale.set(1.1, 1, 0.8);
        const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 0), dark);
        head.position.set(0, 1.55, 0.1);
        const spikes = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 4), glow(0x7ad8ff, 1.2));
        spikes.position.set(0, 1.5, -0.3);
        spikes.rotation.x = -0.7;
        g.add(torso, head, spikes);
        for (const side of [-1, 1]) {
          const arm = new THREE.Group();
          arm.position.set(side * 0.62, 1.2, 0);
          const fist = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), ice);
          fist.position.y = -0.55;
          arm.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.6, 0.18), dark).translateY(-0.25), fist);
          g.add(arm);
          legs.push(arm);
        }
        for (const side of [-1, 1]) {
          const leg = new THREE.Group();
          leg.position.set(side * 0.25, 0.55, 0);
          leg.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.55, 0.26), dark).translateY(-0.28));
          g.add(leg);
          legs.push(leg);
        }
        eyes(0x5af0ff, [[-0.09, 1.58, 0.32], [0.09, 1.58, 0.32]]);
        lightCol = 0x5ab8ff;
        break;
      }
      case 'salamandra': {
        // quadrúpede de rocha com rachaduras incandescentes
        const rock = mat(0x2a1a14, { flatShading: true, roughness: 0.7, emissive: 0x3a0a00, emissiveIntensity: 0.5 });
        const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), rock);
        body.scale.set(0.9, 0.55, 1.7);
        body.position.y = 0.45;
        const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), rock);
        head.position.set(0, 0.5, 0.75);
        head.scale.set(1, 0.7, 1.3);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.9, 5), rock);
        tail.rotation.x = -Math.PI / 2;
        tail.position.set(0, 0.42, -0.95);
        g.add(body, head, tail);
        for (let i = 0; i < 4; i++) g.add(box(0.06, 0.02, 0.35, glow(0xff6a20, 2), 0, 0.68, 0.35 - i * 0.25));
        const legMat = mat(0x1a100c, { flatShading: true });
        for (let i = 0; i < 4; i++) {
          const side = i < 2 ? -1 : 1;
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.3, 0.42, i % 2 ? -0.35 : 0.35);
          const l = cyl(0.06, 0.04, 0.45, legMat, side * 0.12, -0.18, 0, 5);
          l.rotation.z = side * -0.6;
          pivot.add(l);
          g.add(pivot);
          legs.push(pivot);
        }
        eyes(0xffd23a, [[-0.09, 0.56, 0.95], [0.09, 0.56, 0.95]]);
        lightCol = 0xff6a20;
        break;
      }
      case 'drone': {
        // drone de segurança: caixa flutuante com olho vermelho e rotores
        const shell = mat(0x3a4256, { metalness: 0.7, roughness: 0.35 });
        const body = box(0.55, 0.3, 0.6, shell, 0, 0.9, 0);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), glow(0xff3a3a, 3));
        eye.position.set(0, 0.9, 0.31);
        g.add(body, eye, box(0.7, 0.04, 0.12, mat(0xffc14d, { emissive: 0x553300, emissiveIntensity: 0.5 }), 0, 1.07, 0));
        for (const [dx, dz] of [[-0.38, -0.32], [0.38, -0.32], [-0.38, 0.32], [0.38, 0.32]]) {
          const rot = new THREE.Group();
          rot.position.set(dx, 1.1, dz);
          rot.add(box(0.3, 0.015, 0.05, mat(0x8a94aa, { metalness: 0.8 }), 0, 0, 0), cyl(0.03, 0.03, 0.12, shell, 0, -0.06, 0, 6));
          g.add(rot);
          legs.push(rot);
        }
        lightCol = 0xff3a3a;
        break;
      }
      case 'sentinela': {
        // sentinela de cristal: um núcleo com estilhaços orbitando
        const cm = mat(0xc9a8ff, { emissive: 0x7a5aff, emissiveIntensity: 1.1, flatShading: true, roughness: 0.15 });
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), cm);
        core.position.y = 1.0;
        core.scale.y = 1.4;
        g.add(core);
        for (let i = 0; i < 4; i++) {
          const orb = new THREE.Group();
          orb.position.y = 1.0;
          orb.rotation.y = (i / 4) * Math.PI * 2;
          const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), cm);
          shard.position.set(0.6, Math.sin(i) * 0.2, 0);
          shard.scale.y = 1.8;
          orb.add(shard);
          g.add(orb);
          legs.push(orb);
        }
        eyes(0xffffff, [[0, 1.05, 0.3]], 0.07);
        lightCol = 0xa98bff;
        break;
      }
      default: {
        const skin = mat(0x2a1838, { roughness: 0.45, metalness: 0.2, emissive: 0x1a0828, emissiveIntensity: 0.4 });
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), skin);
        body.scale.set(1, 0.6, 1.45);
        body.position.y = 0.6;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), skin);
        head.position.set(0, 0.72, 0.62);
        eyes(0xff3a5a, [[-0.1, 0.8, 0.84], [0.1, 0.8, 0.84], [0, 0.9, 0.84]]);
        // faixas bioluminescentes nas costas
        for (let i = 0; i < 3; i++) g.add(box(0.5, 0.03, 0.06, glow(0x7a5aff, 1.6), 0, 0.86 - i * 0.02, 0.3 - i * 0.3));
        const legMat = mat(0x1a0f24, { roughness: 0.6 });
        for (let i = 0; i < 6; i++) {
          const side = i < 3 ? -1 : 1;
          const zz = ((i % 3) - 1) * 0.42;
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.35, 0.6, zz);
          const upper = cyl(0.04, 0.035, 0.6, legMat, side * 0.25, 0.05, 0, 6);
          upper.rotation.z = side * -1.1;
          const lower = cyl(0.035, 0.02, 0.7, legMat, side * 0.5, -0.3, 0, 6);
          lower.rotation.z = side * 0.25;
          pivot.add(upper, lower);
          legs.push(pivot);
          g.add(pivot);
        }
        g.add(body, head);
      }
    }
    g.position.copy(pos);
    g.position.y = y;
    // cone de visão desenhado no chão
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    // o setor fica deitado no chão (filho) e o pivô gira com o alienígena
    const sector = new THREE.Mesh(new THREE.CircleGeometry(spec.sight, 24, -Math.PI / 2 - spec.fov, spec.fov * 2), coneMat);
    sector.rotation.x = -Math.PI / 2;
    const cone = new THREE.Group();
    cone.add(sector);
    const markMat = glow(0xffd23a, 2.4);
    const mark = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 4), markMat);
    mark.rotation.x = Math.PI;
    mark.visible = false;
    const light = new THREE.PointLight(lightCol, 1.2, 4);
    light.position.y = 1;
    g.add(light);
    group.add(g, cone, mark);
    return {
      kind, spec, g, legs, pos: pos.clone(), y, heading: phase, state: 'patrol', home: pos.clone(), wps, wp: 0, sus: 0, lost: 0,
      lastSeen: pos.clone(), cd: 0, wait: 0, phase, cone, coneMat, mark, markMat,
      path: [], pathKey: -1, pathT: 0, stuckT: 0,
    };
  }

  private alienFree(al: Alien, x: number, z: number): boolean {
    const a = this.cur;
    for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
      const [c, r] = this.tileOf(a, x + dx, z + dz);
      if (!ALIEN_WALK.has(a.grid[r]?.[c] ?? '#')) return false;
    }
    if (!this.stepOk(a, al.pos.x, al.pos.z, x, z)) return false;
    // eles evitam o módulo de pouso (luzes e motores)
    const lander = this.stations.find((s) => s.id === 'liftoff' || s.id === 'caveExit');
    return !lander || Math.hypot(lander.center.x - x, lander.center.z - z) > 3.4;
  }

  /** Tile onde um alienígena pode pisar (sem contar o degrau). */
  private alienTile(a: Area, c: number, r: number, lander: StationObj | undefined): boolean {
    if (!ALIEN_WALK.has(a.grid[r]?.[c] ?? '#')) return false;
    if (!lander) return true;
    const [x, z] = this.tileCenter(a, c, r);
    return Math.hypot(lander.center.x - x, lander.center.z - z) > 3.4;
  }

  /** Vizinhos acessíveis de um tile (4 direções, respeitando degraus). */
  private alienNeighbors(a: Area, c: number, r: number, lander: StationObj | undefined): [number, number][] {
    const out: [number, number][] = [];
    const h0 = this.hAt(a, c, r);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (!this.alienTile(a, nc, nr, lander)) continue;
      if (Math.abs(this.hAt(a, nc, nr) - h0) > STEP * 1.2) continue;
      out.push([nc, nr]);
    }
    return out;
  }

  /** Todos os tiles que um alienígena alcança a partir de (c, r). */
  private alienReach(c0: number, r0: number): Set<number> {
    const a = this.areas.surf!;
    const lander = this.stations.find((s) => s.id === 'liftoff' || s.id === 'caveExit');
    const seen = new Set<number>([r0 * a.W + c0]);
    const q: [number, number][] = [[c0, r0]];
    while (q.length) {
      const [c, r] = q.shift()!;
      for (const [nc, nr] of this.alienNeighbors(a, c, r, lander)) {
        const k = nr * a.W + nc;
        if (seen.has(k)) continue;
        seen.add(k);
        q.push([nc, nr]);
      }
    }
    return seen;
  }

  /** Caminho (BFS) até o tile alvo; se ele for inalcançável, vai até o tile alcançável mais próximo. */
  private alienPath(c0: number, r0: number, tc: number, tr: number): [number, number][] {
    const a = this.cur;
    const lander = this.stations.find((s) => s.id === 'liftoff' || s.id === 'caveExit');
    const W = a.W;
    const prev = new Map<number, number>([[r0 * W + c0, -1]]);
    const q: [number, number][] = [[c0, r0]];
    let best = r0 * W + c0;
    let bestD = Math.hypot(tc - c0, tr - r0);
    while (q.length) {
      const [c, r] = q.shift()!;
      if (c === tc && r === tr) { best = r * W + c; break; }
      for (const [nc, nr] of this.alienNeighbors(a, c, r, lander)) {
        const k = nr * W + nc;
        if (prev.has(k)) continue;
        prev.set(k, r * W + c);
        const d = Math.hypot(tc - nc, tr - nr);
        if (d < bestD) { bestD = d; best = k; }
        q.push([nc, nr]);
      }
    }
    const path: [number, number][] = [];
    for (let k = best; k !== -1 && k !== r0 * W + c0; k = prev.get(k)!) path.unshift([k % W, Math.floor(k / W)]);
    return path;
  }

  /** Anda em direção a (tx, tz) seguindo um caminho pela grade. Devolve true quando chegou ou ficou preso. */
  private alienMove(al: Alien, tx: number, tz: number, speed: number, dt: number): boolean {
    const a = this.cur;
    const [ac, ar] = this.tileOf(a, al.pos.x, al.pos.z);
    const [tc, tr] = this.tileOf(a, tx, tz);
    let gx = tx;
    let gz = tz;
    if (ac !== tc || ar !== tr) {
      const key = tr * a.W + tc;
      al.pathT -= dt;
      if (key !== al.pathKey || al.pathT <= 0 || !al.path.length) {
        al.path = this.alienPath(ac, ar, tc, tr);
        al.pathKey = key;
        al.pathT = 0.6;
      }
      // descarta tiles já alcançados
      while (al.path.length && al.path[0][0] === ac && al.path[0][1] === ar) al.path.shift();
      if (!al.path.length) {
        // alvo inalcançável e já está o mais perto possível
        al.stuckT = 0;
        return true;
      }
      [gx, gz] = this.tileCenter(a, al.path[0][0], al.path[0][1]);
    }
    const dx = gx - al.pos.x;
    const dz = gz - al.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35 && gx === tx && gz === tz) {
      al.stuckT = 0;
      return true;
    }
    const want = Math.atan2(dx, dz);
    let diff = want - al.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    al.heading += diff * Math.min(1, dt * 6);
    const step = Math.min(d, speed * dt);
    const ox = al.pos.x;
    const oz = al.pos.z;
    const nx = al.pos.x + (dx / (d || 1)) * step;
    const nz = al.pos.z + (dz / (d || 1)) * step;
    if (this.alienFree(al, nx, al.pos.z)) al.pos.x = nx;
    if (this.alienFree(al, al.pos.x, nz)) al.pos.z = nz;
    al.phase += dt * speed * 5;
    // progresso real: deslizar uma fração de milímetro na parede não conta
    const moved = Math.hypot(al.pos.x - ox, al.pos.z - oz);
    if (moved < speed * dt * 0.25) al.stuckT += dt;
    else al.stuckT = Math.max(0, al.stuckT - dt * 2);
    if (al.stuckT > 0.7) {
      // destrava: volta ao centro do próprio tile e recalcula o caminho
      const [cx, cz] = this.tileCenter(a, ac, ar);
      al.pos.x += (cx - al.pos.x) * Math.min(1, dt * 8);
      al.pos.z += (cz - al.pos.z) * Math.min(1, dt * 8);
      al.pathT = 0;
      if (al.stuckT > 1.6) {
        al.stuckT = 0;
        return true;
      }
    }
    return false;
  }

  private alienSees(al: Alien): boolean {
    const a = this.cur;
    const dx = this.pos.x - al.pos.x;
    const dz = this.pos.z - al.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > al.spec.sight) return false;
    // perto do módulo de pouso você está protegido
    const lander = this.stations.find((s) => s.id === 'liftoff' || s.id === 'caveExit');
    if (lander && Math.hypot(lander.center.x - this.pos.x, lander.center.z - this.pos.z) < 2.6) return false;
    const ang = Math.atan2(dx, dz) - al.heading;
    if (d > 1.4 && Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) > al.spec.fov) return false;
    // linha de visão: rochas, o módulo e penhascos bloqueiam
    const [pc, pr] = this.tileOf(a, this.pos.x, this.pos.z);
    const [ac, ar] = this.tileOf(a, al.pos.x, al.pos.z);
    const top = Math.max(this.hAt(a, pc, pr), this.hAt(a, ac, ar)) + 0.3;
    const steps = Math.ceil(d / 0.3);
    for (let i = 1; i < steps; i++) {
      const [c, r] = this.tileOf(a, al.pos.x + (dx * i) / steps, al.pos.z + (dz * i) / steps);
      const ch = a.grid[r]?.[c] ?? '#';
      if (ch === '#' || ch === 'P' || this.hAt(a, c, r) > top) return false;
    }
    return true;
  }

  private updateAliens(dt: number): void {
    for (const al of this.aliens) {
      const seen = this.alienSees(al);
      const d = Math.hypot(this.pos.x - al.pos.x, this.pos.z - al.pos.z);
      al.cd = Math.max(0, al.cd - dt);
      if (seen) al.lastSeen.copy(this.pos);
      const spot = () => {
        al.state = 'chase';
        al.lost = 0;
        this.hooks.notify(`◬ ${al.spec.name} te viu! Corra (Shift) e se esconda atrás das rochas.`, 'bad');
      };
      switch (al.state) {
        case 'patrol': {
          if (al.wait > 0) {
            al.wait -= dt;
            al.heading += dt * 0.9; // olha em volta
          } else {
            const w = al.wps[al.wp];
            if (this.alienMove(al, w.x, w.z, 1.1 * al.spec.speed, dt)) {
              al.wp = (al.wp + 1) % al.wps.length;
              al.wait = 0.8 + Math.random() * 1.2;
            }
          }
          al.sus = seen ? al.sus + dt * (d < 3 ? 3 : 1.4) : Math.max(0, al.sus - dt * 0.4);
          if (al.sus > 0.3) al.state = 'suspect';
          break;
        }
        case 'suspect': {
          const want = Math.atan2(al.lastSeen.x - al.pos.x, al.lastSeen.z - al.pos.z);
          let diff = want - al.heading;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          al.heading += diff * Math.min(1, dt * 4);
          al.sus = seen ? al.sus + dt * (d < 3 ? 3 : 1.5) : al.sus - dt * 0.45;
          if (al.sus >= 1) spot();
          else if (al.sus <= 0) { al.sus = 0; al.state = 'patrol'; }
          break;
        }
        case 'chase': {
          al.lost = seen ? 0 : al.lost + dt;
          const stuck = this.alienMove(al, al.lastSeen.x, al.lastSeen.z, 3.1 * al.spec.speed, dt);
          if (al.lost > 2.2 || (stuck && !seen) || al.pos.distanceTo(al.home) > 15) {
            al.state = 'search';
            al.wait = 2.5;
            al.sus = 0.5;
          }
          if (d < 0.95 && al.cd <= 0) {
            al.cd = 1.3;
            this.hurt(al.spec.dmg, `◬ ${al.spec.name} te atacou!`);
            const kx = (this.pos.x - al.pos.x) / (d || 1);
            const kz = (this.pos.z - al.pos.z) / (d || 1);
            for (let i = 0; i < 5; i++) {
              const nx = this.pos.x + kx * 0.2;
              const nz = this.pos.z + kz * 0.2;
              if (!this.blocked(nx, nz)) this.pos.set(nx, 0, nz);
            }
          }
          break;
        }
        case 'search': {
          const arrived = this.alienMove(al, al.lastSeen.x, al.lastSeen.z, 1.6 * al.spec.speed, dt);
          if (arrived) {
            al.wait -= dt;
            al.heading += dt * 2;
          }
          al.sus = seen ? al.sus + dt * 2 : al.sus - dt * 0.15;
          if (al.sus >= 1) spot();
          else if (al.wait <= 0 || al.sus <= 0) {
            al.state = 'patrol';
            al.sus = 0.1;
            al.wait = 0;
            // volta para o ponto de patrulha mais próximo
            let best = 0;
            al.wps.forEach((w, i) => { if (w.distanceTo(al.pos) < al.wps[best].distanceTo(al.pos)) best = i; });
            al.wp = best;
          }
          break;
        }
      }
      this.drawAlien(al, dt);
    }
  }

  private drawAlien(al: Alien, dt: number): void {
    const a = this.cur;
    const [c, r] = this.tileOf(a, al.pos.x, al.pos.z);
    al.y += (this.hAt(a, c, r) - al.y) * Math.min(1, dt * 10);
    al.g.position.set(al.pos.x, al.y + Math.sin(this.time * 3 + al.phase) * 0.03, al.pos.z);
    al.g.rotation.y = al.heading;
    if (al.kind === 'serpente') {
      // ondula de um lado para o outro
      al.legs.forEach((l, i) => { l.position.x = Math.sin(al.phase * 1.5 - i * 0.9) * 0.14; });
    } else if (al.kind === 'medusa') {
      al.g.position.y += 0.25 + Math.sin(this.time * 1.6 + al.phase) * 0.12;
      al.legs.forEach((l, i) => { l.rotation.x = Math.sin(this.time * 2.4 + i) * 0.3; l.rotation.z = Math.cos(this.time * 2 + i) * 0.2; });
    } else if (al.kind === 'drone' || al.kind === 'sentinela') {
      al.g.position.y += 0.15 + Math.sin(this.time * 2.2 + al.phase) * 0.08;
      al.legs.forEach((l, i) => { l.rotation.y += dt * (al.kind === 'drone' ? 25 : 1.6 + i * 0.1); });
    } else if (al.kind === 'golem') {
      al.legs.forEach((l, i) => { l.rotation.x = Math.sin(al.phase * 0.8 + i * Math.PI) * 0.4; });
    } else {
      al.legs.forEach((l, i) => { l.rotation.x = Math.sin(al.phase + i * 1.7) * 0.35; });
    }
    al.cone.position.set(al.pos.x, al.y + 0.04, al.pos.z);
    al.cone.rotation.y = al.heading;
    const color = al.state === 'chase' ? 0xff3a3a : al.state === 'patrol' ? 0xffd23a : 0xff9a2a;
    al.coneMat.color.setHex(color);
    al.coneMat.opacity = al.state === 'chase' ? 0.3 : al.state === 'patrol' ? 0.13 + al.sus * 0.2 : 0.24;
    al.mark.visible = al.state !== 'patrol';
    al.markMat.emissive.setHex(al.state === 'chase' ? 0xff3a3a : 0xffd23a);
    al.mark.position.set(al.pos.x, al.y + 1.55 + Math.sin(this.time * 6) * 0.06, al.pos.z);
    al.mark.rotation.y += dt * 3;
  }

  private snapCamera(): void {
    this.camPos.copy(this.pos);
  }

  draw(dtMs: number): void {
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const blocked = this.hooks.blocked() || !!this.work || this.fading;

    // movimento relativo à câmera
    let ix = this.joy.x;
    let iy = this.joy.y;
    if (!blocked) {
      if (this.keys.has('w') || this.keys.has('arrowup')) iy += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) iy -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
    } else {
      ix = iy = 0;
    }
    const len = Math.hypot(ix, iy);
    const here = this.area === 'surf' ? this.tileChar() : '.';
    const onIce = here === '_';
    let dx = 0;
    let dz = 0;
    if (len > 0.08 && !this.falling) {
      const k = Math.min(1, len) / len;
      ix *= k;
      iy *= k;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const mx = fx * iy + rx * ix;
      const mz = fz * iy + rz * ix;
      const run = this.keys.has('shift') ? 1.5 : 1;
      const grav = this.area === 'surf' ? Math.max(0.3, this.surface?.gravity ?? 1) : 1;
      const base = this.area === 'out' ? 2.2 : this.area === 'surf' ? 2.8 * THREE.MathUtils.clamp(1 / Math.sqrt(grav), 0.75, 1.35) : 3.3;
      const wet = this.surface?.layout === 'oceano' && this.area === 'surf';
      const wade = wet && this.level < -0.1 ? (this.submerged && (this.surface?.dive ?? 0) >= 2 ? 0.9 : 0.72) : here === '~' ? (this.surface?.liquid === 'water' ? 0.5 : 0.7) : 1;
      const v = base * run * wade * Math.min(1, len);
      dx = mx * v;
      dz = mz * v;
      const target = Math.atan2(mx, mz);
      let diff = target - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 12);
    }
    if (onIce) {
      // gelo: inércia, pouco atrito, difícil de parar
      this.vel.x += (dx - this.vel.x) * Math.min(1, dt * 1.3);
      this.vel.z += (dz - this.vel.z) * Math.min(1, dt * 1.3);
    } else {
      this.vel.set(dx, 0, dz);
    }
    if (this.falling) this.vel.set(0, 0, 0);
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    if (!this.blocked(nx, this.pos.z)) this.pos.x = nx;
    else this.vel.x = 0;
    if (!this.blocked(this.pos.x, nz)) this.pos.z = nz;
    else this.vel.z = 0;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.area === 'surf' && !this.fading) {
      this.updateLevel();
      this.setSubmerged(this.surface?.layout === 'oceano' && this.level < SWIM_H);
    }
    if (this.area === 'surf' && !this.fading && !this.breaching && !this.hooks.blocked()) this.updateHazards(dt);

    // trabalho em andamento
    if (this.work) {
      this.work.t += dt;
      const p = Math.min(1, this.work.t / this.work.dur);
      (this.workEl.querySelector('.sw-bar span') as HTMLElement).style.width = `${p * 100}%`;
      this.workLight.intensity = 1.5 + Math.random() * 3;
      const st = this.work.st;
      if (st) this.workLight.position.set(st.center.x, 1.1, st.center.z);
      if (p >= 1) {
        const done = this.work.done;
        this.work = null;
        this.workLight.intensity = 0;
        this.workEl.classList.remove('on');
        done();
      }
    }

    this.player.root.position.copy(this.pos);
    if (this.area === 'surf') {
      const ty = here === '~' && !this.cur.g2 ? -0.12 : this.level + (this.submerged ? 0.4 + Math.sin(this.time * 1.8) * 0.12 : 0);
      if (this.climbing) {
        const k = this.work ? Math.min(1, this.work.t / this.work.dur) : 1;
        this.playerY = THREE.MathUtils.lerp(this.climbing.from, this.climbing.to, k);
        this.pos.set(this.climbing.x, 0, this.climbing.z);
        this.player.root.position.copy(this.pos);
      } else if (this.falling) this.playerY -= dt * 7;
      else if (this.submerged || this.playerY - ty > 1.5) this.playerY += THREE.MathUtils.clamp(ty - this.playerY, -dt * 9, dt * 3);
      else this.playerY += (ty - this.playerY) * Math.min(1, dt * 14);
      this.player.root.position.y = this.playerY;
    }
    if (this.area === 'out') this.player.root.position.y = 0.02 + Math.sin(this.time * 1.4) * 0.015;
    // gravidade baixa: o astronauta anda aos pulinhos
    const lowG = this.area === 'surf' && (this.surface?.gravity ?? 1) < 0.7;
    if (lowG && speed > 0.1 && !this.falling) this.player.root.position.y = this.playerY + Math.abs(Math.sin(this.time * 4)) * 0.25;
    this.player.root.rotation.y = this.heading;
    // nadando, o corpo se inclina para a frente
    const lean = this.submerged ? 0.35 + Math.min(1, speed / 2) * 0.75 : 0;
    this.player.root.rotation.order = 'YXZ';
    this.player.root.rotation.x += (lean - this.player.root.rotation.x) * Math.min(1, dt * 6);
    for (const m of this.deckMats) {
      // embaixo das copas elas ficam translúcidas, para dar para ver o astronauta
      const want = this.playerY > 2 ? 1 : 0.2;
      m.opacity += (want - m.opacity) * Math.min(1, dt * 6);
      m.depthWrite = m.opacity > 0.9;
    }
    if (this.bubbles) {
      const p = this.bubbles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const floor = this.bubbles.userData.floor as number[];
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + dt * 1.1;
        p.setY(i, y > -0.2 ? floor[i] + 0.2 : y);
      }
      p.needsUpdate = true;
    }
    this.player.animate(dt, speed, !!this.work, this.area !== 'in');

    // câmera
    this.camPos.lerp(this.pos, Math.min(1, dt * 8));
    const cp = Math.cos(this.pitch);
    const target = new THREE.Vector3(this.camPos.x, 1.0 + (this.cur.h && !this.falling ? this.playerY : Math.max(0, this.playerY)), this.camPos.z);
    this.camera.position.set(
      target.x + Math.sin(this.yaw) * this.dist * cp,
      target.y + Math.sin(this.pitch) * this.dist,
      target.z + Math.cos(this.yaw) * this.dist * cp,
    );
    this.camera.lookAt(target);
    this.stars.position.copy(this.camera.position);
    for (const pl of this.skyGiant ? [...this.planets.children, this.skyGiant] : this.planets.children) {
      const body = pl.children[0] as THREE.Mesh;
      const tex = !pl.userData.anomaly && (body.material as THREE.MeshBasicMaterial).map;
      if (tex && body.userData.spin) tex.offset.x = (this.time * body.userData.spin) % 1;
    }
    if (this.liquidMat?.map) this.liquidMat.map.offset.set(this.time * 0.012, this.time * 0.008);
    if (this.seaMesh) {
      const t = (this.seaMesh.material as THREE.MeshStandardMaterial).map;
      t?.offset.set(this.time * 0.015, this.time * 0.01);
    }
    this.updateNpcs(dt);
    this.nebula.position.copy(this.camera.position);
    if (this.skyGiant?.visible) this.skyGiant.position.copy(this.camera.position).add(this.giantDir);
    if (this.planets.visible) {
      this.planets.position.copy(this.camera.position);
      for (const o of this.planets.children) {
        if (!o.userData.anomaly) continue;
        for (const r of o.children) if (r.userData.spin) r.rotation.z += dt * r.userData.spin;
        o.lookAt(this.camera.position);
      }
    }
    if (this.area === 'surf' && this.surfSun?.castShadow) {
      // a sombra acompanha o astronauta (mapa pequeno, sempre nítido)
      this.surfSun.target.position.set(this.pos.x, 0, this.pos.z);
      this.surfSun.position.set(this.pos.x - 20, 30, this.pos.z - 14);
    }
    this.sun.position.copy(this.camera.position).addScaledVector(this.sunDir, 700);
    if (this.hole.visible) {
      this.hole.position.copy(this.camera.position).add(new THREE.Vector3(-0.42, 0.2, -0.88).normalize().multiplyScalar(620));
      this.hole.lookAt(this.camera.position);
      this.holeDisk.rotation.z += dt * 0.05;
    }

    // animações de ambiente
    for (const r of this.reactorRings) r.rotation.z += dt * 0.8;
    if (this.robot?.visible) {
      if (this.robotFree) this.updateRobot(dt);
      else this.robot.rotation.y = Math.sin(this.time * 0.6) * 0.5;
      this.robot.position.y = (this.robotFree ? 0 : 0.06) + Math.abs(Math.sin(this.time * 2)) * 0.015;
    }
    for (const [st, fx] of this.faultFx) {
      const t = this.time;
      const on = Math.sin(t * 9) > 0;
      fx.light.intensity = on ? 12 : 1;
      (fx.flare.material as THREE.SpriteMaterial).opacity = on ? 0.9 : 0.25;
      fx.sparks.forEach((sp, i) => {
        const ph = (t * 1.7 + i * 0.37) % 1;
        const burst = Math.sin(t * 0.9 + st.n) > -0.2;
        sp.visible = burst;
        const a = i * 1.9 + Math.floor(t * 1.7 + i * 0.37) * 2.3;
        sp.position.set(Math.sin(a) * ph * 0.7, 1.3 + ph * 0.5 - ph * ph * 1.6, 0.35 + Math.cos(a) * ph * 0.5);
      });
    }
    for (const f of this.flickers) f.l.intensity = Math.random() < 0.035 ? f.base * 0.15 : f.base * (0.9 + Math.sin(this.time * 13 + f.base) * 0.1);
    for (const b of this.blinkers) b.m.emissiveIntensity = Math.sin(this.time * 2.4 + b.off) > 0.2 ? 2.2 : 0.15;
    const flick = 1.1 + Math.sin(this.time * 7) * 0.08 + (Math.random() < 0.01 ? -0.6 : 0);
    for (const s of this.screens) s.emissiveIntensity = flick;
    if (this.damage?.visible && this.sparkLight) this.sparkLight.intensity = Math.random() < 0.15 ? 2 + Math.random() * 3 : 0.3;
    for (const st of this.stations) {
      if (st.marker.visible) {
        st.marker.position.y = 2.55 + st.baseY + Math.sin(this.time * 3) * 0.08;
        st.marker.rotation.y += dt * 2;
      }
    }

    if (this.liquidMat) this.liquidMat.emissiveIntensity = (this.surface?.liquid === 'lava' ? 1.5 : this.surface?.liquid === 'acid' ? 0.7 : 0.45) + Math.sin(this.time * 2.2) * 0.25;
    if (this.liquidMat && this.surface?.layout === 'ilhas' && this.surface.liquid !== 'lava') this.liquidMat.emissiveIntensity *= 0.45;
    this.o2El.style.display = this.area === 'surf' ? 'flex' : 'none';
    if (this.area === 'surf') {
      const hp = Math.max(0, Math.round(this.suitHP));
      (this.o2El.querySelector('i') as HTMLElement).style.width = `${hp}%`;
      (this.o2El.querySelector('b') as HTMLElement).textContent = `${hp}%`;
      this.o2El.classList.toggle('low', hp < 35);
      (this.o2El.querySelector('span') as HTMLElement).textContent = this.submerged ? 'Oxigênio' : 'Traje';
    }
    this.nearest = blocked && !this.work ? this.nearest : this.findNearest();
    this.zoneEl.textContent = this.zoneName();
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.updateOverlay();
  }

  private updateOverlay(): void {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const v = new THREE.Vector3();
    if (this.robotLabel) {
      const show = this.robotFree && this.robot.visible && this.area === 'in' && this.robot.position.distanceTo(this.pos) < 8;
      if (show) {
        v.set(this.robot.position.x, 1.15, this.robot.position.z).project(this.camera);
        this.robotLabel.style.display = v.z > 1 ? 'none' : 'flex';
        this.robotLabel.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
      } else this.robotLabel.style.display = 'none';
    }
    for (const st of this.stations) {
      const show = st.area === this.area && st.center.distanceTo(this.pos) < 7.5 && (!this.cur.g2 || st.id === 'vine' || Math.abs(st.baseY - this.level) < 2);
      if (!show) {
        st.label.style.display = 'none';
        continue;
      }
      v.set(st.center.x, 2.3 + st.baseY, st.center.z).project(this.camera);
      if (v.z > 1) {
        st.label.style.display = 'none';
        continue;
      }
      st.label.style.display = 'flex';
      st.label.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
      st.label.classList.toggle('near', st === this.nearest);
    }
    const n = this.work ? null : this.nearest;
    if (n && !this.fading) {
      const d = this.hooks.describe(n.id, n.n);
      const coarse = matchMedia('(pointer: coarse)').matches;
      this.promptEl.innerHTML = `${coarse ? '' : '<kbd>E</kbd>'}<div><b>${d.icon} ${d.name}</b><small>${d.sub}</small></div>`;
      this.promptEl.classList.toggle('dim', !d.ok);
      this.promptEl.classList.add('on');
      this.useBtn.classList.add('on');
    } else {
      this.promptEl.classList.remove('on');
      this.useBtn.classList.remove('on');
    }
  }
}
