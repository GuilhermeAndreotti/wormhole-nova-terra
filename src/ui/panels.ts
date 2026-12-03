import type { App } from './app';
import { fmtDate } from './app';
import { h, fmt } from './dom';
import { audio } from './audio';
import { fmtYears, fmtLy, SNAP_RADIUS, LANDINGS } from '../game/game';
import { TRANSMISSIONS } from '../game/messages';
import { Star, STAR_INFO, STAR_ORDER, REGION_INFO, GALAXY_SIZE } from '../core/galaxy';
import { Planet, planetLook, ATM_LABEL, RADIATION_LABEL, MAGNETIC_LABEL } from '../core/system';
import { subscores, habitColor, ScanReading, ATTR_LABEL, AttrKey } from '../core/habitability';
import { resHint, moonModal, stationModal, anomalyModal } from './stations';
import { MOON_INFO, STATION_INFO, ANOMALY_INFO } from '../core/destinations';

const bar = (v: number, color: string) => h('div', { class: 'mini-bar' }, h('span', { style: `width:${Math.round(v * 100)}%;background:${color}` }));
const subColor = (v: number) => (v >= 0.85 ? '#4dffb0' : v >= 0.5 ? '#ffc14d' : '#ff6b5a');

// ===================== Painel de salto (mapa) =====================

export class JumpPanel {
  el: HTMLElement;
  private app: App;
  private xIn: HTMLInputElement;
  private yIn: HTMLInputElement;
  private previewEl: HTMLElement;
  private jumpBtn: HTMLButtonElement;
  private lsBtn: HTMLButtonElement;
  private starEl: HTMLElement;
  private lockEl: HTMLElement;

  constructor(app: App) {
    this.app = app;
    const pos = app.game.state.pos;
    const mk = (v: number) => h('input', { type: 'number', min: 0, max: GALAXY_SIZE, step: 1, value: String(v), class: 'coord' });
    this.xIn = mk(pos.x);
    this.yIn = mk(pos.y);
    for (const inp of [this.xIn, this.yIn]) {
      inp.addEventListener('input', () => this.onInput());
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.jump();
      });
    }
    this.previewEl = h('div', { class: 'preview' });
    this.jumpBtn = h('button', { class: 'btn primary jump-btn', onclick: () => this.jump() }, 'INICIAR SALTO');
    this.lsBtn = h('button', { class: 'btn jump-btn lightspeed-btn', onclick: () => { const t = this.app.mapView.target; if (t) void this.app.doLightspeed(t.x, t.y); } }, 'ϟ JUMP TO LIGHTSPEED');
    this.starEl = h('div', { class: 'star-info' });
    this.lockEl = h('div', { class: 'card nav-lock' },
      h('h3', null, '⊠ Modo visualização'),
      h('p', { class: 'small' }, 'Daqui você só consulta o mapa. Para definir coordenadas e saltar, vá até o ', h('b', null, 'console de navegação'), ' na ponte da Aurora.'),
      h('button', { class: 'btn primary', onclick: () => { audio.click(); this.app.setTab('nave'); } }, 'Ir para a ponte'),
    );
    this.el = h('div', { class: 'side-inner' },
      this.lockEl,
      h('div', { class: 'card' },
        h('h3', null, 'Navegação por buraco de minhoca'),
        h('p', { class: 'muted small' }, 'Digite as coordenadas ou clique/toque no mapa. Saltos longos desviam mais.'),
        h('div', { class: 'coords' },
          h('label', null, h('span', null, 'X'), this.xIn),
          h('label', null, h('span', null, 'Y'), this.yIn),
        ),
        this.previewEl,
        this.jumpBtn,
        this.lsBtn,
      ),
      this.starEl,
      legend(),
    );
  }

  private onInput(): void {
    const x = Number(this.xIn.value);
    const y = Number(this.yIn.value);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      this.app.mapView.target = { x: clampC(x), y: clampC(y) };
      const s = this.app.game.galaxy.nearestStar(clampC(x), clampC(y), 1);
      this.showStar(s);
    }
    this.update();
  }

  setTarget(x: number, y: number): void {
    if (!this.app.navAccess) {
      this.app.mapView.target = null;
      this.app.toast('Vá ao console de navegação na ponte para definir o destino.', 'info');
      this.update();
      return;
    }
    this.app.mapView.target = { x, y };
    this.xIn.value = String(x);
    this.yIn.value = String(y);
    this.update();
  }

  private jump(): void {
    if (!this.app.navAccess) return;
    const x = clampC(Number(this.xIn.value));
    const y = clampC(Number(this.yIn.value));
    void this.app.doJump(x, y);
  }

  update(): void {
    const g = this.app.game;
    // segredo: com o motor instalado, aparece o salto para a velocidade da luz
    {
      const t0 = this.app.mapView.target;
      const on = !!g.state.lightspeed && this.app.navAccess;
      this.lsBtn.style.display = on ? 'block' : 'none';
      if (on) {
        const chk = t0 ? g.lightspeedTarget(t0.x, t0.y) : { ok: false, why: 'Selecione um ponto vazio fora da galáxia.' };
        this.lsBtn.disabled = !chk.ok || this.app.busy;
        this.lsBtn.title = chk.ok ? 'Deixar a Via Láctea' : chk.why;
        this.lsBtn.textContent = chk.ok ? 'ϟ JUMP TO LIGHTSPEED' : 'ϟ LIGHTSPEED: ESCOLHA O VAZIO FORA DA GALÁXIA';
      }
    }
    const x = clampC(Number(this.xIn.value));
    const y = clampC(Number(this.yIn.value));
    const t = this.app.mapView.target;
    const nav = this.app.navAccess;
    this.lockEl.style.display = nav ? 'none' : 'block';
    this.xIn.disabled = this.yIn.disabled = !nav;
    this.el.classList.toggle('locked', !nav);
    if (nav && g.hasFault('navegacao')) {
      this.previewEl.replaceChildren(h('div', { class: 'card danger-card small' }, 'ϟ Console de navegação em curto-circuito. Conserte na ponte antes de saltar.'));
      this.jumpBtn.disabled = true;
      this.jumpBtn.textContent = 'AVARIA NA NAVEGAÇÃO';
      return;
    }
    if (!nav) {
      this.previewEl.replaceChildren(h('div', { class: 'muted small' }, 'Coordenadas bloqueadas fora do console de navegação.'));
      this.jumpBtn.disabled = true;
      this.jumpBtn.textContent = 'USE O CONSOLE DA PONTE';
      return;
    }
    if (!t) {
      this.previewEl.replaceChildren(h('div', { class: 'muted small' }, 'Selecione um destino.'));
      this.jumpBtn.disabled = true;
      this.jumpBtn.textContent = 'INICIAR SALTO';
      return;
    }
    const p = g.preview(x, y);
    const row = (k: string, v: string, cls = '') => h('div', { class: `pv-row ${cls}` }, h('span', null, k), h('b', null, v));
    this.previewEl.replaceChildren(...[
      row('Setor de destino', g.galaxy.sectorName(x, y)),
      row('Distância', fmtLy(p.dist)),
      row('Custo de energia', `${p.cost} / ${Math.floor(g.state.energy)}`, p.canAfford ? '' : 'bad'),
      row('Tempo na Terra', p.dist < 1 ? '—' : fmtYears(p.years)),
      row('Tempo a bordo', p.dist < 1 ? '—' : fmtYears(p.shipYears)),
      row('Desvio máximo', `± ${fmtLy(p.radius)}${p.nebula ? ' (nebulosa!)' : ''}`, p.nebula ? 'warn' : ''),
      p.bhRisk > 0 && row(`Captura por ${p.bh?.name ?? 'buraco negro'}`, `${Math.max(1, Math.round(p.bhRisk * 100))}%`, 'bad'),
      p.horizonRisk > 0 && row('Risco de horizonte (fatal)', `${Math.max(1, Math.round(p.horizonRisk * 100))}%`, 'bad'),
    ].filter((x): x is HTMLDivElement => !!x));
    this.jumpBtn.disabled = p.dist < 1 || !p.canAfford || this.app.busy || !!g.state.ended;
    this.jumpBtn.textContent = !p.canAfford ? 'ENERGIA INSUFICIENTE' : 'INICIAR SALTO';
  }

  showStar(s: Star | null): void {
    if (!s) {
      const t = this.app.mapView.target;
      const g = this.app.game;
      const bhHit = t ? g.galaxy.blackHoleAt(t.x, t.y, 0) : null;
      if (t && bhHit) {
        const inside = bhHit.d < bhHit.bh.core;
        this.starEl.replaceChildren(h('div', { class: 'card danger-card' },
          h('h4', null, `● ${bhHit.bh.name}`),
          h('p', { class: 'small' }, inside
            ? 'Este ponto está além do horizonte de eventos. Um salto aqui é morte certa.'
            : 'Zona de captura de um buraco negro. A saída do salto será arrastada: dano pesado ao casco e anos de dilatação temporal na Terra.'),
          h('div', { class: 'kv' },
            h('span', null, 'Zona de captura'), h('b', null, fmtLy(bhHit.bh.r)),
            h('span', null, 'Horizonte'), h('b', null, fmtLy(bhHit.bh.core)),
          ),
        ));
      } else if (t && !g.galaxy.nearestStar(t.x, t.y, SNAP_RADIUS)) {
        this.starEl.replaceChildren(h('div', { class: 'card warn-card' },
          h('h4', null, 'Espaço vazio'),
          h('p', { class: 'small' }, `Nenhuma estrela num raio de ${fmtLy(SNAP_RADIUS)} deste ponto. Um salto aqui pode terminar no vazio interestelar.`)));
      } else {
        this.starEl.replaceChildren(h('div', { class: 'card hint' }, h('p', { class: 'small muted' }, matchMedia('(pointer: coarse)').matches ? 'Toque numa estrela para ver detalhes e definir o destino. Arraste para mover, use pinça para zoom.' : 'Passe o mouse sobre uma estrela para ver detalhes. Arraste para mover, use a roda para zoom.')));
      }
      return;
    }
    const g = this.app.game;
    const info = STAR_INFO[s.cls];
    const visit = g.state.visited[s.id];
    const dist = Math.hypot(s.x - g.state.pos.x, s.y - g.state.pos.y);
    const tel = g.telescopeInfo(s);
    this.starEl.replaceChildren(h('div', { class: 'card' },
      h('div', { class: 'star-head' },
        h('span', { class: 'star-dot', style: `background:${info.color};box-shadow:0 0 10px ${info.color}` }),
        h('div', null, h('h4', null, s.home ? 'Sol (Sistema Solar)' : s.name), h('div', { class: 'small muted' }, info.label)),
      ),
      h('p', { class: 'small' }, s.real ? s.real.note : info.desc),
      h('div', { class: 'kv' },
        s.real && [h('span', null, 'Distância real da Terra'), h('b', null, `${fmt(s.real.ly, s.real.ly < 100 ? 2 : 0)} anos-luz`)],
        h('span', null, 'Coordenadas'), h('b', null, `${s.x}, ${s.y}`),
        h('span', null, 'Região'), h('b', null, REGION_INFO[s.region].label),
        h('span', null, 'Distância'), h('b', null, fmtLy(dist)),
        h('span', null, 'Status'), h('b', { style: `color:${habitColor(visit?.best)}` },
          visit ? (visit.best !== null ? `Visitado · melhor ${visit.best}%` : 'Visitado') : 'Inexplorado'),
        tel && [h('span', null, 'Planetas'), h('b', null, String(tel.planets))],
        tel && [h('span', null, 'Rochoso na ZH'), h('b', { style: `color:${tel.rockyHZ ? '#4dffb0' : '#ff8a7a'}` }, tel.rockyHZ ? 'Sim' : 'Não')],
        tel && g.state.upgrades.telescopio >= 2 && [h('span', null, 'Assinatura N₂/O₂'), h('b', { style: `color:${tel.o2 ? '#4dffb0' : '#8a96b8'}` }, tel.o2 ? 'Detectada' : 'Não')],
      ),
      !tel && h('p', { class: 'tiny muted' }, 'Instale o Telescópio de Longo Alcance para ver planetas à distância.'),
      h('button', { class: 'btn small-btn', onclick: () => { audio.click(); this.setTarget(s.x, s.y); } }, this.app.navAccess ? 'Definir como destino' : 'Destino: use o console da ponte'),
    ));
  }
}

function clampC(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(GALAXY_SIZE, Math.round(v)));
}

function legend(): HTMLElement {
  return h('div', { class: 'card legend' },
    h('h4', null, 'Legenda'),
    h('div', { class: 'legend-grid' },
      STAR_ORDER.map((c) => h('div', null, h('span', { class: 'star-dot sm', style: `background:${STAR_INFO[c].color}` }), STAR_INFO[c].label.replace(/\s*\(.\)/, '') + ` (${c})`)),
    ),
    h('div', { class: 'legend-grid' },
      h('div', null, h('span', { class: 'sym ring', style: 'border-color:#4dffb0' }), '≥ 90% confirmado'),
      h('div', null, h('span', { class: 'sym ring', style: 'border-color:#9be35a' }), '70–89%'),
      h('div', null, h('span', { class: 'sym ring', style: 'border-color:#ffc14d' }), '40–69%'),
      h('div', null, h('span', { class: 'sym ring', style: 'border-color:#ff6b5a' }), '< 40% / sem dados'),
      h('div', null, h('span', { class: 'sym dash', style: 'border-color:#ffcd5a' }), 'Pista da Terra'),
      h('div', null, h('span', { class: 'sym cone' }), 'Sinal anômalo'),
      h('div', null, h('span', { class: 'sym bh' }), 'Buraco negro'),
      h('div', null, h('span', { class: 'sym ring', style: 'border-color:#ff5a4a;border-style:dashed' }), 'Zona de captura'),
    ),
    h('p', { class: 'tiny muted' }, 'Escala: 1 unidade de coordenada = 10 anos-luz. A galáxia tem 100.000 anos-luz.'),
  );
}

// ===================== Painel do sistema =====================

export function systemPanel(app: App): HTMLElement {
  const g = app.game;
  const sys = g.currentSystem;
  const s = g.state;
  if (!sys) {
    const near = g.nearBlackHole();
    const used = near ? s.bhUsed.includes(near.bh.id) : true;
    return h('div', { class: 'side-inner' },
      near
        ? h('div', { class: 'card danger-card' },
          h('h3', null, `● ${near.bh.name}`),
          h('p', { class: 'small' }, near.bh.supermassive
            ? 'O buraco negro supermassivo no coração da galáxia. Milhões de sóis comprimidos num ponto.'
            : 'Um buraco negro estelar: o cadáver de uma estrela gigante. A Aurora flutua na borda da zona de captura.'),
          h('div', { class: 'kv' },
            h('span', null, 'Distância ao centro'), h('b', null, fmtLy(near.d)),
            h('span', null, 'Zona de captura'), h('b', null, fmtLy(near.bh.r)),
            h('span', null, 'Horizonte de eventos'), h('b', null, fmtLy(near.bh.core)),
          ),
          actionBtn('⊚ Processo de Penrose', used ? 'Ergosfera já explorada' : 'Roubar energia da rotação · danifica o casco · ~4 meses', used || s.energy >= g.energyMax, () => app.act(() => g.penrose(), 'success')),
          h('p', { class: 'tiny muted' }, 'Mergulhar na ergosfera e ejetar massa permite extrair energia da rotação do buraco negro.'),
          g.suitMaxed && (() => {
            const got = (s.essenceBh ?? []).includes(near.bh.id);
            return actionBtn('✺ Coletar essência', got ? 'Essência já coletada aqui' : 'Sair de traje perto do horizonte · danifica o casco · ~5 meses', got, () => app.act(() => g.harvestEssence(), 'success'));
          })(),
        )
        : null,
      h('div', { class: 'card warn-card' },
        h('h3', null, 'Vazio interestelar'),
        h('p', { class: 'small' }, `Posição (${s.pos.x}, ${s.pos.y}). Não há estrelas nem planetas aqui.`),
        h('button', { class: 'btn primary', onclick: () => app.setTab('mapa') }, 'Abrir mapa galáctico'),
      ),
      emergencyCard(app),
    );
  }
  const star = sys.star;
  const info = STAR_INFO[star.cls];
  const visit = g.currentVisit!;
  const idx = app.selectedPlanet;

  const header = h('div', { class: 'card' },
    h('div', { class: 'star-head' },
      h('span', { class: 'star-dot', style: `background:${info.color};box-shadow:0 0 12px ${info.color}` }),
      h('div', null, h('h3', null, star.home ? 'Sistema Solar' : star.name), h('div', { class: 'small muted' }, `${info.label} · ${REGION_INFO[star.region].label}`)),
    ),
    h('p', { class: 'small' }, star.home ? 'Nosso sistema, em 2150: a Terra superaqueceu e a radiação atravessa a atmosfera. Por isso a Aurora partiu.' : star.real ? star.real.note : info.desc, ' ', REGION_INFO[star.region].desc),
    star.real && h('p', { class: 'tiny muted' }, `Estrela real, a ${fmt(star.real.ly, star.real.ly < 100 ? 2 : 0)} anos-luz da Terra. No mapa da Aurora a vizinhança solar aparece ampliada.`),
    h('div', { class: 'kv' },
      h('span', null, 'Coordenadas'), h('b', null, `${star.x}, ${star.y} (${g.galaxy.sectorName(star.x, star.y)})`),
      h('span', null, 'Zona habitável'), h('b', null, `${fmt(sys.hz[0], 2)}–${fmt(sys.hz[1], 2)} UA`),
      h('span', null, 'Estabilidade'), h('b', { style: `color:${subColor(info.stability)}` }, `${Math.round(info.stability * 100)}%`),
    ),
  );

  if (idx !== null && sys.planets[idx]) {
    return h('div', { class: 'side-inner' }, planetCard(app, sys.planets[idx]));
  }

  const unscanned = sys.planets.filter((p) => visit.scans[p.index] === undefined || visit.scans[p.index] < g.scanLevel);
  const list = h('div', { class: 'card' },
    h('div', { class: 'row-between' },
      h('h4', null, `Planetas (${sys.planets.length})`),
      unscanned.length > 1 && h('button', {
        class: 'btn tiny-btn',
        disabled: s.energy < unscanned.length,
        onclick: () => {
          audio.scan();
          let n = 0;
          for (const p of unscanned) if (g.scan(p.index).ok) n++;
          app.toast(`${n} planetas escaneados.`, 'good');
        },
      }, `Escanear todos (${unscanned.length}ϟ)`),
    ),
    h('div', { class: 'planet-list' },
      sys.planets.map((p) => {
        const k = planetLook(p);
        const probed = visit.probed.includes(p.index);
        const lvl = visit.scans[p.index];
        let status: HTMLElement;
        if (probed) status = h('b', { style: `color:${habitColor(p.habit)}` }, `${p.habit}%`);
        else if (lvl !== undefined) {
          const r = g.reading(p, lvl);
          status = h('span', { class: 'est' }, p.gas ? '0%' : `${r.estimate[0]}–${r.estimate[1]}%`);
        } else status = h('span', { class: 'muted' }, '?');
        return h('button', { class: 'planet-row', onclick: () => { audio.click(); app.selectPlanet(p.index); } },
          h('span', { class: 'planet-dot', style: `background:radial-gradient(circle at 35% 35%, ${k.c1}, ${k.c2})` }),
          h('div', { class: 'pr-main' },
            h('div', null, p.special === 'terra' ? 'Terra' : p.name, p.inHZ && h('span', { class: 'tag hz' }, 'ZH')),
            h('div', { class: 'tiny muted' }, `${k.label} · ${fmt(p.orbit, 2)} UA`),
          ),
          status,
        );
      }),
    ),
  );

  const res = h('div', { class: 'card' }, h('h4', null, 'Recursos do sistema'));
  if (sys.belt) {
    const left = g.usesLeft('belt', 3);
    res.appendChild(actionBtn('⛏︎ Minerar cinturão de asteroides', `${left}/3 restantes · ~3 meses`, left <= 0, () => app.act(() => g.mineBelt())));
  }
  const left = g.usesLeft('star', 1);
  res.appendChild(actionBtn('☀︎ Coleta estelar', s.upgrades.coletor ? `${left}/1 · ~4 meses · danifica o casco` : 'Requer Coletor Estelar', !s.upgrades.coletor || left <= 0, () => app.act(() => g.harvestStar())));
  res.appendChild(h('p', { class: 'tiny muted' }, 'Gigantes gasosos fornecem energia e planetas rochosos fornecem materiais. Selecione um planeta.'));

  return h('div', { class: 'side-inner' }, header, list, destinationsCard(app), res, emergencyCard(app));
}

/** Luas pousáveis, estação e anomalia do sistema. */
function destinationsCard(app: App): HTMLElement | null {
  const g = app.game;
  const sys = g.currentSystem;
  const visit = g.currentVisit;
  if (!sys || !visit) return null;
  const moons = sys.moons ?? [];
  if (!moons.length && !sys.station && !sys.anomaly) return null;
  const row = (dot: string, title: string, sub: string, status: string, onclick: () => void) =>
    h('button', { class: 'planet-row', onclick: () => { audio.click(); onclick(); } },
      h('span', { class: 'planet-dot dest-dot', style: dot }),
      h('div', { class: 'pr-main' }, h('div', null, title), h('div', { class: 'tiny muted' }, sub)),
      h('span', { class: 'muted small' }, status));
  return h('div', { class: 'card' },
    h('h4', null, `Destinos (${moons.length + (sys.station ? 1 : 0) + (sys.anomaly ? 1 : 0)})`),
    h('div', { class: 'planet-list' },
      moons.map((m) => {
        const info = MOON_INFO[m.trait];
        const left = g.usesLeft(`m${m.index}`, 1);
        return row(`background:radial-gradient(circle at 35% 35%, ${info.colors[0]}, ${info.colors[1]})`, m.name,
          `${info.label} · ${fmt(m.gravity, 2)} g · ${Math.round(m.tempC)} °C`, left > 0 ? 'pousar' : 'explorada', () => moonModal(app, m));
      }),
      sys.station && row('background:#2a3044;color:#ffc14d;display:grid;place-items:center;font-size:11px', `${STATION_INFO[sys.station.kind].icon} ${sys.station.name}`,
        STATION_INFO[sys.station.kind].label, visit.used.st ? 'explorada' : 'acoplar', () => stationModal(app, sys.station!)),
      sys.anomaly && row(`background:radial-gradient(circle, ${ANOMALY_INFO[sys.anomaly.kind].color}, #10142a 70%)`, `${ANOMALY_INFO[sys.anomaly.kind].icon} ${sys.anomaly.name}`,
        'Anomalia · investigue de longe', visit.used.an ? 'investigada' : 'investigar', () => anomalyModal(app)),
    ),
    h('p', { class: 'tiny muted' }, 'Luas e estações: vá até o módulo de pouso, na eclusa. Anomalias: investigue daqui mesmo.'),
  );
}

function emergencyCard(app: App): HTMLElement | null {
  const g = app.game;
  const s = g.state;
  if (s.energy >= 15) return null;
  return h('div', { class: 'card warn-card' },
    h('h4', null, '⚠︎ Energia crítica'),
    h('p', { class: 'small' }, 'Sobrecarregue o núcleo convertendo parte do casco em energia.'),
    actionBtn('Sobrecarga do núcleo', '-20% casco · +15 energia', s.hull <= 20, () => app.act(() => g.emergencyEnergy())),
  );
}

function actionBtn(label: string, sub: string, disabled: boolean, onclick: () => void, cls = ''): HTMLElement {
  return h('button', { class: `action ${cls}`, disabled, onclick }, h('span', null, label), h('small', null, sub));
}

function planetCard(app: App, p: Planet): HTMLElement {
  const g = app.game;
  const star = g.currentStar!;
  const visit = g.currentVisit!;
  const k = planetLook(p);
  const probed = visit.probed.includes(p.index);
  const lvl = visit.scans[p.index];
  const reading = lvl !== undefined && !probed ? g.reading(p, lvl) : null;

  let data: HTMLElement;
  let habit: HTMLElement;
  if (probed) {
    const sub = subscores(p, star.cls);
    const rows: [AttrKey, string][] = [
      ['temp', `${fmt(p.tempC, 1)} °C`],
      ['atm', ATM_LABEL[p.atm]],
      ['pressure', p.gas ? '—' : `${fmt(p.pressure, p.pressure < 1 ? 2 : 1)} atm`],
      ['water', `${Math.round(p.water * 100)}% da superfície`],
      ['gravity', `${fmt(p.gravity, 2)} g`],
      ['radiation', RADIATION_LABEL[p.radiation]],
      ['magnetic', MAGNETIC_LABEL[p.magnetic]],
      ['star', `${Math.round(sub.star * 100)}%`],
    ];
    data = h('div', { class: 'attr-table' },
      rows.map(([key, val]) => h('div', { class: 'attr-row' },
        h('span', null, ATTR_LABEL[key]), h('b', null, val), bar(sub[key], subColor(sub[key])))));
    habit = h('div', { class: 'habit-box' },
      h('div', { class: 'habit-label' }, 'Habitabilidade confirmada'),
      h('div', { class: 'habit-value', style: `color:${habitColor(p.habit)}` }, `${p.habit}%`));
  } else if (reading) {
    data = readingTable(reading);
    habit = h('div', { class: 'habit-box' },
      h('div', { class: 'habit-label' }, 'Estimativa orbital'),
      h('div', { class: 'habit-value est', style: `color:${p.gas ? habitColor(0) : habitColor((reading.estimate[0] + reading.estimate[1]) / 2)}` },
        p.gas ? '0%' : `${reading.estimate[0]}–${reading.estimate[1]}%`),
      !p.gas && h('div', { class: 'tiny muted' }, 'Leituras orbitais podem enganar. Confirme com uma sonda.'));
  } else {
    data = h('p', { class: 'small muted' }, 'Sem dados. Faça um scan orbital para obter leituras aproximadas.');
    habit = h('div', { class: 'habit-box' }, h('div', { class: 'habit-label' }, 'Habitabilidade'), h('div', { class: 'habit-value muted' }, '?'));
  }

  const actions = h('div', { class: 'actions' });
  const canRescan = lvl === undefined || lvl < g.scanLevel;
  actions.appendChild(actionBtn('◈ Scan orbital', lvl === undefined ? '1 energia · ~1 semana' : canRescan ? 'Reescanear com scanner melhor · 1 energia' : 'Já escaneado com o scanner atual', !canRescan || probed, () => app.act(() => g.scan(p.index), 'scan')));
  if (!p.gas) {
    actions.appendChild(actionBtn('⇣ Enviar sonda de superfície', probed ? 'Análise concluída' : `${g.probeCost} materiais · ~2 meses · dados exatos`, probed || g.state.materials < g.probeCost, () => app.act(() => g.probe(p.index), 'success')));
    if (g.canMine(p) && p.special !== 'terra') {
      const left = g.usesLeft(`m${p.index}`, LANDINGS);
      const suit = g.suitCheck(p);
      actions.appendChild(actionBtn('▲ Pousar e minerar', left <= 0 ? 'Depósitos acessíveis esgotados' : !suit.ok ? `℃ ${suit.why}` : `${left}/${LANDINGS} pousos · −${g.landStamina(p)} disposição · ${Math.round(p.tempC)} °C`, left <= 0 || !suit.ok, () => {
        audio.click();
        app.setTab('nave');
        app.toast(`Vista o traje no armário da eclusa e embarque no módulo de pouso para descer em ${p.name}.`, 'info');
      }));
      if (g.state.upgrades.robo) {
        const slots = g.robotSlots();
        const done = !!g.currentVisit?.used[`rb${p.index}`];
        const ok = slots > 0 && g.robotTargets().some((t) => t.index === p.index);
        actions.appendChild(actionBtn(`⚙︎ Enviar ${g.robotName}`, done ? 'Já minerou este planeta neste sistema' : slots <= 0 ? 'Já minerou o máximo de planetas neste sistema' : !ok ? 'O robô não alcança este planeta' : `~${p.kind === 'lava' || p.kind === 'arido' ? '12–18' : '9–15'} materiais · não gasta seus pousos · ${slots} planeta(s) restante(s)`, !ok, () => app.runRobot(false, [p.index])));
      }
    }
  } else {
    const left = g.usesLeft(`g${p.index}`, 2);
    actions.appendChild(actionBtn('⬡ Coletar matéria exótica', `${left}/2 restantes · ~3 meses${star.region === 'nebulosa' ? ' · bônus de nebulosa' : ''}`, left <= 0 || g.state.energy >= g.energyMax, () => app.act(() => g.scoop(p.index))));
  }
  if (probed && p.habit >= 70 && p.special !== 'terra') {
    actions.appendChild(actionBtn('⊕ Declarar Nova Terra', p.habit >= 90 ? 'Encerra a missão com vitória' : 'Final agridoce (habitabilidade < 90%)', false, () => app.confirmDeclare(p.index), 'declare'));
  }

  return h('div', { class: 'card planet-card' },
    h('button', { class: 'back', onclick: () => { audio.click(); app.selectPlanet(null); } }, '← Sistema'),
    h('div', { class: 'planet-head' },
      h('span', { class: 'planet-dot big', style: `background:radial-gradient(circle at 35% 35%, ${k.c1}, ${k.c2})` }),
      h('div', null,
        h('h3', null, p.special === 'terra' ? 'Terra' : p.name),
        h('div', { class: 'small muted' }, k.label, p.inHZ && h('span', { class: 'tag hz' }, 'Zona habitável')),
        !p.gas && p.special !== 'terra' && resHint(app, p) && h('div', { class: 'tiny muted' }, `Recursos especiais${resHint(app, p)}`),
      ),
    ),
    h('div', { class: 'kv' },
      h('span', null, 'Órbita'), h('b', null, `${fmt(p.orbit, 2)} UA`),
      h('span', null, 'Luas'), h('b', null, `${p.moons}${p.rings ? ' · anéis' : ''}`),
    ),
    habit,
    data,
    probed && h('div', { class: 'report' }, h('h4', null, 'Relatório da sonda'), h('p', null, probeReport(p))),
    actions,
  );
}

function readingTable(r: ScanReading): HTMLElement {
  const unk = (lvl: number) => h('i', { class: 'muted' }, `scanner nv. ${lvl + 1}`);
  const rows: [string, Node | string][] = [
    ['Temperatura', `${fmt(r.temp[0])} ± ${r.temp[1]} °C`],
    ['Atmosfera', r.gas ? ATM_LABEL.h2he : `${ATM_LABEL[r.atm.value]} (${Math.round(r.atm.conf * 100)}% conf.)`],
    ['Gravidade', `${fmt(r.gravity[0], 2)} ± ${fmt(r.gravity[1], 2)} g`],
    ['Pressão', r.gas ? '—' : r.pressure ? `${fmt(r.pressure[0], r.pressure[0] < 1 ? 2 : 1)} atm ± ${Math.round(r.pressure[1] * 100)}%` : unk(1)],
    ['Água líquida', r.gas ? '—' : r.water ? `${Math.round(r.water[0] * 100)}% ± ${Math.round(r.water[1] * 100)}%` : unk(1)],
    ['Radiação', r.radiation !== undefined ? RADIATION_LABEL[r.radiation] : unk(1)],
    ['Campo magnético', r.magnetic !== undefined ? MAGNETIC_LABEL[r.magnetic] : unk(2)],
  ];
  return h('div', { class: 'attr-table' }, rows.map(([k, v]) => h('div', { class: 'attr-row nobar' }, h('span', null, k), h('b', null, v))));
}

function probeReport(p: Planet): string {
  if (p.special === 'terra') {
    return 'Sua casa. Os sensores confirmam o que você já sabia: a temperatura média passou dos 47 °C, a radiação ultravioleta atravessa uma camada de ozônio em frangalhos e os oceanos estão ácidos. Ainda é bonita vista daqui de cima.';
  }
  const parts: string[] = [];
  const t = p.tempC;
  parts.push(`A sonda pousou ${p.water > 0.6 ? 'numa ilha cercada de mar' : p.water > 0.1 ? 'perto de um litoral' : 'em terreno seco'}.`);
  parts.push(`Temperatura média de ${fmt(t, 1)} °C${t > 60 ? ', calor letal' : t < -20 ? ', frio extremo' : t >= 2 && t <= 30 ? ', confortável para humanos' : ''}.`);
  if (p.atm === 'nenhuma') parts.push('Não há atmosfera: o céu é negro mesmo durante o dia.');
  else if (p.atm === 'n2o2') parts.push(`O ar é de nitrogênio e oxigênio a ${fmt(p.pressure, 2)} atm${p.pressure > 0.6 && p.pressure < 1.6 ? ': respirável sem equipamento' : ''}.`);
  else parts.push(`Atmosfera de ${ATM_LABEL[p.atm].toLowerCase()} a ${fmt(p.pressure, 2)} atm. Irrespirável.`);
  if (p.water > 0) parts.push(`Água líquida cobre ${Math.round(p.water * 100)}% da superfície.`);
  parts.push(`A gravidade é de ${fmt(p.gravity, 2)} g${p.gravity > 1.3 ? ', esmagadora a longo prazo' : p.gravity < 0.75 ? ', o que causaria perda óssea e muscular' : ''}.`);
  if (p.radiation >= 2) parts.push('A radiação na superfície é perigosa.');
  if (p.special === 'eden') parts.push('Leituras biológicas: florestas fotossintéticas, insetos análogos e um coro de sons que lembram pássaros. A sonda registra uma chuva leve. Tem cheiro de terra molhada.');
  else if (p.habit >= 70) parts.push('Há microrganismos simples nas poças rasas. O mundo está vivo, mas tem defeitos.');
  return parts.join(' ');
}

// ===================== Páginas =====================

export function logPage(app: App): HTMLElement {
  const log = [...app.game.state.log].reverse();
  const icons = { jump: '⟿', info: '·', good: '✦', bad: '⚠︎', msg: '⌁' };
  const visited = Object.entries(app.game.state.visited)
    .map(([id, v]) => ({ star: app.game.galaxy.stars[+id], v }))
    .filter((x) => x.v.best !== null || x.v.estBest !== null)
    .sort((a, b) => (b.v.best ?? b.v.estBest ?? 0) - (a.v.best ?? a.v.estBest ?? 0))
    .slice(0, 12);
  return h('div', { class: 'page-inner two-col' },
    h('div', null,
      h('h2', null, 'Diário de bordo'),
      h('div', { class: 'log' },
        log.map((e) => h('div', { class: `log-entry ${e.kind}` }, h('span', { class: 'log-icon' }, icons[e.kind]), h('span', { class: 'log-date' }, fmtDate(e.year)), h('span', null, e.text))),
      ),
    ),
    h('div', null,
      h('h2', null, 'Melhores candidatos'),
      visited.length === 0 && h('p', { class: 'muted small' }, 'Nenhum planeta analisado ainda.'),
      h('div', { class: 'cand-list' },
        visited.map(({ star, v }) => h('button', {
          class: 'cand',
          onclick: () => { app.setTab('mapa'); app.jumpPanel.showStar(star); app.mapView.centerOn(star.x, star.y, 0.5); },
        },
          h('div', null, h('b', null, star.name), h('div', { class: 'tiny muted' }, `${star.x}, ${star.y} · ${STAR_INFO[star.cls].label}`)),
          v.best !== null
            ? h('b', { style: `color:${habitColor(v.best)}` }, `${v.best}%`)
            : h('span', { class: 'est' }, `até ${v.estBest}%?`),
        )),
      ),
    ),
  );
}

export function messagesPage(app: App): HTMLElement {
  const g = app.game;
  const delivered = TRANSMISSIONS.filter((t) => g.state.delivered.includes(t.id)).reverse();
  const next = TRANSMISSIONS.find((t) => !g.state.delivered.includes(t.id));
  return h('div', { class: 'page-inner' },
    h('h2', null, 'Transmissões da Terra'),
    h('p', { class: 'muted small' }, 'Mensagens chegam conforme o tempo passa na Terra. Algumas trazem pistas que aparecem no mapa como círculos dourados.'),
    h('div', { class: 'msg-list' },
      delivered.map((t) => {
        const unread = g.state.unread.includes(t.id);
        return h('button', { class: `msg ${unread ? 'unread' : ''}`, onclick: () => { audio.click(); app.openTransmission(t); } },
          h('div', { class: 'msg-head' }, h('b', null, t.title), t.clueTier !== undefined && h('span', { class: 'tag clue' }, 'PISTA'), unread && h('span', { class: 'tag new' }, 'NOVA')),
          h('div', { class: 'tiny muted' }, `${t.from} · ${fmtDate(2150 + t.at)}`),
          h('div', { class: 'msg-preview small' }, g.transmissionText(t).slice(0, 140) + '…'),
        );
      }),
    ),
    next && h('p', { class: 'tiny muted center' }, `Próxima transmissão em aproximadamente ${fmtYears(Math.max(0, next.at - g.elapsed))} (tempo terrestre).`),
  );
}

export function howToPlay(): HTMLElement {
  const item = (t: string, d: string) => h('li', null, h('b', null, t), ' ', d);
  return h('div', { class: 'howto' },
    h('p', null, 'Você é o astronauta da Aurora. A Terra tem 100 anos até o colapso. Encontre um planeta com ', h('b', null, 'habitabilidade confirmada ≥ 90%'), ' e declare-o como Nova Terra.'),
    h('ul', null,
      item('A nave:', 'na aba Nave você anda pela Aurora com WASD/setas (ou o joystick no celular) e usa as estações com E (ou o botão USAR). Cada sistema fica num lugar físico: ponte, laboratório, criogenia, eclusa e engenharia.'),
      item('Saltar:', 'vá até o console de navegação na ponte. Ele abre o mapa galáctico com as coordenadas liberadas: digite X e Y (0–10.000; cada unidade vale 10 anos-luz) ou toque numa estrela. Pela aba Mapa você só consulta. Saltos longos desviam mais.'),
      item('Tempo:', 'cada salto consome anos na Terra (dilatação temporal), mas bem menos para você a bordo. Fique de olho no prazo da Terra e na sua idade.'),
      item('Explorar:', 'na aba Sistema, clique em um planeta. O scan orbital (barato) dá estimativas com erro, e às vezes a leitura da atmosfera está errada. A sonda (custa materiais) revela os valores exatos.'),
      item('Habitabilidade:', 'depende de temperatura, atmosfera N₂/O₂, pressão, água, gravidade, radiação, campo magnético e estabilidade da estrela. Estrelas G e K são as melhores apostas, e a faixa verde é a zona habitável.'),
      item('Recursos:', 'gigantes gasosos e cinturões são explorados de longe, pela aba Sistema. Para minerar a superfície de um planeta rochoso você precisa ir até lá: vista o traje, embarque no módulo de pouso da eclusa, ande até os cristais de minério e extraia cada depósito. Gravidade baixa deixa você mais rápido; radiação alta pode danificar o casco.'),
      item('Vizinhança real:', 'perto do Sol estão as estrelas de verdade da Via Láctea, na direção certa do céu: Próxima e Alfa Centauri, Estrela de Barnard, Sírius, Tau Ceti, TRAPPIST-1 com seus sete planetas, Kepler-452… Mais longe estão sistemas de exoplanetas famosos: o escuríssimo TrES-2b, o azul HD 189733 b (chuva de vidro), 51 Pegasi b, o mundo de lava 55 Cancri e, K2-18 b, Kepler-22, Kepler-90, os planetas do pulsar PSR B1257+12… Os sistemas conhecidos têm os exoplanetas reais. No mapa, a vizinhança aparece ampliada (a distância real está no painel). O centro da galáxia é Sagitário A*.'),
      item('Relevos:', 'cada mundo tem o seu formato. Cavernas têm boca e corda para descer (às vezes dois andares); oceanos pedem o Módulo de Mergulho, instalado no armário da eclusa; nas florestas gigantes você escala cipós e anda pelas copas (correr na borda derruba); há ainda cânions, crateras em degraus e arquipélagos. O menu do módulo de pouso mostra o relevo antes de descer.'),
      item('Traje e temperatura:', 'planetas longe da estrela são gelados e escuros (a lanterna do capacete acende sozinha); os próximos são fornos. O módulo só desce se o traje aguentar a temperatura: melhore-o no armário da eclusa. Perto do limite, o traje desgasta longe do módulo.'),
      item('Disposição:', 'cada pouso e cada depósito cansam (gravidade alta, frio/calor extremo e escuridão cansam mais). Exausto, você não desce mais: salte para outro sistema (a viagem é feita na criocâmara e você chega descansado) ou durma 6 meses na criocâmara. O robô não se cansa.'),
      item('Recursos especiais:', 'além dos materiais existem ◇ cristais (depósitos ricos roxos, mundos de lava e áridos), ❅ gelo (mundos gelados, oceânicos e cinturões) e ◆ liga alienígena (só em ruínas). Os upgrades mais altos pedem esses recursos, então escolha bem onde pousar.'),
      item('Ruínas alienígenas:', 'raras. Um scan orbital revela “⟁ ruínas” no planeta. Pouse, ache o monólito roxo e estude-o: rende liga alienígena e uma pista da Nova Terra.'),
      item('Avarias:', 'saltos longos e capturas por buracos negros podem quebrar sistemas da nave. A estação avariada solta faíscas e luz vermelha: vá até ela e conserte. Enquanto isso, a avaria cobra seu preço (mais energia por salto, envelhecimento, casco, desvio ou até impedir o salto).'),
      item('Sistemas de buraco negro:', 'muito raros. Alguns sistemas orbitam um buraco negro giratório em vez de uma estrela (anel laranja no mapa). Os planetas mais internos sofrem dilatação temporal: cada minuto na superfície custa anos na Terra, mas as marés trazem à tona minério, cristais e até liga alienígena.'),
      item('Robô minerador:', 'na bancada de construção do laboratório você monta (e batiza) um robô que passeia pela nave e minera por você: escolha o planeta na bancada ou no card do planeta (ou ligue o modo automático para ele descer sozinho a cada sistema novo). No começo é 1 planeta por sistema. Melhore-o na bancada para cobrir 2 e depois 3 planetas por sistema. Ele visita cada planeta uma vez por sistema e não gasta os seus 2 pousos: os depósitos continuam lá para você.'),
      item('Vida hostil:', 'muito raramente um planeta tem criaturas que patrulham os depósitos. O cone no chão mostra para onde elas olham: amarelo é patrulha, laranja é desconfiança e vermelho é perseguição. Rochas e penhascos bloqueiam a visão delas, correr com Shift te deixa mais rápido que elas, e elas nunca chegam perto do módulo de pouso.'),
      item('Upgrades:', 'cada upgrade é instalado na própria máquina: scanner e sondas no laboratório, criocâmara na criogenia, reator, estabilizador e amortecedor na engenharia, transmissor de feixe na ponte. Blindagem, coletor estelar, telescópio e reparos do casco são do lado de fora: vista o traje no armário da eclusa e saia pela porta. Um losango ciano marca máquinas que você já pode melhorar.'),
      item('Pistas:', 'a Terra envia transmissões com regiões suspeitas (círculos dourados). Sinais anômalos e ruínas também apontam o caminho.'),
      item('Perigos:', 'tempestades solares, radiação do núcleo galáctico e detritos danificam o casco. Nebulosas dão energia, mas aumentam o desvio dos saltos.'),
      item('Buracos negros:', 'cair na zona de captura (círculo vermelho) causa dano pesado e anos de dilatação temporal na Terra. Passar do horizonte é fatal. A prévia do salto mostra o risco. Na borda, o Processo de Penrose rende muita energia.'),
      item('Floresta escura:', 'o universo é silencioso porque quem se revela é caçado. Saltos, coleta estelar e transmissões aumentam a sua assinatura. Encontros com outras inteligências são raríssimos, e responder pode custar caro. Ao declarar a Nova Terra, prefira um feixe estreito a uma transmissão aberta.'),
    ),
    h('p', { class: 'muted small' }, 'Atalhos: 1–5 trocam de aba · WASD anda e Shift corre · E usa estações · T abre o terminal de status · a tecla à esquerda do 1 abre o terminal de cheats · +/− zoom · C centraliza na nave · G mostra a galáxia inteira · Enter nos campos X/Y salta.'),
  );
}
