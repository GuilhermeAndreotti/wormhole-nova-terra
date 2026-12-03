import type { App } from './app';
import type { Layout } from '../render/terrain';
import type { StationId, StationLabel, ShipSync, SurfaceInfo, Challenge, Liquid, Biome, AlienSpecies } from '../render/shipView';
import { h, fmt } from './dom';
import { audio } from './audio';
import { fmtLy, LANDING_COST, DEPOSITS, STAMINA_MAX, landingsFor } from '../game/game';
import { Planet, KIND_INFO, planetLook, ATM_LABEL } from '../core/system';
import { STAR_INFO } from '../core/galaxy';
import { UPGRADES, UpgradeId, upgradeDef } from '../game/upgrades';
import { FAULTS, FaultId, RES_IDS, RES_INFO, resText } from '../game/resources';
import { progress } from '../game/progress';
import { Moon, MOON_INFO, MOON_BASE, STATION_ID, STATION_INFO, StationSite, ANOMALY_INFO, AnomalyKind } from '../core/destinations';

/** Nome e ícone de cada estação física da nave. */
export const STATIONS: Record<StationId, StationLabel & { upgrade?: UpgradeId; where: string }> = {
  nav: { name: 'Console de navegação', icon: '⌖', where: 'Ponte' },
  sensor: { name: 'Estação de sensores', icon: '◈', where: 'Ponte' },
  comms: { name: 'Comunicações', icon: '⌁', where: 'Ponte' },
  feixe: { name: 'Transmissor de feixe', icon: '⟶', where: 'Ponte', upgrade: 'feixe' },
  scanner: { name: 'Scanner espectral', icon: '◈', where: 'Laboratório', upgrade: 'scanner' },
  sondas: { name: 'Fábrica de sondas', icon: '⇣', where: 'Laboratório', upgrade: 'sondas' },
  crio: { name: 'Criocâmara', icon: '❄︎', where: 'Criogenia', upgrade: 'crio' },
  locker: { name: 'Armário de trajes', icon: '☊', where: 'Eclusa', upgrade: 'traje' },
  airlock: { name: 'Porta da eclusa', icon: '⎔', where: 'Eclusa' },
  estabilizador: { name: 'Estabilizador de salto', icon: '◎', where: 'Engenharia', upgrade: 'estabilizador' },
  amortecedor: { name: 'Amortecedor de assinatura', icon: '◐', where: 'Engenharia', upgrade: 'amortecedor' },
  tanque: { name: 'Reator e tanque exótico', icon: '⬡', where: 'Engenharia', upgrade: 'tanque' },
  terminal: { name: 'Terminal de status', icon: '▤', where: 'Engenharia' },
  hatch: { name: 'Escotilha', icon: '⎔', where: 'Casco externo' },
  blindagem: { name: 'Placas de blindagem', icon: '▣', where: 'Casco externo', upgrade: 'blindagem' },
  coletor: { name: 'Base do coletor estelar', icon: '☀︎', where: 'Casco externo', upgrade: 'coletor' },
  telescopio: { name: 'Montagem do telescópio', icon: '✧', where: 'Casco externo', upgrade: 'telescopio' },
  repair: { name: 'Placa danificada', icon: '✚', where: 'Casco externo' },
  lander: { name: 'Módulo de pouso', icon: '▲', where: 'Eclusa' },
  liftoff: { name: 'Módulo de pouso', icon: '▲', where: 'Superfície' },
  ore: { name: 'Depósito de minério', icon: '⛏︎', where: 'Superfície' },
  oreRich: { name: 'Depósito rico', icon: '◇', where: 'Superfície' },
  workbench: { name: 'Bancada de construção', icon: '⊞', where: 'Laboratório', upgrade: 'robo' },
  ruin: { name: 'Ruínas alienígenas', icon: '⟁', where: 'Superfície' },
  crate: { name: 'Contêiner de carga', icon: '▣', where: 'Estação' },
  crateRich: { name: 'Cofre lacrado', icon: '◆', where: 'Estação' },
  logterm: { name: 'Terminal de registros', icon: '≡', where: 'Estação' },
  trader: { name: 'Mercador alienígena', icon: '⇄', where: 'Estação' },
  cave: { name: 'Fenda na rocha', icon: '◠', where: 'Superfície' },
  portal: { name: 'Portal da Entidade', icon: '◎', where: 'Caverna' },
  caveExit: { name: 'Corda de subida', icon: '↑', where: 'Caverna' },
  vine: { name: 'Cipó', icon: '↕', where: 'Floresta gigante' },
};

const UPGRADE_STATION = Object.fromEntries(
  Object.entries(STATIONS).filter(([, s]) => s.upgrade).map(([id, s]) => [s.upgrade, id]),
) as Record<UpgradeId, StationId>;
UPGRADE_STATION.mergulho = 'locker'; // divide o armário com o traje

export function stationOfUpgrade(id: UpgradeId): StationId {
  return UPGRADE_STATION[id];
}

function upgradeState(app: App, id: UpgradeId) {
  const s = app.game.state;
  const def = upgradeDef(id);
  const lvl = s.upgrades[id];
  const max = def.costs.length;
  const cost = def.costs[lvl];
  const res = def.res?.[lvl] ?? {};
  const hasRes = app.game.hasRes(res);
  const costText = resText(res, cost);
  const missing: string[] = [];
  if (lvl < max) {
    if (s.materials < cost) missing.push(`${cost - s.materials} materiais`);
    for (const id of RES_IDS) if ((res[id] ?? 0) > s.res[id]) missing.push(`${res[id]! - s.res[id]} ${RES_INFO[id].icon}`);
  }
  return { def, lvl, max, cost, res, costText, missing: missing.join(' + '), maxed: lvl >= max, affordable: lvl < max && s.materials >= cost && hasRes };
}

/** Avaria ativa nesta estação, se houver. */
function faultAt(app: App, id: StationId): FaultId | undefined {
  return app.game.state.faults.find((f) => FAULTS[f].station === id);
}

export function describeStation(app: App, id: StationId, n = 0): { name: string; icon: string; sub: string; ok: boolean } {
  const g = app.game;
  const s = g.state;
  const st = STATIONS[id];
  const base = { name: st.name, icon: st.icon };
  const fault = faultAt(app, id);
  if (fault) return { name: `AVARIA: ${FAULTS[fault].name}`, icon: '⚠︎', sub: 'Consertar agora', ok: true };
  if (id === 'locker') {
    const u = upgradeState(app, 'traje');
    const [lo, hi] = g.suitRange;
    return { ...base, sub: `${app.shipView?.suit ? 'Guardar o traje' : 'Vestir o traje'} · aguenta ${lo} a ${hi} °C${u.maxed ? '' : ` · melhorar: ${u.costText}`}`, ok: true };
  }
  if (id === 'workbench') {
    const u = upgradeState(app, 'robo');
    if (g.suitMaxed && !s.nokio) return { ...base, sub: '✺ Um esquema desconhecido apareceu na bancada', ok: true };
    if (u.lvl === 0) return { ...base, sub: `Construir robô minerador · ${u.costText}${u.affordable ? '' : ` (faltam ${u.missing})`}`, ok: u.affordable };
    const slots = g.robotSlots();
    return { ...base, sub: `${g.robotName} · nv. ${u.lvl}${slots && g.robotTargets().length ? ` · pode minerar ${Math.min(slots, g.robotTargets().length)} planeta(s) aqui` : ''}${u.maxed ? '' : ` · melhorar: ${u.costText}`}`, ok: true };
  }
  if (st.upgrade) {
    const u = upgradeState(app, st.upgrade);
    if (u.maxed) return { ...base, sub: `Nível máximo · ${u.def.levels[u.lvl]}`, ok: true };
    return { ...base, sub: `Instalar nível ${u.lvl + 1} · ${u.costText}${u.affordable ? '' : ` (faltam ${u.missing})`}`, ok: u.affordable };
  }
  switch (id) {
    case 'nav': return { ...base, sub: g.lightspeedUnlocked && !s.lightspeed ? '✦ Um projeto desconhecido apareceu no console' : s.lightspeed ? 'Definir coordenadas · ϟ Lightspeed pronto' : 'Definir coordenadas e saltar', ok: true };
    case 'sensor': return { ...base, sub: g.currentSystem ? 'Scans e sondas do sistema atual' : 'Nada para escanear aqui', ok: true };
    case 'comms': return { ...base, sub: s.unread.length ? `${s.unread.length} transmissão(ões) nova(s)` : 'Transmissões e silêncio de rádio', ok: true };
    case 'terminal': return { ...base, sub: 'Estado da nave e diário de bordo', ok: true };
    case 'airlock': return { ...base, sub: app.shipView?.suit ? 'Sair para o casco' : 'Requer traje EVA (armário ao lado)', ok: !!app.shipView?.suit };
    case 'hatch': return { ...base, sub: 'Voltar para dentro da nave', ok: true };
    case 'lander': {
      if (!app.shipView?.suit) return { ...base, sub: 'Requer traje EVA (armário ao lado)', ok: false };
      const n2 = landable(app).filter((x) => x.ok).length + (stationOk(app).ok ? 1 : 0);
      return { ...base, sub: n2 ? `Descer ou acoplar · ${n2} destino(s) disponível(is)` : 'Nenhum destino ao alcance aqui', ok: n2 > 0 };
    }
    case 'crate':
    case 'crateRich':
      if (app.shipView?.oreMined(n)) return { ...base, name: 'Vazio', sub: 'Já aberto', ok: false };
      return { ...base, sub: id === 'crateRich' ? 'Abrir o cofre · materiais e recursos raros' : 'Forçar a trava · materiais', ok: true };
    case 'logterm': {
      const farol = g.currentSystem?.station?.kind === 'farol';
      const done = !!s.visited[s.starId ?? -1]?.used.sl;
      return { ...base, name: farol ? 'Núcleo do farol' : base.name, sub: done ? 'Já decifrado' : farol ? 'Decifrar o núcleo · pista precisa' : 'Ler os registros · pista sobre a Nova Terra', ok: !done };
    }
    case 'trader': return { ...base, sub: 'Trocar materiais por energia, reparos e recursos', ok: true };
    case 'caveExit': return { ...base, sub: 'Subir pela corda · o cabo recarrega o traje', ok: true };
    case 'vine': return { ...base, sub: app.shipView?.vineUp ? 'Escalar até a copa' : 'Descer até o chão', ok: true };
    case 'cave': if (app.shipView?.surface?.layout) return { ...base, name: 'Boca da caverna', sub: 'Descer pela corda · depósitos ricos lá embaixo', ok: true }; return { ...base, sub: 'Descer pelo cabo · algo brilha lá embaixo', ok: true };
    case 'portal': return { ...base, sub: 'Atravessar o portal', ok: true };
    case 'liftoff': return { ...base, sub: 'Decolar de volta para a Aurora', ok: true };
    case 'ore':
    case 'oreRich':
      if (app.shipView?.oreMined(n)) return { ...base, name: 'Depósito esgotado', sub: 'Já extraído', ok: false };
      return { ...base, sub: id === 'oreRich' ? 'Extrair minério · rende quase o dobro' : 'Extrair minério', ok: true };
    case 'ruin':
      if (app.shipView?.ruinExplored) return { ...base, name: 'Ruínas exploradas', sub: 'Nada mais a encontrar', ok: false };
      return { ...base, sub: 'Estudar o monólito', ok: true };
    case 'repair':
      if (s.hull >= 100) return { ...base, name: 'Casco íntegro', sub: 'Nenhum dano para reparar', ok: false };
      return { ...base, sub: `Soldar placa · +20% casco · 5 materiais${s.materials < 5 ? ' (sem materiais)' : ''}`, ok: s.materials >= 5 };
    default: return { ...base, sub: '', ok: true };
  }
}

export function shipSyncData(app: App): ShipSync {
  const g = app.game;
  const s = g.state;
  const ready = new Set<StationId>();
  for (const u of UPGRADES) if (upgradeState(app, u.id).affordable) ready.add(UPGRADE_STATION[u.id]);
  if (s.unread.length) ready.add('comms');
  if (s.hull < 100 && s.materials >= 5) ready.add('repair');
  return {
    levels: s.upgrades,
    maxLevels: Object.fromEntries(UPGRADES.map((u) => [u.id, u.costs.length])),
    ready,
    hullDamaged: s.hull < 100 || s.faults.includes('casco'),
    starColor: g.currentStar ? STAR_INFO[g.currentStar.cls].color : null,
    blackHole: g.currentStar?.cls === 'X',
    robotName: g.robotName,
    robotSkin: g.robotIsOrange ? 'laranja' : 'padrao',
    nokio: !!s.nokio,
    faults: s.faults.map((f) => ({ station: FAULTS[f].station as StationId, text: `${FAULTS[f].name} · ${FAULTS[f].where}` })),
    systemKey: g.currentStar ? String(g.currentStar.id) : '',
    planets: (g.currentSystem?.planets ?? []).map((p) => {
      const k = planetLook(p);
      return { kind: p.kind, seed: p.seed, c1: k.c1, c2: k.c2, size: p.size, gas: p.gas, rings: p.rings };
    }),
    anomalyColor: g.currentSystem?.anomaly ? ANOMALY_INFO[g.currentSystem.anomaly.kind].color : null,
  };
}

export function useStation(app: App, id: StationId, n = 0): void {
  const g = app.game;
  const s = g.state;
  const ship = app.shipView!;
  const st = STATIONS[id];
  audio.click();
  const fault = faultAt(app, id);
  if (fault) return faultModal(app, fault);
  if (id === 'locker') return lockerModal(app);
  if (st.upgrade) return upgradeModal(app, st.upgrade);
  switch (id) {
    case 'nav':
      if (g.lightspeedUnlocked) return navSecretModal(app);
      app.openNavigation();
      return;
    case 'sensor':
      app.setTab('sistema');
      return;
    case 'comms':
      app.showModal({
        title: 'Comunicações',
        icon: '⌁',
        body: h('div', null,
          h('p', null, s.unread.length ? `Há ${s.unread.length} transmissão(ões) da Terra não lida(s).` : 'Nenhuma transmissão nova da Terra.'),
          h('p', { class: 'small muted' }, `Assinatura atual: ${Math.round(s.visibility)} (${g.visibilityLabel()}). O silêncio de rádio desliga quase tudo por um ano para a galáxia esquecer de você.`),
        ),
        choices: true,
        buttons: [
          { label: 'Ler transmissões', sub: 'Abrir o arquivo de mensagens', primary: true, onClick: () => app.setTab('transmissoes') },
          { label: 'Silêncio de rádio', sub: '1 ano · assinatura −20', disabled: s.visibility < 1, onClick: () => app.act(() => g.goDark()) },
          { label: 'Voltar' },
        ],
      });
      return;
    case 'terminal':
      openStatusTerminal(app);
      return;
    case 'airlock':
      if (!ship.suit) {
        audio.alert();
        app.toast('Sem traje você não sobrevive ao vácuo. Vista o traje no armário da eclusa.', 'bad');
        return;
      }
      audio.scan();
      app.toast('Despressurizando a eclusa…', 'info');
      void ship.travel('out');
      return;
    case 'hatch':
      audio.scan();
      app.toast('Repressurizando a eclusa…', 'info');
      void ship.travel('in');
      return;
    case 'lander':
      return landerModal(app);
    case 'liftoff': {
      const left = ship.oresLeft;
      const cave = ship.caveUnexplored;
      const go = () => {
        audio.scan();
        app.landedPlanet = null;
        app.toast('Decolando… o módulo atraca na eclusa da Aurora.', 'info');
        void ship.travel('in');
      };
      if (left > 0 || cave) {
        app.showModal({
          title: 'Decolar agora?',
          icon: '▲',
          body: `${left > 0 ? `Ainda há ${left} depósito(s) de minério nesta área.` : ''}${cave ? ' Você ainda não entrou na caverna.' : ''} Ao decolar, este pouso conta como usado.`,
          buttons: [{ label: 'Ficar' }, { label: 'Decolar', primary: true, onClick: go }],
        });
      } else go();
      return;
    }
    case 'ore':
    case 'oreRich': {
      if (ship.oreMined(n)) return app.toast('Este depósito já foi extraído.', 'info');
      const idx = app.landedPlanet;
      if (idx === null) return;
      void ship.doWork(2.4, 'Extraindo minério…').then(() => {
        app.act(() => g.mineDeposit(idx, id === 'oreRich'), 'success');
        ship.markOre(n);
        if (ship.oresLeft === 0) app.toast(ship.caveUnexplored ? 'Nada mais na superfície. Os depósitos ricos estão dentro da caverna.' : ship.surface?.layout === 'gruta' ? 'Andar esgotado. Suba pela corda ou procure outra descida.' : 'Área esgotada. Volte ao módulo de pouso para decolar.', 'info');
      });
      return;
    }
    case 'crate':
    case 'crateRich': {
      if (ship.oreMined(n)) return app.toast('Este contêiner já está vazio.', 'info');
      void ship.doWork(1.8, id === 'crateRich' ? 'Abrindo o cofre…' : 'Forçando a trava…').then(() => {
        app.act(() => g.lootCrate(id === 'crateRich'), 'success');
        ship.markOre(n);
        if (ship.oresLeft === 0) app.toast('Nada mais para levar. Volte ao módulo para desacoplar.', 'info');
      });
      return;
    }
    case 'logterm': {
      const farol = g.currentSystem?.station?.kind === 'farol';
      void ship.doWork(3, farol ? 'Decifrando o núcleo…' : 'Recuperando os registros…').then(() => {
        const r = g.stationLog();
        if (!r.ok) return app.toast(r.msg, 'info');
        audio.success();
        app.showModal({
          title: farol ? 'Núcleo do farol' : 'Registros da estação',
          icon: farol ? '✧' : '≡',
          tone: 'good',
          body: h('div', null,
            h('p', null, r.text),
            h('div', { class: 'chips' }, h('span', { class: 'chip' }, `+${r.liga} ◆ liga alienígena`), h('span', { class: 'chip' }, 'Pista no mapa')),
          ),
          buttons: [{ label: 'Ver no mapa', onClick: () => app.setTab('mapa') }, { label: 'Continuar', primary: true }],
        });
      });
      return;
    }
    case 'trader':
      return traderModal(app);
    case 'caveExit':
      audio.scan();
      void ship.exitCave();
      return;
    case 'vine':
      void ship.climb();
      return;
    case 'cave':
      if (ship.surface?.layout) {
        audio.scan();
        void ship.enterCave(caveBelow(ship.surface));
        return;
      }
      app.showModal({
        title: 'Fenda na rocha',
        icon: '◠',
        body: h('div', null,
          h('p', null, 'Uma rachadura funda no enxofre. O ar sobe quente lá de baixo, e o visor do Type-Nokio pisca: a mesma assinatura da essência de buraco negro, vinda de muito abaixo.'),
          h('p', { class: 'tiny muted' }, 'O módulo de pouso desce pelo poço com você. Dá para decolar de lá mesmo.'),
        ),
        buttons: [
          { label: 'Ficar aqui' },
          {
            label: 'Descer', primary: true,
            onClick: () => {
              audio.scan();
              void ship.doWork(2, 'Descendo pelo poço…').then(() => {
                const cur = ship.surface!;
                void ship.land({ ...cur, name: 'Caverna sob Io', secret: 'cave', challenge: 'none', challengeName: '', aliens: 0, ruins: false, deposits: 2, dark: 0.7, thermal: 0, sky: null, parentPlanet: undefined }).then(() => {
                  app.toast('Lá no fundo do túnel, uma luz violeta pulsa.', 'info');
                });
              });
            },
          },
        ],
      });
      return;
    case 'portal':
      app.showModal({
        title: 'Portal da Entidade',
        icon: '◎',
        tone: 'alien',
        body: h('div', null,
          h('p', null, 'Um anel de pedra negra da altura de três pessoas, coberto de runas que acendem quando você se aproxima. No centro, a luz gira devagar, como água num ralo.'),
          h('p', null, 'Não foi feito por humanos, nem por ninguém que você conheça. Uma presença enorme e paciente parece esperar do outro lado. A essência nas costuras do seu traje vibra na mesma frequência.'),
          h('p', { class: 'small muted' }, 'Se atravessar, não há volta: a missão termina aqui.'),
        ),
        buttons: [
          { label: 'Ainda não' },
          { label: 'Atravessar o portal', primary: true, onClick: () => { audio.jump(1.6); app.act(() => g.enterPortal(), 'success'); } },
        ],
      });
      return;
    case 'ruin': {
      if (ship.ruinExplored) return app.toast('Você já estudou estas ruínas.', 'info');
      const idx = app.landedPlanet;
      if (idx === null) return;
      void ship.doWork(3.6, 'Estudando as ruínas…').then(() => {
        const r = g.exploreRuins(idx);
        ship.markRuin();
        if (!r.ok) return app.toast(r.msg, 'bad');
        audio.success();
        app.showModal({
          title: 'Ruínas alienígenas',
          icon: '⟁',
          tone: 'good',
          body: h('div', null,
            h('p', null, r.text),
            h('div', { class: 'chips' },
              h('span', { class: 'chip' }, `+${r.liga} ◆ liga alienígena`),
              h('span', { class: 'chip' }, 'Pista da Nova Terra no mapa'),
            ),
            h('p', { class: 'tiny muted' }, 'A liga alienígena é rara e é exigida pelos upgrades mais avançados.'),
          ),
          buttons: [{ label: 'Continuar', primary: true }],
        });
      });
      return;
    }
    case 'repair':
      if (s.hull >= 100) return app.toast('O casco está íntegro.', 'info');
      if (s.materials < 5) {
        audio.alert();
        return app.toast('Reparar exige 5 materiais.', 'bad');
      }
      void ship.doWork(2.4, 'Soldando placas do casco…').then(() => app.act(() => g.repair(), 'success'));
      return;
  }
}

/** Dar nome ao robô (aparece flutuando sobre ele na nave). */
export function nameRobotModal(app: App, then?: () => void): void {
  const g = app.game;
  const input = h('input', { class: 'name-input', 'data-focus': '1', maxlength: '18', placeholder: 'Ex.: Faísca, Bip, Tico…', value: g.state.robotName ?? '' }) as HTMLInputElement;
  const save = () => {
    const r = g.renameRobot(input.value);
    if (!r.ok) {
      app.toast(r.msg, 'bad');
      setTimeout(() => nameRobotModal(app, then), 60);
      return;
    }
    audio.blip();
    app.toast(g.robotIsOrange ? `● ${g.robotName} pinta a carcaça de laranja e branco e solta bipes rabugentos.` : r.msg, 'good');
    checkSecret(app);
    if (then) setTimeout(then, 60);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); // senão o mesmo Enter aciona o botão da janela seguinte
      (input.closest('.modal')?.querySelector('button.primary') as HTMLButtonElement | null)?.click();
    }
    e.stopPropagation();
  });
  app.showModal({
    title: 'Nome do robô',
    icon: '⚙︎',
    body: h('div', null, h('p', null, 'Seu robô minerador está pronto e já está passeando pela nave. Como ele vai se chamar?'), input),
    buttons: [{ label: 'Pronto', primary: true, onClick: save }],
  });
  setTimeout(() => input.focus(), 80);
}

/** O segredo: robô de nome secreto + todos os módulos no máximo. */
export function checkSecret(app: App): void {
  const g = app.game;
  if (g.suitMaxed && !g.state.nokioHint) {
    g.state.nokioHint = true;
    g.addLog('Com o traje no máximo, a bancada exibiu um esquema que não estava no manual: Traje Type-Nokio.', 'msg');
    g.changed();
    audio.success();
    app.showModal({
      title: 'Um esquema na bancada',
      icon: '✺',
      tone: 'alien',
      body: h('div', null,
        h('p', null, 'Quando o traje chega ao nível máximo, o visor pisca e a bancada de construção acende sozinha. Na tela, um esquema que ninguém da Aurora desenhou: ', h('b', null, 'Traje Type-Nokio'), '.'),
        h('p', null, 'A peça central é um frasco de ', h('b', null, 'essência de buraco negro'), '. Dizem que só um traje como o seu aguenta sair tão perto de um horizonte de eventos para coletá-la.'),
        h('p', { class: 'small muted' }, 'Anotado na margem, em letra miúda: "Io. Debaixo do enxofre."'),
      ),
      buttons: [{ label: 'Curioso…', primary: true }],
    });
    return;
  }
  if (!g.lightspeedUnlocked || g.state.lightspeedHint) return;
  g.state.lightspeedHint = true;
  g.addLog(`${g.robotName} se conectou ao console de navegação sozinho e deixou lá um projeto que ninguém pediu.`, 'msg');
  g.changed();
  audio.success();
  app.showModal({
    title: 'Bipes no console',
    icon: '✦',
    tone: 'good',
    body: h('div', null,
      h('p', null, `Com a nave inteira no nível máximo, ${g.robotName} fica estranhamente animado, solta uma sequência de bipes rabugentos e pluga o braço no console de navegação.`),
      h('p', null, 'Quando você chega lá, há um projeto novo na tela: ', h('b', null, 'Jump to Lightspeed'), '.'),
    ),
    buttons: [{ label: 'Interessante…', primary: true }],
  });
}

/** Projeto secreto da bancada: o traje que abre o caminho até o portal de Io. */
function nokioModal(app: App): void {
  const g = app.game;
  const s = g.state;
  const c = g.nokioCost;
  const ess = s.essence ?? 0;
  const can = ess >= c.essence && s.materials >= c.materials && g.hasRes(c.res);
  app.showModal({
    title: 'Traje Type-Nokio',
    icon: '✺',
    tone: 'alien',
    body: h('div', null,
      h('p', null, 'Um traje desenhado em torno de um frasco de essência de buraco negro. O esquema não diz para que serve, só que ele "abre a porta".'),
      h('div', { class: 'kv' },
        h('span', null, 'Essência de buraco negro'), h('b', { style: `color:${ess >= c.essence ? 'var(--good)' : 'var(--bad)'}` }, `${ess}/${c.essence} ✺`),
        h('span', null, 'Materiais e recursos'), h('b', { style: `color:${s.materials >= c.materials && g.hasRes(c.res) ? 'var(--good)' : 'var(--bad)'}` }, resText(c.res, c.materials)),
      ),
      ess < c.essence && h('p', { class: 'tiny muted' }, 'Vá até um buraco negro no mapa galáctico. Com o traje no máximo, a aba Sistema oferece a coleta da essência.'),
      h('p', { class: 'tiny muted' }, 'Não é um módulo da nave: não conta para a nave completa.'),
    ),
    buttons: [
      { label: 'Voltar' },
      {
        label: 'Montar o Type-Nokio', primary: true, disabled: !can,
        onClick: () => {
          audio.scan();
          void app.shipView!.doWork(4, 'Costurando a essência no traje…').then(() => app.act(() => g.buildNokio(), 'success'));
        },
      },
    ],
  });
}

/** Console de navegação com o projeto secreto liberado. */
function navSecretModal(app: App): void {
  const g = app.game;
  const s = g.state;
  const c = g.lightspeedCost;
  const can = s.materials >= c.materials && g.hasRes(c.res);
  app.showModal({
    title: 'Console de navegação',
    icon: '⌖',
    body: h('div', null,
      s.lightspeed
        ? h('p', null, 'O motor Jump to Lightspeed está instalado. No mapa, escolha um ponto ', h('b', null, 'totalmente vazio, fora da galáxia'), ' (mas ainda dentro do mapa) e use o botão ϟ.')
        : h('p', null, `Um projeto que não estava no manual da Aurora, deixado por ${g.robotName}: um motor que dispensa o buraco de minhoca e salta direto para a velocidade da luz. Ninguém sabe para onde ele leva.`),
      !s.lightspeed && h('div', { class: 'kv' }, h('span', null, 'Custo'), h('b', { style: `color:${can ? 'var(--good)' : 'var(--bad)'}` }, resText(c.res, c.materials))),
    ),
    choices: true,
    buttons: [
      { label: 'Definir coordenadas', sub: 'Abrir o mapa de navegação', primary: true, onClick: () => app.openNavigation() },
      !s.lightspeed
        ? {
          label: 'Construir Jump to Lightspeed', sub: can ? `${resText(c.res, c.materials)} · semanas de trabalho` : 'Recursos insuficientes', disabled: !can,
          onClick: () => {
            audio.scan();
            void app.shipView!.doWork(4.5, 'Montando o motor Jump to Lightspeed…').then(() => app.act(() => g.buildLightspeed(), 'success'));
          },
        }
        : null,
      { label: 'Voltar' },
    ].filter(Boolean) as Parameters<App['showModal']>[0]['buttons'],
  });
}

function toggleSuit(app: App): void {
  const ship = app.shipView!;
  const on = !ship.suit;
  void ship.doWork(1.6, on ? 'Vestindo o traje EVA…' : 'Guardando o traje…').then(() => {
    ship.setSuit(on);
    audio.blip();
    app.toast(on ? 'Traje EVA vestido. A eclusa está liberada.' : 'Traje guardado no armário.', 'good');
  });
}

/** Armário: vestir/guardar o traje ou melhorar o isolamento térmico. */
function lockerModal(app: App): void {
  const g = app.game;
  const ship = app.shipView!;
  const u = upgradeState(app, 'traje');
  const [lo, hi] = g.suitRange;
  app.showModal({
    title: 'Armário de trajes',
    icon: '☊',
    body: h('div', { class: 'up-modal' },
      h('div', { class: 'pips big' }, Array.from({ length: u.max }, (_, i) => h('span', { class: i < u.lvl ? 'on' : '' }))),
      h('div', { class: 'kv' },
        h('span', null, 'Traje atual'), h('b', null, `${lo} °C a ${hi} °C`),
        !u.maxed && [h('span', null, 'Próximo nível'), h('b', null, u.def.levels[u.lvl + 1].replace('Aguenta de ', ''))],
        !u.maxed && [h('span', null, 'Custo'), h('b', { style: `color:${u.affordable ? 'var(--good)' : 'var(--bad)'}` }, u.costText)],
        h('span', null, 'Disposição'), h('b', null, `${Math.floor(g.state.stamina)} / ${STAMINA_MAX}`),
      ),
      h('p', { class: 'tiny muted' }, 'Planetas distantes da estrela são gelados e escuros; os próximos são fornos. Fora da faixa do traje o módulo nem desce. Perto do limite o traje desgasta aos poucos na superfície (recarrega perto do módulo).'),
    ),
    choices: true,
    buttons: [
      { label: ship.suit ? 'Guardar o traje' : 'Vestir o traje', sub: ship.suit ? 'Voltar a andar sem traje' : 'Libera a eclusa e o módulo de pouso', primary: true, onClick: () => toggleSuit(app) },
      u.maxed
        ? { label: 'Traje no nível máximo', sub: u.def.levels[u.lvl], disabled: true }
        : {
          label: `Melhorar traje para nível ${u.lvl + 1}`,
          sub: u.affordable ? `${u.costText} · alguns dias de trabalho` : `Faltam ${u.missing}`,
          disabled: !u.affordable,
          onClick: () => {
            audio.scan();
            void ship.doWork(3, 'Reforçando o isolamento do traje…').then(() => { app.act(() => g.buyUpgrade('traje'), 'success'); checkSecret(app); });
          },
        },
      (() => {
        const d = upgradeState(app, 'mergulho');
        return { label: d.lvl ? `Módulo de mergulho · nível ${d.lvl}` : 'Módulo de mergulho', sub: d.maxed ? d.def.levels[d.lvl] : `${d.def.levels[d.lvl + 1]} · ${d.costText}`, onClick: () => { setTimeout(() => upgradeModal(app, 'mergulho'), 60); } };
      })(),
      { label: 'Voltar' },
    ],
  });
}

function faultModal(app: App, id: FaultId): void {
  const g = app.game;
  const s = g.state;
  const f = FAULTS[id];
  const ship = app.shipView!;
  const canFix = s.materials >= f.fix.materials && g.hasRes(f.fix.res);
  const hasRes = Object.keys(f.fix.res).length > 0;
  const fix = (improvise: boolean) => {
    audio.scan();
    void ship.doWork(improvise ? 3.6 : 2.8, improvise ? 'Improvisando o conserto…' : 'Consertando…').then(() => app.act(() => g.fixFault(id, improvise), 'success'));
  };
  app.showModal({
    title: f.name,
    icon: '⚠︎',
    tone: 'bad',
    body: h('div', null,
      h('p', null, h('b', null, 'Efeito enquanto não for consertado: '), f.effect),
      h('p', { class: 'small muted' }, hasRes
        ? 'O conserto certo usa recursos especiais. Sem eles dá para improvisar, mas gasta bem mais material.'
        : 'Solde a rachadura antes que ela aumente.'),
    ),
    choices: true,
    buttons: [
      {
        label: 'Consertar', primary: true,
        sub: `${resText(f.fix.res, f.fix.materials)}${canFix ? '' : ' · faltam recursos'}`,
        disabled: !canFix,
        onClick: () => fix(false),
      },
      hasRes
        ? { label: 'Improvisar (gambiarra)', sub: `${f.improv} materiais${s.materials < f.improv ? ' · materiais insuficientes' : ''}`, disabled: s.materials < f.improv, onClick: () => fix(true) }
        : null,
      { label: 'Agora não' },
    ].filter(Boolean) as Parameters<App['showModal']>[0]['buttons'],
  });
}

function upgradeModal(app: App, id: UpgradeId): void {
  const g = app.game;
  const s = g.state;
  const u = upgradeState(app, id);
  const ship = app.shipView!;
  const extra: HTMLElement[] = [];
  // O reator também permite a sobrecarga de emergência.
  if (id === 'tanque' && s.energy < 15) {
    extra.push(h('div', { class: 'card warn-card' },
      h('b', null, '⚠︎ Energia crítica'),
      h('p', { class: 'small' }, 'Você pode sobrecarregar o núcleo convertendo parte do casco em energia.'),
    ));
  }
  app.showModal({
    title: u.def.name,
    icon: u.def.icon,
    body: h('div', { class: 'up-modal' },
      h('p', null, u.def.desc),
      h('div', { class: 'pips big' }, Array.from({ length: u.max }, (_, i) => h('span', { class: i < u.lvl ? 'on' : '' }))),
      h('div', { class: 'kv' },
        h('span', null, 'Atual'), h('b', null, u.def.levels[u.lvl]),
        !u.maxed && [h('span', null, 'Próximo nível'), h('b', null, u.def.levels[u.lvl + 1])],
        !u.maxed && [h('span', null, 'Custo'), h('b', { style: `color:${u.affordable ? 'var(--good)' : 'var(--bad)'}` }, u.costText)],
        !u.maxed && !u.affordable && [h('span', null, 'Faltam'), h('b', { style: 'color:var(--bad)' }, u.missing)],
      ),
      id === 'blindagem' && h('p', { class: 'tiny muted' }, 'As placas são soldadas direto no casco, do lado de fora. Cada nível acrescenta camadas visíveis.'),
      id === 'robo' && h('p', { class: 'tiny muted' },
        u.lvl === 0
          ? 'Depois de construído, você escolhe aqui (ou no card do planeta, no mapa) onde ele desce para minerar. No começo é só um planeta por sistema: melhore-o para cobrir mais, ou ligue o modo automático.'
          : g.robotSlots() <= 0
            ? `${g.robotName} já minerou o máximo de planetas neste sistema. No próximo salto ele pode ir de novo.`
            : g.robotTargets().length
              ? `Neste sistema ${g.robotName} ainda pode minerar ${g.robotSlots()} planeta(s), um de cada vez. Escolha abaixo. Ele não gasta os seus pousos.`
              : 'Nenhum planeta rochoso com depósitos ao alcance neste sistema.'),
      extra,
    ),
    choices: true,
    buttons: [
      u.maxed
        ? { label: 'Nível máximo', sub: 'Nada mais para instalar aqui', disabled: true }
        : {
          label: id === 'robo' ? (u.lvl === 0 ? 'Construir robô minerador' : `Melhorar robô para nível ${u.lvl + 1}`) : `Instalar nível ${u.lvl + 1}`,
          sub: u.affordable ? `${u.costText} · alguns dias de trabalho` : `Faltam ${u.missing}`,
          primary: true,
          disabled: !u.affordable,
          onClick: () => {
            audio.scan();
            const label = id === 'robo' ? (u.lvl === 0 ? 'Montando o robô minerador…' : 'Melhorando o robô…') : `Instalando ${u.def.name}…`;
            void ship.doWork(id === 'blindagem' || id === 'robo' ? 3.4 : 2.6, label).then(() => {
              const first = id === 'robo' && u.lvl === 0;
              app.act(() => g.buyUpgrade(id), 'success');
              // recém-construído: ganha um nome e já pode trabalhar no sistema atual
              if (first) setTimeout(() => nameRobotModal(app, () => upgradeModal(app, 'robo')), 60);
              else if (id === 'robo' && g.robotSlots() > 0 && g.robotTargets().length) setTimeout(() => upgradeModal(app, 'robo'), 60);
              checkSecret(app);
            });
          },
        },
      ...(id === 'robo' && u.lvl > 0 && g.robotSlots() > 0
        ? g.robotTargets().map((p) => ({
          label: `⚙︎ Enviar para ${p.name}`,
          sub: `${KIND_INFO[p.kind].label} · ~${p.kind === 'lava' || p.kind === 'arido' ? '12–18' : '9–15'} materiais · não gasta seus pousos${p.dilation ? ` · ⧗ custa ~${String(Math.round(p.dilation * 8) / 10).replace('.', ',')} anos na Terra` : ''}`,
          onClick: () => {
            app.runRobot(false, [p.index]);
            // ainda sobra viagem? reabre a bancada para escolher o próximo
            if (g.robotSlots() > 0 && g.robotTargets().length) setTimeout(() => upgradeModal(app, 'robo'), 60);
          },
        }))
        : []),
      id === 'robo' && g.suitMaxed
        ? s.nokio
          ? { label: '✺ Traje Type-Nokio', sub: 'Montado · a essência pulsa nas costuras', disabled: true }
          : { label: '✺ Projeto: Traje Type-Nokio', sub: 'Esquema desconhecido · precisa de essência de buraco negro', onClick: () => setTimeout(() => nokioModal(app), 60) }
        : null,
      id === 'robo' && u.lvl > 0
        ? { label: `Renomear ${g.robotName}`, sub: 'Dar outro nome ao robô', onClick: () => setTimeout(() => nameRobotModal(app, () => upgradeModal(app, 'robo')), 60) }
        : null,
      id === 'robo' && u.lvl > 0
        ? {
          label: s.robotAuto ? 'Modo automático: LIGADO' : 'Modo automático: DESLIGADO',
          sub: s.robotAuto ? 'Ele desce sozinho nos melhores planetas ao chegar · toque para escolher você' : 'Você escolhe os planetas · toque para ele descer sozinho ao chegar',
          onClick: () => {
            s.robotAuto = !s.robotAuto;
            g.changed();
            audio.click();
            app.toast(s.robotAuto ? '⚙︎ Robô em modo automático.' : '⚙︎ Robô aguardando suas ordens.', 'info');
            setTimeout(() => upgradeModal(app, 'robo'), 60);
          },
        }
        : null,
      id === 'crio'
        ? { label: 'Dormir na criocâmara', sub: `6 meses na Terra · +50 disposição (agora ${Math.floor(s.stamina)}/${STAMINA_MAX})`, disabled: s.stamina >= STAMINA_MAX, onClick: () => app.act(() => g.rest()) }
        : null,
      id === 'tanque' && s.energy < 15
        ? { label: 'Sobrecarga do núcleo', sub: '+15 energia · −20% casco', danger: true, disabled: s.hull <= 20, onClick: () => app.act(() => g.emergencyEnergy()) }
        : null,
      { label: 'Voltar' },
    ].filter(Boolean) as Parameters<App['showModal']>[0]['buttons'],
  });
}

/** Abre o terminal de status: funciona de qualquer lugar (botão no HUD ou estação). */
export function openStatusTerminal(app: App): void {
  app.showModal({
    title: 'Terminal de status',
    icon: '▤',
    wide: true,
    body: statusBody(app),
    buttons: [
      { label: 'Diário de bordo', onClick: () => app.setTab('diario') },
      { label: 'Fechar', primary: true },
    ],
  });
}

function statusBody(app: App): HTMLElement {
  const g = app.game;
  const s = g.state;
  const statBox = (label: string, value: string, sub?: string) =>
    h('div', { class: 'ship-stat' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'big-num' }, value), sub && h('div', { class: 'tiny muted' }, sub));
  return h('div', null,
    h('div', { class: 'ship-grid' },
      statBox('Energia exótica', `${Math.floor(s.energy)} / ${g.energyMax}`, 'Combustível dos saltos'),
      statBox('Materiais', `${s.materials}`, 'Sondas, reparos e upgrades'),
      ...RES_IDS.map((r) => statBox(`${RES_INFO[r].icon} ${RES_INFO[r].name}`, `${s.res[r]}`, RES_INFO[r].desc)),
      statBox('Casco', `${Math.round(s.hull)}%`, 'Repare do lado de fora'),
      statBox('Idade', `${fmt(s.age, 1)}`, 'Limite biológico: ~88'),
      statBox('Disposição', `${Math.floor(s.stamina)} / ${STAMINA_MAX}`, 'Recupera ao saltar'),
      statBox('Traje EVA', `${g.suitRange[0]} a ${g.suitRange[1]} °C`, 'Melhore no armário'),
      statBox('Desvio de salto', `${fmt(g.imprecision * 100, 1)}%`, 'da distância'),
      statBox('Envelhecimento', `${Math.round(g.shipFactor * 100)}%`, 'do tempo terrestre'),
      statBox('Assinatura', `${Math.round(s.visibility)}`, g.visibilityLabel()),
    ),
    s.faults.length > 0 && h('div', { class: 'card danger-card', style: 'margin-top:12px' },
      h('b', null, '⚠︎ Avarias ativas'),
      s.faults.map((f) => h('p', { class: 'small' }, `${FAULTS[f].icon} ${FAULTS[f].name} (${FAULTS[f].where}): ${FAULTS[f].effect}`)),
    ),
    h('h4', { style: 'margin-top:16px' }, 'Sistemas instalados'),
    h('div', { class: 'sys-list' },
      UPGRADES.map((u) => {
        const lvl = s.upgrades[u.id];
        const max = u.costs.length;
        return h('div', { class: 'sys-row' },
          h('span', { class: 'up-icon sm' }, u.icon),
          h('div', null, h('b', null, u.name), h('div', { class: 'tiny muted' }, `${u.levels[lvl]} · ${STATIONS[UPGRADE_STATION[u.id]].where}`)),
          h('div', { class: 'pips' }, Array.from({ length: max }, (_, i) => h('span', { class: i < lvl ? 'on' : '' }))),
        );
      }),
    ),
    h('h4', { style: 'margin-top:16px' }, 'Missão'),
    h('div', { class: 'kv' },
      h('span', null, 'Saltos'), h('b', null, String(s.stats.jumps)),
      h('span', null, 'Distância dobrada'), h('b', null, fmtLy(s.stats.distance)),
      h('span', null, 'Sistemas visitados'), h('b', null, String(Object.keys(s.visited).length)),
      h('span', null, 'Scans / sondas'), h('b', null, `${s.stats.scans} / ${s.stats.probes}`),
      h('span', null, 'Encontros alienígenas'), h('b', null, String(s.stats.encounters)),
      h('span', null, 'Seed da galáxia'), h('b', null, s.seedText),
    ),
  );
}

// ===================== Pouso planetário =====================

function landable(app: App): { p: Planet; ok: boolean; why: string }[] {
  const g = app.game;
  const sys = g.currentSystem;
  if (!sys) return [];
  return [...sys.planets.filter((p) => !p.gas && p.special !== 'terra'), ...(sys.moons ?? [])].map((p) => {
    const left = g.usesLeft(`m${p.index}`, landingsFor(p.index));
    if (!g.canMine(p)) return { p, ok: false, why: 'Condições extremas: o módulo não aguenta' };
    if (left <= 0) return { p, ok: false, why: 'Depósitos acessíveis esgotados' };
    const suit = g.suitCheck(p);
    if (!suit.ok) return { p, ok: false, why: `℃ ${suit.why}` };
    const io = g.ioGate(p);
    if (!io.ok) return { p, ok: false, why: `☢︎ ${io.why}` };
    const tired = g.landStamina(p);
    if (g.state.stamina < tired) return { p, ok: false, why: `Exausto: precisa de ${tired} de disposição (tem ${Math.floor(g.state.stamina)}). Salte para descansar.` };
    if (g.state.energy < LANDING_COST) return { p, ok: false, why: `Energia insuficiente (${LANDING_COST})` };
    return { p, ok: true, why: `${left}/${landingsFor(p.index)} pouso(s) · −${tired} disposição · ${Math.round(p.tempC)} °C${g.planetDark(p) > 0.5 ? ' · ● escuro' : ''}` };
  });
}

function surfaceInfo(app: App, p: Planet): SurfaceInfo {
  const k = planetLook(p);
  const moon = p.index >= MOON_BASE ? (p as Moon) : null;
  const parent = moon ? app.game.currentSystem?.planets[moon.parent] : undefined;
  const thin = p.atm === 'nenhuma' || p.atm === 'tenue' || p.pressure < 0.05;
  const SKY: Partial<Record<Planet['atm'], string>> = { n2o2: '#7fb0e8', co2: '#d9a070', toxica: '#c9c45a', metano: '#d99a50' };
  const used = app.game.currentVisit?.used[`m${p.index}`] ?? 0;
  const t = pickTerrain(app, p, used);
  return {
    name: p.name,
    seed: p.seed + used * 977,
    ground: k.c1,
    ground2: k.c2,
    sky: thin ? null : SKY[p.atm] ?? '#8a90a8',
    gravity: p.gravity,
    hot: p.kind === 'lava',
    deposits: t.layout === 'caverna' ? 1 : moon ? Math.max(2, DEPOSITS - 1) : DEPOSITS,
    ...t,
    dive: app.game.state.upgrades.mergulho,
    aliens: CREATURE_LAYOUTS.has(t.layout) ? (moon ? moonAliens(moon, used) : pickAliens(p, used)) : 0,
    species: moon ? (moon.trait === 'nevoa' ? 'medusa' : 'serpente') : alienSpecies(p),
    biome: moon ? MOON_BIOME[moon.trait] : pickBiome(p),
    parentPlanet: parent ? (() => { const pk = planetLook(parent); return { kind: parent.kind, seed: parent.seed, c1: pk.c1, c2: pk.c2, size: parent.size, gas: parent.gas, rings: parent.rings }; })() : undefined,
    ruins: app.game.hasRuins(p),
    dilation: p.dilation,
    tempC: p.tempC,
    thermal: app.game.isIo(p) ? 0 : app.game.suitStress(p),
    dark: app.game.planetDark(p),
    secret: app.game.isIo(p) && app.game.state.nokio ? 'io' : undefined,
  };
}

/** Formatos onde as criaturas sabem andar (só o chão, sem água nem copas). */
const CREATURE_LAYOUTS = new Set<Layout>(['aberto', 'canion', 'cratera']);

export const LAYOUT_INFO: Record<Exclude<Layout, 'aberto' | 'gruta'>, { label: string; hint: string }> = {
  caverna: { label: 'Sistema de cavernas', hint: 'Quase não há minério na superfície. Ache a boca da caverna e desça pela corda: os depósitos ricos (roxos) estão lá embaixo, às vezes em mais de um andar. O traje só recarrega junto da corda.' },
  oceano: { label: 'Oceano', hint: 'O módulo desceu numa ilha cercada de mar. Os depósitos ricos (roxos) estão no fundo: é preciso o Módulo de Mergulho (nível 1 para os recifes, nível 2 para o abismo). Submerso, o oxigênio acaba; as colunas de bolhas recarregam.' },
  copas: { label: 'Floresta gigante', hint: 'Os depósitos ricos (roxos) estão nas copas. Use os cipós presos aos troncos para escalar e atravesse pelos galhos de uma árvore à outra. Andando, você para na borda; correndo (Shift), você cai.' },
  canion: { label: 'Cânions', hint: 'Um labirinto de desfiladeiros. Os paredões não podem ser escalados: siga os corredores até as clareiras, onde ficam os depósitos ricos (roxos).' },
  cratera: { label: 'Cratera profunda', hint: 'Os depósitos ricos (roxos) estão no fundo de uma cratera em degraus. Cada terraço tem uma única rampa, sempre de um lado diferente.' },
  ilhas: { label: 'Arquipélago', hint: 'Ilhas de rocha ligadas por trilhas estreitas. Siga as pedras com cuidado: sair delas custa caro para o traje.' },
};

type Terrain = { layout: Layout; challenge: Challenge; challengeName: string; liquid?: Liquid };

/** O formato é uma característica fixa do planeta; o mapa em si muda a cada pouso. */
function pickTerrain(app: App, p: Planet, used: number): Terrain {
  const moon = p.index >= MOON_BASE ? (p as Moon) : null;
  const roll = (Math.imul(p.seed ^ 0x2545f491, 3266489917) >>> 0) / 4294967296;
  const odds: [Layout, number, Liquid?][] = app.game.isIo(p) ? [] : moon ? MOON_LAYOUTS[moon.trait] : PLANET_LAYOUTS[p.kind] ?? [];
  let acc = 0;
  for (const [layout, chance, liquid] of odds) {
    acc += chance;
    if (roll < acc) return { layout, challenge: 'none', challengeName: LAYOUT_INFO[layout as keyof typeof LAYOUT_INFO].label, liquid };
  }
  return { layout: 'aberto', ...(moon ? moonChallenge(moon, used) : pickChallenge(p, used)) };
}

const PLANET_LAYOUTS: Partial<Record<Planet['kind'], [Layout, number, Liquid?][]>> = {
  oceanico: [['oceano', 0.7], ['ilhas', 0.15, 'water']],
  terrestre: [['copas', 0.35], ['oceano', 0.12], ['caverna', 0.13], ['canion', 0.1]],
  toxico: [['copas', 0.25], ['ilhas', 0.18, 'acid'], ['caverna', 0.17]],
  lava: [['ilhas', 0.3, 'lava'], ['caverna', 0.2], ['cratera', 0.15]],
  gelado: [['caverna', 0.3], ['cratera', 0.15], ['canion', 0.15]],
  deserto: [['canion', 0.3], ['caverna', 0.2], ['cratera', 0.15]],
  arido: [['cratera', 0.25], ['canion', 0.2], ['caverna', 0.15], ['ilhas', 0.1]],
  estufa: [['canion', 0.3], ['caverna', 0.2]],
};

const MOON_LAYOUTS: Record<Moon['trait'], [Layout, number, Liquid?][]> = {
  oceano: [['oceano', 0.5]],
  criovulcanica: [['caverna', 0.35]],
  vulcanica: [['ilhas', 0.3, 'lava'], ['caverna', 0.2]],
  poeira: [['cratera', 0.4], ['caverna', 0.15]],
  travada: [['canion', 0.4]],
  cristalina: [['caverna', 0.5]],
  nevoa: [['ilhas', 0.35, 'water']],
};

/** Próximo andar da caverna: mais escuro, só depósitos ricos, às vezes com outro andar abaixo. */
function caveBelow(cur: SurfaceInfo): SurfaceInfo {
  const depth = (cur.depth ?? 0) + 1;
  return {
    ...cur, layout: 'gruta', depth, name: `${cur.name.replace(/ · andar.*$/, '')} · andar −${depth}`, seed: cur.seed + 7919,
    challengeName: 'Caverna', deposits: depth === 1 ? 2 : 1, deeper: depth === 1 && cur.seed % 5 < 3,
    ruins: false, parentPlanet: undefined, sky: null, dark: 0.75, thermal: 0, aliens: 0,
  };
}

/**
 * Vida hostil é bem rara: só alguns planetas têm, e mesmo neles
 * as criaturas nem sempre estão por perto do ponto de pouso.
 */
function pickAliens(p: Planet, used: number): number {
  const LIFE: Partial<Record<Planet['kind'], number>> = { terrestre: 0.4, oceanico: 0.34, toxico: 0.26, deserto: 0.15, gelado: 0.14, arido: 0.08, lava: 0.06 };
  const hasLife = ((Math.imul(p.seed, 2246822519) >>> 0) / 4294967296) < (LIFE[p.kind] ?? 0);
  if (!hasLife) return 0;
  const roll = ((Math.imul(p.seed + used * 131, 3266489917) >>> 0) / 4294967296);
  return roll < 0.55 ? (roll < 0.14 ? 2 : 1) : 0;
}

const MOON_BIOME: Record<Moon['trait'], Biome | undefined> = {
  criovulcanica: 'gelo', vulcanica: 'enxofre', oceano: 'gelo', poeira: undefined, travada: 'obsidiana', cristalina: 'cristais', nevoa: 'mesas',
};

/** Luas: o desafio vem do tipo de lua. */
function moonChallenge(m: Moon, used: number): { challenge: Challenge; challengeName: string; liquid?: Liquid } {
  const roll = (((m.seed + used * 977) * 2654435761) >>> 0) / 4294967296;
  const meteors = { challenge: 'meteors' as const, challengeName: 'Chuva de meteoros' };
  const none = { challenge: 'none' as const, challengeName: '' };
  const mountain = { challenge: 'mountain' as const, challengeName: 'Montanha' };
  switch (m.trait) {
    case 'criovulcanica': return roll < 0.7 ? { challenge: 'geysers', challengeName: 'Criovulcões', liquid: 'water' } : { challenge: 'ice', challengeName: 'Fendas no gelo' };
    case 'vulcanica': return roll < 0.5 ? { challenge: 'river', challengeName: 'Rio de lava', liquid: 'lava' } : roll < 0.85 ? { challenge: 'geysers', challengeName: 'Vulcões de enxofre', liquid: 'lava' } : meteors;
    case 'oceano': return roll < 0.7 ? { challenge: 'ice', challengeName: 'Fendas sobre o oceano' } : { challenge: 'geysers', challengeName: 'Plumas de água', liquid: 'water' };
    case 'poeira': return roll < 0.65 ? meteors : roll < 0.85 ? mountain : none;
    case 'travada': return roll < 0.5 ? mountain : roll < 0.8 ? meteors : none;
    case 'cristalina': return roll < 0.5 ? none : roll < 0.8 ? meteors : mountain;
    case 'nevoa': return roll < 0.55 ? { challenge: 'storm', challengeName: 'Tempestade de fuligem' } : roll < 0.85 ? { challenge: 'river', challengeName: 'Rio de metano', liquid: 'water' } : none;
  }
}

/** Raramente algo vive sob o gelo ou na névoa. */
function moonAliens(m: Moon, used: number): number {
  if (m.trait !== 'oceano' && m.trait !== 'nevoa') return 0;
  const life = ((Math.imul(m.seed, 2246822519) >>> 0) / 4294967296) < 0.3;
  if (!life) return 0;
  return ((Math.imul(m.seed + used * 131, 3266489917) >>> 0) / 4294967296) < 0.6 ? 1 : 0;
}

/** Superfície "falsa" de uma estação: corredores, contêineres e (às vezes) drones. */
function stationSurface(st: StationSite): SurfaceInfo {
  return {
    name: st.name, seed: st.seed, ground: '#5a6070', ground2: '#2a2e3a', sky: null,
    gravity: st.kind === 'posto' ? 1 : 0.75, hot: false, deposits: st.kind === 'posto' ? 2 : 4,
    challenge: 'none', challengeName: '',
    aliens: st.kind === 'abandonada' ? 1 + (st.seed % 2) : st.kind === 'farol' ? 2 : 0,
    species: st.kind === 'farol' ? 'sentinela' : 'drone', ruins: false,
    tempC: st.kind === 'abandonada' ? -40 : 20, thermal: st.kind === 'abandonada' ? 0.25 : 0,
    dark: st.kind === 'abandonada' ? 0.75 : st.kind === 'farol' ? 0.35 : 0, station: st.kind,
  };
}

function stationOk(app: App): { st: StationSite | null; ok: boolean; why: string } {
  const g = app.game;
  const st = g.currentSystem?.station ?? null;
  if (!st) return { st, ok: false, why: '' };
  if (g.usesLeft('st', 1) <= 0) return { st, ok: false, why: 'Já explorada nesta visita' };
  if (g.state.energy < LANDING_COST) return { st, ok: false, why: `Energia insuficiente (${LANDING_COST})` };
  if (g.state.stamina < 8) return { st, ok: false, why: 'Exausto: salte para descansar' };
  return { st, ok: true, why: `Acoplar · ${LANDING_COST} energia · −8 disposição` };
}

/** Cada tipo de mundo tem sua própria espécie nativa. */
function alienSpecies(p: Planet): AlienSpecies {
  switch (p.kind) {
    case 'terrestre':
    case 'oceanico': return 'serpente';
    case 'toxico': return 'medusa';
    case 'gelado': return 'golem';
    case 'lava': return 'salamandra';
    default: return 'aranha';
  }
}

/** Paisagem da superfície: flora e relevo de cada tipo de mundo (às vezes, uma floresta de cristais). */
function pickBiome(p: Planet): Biome {
  const roll = ((Math.imul(p.seed ^ 0x5bd1e995, 2654435761) >>> 0) / 4294967296);
  if (roll < 0.14 && !['oceanico', 'terrestre'].includes(p.kind)) return 'cristais';
  switch (p.kind) {
    case 'terrestre':
    case 'oceanico': return 'floresta';
    case 'toxico': return 'fungos';
    case 'gelado': return 'gelo';
    case 'lava': return 'obsidiana';
    case 'estufa': return 'enxofre';
    default: return 'mesas';
  }
}

/** Alguns planetas (não todos) têm um obstáculo entre você e os depósitos ricos. */
function pickChallenge(p: Planet, used: number): { challenge: Challenge; challengeName: string; liquid?: Liquid } {
  const roll = (((p.seed + used * 977) * 2654435761) >>> 0) / 4294967296;
  const river = (liquid: Liquid) => ({
    challenge: 'river' as const, liquid,
    challengeName: liquid === 'lava' ? 'Rio de lava' : liquid === 'acid' ? 'Rio ácido' : 'Rio gelado',
  });
  const mountain = { challenge: 'mountain' as const, challengeName: 'Montanha' };
  const ice = { challenge: 'ice' as const, challengeName: 'Fendas no gelo' };
  const geysers = (liquid: Liquid) => ({ challenge: 'geysers' as const, challengeName: 'Campo de gêiseres', liquid });
  const none = { challenge: 'none' as const, challengeName: '' };
  const meteors = { challenge: 'meteors' as const, challengeName: 'Chuva de meteoros' };
  const storm = { challenge: 'storm' as const, challengeName: 'Tempestade de poeira' };
  const spores = { challenge: 'spores' as const, challengeName: 'Campo de esporos' };
  // meteoros só chegam ao chão onde não há atmosfera para queimá-los
  const airless = p.atm === 'nenhuma' || p.atm === 'tenue' || p.pressure < 0.05;
  switch (p.kind) {
    case 'lava': return roll < 0.45 ? river('lava') : roll < 0.75 ? geysers('lava') : roll < 0.9 && airless ? meteors : none;
    case 'toxico': return roll < 0.4 ? river('acid') : roll < 0.6 ? geysers('water') : roll < 0.85 ? spores : none;
    case 'gelado': return roll < 0.5 ? ice : roll < 0.68 ? mountain : roll < 0.85 && airless ? meteors : none;
    case 'oceanico': return roll < 0.5 ? river('water') : roll < 0.7 ? spores : none;
    case 'deserto': return roll < 0.32 ? mountain : roll < 0.45 ? geysers('water') : roll < 0.8 ? (airless ? meteors : storm) : none;
    case 'arido': return roll < 0.35 ? mountain : roll < 0.5 ? geysers('water') : roll < 0.8 && airless ? meteors : none;
    case 'terrestre': return roll < 0.25 ? mountain : roll < 0.5 ? river('water') : roll < 0.75 ? spores : none;
    case 'estufa': return roll < 0.5 ? storm : roll < 0.75 ? mountain : none;
    default: return roll < 0.4 ? mountain : none;
  }
}

export const CHALLENGE_HINT: Record<Challenge, string> = {
  none: 'Terreno tranquilo. Ande até os cristais e extraia cada depósito.',
  river: 'Um rio corta a área e os depósitos ricos (roxos) estão do outro lado. Atravesse pelas pedras: o líquido desgasta o traje, e uma das travessias tem uma pedra faltando.',
  mountain: 'Os depósitos ricos (roxos) estão no alto de uma montanha. Os penhascos são altos demais: procure as rampas e suba contornando cada terraço.',
  ice: 'O chão é gelo puro e escorrega: você demora para frear. Fendas profundas cortam a área e os depósitos ricos (roxos) estão do outro lado das pontes estreitas.',
  geysers: 'Os depósitos ricos (roxos) estão no meio de um campo de gêiseres. Quando um gêiser borbulha, ele vai explodir: espere o jato acabar e passe no intervalo.',
  meteors: 'Os depósitos ricos (roxos) estão numa cratera sob uma chuva de meteoros. Um círculo vermelho marca onde cada pedra vai cair: saia dele antes do impacto.',
  storm: 'Os depósitos ricos (roxos) ficam longe do módulo, e tempestades de poeira varrem a área. Quando o céu escurecer, abrigue-se colado a uma rocha até o vento passar.',
  spores: 'Os depósitos ricos (roxos) estão no meio de um campo de esporos. Os casulos brilhantes incham quando você chega perto e estouram logo depois: passe longe deles ou corra.',
};

function landerModal(app: App): void {
  const g = app.game;
  const ship = app.shipView!;
  if (!ship.suit) {
    audio.alert();
    app.toast('Vista o traje EVA no armário antes de embarcar no módulo de pouso.', 'bad');
    return;
  }
  const list = landable(app);
  const sta = stationOk(app);
  if (!list.length && !sta.st) {
    app.toast(g.currentSystem ? 'Não há onde pousar neste sistema.' : 'Não há planetas aqui no vazio.', 'info');
    return;
  }
  const bodyLabel = (p: Planet) => (p.index >= MOON_BASE ? MOON_INFO[(p as Moon).trait].label : KIND_INFO[p.kind].label);
  app.showModal({
    title: 'Módulo de pouso',
    icon: '▲',
    body: h('div', null,
      h('p', null, 'Escolha um destino: planetas, luas ou a estação do sistema. Na superfície, ande até os depósitos e extraia cada um; depois volte ao módulo para decolar.'),
      h('p', { class: 'tiny muted' }, 'Gigantes gasosos, cinturões e anomalias são explorados de longe, pela aba Sistema.'),
    ),
    choices: true,
    buttons: [
      ...list.map(({ p, ok, why }) => ({
        label: `${p.name} · ${bodyLabel(p)}`,
        sub: ok ? `${why} · ${fmt(p.gravity, 2)} g · ${ATM_LABEL[p.atm]}${p.radiation >= 2 ? ' · ☢︎ radiação' : ''}${terrain(app, p)}${resHint(app, p)}` : why,
        disabled: !ok,
        onClick: () => descend(app, p),
      })),
      ...(sta.st ? [{
        label: `${sta.st.name} · ${STATION_INFO[sta.st.kind].label}`,
        sub: sta.why,
        disabled: !sta.ok,
        onClick: () => dockStation(app, sta.st!),
      }] : []),
      { label: 'Voltar' },
    ],
  });
}

function descend(app: App, p: Planet): void {
  const g = app.game;
  const ship = app.shipView!;
  const r = g.land(p.index);
  if (!r.ok) {
    audio.alert();
    app.toast(r.msg, 'bad');
    return;
  }
  audio.jump(1.2);
  app.landedPlanet = p.index;
  app.toast(`Descendo para ${p.name}…`, 'info');
  const info = surfaceInfo(app, p);
  const moon = p.index >= MOON_BASE ? (p as Moon) : null;
  void ship.land(info).then(() => {
    if (info.aliens > 0) {
      progress.discover('ev:vida');
      progress.check(g);
    }
    app.showModal({
      title: info.challengeName || (info.ruins ? 'Ruínas alienígenas' : `Superfície de ${p.name}`),
      icon: info.aliens > 0 ? '◬' : info.challenge === 'none' ? '♄' : '⚠︎',
      tone: info.challenge === 'none' && !info.aliens ? 'neutral' : 'bad',
      body: h('div', null,
        moon && h('div', { class: 'card' },
          h('b', null, `${MOON_INFO[moon.trait].icon} ${MOON_INFO[moon.trait].label} · ${fmt(moon.gravity, 2)} g`),
          h('p', { class: 'small' }, MOON_INFO[moon.trait].desc),
        ),
        info.secret === 'io' && h('div', { class: 'card good-card' },
          h('b', null, '✺ O Type-Nokio está vibrando'),
          h('p', { class: 'small' }, 'O traje capta a assinatura da essência vindo de baixo da superfície. Há uma fenda na rocha perto do módulo.'),
        ),
        h('p', null, info.layout && info.layout !== 'aberto' && info.layout !== 'gruta' ? LAYOUT_INFO[info.layout].hint : CHALLENGE_HINT[info.challenge]),
        info.layout === 'oceano' && !info.dive && h('div', { class: 'card warn-card' },
          h('b', null, '≈ Sem módulo de mergulho'),
          h('p', { class: 'small' }, 'Por enquanto só dá para extrair o que há na ilha. Instale o módulo no armário da eclusa.'),
        ),
        info.aliens > 0 && h('div', { class: 'card danger-card' },
          h('b', null, '◬ Movimento detectado'),
          h('p', { class: 'small' }, 'Os sensores do módulo captaram algo grande se movendo perto dos depósitos. Fique fora do cone de visão, use as rochas como cobertura e, se for visto, corre (Shift). Eles não se aproximam do módulo.'),
        ),
        info.thermal > 0 && h('div', { class: 'card warn-card' },
          h('b', null, info.tempC > 0 ? `℃ Calor extremo: ${Math.round(info.tempC)} °C` : `❄︎ Frio extremo: ${Math.round(info.tempC)} °C`),
          h('p', { class: 'small' }, `Seu traje aguenta, mas no limite: longe do módulo ele perde cerca de ${fmt(info.thermal, 1)}% por segundo. Planeje a rota, ou melhore o traje no armário da eclusa.`),
        ),
        info.dark > 0.5 && h('div', { class: 'card' },
          h('b', null, '● Planeta escuro'),
          h('p', { class: 'small' }, 'Tão longe da estrela que a luz mal chega. A lanterna do capacete ilumina só alguns metros à frente.'),
        ),
        info.dilation && h('div', { class: 'card warn-card' },
          h('b', null, '⧗ Dilatação temporal'),
          h('p', { class: 'small' }, `Este planeta está fundo no poço gravitacional do buraco negro. Cada minuto que você passa aqui equivale a ${String(info.dilation).replace('.', ',')} anos na Terra. Os depósitos rendem muito mais, mas seja rápido.`),
        ),
        info.ruins && h('div', { class: 'card good-card' },
          h('b', null, '⟁ Estruturas artificiais'),
          h('p', { class: 'small' }, 'O radar do módulo encontrou ruínas alienígenas nesta área. Procure o monólito que brilha em roxo e estude-o: pode haver liga alienígena e pistas da Nova Terra.'),
        ),
        h('p', { class: 'tiny muted' }, 'A barra do traje aparece no canto. Ela recarrega perto do módulo de pouso. Se chegar a zero, o resgate de emergência leva você de volta à nave.'),
      ),
      buttons: [{ label: 'Entendi', primary: true }],
    });
  });
}

function dockStation(app: App, st: StationSite): void {
  const g = app.game;
  const ship = app.shipView!;
  const r = g.dock();
  if (!r.ok) {
    audio.alert();
    app.toast(r.msg, 'bad');
    return;
  }
  audio.jump(1);
  app.landedPlanet = STATION_ID;
  app.toast(`Manobrando até a ${st.name}…`, 'info');
  const info = stationSurface(st);
  void ship.land(info).then(() => {
    const hints: Record<StationSite['kind'], string> = {
      abandonada: 'Sem energia: só a lanterna do capacete e algumas luzes de emergência. Abra os contêineres, evite as áreas verdes (vazamento de radiação) e fique longe do olho vermelho dos drones. O terminal de registros pode contar o que houve aqui.',
      posto: 'Luzes acesas e gravidade artificial. Ninguém vai te atacar: o mercador fica na sala central, ao lado da eclusa. Alguns contêineres de cortesia estão espalhados pelas salas.',
      farol: 'Paredes de cristal que zumbem baixinho. Sentinelas flutuam pelos corredores, e o núcleo do farol fica na sala mais distante.',
    };
    app.showModal({
      title: st.name,
      icon: STATION_INFO[st.kind].icon,
      tone: st.kind === 'posto' ? 'good' : 'bad',
      body: h('div', null,
        h('p', null, STATION_INFO[st.kind].desc),
        h('div', { class: st.kind === 'posto' ? 'card good-card' : 'card warn-card' }, h('p', { class: 'small' }, hints[st.kind])),
        h('p', { class: 'tiny muted' }, 'A barra do traje recarrega perto do módulo. Volte a ele para desacoplar.'),
      ),
      buttons: [{ label: 'Entendi', primary: true }],
    });
  });
}

function traderModal(app: App): void {
  const g = app.game;
  const s = g.state;
  const st = g.currentSystem?.station;
  const trade = (id: Parameters<typeof g.trade>[0]) => () => {
    const r = g.trade(id);
    if (r.ok) { audio.success(); app.toast(r.msg, 'good'); } else { audio.alert(); app.toast(r.msg, 'bad'); }
  };
  app.showModal({
    title: 'Mercador alienígena',
    icon: '⇄',
    body: h('div', null,
      h('p', null, 'Uma figura alta, envolta em tecido metálico, inclina a cabeça. Um holograma mostra o que ela aceita em troca de quê.'),
      h('p', { class: 'tiny muted' }, `Você tem ${s.materials} materiais · ${s.res.cristal} ◇ · ${s.res.gelo} ❅ · ${s.res.liga} ◆`),
    ),
    choices: true,
    buttons: [
      { label: '+18 energia', sub: '8 materiais', disabled: s.materials < 8 || s.energy >= g.energyMax, onClick: trade('energia') },
      { label: 'Reparo de casco (+30%)', sub: '10 materiais', disabled: s.materials < 10 || s.hull >= 100, onClick: trade('casco') },
      { label: '+2 ◇ cristais', sub: '12 materiais', disabled: s.materials < 12, onClick: trade('cristal') },
      { label: '+1 ◆ liga alienígena', sub: '2 ◇ cristais + 2 ❅ gelo', disabled: s.res.cristal < 2 || s.res.gelo < 2, onClick: trade('liga') },
      { label: 'Mapa estelar', sub: g.currentVisit?.used.tm ? 'Esgotado' : '20 materiais · uma região onde a Nova Terra pode estar', disabled: !!g.currentVisit?.used.tm || s.materials < 20, onClick: trade('mapa') },
      { label: st ? `Sair · ${st.name}` : 'Voltar' },
    ],
  });
}

/** Detalhes de uma lua (aberto pela aba Sistema). */
export function moonModal(app: App, m: Moon): void {
  const g = app.game;
  const parent = g.currentSystem?.planets[m.parent];
  const info = MOON_INFO[m.trait];
  const left = g.usesLeft(`m${m.index}`, 1);
  app.showModal({
    title: m.name,
    icon: info.icon,
    body: h('div', null,
      h('p', { class: 'small muted' }, `${info.label}${parent ? ` · orbita ${parent.name}` : ''}`),
      h('p', null, info.desc),
      h('div', { class: 'kv' },
        h('span', null, 'Gravidade'), h('b', null, `${fmt(m.gravity, 2)} g`),
        h('span', null, 'Temperatura'), h('b', null, `${Math.round(m.tempC)} °C`),
        h('span', null, 'Atmosfera'), h('b', null, ATM_LABEL[m.atm]),
        h('span', null, 'Pousos restantes'), h('b', null, `${left}/1`),
      ),
    ),
    buttons: [
      { label: 'Voltar' },
      { label: 'Ir ao módulo de pouso', primary: true, onClick: () => { app.setTab('nave'); app.toast(`Vista o traje e embarque no módulo de pouso para descer em ${m.name}.`, 'info'); } },
    ],
  });
}

export function stationModal(app: App, st: StationSite): void {
  const g = app.game;
  const ok = stationOk(app);
  app.showModal({
    title: st.name,
    icon: STATION_INFO[st.kind].icon,
    body: h('div', null,
      h('p', { class: 'small muted' }, STATION_INFO[st.kind].label),
      h('p', null, STATION_INFO[st.kind].desc),
      !ok.ok && ok.why && h('p', { class: 'tiny muted' }, ok.why),
    ),
    buttons: [
      { label: 'Voltar' },
      { label: 'Ir ao módulo de pouso', primary: true, disabled: g.usesLeft('st', 1) <= 0, onClick: () => { app.setTab('nave'); app.toast(`Vista o traje e embarque no módulo de pouso para acoplar na ${st.name}.`, 'info'); } },
    ],
  });
}

const ANOMALY_CHOICES: Record<AnomalyKind, [string, string, string][]> = {
  fenda: [['atravessar', 'Atravessar a fenda', '50%: −3 anos de idade · 50%: +3 anos e +1,5 ano na Terra'], ['cristais', 'Raspar a borda', '+2–3 ◇ cristais · casco −8%']],
  nuvem: [['atravessar', 'Atravessar a nuvem', '+3–5 ◇ · +8 energia · casco −10 a −16%'], ['amostra', 'Coletar pela borda', '+1 ◇ · sem risco']],
  sinal: [['decodificar', 'Decodificar o sinal', '3 energia · pode ser um mapa… ou uma isca']],
  geracional: [['suprimentos', 'Recuperar suprimentos', '+15–25 materiais · +2 ❅ gelo'], ['acordar', 'Acordar o sobrevivente', 'Uma direção precisa · ~2 meses']],
  dyson: [['acoplar', 'Acoplar aos painéis', 'Energia cheia · +1 ◆ · assinatura +8 · ~4 meses']],
  lente: [['observar', 'Observar pela lente', '~6 meses · pista (precisa se tiver telescópio)']],
};

export function anomalyModal(app: App): void {
  const g = app.game;
  const an = g.currentSystem?.anomaly;
  if (!an) return;
  const info = ANOMALY_INFO[an.kind];
  const done = !!g.currentVisit?.used.an;
  app.showModal({
    title: info.label,
    icon: info.icon,
    body: h('div', null,
      h('p', null, info.desc),
      done && h('p', { class: 'tiny muted' }, 'Você já investigou esta anomalia nesta visita.'),
    ),
    choices: true,
    buttons: [
      ...ANOMALY_CHOICES[an.kind].map(([id, label, sub]) => ({
        label, sub, disabled: done,
        onClick: () => {
          const r = g.anomaly(id);
          if (!r.ok) { audio.alert(); app.toast(r.msg, 'bad'); return; }
          audio.success();
          app.showModal({
            title: info.label,
            icon: info.icon,
            tone: 'neutral',
            body: h('div', null, h('p', null, r.text), h('div', { class: 'chips' }, h('span', { class: 'chip' }, r.msg))),
            buttons: r.clue ? [{ label: 'Ver no mapa', onClick: () => app.setTab('mapa') }, { label: 'Continuar', primary: true }] : [{ label: 'Continuar', primary: true }],
          });
        },
      })),
      { label: 'Deixar para depois' },
    ],
  });
}

/** Recursos especiais esperados; ruínas só aparecem depois de um scan orbital. */
export function resHint(app: App, p: Planet): string {
  const g = app.game;
  const k = p.kind;
  const out: string[] = [];
  if (k === 'lava' || k === 'arido') out.push('◇');
  if (k === 'gelado' || k === 'oceanico') out.push('❅');
  if (g.hasRuins(p) && g.currentVisit?.scans[p.index] !== undefined) out.push('⟁ ruínas');
  if (p.dilation) out.push(`⧗ 1 min = ${String(p.dilation).replace('.', ',')} anos na Terra`);
  return out.length ? ` · ${out.join(' ')}` : '';
}

function terrain(app: App, p: Planet): string {
  // o pouso em si já conta como usado quando o mapa é sorteado
  const used = (app.game.currentVisit?.used[`m${p.index}`] ?? 0) + 1;
  const c = pickTerrain(app, p, used);
  return c.challengeName ? ` · ⚠︎ ${c.challengeName}` : '';
}

/** O traje chegou a zero na superfície. */
export function suitBreach(app: App): void {
  const ship = app.shipView!;
  const idx = app.landedPlanet;
  audio.alert();
  if (idx !== null) app.game.suitBreach(idx);
  app.landedPlanet = null;
  void ship.travel('in').then(() => {
    app.showModal({
      title: 'Traje rompido',
      icon: 'SOS',
      tone: 'bad',
      body: h('div', null,
        h('p', null, 'O alarme do traje dispara e o cabo de segurança do módulo puxa você de volta. A decolagem de emergência funciona, mas você passa semanas na enfermaria se recuperando.'),
        h('div', { class: 'chips' }, h('span', { class: 'chip' }, '+3 meses na Terra'), h('span', { class: 'chip' }, 'Pouso encerrado')),
      ),
      buttons: [{ label: 'Continuar', primary: true }],
    });
  });
}
