import { Galaxy, Star, BlackHole, GALAXY_SIZE, STAR_INFO } from '../core/galaxy';
import { generateSystem, StarSystem, Planet } from '../core/system';
import { addDestinations, MOON_BASE, Moon, STATION_INFO, ANOMALY_INFO } from '../core/destinations';
import { scanPlanet, ScanReading } from '../core/habitability';
import { RNG, hash32, hashString, clamp } from '../core/rng';
import { UPGRADES, UpgradeId, IMPRECISION, TANK, SHIP_FACTOR, ARMOR, PROBE_COST, STEALTH, SUIT_RANGE, SUIT_COMFORT, upgradeDef } from './upgrades';
import { TRANSMISSIONS, Transmission, CLUE_RADIUS } from './messages';
import { rollArrivalEvent, GameEvent, Clue } from './events';
import { EncounterState, rollSystemEncounter, resolveEncounter, EncounterOutcome } from './aliens';
import { ResId, ResBag, RES_IDS, RES_INFO, FaultId, FAULTS, FAULT_IDS, resText } from './resources';
import { progress } from './progress';
import { EVENT_CODEX } from './codex';

export type { Clue } from './events';

export const START_YEAR = 2150;
export const DEADLINE = 100;
export const AGE_START = 34;
export const AGE_MAX = 88;
export const SNAP_RADIUS = 150;
export const LY_PER_UNIT = 10;
const SAVE_KEY = 'wormhole-nova-terra-save-v2';

export function fmtLy(u: number, short = false): string {
  const v = Math.round(u * LY_PER_UNIT);
  return `${v.toLocaleString('pt-BR')} ${short ? 'al' : 'anos-luz'}`;
}

export interface VisitInfo {
  first: number;
  scans: Record<number, number>;
  probed: number[];
  used: Record<string, number>;
  best: number | null;
  estBest: number | null;
}

export interface LogEntry {
  year: number;
  text: string;
  kind: 'jump' | 'info' | 'good' | 'bad' | 'msg';
}

export type EndKind = 'vitoria' | 'agridoce' | 'exposta' | 'prazo' | 'idade' | 'casco' | 'perdido' | 'buraco_negro' | 'floresta' | 'guerra' | 'paralelo';
export type DeclareMode = 'aberta' | 'feixe';

export interface EndInfo {
  kind: EndKind;
  planetName?: string;
  starName?: string;
  habit?: number;
  x?: number;
  y?: number;
  bhName?: string;
  robotName?: string;
  score: number;
}

export interface GameState {
  version: 2;
  seed: number;
  seedText: string;
  pos: { x: number; y: number };
  starId: number | null;
  year: number;
  age: number;
  energy: number;
  materials: number;
  hull: number;
  visibility: number;
  upgrades: Record<UpgradeId, number>;
  visited: Record<number, VisitInfo>;
  clues: Clue[];
  delivered: number[];
  unread: number[];
  log: LogEntry[];
  bhUsed: number[];
  encounter: EncounterState | null;
  hunterNext: number;
  pact: boolean;
  pactOffered: boolean;
  stats: { jumps: number; distance: number; scans: number; probes: number; deepSpace: number; captures: number; encounters: number };
  ended: EndInfo | null;
  /** Robô desce sozinho ao chegar num sistema (senão o jogador escolhe os planetas). */
  robotAuto?: boolean;
  /** Recursos especiais: cristais, gelo e liga alienígena. */
  res: Record<ResId, number>;
  /** Avarias ativas na nave. */
  faults: FaultId[];
  /** Disposição física do astronauta: pousos e mineração cansam; o salto (na criocâmara) recupera. */
  stamina: number;
  /** Nome dado ao robô minerador. */
  robotName?: string;
  /** Segredo: o motor para a velocidade da luz foi construído. */
  lightspeed?: boolean;
  /** Segredo: o jogador já foi avisado de que o projeto foi liberado. */
  lightspeedHint?: boolean;
  /** Segredo de Io: essências de buraco negro guardadas. */
  essence?: number;
  /** Buracos negros de onde já se coletou essência. */
  essenceBh?: number[];
  /** Segredo de Io: Traje Type-Nokio montado na bancada (não conta como upgrade da nave). */
  nokio?: boolean;
  /** Segredo de Io: aviso do projeto já mostrado. */
  nokioHint?: boolean;
}

export interface ActionResult {
  ok: boolean;
  msg: string;
}

export interface JumpPreview {
  dist: number;
  cost: number;
  years: number;
  shipYears: number;
  radius: number;
  nebula: boolean;
  canAfford: boolean;
  bhRisk: number;
  horizonRisk: number;
  bh: BlackHole | null;
}

export interface Capture {
  name: string;
  dmg: number;
  years: number;
  horizon: boolean;
}

export interface JumpResult {
  star: Star | null;
  arrival: { x: number; y: number };
  deviation: number;
  event: GameEvent | null;
  firstVisit: boolean;
  capture: Capture | null;
  encounter: EncounterState | null;
  /** Avarias novas causadas por este salto. */
  newFaults: FaultId[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const fmtNum = (n: number) => String(n).replace('.', ',');
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const irand = (a: number, b: number) => Math.floor(rand(a, b + 1));

export class Game {
  state: GameState;
  galaxy: Galaxy;
  private cache = new Map<number, StarSystem>();
  private listeners = new Set<() => void>();
  onTransmission?: (t: Transmission) => void;
  onEnd?: (e: EndInfo) => void;

  private constructor(state: GameState, galaxy: Galaxy) {
    this.state = state;
    this.galaxy = galaxy;
  }

  // ---------- criação / persistência ----------

  static create(seedText: string): Game {
    const text = seedText.trim() || Math.random().toString(36).slice(2, 8).toUpperCase();
    const seed = hashString(text);
    const galaxy = new Galaxy(seed);
    const home = galaxy.home;
    const upgrades = Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as Record<UpgradeId, number>;
    const state: GameState = {
      version: 2, seed, seedText: text,
      pos: { x: home.x, y: home.y }, starId: home.id,
      year: START_YEAR, age: AGE_START,
      energy: TANK[0], materials: 30, hull: 100, visibility: 5,
      upgrades, visited: {}, clues: [], delivered: [], unread: [], log: [],
      bhUsed: [], encounter: null, hunterNext: 6, pact: false, pactOffered: false,
      stats: { jumps: 0, distance: 0, scans: 0, probes: 0, deepSpace: 0, captures: 0, encounters: 0 },
      ended: null,
      res: { cristal: 0, gelo: 0, liga: 0 }, faults: [], stamina: STAMINA_MAX,
    };
    const g = new Game(state, galaxy);
    g.visit(home.id);
    g.addLog(`Missão Aurora iniciada. Partida do Sistema Solar (${home.x}, ${home.y}).`, 'info');
    g.deliverMessages();
    g.save();
    return g;
  }

  static hasSave(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const s = JSON.parse(raw) as GameState;
      return s.version === 2 && !s.ended;
    } catch {
      return false;
    }
  }

  static load(): Game | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as GameState;
      if (s.version !== 2 || s.ended) return null;
      for (const u of UPGRADES) if (s.upgrades[u.id] === undefined) s.upgrades[u.id] = 0;
      s.res = Object.assign({ cristal: 0, gelo: 0, liga: 0 }, s.res);
      s.faults ??= [];
      s.stamina ??= STAMINA_MAX;
      return new Game(s, new Galaxy(s.seed));
    } catch {
      return null;
    }
  }

  static clearSave(): void {
    localStorage.removeItem(SAVE_KEY);
  }

  save(): void {
    try {
      if (this.state.ended) localStorage.removeItem(SAVE_KEY);
      else localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      /* armazenamento indisponível */
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed(): void {
    this.save();
    progress.check(this);
    for (const fn of this.listeners) fn();
  }

  // ---------- getters ----------

  get energyMax(): number {
    return TANK[this.state.upgrades.tanque];
  }
  get imprecision(): number {
    return IMPRECISION[this.state.upgrades.estabilizador] * (this.hasFault('estabilizador') ? 2 : 1);
  }
  get shipFactor(): number {
    return SHIP_FACTOR[this.state.upgrades.crio];
  }
  get armor(): number {
    return ARMOR[this.state.upgrades.blindagem];
  }
  get stealth(): number {
    return STEALTH[this.state.upgrades.amortecedor];
  }
  get probeCost(): number {
    return PROBE_COST[this.state.upgrades.sondas];
  }
  get scanLevel(): number {
    return this.state.upgrades.scanner;
  }
  get elapsed(): number {
    return this.state.year - START_YEAR;
  }
  get yearsLeft(): number {
    return Math.max(0, DEADLINE - this.elapsed);
  }
  get currentStar(): Star | null {
    return this.state.starId === null ? null : this.galaxy.stars[this.state.starId];
  }
  get currentSystem(): StarSystem | null {
    const s = this.currentStar;
    return s ? this.system(s) : null;
  }
  get currentVisit(): VisitInfo | null {
    return this.state.starId === null ? null : this.state.visited[this.state.starId] ?? null;
  }

  system(star: Star): StarSystem {
    let sys = this.cache.get(star.id);
    if (!sys) {
      sys = generateSystem(star, this.galaxy);
      addDestinations(sys, this.galaxy.seed);
      this.cache.set(star.id, sys);
      if (this.cache.size > 400) {
        const first = this.cache.keys().next().value;
        if (first !== undefined) this.cache.delete(first);
      }
    }
    return sys;
  }

  reading(planet: Planet, level: number): ScanReading {
    return scanPlanet(planet, this.currentStar!.cls, level);
  }

  // ---------- log / tempo / assinatura ----------

  addLog(text: string, kind: LogEntry['kind'] = 'info'): void {
    this.state.log.push({ year: this.state.year, text, kind });
    if (this.state.log.length > 400) this.state.log.shift();
  }

  addVisibility(n: number, useStealth = true): void {
    const v = n > 0 && useStealth ? n * this.stealth : n;
    this.state.visibility = clamp(this.state.visibility + v, 0, 100);
  }

  visibilityLabel(): string {
    const v = this.state.visibility;
    return v < 25 ? 'Baixa' : v < 50 ? 'Moderada' : v < 75 ? 'Alta' : 'Crítica';
  }

  private visit(id: number): boolean {
    if (this.state.visited[id]) return false;
    this.state.visited[id] = { first: this.state.year, scans: {}, probed: [], used: {}, best: null, estBest: null };
    return true;
  }

  advance(years: number, ageFactor = 1): void {
    this.state.year += years;
    this.state.age += years * ageFactor;
    this.state.visibility = Math.max(0, this.state.visibility - years * 2.5);
    this.deliverMessages();
    this.checkEnd();
  }

  private deliverMessages(): void {
    for (const t of TRANSMISSIONS) {
      if (t.at <= this.elapsed && !this.state.delivered.includes(t.id)) {
        this.state.delivered.push(t.id);
        this.state.unread.push(t.id);
        if (t.clueTier !== undefined) {
          const c = this.clueForTier(t.clueTier);
          this.state.clues.push({ kind: 'circle', x: c.x, y: c.y, r: c.r, label: `Kepler-II · pista ${t.clueTier + 1}` });
        }
        this.addLog(`Transmissão recebida: “${t.title}”`, 'msg');
        this.onTransmission?.(t);
      }
    }
  }

  clueForTier(tier: number): { x: number; y: number; r: number } {
    const eden = this.galaxy.edens[0];
    const r = CLUE_RADIUS[tier];
    const rng = new RNG(hash32(this.state.seed, tier, 99));
    const a = rng.range(0, Math.PI * 2);
    const off = rng.range(0, r * 0.55);
    return {
      x: Math.round(clamp(eden.x + Math.cos(a) * off, 0, GALAXY_SIZE)),
      y: Math.round(clamp(eden.y + Math.sin(a) * off, 0, GALAXY_SIZE)),
      r,
    };
  }

  transmissionText(t: Transmission): string {
    if (t.clueTier === undefined) return t.body;
    const c = this.clueForTier(t.clueTier);
    return t.body
      .replace(/\{x\}/g, String(c.x))
      .replace(/\{y\}/g, String(c.y))
      .replace(/\{r\}/g, fmtLy(c.r))
      .replace(/\{sector\}/g, this.galaxy.sectorName(c.x, c.y));
  }

  markRead(id: number): void {
    const i = this.state.unread.indexOf(id);
    if (i >= 0) {
      this.state.unread.splice(i, 1);
      this.changed();
    }
  }

  private checkEnd(): void {
    if (this.state.ended) return;
    if (this.state.hull <= 0) this.finish('casco');
    else if (this.state.age >= AGE_MAX) this.finish('idade');
    else if (this.elapsed >= DEADLINE) this.finish('prazo');
  }

  finish(kind: EndKind, planet?: Planet, extra: Partial<EndInfo> = {}): void {
    if (this.state.ended) return;
    const s = this.state;
    let score = s.stats.scans * 5 + s.stats.probes * 15 + Object.keys(s.visited).length * 10 + s.stats.encounters * 50;
    const info: EndInfo = { kind, score: 0, ...extra };
    if (planet && (kind === 'vitoria' || kind === 'agridoce' || kind === 'exposta')) {
      const star = this.currentStar!;
      info.planetName = planet.name;
      info.starName = star.name;
      info.habit = planet.habit;
      info.x = star.x;
      info.y = star.y;
      score += Math.round(planet.habit * 100 + this.yearsLeft * 60 + (AGE_MAX - s.age) * 20);
      if (kind === 'agridoce') score = Math.round(score * 0.6);
      if (kind === 'exposta') score = Math.round(score * 0.35);
    }
    if (kind === 'guerra') score += 50000 + Math.round(this.yearsLeft * 100);
    if (kind === 'paralelo') score += 60000 + Math.round(this.yearsLeft * 100);
    info.score = score;
    s.ended = info;
    this.addLog(`Fim da missão: ${kind}.`, kind === 'vitoria' ? 'good' : 'bad');
    this.save();
    progress.check(this);
    this.onEnd?.(info);
  }

  // ---------- salto ----------

  jumpCost(dist: number): number {
    if (dist < 1) return 0;
    return Math.round((4 + 5 * Math.log2(1 + dist / 200)) * (this.hasFault('reator') ? 1.3 : 1));
  }

  /** Probabilidade (por amostragem) de a saída cair na zona de captura / horizonte de um buraco negro. */
  blackHoleRisk(tx: number, ty: number, radius: number): { zone: number; horizon: number; bh: BlackHole | null } {
    const N = radius < 1 ? 1 : 140;
    let zone = 0;
    let horizon = 0;
    let bh: BlackHole | null = null;
    for (let i = 0; i < N; i++) {
      const rr = N === 1 ? 0 : radius * Math.sqrt((i + 0.5) / N);
      const th = i * 2.399963;
      const hit = this.galaxy.blackHoleAt(tx + Math.cos(th) * rr, ty + Math.sin(th) * rr);
      if (hit) {
        zone++;
        bh = hit.bh;
        if (hit.d < hit.bh.core) horizon++;
      }
    }
    return { zone: zone / N, horizon: horizon / N, bh };
  }

  preview(tx: number, ty: number): JumpPreview {
    const { x, y } = this.state.pos;
    const dist = Math.hypot(tx - x, ty - y);
    const cost = this.jumpCost(dist);
    const years = dist < 1 ? 0 : 0.3 + dist / 800;
    const nebula = this.galaxy.isNebula(x, y) || this.galaxy.isNebula(tx, ty);
    const radius = dist * this.imprecision * (nebula ? 1.6 : 1);
    const risk = this.blackHoleRisk(tx, ty, radius);
    return {
      dist, cost, years, shipYears: years * this.shipFactor, radius, nebula,
      canAfford: cost <= this.state.energy,
      bhRisk: risk.zone, horizonRisk: risk.horizon, bh: risk.bh,
    };
  }

  /** Processa a saída do buraco de minhoca num ponto: buracos negros, estrelas, eventos. */
  private arriveAt(ax: number, ay: number): { star: Star | null; firstVisit: boolean; capture: Capture | null; event: GameEvent | null } {
    const hit = this.galaxy.blackHoleAt(ax, ay);
    if (hit) {
      const bh = hit.bh;
      this.state.stats.captures++;
      progress.discover(bh.supermassive ? 'bh:sgra' : 'bh:estelar');
      this.state.starId = null;
      if (hit.d < bh.core) {
        this.state.pos = { x: Math.round(ax), y: Math.round(ay) };
        this.addLog(`A saída do buraco de minhoca cruzou o horizonte de eventos de ${bh.name}.`, 'bad');
        this.finish('buraco_negro', undefined, { bhName: bh.name });
        return { star: null, firstVisit: false, capture: { name: bh.name, dmg: 100, years: 0, horizon: true }, event: null };
      }
      const dmg = Math.round(irand(25, 45) * this.armor * (bh.supermassive ? 1.3 : 1));
      const years = r1(rand(3, 9) * (bh.supermassive ? 1.6 : 1));
      const ang = Math.atan2(ay - bh.y, ax - bh.x);
      this.state.pos = {
        x: Math.round(clamp(bh.x + Math.cos(ang) * bh.r * 1.12, 0, GALAXY_SIZE)),
        y: Math.round(clamp(bh.y + Math.sin(ang) * bh.r * 1.12, 0, GALAXY_SIZE)),
      };
      this.state.hull = clamp(this.state.hull - dmg, 0, 100);
      this.addLog(`Capturado pela gravidade de ${bh.name}: casco −${dmg}%, ${years} anos de dilatação temporal na Terra.`, 'bad');
      this.advance(years, 0.04);
      return { star: null, firstVisit: false, capture: { name: bh.name, dmg, years, horizon: false }, event: null };
    }

    const star = this.galaxy.nearestStar(ax, ay, SNAP_RADIUS);
    if (!star) {
      this.state.pos = { x: Math.round(ax), y: Math.round(ay) };
      this.state.starId = null;
      this.state.stats.deepSpace++;
      return { star: null, firstVisit: false, capture: null, event: null };
    }
    this.state.pos = { x: star.x, y: star.y };
    this.state.starId = star.id;
    const firstVisit = this.visit(star.id);
    let event: GameEvent | null = null;
    if (star.cls === 'X') {
      // a nave precisa se aproximar do poço gravitacional: o tempo escorre lá fora
      const yrs = r1(rand(0.6, 1.4));
      this.advance(yrs, 0.02);
      this.addLog(`Órbita de ${star.name}, um buraco negro giratório: ${fmtNum(yrs)} anos se passaram na Terra durante a aproximação.`, 'bad');
      if (firstVisit) {
        const dil = this.system(star).planets.find((p) => p.dilation);
        event = {
          title: 'Um buraco negro no lugar do sol', icon: '◐', tone: 'neutral',
          text: `Não há estrela aqui. No centro do sistema gira um buraco negro supermassivo, quase à velocidade da luz, e o disco de acreção brilha como um sol dourado deformado. Os planetas orbitam perigosamente perto. Só a aproximação custou ${fmtNum(yrs)} anos na Terra.${dil ? ` Em ${dil.name}, cada minuto na superfície equivale a ${String(dil.dilation).replace('.', ',')} anos lá fora. Em compensação, as forças de maré trazem à tona minério e cristais raros.` : ''}`,
        };
        this.addLog(event.title + '.', 'info');
      }
      return { star, firstVisit, capture: null, event };
    }
    if (firstVisit && !star.home) {
      const enc = rollSystemEncounter(this);
      if (enc) {
        this.state.encounter = { type: enc, starId: star.id };
        this.state.stats.encounters++;
        this.addLog(`Contato com algo desconhecido em ${star.name}.`, 'msg');
      } else {
        event = rollArrivalEvent(star, this.galaxy, this.armor);
        if (event) this.applyEvent(event);
      }
    }
    return { star, firstVisit, capture: null, event };
  }

  private rollHunter(): void {
    const s = this.state;
    if (s.ended || s.encounter || this.elapsed < s.hunterNext) return;
    const p = s.visibility < 30 ? 0.003 : ((s.visibility - 30) / 100) * 0.12;
    if (Math.random() < p) {
      s.encounter = { type: 'cacador', starId: s.starId };
      s.hunterNext = this.elapsed + 8;
      s.stats.encounters++;
      this.addLog('Objeto hostil detectado em rota de interceptação.', 'bad');
    }
  }

  jump(tx: number, ty: number): JumpResult | ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.state.encounter) return { ok: false, msg: 'Resolva o encontro em andamento primeiro.' };
    if (this.hasFault('navegacao')) return { ok: false, msg: 'Console de navegação em curto-circuito: conserte na ponte antes de saltar.' };
    tx = clamp(Math.round(tx), 0, GALAXY_SIZE);
    ty = clamp(Math.round(ty), 0, GALAXY_SIZE);
    const p = this.preview(tx, ty);
    if (p.dist < 1) return { ok: false, msg: 'Você já está nessas coordenadas.' };
    if (!p.canAfford) return { ok: false, msg: `Energia insuficiente: o salto exige ${p.cost} e você tem ${Math.floor(this.state.energy)}.` };

    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * p.radius;
    const ax = clamp(tx + Math.cos(a) * rr, 0, GALAXY_SIZE);
    const ay = clamp(ty + Math.sin(a) * rr, 0, GALAXY_SIZE);

    this.state.energy -= p.cost;
    this.state.stats.jumps++;
    this.state.stats.distance += p.dist;
    this.addVisibility(2 + p.dist / 400);
    const from = { ...this.state.pos };
    const arr = this.arriveAt(ax, ay);
    if (arr.star) {
      const dev = Math.round(Math.hypot(arr.star.x - tx, arr.star.y - ty));
      this.addLog(`Salto de ${fmtLy(p.dist)} de (${from.x}, ${from.y}) → ${arr.star.name} (${arr.star.x}, ${arr.star.y}). Desvio: ${fmtLy(dev)}.`, 'jump');
    } else if (!arr.capture) {
      this.addLog(`Salto de ${fmtLy(p.dist)} terminou no vazio interestelar (${this.state.pos.x}, ${this.state.pos.y}).`, 'bad');
    }
    if (!this.state.ended) this.advance(p.years, this.shipFactor);
    const newFaults = this.state.ended ? [] : this.jumpWear(p.dist, !!arr.capture);
    // a viagem é feita na criocâmara: você chega descansado
    this.state.stamina = STAMINA_MAX;
    this.rollHunter();
    this.checkStranded();
    this.changed();
    return {
      newFaults,
      star: arr.star,
      arrival: { ...this.state.pos },
      deviation: Math.round(Math.hypot(this.state.pos.x - tx, this.state.pos.y - ty)),
      event: arr.event,
      firstVisit: arr.firstVisit,
      capture: arr.capture,
      encounter: this.state.encounter,
    };
  }

  /** Salto de emergência sem coordenadas (usado na fuga de caçadores). */
  blindJump(dist: number, angle: number): { capture: Capture | null } {
    const { x, y } = this.state.pos;
    const ax = clamp(x + Math.cos(angle) * dist, 200, GALAXY_SIZE - 200);
    const ay = clamp(y + Math.sin(angle) * dist, 200, GALAXY_SIZE - 200);
    this.state.stats.jumps++;
    this.state.stats.distance += dist;
    const arr = this.arriveAt(ax, ay);
    this.addLog(`Salto de emergência às cegas: ${fmtLy(dist)}.`, 'jump');
    if (!this.state.ended) this.advance(0.3 + dist / 800, this.shipFactor);
    return { capture: arr.capture };
  }

  private applyEvent(e: GameEvent): void {
    const s = this.state;
    if (e.hull) s.hull = clamp(s.hull + e.hull, 0, 100);
    if (e.energy) s.energy = clamp(s.energy + e.energy, 0, this.energyMax);
    if (e.materials) s.materials = Math.max(0, s.materials + e.materials);
    if (e.age) s.age += e.age;
    if (e.clue) s.clues.push(e.clue);
    if (EVENT_CODEX[e.title]) progress.discover(EVENT_CODEX[e.title]);
    this.addLog(`${e.title}.`, e.tone === 'bad' ? 'bad' : e.tone === 'good' ? 'good' : 'info');
  }

  resolve(choice: string): EncounterOutcome | null {
    const enc = this.state.encounter;
    if (!enc || this.state.ended) return null;
    this.state.encounter = null;
    const out = resolveEncounter(this, enc, choice);
    if (enc.type === 'cacador' && !this.state.ended) progress.flag('fuga');
    if (out.clue) this.state.clues.push(out.clue);
    this.addLog(`${out.title}.`, out.tone === 'bad' ? 'bad' : out.tone === 'good' ? 'good' : 'info');
    this.checkEnd();
    this.checkStranded();
    this.changed();
    return out;
  }

  // ---------- ações no sistema ----------

  private requireSystem(): { sys: StarSystem; visit: VisitInfo } | null {
    const sys = this.currentSystem;
    const visit = this.currentVisit;
    if (!sys || !visit || this.state.ended) return null;
    return { sys, visit };
  }

  /** Corpo de destino pelo índice: planetas (0..N) ou luas (100+). */
  body(idx: number): Planet | undefined {
    const sys = this.currentSystem;
    if (!sys) return undefined;
    return idx >= MOON_BASE ? sys.moons?.[idx - MOON_BASE] : sys.planets[idx];
  }

  scan(idx: number): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const lvl = this.scanLevel;
    const prev = ctx.visit.scans[idx];
    if (prev !== undefined && prev >= lvl) return { ok: false, msg: 'Este planeta já foi escaneado com o scanner atual.' };
    if (this.state.energy < 1) return { ok: false, msg: 'Energia insuficiente para o scan.' };
    const planet = ctx.sys.planets[idx];
    this.state.energy -= 1;
    ctx.visit.scans[idx] = lvl;
    this.state.stats.scans++;
    this.addVisibility(0.3);
    const r = this.reading(planet, lvl);
    if (!planet.gas) ctx.visit.estBest = Math.max(ctx.visit.estBest ?? 0, r.estimate[1]);
    this.addLog(
      planet.gas
        ? `Scan de ${planet.name}: gigante gasoso, inabitável.`
        : `Scan de ${planet.name}: habitabilidade estimada entre ${r.estimate[0]}% e ${r.estimate[1]}%.`,
      'info',
    );
    this.advance(0.02);
    this.changed();
    return { ok: true, msg: `Scan orbital de ${planet.name} concluído.` };
  }

  probe(idx: number): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const planet = ctx.sys.planets[idx];
    if (planet.gas) return { ok: false, msg: 'Não há superfície para pousar em um gigante gasoso.' };
    if (ctx.visit.probed.includes(idx)) return { ok: false, msg: 'Uma sonda já analisou este planeta.' };
    const cost = this.probeCost;
    if (this.state.materials < cost) return { ok: false, msg: `Materiais insuficientes: a sonda exige ${cost}.` };
    this.state.materials -= cost;
    ctx.visit.probed.push(idx);
    ctx.visit.scans[idx] = Math.max(ctx.visit.scans[idx] ?? 0, this.scanLevel);
    ctx.visit.best = Math.max(ctx.visit.best ?? 0, planet.habit);
    this.state.stats.probes++;
    this.addVisibility(1);
    this.addLog(`Sonda em ${planet.name}: habitabilidade confirmada de ${planet.habit}%.`, planet.habit >= 70 ? 'good' : 'info');
    this.advance(0.15);
    this.changed();
    return { ok: true, msg: `Sonda pousou em ${planet.name}: ${planet.habit}% de habitabilidade.` };
  }

  canMine(planet: Planet): boolean {
    return !planet.gas && planet.tempC < 450 && planet.pressure < 15;
  }

  usesLeft(key: string, max: number): number {
    const v = this.currentVisit;
    return v ? Math.max(0, max - (v.used[key] ?? 0)) : 0;
  }

  /** Desce com o módulo de pouso: gasta energia e consome um dos pousos do planeta. */
  land(idx: number): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const planet = this.body(idx);
    if (!planet || !this.canMine(planet)) return { ok: false, msg: 'Condições extremas demais para pousar.' };
    const key = `m${idx}`;
    if (this.usesLeft(key, landingsFor(idx)) <= 0) return { ok: false, msg: 'Os depósitos acessíveis deste planeta se esgotaram.' };
    const suit = this.suitCheck(planet);
    if (!suit.ok) return { ok: false, msg: suit.why };
    const io = this.ioGate(planet);
    if (!io.ok) return { ok: false, msg: io.why + '.' };
    const tired = this.landStamina(planet);
    if (this.state.stamina < tired) return { ok: false, msg: `Você está exausto (disposição ${Math.floor(this.state.stamina)}/${tired}). Salte para descansar na criocâmara durante a viagem, ou durma na criocâmara.` };
    if (this.state.energy < LANDING_COST) return { ok: false, msg: `O módulo de pouso precisa de ${LANDING_COST} de energia.` };
    ctx.visit.used[key] = (ctx.visit.used[key] ?? 0) + 1;
    this.state.energy -= LANDING_COST;
    this.state.stamina = Math.max(0, this.state.stamina - tired);
    this.addLog(`Pouso em ${planet.name} com o módulo de pouso.`, 'info');
    if (idx >= MOON_BASE) progress.discover(`dest:lua:${(planet as Moon).trait}`);
    if (planet.dilation) {
      progress.discover('ev:dilatacao');
      const yrs = r1(planet.dilation * 0.3);
      this.advance(yrs, 0.002);
      this.addLog(`Descida e subida no poço gravitacional de ${planet.name}: ${fmtNum(yrs)} anos na Terra.`, 'bad');
    }
    this.advance(0.04);
    this.changed();
    return { ok: true, msg: `Pouso em ${planet.name}.` };
  }

  /** Quantos planetas o robô ainda pode minerar neste sistema. */
  robotSlots(): number {
    const v = this.currentVisit;
    if (!v || !this.currentSystem) return 0;
    return Math.max(0, this.state.upgrades.robo - (v.used.robot ?? 0));
  }

  /** Planetas que o robô consegue minerar aqui: rochosos, condições toleráveis e ainda não visitados por ele neste sistema. Os pousos dele não gastam os seus. */
  robotTargets(): Planet[] {
    const sys = this.currentSystem;
    if (!sys) return [];
    const v = this.currentVisit;
    return sys.planets.filter((p) => !p.gas && p.special !== 'terra' && this.canMine(p) && !v?.used[`rb${p.index}`]);
  }

  /** O robô minerador desce e trabalha nos melhores planetas disponíveis. */
  robotRun(only?: number[]): ActionResult & { gain: number; planets: string[]; years: number } {
    const none = (msg: string) => ({ ok: false, msg, gain: 0, planets: [] as string[], years: 0 });
    if (this.state.ended) return none('Missão encerrada.');
    if (!this.state.upgrades.robo) return none('O robô ainda não foi construído.');
    const ctx = this.requireSystem();
    if (!ctx) return none('Não há planetas aqui.');
    const slots = this.robotSlots();
    if (slots <= 0) return none(`${this.robotName} já minerou o máximo de planetas neste sistema.`);
    const targets = this.robotTargets()
      .filter((p) => (only ? only.includes(p.index) : !p.dilation))
      .sort((a, b) => Number(b.kind === 'lava' || b.kind === 'arido') - Number(a.kind === 'lava' || a.kind === 'arido'))
      .slice(0, slots);
    if (!targets.length) {
      if (only?.some((i) => ctx.visit.used[`rb${i}`])) return none(`${this.robotName} já minerou esse planeta neste sistema.`);
      return none(only ? `${this.robotName} não consegue minerar esse planeta.` : 'Nenhum planeta rochoso que o robô consiga minerar aqui.');
    }
    let gain = 0;
    const bag: ResBag = {};
    for (const p of targets) {
      ctx.visit.used[`rb${p.index}`] = 1;
      gain += Math.round((irand(9, 15) + (p.kind === 'lava' || p.kind === 'arido' ? 3 : 0)) * (p.dilation ? 1.6 : 1));
      const b = this.planetRes(p, false, true);
      if (p.dilation) b.cristal = (b.cristal ?? 0) + 1;
      for (const id of RES_IDS) if (b[id]) bag[id] = (bag[id] ?? 0) + b[id]!;
    }
    const resGot = this.gainRes(bag);
    const years = r1(targets.reduce((t, p) => t + (p.dilation ?? 0) * 0.8, 0));
    if (years > 0) this.advance(years, 0);
    ctx.visit.used.robot = (ctx.visit.used.robot ?? 0) + targets.length;
    this.state.materials += gain;
    this.addVisibility(0.3 * targets.length);
    const names = targets.map((p) => p.name);
    this.addLog(`Robô minerador trabalhou em ${names.join(', ')}: +${gain} materiais${resGot ? ` ${resGot}` : ''}.`, 'good');
    this.advance(0.03);
    this.changed();
    if (years > 0) this.addLog(`O robô trabalhou perto do horizonte: ${fmtNum(years)} anos se passaram na Terra.`, 'bad');
    return { ok: true, msg: `⚙︎ Robô minerador: +${gain} materiais${resGot ? ` ${resGot}` : ''} (${names.join(', ')}).${years ? ` ⧗ +${String(years).replace('.', ',')} anos na Terra.` : ''}`.replace('⚙︎ Robô minerador', `⚙︎ ${this.robotName}`), gain, planets: names, years };
  }

  /** O traje rompeu na superfície: o cabo do módulo puxa o astronauta de volta, com semanas de recuperação. */
  suitBreach(idx: number): void {
    const planet = this.body(idx) ?? (this.currentSystem?.station ? { name: this.currentSystem.station.name } : undefined);
    this.addLog(`Traje rompido em ${planet?.name ?? 'superfície'}: resgate de emergência e recuperação na enfermaria.`, 'bad');
    this.advance(0.25);
    this.changed();
  }

  /** Extrai um depósito de minério na superfície (o jogador precisa estar lá, de traje). */
  mineDeposit(idx: number, rich = false): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const planet = this.body(idx);
    if (!planet) return { ok: false, msg: 'Nada para extrair aqui.' };
    const cost = this.mineStamina(planet);
    if (this.state.stamina < cost) return { ok: false, msg: 'Exausto demais para quebrar mais rocha. Volte ao módulo e salte para descansar.' };
    this.state.stamina = Math.max(0, this.state.stamina - cost);
    let gain = irand(4, 8);
    if (planet.kind === 'lava' || planet.kind === 'arido') gain += 2;
    if (rich) gain = Math.round(gain * 1.8);
    const bag = this.planetRes(planet, rich);
    if (planet.dilation) {
      // forças de maré trazem à tona o que estava fundo
      gain = Math.round(gain * (1 + Math.min(1.2, planet.dilation / 4)));
      bag.cristal = (bag.cristal ?? 0) + (planet.dilation >= 2 ? irand(1, 2) : 1);
      if (rich && planet.dilation >= 2) bag.liga = (bag.liga ?? 0) + 1;
    }
    this.state.materials += gain;
    const resGot = this.gainRes(bag);
    this.addVisibility(0.4);
    let extra = '';
    if (planet.radiation >= 2 && Math.random() < 0.3) {
      const d = Math.round(irand(2, 5) * this.armor);
      this.state.hull = clamp(this.state.hull - d, 0, 100);
      extra = ` A radiação da superfície causou ${d}% de dano.`;
    }
    this.addLog(`Depósito ${rich ? 'rico ' : ''}extraído em ${planet.name}: +${gain} materiais${resGot ? ` ${resGot}` : ''}.${extra}`, 'info');
    this.advance(0.06);
    this.changed();
    return { ok: true, msg: `+${gain} materiais${resGot ? ` ${resGot}` : ''}.${extra}` };
  }

  mineBelt(): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    if (!ctx.sys.belt) return { ok: false, msg: 'Não há cinturão de asteroides aqui.' };
    if (this.usesLeft('belt', 3) <= 0) return { ok: false, msg: 'O cinturão já foi explorado ao máximo.' };
    ctx.visit.used.belt = (ctx.visit.used.belt ?? 0) + 1;
    const gain = irand(14, 28);
    this.state.materials += gain;
    const iceGot = this.gainRes({ gelo: irand(1, 3) });
    this.addVisibility(1);
    let extra = '';
    if (Math.random() < 0.3) {
      const d = Math.round(irand(3, 9) * this.armor);
      this.state.hull = clamp(this.state.hull - d, 0, 100);
      extra = ` Uma colisão causou ${d}% de dano.`;
    }
    this.addLog(`Mineração no cinturão de asteroides: +${gain} materiais ${iceGot}.${extra}`, 'info');
    this.advance(0.25);
    this.changed();
    return { ok: true, msg: `+${gain} materiais ${iceGot} do cinturão.${extra}` };
  }

  scoop(idx: number): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const planet = ctx.sys.planets[idx];
    if (!planet.gas) return { ok: false, msg: 'Só é possível coletar matéria exótica em gigantes gasosos.' };
    const key = `g${idx}`;
    if (this.usesLeft(key, 2) <= 0) return { ok: false, msg: 'A alta atmosfera deste gigante já foi drenada.' };
    if (this.state.energy >= this.energyMax) return { ok: false, msg: 'Tanque de energia cheio.' };
    ctx.visit.used[key] = (ctx.visit.used[key] ?? 0) + 1;
    let gain = irand(18, 34);
    if (ctx.sys.star.region === 'nebulosa') gain = Math.round(gain * 1.5);
    const before = this.state.energy;
    this.state.energy = Math.min(this.energyMax, this.state.energy + gain);
    const got = Math.round(this.state.energy - before);
    this.addVisibility(2);
    this.addLog(`Coleta atmosférica em ${planet.name}: +${got} energia.`, 'info');
    this.advance(0.25);
    this.changed();
    return { ok: true, msg: `+${got} de energia coletada em ${planet.name}.` };
  }

  harvestStar(): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    if (!this.state.upgrades.coletor) return { ok: false, msg: 'Requer o upgrade Coletor Estelar.' };
    if (this.usesLeft('star', 1) <= 0) return { ok: false, msg: 'A coroa desta estrela já foi coletada.' };
    if (this.state.energy >= this.energyMax) return { ok: false, msg: 'Tanque de energia cheio.' };
    ctx.visit.used.star = 1;
    const cls = ctx.sys.star.cls;
    const base = cls === 'X' ? irand(55, 80) : cls === 'O' || cls === 'B' ? irand(45, 65) : cls === 'M' || cls === 'D' ? irand(15, 25) : irand(25, 42);
    const before = this.state.energy;
    this.state.energy = Math.min(this.energyMax, this.state.energy + base);
    const got = Math.round(this.state.energy - before);
    const d = Math.round(irand(4, 10) * STAR_INFO[cls].size * this.armor);
    this.state.hull = clamp(this.state.hull - d, 0, 100);
    this.addVisibility(12);
    this.addLog(`Coleta estelar em ${ctx.sys.star.name}: +${got} energia, ${d}% de dano ao casco.`, 'info');
    this.advance(0.3);
    this.changed();
    return { ok: true, msg: `+${got} de energia da coroa estelar (${d}% de dano ao casco, assinatura alta).` };
  }

  nearBlackHole(): { bh: BlackHole; d: number } | null {
    const { x, y } = this.state.pos;
    for (const bh of this.galaxy.blackHoles) {
      const d = Math.hypot(bh.x - x, bh.y - y);
      if (d < bh.r * 1.6) return { bh, d };
    }
    return null;
  }

  penrose(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    const near = this.nearBlackHole();
    if (!near) return { ok: false, msg: 'Nenhum buraco negro por perto.' };
    if (this.state.bhUsed.includes(near.bh.id)) return { ok: false, msg: 'A ergosfera deste buraco negro já foi explorada.' };
    if (this.state.energy >= this.energyMax) return { ok: false, msg: 'Tanque de energia cheio.' };
    this.state.bhUsed.push(near.bh.id);
    const sm = near.bh.supermassive;
    const gain = sm ? irand(60, 90) : irand(35, 55);
    const before = this.state.energy;
    this.state.energy = Math.min(this.energyMax, this.state.energy + gain);
    const got = Math.round(this.state.energy - before);
    const dmg = Math.round(irand(8, 18) * this.armor * (sm ? 1.5 : 1));
    this.state.hull = clamp(this.state.hull - dmg, 0, 100);
    this.addVisibility(6);
    this.addLog(`Processo de Penrose em ${near.bh.name}: +${got} energia, casco −${dmg}%.`, 'info');
    this.advance(0.3, 0.3);
    this.changed();
    return { ok: true, msg: `+${got} de energia roubada da rotação de ${near.bh.name} (casco −${dmg}%).` };
  }

  repair(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.state.hull >= 100) return { ok: false, msg: 'O casco está íntegro.' };
    if (this.state.materials < 5) return { ok: false, msg: 'Reparar exige 5 materiais.' };
    this.state.materials -= 5;
    this.state.hull = Math.min(100, this.state.hull + 20);
    this.addLog('Reparos no casco: +20%.', 'info');
    this.advance(0.08);
    this.changed();
    return { ok: true, msg: 'Casco reparado (+20%).' };
  }

  emergencyEnergy(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.state.energy >= 15) return { ok: false, msg: 'Só disponível com menos de 15 de energia.' };
    if (this.state.hull <= 20) return { ok: false, msg: 'O casco não suportaria a sobrecarga.' };
    this.state.hull -= 20;
    this.state.energy = Math.min(this.energyMax, this.state.energy + 15);
    this.addVisibility(4);
    this.addLog('Sobrecarga do núcleo: casco convertido em energia (−20% casco, +15 energia).', 'bad');
    this.advance(0.05);
    this.changed();
    return { ok: true, msg: 'Sobrecarga concluída: +15 energia, −20% casco.' };
  }

  goDark(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.state.visibility < 1) return { ok: false, msg: 'A assinatura já é praticamente nula.' };
    const before = this.state.visibility;
    this.state.visibility = Math.max(0, this.state.visibility - 20);
    this.addLog('Silêncio de rádio: um ano com sistemas no mínimo.', 'info');
    this.advance(1, 1);
    this.changed();
    return { ok: true, msg: `Um ano em silêncio absoluto. Assinatura ${Math.round(before)} → ${Math.round(this.state.visibility)}.` };
  }

  // ---------- recursos especiais ----------

  hasRes(bag: ResBag): boolean {
    return RES_IDS.every((id) => (this.state.res[id] ?? 0) >= (bag[id] ?? 0));
  }

  private payRes(bag: ResBag): void {
    for (const id of RES_IDS) if (bag[id]) this.state.res[id] -= bag[id]!;
  }

  private gainRes(bag: ResBag): string {
    const got: string[] = [];
    for (const id of RES_IDS) {
      const n = bag[id] ?? 0;
      if (n > 0) {
        this.state.res[id] += n;
        got.push(`+${n} ${RES_INFO[id].icon}`);
      }
    }
    return got.join(' ');
  }

  /** Recursos especiais que um planeta dá ao ser minerado. */
  private planetRes(planet: Planet, rich: boolean, robot = false): ResBag {
    const bag: ResBag = {};
    const k = planet.kind;
    if (rich) bag.cristal = irand(1, 2);
    else if ((k === 'lava' || k === 'arido') && Math.random() < (robot ? 0.6 : 0.4)) bag.cristal = 1;
    if (k === 'gelado' || k === 'oceanico') bag.gelo = robot ? irand(1, 2) : irand(1, 2);
    else if ((k === 'deserto' || k === 'terrestre') && Math.random() < 0.25) bag.gelo = 1;
    return bag;
  }

  // ---------- traje e disposição ----------

  get suitRange(): [number, number] {
    return SUIT_RANGE[this.state.upgrades.traje];
  }

  // ---------- segredo de Io ----------

  /** Traje EVA no nível máximo atual. */
  get suitMaxed(): boolean {
    return this.state.upgrades.traje >= upgradeDef('traje').costs.length;
  }

  /** É Io, a lua de Júpiter no Sistema Solar? */
  isIo(p: Planet): boolean {
    return !!this.currentStar?.home && p.index >= MOON_BASE && p.name === 'Io';
  }

  readonly nokioCost = { materials: 90, res: { cristal: 3, liga: 2 } as ResBag, essence: 1 };

  /** Coleta a essência de um buraco negro (só aparece com o traje no máximo). */
  harvestEssence(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    const near = this.nearBlackHole();
    if (!near) return { ok: false, msg: 'Nenhum buraco negro por perto.' };
    if (!this.suitMaxed) return { ok: false, msg: 'Só um traje no nível máximo aguenta sair tão perto do horizonte.' };
    const used = (this.state.essenceBh ??= []);
    if (used.includes(near.bh.id)) return { ok: false, msg: 'A essência deste buraco negro já foi coletada.' };
    used.push(near.bh.id);
    this.state.essence = (this.state.essence ?? 0) + 1;
    const dmg = Math.round(irand(12, 22) * this.armor * (near.bh.supermassive ? 1.4 : 1));
    this.state.hull = clamp(this.state.hull - dmg, 0, 100);
    this.addVisibility(5);
    this.addLog(`Essência coletada em ${near.bh.name}: um frasco de luz que não deveria existir. Casco −${dmg}%.`, 'msg');
    this.advance(0.4, 0.4);
    this.changed();
    return { ok: true, msg: `+1 ✺ essência de buraco negro (casco −${dmg}%).` };
  }

  buildNokio(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (!this.suitMaxed) return { ok: false, msg: 'Projeto desconhecido.' };
    if (this.state.nokio) return { ok: false, msg: 'Já montado.' };
    const c = this.nokioCost;
    if ((this.state.essence ?? 0) < c.essence) return { ok: false, msg: 'Falta a essência de buraco negro.' };
    if (this.state.materials < c.materials || !this.hasRes(c.res)) return { ok: false, msg: `Faltam recursos: ${resText(c.res, c.materials)}.` };
    this.state.materials -= c.materials;
    this.payRes(c.res);
    this.state.essence = (this.state.essence ?? 0) - c.essence;
    this.state.nokio = true;
    this.addLog('Traje Type-Nokio montado na bancada. A essência pulsa nas costuras do traje.', 'good');
    this.advance(0.15);
    this.changed();
    return { ok: true, msg: '✺ Traje Type-Nokio pronto.' };
  }

  /** Io exige o traje no máximo e o Type-Nokio. */
  ioGate(p: Planet): { ok: boolean; why: string } {
    if (!this.isIo(p)) return { ok: true, why: '' };
    if (!this.suitMaxed) return { ok: false, why: 'A radiação de Júpiter frita qualquer traje comum (precisa do Traje EVA no nível máximo)' };
    if (!this.state.nokio) return { ok: false, why: 'Algo sob a superfície interfere no traje. Talvez a bancada tenha uma ideia…' };
    return { ok: true, why: '' };
  }

  /** Atravessar o portal da entidade: final secreto. */
  enterPortal(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    this.addLog('A Aurora ficou para trás. O portal se fechou.', 'good');
    this.finish('paralelo');
    return { ok: true, msg: 'O portal se abre.' };
  }

  /** O traje atual aguenta pisar neste planeta? */
  suitCheck(planet: Planet): { ok: boolean; why: string; need: number } {
    const t = planet.tempC;
    const [lo, hi] = this.suitRange;
    if (t >= lo && t <= hi) return { ok: true, why: '', need: this.state.upgrades.traje };
    const need = SUIT_RANGE.findIndex(([a, b]) => t >= a && t <= b);
    const word = t < lo ? 'frio' : 'quente';
    return {
      ok: false,
      need,
      why: need < 0
        ? `${Math.round(t)} °C: ${word} demais para qualquer traje.`
        : `${Math.round(t)} °C: ${word} demais para o seu traje (precisa do Traje EVA nível ${need}, no armário da eclusa).`,
    };
  }

  /** Quanto o traje desgasta por segundo na superfície (0 = confortável). */
  suitStress(planet: Planet): number {
    const t = planet.tempC;
    const [lo, hi] = this.suitRange;
    const [clo, chi] = SUIT_COMFORT;
    let f = 0;
    if (t > chi) f = (t - chi) / Math.max(1, hi - chi);
    else if (t < clo) f = (clo - t) / Math.max(1, clo - lo);
    return Math.round(Math.min(1, f) * 3 * 10) / 10;
  }

  /** Disposição gasta num pouso: gravidade, calor/frio extremos e escuridão cansam mais. */
  landStamina(planet: Planet): number {
    const t = planet.tempC;
    let c = 22;
    c += Math.max(0, planet.gravity - 1) * 22;
    if (t > 120 || t < -100) c += 8;
    if (t > 250 || t < -180) c += 8;
    if (this.planetDark(planet) > 0.5) c += 5;
    return Math.round(c);
  }

  mineStamina(planet: Planet): number {
    return Math.round(5 + Math.max(0, planet.gravity - 1) * 4);
  }

  /** Quão escuro é o planeta (0 = dia claro, 1 = noite eterna), pela luz que chega da estrela. */
  planetDark(planet: Planet): number {
    const sys = this.currentSystem;
    if (!sys) return 0;
    const flux = sys.luminosity / (planet.orbit * planet.orbit);
    if (flux >= 0.15) return 0;
    return Math.min(1, Math.log10(0.15 / flux) / 1.6);
  }

  /** Dormir na criocâmara sem saltar: recupera, mas o tempo passa. */
  rest(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.state.stamina >= STAMINA_MAX) return { ok: false, msg: 'Você já está descansado.' };
    this.state.stamina = Math.min(STAMINA_MAX, this.state.stamina + 50);
    this.addLog('Seis meses de sono na criocâmara: disposição recuperada.', 'info');
    this.advance(0.5, 0.15);
    this.changed();
    return { ok: true, msg: 'Você dormiu 6 meses na criocâmara: +50 de disposição.' };
  }

  // ---------- robô e segredos ----------

  get robotName(): string {
    return this.state.robotName?.trim() || 'Robô minerador';
  }

  renameRobot(name: string): ActionResult {
    const n = name.trim().slice(0, 18);
    if (!n) return { ok: false, msg: 'Dê um nome ao robô.' };
    this.state.robotName = n;
    this.addLog(`O robô minerador agora se chama ${n}.`, 'info');
    this.changed();
    return { ok: true, msg: `⚙︎ ${n} pronto para o trabalho.` };
  }

  /** Nome secreto: o robô vira laranja e branco. */
  get robotIsOrange(): boolean {
    return (this.state.robotName ?? '').trim().toLowerCase() === 'chopper';
  }

  /** Todos os módulos da nave no nível máximo? */
  get allMaxed(): boolean {
    return UPGRADES.every((u) => this.state.upgrades[u.id] >= u.costs.length);
  }

  /** Projeto secreto: o robô de nome secreto + a nave inteira no máximo. */
  get lightspeedUnlocked(): boolean {
    return this.robotIsOrange && this.allMaxed && this.state.upgrades.robo > 0;
  }

  readonly lightspeedCost = { materials: 120, res: { cristal: 5, gelo: 4, liga: 3 } as ResBag, energy: 60 };

  buildLightspeed(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (!this.lightspeedUnlocked) return { ok: false, msg: 'Projeto desconhecido.' };
    if (this.state.lightspeed) return { ok: false, msg: 'Já instalado.' };
    const c = this.lightspeedCost;
    if (this.state.materials < c.materials || !this.hasRes(c.res)) return { ok: false, msg: `Faltam recursos: ${resText(c.res, c.materials)}.` };
    this.state.materials -= c.materials;
    this.payRes(c.res);
    this.state.lightspeed = true;
    this.addLog('Instalado: Jump to Lightspeed. A Aurora agora salta direto para a velocidade da luz, sem buraco de minhoca.', 'good');
    this.advance(0.2);
    this.changed();
    return { ok: true, msg: 'ϟ Jump to Lightspeed instalado.' };
  }

  /** O salto secreto só funciona no vazio fora da galáxia (ainda dentro do mapa). */
  lightspeedTarget(tx: number, ty: number): { ok: boolean; why: string } {
    if (!this.state.lightspeed) return { ok: false, why: 'Jump to Lightspeed não instalado.' };
    if (tx < 0 || ty < 0 || tx > GALAXY_SIZE || ty > GALAXY_SIZE) return { ok: false, why: 'Fora do mapa.' };
    if (this.galaxy.radius(tx, ty) < GALAXY_SIZE * 0.49) return { ok: false, why: 'O destino precisa estar fora da galáxia, no vazio além da borda.' };
    if (this.galaxy.nearestStar(tx, ty, SNAP_RADIUS)) return { ok: false, why: 'Há uma estrela perto demais: escolha um ponto totalmente vazio.' };
    if (this.state.energy < this.lightspeedCost.energy) return { ok: false, why: `O salto exige ${this.lightspeedCost.energy} de energia.` };
    return { ok: true, why: '' };
  }

  lightspeedJump(tx: number, ty: number): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    const t = this.lightspeedTarget(tx, ty);
    if (!t.ok) return { ok: false, msg: t.why };
    this.state.energy -= this.lightspeedCost.energy;
    this.state.pos = { x: Math.round(tx), y: Math.round(ty) };
    this.state.starId = null;
    this.state.stats.jumps++;
    this.addLog('Jump to Lightspeed: a Aurora deixou a Via Láctea.', 'good');
    this.finish('guerra', undefined, { robotName: this.robotName });
    return { ok: true, msg: 'Velocidade da luz!' };
  }

  /** Tempo real na superfície de um planeta com dilatação temporal (chamado a cada poucos segundos). */
  surfaceTime(idx: number, seconds: number): number {
    const planet = this.body(idx);
    if (!planet?.dilation || this.state.ended) return 0;
    const yrs = (planet.dilation * seconds) / 60;
    this.advance(yrs, 0.0005);
    this.changed();
    return yrs;
  }

  // ---------- ruínas alienígenas ----------

  /** Raro: alguns planetas rochosos guardam ruínas de uma civilização antiga. */
  hasRuins(planet: Planet): boolean {
    if (planet.gas || planet.special === 'terra' || !this.canMine(planet)) return false;
    if (this.currentVisit?.used[`r${planet.index}`]) return false;
    const roll = (Math.imul(planet.seed ^ 0x5bd1e995, 2654435761) >>> 0) / 4294967296;
    return roll < 0.16;
  }

  exploreRuins(idx: number): ActionResult & { clue?: Clue; liga: number; text: string } {
    const ctx = this.requireSystem();
    const fail = (msg: string) => ({ ok: false, msg, liga: 0, text: '' });
    if (!ctx) return fail('Nenhum sistema ao alcance.');
    const planet = this.body(idx);
    if (!planet || !this.hasRuins(planet)) return fail('Não há nada aqui.');
    ctx.visit.used[`r${idx}`] = 1;
    progress.discover('ev:ruinas');
    progress.flag('ruinas');
    const liga = irand(2, 3);
    const mat = irand(6, 12);
    this.state.res.liga += liga;
    this.state.materials += mat;
    const { x, y } = this.state.pos;
    const eden = this.galaxy.nearestEden(x, y);
    let clue: Clue;
    let text: string;
    if (Math.random() < 0.5) {
      const r = 480;
      const a = rand(0, Math.PI * 2);
      const off = rand(0, r * 0.5);
      clue = { kind: 'circle', x: Math.round(eden.x + Math.cos(a) * off), y: Math.round(eden.y + Math.sin(a) * off), r, label: `Mapa das ruínas de ${planet.name}` };
      text = 'No centro das ruínas, um monólito projeta um mapa estelar. Uma região pulsa sem parar, como se dissesse “lá”. A área foi marcada no seu mapa.';
    } else {
      const ang = Math.atan2(eden.y - y, eden.x - x) + rand(-0.1, 0.1);
      const dist = Math.hypot(eden.x - x, eden.y - y) * rand(0.88, 1.12);
      clue = { kind: 'bearing', x, y, angle: ang, spread: 0.18, dist, label: `Inscrição em ${planet.name}` };
      text = 'As paredes estão cobertas de inscrições. O tradutor reconhece uma seta repetida dezenas de vezes, sempre apontando para a mesma direção do céu. A direção foi marcada no seu mapa.';
    }
    this.state.clues.push(clue);
    this.addVisibility(0.5);
    this.addLog(`Ruínas alienígenas em ${planet.name}: +${liga} liga alienígena, +${mat} materiais e uma pista.`, 'good');
    this.advance(0.08);
    this.changed();
    return { ok: true, msg: `⟁ Ruínas exploradas: +${liga} ◆ liga alienígena, +${mat} materiais.`, clue, liga, text };
  }

  // ---------- destinos: estações e anomalias ----------

  /** Pista sobre a Nova Terra mais próxima: um círculo (vago) ou uma direção (precisa). */
  private edenClue(precise: boolean, label: string, r = 480): Clue {
    const { x, y } = this.state.pos;
    const eden = this.galaxy.nearestEden(x, y);
    if (!precise) {
      const a = rand(0, Math.PI * 2);
      const off = rand(0, r * 0.5);
      return { kind: 'circle', x: Math.round(eden.x + Math.cos(a) * off), y: Math.round(eden.y + Math.sin(a) * off), r, label };
    }
    const ang = Math.atan2(eden.y - y, eden.x - x) + rand(-0.06, 0.06);
    const dist = Math.hypot(eden.x - x, eden.y - y) * rand(0.92, 1.08);
    return { kind: 'bearing', x, y, angle: ang, spread: 0.12, dist, label };
  }

  /** Acopla o módulo de pouso na estação do sistema (uma vez por visita). */
  dock(): ActionResult {
    const ctx = this.requireSystem();
    const st = ctx?.sys.station;
    if (!ctx || !st) return { ok: false, msg: 'Não há estação neste sistema.' };
    if (this.usesLeft('st', 1) <= 0) return { ok: false, msg: 'Você já explorou esta estação nesta visita.' };
    if (this.state.energy < LANDING_COST) return { ok: false, msg: `O módulo precisa de ${LANDING_COST} de energia para manobrar até a estação.` };
    if (this.state.stamina < 8) return { ok: false, msg: 'Exausto demais para explorar a estação. Salte para descansar.' };
    ctx.visit.used.st = 1;
    this.state.energy -= LANDING_COST;
    this.state.stamina = Math.max(0, this.state.stamina - 8);
    progress.discover(`dest:st:${st.kind}`);
    this.addLog(`Acoplagem na ${st.name} (${STATION_INFO[st.kind].label.toLowerCase()}).`, 'info');
    this.advance(0.03);
    this.changed();
    return { ok: true, msg: `Acoplado na ${st.name}.` };
  }

  /** Abre um contêiner da estação. */
  lootCrate(rich: boolean): ActionResult {
    const st = this.currentSystem?.station;
    if (!st) return { ok: false, msg: 'Nada aqui.' };
    if (this.state.stamina < 3) return { ok: false, msg: 'Exausto demais para forçar a trava. Volte ao módulo.' };
    this.state.stamina = Math.max(0, this.state.stamina - 3);
    let gain = irand(5, 10);
    if (rich) gain = Math.round(gain * 1.8);
    const bag: ResBag = {};
    if (st.kind === 'abandonada') {
      bag.gelo = 1;
      if (rich) { bag.cristal = 1; if (Math.random() < 0.4) bag.liga = 1; }
    } else if (st.kind === 'farol') {
      bag.cristal = irand(1, 2);
      if (rich) bag.liga = 1;
    } else if (rich) bag.cristal = 1;
    const energy = rich ? 4 : 0;
    this.state.materials += gain;
    this.state.energy = Math.min(this.energyMax, this.state.energy + energy);
    const got = this.gainRes(bag);
    this.addLog(`${rich ? 'Cofre' : 'Contêiner'} aberto na ${st.name}: +${gain} materiais${got ? ` ${got}` : ''}.`, 'info');
    this.advance(0.03);
    this.changed();
    return { ok: true, msg: `+${gain} materiais${got ? ` ${got}` : ''}${energy ? ` · +${energy} energia` : ''}.` };
  }

  /** Lê os registros da estação abandonada ou o núcleo do farol: história + pista. */
  stationLog(): ActionResult & { text: string; clue?: Clue; liga: number } {
    const ctx = this.requireSystem();
    const st = ctx?.sys.station;
    const fail = (msg: string) => ({ ok: false, msg, text: '', liga: 0 });
    if (!ctx || !st || st.kind === 'posto') return fail('Nada para ler aqui.');
    if (ctx.visit.used.sl) return fail('Você já leu tudo o que havia aqui.');
    ctx.visit.used.sl = 1;
    let text: string;
    let clue: Clue;
    let liga: number;
    if (st.kind === 'farol') {
      liga = 2;
      clue = this.edenClue(true, `Núcleo do ${st.name}`);
      text = 'O núcleo de cristal acorda quando você se aproxima. Uma luz atravessa a sala e desenha uma linha no ar, sempre na mesma direção. O tradutor só repete uma palavra: "casa". A direção foi marcada no seu mapa.';
    } else {
      liga = 1;
      clue = this.edenClue(false, `Registros da ${st.name}`, 420);
      const stories = [
        'Último registro do diretor: "Detectamos um mundo azul além do braço espiral. Mandamos a sonda. Ela respondeu com uma única imagem: oceanos, nuvens, e algo que parecia uma cidade. Ordenei o desligamento dos drones antes de partirmos. Não sei se funcionou." As coordenadas da sonda estão corrompidas, mas a região foi marcada no seu mapa.',
        'Diário de uma bióloga: "As amostras do planeta vizinho começaram a crescer fora das cápsulas. Isolamos o módulo C. Hoje os drones de segurança trancaram as portas com a gente dentro." No fim do arquivo, um mapa estelar com uma área circulada. Ela foi marcada no seu mapa.',
        'Gravação automática: "Estação em modo de hibernação. Tripulação evacuada para o destino seguro." O destino seguro aparece num mapa parcialmente apagado. A região foi marcada no seu mapa.',
      ];
      text = stories[Math.floor(Math.random() * stories.length)];
    }
    this.state.clues.push(clue);
    this.state.res.liga += liga;
    this.addLog(`${st.kind === 'farol' ? 'Núcleo do farol decifrado' : 'Registros recuperados'} na ${st.name}: +${liga} liga alienígena e uma pista.`, 'good');
    this.advance(0.05);
    this.changed();
    return { ok: true, msg: `+${liga} ◆ liga alienígena e uma pista.`, text, clue, liga };
  }

  /** Comércio no posto alienígena. */
  trade(id: 'energia' | 'casco' | 'cristal' | 'liga' | 'mapa'): ActionResult {
    const ctx = this.requireSystem();
    const st = ctx?.sys.station;
    if (!ctx || st?.kind !== 'posto') return { ok: false, msg: 'Não há mercador aqui.' };
    const s = this.state;
    const pay = (mat: number, bag: ResBag = {}) => {
      if (s.materials < mat || !this.hasRes(bag)) return false;
      s.materials -= mat;
      this.payRes(bag);
      return true;
    };
    let msg: string;
    switch (id) {
      case 'energia':
        if (s.energy >= this.energyMax) return { ok: false, msg: 'Tanque de energia cheio.' };
        if (!pay(8)) return { ok: false, msg: 'O mercador quer 8 materiais.' };
        s.energy = Math.min(this.energyMax, s.energy + 18);
        msg = '+18 energia';
        break;
      case 'casco':
        if (s.hull >= 100) return { ok: false, msg: 'O casco está íntegro.' };
        if (!pay(10)) return { ok: false, msg: 'O mercador quer 10 materiais.' };
        s.hull = Math.min(100, s.hull + 30);
        msg = '+30% casco';
        break;
      case 'cristal':
        if (!pay(12)) return { ok: false, msg: 'O mercador quer 12 materiais.' };
        this.gainRes({ cristal: 2 });
        msg = '+2 ◇ cristais';
        break;
      case 'liga':
        if (!pay(0, { cristal: 2, gelo: 2 })) return { ok: false, msg: 'O mercador quer 2 ◇ cristais e 2 ❅ gelo.' };
        this.gainRes({ liga: 1 });
        msg = '+1 ◆ liga alienígena';
        break;
      case 'mapa':
        if (ctx.visit.used.tm) return { ok: false, msg: 'O mercador já vendeu o único mapa que tinha.' };
        if (!pay(20)) return { ok: false, msg: 'O mercador quer 20 materiais pelo mapa.' };
        ctx.visit.used.tm = 1;
        s.clues.push(this.edenClue(false, `Mapa comprado no ${st.name}`, 520));
        msg = 'um mapa estelar (região marcada no mapa)';
        break;
    }
    this.addVisibility(0.5);
    this.addLog(`Troca no ${st.name}: ${msg}.`, 'info');
    this.advance(0.02);
    this.changed();
    return { ok: true, msg: `Troca feita: ${msg}.` };
  }

  /** Investiga a anomalia do sistema (uma vez por visita). */
  anomaly(choice: string): ActionResult & { text: string; clue?: Clue } {
    const ctx = this.requireSystem();
    const an = ctx?.sys.anomaly;
    const fail = (msg: string) => ({ ok: false, msg, text: '' });
    if (!ctx || !an) return fail('Não há anomalia aqui.');
    if (ctx.visit.used.an) return fail('Você já investigou esta anomalia.');
    const s = this.state;
    let text = '';
    let msg = '';
    let clue: Clue | undefined;
    let years = 0.1;
    let tone: LogEntry['kind'] = 'info';
    switch (`${an.kind}:${choice}`) {
      case 'fenda:atravessar':
        years = 0.2;
        if (Math.random() < 0.5) {
          s.age = Math.max(25, s.age - 3);
          text = 'A Aurora atravessa a fenda e, por um instante, tudo fica em silêncio. No espelho, rugas somem do seu rosto: você saiu três anos mais jovem.';
          msg = '−3 anos de idade';
          tone = 'good';
        } else {
          s.age += 3;
          years = 1.5;
          text = 'Do outro lado da fenda, o relógio da nave salta. Você sente o peso de anos que não viveu, e a Terra também envelheceu.';
          msg = '+3 anos de idade · +1,5 ano na Terra';
          tone = 'bad';
        }
        break;
      case 'fenda:cristais': {
        const c = irand(2, 3);
        this.gainRes({ cristal: c });
        s.hull = clamp(s.hull - Math.round(8 * this.armor), 0, 100);
        text = 'O braço robótico raspa a borda da fenda. Os fragmentos que voltam são cristais de tempo congelado, e o casco sai arranhado.';
        msg = `+${c} ◇ cristais · casco −${Math.round(8 * this.armor)}%`;
        break;
      }
      case 'nuvem:atravessar': {
        const c = irand(3, 5);
        const d = Math.round(irand(10, 16) * this.armor);
        this.gainRes({ cristal: c });
        s.energy = Math.min(this.energyMax, s.energy + 8);
        s.hull = clamp(s.hull - d, 0, 100);
        text = 'A Aurora mergulha na nuvem. Os coletores se enchem de cristais e de carga estática, enquanto milhares de lâminas minúsculas arranham o casco.';
        msg = `+${c} ◇ cristais · +8 energia · casco −${d}%`;
        break;
      }
      case 'nuvem:amostra':
        this.gainRes({ cristal: 1 });
        text = 'Você recolhe uma amostra pela borda da nuvem, sem arriscar o casco.';
        msg = '+1 ◇ cristal';
        break;
      case 'sinal:decodificar':
        if (s.energy < 3) return fail('Decodificar o sinal exige 3 de energia.');
        s.energy -= 3;
        if (this.scanLevel >= 2 || Math.random() < 0.6) {
          clue = this.edenClue(false, `Sinal fantasma em ${ctx.sys.star.name}`, 450);
          text = 'Depois de horas de processamento, o ruído vira imagem: um mapa estelar, com uma região pulsando. A área foi marcada no seu mapa.';
          msg = 'uma pista no mapa';
          tone = 'good';
        } else {
          this.addVisibility(15);
          text = 'O sinal responde quando você o decodifica. Era uma isca: alguém, em algum lugar, agora sabe que você está aqui.';
          msg = 'assinatura +15';
          tone = 'bad';
        }
        break;
      case 'geracional:suprimentos': {
        const m = irand(15, 25);
        s.materials += m;
        this.gainRes({ gelo: 2 });
        text = 'Os porões da nave-geração ainda guardam peças, água congelada e ferramentas de um povo que nunca chegou ao destino.';
        msg = `+${m} materiais · +2 ❅ gelo`;
        break;
      }
      case 'geracional:acordar':
        years = 0.2;
        clue = this.edenClue(true, `Sobrevivente da nave-geração`);
        text = 'Uma única cápsula de criogenia ainda funciona. A sobrevivente acorda por poucos minutos, aponta para uma estrela na janela e sussurra: "Era para lá que íamos". A direção foi marcada no seu mapa.';
        msg = 'uma direção precisa no mapa';
        tone = 'good';
        break;
      case 'dyson:acoplar':
        years = 0.3;
        s.energy = this.energyMax;
        this.gainRes({ liga: 1 });
        this.addVisibility(8);
        text = 'Os painéis do fragmento ainda captam a estrela. Você conecta a Aurora e o tanque se enche em poucas horas. Um pedaço da liga da estrutura vem junto.';
        msg = 'energia cheia · +1 ◆ liga · assinatura +8';
        tone = 'good';
        break;
      case 'lente:observar':
        years = 0.5;
        clue = this.edenClue(s.upgrades.telescopio > 0, `Lente gravitacional em ${ctx.sys.star.name}`, 600);
        text = s.upgrades.telescopio > 0
          ? 'O telescópio, ampliado pela lente, enxerga um planeta azul a milhares de anos-luz. A direção foi marcada no seu mapa.'
          : 'Sem um telescópio de verdade, a lente só mostra um borrão azul numa região do céu. A região foi marcada no seu mapa.';
        msg = 'uma pista no mapa';
        tone = 'good';
        break;
      default:
        return fail('Opção inválida.');
    }
    ctx.visit.used.an = 1;
    if (clue) s.clues.push(clue);
    progress.discover(`dest:an:${an.kind}`);
    this.addLog(`${ANOMALY_INFO[an.kind].label}: ${msg}.`, tone);
    this.advance(years);
    this.changed();
    return { ok: true, msg, text, clue };
  }

  // ---------- avarias ----------

  hasFault(id: FaultId): boolean {
    return this.state.faults?.includes(id) ?? false;
  }

  /** Desgaste do salto: efeitos das avarias ativas e chance de uma nova. */
  private jumpWear(dist: number, captured: boolean): FaultId[] {
    const s = this.state;
    if (this.hasFault('suporte')) {
      s.age += 0.5;
      this.addLog('Suporte de vida falhando: o ar rarefeito cobrou mais 6 meses do seu corpo.', 'bad');
    }
    if (this.hasFault('casco')) {
      s.hull = clamp(s.hull - 6, 0, 100);
      this.addLog('A rachadura no casco aumentou durante o salto: −6% de casco.', 'bad');
    }
    const out: FaultId[] = [];
    if (s.stats.jumps < 2 || s.faults.length >= 2) return out;
    const chance = Math.min(0.5, 0.1 + dist / 5000 + (captured ? 0.45 : 0));
    if (Math.random() >= chance) return out;
    const free = FAULT_IDS.filter((f) => !s.faults.includes(f));
    const f = free[Math.floor(Math.random() * free.length)];
    s.faults.push(f);
    out.push(f);
    this.addLog(`AVARIA: ${FAULTS[f].name} (${FAULTS[f].where}). ${FAULTS[f].effect}`, 'bad');
    this.checkEnd();
    return out;
  }

  /** Conserta uma avaria (o jogador precisa estar na estação). */
  fixFault(id: FaultId, improvise: boolean): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (!this.hasFault(id)) return { ok: false, msg: 'Nada para consertar aqui.' };
    const f = FAULTS[id];
    const mat = improvise ? f.improv : f.fix.materials;
    if (this.state.materials < mat) return { ok: false, msg: `O conserto exige ${mat} materiais.` };
    if (!improvise && !this.hasRes(f.fix.res)) return { ok: false, msg: `Faltam recursos: ${resText(f.fix.res)}.` };
    this.state.materials -= mat;
    if (!improvise) this.payRes(f.fix.res);
    this.state.faults = this.state.faults.filter((x) => x !== id);
    progress.flag(improvise ? 'gambiarra' : 'conserto');
    if (improvise) progress.flag('conserto');
    this.addLog(`Avaria consertada: ${f.name}${improvise ? ' (gambiarra)' : ''}.`, 'good');
    this.advance(0.05);
    this.changed();
    return { ok: true, msg: `✚ ${f.name}: consertado.` };
  }

  buyUpgrade(id: UpgradeId): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    const def = upgradeDef(id);
    const lvl = this.state.upgrades[id];
    if (lvl >= def.costs.length) return { ok: false, msg: 'Nível máximo atingido.' };
    const cost = def.costs[lvl];
    const extra = def.res?.[lvl] ?? {};
    if (this.state.materials < cost) return { ok: false, msg: `Faltam ${cost - this.state.materials} materiais.` };
    if (!this.hasRes(extra)) return { ok: false, msg: `Faltam recursos: ${resText(extra)}.` };
    this.state.materials -= cost;
    this.payRes(extra);
    this.state.upgrades[id] = lvl + 1;
    this.addLog(`Upgrade instalado: ${def.name} (nível ${lvl + 1}).`, 'good');
    this.advance(0.1);
    this.changed();
    return { ok: true, msg: `${def.name} → nível ${lvl + 1}.` };
  }

  /** Cheat: instala todos os upgrades no nível máximo, sem custo nem passagem de tempo. */
  maxUpgrades(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    if (this.allMaxed) return { ok: false, msg: 'Todos os upgrades já estão no máximo.' };
    for (const u of UPGRADES) this.state.upgrades[u.id] = u.costs.length;
    this.addLog('Código supernova aceito: todos os upgrades no nível máximo.', 'good');
    this.changed();
    return { ok: true, msg: 'Todos os upgrades no nível máximo.' };
  }

  /** Cheat: 9999 de materiais, recursos especiais e essência de buraco negro. */
  fillResources(): ActionResult {
    if (this.state.ended) return { ok: false, msg: 'Missão encerrada.' };
    const n = 9999;
    this.state.materials = n;
    this.state.res = { cristal: n, gelo: n, liga: n };
    this.state.essence = n;
    this.addLog(`Código motherlode aceito: ${n} de todos os materiais.`, 'good');
    this.changed();
    return { ok: true, msg: `${n} de materiais, ◇ cristais, ❅ gelo, ◆ liga e ✺ essência.` };
  }

  /** Chance de a declaração ser interceptada ("a floresta escuta"). */
  exposureRisk(mode: DeclareMode): number {
    const v = this.state.visibility / 100;
    if (mode === 'feixe') return Math.min(0.2, v * 0.15);
    return Math.min(0.95, 0.2 + v * 0.6 + (this.state.pact ? 0.3 : 0));
  }

  declare(idx: number, mode: DeclareMode): ActionResult {
    const ctx = this.requireSystem();
    if (!ctx) return { ok: false, msg: 'Nenhum sistema ao alcance.' };
    const planet = ctx.sys.planets[idx];
    if (planet.special === 'terra') return { ok: false, msg: 'A Terra está morrendo. Por isso você partiu.' };
    if (!ctx.visit.probed.includes(idx)) return { ok: false, msg: 'É preciso confirmar com uma sonda antes de declarar.' };
    if (planet.habit < 70) return { ok: false, msg: 'Habitabilidade baixa demais para sustentar a humanidade.' };
    if (mode === 'feixe') {
      if (!this.state.upgrades.feixe) return { ok: false, msg: 'Requer o Transmissor de Feixe Estreito.' };
      if (this.state.energy < 25) return { ok: false, msg: 'O feixe estreito exige 25 de energia.' };
      this.state.energy -= 25;
    }
    const exposed = Math.random() < this.exposureRisk(mode);
    this.addLog(`${planet.name} declarado como Nova Terra (${mode === 'feixe' ? 'feixe estreito' : 'transmissão aberta'}).`, 'good');
    this.finish(exposed ? 'exposta' : planet.habit >= 90 ? 'vitoria' : 'agridoce', planet);
    this.changed();
    return { ok: true, msg: 'Coordenadas transmitidas.' };
  }

  checkStranded(): void {
    if (this.state.ended || this.state.encounter) return;
    const minCost = this.jumpCost(60);
    if (this.state.energy >= minCost) return;
    const sys = this.currentSystem;
    if (sys) {
      const canScoop = sys.planets.some((p, i) => p.gas && this.usesLeft(`g${i}`, 2) > 0);
      const canStar = this.state.upgrades.coletor > 0 && this.usesLeft('star', 1) > 0;
      if (canScoop || canStar) return;
    }
    const near = this.nearBlackHole();
    if (near && !this.state.bhUsed.includes(near.bh.id)) return;
    if (this.state.hull > 20 && this.state.energy < 15) return;
    this.finish('perdido');
  }

  telescopeInfo(star: Star): { planets: number; rockyHZ: boolean; o2: boolean } | null {
    const lvl = this.state.upgrades.telescopio;
    if (lvl === 0) return null;
    const sys = this.system(star);
    const rockyHZ = sys.planets.some((p) => !p.gas && p.inHZ);
    let o2 = false;
    if (lvl >= 2) {
      const real = sys.planets.some((p) => !p.gas && p.atm === 'n2o2' && p.tempC > -20 && p.tempC < 60);
      const noise = hash32(star.id, this.state.seed, 5) / 4294967296 < 0.12;
      o2 = real || noise;
    }
    return { planets: sys.planets.length, rockyHZ, o2 };
  }
}

export const LANDINGS = 2;
/** Pousos por visita: luas rendem só um. */
export function landingsFor(idx: number): number {
  return idx >= MOON_BASE ? 1 : LANDINGS;
}
export const STAMINA_MAX = 100;
export const LANDING_COST = 2;
/** Depósitos de minério por pouso. */
export const DEPOSITS = 3;

export function fmtYears(y: number): string {
  if (y < 1) {
    const m = Math.round(y * 12);
    if (m < 1) return `${Math.max(1, Math.round(y * 52))} sem.`;
    return `${m} ${m === 1 ? 'mês' : 'meses'}`;
  }
  return `${r1(y).toLocaleString('pt-BR')} anos`;
}
