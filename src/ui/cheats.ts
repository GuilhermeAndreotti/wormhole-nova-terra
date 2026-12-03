// Terminal de cheats: cada comando é uma entrada em CHEATS.
import type { App } from './app';
import { h } from './dom';
import { audio } from './audio';
import { checkSecret, nameRobotModal } from './stations';

interface CheatResult {
  ok: boolean;
  msg: string;
}

const CHEATS: Record<string, ((app: App) => CheatResult) | undefined> = {
  /** Todos os upgrades no nível máximo, de graça e sem gastar tempo. */
  supernova: (app) => {
    const g = app.game;
    const newRobot = !g.state.upgrades.robo;
    const r = g.maxUpgrades();
    if (r.ok) {
      // As janelas entram na fila e aparecem quando o terminal for fechado.
      checkSecret(app);
      if (newRobot) nameRobotModal(app);
      else checkSecret(app); // a primeira chamada pode ter mostrado só o segredo do traje
    }
    return r;
  },
  /** 9999 de todos os materiais, inclusive essência de buraco negro. */
  motherlode: (app) => app.game.fillResources(),
};

export function openCheatTerminal(app: App): void {
  const out = h('div', { class: 'cheat-out' }, h('div', { class: 'muted' }, 'AURORA//DEBUG: digite um código e tecle Enter.'));
  const input = h('input', {
    class: 'cheat-input', 'data-focus': '1', maxLength: 32, spellcheck: false,
    autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'Código de cheat',
  });
  const print = (text: string, cls = '') => {
    out.appendChild(h('div', { class: cls }, text));
    out.scrollTop = out.scrollHeight;
  };
  const run = () => {
    const raw = input.value.trim();
    input.value = '';
    input.focus();
    if (!raw) return;
    print(`> ${raw}`);
    const code = raw.toLowerCase();
    const cheat = Object.prototype.hasOwnProperty.call(CHEATS, code) ? CHEATS[code] : undefined;
    const r = cheat ? cheat(app) : { ok: false, msg: 'Código desconhecido.' };
    if (r.ok) audio.success();
    else audio.alert();
    print(r.msg, r.ok ? 'ok' : 'err');
  };
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    run();
  });
  app.showModal({
    title: 'Terminal de cheats',
    icon: '▤',
    body: h('div', { class: 'cheat-term' }, out, h('label', { class: 'cheat-line' }, '>', input)),
    buttons: [{ label: 'Fechar' }, { label: 'Executar', primary: true, keepOpen: true, onClick: run }],
  });
}
