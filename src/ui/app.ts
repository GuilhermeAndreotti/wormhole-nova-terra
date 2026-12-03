import { Game, EndInfo, JumpResult, fmtYears, fmtLy, DEADLINE, START_YEAR, AGE_MAX, DeclareMode } from '../game/game';
import { encounterView, EncounterOutcome } from '../game/aliens';
import { Transmission, TRANSMISSIONS } from '../game/messages';
import { GameEvent } from '../game/events';
import { Star } from '../core/galaxy';
import { MapView } from '../render/mapView';
import { SystemView } from '../render/systemView';
import { playWormhole, Starfield } from '../render/effects';
import { h, mount, fmt } from './dom';
import { audio } from './audio';
import { JumpPanel, systemPanel, logPage, messagesPage, howToPlay } from './panels';
import type { ShipView } from '../render/shipView';
import { STATIONS, describeStation, useStation, shipSyncData, suitBreach, openStatusTerminal } from './stations';
import { FAULTS } from '../game/resources';
import { progress, Unlocks } from '../game/progress';
import { AchievementDef } from '../game/codex';
import { archivePage } from './archive';
import { openCheatTerminal } from './cheats';

export type Tab = 'mapa' | 'sistema' | 'nave' | 'diario' | 'transmissoes' | 'arquivo';

interface ModalOpts {
  title: string;
  body: Node | string;
  buttons?: { label: string; sub?: string; primary?: boolean; danger?: boolean; disabled?: boolean; onClick?: () => void; keepOpen?: boolean }[];
  wide?: boolean;
  choices?: boolean;
  tone?: 'good' | 'bad' | 'neutral' | 'end' | 'alien';
  icon?: string;
  dismissable?: boolean;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function fmtDate(year: number): string {
  const y = Math.floor(year);
  const m = Math.min(11, Math.floor((year - y) * 12));
  return `${MONTHS[m]} ${y}`;
}

export class App {
  game!: Game;
  tab: Tab = 'mapa';
  selectedPlanet: number | null = null;
  busy = false;
  mapView!: MapView;
  systemView!: SystemView;
  jumpPanel!: JumpPanel;
  shipView: ShipView | null = null;
  /** Só é possível definir coordenadas quando o mapa foi aberto pelo console da ponte. */
  navAccess = false;
  /** Planeta onde o módulo de pouso está (null = atracado na nave). */
  landedPlanet: number | null = null;

  private root: HTMLElement;
  private titleEl!: HTMLElement;
  private gameEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private tabsEl!: HTMLElement;
  private sideEl!: HTMLElement;
  private sideBody!: HTMLElement;
  private pageEl!: HTMLElement;
  private mapTools!: HTMLElement;
  private shipHost!: HTMLElement;
  private fxCanvas!: HTMLCanvasElement;
  private modalRoot!: HTMLElement;
  private toastRoot!: HTMLElement;
  private modalQueue: ModalOpts[] = [];
  modalOpen = false;
  private starfield!: Starfield;
  private lastT = 0;
  private unsub: (() => void) | null = null;
  private pendingEnd: EndInfo | null = null;
  /** Conquistas desbloqueadas na missão atual (para a tela de fim). */
  private runAchievements: AchievementDef[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.build();
    this.showTitle();
    requestAnimationFrame((t) => this.loop(t));
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ---------- estrutura ----------

  private build(): void {
    const starCanvas = h('canvas', { class: 'title-bg' });
    this.titleEl = h('section', { class: 'title-screen' }, starCanvas);
    this.starfield = new Starfield(starCanvas);

    this.hudEl = h('header', { class: 'hud' });
    this.tabsEl = h('nav', { class: 'tabs' });
    const mapCanvas = h('canvas', { class: 'view-canvas' });
    const sysCanvas = h('canvas', { class: 'view-canvas' });
    this.pageEl = h('div', { class: 'page' });
    this.mapTools = h('div', { class: 'map-tools' },
      h('button', { title: 'Aproximar (+)', onclick: () => this.mapView.zoom(1.4) }, '+'),
      h('button', { title: 'Afastar (-)', onclick: () => this.mapView.zoom(1 / 1.4) }, '−'),
      h('button', { title: 'Centralizar na nave (C)', onclick: () => this.centerShip() }, '◎'),
      h('button', { title: 'Galáxia inteira (G)', onclick: () => this.mapView.fit() }, '⛶'),
    );
    this.shipHost = h('div', { class: 'ship-host' });
    const stage = h('div', { class: 'stage' }, mapCanvas, sysCanvas, this.shipHost, this.pageEl, this.mapTools);
    this.sideBody = h('div', { class: 'side-body' });
    const sheetHandle = h('button', {
      class: 'sheet-handle',
      'aria-label': 'Recolher/expandir painel',
      onclick: () => this.toggleSheet(),
    }, h('span'));
    this.sideEl = h('aside', { class: 'side' }, sheetHandle, this.sideBody);
    this.gameEl = h('section', { class: 'game-screen hidden' }, this.hudEl, this.tabsEl, h('main', { class: 'main' }, stage, this.sideEl));

    this.fxCanvas = h('canvas', { class: 'fx' });
    this.modalRoot = h('div', { class: 'modal-root' });
    this.toastRoot = h('div', { class: 'toasts' });
    mount(this.root, this.titleEl, this.gameEl, this.fxCanvas, this.modalRoot, this.toastRoot);

    // As views recebem um jogo provisório e são reconfiguradas ao iniciar.
    const placeholder = null as unknown as Game;
    this.mapView = new MapView(mapCanvas, placeholder);
    this.systemView = new SystemView(sysCanvas, placeholder);
    this.mapView.onTarget = (x, y, star) => {
      audio.click();
      this.toggleSheet(false);
      if (!this.navAccess) {
        this.mapView.target = null;
        this.jumpPanel.showStar(star);
        this.jumpPanel.update();
        return;
      }
      this.jumpPanel.setTarget(x, y);
    };
    this.mapView.onHover = (s) => this.jumpPanel?.showStar(s ?? this.selectedMapStar());
    this.systemView.onSelect = (idx) => {
      if (idx !== null) audio.click();
      this.selectedPlanet = idx;
      if (idx !== null) this.toggleSheet(false);
      this.renderSide();
    };

    // A nave 3D (Three.js) é carregada sob demanda para a tela inicial abrir rápido.
    void import('../render/shipView').then(({ ShipView }) => {
      this.shipView = new ShipView(this.shipHost, {
        use: (id, n) => useStation(this, id, n),
        describe: (id, n) => describeStation(this, id, n),
        breach: () => suitBreach(this),
        notify: (msg, tone) => {
          if (tone === 'bad') audio.alert();
          this.toast(msg, tone);
        },
        blocked: () => this.modalOpen || this.busy || this.tab !== 'nave' || !this.game || !!this.game.state.ended,
      }, STATIONS);
      if (this.game) {
        this.shipView.sync(shipSyncData(this));
        this.shipView.setActive(this.tab === 'nave');
      }
    });
  }

  /** Manda o robô minerador trabalhar no sistema atual (se houver o que minerar). */
  runRobot(quiet = false, only?: number[]): void {
    if (!this.game.state.upgrades.robo || this.game.robotSlots() <= 0 || !this.game.robotTargets().length) return;
    const r = this.game.robotRun(only);
    if (r.ok) {
      audio.success();
      this.toast(r.msg, 'good');
    } else if (!quiet) this.toast(r.msg, 'bad');
  }

  /** Salto secreto para a velocidade da luz (fora da galáxia). */
  async doLightspeed(x: number, y: number): Promise<void> {
    audio.init();
    if (this.busy || !this.game || this.game.state.ended) return;
    const t = this.game.lightspeedTarget(x, y);
    if (!t.ok) {
      audio.alert();
      this.toast(t.why, 'bad');
      return;
    }
    this.busy = true;
    audio.jump(4.2);
    await playWormhole(this.fxCanvas, 4200, () => {
      this.game.lightspeedJump(x, y);
    });
    this.busy = false;
    if (this.pendingEnd) {
      const e = this.pendingEnd;
      this.pendingEnd = null;
      this.showEnding(e);
    }
  }

  /** Chamado pelo console de navegação da ponte. */
  openNavigation(): void {
    this.navAccess = true;
    this.setTab('mapa');
    this.toggleSheet(false);
    this.centerShip();
    this.jumpPanel.update();
  }

  /** No celular o painel lateral vira uma "gaveta" inferior recolhível. */
  private toggleSheet(collapse?: boolean): void {
    const next = collapse ?? !this.gameEl.classList.contains('sheet-collapsed');
    if (next === this.gameEl.classList.contains('sheet-collapsed')) return;
    this.gameEl.classList.toggle('sheet-collapsed', next);
    requestAnimationFrame(() => this.resize());
  }

  private selectedMapStar(): Star | null {
    const t = this.mapView.target;
    if (!t) return null;
    return this.game.galaxy.nearestStar(t.x, t.y, 1);
  }

  // ---------- telas ----------

  showTitle(): void {
    this.gameEl.classList.add('hidden');
    this.titleEl.classList.remove('hidden');
    const hasSave = Game.hasSave();
    const seedInput = h('input', { class: 'seed-input', placeholder: 'Seed (opcional)', maxLength: 24, spellcheck: false });
    const panel = h('div', { class: 'title-panel' },
      h('div', { class: 'title-kicker' }, 'Agência Espacial Unificada · Missão Aurora'),
      h('h1', { class: 'title-logo' }, 'WORMHOLE', h('span', null, 'NOVA TERRA')),
      h('p', { class: 'title-sub' },
        'A Terra tem cem anos. Você tem uma nave capaz de dobrar o espaço e uma galáxia inteira para vasculhar. ' +
        'Encontre o próximo lar da humanidade.'),
      h('div', { class: 'title-actions' },
        hasSave && h('button', { class: 'btn primary big', onclick: () => this.continueGame() }, 'Continuar missão'),
        h('div', { class: 'new-game' },
          seedInput,
          h('button', { class: `btn ${hasSave ? '' : 'primary'} big`, onclick: () => this.newGame(seedInput.value) }, 'Nova missão'),
        ),
        h('div', { class: 'title-row' },
          h('button', { class: 'btn ghost', onclick: () => this.showModal({ title: 'Como jogar', body: howToPlay(), wide: true }) }, 'Como jogar'),
          h('button', { class: 'btn ghost', onclick: () => this.showArchive() }, `♛ Arquivo · ${progress.counts.ach}/${progress.counts.achTotal}`),
        ),
      ),
      h('div', { class: 'title-foot' }, matchMedia('(pointer: coarse)').matches ? 'Toque para ativar o som · Arraste e use pinça no mapa' : 'Clique para ativar o som · Teclas 1–5 trocam de aba'),
    );
    seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.newGame(seedInput.value);
    });
    const old = this.titleEl.querySelector('.title-panel');
    if (old) old.remove();
    this.titleEl.appendChild(panel);
    this.starfield.start();
  }

  private newGame(seed: string): void {
    audio.init();
    const start = () => {
      Game.clearSave();
      this.startGame(Game.create(seed), true);
    };
    if (Game.hasSave()) {
      this.showModal({
        title: 'Iniciar nova missão?',
        body: 'A missão em andamento será perdida.',
        buttons: [{ label: 'Cancelar' }, { label: 'Nova missão', danger: true, onClick: start }],
      });
    } else start();
  }

  private continueGame(): void {
    audio.init();
    const g = Game.load();
    if (g) this.startGame(g, false);
  }

  private startGame(game: Game, fresh: boolean): void {
    this.unsub?.();
    this.game = game;
    this.pendingEnd = null;
    this.selectedPlanet = null;
    this.mapView.setGame(game);
    this.systemView.setGame(game);
    game.onTransmission = (t) => this.onTransmission(t);
    game.onEnd = (e) => {
      if (this.busy) this.pendingEnd = e;
      else this.showEnding(e);
    };
    this.unsub = game.subscribe(() => this.render());
    this.runAchievements = [];
    progress.onUnlock = (u) => this.onUnlock(u);
    progress.backfill(game);
    this.starfield.stop();
    this.titleEl.classList.add('hidden');
    this.gameEl.classList.remove('hidden');
    this.jumpPanel = new JumpPanel(this);
    this.navAccess = false;
    this.landedPlanet = null;
    this.shipView?.reset();
    this.setTab('nave');
    this.resize();
    this.centerShip(0.25);
    this.render();
    if (fresh) {
      const t = TRANSMISSIONS[0];
      this.openTransmission(t);
    } else if (game.state.encounter) {
      this.showEncounter();
    }
  }

  // ---------- render ----------

  setTab(tab: Tab): void {
    if (tab !== 'mapa') this.navAccess = false;
    this.tab = tab;
    this.gameEl.dataset.tab = tab;
    this.mapView.canvas.style.display = tab === 'mapa' ? 'block' : 'none';
    this.systemView.canvas.style.display = tab === 'sistema' ? 'block' : 'none';
    this.mapTools.style.display = tab === 'mapa' ? 'flex' : 'none';
    this.shipHost.style.display = tab === 'nave' ? 'block' : 'none';
    this.shipView?.setActive(tab === 'nave');
    const isPage = tab === 'diario' || tab === 'transmissoes' || tab === 'arquivo';
    this.pageEl.style.display = isPage ? 'block' : 'none';
    this.sideEl.style.display = isPage || tab === 'nave' ? 'none' : 'flex';
    if (tab === 'sistema') this.systemView.selected = this.selectedPlanet;
    requestAnimationFrame(() => this.resize());
    this.render();
  }

  render(): void {
    if (!this.game) return;
    this.renderHud();
    this.renderTabs();
    this.renderSide();
    this.renderPage();
    this.shipView?.sync(shipSyncData(this));
  }

  private renderHud(): void {
    const g = this.game;
    const s = g.state;
    const left = g.yearsLeft;
    const bar = (v: number, max: number, cls: string) =>
      h('div', { class: `bar ${cls}` }, h('span', { style: `width:${Math.max(0, Math.min(100, (v / max) * 100))}%` }));
    const stat = (label: string, value: string, extra?: Node, warn = false) =>
      h('div', { class: `stat${warn ? ' warn' : ''}` }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), extra);
    const where = g.currentStar ? g.currentStar.name : 'Vazio interestelar';
    mount(this.hudEl,
      h('div', { class: 'hud-brand' }, h('b', null, 'AURORA'), h('small', null, where)),
      stat('Data terrestre', fmtDate(s.year)),
      stat('Prazo da Terra', `${fmt(left, 1)} anos`, bar(left, DEADLINE, 'deadline'), left < 15),
      stat('Energia', `${Math.floor(s.energy)} / ${g.energyMax}`, bar(s.energy, g.energyMax, 'energy'), s.energy < 20),
      stat('Materiais', `${s.materials}`, h('div', { class: 'res-line', title: '◇ cristais · ❅ gelo · ◆ liga alienígena' }, `◇${s.res.cristal} ❅${s.res.gelo} ◆${s.res.liga}${s.essence ? ` ✺${s.essence}` : ''}`)),
      stat('Casco', `${Math.round(s.hull)}%`, bar(s.hull, 100, 'hull'), s.hull < 30),
      stat('Idade', `${fmt(s.age, 1)} anos`, bar(AGE_MAX - s.age, AGE_MAX - 34, 'age'), s.age > AGE_MAX - 8),
      stat('Disposição', `${Math.floor(s.stamina)}`, bar(s.stamina, 100, 'stamina'), s.stamina < 25),
      stat('Assinatura', `${g.visibilityLabel()} · ${Math.round(s.visibility)}`, bar(s.visibility, 100, 'vis'), s.visibility >= 60),
      stat('Posição', `${s.pos.x}, ${s.pos.y}`),
      h('div', { class: 'hud-actions' },
        h('button', { class: 'icon-btn text-btn', title: 'Terminal de status (T)', onclick: () => { audio.click(); openStatusTerminal(this); } }, '▤ Status'),
        h('button', { class: 'icon-btn', title: 'Som', onclick: () => { audio.init(); audio.setMuted(!audio.muted); this.renderHud(); } }, audio.muted ? '∅' : '♪'),
        h('button', { class: 'icon-btn', title: 'Menu', onclick: () => this.showMenu() }, '☰'),
      ),
    );
  }

  private renderTabs(): void {
    const unread = this.game.state.unread.length;
    const tabs: [Tab, string, string][] = [
      ['nave', '1', 'Nave'],
      ['mapa', '2', 'Mapa galáctico'],
      ['sistema', '3', 'Sistema'],
      ['diario', '4', 'Diário'],
      ['transmissoes', '5', 'Transmissões'],
      ['arquivo', '6', 'Arquivo'],
    ];
    mount(this.tabsEl, tabs.map(([id, key, label]) =>
      h('button', { class: `tab${this.tab === id ? ' active' : ''}`, onclick: () => { audio.click(); this.setTab(id); } },
        h('kbd', null, key), label,
        id === 'transmissoes' && unread > 0 && h('span', { class: 'badge' }, String(unread)),
      ),
    ));
  }

  renderSide(): void {
    if (!this.game) return;
    if (this.tab === 'mapa') {
      if (!this.sideBody.contains(this.jumpPanel.el)) mount(this.sideBody, this.jumpPanel.el);
      this.jumpPanel.update();
    } else if (this.tab === 'sistema') {
      const scroll = this.sideEl.scrollTop;
      mount(this.sideBody, systemPanel(this));
      this.sideEl.scrollTop = scroll;
    }
  }

  private renderPage(): void {
    if (this.tab === 'diario') mount(this.pageEl, logPage(this));
    else if (this.tab === 'transmissoes') mount(this.pageEl, messagesPage(this));
    else if (this.tab === 'arquivo') {
      const scroll = this.pageEl.scrollTop;
      mount(this.pageEl, archivePage());
      this.pageEl.scrollTop = scroll;
    }
  }

  selectPlanet(idx: number | null): void {
    this.selectedPlanet = idx;
    this.systemView.selected = idx;
    this.renderSide();
  }

  centerShip(scale?: number): void {
    if (!this.game) return;
    this.mapView.centerOn(this.game.state.pos.x, this.game.state.pos.y, scale);
  }

  private resize(): void {
    this.mapView.resize();
    this.systemView.resize();
    this.shipView?.resize();
  }

  private surfClock = 0;

  private loop(t: number): void {
    const dt = Math.min(100, t - this.lastT);
    this.lastT = t;
    // dilatação temporal: o relógio da Terra corre enquanto você está na superfície
    if (this.game && this.tab === 'nave' && this.landedPlanet !== null && this.shipView?.area === 'surf' && !this.modalOpen && !this.game.state.ended) {
      this.surfClock += dt / 1000;
      if (this.surfClock >= 3) {
        this.game.surfaceTime(this.landedPlanet, this.surfClock);
        this.surfClock = 0;
      }
    } else this.surfClock = 0;
    if (this.game && !this.gameEl.classList.contains('hidden')) {
      if (this.tab === 'mapa') this.mapView.draw(t);
      else if (this.tab === 'sistema') this.systemView.draw(dt);
      else if (this.tab === 'nave') this.shipView?.draw(dt);
    }
    requestAnimationFrame((tt) => this.loop(tt));
  }

  // ---------- ações ----------

  act(fn: () => { ok: boolean; msg: string }, sound: 'blip' | 'scan' | 'success' = 'blip'): void {
    audio.init();
    if (this.busy) return;
    const r = fn();
    if (r.ok) {
      audio[sound]();
      this.toast(r.msg, 'good');
    } else {
      audio.alert();
      this.toast(r.msg, 'bad');
    }
  }

  async doJump(x: number, y: number): Promise<void> {
    audio.init();
    if (this.busy || !this.game || this.game.state.ended) return;
    const pv = this.game.preview(x, y);
    if (pv.dist < 1) {
      this.toast('Você já está nessas coordenadas.', 'bad');
      return;
    }
    if (!pv.canAfford) {
      audio.alert();
      this.toast(`Energia insuficiente: o salto exige ${pv.cost}.`, 'bad');
      return;
    }
    this.busy = true;
    const dur = 2600 + Math.min(1400, pv.dist / 6);
    audio.jump(dur / 1000);
    let res: JumpResult | { ok: boolean; msg: string } | null = null;
    await playWormhole(this.fxCanvas, dur, () => {
      res = this.game.jump(x, y);
    });
    this.busy = false;
    const r = res as JumpResult | { ok: boolean; msg: string } | null;
    if (!r || 'ok' in r) {
      if (r) this.toast(r.msg, 'bad');
      return;
    }
    this.mapView.target = null;
    this.selectedPlanet = null;
    this.systemView.selected = null;
    this.centerShip();
    if (r.star) {
      audio.blip();
      const dev = r.deviation;
      this.toast(`Chegada: ${r.star.name}${dev > 0 ? ` (desvio de ${fmtLy(dev)})` : ''}${r.firstVisit ? ' · sistema inédito' : ''}`, 'good');
    } else if (!r.capture) {
      audio.alert();
      this.toast('O buraco de minhoca colapsou longe de qualquer estrela.', 'bad');
    }
    // avarias novas causadas pelo salto
    if (r.newFaults.length && !this.game.state.ended) {
      const f = FAULTS[r.newFaults[0]];
      audio.alert();
      this.toast(`⚠︎ AVARIA: ${f.name} (${f.where}). ${f.effect}`, 'bad');
    }
    // o robô minerador desce sozinho ao chegar num sistema
    if (r.star && !this.pendingEnd && !this.game.state.ended) {
      const g = this.game;
      if (g.state.robotAuto) this.runRobot(true);
      else if (g.state.upgrades.robo && g.robotSlots() > 0 && g.robotTargets().length) {
        this.toast(`⚙︎ ${g.robotName} pronto: pode minerar ${Math.min(g.robotSlots(), g.robotTargets().length)} planeta(s) neste sistema. Escolha no mapa ou na bancada.`, 'info');
      }
    }
    if (this.pendingEnd) {
      const e = this.pendingEnd;
      this.pendingEnd = null;
      this.showEnding(e);
      return;
    }
    this.setTab('sistema');
    if (r.capture && !r.capture.horizon) {
      audio.alert();
      this.showModal({
        title: `Capturado por ${r.capture.name}`,
        icon: '◉',
        tone: 'bad',
        body: h('div', null,
          h('p', null, 'A saída do buraco de minhoca foi arrastada para a zona de captura de um buraco negro. A Aurora gritou em cada junta enquanto os motores lutavam contra a gravidade até escapar para a borda.'),
          h('p', null, `Perto do horizonte o tempo quase para. Para você foram minutos. Na Terra passaram ${fmt(r.capture.years, 1)} anos.`),
          h('div', { class: 'chips' }, h('span', { class: 'chip' }, `Casco −${r.capture.dmg}%`), h('span', { class: 'chip' }, `+${fmt(r.capture.years, 1)} anos na Terra`)),
        ),
        buttons: [{ label: 'Continuar', primary: true }],
      });
    }
    if (r.event) this.showEvent(r.event);
    if (r.encounter) this.showEncounter();
  }

  showEncounter(): void {
    const enc = this.game.state.encounter;
    if (!enc) return;
    const v = encounterView(this.game, enc);
    audio.message();
    this.showModal({
      title: v.title,
      icon: v.icon,
      tone: enc.type === 'cacador' ? 'bad' : 'alien',
      wide: true,
      dismissable: false,
      body: h('div', { class: 'encounter' },
        h('div', { class: 'tx-meta' }, enc.type === 'cacador' ? 'ALERTA DE PROXIMIDADE' : 'CONTATO NÃO IDENTIFICADO'),
        v.text.map((p) => h('p', null, p)),
      ),
      buttons: v.choices.map((c) => ({
        label: c.label,
        sub: c.sub,
        disabled: c.disabled,
        danger: c.danger,
        onClick: () => {
          const out = this.game.resolve(c.id);
          if (out) this.showOutcome(out);
        },
      })),
      choices: true,
    });
  }

  private showOutcome(o: EncounterOutcome): void {
    if (this.game.state.ended) return;
    if (o.tone === 'bad') audio.alert();
    else audio.success();
    this.showModal({
      title: o.title,
      icon: o.icon,
      tone: o.tone,
      body: h('div', null, h('p', null, o.text), o.clue && h('div', { class: 'chips' }, h('span', { class: 'chip' }, 'Pista adicionada ao mapa'))),
      buttons: [
        o.clue ? { label: 'Ver no mapa', onClick: () => { this.setTab('mapa'); this.mapView.centerOn(o.clue!.x, o.clue!.y, 0.15); } } : null,
        { label: 'Continuar', primary: true },
      ].filter(Boolean) as ModalOpts['buttons'],
    });
  }

  private showEvent(e: GameEvent): void {
    const fx: string[] = [];
    if (e.hull) fx.push(`Casco ${e.hull > 0 ? '+' : ''}${e.hull}%`);
    if (e.energy) fx.push(`Energia ${e.energy > 0 ? '+' : ''}${e.energy}`);
    if (e.materials) fx.push(`Materiais ${e.materials > 0 ? '+' : ''}${e.materials}`);
    if (e.clue) fx.push('Pista adicionada ao mapa');
    if (e.tone === 'bad') audio.alert();
    else audio.success();
    this.showModal({
      title: e.title,
      icon: e.icon,
      tone: e.tone,
      body: h('div', null, h('p', null, e.text), fx.length > 0 && h('div', { class: 'chips' }, fx.map((f) => h('span', { class: 'chip' }, f)))),
      buttons: [
        e.clue ? { label: 'Ver no mapa', onClick: () => { this.setTab('mapa'); this.mapView.centerOn(e.clue!.x, e.clue!.y, 0.12); } } : null,
        { label: 'Continuar', primary: true },
      ].filter(Boolean) as ModalOpts['buttons'],
    });
  }

  private onTransmission(t: Transmission): void {
    audio.message();
    if (t.id === 0) return;
    this.toast(`⌁ Transmissão da Terra: “${t.title}”`, 'msg');
    if (t.clueTier !== undefined || t.id >= 11) this.openTransmission(t);
  }

  openTransmission(t: Transmission): void {
    this.game.markRead(t.id);
    const year = START_YEAR + t.at;
    this.showModal({
      title: t.title,
      icon: '⌁',
      wide: true,
      body: h('div', { class: 'transmission' },
        h('div', { class: 'tx-meta' }, `De: ${t.from} · enviada em ${fmtDate(year)}`),
        this.game.transmissionText(t).split('\n\n').map((p) => h('p', null, p)),
      ),
      buttons: [
        t.clueTier !== undefined
          ? { label: 'Ver região no mapa', onClick: () => { const c = this.game.clueForTier(t.clueTier!); this.setTab('mapa'); this.mapView.centerOn(c.x, c.y, Math.min(0.5, 300 / c.r)); } }
          : null,
        { label: 'Fechar', primary: true },
      ].filter(Boolean) as ModalOpts['buttons'],
    });
  }

  confirmDeclare(idx: number): void {
    const sys = this.game.currentSystem!;
    const p = sys.planets[idx];
    const great = p.habit >= 90;
    const pct = (m: DeclareMode) => `${Math.round(this.game.exposureRisk(m) * 100)}%`;
    this.showModal({
      title: `Declarar ${p.name} como Nova Terra?`,
      icon: '⊕',
      tone: great ? 'good' : 'neutral',
      body: h('div', null,
        h('p', null, `Habitabilidade confirmada: `, h('b', null, `${p.habit}%`), '.'),
        h('p', null, great
          ? 'Este mundo pode receber a humanidade. As coordenadas serão transmitidas à Terra e as Arcas partirão.'
          : 'Este mundo é duro. A humanidade sobreviveria, mas com sacrifícios e gerações de terraformação. Ainda há tempo para procurar algo melhor.'),
        h('p', null, 'As coordenadas precisam chegar à Terra. Mas lembre-se da floresta escura: uma transmissão aberta também anuncia a todos os ouvintes para onde a humanidade vai.'),
        h('p', { class: 'muted' }, 'Esta decisão encerra a missão.'),
      ),
      choices: true,
      buttons: [
        { label: 'Continuar procurando', sub: 'Voltar à exploração' },
        { label: 'Transmissão aberta', sub: `Risco de interceptação: ${pct('aberta')}`, danger: true, onClick: () => this.act(() => this.game.declare(idx, 'aberta'), 'success') },
        {
          label: 'Feixe estreito criptografado',
          sub: this.game.state.upgrades.feixe ? `25 energia · risco: ${pct('feixe')}` : 'Requer Transmissor de Feixe Estreito',
          primary: true,
          disabled: !this.game.state.upgrades.feixe || this.game.state.energy < 25,
          onClick: () => this.act(() => this.game.declare(idx, 'feixe'), 'success'),
        },
      ],
    });
  }

  private showMenu(): void {
    this.showModal({
      title: 'Menu',
      body: h('div', { class: 'menu-body' },
        h('p', null, `Seed da galáxia: `, h('code', null, this.game.state.seedText)),
        h('p', { class: 'muted' }, 'O progresso é salvo automaticamente no navegador a cada ação.'),
      ),
      buttons: [
        { label: 'Como jogar', onClick: () => this.showModal({ title: 'Como jogar', body: howToPlay(), wide: true }) },
        { label: 'Arquivo', onClick: () => this.setTab('arquivo') },
        { label: 'Cheats', onClick: () => openCheatTerminal(this) },
        { label: 'Tela inicial', onClick: () => { this.unsub?.(); this.showTitle(); } },
        { label: 'Voltar ao jogo', primary: true },
      ],
    });
  }

  private showEnding(e: EndInfo): void {
    const g = this.game;
    const s = g.state;
    const texts: Record<EndInfo['kind'], { title: string; icon: string; body: string[] }> = {
      vitoria: {
        title: 'NOVA TERRA', icon: '⊕',
        body: [
          `As coordenadas de ${e.planetName} (${e.x}, ${e.y}) cruzam a galáxia em poucos segundos de espaço dobrado. Na Terra, é ${fmtDate(s.year)}.`,
          'Doze Arcas acendem seus motores ao mesmo tempo. Nas praças, as pessoas choram, se abraçam e olham para cima.',
          `Meses depois, a primeira Arca emerge do buraco de minhoca sobre um céu azul. Uma mulher de cabelos grisalhos desce a rampa primeiro: é Lia. Ela respira fundo, sorri e diz: "Você encontrou."`,
          `Habitabilidade: ${e.habit}%. A humanidade tem um novo lar.`,
        ],
      },
      agridoce: {
        title: 'UM LAR IMPERFEITO', icon: '◐',
        body: [
          `${e.planetName} não é o paraíso: ${e.habit}% de habitabilidade. Mas é um mundo, e a Terra não tinha mais tempo para esperar.`,
          'As Arcas chegam. Os primeiros anos são brutais: domos pressurizados, colheitas que falham, um céu da cor errada.',
          'Mas as crianças nascidas lá nunca conhecerão outra casa. Para elas, este é o lar. E talvez, com algumas gerações de terraformação, ele se torne um lar de verdade.',
        ],
      },
      exposta: {
        title: 'A FLORESTA ESCUTA', icon: '◑',
        body: [
          `As coordenadas de ${e.planetName} viajam abertamente pela galáxia. As Arcas partem, e a humanidade chega a um céu novo (${e.habit}% de habitabilidade).`,
          'Por quarenta anos, a colônia cresce. Crianças aprendem a nadar em mares estranhos e cidades sobem nas encostas.',
          'Então, numa noite clara, uma estrela nova surge no céu e não se apaga. Ela fica mais brilhante a cada hora.',
          'Lia, já muito idosa, olha para cima e entende tarde demais: a transmissão não foi ouvida só pela Terra. A floresta tinha escutado.',
        ],
      },
      buraco_negro: {
        title: 'O HORIZONTE', icon: '●',
        body: [
          `A saída do buraco de minhoca se abre além do horizonte de eventos de ${e.bhName}. Daqui, nem a luz escapa.`,
          'Para quem olha de fora, a Aurora congela na borda, avermelhando e escurecendo para sempre. Para você, a queda continua, rápida e silenciosa, em direção a um ponto onde as leis que conhecemos deixam de valer.',
          'Na Terra, o sinal da nave se estica, desacelera e finalmente desaparece.',
        ],
      },
      floresta: {
        title: 'A FLORESTA RESPONDEU', icon: '☄︎',
        body: [
          'O objeto atinge a Aurora sem aviso, sem ódio e sem hesitação. Não sobra quase nada.',
          'Em algum lugar, alguém risca uma linha numa lista: mais uma civilização jovem e barulhenta que acendeu uma fogueira no escuro.',
          'Na Terra, o Dr. Iwu lê o último relatório da Aurora e, pela primeira vez, pede que todas as transmissões do planeta sejam desligadas.',
        ],
      },
      prazo: {
        title: 'O SILÊNCIO', icon: '●',
        body: [
          `O ano é ${Math.floor(s.year)}. As transmissões da Terra ficaram mais curtas, depois mais espaçadas, até que pararam.`,
          'A Aurora continua lá fora, com os receptores ligados, ouvindo um planeta que não fala mais.',
          'Em algum lugar da galáxia, um mundo azul gira em torno de uma estrela tranquila, esperando visitantes que nunca virão.',
        ],
      },
      idade: {
        title: 'FIM DA JORNADA', icon: '†',
        body: [
          `Aos ${Math.floor(s.age)} anos, o seu corpo finalmente cede. A Aurora registra o último batimento e entra em modo automático.`,
          'Os registros de bordo, cada scan, cada sonda, cada estrela visitada, serão transmitidos à Terra. Talvez ajudem quem vier depois.',
        ],
      },
      casco: {
        title: 'CASCO ROMPIDO', icon: '✸',
        body: [
          'Um alarme, um estalo seco e o silêncio do vácuo. O casco da Aurora não aguentou mais.',
          'Na Terra, o sinal da nave desaparece dos monitores. Lia passa a noite inteira olhando para a tela, esperando que ele volte.',
        ],
      },
      guerra: {
        title: 'GUERRA NAS ESTRELAS', icon: '✦',
        body: [
          'Numa galáxia muito, muito distante…',
          'Os motores uivam, as estrelas se esticam em riscos de luz e a Via Láctea encolhe atrás de você até virar uma moeda brilhante no escuro.',
          'No meio da travessia, os sensores captam um mundo azul orbitando uma estrela solitária entre as galáxias: ar respirável, oceanos, florestas. Uma nova Terra. Você transmite as coordenadas para casa. As Arcas vão saber o caminho.',
          'Mas a Aurora não para. Quando a luz volta ao normal, o céu é outro: constelações que nenhum humano viu, naves de formas impossíveis e os ecos de uma guerra antiga entre um império e um punhado de rebeldes.',
          `${e.robotName ?? 'O robô'} solta uma sequência de bipes irritados que soa, de algum jeito, como "finalmente". A humanidade está salva. O seu objetivo agora é outro.`,
        ],
      },
      paralelo: {
        title: 'UNIVERSO PARALELO', icon: '◎',
        body: [
          'Você dá um passo para dentro do anel. O frio do traje some, o zumbido de Júpiter some, e por um instante não existe nem chão nem céu: só a luz, dobrando sobre si mesma.',
          'A entidade que construiu o portal não tem rosto. Ela fala em cores, e você entende sem saber como: a essência no seu traje foi a chave, e você foi o primeiro em quatro bilhões de anos a trazê-la de volta.',
          'Do outro lado, o Sol é o mesmo, mas a Terra não. Os oceanos estão frios, os céus estão limpos e as cidades brilham sem fumaça. Aqui, a humanidade nunca precisou fugir.',
          'O portal se fecha atrás de você. Neste universo, há uma outra versão sua que nunca embarcou na Aurora. E ela acaba de receber uma visita muito estranha.',
        ],
      },
      perdido: {
        title: 'À DERIVA', icon: '⊶',
        body: [
          'Sem energia exótica, o motor de dobra está morto. A Aurora flutua entre as estrelas, imóvel em escala galáctica.',
          'Você manda uma última mensagem para casa, sabendo que ela levará séculos para chegar.',
        ],
      },
    };
    const t = texts[e.kind];
    const good = e.kind === 'vitoria' || e.kind === 'agridoce' || e.kind === 'guerra' || e.kind === 'paralelo';
    const mixed = e.kind === 'exposta';
    if (good) audio.success();
    else audio.alert();
    this.modalQueue = [];
    this.toastRoot.replaceChildren();
    this.showModal({
      title: t.title,
      icon: t.icon,
      tone: 'end',
      wide: true,
      dismissable: false,
      body: h('div', { class: `ending ${good ? 'good' : mixed ? 'mixed' : 'bad'}` },
        t.body.map((p) => h('p', null, p)),
        h('div', { class: 'end-stats' },
          [
            ['Pontuação', fmt(e.score)],
            ['Saltos', fmt(s.stats.jumps)],
            ['Distância percorrida', fmtLy(s.stats.distance)],
            ['Encontros alienígenas', fmt(s.stats.encounters)],
            ['Sistemas visitados', fmt(Object.keys(s.visited).length)],
            ['Scans / Sondas', `${s.stats.scans} / ${s.stats.probes}`],
            ['Anos na Terra', fmtYears(g.elapsed)],
            ['Seed', s.seedText],
          ].map(([k, v]) => h('div', null, h('span', null, k), h('b', null, v))),
        ),
        this.runAchievements.length > 0 && h('div', { class: 'end-ach' },
          h('h3', null, `♛ Conquistas desta missão (${this.runAchievements.length})`),
          h('div', { class: 'chips' }, this.runAchievements.map((a) => h('span', { class: 'chip' }, `${a.icon} ${a.title}`))),
        ),
        h('p', { class: 'muted small' }, `Finais descobertos: ${progress.counts.endings} de ${progress.counts.endingsTotal}. Veja todos no Arquivo, na tela inicial.`),
      ),
      buttons: [{ label: 'Nova missão', primary: true, onClick: () => { this.unsub?.(); this.showTitle(); } }],
    });
  }

  private showArchive(): void {
    audio.init();
    this.showModal({ title: 'Arquivo', body: archivePage(), wide: true, buttons: [{ label: 'Fechar', primary: true }] });
  }

  private onUnlock(u: Unlocks): void {
    for (const a of u.achievements) {
      this.runAchievements.push(a);
      if (!this.game?.state.ended) this.toast(`♛ Conquista: ${a.title}. ${a.desc}`, 'good');
    }
    if (u.achievements.length) audio.success();
    if (u.codex.length && !this.game?.state.ended) this.codexToast(u.codex.map((e) => e.title));
  }

  /** Descobertas seguidas (ex.: vários scans) se juntam num único toast que vai sendo atualizado. */
  private codexNames: string[] = [];
  private codexEl: HTMLElement | null = null;
  private codexTimers: number[] = [];
  private codexToast(names: string[]): void {
    if (!this.codexEl?.isConnected) {
      this.codexNames = [];
      this.codexEl = h('div', { class: 'toast msg' });
      this.toastRoot.appendChild(this.codexEl);
      while (this.toastRoot.children.length > 4) this.toastRoot.firstElementChild?.remove();
    }
    this.codexNames.push(...names);
    const n = this.codexNames;
    this.codexEl.textContent = `≡ Novo no códex: ${n.slice(0, 4).join(', ')}${n.length > 4 ? ` e mais ${n.length - 4}` : ''}`;
    this.codexEl.classList.remove('out');
    for (const t of this.codexTimers) clearTimeout(t);
    const el = this.codexEl;
    this.codexTimers = [window.setTimeout(() => el.classList.add('out'), 3800), window.setTimeout(() => el.remove(), 4300)];
  }

  // ---------- modais / toasts ----------

  showModal(opts: ModalOpts): void {
    this.modalQueue.push(opts);
    if (!this.modalOpen) this.nextModal();
  }

  private nextModal(): void {
    const opts = this.modalQueue.shift();
    if (!opts) {
      this.modalOpen = false;
      mount(this.modalRoot);
      return;
    }
    this.modalOpen = true;
    const close = () => {
      this.nextModal();
    };
    const buttons = opts.buttons ?? [{ label: 'OK', primary: true }];
    const box = h('div', { class: `modal ${opts.wide ? 'wide' : ''} tone-${opts.tone ?? 'neutral'}` },
      h('div', { class: 'modal-head' },
        opts.icon && h('span', { class: 'modal-icon' }, opts.icon),
        h('h2', null, opts.title),
      ),
      h('div', { class: 'modal-body' }, opts.body),
      h('div', { class: `modal-buttons${opts.choices ? ' choices' : ''}` },
        buttons.map((b) =>
          h('button', {
            class: `btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''} ${b.sub ? 'choice' : ''}`,
            disabled: b.disabled,
            onclick: () => {
              audio.click();
              if (!b.keepOpen) close();
              b.onClick?.();
            },
          }, b.sub ? [h('span', null, b.label), h('small', null, b.sub)] : b.label),
        ),
      ),
    );
    const overlay = h('div', {
      class: 'modal-overlay',
      onclick: (e: MouseEvent) => {
        if (e.target === overlay && opts.dismissable !== false) close();
      },
    }, box);
    overlay.dataset.dismissable = opts.dismissable === false ? '0' : '1';
    mount(this.modalRoot, overlay);
    (box.querySelector<HTMLElement>('[data-focus]') ?? box.querySelector<HTMLElement>('.btn.primary'))?.focus();
  }

  toast(msg: string, tone: 'good' | 'bad' | 'msg' | 'info' = 'info'): void {
    const el = h('div', { class: `toast ${tone}` }, msg);
    this.toastRoot.appendChild(el);
    while (this.toastRoot.children.length > 4) this.toastRoot.firstElementChild?.remove();
    setTimeout(() => el.classList.add('out'), 3800);
    setTimeout(() => el.remove(), 4300);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.modalOpen) {
      const ov = this.modalRoot.querySelector('.modal-overlay') as HTMLElement | null;
      if (ov?.dataset.dismissable === '1') this.nextModal();
      return;
    }
    if (this.modalOpen || !this.game || this.gameEl.classList.contains('hidden')) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const tabs: Record<string, Tab> = { '1': 'nave', '2': 'mapa', '3': 'sistema', '4': 'diario', '5': 'transmissoes', '6': 'arquivo' };
    // Tecla à esquerda do 1: ' no teclado ABNT2, ` no americano.
    if (e.code === 'Backquote') {
      e.preventDefault();
      if (!e.repeat && !this.busy) { audio.click(); openCheatTerminal(this); }
    } else if (tabs[e.key]) this.setTab(tabs[e.key]);
    else if (e.key.toLowerCase() === 't' && !e.repeat) { audio.click(); openStatusTerminal(this); }
    else if (this.tab === 'mapa') {
      if (e.key === '+' || e.key === '=') this.mapView.zoom(1.3);
      else if (e.key === '-') this.mapView.zoom(1 / 1.3);
      else if (e.key.toLowerCase() === 'c') this.centerShip();
      else if (e.key.toLowerCase() === 'g') this.mapView.fit();
    }
  }
}
