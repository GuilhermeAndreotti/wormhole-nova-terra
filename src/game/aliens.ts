// Encontros alienígenas (muito raros) inspirados na hipótese da floresta escura:
// o universo é silencioso porque quem se revela é eliminado.
import type { Game } from './game';
import type { Clue } from './events';
import { UPGRADES } from './upgrades';

export type EncounterType = 'observador' | 'apagada' | 'farol' | 'contato' | 'cacador';

export interface EncounterState {
  type: EncounterType;
  starId: number | null;
}

export interface EncounterChoice {
  id: string;
  label: string;
  sub: string;
  disabled?: boolean;
  danger?: boolean;
}

export interface EncounterView {
  title: string;
  icon: string;
  text: string[];
  choices: EncounterChoice[];
}

export interface EncounterOutcome {
  title: string;
  icon: string;
  text: string;
  tone: 'good' | 'bad' | 'neutral';
  clue?: Clue;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const irand = (a: number, b: number) => Math.floor(rand(a, b + 1));

export const SYSTEM_ENCOUNTER_CHANCE = 0.1;

export function rollSystemEncounter(g: Game): EncounterType | null {
  if (Math.random() > SYSTEM_ENCOUNTER_CHANCE) return null;
  const pool: [EncounterType, number][] = [['observador', 35], ['apagada', 30], ['farol', 25]];
  if (!g.state.pactOffered) pool.push(['contato', 10]);
  let total = 0;
  for (const [, w] of pool) total += w;
  let r = Math.random() * total;
  for (const [t, w] of pool) {
    r -= w;
    if (r <= 0) return t;
  }
  return 'observador';
}

export function hideChance(g: Game): number {
  const c = 0.8 - g.state.visibility / 180 + 0.08 * g.state.upgrades.amortecedor;
  return Math.max(0.15, Math.min(0.9, c));
}

function edenCircle(g: Game, r: number, label: string): Clue {
  const { x, y } = g.state.pos;
  const eden = g.galaxy.nearestEden(x, y);
  const a = rand(0, Math.PI * 2);
  const off = rand(0, r * 0.5);
  return { kind: 'circle', x: Math.round(eden.x + Math.cos(a) * off), y: Math.round(eden.y + Math.sin(a) * off), r, label };
}

export function encounterView(g: Game, e: EncounterState): EncounterView {
  const s = g.state;
  switch (e.type) {
    case 'observador':
      return {
        title: 'O Observador', icon: '◼',
        text: [
          'Os sensores registram uma anomalia em órbita alta: um objeto de geometria impossível, que absorve quase toda a luz que recebe. Não emite calor nem sinais de rádio.',
          'Então ele emite um único pulso, curto e preciso, apontado diretamente para a Aurora. Parece uma pergunta.',
          'Você se lembra da floresta escura.',
        ],
        choices: [
          { id: 'responder', label: 'Responder com uma saudação', sub: 'Revela a sua posição · assinatura +40', danger: true },
          { id: 'silencio', label: 'Desligar tudo e esperar em silêncio', sub: '~3 meses à deriva · assinatura −15' },
        ],
      };
    case 'apagada':
      return {
        title: 'A civilização apagada', icon: '✶',
        text: [
          'Este sistema já foi habitado. Os sensores mostram cidades vitrificadas sob uma crosta de vidro escuro e órbitas entulhadas de satélites mortos.',
          'A estrela parece errada: mais fria e instável, como se alguém a tivesse ferido de propósito.',
          'Num dos satélites, um arquivo ainda funciona. A última entrada, traduzida pelo computador de bordo, diz: “Nós gritamos para o escuro para provar que não estávamos sozinhos. O escuro respondeu.”',
        ],
        choices: [
          { id: 'arquivos', label: 'Recuperar os arquivos astronômicos', sub: `${g.probeCost} materiais · eles mapearam mundos vivos`, disabled: s.materials < g.probeCost },
          { id: 'partir', label: 'Recolher destroços e partir', sub: '+ materiais' },
        ],
      };
    case 'farol': {
      const maxed = s.upgrades.amortecedor >= UPGRADES.find((u) => u.id === 'amortecedor')!.costs.length;
      return {
        title: 'O farol de aviso', icon: '⚑',
        text: [
          'Uma boia artificial, pequena e antiquíssima, dispara um feixe estreito na sua direção assim que você chega. A mensagem se repete em centenas de codificações, como se quisesse ser entendida por qualquer um.',
          'O computador de bordo decifra a forma mais simples: “Não respondam. Não transmitam. Escondam-se.”',
          'Quem a construiu não está mais aqui.',
        ],
        choices: [
          { id: 'estudar', label: 'Estudar a tecnologia de camuflagem', sub: maxed ? 'Seu amortecedor já está no máximo' : '~5 meses · Amortecedor de Assinatura +1 nível', disabled: maxed },
          { id: 'desmontar', label: 'Desmontar a boia', sub: '+ materiais · assinatura −8' },
          { id: 'deixar', label: 'Deixar o farol em paz', sub: 'Talvez salve quem vier depois' },
        ],
      };
    }
    case 'contato':
      return {
        title: 'Os Silenciosos', icon: '◌',
        text: [
          'Nada nos sensores. Então, uma voz no sistema de comunicação: um feixe tão estreito e tão fraco que só a Aurora, exatamente aqui, poderia captá-lo.',
          '“Sabemos o que procuram. Já vimos outros como vocês: barulhentos, jovens, com pressa. A maioria não dura.”',
          '“Podemos indicar um jardim e dar a vocês um jeito de falar sem gritar. Em troca, prometam: nunca gritem nesta floresta.”',
        ],
        choices: [
          { id: 'aceitar', label: 'Aceitar o acordo', sub: 'Pista precisa + Transmissor de Feixe Estreito' },
          { id: 'recusar', label: 'Recusar', sub: 'Eles desaparecem' },
        ],
      };
    case 'cacador':
      return {
        title: 'Algo nos encontrou', icon: '☄︎',
        text: [
          'Alarme de proximidade. Um objeto pequeno, frio e escuro se aproxima a uma fração considerável da velocidade da luz, numa trajetória que não tem nada de natural.',
          'Não há tentativa de contato, nem precisa haver. É assim que a floresta responde a quem faz barulho.',
        ],
        choices: [
          { id: 'saltar', label: 'Salto de emergência às cegas', sub: s.energy >= 15 ? '15 energia · destino aleatório a até 25.000 anos-luz' : 'Energia insuficiente (15)', disabled: s.energy < 15 },
          { id: 'fingir', label: 'Desligar tudo e fingir-se de morto', sub: `Chance estimada de passar despercebido: ${Math.round(hideChance(g) * 100)}%`, danger: true },
        ],
      };
  }
}

export function resolveEncounter(g: Game, e: EncounterState, choice: string): EncounterOutcome {
  const s = g.state;
  switch (e.type) {
    case 'observador':
      if (choice === 'responder') {
        g.addVisibility(40, false);
        if (Math.random() < 0.3) {
          const clue = edenCircle(g, 320, 'Coordenadas do Observador');
          return { title: 'Resposta', icon: '◼', tone: 'neutral', clue,
            text: 'A estrutura responde com uma sequência de coordenadas e um único símbolo, que o tradutor interpreta como “jardim”. Depois, simplesmente some. O eco da sua saudação continua viajando pela galáxia, e qualquer um pode ouvi-lo. A região foi marcada no mapa.' };
        }
        s.hunterNext = 0;
        return { title: 'Silêncio', icon: '◼', tone: 'bad',
          text: 'A estrutura não responde. Ela se apaga, como se nunca tivesse existido. Mas o seu pulso continua atravessando o espaço, e você tem a nítida sensação de que alguém, em algum lugar, anotou a sua posição.' };
      }
      g.addVisibility(-15, false);
      g.advance(0.25, 1);
      if (Math.random() < 0.35) {
        s.materials += 20;
        return { title: 'Silêncio recompensado', icon: '◼', tone: 'good',
          text: 'Depois de semanas sem nenhuma emissão, a estrutura se afasta. No lugar onde ela estava flutua um fragmento de liga desconhecida, como uma gorjeta pelo bom comportamento. +20 materiais.' };
      }
      return { title: 'Silêncio', icon: '◼', tone: 'neutral',
        text: 'Depois de semanas de silêncio absoluto, a estrutura se afasta e desaparece. Você nunca saberá o que era. Talvez seja melhor assim.' };

    case 'apagada':
      if (choice === 'arquivos' && s.materials >= g.probeCost) {
        s.materials -= g.probeCost;
        const { x, y } = s.pos;
        const eden = g.galaxy.nearestEden(x, y);
        const ang = Math.atan2(eden.y - y, eden.x - x) + rand(-0.08, 0.08);
        const dist = Math.hypot(eden.x - x, eden.y - y) * rand(0.9, 1.1);
        const clue: Clue = { kind: 'bearing', x, y, angle: ang, spread: 0.15, dist, label: 'Arquivos da civilização apagada' };
        return { title: 'Os arquivos', icon: '✶', tone: 'good', clue,
          text: 'Os arquivos guardam séculos de observações. Um mundo aparece marcado repetidamente, com uma anotação que o tradutor interpreta como “não visitar: alguém pode estar olhando”. A direção foi marcada no seu mapa.' };
      }
      s.materials += 18;
      return { title: 'Partida silenciosa', icon: '✶', tone: 'neutral',
        text: 'Você recolhe o que pode dos destroços orbitais e parte em silêncio. +18 materiais. A lição fica com você.' };

    case 'farol':
      if (choice === 'estudar') {
        g.advance(0.4, 1);
        s.upgrades.amortecedor = Math.min(2, s.upgrades.amortecedor + 1);
        return { title: 'Engenharia reversa', icon: '⚑', tone: 'good',
          text: 'Meses de engenharia reversa depois, a Aurora fica um pouco mais difícil de ver. Amortecedor de Assinatura melhorado.' };
      }
      if (choice === 'desmontar') {
        s.materials += 22;
        g.addVisibility(-8, false);
        return { title: 'Farol desmontado', icon: '⚑', tone: 'neutral',
          text: 'Você silencia a boia e aproveita as peças. +22 materiais. O setor volta ao silêncio.' };
      }
      return { title: 'O aviso continua', icon: '⚑', tone: 'neutral',
        text: 'Você deixa o farol transmitindo para quem vier depois. Talvez ele salve alguém.' };

    case 'contato':
      s.pactOffered = true;
      if (choice === 'aceitar') {
        s.pact = true;
        s.upgrades.feixe = 1;
        const clue = edenCircle(g, 120, 'Jardim dos Silenciosos');
        return { title: 'O acordo', icon: '◌', tone: 'good', clue,
          text: 'O feixe entrega um mapa e um pacote de engenharia que o computador de bordo leva dias para entender. Agora você tem um Transmissor de Feixe Estreito. Depois, silêncio. Você tem a impressão de que eles continuarão ouvindo, para conferir se você cumpre a promessa.' };
      }
      return { title: 'Recusa', icon: '◌', tone: 'neutral', text: 'O feixe se apaga. Você nunca mais os ouve.' };

    case 'cacador':
      if (choice === 'saltar' && s.energy >= 15) {
        s.energy -= 15;
        const r = g.blindJump(irand(800, 2500), rand(0, Math.PI * 2));
        g.addVisibility(-25, false);
        return { title: 'Fuga às cegas', icon: '☄︎', tone: r.capture ? 'bad' : 'good',
          text: 'Você salta sem coordenadas. Quando o túnel se fecha, o objeto ficou para trás, a milhares de anos-luz. Por enquanto.' +
            (r.capture ? ` Mas a saída caiu na zona de captura de ${r.capture.name}: casco −${r.capture.dmg}%, e ${r.capture.years} anos se passaram na Terra.` : '') };
      }
      if (Math.random() < hideChance(g)) {
        g.addVisibility(-35, false);
        g.advance(0.5, 1);
        return { title: 'Despercebido', icon: '☄︎', tone: 'good',
          text: 'Reator desligado, suporte de vida no mínimo, nenhuma emissão. O objeto passa a poucos milhares de quilômetros, hesita... e segue em frente. Você passa seis meses no escuro antes de ousar religar os sistemas.' };
      }
      {
        const dmg = Math.round(irand(45, 75) * g.armor);
        s.hull = Math.max(0, s.hull - dmg);
        g.addLog(`Atacado por um caçador: casco −${dmg}%.`, 'bad');
        if (s.hull <= 0) {
          g.finish('floresta');
          return { title: 'A floresta respondeu', icon: '☄︎', tone: 'bad', text: 'O objeto não hesita.' };
        }
        g.addVisibility(-10, false);
        return { title: 'Atingido', icon: '☄︎', tone: 'bad',
          text: `O objeto não hesita. O impacto atravessa a blindagem e parte da Aurora vira vapor (casco −${dmg}%). Você sobrevive por pouco. Ele não volta: talvez tenha concluído que você está morto.` };
      }
  }
}
