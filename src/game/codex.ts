// Catálogo do Arquivo: entradas do códex, finais e conquistas.
// O progresso (o que já foi desbloqueado) fica em progress.ts e persiste entre missões.
import { STAR_INFO, STAR_ORDER, REGION_INFO, Region, StarClass } from '../core/galaxy';
import { KIND_INFO, PlanetKind } from '../core/system';
import { REAL_STARS } from '../core/realStars';
import { MOON_INFO, MoonTrait, STATION_INFO, StationKind, ANOMALY_INFO, AnomalyKind } from '../core/destinations';
import { RES_INFO, RES_IDS } from './resources';
import { UPGRADES } from './upgrades';
import type { Game, EndKind } from './game';

// ---------------------------------------------------------------- códex

export type CodexCat = 'estrelas' | 'regioes' | 'planetas' | 'destinos' | 'reais' | 'buracos' | 'alienigenas' | 'fenomenos' | 'recursos';

export const CODEX_CATS: { id: CodexCat; label: string; icon: string }[] = [
  { id: 'estrelas', label: 'Tipos de estrela', icon: '✷' },
  { id: 'planetas', label: 'Tipos de planeta', icon: '◍' },
  { id: 'destinos', label: 'Luas, estações e anomalias', icon: '⌬' },
  { id: 'regioes', label: 'Regiões da galáxia', icon: '⊚' },
  { id: 'reais', label: 'Via Láctea real', icon: '⊙' },
  { id: 'buracos', label: 'Buracos negros', icon: '●' },
  { id: 'alienigenas', label: 'Contatos', icon: '◼' },
  { id: 'fenomenos', label: 'Fenômenos', icon: '✺' },
  { id: 'recursos', label: 'Recursos', icon: '◇' },
];

export interface CodexEntry {
  id: string;
  cat: CodexCat;
  title: string;
  icon: string;
  text: string;
  /** Dica exibida enquanto a entrada está bloqueada. */
  hint: string;
  color?: string;
}

const KIND_TEXT: Record<PlanetKind, string> = {
  gasoso: 'Uma esfera colossal de hidrogênio e hélio, sem superfície. Inabitável, mas a atmosfera é um reservatório de energia para quem tem coragem de mergulhar nela.',
  gelo_gigante: 'Menor que um gigante gasoso, rico em água, amônia e metano congelados sob nuvens azuladas. Também serve para coleta atmosférica.',
  lava: 'Perto demais da estrela ou com vulcanismo descontrolado. Rios de rocha derretida cortam uma crosta fina. Rico em cristais, letal para o traje sem isolamento.',
  deserto: 'Seco, quente e ventoso. Às vezes guarda uma atmosfera respirável, mas a água é escassa, e cada gota vira disputa.',
  oceanico: 'A superfície inteira coberta por água. Promissor quando a temperatura e a atmosfera colaboram. Às vezes abriga criaturas.',
  terrestre: 'Rochoso, com água líquida, continentes e uma atmosfera densa o bastante. É o que a humanidade procura: mas a média não basta, os detalhes decidem.',
  gelado: 'Frio e escuro, com oceanos presos sob quilômetros de gelo. Rico em ❅ gelo e perigoso para o traje sem isolamento.',
  arido: 'Rocha nua sem atmosfera, cheia de crateras. Fácil de minerar, impossível de habitar.',
  toxico: 'Nuvens de enxofre e amônia, chuva ácida. Visto de longe, às vezes parece habitável: o scan orbital erra a atmosfera e produz falsos positivos.',
  estufa: 'Uma atmosfera espessa de CO₂ aprisiona o calor até a superfície derreter chumbo. Vênus é o exemplo clássico.',
};

const REGION_HINT = 'Salte para uma estrela nesta região da galáxia.';

const ALIENS: CodexEntry[] = [
  { id: 'alien:observador', cat: 'alienigenas', icon: '◼', title: 'O Observador',
    text: 'Um objeto de geometria impossível que absorve quase toda a luz. Ele pergunta com um único pulso. Responder é anunciar a sua posição; o silêncio às vezes é recompensado.',
    hint: 'Um encontro raro em sistemas ainda não visitados.' },
  { id: 'alien:apagada', cat: 'alienigenas', icon: '✶', title: 'A civilização apagada',
    text: 'Cidades vitrificadas sob uma crosta de vidro, uma estrela ferida de propósito. Os arquivos que sobraram mapeavam mundos vivos e contam por que gritar no escuro é perigoso.',
    hint: 'Um encontro raro em sistemas ainda não visitados.' },
  { id: 'alien:farol', cat: 'alienigenas', icon: '⚑', title: 'O farol de aviso',
    text: 'Uma boia antiquíssima repete a mesma mensagem em centenas de codificações: “Não respondam. Não transmitam. Escondam-se.” A tecnologia de camuflagem dela pode ser estudada.',
    hint: 'Um encontro raro em sistemas ainda não visitados.' },
  { id: 'alien:contato', cat: 'alienigenas', icon: '◌', title: 'Os Silenciosos',
    text: 'Uma voz num feixe tão estreito que só a Aurora poderia captá-lo. Oferecem um jardim e um jeito de falar sem gritar, em troca de uma promessa.',
    hint: 'O mais raro dos contatos. Só acontece uma vez por missão.' },
  { id: 'alien:cacador', cat: 'alienigenas', icon: '☄︎', title: 'Os caçadores',
    text: 'Pequenos, frios, escuros e rápidos. Não tentam contato. São a resposta da floresta escura a quem faz barulho demais: mantenha a assinatura baixa.',
    hint: 'Atraídos por uma assinatura alta.' },
];

const EVENTS: CodexEntry[] = [
  { id: 'ev:tempestade', cat: 'fenomenos', icon: '☄︎', title: 'Tempestade solar', text: 'Ejeções de massa coronal, mais comuns em anãs vermelhas e estrelas azuis. A blindagem reduz o estrago.', hint: 'Um evento de chegada.' },
  { id: 'ev:detritos', cat: 'fenomenos', icon: '◆', title: 'Campo de detritos', text: 'Sair do buraco de minhoca no meio de um enxame de asteroides machuca o casco, mas os braços robóticos aproveitam os fragmentos.', hint: 'Um evento de chegada.' },
  { id: 'ev:destrocos', cat: 'fenomenos', icon: '⌬', title: 'Destroços desconhecidos', text: 'Estruturas metálicas que não são humanas, girando em órbita. A liga é estranha, mas reaproveitável.', hint: 'Um evento de chegada.' },
  { id: 'ev:sinal', cat: 'fenomenos', icon: '⌇', title: 'Sinal anômalo', text: 'Um pulso eletromagnético regular, quase biológico. A direção dele costuma apontar para algo importante.', hint: 'Um evento de chegada.' },
  { id: 'ev:ruinas', cat: 'fenomenos', icon: '⟁', title: 'Ruínas alienígenas', text: 'Monólitos e inscrições de uma civilização desaparecida. Rendem ◆ liga alienígena e pistas sobre a Nova Terra.', hint: 'Reveladas pelo scan orbital, ou encontradas ao chegar.' },
  { id: 'ev:anomalia', cat: 'fenomenos', icon: '◉', title: 'Anomalia gravitacional', text: 'Um poço gravitacional local que ressoa com a saída do buraco de minhoca e recarrega os capacitores.', hint: 'Um evento de chegada.' },
  { id: 'ev:vazamento', cat: 'fenomenos', icon: '⚠︎', title: 'Vazamento no reator', text: 'Transições turbulentas podem romper as bobinas de contenção da energia exótica.', hint: 'Um evento de chegada.' },
  { id: 'ev:sonda', cat: 'fenomenos', icon: '✉︎', title: 'A sonda perdida', text: 'Uma missão terrestre antiga, lançada séculos atrás por um buraco de minhoca experimental. Leva um disco dourado com os sons da Terra.', hint: 'Um evento de chegada, bem raro.' },
  { id: 'ev:radiacao', cat: 'fenomenos', icon: '☢︎', title: 'Radiação do núcleo', text: 'A densidade de estrelas no núcleo galáctico é absurda, e a radiação atravessa cascos e corpos.', hint: 'Um evento do núcleo galáctico.' },
  { id: 'ev:exotica', cat: 'fenomenos', icon: '✺', title: 'Matéria exótica', text: 'Bolsões de partículas exóticas nas nebulosas, que os coletores convertem em energia de dobra.', hint: 'Um evento das nebulosas.' },
  { id: 'ev:avaria', cat: 'fenomenos', icon: '✚', title: 'Avarias', text: 'Saltos longos castigam a Aurora: reator, navegação, suporte de vida, estabilizador ou casco podem quebrar. A estação solta faíscas até ser consertada.', hint: 'Faça saltos longos.' },
  { id: 'ev:dilatacao', cat: 'fenomenos', icon: '⧗', title: 'Dilatação temporal', text: 'Perto de um buraco negro, o tempo escorre mais devagar para você do que para a Terra. Minutos na superfície custam anos lá fora.', hint: 'Pouse perto de um buraco negro.' },
  { id: 'ev:vida', cat: 'fenomenos', icon: '◉', title: 'Vida hostil', text: 'Criaturas que patrulham os depósitos com um cone de visão. Rochas bloqueiam o olhar delas, correr é mais rápido, e elas não se aproximam do módulo de pouso.', hint: 'Bem rara: alguns planetas habitados por criaturas.' },
];

/** Título de um evento de chegada → id no códex. */
export const EVENT_CODEX: Record<string, string> = {
  'Tempestade solar': 'ev:tempestade',
  'Campo de detritos': 'ev:detritos',
  'Destroços de uma nave desconhecida': 'ev:destrocos',
  'Sinal anômalo': 'ev:sinal',
  'Ruínas de uma civilização': 'ev:ruinas',
  'Anomalia gravitacional': 'ev:anomalia',
  'Vazamento no reator': 'ev:vazamento',
  'Sonda Voyager-like perdida': 'ev:sonda',
  'Radiação do núcleo': 'ev:radiacao',
  'Bolsão de matéria exótica': 'ev:exotica',
};

const BLACK_HOLES: CodexEntry[] = [
  { id: 'bh:sgra', cat: 'buracos', icon: '●', title: 'Sagitário A*', text: 'O buraco negro supermassivo no coração da Via Láctea, com cerca de 4 milhões de massas solares. A zona de captura dele é enorme, e o horizonte de eventos, fatal.', hint: 'Chegue perto demais do centro da galáxia… e sobreviva.' },
  { id: 'bh:estelar', cat: 'buracos', icon: '◐', title: 'Buraco negro estelar', text: 'O cadáver de uma estrela gigante. Cerca de 14 estão espalhados pelo disco galáctico, invisíveis até que a saída do buraco de minhoca caia na zona de captura.', hint: 'Seja capturado por um buraco negro estelar.' },
  { id: 'bh:penrose', cat: 'buracos', icon: '↻', title: 'Processo de Penrose', text: 'Na ergosfera de um buraco negro em rotação, dá para roubar energia do giro dele. Custa casco, mas enche o tanque.', hint: 'Use a energia da rotação de um buraco negro.' },
];

function realStarText(i: number): string {
  const r = REAL_STARS[i];
  const parts = [r.note, `Distância real: ${r.ly.toLocaleString('pt-BR')} anos-luz da Terra.`];
  if (r.planets?.length) parts.push(`Planetas conhecidos: ${r.planets.map((p) => p.name).join(', ')}.`);
  return parts.join(' ');
}

export const CODEX: CodexEntry[] = [
  ...STAR_ORDER.map((c: StarClass): CodexEntry => ({
    id: `cls:${c}`, cat: 'estrelas', icon: '✷', color: STAR_INFO[c].color,
    title: STAR_INFO[c].label, text: STAR_INFO[c].desc,
    hint: c === 'X' ? 'Muito raro: um sistema sem sol.' : 'Visite um sistema com uma estrela deste tipo.',
  })),
  ...(Object.keys(KIND_INFO) as PlanetKind[]).map((k): CodexEntry => ({
    id: `kind:${k}`, cat: 'planetas', icon: '◍', color: KIND_INFO[k].c1,
    title: KIND_INFO[k].label, text: KIND_TEXT[k], hint: 'Escaneie um planeta deste tipo.',
  })),
  ...(Object.keys(MOON_INFO) as MoonTrait[]).map((k): CodexEntry => ({
    id: `dest:lua:${k}`, cat: 'destinos', icon: MOON_INFO[k].icon, color: MOON_INFO[k].colors[0],
    title: MOON_INFO[k].label, text: MOON_INFO[k].desc, hint: 'Pouse numa lua deste tipo.',
  })),
  ...(Object.keys(STATION_INFO) as StationKind[]).map((k): CodexEntry => ({
    id: `dest:st:${k}`, cat: 'destinos', icon: STATION_INFO[k].icon, title: STATION_INFO[k].label, text: STATION_INFO[k].desc, hint: 'Acople numa estação deste tipo.',
  })),
  ...(Object.keys(ANOMALY_INFO) as AnomalyKind[]).map((k): CodexEntry => ({
    id: `dest:an:${k}`, cat: 'destinos', icon: ANOMALY_INFO[k].icon, color: ANOMALY_INFO[k].color,
    title: ANOMALY_INFO[k].label, text: ANOMALY_INFO[k].desc, hint: 'Investigue uma anomalia deste tipo.',
  })),
  ...(Object.keys(REGION_INFO) as Region[]).map((r): CodexEntry => ({
    id: `reg:${r}`, cat: 'regioes', icon: '⊚', title: REGION_INFO[r].label, text: REGION_INFO[r].desc, hint: REGION_HINT,
  })),
  { id: 'real:Sol', cat: 'reais', icon: '☉', color: STAR_INFO.G.color, title: 'Sol', text: 'O ponto de partida. Mercúrio, Vênus, uma Terra superaquecida e radioativa, Marte, o cinturão de asteroides e os quatro gigantes. Distância real: 0.', hint: 'O lar.' },
  ...REAL_STARS.map((r, i): CodexEntry => ({
    id: `real:${r.name}`, cat: 'reais', icon: '⊙', color: STAR_INFO[r.cls].color,
    title: r.name, text: realStarText(i),
    hint: r.ly < 100 ? 'Perto do Sistema Solar.' : 'Na vizinhança galáctica do Sol.',
  })),
  ...BLACK_HOLES,
  ...ALIENS,
  ...EVENTS,
  ...RES_IDS.map((id): CodexEntry => ({
    id: `res:${id}`, cat: 'recursos', icon: RES_INFO[id].icon, title: RES_INFO[id].name, text: RES_INFO[id].desc, hint: 'Colete este recurso.',
  })),
];

export const CODEX_BY_ID = new Map(CODEX.map((e) => [e.id, e]));

// ---------------------------------------------------------------- finais

export interface EndingDef {
  kind: EndKind;
  title: string;
  icon: string;
  summary: string;
  hint: string;
  tone: 'good' | 'mixed' | 'bad';
  secret?: boolean;
}

export const ENDINGS: EndingDef[] = [
  { kind: 'vitoria', title: 'Nova Terra', icon: '⊕', tone: 'good', summary: 'Você encontrou um mundo com habitabilidade de 90% ou mais e as Arcas partiram em segurança.', hint: 'Declare um planeta com habitabilidade confirmada ≥ 90% sem ser ouvido.' },
  { kind: 'agridoce', title: 'Um lar imperfeito', icon: '◐', tone: 'mixed', summary: 'Você declarou um mundo duro, entre 70% e 89%. A humanidade sobrevive, com sacrifícios.', hint: 'Declare um mundo bom, mas não excelente.' },
  { kind: 'exposta', title: 'A floresta escuta', icon: '◑', tone: 'mixed', summary: 'A declaração foi interceptada. A colônia cresceu por quarenta anos, até que uma estrela nova surgiu no céu.', hint: 'Anuncie a Nova Terra alto demais.' },
  { kind: 'prazo', title: 'O silêncio', icon: '●', tone: 'bad', summary: 'Cem anos se passaram na Terra e as transmissões pararam.', hint: 'Deixe o prazo da Terra se esgotar.' },
  { kind: 'idade', title: 'Fim da jornada', icon: '†', tone: 'bad', summary: 'Seu corpo cedeu antes da missão terminar.', hint: 'Envelheça a bordo.' },
  { kind: 'casco', title: 'Casco rompido', icon: '✸', tone: 'bad', summary: 'O casco da Aurora não aguentou mais.', hint: 'Deixe o casco chegar a zero.' },
  { kind: 'perdido', title: 'À deriva', icon: '⊶', tone: 'bad', summary: 'Sem energia para saltar e sem como coletar mais, a Aurora ficou imóvel entre as estrelas.', hint: 'Fique sem energia longe de qualquer fonte.' },
  { kind: 'buraco_negro', title: 'O horizonte', icon: '●', tone: 'bad', summary: 'A saída do buraco de minhoca se abriu além do horizonte de eventos.', hint: 'Salte para dentro de um buraco negro.' },
  { kind: 'floresta', title: 'A floresta respondeu', icon: '☄︎', tone: 'bad', summary: 'Um caçador encontrou a Aurora.', hint: 'Faça barulho demais e não consiga fugir.' },
  { kind: 'paralelo', title: 'Universo Paralelo', icon: '◎', tone: 'good', secret: true, summary: 'Sob o gelo de enxofre de Io, um portal deixado por uma entidade antiga levou você a um universo onde a Terra nunca adoeceu.', hint: 'Final secreto. Algo espera sob uma lua de Júpiter.' },
  { kind: 'guerra', title: 'Guerra nas estrelas', icon: '✦', tone: 'good', secret: true, summary: 'A Aurora deixou a Via Láctea na velocidade da luz e encontrou uma Terra entre as galáxias… e uma guerra antiga.', hint: 'Final secreto. Dizem que exige uma nave completa.' },
];

// ---------------------------------------------------------------- conquistas

/** O que as conquistas podem consultar além do estado da missão. */
export interface ProgressView {
  codex: Record<string, number>;
  endings: Record<string, number>;
  flags: Record<string, number>;
  runs: number;
}

export interface AchievementDef {
  id: string;
  icon: string;
  title: string;
  desc: string;
  secret?: boolean;
  /** g é null quando não há missão em andamento (só testa o progresso global). */
  test: (g: Game | null, p: ProgressView) => boolean;
}

const has = (p: ProgressView, prefix: string) => Object.keys(p.codex).filter((k) => k.startsWith(prefix)).length;
const total = (prefix: string) => CODEX.filter((e) => e.id.startsWith(prefix)).length;
const ended = (g: Game | null, ...kinds: EndKind[]) => !!g?.state.ended && kinds.includes(g.state.ended.kind);

export const ACHIEVEMENTS: AchievementDef[] = [
  // exploração
  { id: 'primeiro_salto', icon: '⟿', title: 'Dobrando o espaço', desc: 'Faça o primeiro salto por buraco de minhoca.', test: (g) => (g?.state.stats.jumps ?? 0) >= 1 },
  { id: 'saltos_50', icon: '⟿', title: 'Viajante frequente', desc: 'Faça 50 saltos numa única missão.', test: (g) => (g?.state.stats.jumps ?? 0) >= 50 },
  { id: 'dist_10k', icon: '↔', title: 'Dez mil anos-luz', desc: 'Percorra 10.000 anos-luz numa missão.', test: (g) => (g?.state.stats.distance ?? 0) >= 1000 },
  { id: 'dist_100k', icon: '⁂', title: 'De ponta a ponta', desc: 'Percorra 100.000 anos-luz, o diâmetro da galáxia, numa missão.', test: (g) => (g?.state.stats.distance ?? 0) >= 10000 },
  { id: 'sistemas_25', icon: '✷', title: 'Cartógrafo', desc: 'Visite 25 sistemas numa missão.', test: (g) => !!g && Object.keys(g.state.visited).length >= 25 },
  { id: 'vazio', icon: '·', title: 'No meio do nada', desc: 'Termine um salto no vazio interestelar.', test: (g) => (g?.state.stats.deepSpace ?? 0) >= 1 },
  { id: 'nucleo', icon: '☢︎', title: 'Coração da galáxia', desc: 'Visite uma estrela do núcleo galáctico.', test: (_g, p) => !!p.codex['reg:nucleo'] },
  { id: 'vizinhos', icon: '⊙', title: 'Vizinhança', desc: 'Visite 5 estrelas reais além do Sol.', test: (_g, p) => has(p, 'real:') - (p.codex['real:Sol'] ? 1 : 0) >= 5 },
  { id: 'cacador_exo', icon: '♄', title: 'Caçador de exoplanetas', desc: 'Visite 15 estrelas reais além do Sol.', test: (_g, p) => has(p, 'real:') - (p.codex['real:Sol'] ? 1 : 0) >= 15 },
  // ciência
  { id: 'primeira_sonda', icon: '⊶', title: 'Pé no chão', desc: 'Lance a primeira sonda.', test: (g) => (g?.state.stats.probes ?? 0) >= 1 },
  { id: 'sondas_20', icon: '⊶', title: 'Ciência de verdade', desc: 'Lance 20 sondas numa missão.', test: (g) => (g?.state.stats.probes ?? 0) >= 20 },
  { id: 'candidato_70', icon: '✿', title: 'Quase lá', desc: 'Confirme com uma sonda um planeta com 70% ou mais.', test: (g) => !!g && Object.values(g.state.visited).some((v) => (v.best ?? 0) >= 70) },
  { id: 'estrelas_todas', icon: '✷', title: 'Taxonomista estelar', desc: 'Registre todos os tipos de estrela no códex.', test: (_g, p) => has(p, 'cls:') >= total('cls:') },
  { id: 'planetas_todos', icon: '◍', title: 'Planetólogo', desc: 'Registre todos os tipos de planeta no códex.', test: (_g, p) => has(p, 'kind:') >= total('kind:') },
  { id: 'codex_metade', icon: '≡', title: 'Enciclopedista', desc: 'Desbloqueie metade do códex.', test: (_g, p) => Object.keys(p.codex).length >= Math.ceil(CODEX.length / 2) },
  // nave
  { id: 'robo', icon: '⚙︎', title: 'Companhia', desc: 'Construa o robô minerador.', test: (g) => (g?.state.upgrades.robo ?? 0) >= 1 },
  { id: 'robo_max', icon: '⚙︎', title: 'Linha de produção', desc: 'Melhore o robô minerador até o nível máximo.', test: (g) => (g?.state.upgrades.robo ?? 0) >= (UPGRADES.find((u) => u.id === 'robo')?.costs.length ?? 3) },
  { id: 'conserto', icon: '✚', title: 'Mão na massa', desc: 'Conserte uma avaria da nave.', test: (_g, p) => !!p.flags.conserto },
  { id: 'gambiarra', icon: '✚', title: 'Gambiarra', desc: 'Conserte uma avaria improvisando.', test: (_g, p) => !!p.flags.gambiarra },
  { id: 'nave_completa', icon: '⚙︎', title: 'Nave completa', desc: 'Leve todos os upgrades ao nível máximo.', test: (g) => !!g?.allMaxed },
  // perigo
  { id: 'captura', icon: '◐', title: 'Escapei por pouco', desc: 'Sobreviva à captura de um buraco negro.', test: (g) => (g?.state.stats.captures ?? 0) >= 1 && !ended(g, 'buraco_negro') },
  { id: 'penrose', icon: '↻', title: 'Ladrão de rotação', desc: 'Use o Processo de Penrose.', test: (_g, p) => !!p.codex['bh:penrose'] },
  { id: 'dilatacao', icon: '⧗', title: 'Interestelar', desc: 'Pouse num planeta com dilatação temporal.', test: (_g, p) => !!p.codex['ev:dilatacao'] },
  { id: 'casco_10', icon: '✱', title: 'Por um fio', desc: 'Continue a missão com o casco abaixo de 10%.', test: (g) => !!g && !g.state.ended && g.state.hull > 0 && g.state.hull < 10 },
  { id: 'veterano', icon: '✪', title: 'Veterano', desc: 'Chegue aos 75 anos ainda em missão.', test: (g) => !!g && !g.state.ended && g.state.age >= 75 },
  // floresta escura
  { id: 'contato', icon: '◼', title: 'Não estamos sós', desc: 'Tenha um encontro alienígena.', test: (_g, p) => has(p, 'alien:') >= 1 },
  { id: 'contatos_todos', icon: '◌', title: 'Xenólogo', desc: 'Registre todos os tipos de contato alienígena.', test: (_g, p) => has(p, 'alien:') >= total('alien:') },
  { id: 'pacto', icon: '⇄', title: 'A promessa', desc: 'Aceite o acordo dos Silenciosos.', test: (g) => !!g?.state.pact },
  { id: 'fuga', icon: '≈', title: 'Ainda não', desc: 'Sobreviva a um caçador.', test: (_g, p) => !!p.flags.fuga },
  { id: 'ruinas', icon: '⟁', title: 'Arqueólogo', desc: 'Explore ruínas alienígenas.', test: (_g, p) => !!p.flags.ruinas },
  // finais
  { id: 'fim_vitoria', icon: '⊕', title: 'Lar', desc: 'Encontre a Nova Terra.', test: (_g, p) => !!p.endings.vitoria },
  { id: 'fim_folga', icon: '◷', title: 'Com folga', desc: 'Encontre a Nova Terra com 50 anos ou mais de prazo sobrando.', test: (g) => ended(g, 'vitoria') && g!.yearsLeft >= 50 },
  { id: 'fim_fantasma', icon: '◌', title: 'Fantasma', desc: 'Encontre a Nova Terra com a assinatura abaixo de 15.', test: (g) => ended(g, 'vitoria') && g!.state.visibility < 15 },
  { id: 'fim_eden', icon: '✧', title: 'Éden', desc: 'Declare um mundo com 97% ou mais de habitabilidade.', test: (g) => ended(g, 'vitoria') && (g!.state.ended!.habit ?? 0) >= 97 },
  { id: 'fim_ruim', icon: '●', title: 'Lições aprendidas', desc: 'Veja 3 finais diferentes.', test: (_g, p) => Object.keys(p.endings).length >= 3 },
  { id: 'fim_todos', icon: '♛', title: 'Todos os caminhos', desc: 'Veja todos os finais.', test: (_g, p) => Object.keys(p.endings).length >= ENDINGS.length },
  { id: 'fim_paralelo', icon: '◎', title: 'Do outro lado', desc: 'Atravesse o portal sob Io.', secret: true, test: (_g, p) => !!p.endings.paralelo },
  { id: 'fim_guerra', icon: '✦', title: 'Numa galáxia distante', desc: 'Deixe a Via Láctea na velocidade da luz.', secret: true, test: (_g, p) => !!p.endings.guerra },
  { id: 'missoes_5', icon: '✪', title: 'Insistente', desc: 'Termine 5 missões.', test: (_g, p) => p.runs >= 5 },
];
