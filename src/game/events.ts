import { Galaxy, Star } from '../core/galaxy';

export type Clue =
  | { kind: 'circle'; x: number; y: number; r: number; label: string }
  | { kind: 'bearing'; x: number; y: number; angle: number; spread: number; dist: number; label: string };

export interface GameEvent {
  title: string;
  text: string;
  icon: string;
  tone: 'good' | 'bad' | 'neutral';
  hull?: number;
  energy?: number;
  materials?: number;
  age?: number;
  clue?: Clue;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const irand = (a: number, b: number) => Math.floor(rand(a, b + 1));

function bearingClue(star: Star, galaxy: Galaxy, label: string): Clue {
  const eden = galaxy.nearestEden(star.x, star.y);
  const ang = Math.atan2(eden.y - star.y, eden.x - star.x) + rand(-0.17, 0.17);
  const dist = Math.hypot(eden.x - star.x, eden.y - star.y) * rand(0.8, 1.2);
  return { kind: 'bearing', x: star.x, y: star.y, angle: ang, spread: 0.24, dist, label };
}

function dirName(angle: number): string {
  const dirs = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste'];
  const i = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return dirs[i];
}

export function rollArrivalEvent(star: Star, galaxy: Galaxy, armor: number): GameEvent | null {
  if (star.home) return null;
  let chance = 0.32;
  if (star.region === 'nebulosa') chance = 0.5;
  if (star.region === 'nucleo') chance = 0.55;
  if (Math.random() > chance) return null;

  const pool: [() => GameEvent, number][] = [
    [() => {
      const dmg = Math.round(irand(8, 20) * armor);
      return { title: 'Tempestade solar', icon: '☄︎', tone: 'bad', hull: -dmg,
        text: `Uma ejeção de massa coronal atingiu a Aurora segundos após a saída do buraco de minhoca. O casco sofreu ${dmg}% de dano.` };
    }, star.cls === 'M' || star.cls === 'O' || star.cls === 'B' ? 3 : 1.2],
    [() => {
      const dmg = Math.round(irand(5, 12) * armor);
      const mat = irand(4, 9);
      return { title: 'Campo de detritos', icon: '◆', tone: 'bad', hull: -dmg, materials: mat,
        text: `Você emergiu no meio de um enxame de asteroides. O casco levou ${dmg}% de dano, mas os braços robóticos recolheram ${mat} de materiais dos fragmentos.` };
    }, 1.2],
    [() => {
      const mat = irand(15, 32);
      return { title: 'Destroços de uma nave desconhecida', icon: '⌬', tone: 'good', materials: mat,
        text: `Uma estrutura metálica gira lentamente em órbita da estrela. Não é humana. A liga é estranha, mas reaproveitável: +${mat} de materiais.` };
    }, 1],
    [() => {
      const c = bearingClue(star, galaxy, `Sinal anômalo (${star.name})`) as Extract<Clue, { kind: 'bearing' }>;
      return { title: 'Sinal anômalo', icon: '⌇', tone: 'good', clue: c,
        text: `Os receptores captaram um pulso eletromagnético regular, quase biológico, vindo da direção ${dirName(c.angle)}, a cerca de ${Math.round(c.dist * 10).toLocaleString('pt-BR')} anos-luz. A direção foi marcada no mapa.` };
    }, 1.6],
    [() => {
      const eden = galaxy.nearestEden(star.x, star.y);
      const r = 650;
      const a = rand(0, Math.PI * 2);
      const off = rand(0, r * 0.55);
      const cx = Math.round(eden.x + Math.cos(a) * off);
      const cy = Math.round(eden.y + Math.sin(a) * off);
      return { title: 'Ruínas de uma civilização', icon: '⟁', tone: 'good',
        clue: { kind: 'circle', x: cx, y: cy, r, label: `Mapa estelar das ruínas` },
        text: `Numa lua deste sistema, a sonda automática encontrou ruínas cristalinas. Há um mapa estelar gravado na pedra, com uma estrela marcada repetidamente, como uma promessa. A região foi registrada no seu mapa (centro aprox. ${cx}, ${cy}).` };
    }, 0.7],
    [() => {
      const e = irand(10, 22);
      return { title: 'Anomalia gravitacional', icon: '◉', tone: 'good', energy: e,
        text: `A saída do buraco de minhoca ressoou com um poço gravitacional local e recarregou os capacitores: +${e} de energia.` };
    }, 1],
    [() => {
      const e = irand(5, 12);
      return { title: 'Vazamento no reator', icon: '⚠︎', tone: 'bad', energy: -e,
        text: `A transição foi turbulenta e uma das bobinas de contenção rompeu. Você perdeu ${e} de energia antes de isolar o vazamento.` };
    }, 1],
    [() => {
      const mat = irand(8, 15);
      return { title: 'Sonda Voyager-like perdida', icon: '✉︎', tone: 'neutral', materials: mat,
        text: `Você encontrou uma sonda de uma missão terrestre antiga, lançada séculos atrás por um buraco de minhoca experimental. Nela, um disco dourado com sons da Terra. Você toca a gravação e recicla o resto: +${mat} de materiais.` };
    }, 0.5],
  ];
  if (star.region === 'nucleo') {
    pool.push([() => {
      const dmg = Math.round(irand(10, 18) * armor);
      return { title: 'Radiação do núcleo', icon: '☢︎', tone: 'bad', hull: -dmg, age: 0.6,
        text: `A densidade de estrelas aqui é absurda. A radiação atravessou parte da blindagem: ${dmg}% de dano ao casco, e seu corpo sentiu o golpe (envelhecimento celular equivalente a ~7 meses).` };
    }, 3]);
  }
  if (star.region === 'nebulosa') {
    pool.push([() => {
      const e = irand(15, 28);
      return { title: 'Bolsão de matéria exótica', icon: '✺', tone: 'good', energy: e,
        text: `A nebulosa está saturada de partículas exóticas. Os coletores abriram automaticamente: +${e} de energia.` };
    }, 2]);
  }
  let total = 0;
  for (const [, w] of pool) total += w;
  let r = Math.random() * total;
  for (const [f, w] of pool) {
    r -= w;
    if (r <= 0) return f();
  }
  return pool[0][0]();
}
