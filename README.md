# Wormhole: Nova Terra

Jogo web de exploração espacial. A Terra tem 100 anos até o colapso. Você pilota a **Aurora**, uma nave que viaja por buracos de minhoca: defina coordenadas **X, Y** no mapa galáctico, salte e investigue os sistemas solares até encontrar um planeta com **habitabilidade confirmada ≥ 90%**.

## Rodando

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # gera dist/ (estático, pode ser hospedado em qualquer lugar)
npm run preview
```

## Mecânicas

- **Galáxia procedural determinística**: 100.000 anos-luz de diâmetro (coordenadas 0–10.000; 1 unidade = 10 anos-luz), cerca de 4.000 estrelas em espiral (núcleo, braços, nebulosas, halo). A mesma *seed* sempre gera a mesma galáxia.
- **Salto por buraco de minhoca**: custa energia (log da distância) e tempo. O tempo na Terra corre bem mais rápido que a bordo. O desvio na saída cresce com a distância, e nebulosas aumentam o desvio.
- **Habitabilidade**: média geométrica ponderada de temperatura, atmosfera, pressão, água, gravidade, radiação, campo magnético e estabilidade estelar.
- **Scan orbital × sonda**: o scan é barato e tem erro (às vezes lê a atmosfera errada, gerando falsos positivos). A sonda custa materiais e revela os valores exatos.
- **Recursos**: energia vem de gigantes gasosos (ou da coroa estelar, com upgrade). Materiais vêm de mineração em planetas e cinturões.
- **Nave 3D andável** (Three.js): na aba *Nave* você controla o astronauta pela Aurora (WASD/setas + E no PC; joystick + botão USAR no celular). Ponte, laboratório, criogenia, eclusa e engenharia têm estações físicas.
- **Mineração planetária a pé**: minerar a superfície de um planeta rochoso exige vestir o traje, embarcar no módulo de pouso da eclusa (2 de energia, 2 pousos por planeta) e andar até os 3 depósitos de cristal de cada área. O terreno, a cor do céu e a gravidade (que muda a velocidade) dependem do planeta. Cinturões, gigantes gasosos e a coleta estelar continuam sendo feitos à distância.
- **Desafios na superfície** (alguns planetas, não todos): rio de lava, ácido ou água gelada com travessia por pedras; montanha em terraços que só se sobe pelas rampas; fendas no gelo com chão escorregadio e pontes estreitas; campo de gêiseres que explodem em ciclos. Os depósitos ricos (roxos, rendem ~1,8×) ficam atrás do desafio. O traje tem integridade própria, recarrega perto do módulo e, se romper, o resgate de emergência traz você de volta (+3 meses).
- **Relevos variados**: além do terreno aberto (de contorno irregular), há sistemas de cavernas com até dois andares, oceanos com mergulho e oxigênio, florestas gigantes com copas escaláveis, cânions, crateras em degraus e arquipélagos. O relevo é fixo por planeta; o mapa muda a cada pouso. Geradores em `render/terrain.ts`.
- **Módulo de Mergulho** (2 níveis, no armário da eclusa): nível 1 alcança os recifes e nível 2, o abismo. Conta para "todos os upgrades no máximo".
- **Vida hostil (bem rara)**: só alguns planetas (terrestres, oceânicos, tóxicos, desertos…) têm criaturas, e mesmo neles nem todo pouso as encontra. Elas patrulham os depósitos com um cone de visão no chão (amarelo → laranja → vermelho). Rochas e penhascos bloqueiam a visão, correr (Shift) é mais rápido que elas, e elas não se aproximam do módulo de pouso. O ataque desgasta o traje.
- **Via Láctea real**: o Sistema Solar tem os planetas de verdade (Mercúrio a Netuno, com o cinturão de asteroides), e a vizinhança traz estrelas reais na direção certa (longitude galáctica): Próxima e Alfa Centauri, Barnard, Sírius, Tau Ceti, Épsilon Eridani, TRAPPIST-1, Kepler-186, Kepler-452, Betelgeuse, Polaris… com os exoplanetas conhecidos. Mais longe, 21 sistemas de exoplanetas famosos: TrES-2b (o mais escuro), HD 189733 b (azul, chuva de vidro), 51 Pegasi b, 55 Cancri e, K2-18 b, Kepler-10/16/22/62/90/442, KELT-9b, WASP-12b, WASP-76b, HR 8799, Beta Pictoris, PSR B1257+12, TOI-700… O buraco negro central é Sagitário A*.
- **Temperatura e traje**: planetas distantes são gelados e escuros (lanterna no capacete); os próximos são fornos. O traje EVA tem 4 níveis de isolamento, melhorados no armário da eclusa; perto do limite ele desgasta na superfície.
- **Disposição**: pousos e mineração cansam o astronauta. Para recuperar, salte (a viagem é na criocâmara) ou durma 6 meses na criocâmara. Isso limita a extração por sistema; o robô não se cansa.
- **Recursos especiais**: 💎 cristais, 🧊 gelo e 🔷 liga alienígena, exigidos pelos upgrades mais altos e pelos consertos.
- **Ruínas alienígenas** (raras): reveladas pelo scan orbital; pouse, estude o monólito e ganhe liga alienígena e uma pista da Nova Terra.
- **Avarias**: saltos longos podem quebrar o reator, a navegação, o suporte de vida, o estabilizador ou o casco. A estação solta faíscas e você precisa ir até ela consertar.
- **Sistemas de buraco negro** (muito raros): no lugar do sol, um buraco negro giratório com disco de acreção. Planetas internos têm dilatação temporal: cada minuto na superfície custa anos na Terra, em troca de minério muito mais rico.
- **Robô minerador**: construído na bancada do laboratório (40 materiais). Você dá um nome a ele (renomeável na bancada), e depois de pronto ele passeia pela nave com o nome flutuando sobre a cabeça. Você escolhe para qual planeta mandá-lo (na bancada ou no card do planeta), ou liga o modo automático para ele descer sozinho a cada sistema novo. Começa com 1 planeta por sistema; melhorias na bancada levam a 2 e 3. Ele minera cada planeta uma vez por sistema, sem gastar os 2 pousos manuais: o jogo começa manual e vai se automatizando.
- **Navegação pelo console**: as coordenadas X/Y só podem ser definidas pelo console de navegação da ponte. A aba *Mapa* sozinha é só consulta.
- **13 upgrades instalados nas próprias máquinas** (incluindo o robô minerador): scanner e fábrica de sondas (laboratório), criocâmara (criogenia), reator/tanque, estabilizador e amortecedor (engenharia), transmissor de feixe (ponte). Blindagem, coletor estelar, telescópio e reparo do casco ficam **do lado de fora**: vista o traje no armário da eclusa e saia para o casco.
- **Pistas**: transmissões da Terra estreitam a região do planeta-Éden ao longo do tempo. Sinais anômalos e ruínas dão direções.
- **Buracos negros**: um supermassivo no centro e cerca de 14 estelares. Cair na zona de captura causa dano pesado e anos de dilatação temporal, e passar do horizonte de eventos é fatal. A prévia do salto mostra o risco. Na borda, o *Processo de Penrose* extrai energia da rotação.
- **Floresta escura**: a nave tem uma *assinatura* que cresce com saltos, coleta estelar e transmissões. Assinatura alta atrai caçadores. Encontros alienígenas são raríssimos (Observador, civilização apagada, farol de aviso, os Silenciosos), sempre com escolhas, e responder costuma custar caro. Ao declarar a Nova Terra, uma transmissão aberta pode ser interceptada; o feixe estreito é mais seguro.
- **Eventos**: tempestades solares, detritos, destroços alienígenas, anomalias e outros.
- **9 finais**: vitória, agridoce (declarar um mundo entre 70% e 89%), a floresta escuta (declaração interceptada), prazo esgotado, velhice, casco destruído, à deriva, horizonte de eventos, e a floresta respondeu (destruído por um caçador).

- **Arquivo (aba 6 ou botão na tela inicial)**: o progresso de todas as missões fica guardado aqui. São 38 **conquistas** (algumas secretas), um **códex** com 90 entradas desbloqueadas ao jogar (tipos de estrela e de planeta, regiões, estrelas reais, buracos negros, contatos alienígenas, fenômenos e recursos) e a lista dos **10 finais** (os que você ainda não viu aparecem como `???`, com uma dica).

Progresso salvo automaticamente no `localStorage`: a missão em `wormhole-nova-terra-save-v2`, e o Arquivo, que sobrevive entre missões, em `wormhole-nova-terra-progress-v1`. Áudio 100% procedural (Web Audio).

## Cheats

Na missão, abra o terminal de cheats com a tecla à esquerda do `1` (`'` no ABNT2) ou em **☰ Menu → Cheats**, digite o código e tecle Enter.

- `supernova`: todos os upgrades no nível máximo, sem custo.
- `motherlode`: 9999 de materiais, cristais, gelo, liga alienígena e essência de buraco negro.

## Estrutura

```
src/
  core/    rng.ts · galaxy.ts · system.ts · habitability.ts
  game/    game.ts (estado e ações) · aliens.ts (floresta escura) · events.ts · messages.ts · upgrades.ts · codex.ts (catálogo do códex, finais e conquistas) · progress.ts (progresso entre missões)
  render/  mapView.ts · systemView.ts · effects.ts (túnel de minhoca, campo estelar)
  ui/      app.ts (telas, HUD, modais) · panels.ts · archive.ts (aba Arquivo) · audio.ts · dom.ts
```
