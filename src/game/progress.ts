// Progresso persistente entre missões: códex, conquistas, finais vistos.
// Fica separado do save da missão (que é apagado quando ela termina).
import { ACHIEVEMENTS, AchievementDef, CODEX_BY_ID, CodexEntry, ENDINGS, ProgressView } from './codex';
import { RES_IDS } from './resources';
import type { Game } from './game';

const KEY = 'wormhole-nova-terra-progress-v1';

interface ProgressData extends ProgressView {
  version: 1;
  ach: Record<string, number>;
  bestScore: number;
  /** Seeds das missões já contadas (evita contar o mesmo fim duas vezes). */
  counted: string[];
}

export interface Unlocks {
  codex: CodexEntry[];
  achievements: AchievementDef[];
}

function empty(): ProgressData {
  return { version: 1, codex: {}, endings: {}, flags: {}, runs: 0, ach: {}, bestScore: 0, counted: [] };
}

function load(): ProgressData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const d = JSON.parse(raw) as ProgressData;
    if (d.version !== 1) return empty();
    return Object.assign(empty(), d);
  } catch {
    return empty();
  }
}

class Progress {
  data: ProgressData = load();
  /** Chamado com tudo o que foi desbloqueado numa verificação (para os toasts). */
  onUnlock?: (u: Unlocks) => void;
  private pending: Unlocks = { codex: [], achievements: [] };
  private quiet = false;

  private persist(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* armazenamento indisponível */
    }
  }

  /** Registra uma entrada do códex (ignora ids desconhecidos ou já vistos). */
  discover(...ids: string[]): void {
    for (const id of ids) {
      if (this.data.codex[id]) continue;
      const e = CODEX_BY_ID.get(id);
      if (!e) continue;
      this.data.codex[id] = Date.now();
      if (!this.quiet) this.pending.codex.push(e);
    }
  }

  flag(id: string): void {
    this.data.flags[id] = Date.now();
  }

  has(id: string): boolean {
    return !!this.data.codex[id];
  }

  /** Lê o estado da missão, desbloqueia o que couber e avisa a interface. */
  check(g: Game | null): void {
    if (g) this.scan(g);
    for (const a of ACHIEVEMENTS) {
      if (this.data.ach[a.id]) continue;
      let ok = false;
      try {
        ok = a.test(g, this.data);
      } catch {
        ok = false;
      }
      if (ok) {
        this.data.ach[a.id] = Date.now();
        if (!this.quiet) this.pending.achievements.push(a);
      }
    }
    this.persist();
    const u = this.pending;
    this.pending = { codex: [], achievements: [] };
    if (u.codex.length || u.achievements.length) this.onUnlock?.(u);
  }

  /** Ao carregar uma missão salva: registra o que ela já tinha, sem toasts. */
  backfill(g: Game): void {
    this.quiet = true;
    const s = g.state;
    for (const id of Object.keys(s.visited)) {
      const star = g.galaxy.stars[+id];
      if (!star) continue;
      this.discoverStar(g, star.id);
      const v = s.visited[+id];
      const scanned = [...Object.keys(v.scans).map(Number), ...v.probed];
      if (scanned.length) {
        const sys = g.system(star);
        for (const i of scanned) if (sys.planets[i]) this.discover(`kind:${sys.planets[i].kind}`);
      }
    }
    this.check(g);
    this.quiet = false;
  }

  private discoverStar(g: Game, id: number): void {
    const star = g.galaxy.stars[id];
    this.discover(`cls:${star.cls}`, `reg:${star.region}`);
    if (star.home) this.discover('real:Sol');
    else if (star.real) this.discover(`real:${star.real.name}`);
  }

  /** O que dá para deduzir só olhando o estado atual. */
  private scan(g: Game): void {
    const s = g.state;
    if (s.starId !== null) {
      this.discoverStar(g, s.starId);
      const v = g.currentVisit;
      const sys = g.currentSystem;
      if (v && sys) {
        for (const i of [...Object.keys(v.scans).map(Number), ...v.probed]) {
          const p = sys.planets[i];
          if (p) this.discover(`kind:${p.kind}`);
        }
      }
    }
    if (s.encounter) this.discover(`alien:${s.encounter.type}`);
    for (const r of RES_IDS) if (s.res[r] > 0) this.discover(`res:${r}`);
    if (s.bhUsed.length) this.discover('bh:penrose');
    if (s.faults.length) this.discover('ev:avaria');
    if (s.ended) this.recordEnd(g);
  }

  private recordEnd(g: Game): void {
    const e = g.state.ended!;
    const key = `${g.state.seedText}|${e.kind}|${Math.round(g.state.year * 100)}`;
    if (this.data.counted.includes(key)) return;
    this.data.counted.push(key);
    if (this.data.counted.length > 50) this.data.counted.shift();
    this.data.endings[e.kind] ??= Date.now();
    this.data.runs++;
    this.data.bestScore = Math.max(this.data.bestScore, e.score);
  }

  get counts(): { codex: number; codexTotal: number; ach: number; achTotal: number; endings: number; endingsTotal: number } {
    return {
      codex: Object.keys(this.data.codex).filter((k) => CODEX_BY_ID.has(k)).length,
      codexTotal: CODEX_BY_ID.size,
      ach: Object.keys(this.data.ach).filter((k) => ACHIEVEMENTS.some((a) => a.id === k)).length,
      achTotal: ACHIEVEMENTS.length,
      endings: Object.keys(this.data.endings).length,
      endingsTotal: ENDINGS.length,
    };
  }

  reset(): void {
    this.data = empty();
    this.persist();
  }
}

export const progress = new Progress();
