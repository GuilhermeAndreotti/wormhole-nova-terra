import type { ResBag } from './resources';

export type UpgradeId = 'estabilizador' | 'tanque' | 'scanner' | 'sondas' | 'coletor' | 'blindagem' | 'crio' | 'telescopio' | 'amortecedor' | 'feixe' | 'robo' | 'traje' | 'mergulho';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  levels: string[]; // descrição do efeito em cada nível (índice 0 = base)
  costs: number[]; // custo em materiais para atingir o nível i+1
  /** Recursos especiais exigidos para atingir o nível i+1 (além dos materiais). */
  res?: ResBag[];
}

export const IMPRECISION = [0.07, 0.045, 0.025, 0.012];
export const TANK = [100, 140, 180, 230];
export const SHIP_FACTOR = [0.25, 0.08];
export const ARMOR = [1, 0.6, 0.3];
export const PROBE_COST = [12, 7];
export const STEALTH = [1, 0.6, 0.3];
/** Faixa de temperatura (°C) que o traje EVA aguenta em cada nível. */
export const SUIT_RANGE: [number, number][] = [[-60, 70], [-120, 150], [-180, 260], [-273, 460]];
/** Faixa em que o traje não sofre nada (fora dela ele desgasta aos poucos). */
export const SUIT_COMFORT: [number, number] = [-35, 50];

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'estabilizador', name: 'Estabilizador de Salto', icon: '◎',
    desc: 'Reduz o desvio ao sair do buraco de minhoca.',
    levels: ['Desvio de 7% da distância', 'Desvio de 4,5%', 'Desvio de 2,5%', 'Desvio de 1,2%'],
    costs: [25, 45, 70],
    res: [{}, { cristal: 2 }, { cristal: 3, liga: 1 }],
  },
  {
    id: 'tanque', name: 'Tanque de Matéria Exótica', icon: '⬡',
    desc: 'Aumenta a capacidade máxima de energia.',
    levels: ['100 de energia', '140 de energia', '180 de energia', '230 de energia'],
    costs: [20, 40, 60],
    res: [{}, { gelo: 2 }, { gelo: 4 }],
  },
  {
    id: 'scanner', name: 'Scanner Espectral', icon: '◈',
    desc: 'O scan orbital revela mais atributos, com menos erro.',
    levels: ['Temperatura, gravidade, atmosfera', '+ pressão, água, radiação', '+ campo magnético, precisão máxima'],
    costs: [30, 60],
    res: [{}, { cristal: 2 }],
  },
  {
    id: 'sondas', name: 'Fábrica de Sondas', icon: '⇣',
    desc: 'Barateia a fabricação de sondas de superfície.',
    levels: ['Sonda custa 12 materiais', 'Sonda custa 7 materiais'],
    costs: [30],
  },
  {
    id: 'coletor', name: 'Coletor Estelar', icon: '☀︎',
    desc: 'Permite extrair energia diretamente da coroa da estrela.',
    levels: ['Indisponível', 'Coleta estelar liberada'],
    costs: [40],
    res: [{ gelo: 2 }],
  },
  {
    id: 'blindagem', name: 'Blindagem do Casco', icon: '▣',
    desc: 'Reduz o dano de tempestades, radiação e detritos.',
    levels: ['Dano normal', 'Dano -40%', 'Dano -70%'],
    costs: [25, 50],
    res: [{}, { cristal: 2 }],
  },
  {
    id: 'crio', name: 'Criocâmara', icon: '❄︎',
    desc: 'Hiberna durante os saltos: o corpo envelhece bem menos.',
    levels: ['Envelhece 25% do tempo do salto', 'Envelhece 8% do tempo do salto'],
    costs: [35],
    res: [{ gelo: 3 }],
  },
  {
    id: 'telescopio', name: 'Telescópio de Longo Alcance', icon: '✧',
    desc: 'Mostra detalhes de estrelas distantes no mapa.',
    levels: ['Apenas classe estelar', '+ nº de planetas e rochosos na zona habitável', '+ assinatura espectral de N₂/O₂'],
    costs: [30, 55],
    res: [{}, { cristal: 3 }],
  },
  {
    id: 'amortecedor', name: 'Amortecedor de Assinatura', icon: '◐',
    desc: 'Abafa as ondas gravitacionais dos saltos e o brilho do reator. Menos assinatura, menos atenção.',
    levels: ['Assinatura normal', 'Assinatura -40%', 'Assinatura -70%'],
    costs: [30, 55],
    res: [{}, { liga: 1 }],
  },
  {
    id: 'feixe', name: 'Transmissor de Feixe Estreito', icon: '⟶',
    desc: 'Envia mensagens à Terra num feixe criptografado e quase indetectável.',
    levels: ['Apenas transmissão aberta', 'Feixe estreito disponível'],
    costs: [35],
    res: [{ cristal: 2 }],
  },
  {
    id: 'robo', name: 'Robô minerador', icon: '⚙︎',
    desc: 'Montado na bancada do laboratório. Ao chegar num sistema, ele desce sozinho e minera planetas rochosos para você.',
    levels: ['Não construído', 'Minera 1 planeta por sistema', 'Minera 2 planetas por sistema', 'Minera 3 planetas por sistema'],
    costs: [40, 65, 95],
    res: [{}, { gelo: 2 }, { cristal: 2, liga: 1 }],
  },
  {
    id: 'traje', name: 'Traje EVA', icon: '☊',
    desc: 'Isolamento térmico, aquecedores e refrigeração do traje. Define quais planetas você aguenta pisar: os distantes são gelados e escuros, os próximos da estrela são fornos.',
    levels: ['Aguenta de −60 °C a 70 °C', 'Aguenta de −120 °C a 150 °C', 'Aguenta de −180 °C a 260 °C', 'Aguenta de −273 °C a 460 °C'],
    costs: [30, 55, 85],
    res: [{ gelo: 1 }, { gelo: 2, cristal: 2 }, { cristal: 3, liga: 1 }],
  },
  {
    id: 'mergulho', name: 'Módulo de Mergulho', icon: '≈',
    desc: 'Nadadeiras, lastro e reciclador de oxigênio para o traje. Sem ele, nos mundos oceânicos você só anda pela ilha e pela água rasa.',
    levels: ['Só água rasa', 'Mergulha nos recifes (até 3 m)', 'Mergulha no abismo, mais rápido e gastando menos oxigênio'],
    costs: [35, 60],
    res: [{}, { gelo: 2, cristal: 1 }],
  },
];

export function upgradeDef(id: UpgradeId): UpgradeDef {
  return UPGRADES.find((u) => u.id === id)!;
}
