// Recursos especiais (além dos materiais comuns) e avarias da nave.

export type ResId = 'cristal' | 'gelo' | 'liga';
export type ResBag = Partial<Record<ResId, number>>;

export const RES_INFO: Record<ResId, { name: string; icon: string; desc: string }> = {
  cristal: { name: 'Cristais', icon: '◇', desc: 'Nos depósitos ricos (roxos) e em mundos de lava ou áridos. Usados na óptica e na eletrônica fina.' },
  gelo: { name: 'Gelo', icon: '❅', desc: 'Em mundos gelados, oceânicos e nos cinturões. Refrigera o reator e a criocâmara.' },
  liga: { name: 'Liga alienígena', icon: '◆', desc: 'Só nas ruínas alienígenas, raras. Necessária nos upgrades mais avançados.' },
};

export const RES_IDS: ResId[] = ['cristal', 'gelo', 'liga'];

export function resText(bag: ResBag, materials = 0): string {
  const parts: string[] = [];
  if (materials) parts.push(`${materials} materiais`);
  for (const id of RES_IDS) if (bag[id]) parts.push(`${bag[id]} ${RES_INFO[id].icon}`);
  return parts.join(' + ');
}

// ---------- avarias ----------

export type FaultId = 'reator' | 'navegacao' | 'suporte' | 'estabilizador' | 'casco';

export interface FaultDef {
  id: FaultId;
  name: string;
  icon: string;
  /** Estação da nave onde se conserta (StationId). */
  station: string;
  where: string;
  effect: string;
  /** Conserto “certo”: materiais + recurso. */
  fix: { materials: number; res: ResBag };
  /** Gambiarra sem o recurso: só materiais, mais caro. */
  improv: number;
}

export const FAULTS: Record<FaultId, FaultDef> = {
  reator: {
    id: 'reator', name: 'Vazamento de refrigerante no reator', icon: '☢︎', station: 'tanque', where: 'Engenharia',
    effect: 'Cada salto gasta 30% mais energia.',
    fix: { materials: 3, res: { gelo: 2 } }, improv: 12,
  },
  navegacao: {
    id: 'navegacao', name: 'Curto-circuito no console de navegação', icon: 'ϟ', station: 'nav', where: 'Ponte',
    effect: 'Impossível saltar até consertar.',
    fix: { materials: 4, res: { cristal: 1 } }, improv: 10,
  },
  suporte: {
    id: 'suporte', name: 'Falha no suporte de vida', icon: '♡', station: 'crio', where: 'Criogenia',
    effect: 'Ar rarefeito: cada salto envelhece você mais 6 meses.',
    fix: { materials: 3, res: { gelo: 1 } }, improv: 9,
  },
  estabilizador: {
    id: 'estabilizador', name: 'Bobinas do estabilizador desalinhadas', icon: '◎', station: 'estabilizador', where: 'Engenharia',
    effect: 'O desvio dos saltos dobra.',
    fix: { materials: 4, res: { cristal: 1 } }, improv: 10,
  },
  casco: {
    id: 'casco', name: 'Rachadura no casco', icon: '✸', station: 'blindagem', where: 'Casco externo (EVA)',
    effect: 'A rachadura aumenta: −6% de casco a cada salto.',
    fix: { materials: 6, res: {} }, improv: 6,
  },
};

export const FAULT_IDS = Object.keys(FAULTS) as FaultId[];
