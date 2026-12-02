// Aba "Arquivo": conquistas, códex e finais (progresso de todas as missões).
import { h, mount } from './dom';
import { audio } from './audio';
import { progress } from '../game/progress';
import { ACHIEVEMENTS, CODEX, CODEX_CATS, CodexCat, ENDINGS } from '../game/codex';

type Section = 'conquistas' | 'codex' | 'finais';

let section: Section = 'conquistas';
let cat: CodexCat | 'todos' = 'todos';

const fmtWhen = (t: number) => new Date(t).toLocaleDateString('pt-BR');

function achievementsView(): Node {
  const d = progress.data;
  const list = [...ACHIEVEMENTS].sort((a, b) => Number(!d.ach[a.id]) - Number(!d.ach[b.id]));
  return h('div', { class: 'arc-grid' },
    list.map((a) => {
      const got = d.ach[a.id];
      const hidden = !got && a.secret;
      return h('div', { class: `arc-card ach${got ? ' got' : ' locked'}` },
        h('div', { class: 'arc-icon' }, hidden ? '?' : a.icon),
        h('div', null,
          h('b', null, hidden ? 'Conquista secreta' : a.title),
          h('div', { class: 'small muted' }, hidden ? 'Continue explorando…' : a.desc),
          got && h('div', { class: 'tiny arc-when' }, `Desbloqueada em ${fmtWhen(got)}`),
        ),
      );
    }),
  );
}

function codexView(rerender: () => void): Node {
  const d = progress.data;
  const count = (c: CodexCat | 'todos') => {
    const all = CODEX.filter((e) => c === 'todos' || e.cat === c);
    return `${all.filter((e) => d.codex[e.id]).length}/${all.length}`;
  };
  const entries = CODEX.filter((e) => cat === 'todos' || e.cat === cat);
  return h('div', null,
    h('div', { class: 'arc-filters' },
      [{ id: 'todos' as const, label: 'Tudo', icon: '≡' }, ...CODEX_CATS].map((c) =>
        h('button', {
          class: `arc-filter${cat === c.id ? ' active' : ''}`,
          onclick: () => { audio.click(); cat = c.id; rerender(); },
        }, `${c.icon} ${c.label} `, h('span', { class: 'tiny muted' }, count(c.id))),
      ),
    ),
    h('div', { class: 'arc-grid' },
      entries.map((e) => {
        const got = d.codex[e.id];
        return h('div', { class: `arc-card${got ? ' got' : ' locked'}` },
          h('div', { class: 'arc-icon', style: got && e.color ? `color:${e.color}; text-shadow:0 0 12px ${e.color}` : '' }, got ? e.icon : '?'),
          h('div', null,
            h('b', null, got ? e.title : '???'),
            h('div', { class: 'small muted' }, got ? e.text : e.hint),
          ),
        );
      }),
    ),
  );
}

function endingsView(): Node {
  const d = progress.data;
  return h('div', null,
    h('p', { class: 'muted small' }, 'Cada missão termina de um jeito. Os finais que você já viu ficam registrados aqui.'),
    h('div', { class: 'arc-grid' },
      ENDINGS.map((e) => {
        const got = d.endings[e.kind];
        const hidden = !got && e.secret;
        return h('div', { class: `arc-card end-${e.tone}${got ? ' got' : ' locked'}` },
          h('div', { class: 'arc-icon' }, got ? e.icon : '?'),
          h('div', null,
            h('b', null, got ? e.title : hidden ? 'Final secreto' : '???'),
            h('div', { class: 'small muted' }, got ? e.summary : e.hint),
            got && h('div', { class: 'tiny arc-when' }, `Visto pela primeira vez em ${fmtWhen(got)}`),
          ),
        );
      }),
    ),
  );
}

/** Página completa do Arquivo. Usada na aba do jogo e no modal da tela inicial. */
export function archivePage(): HTMLElement {
  const root = h('div', { class: 'page-inner archive' });
  const render = () => {
    const c = progress.counts;
    const pct = (a: number, b: number) => `${Math.round((a / Math.max(1, b)) * 100)}%`;
    const tab = (id: Section, label: string, n: string) =>
      h('button', { class: `arc-tab${section === id ? ' active' : ''}`, onclick: () => { audio.click(); section = id; render(); } },
        h('span', null, label), h('small', null, n));
    mount(root,
      h('h2', null, 'Arquivo da Missão Aurora'),
      h('p', { class: 'muted small' },
        `Registros de todas as suas missões · ${progress.data.runs} ${progress.data.runs === 1 ? 'missão concluída' : 'missões concluídas'}` +
        (progress.data.bestScore ? ` · melhor pontuação: ${progress.data.bestScore.toLocaleString('pt-BR')}` : '')),
      h('div', { class: 'arc-tabs' },
        tab('conquistas', '♛ Conquistas', `${c.ach}/${c.achTotal} · ${pct(c.ach, c.achTotal)}`),
        tab('codex', '≡ Códex', `${c.codex}/${c.codexTotal} · ${pct(c.codex, c.codexTotal)}`),
        tab('finais', '▶ Finais', `${c.endings}/${c.endingsTotal}`),
      ),
      section === 'conquistas' ? achievementsView() : section === 'codex' ? codexView(render) : endingsView(),
    );
  };
  render();
  return root;
}
