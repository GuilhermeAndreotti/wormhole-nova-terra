// Transmissões da Terra. `at` = anos (tempo terrestre) desde a partida.
// `clueTier` gera uma pista circular no mapa em torno do Éden principal.

export interface Transmission {
  id: number;
  at: number;
  from: string;
  title: string;
  body: string;
  clueTier?: number;
}

export const CLUE_RADIUS = [1800, 950, 420, 190];

export const TRANSMISSIONS: Transmission[] = [
  {
    id: 0, at: 0, from: 'Diretora Amara Okafor — Agência Espacial Unificada',
    title: 'Missão Aurora: briefing',
    body:
      'Astronauta, se você está lendo isto, a Aurora deixou o Sistema Solar com sucesso.\n\n' +
      'A Terra tem, segundo nossos melhores modelos, cerca de 100 anos antes do colapso da biosfera. ' +
      'As Arcas estão sendo construídas, mas elas precisam de um destino. Você é esse destino.\n\n' +
      'A Aurora dobra o espaço através de buracos de minhoca: defina coordenadas X e Y no mapa galáctico e salte. ' +
      'Lembre-se: quanto mais longe o salto, maior o desvio na saída, e o tempo aqui na Terra corre mais rápido do que aí dentro. ' +
      'E fique longe dos buracos negros: a saída de um buraco de minhoca não sobrevive à gravidade deles.\n\n' +
      'Escaneie planetas, envie sondas, colete energia em gigantes gasosos e minere materiais para melhorar a nave. ' +
      'Quando encontrar um mundo com habitabilidade confirmada acima de 90%, declare-o: a humanidade irá até você.\n\n' +
      'Nossos telescópios continuarão procurando. Enviaremos tudo o que descobrirmos.\n\nBoa sorte. A Terra inteira está com você.',
  },
  {
    id: 1, at: 2.5, from: 'Lia, 9 anos',
    title: 'Oi! É a Lia',
    body:
      'Oi! A vovó disse que essa mensagem vai demorar muito pra chegar, mas eu quis mandar mesmo assim.\n\n' +
      'Hoje na escola todo mundo perguntou de você. Eu disse que você tá procurando uma casa nova pra gente. ' +
      'Eu desenhei ela: tem árvore azul e dois sóis. Pode ser com um sol só também, tudo bem.\n\nVolta logo. Ou manda buscar a gente. Beijo!',
  },
  {
    id: 2, at: 5, from: 'Observatório Lunar Kepler-II',
    title: 'Primeira detecção espectral',
    clueTier: 0,
    body:
      'O interferômetro lunar detectou uma assinatura fraca de vapor d\'água e oxigênio molecular. ' +
      'A resolução ainda é ruim: a origem está em algum ponto de uma região centrada perto de X≈{x}, Y≈{y} ' +
      '(setor {sector}), com raio aproximado de {r}.\n\nMarcamos a região no seu mapa. Continuaremos refinando.',
  },
  {
    id: 3, at: 10, from: 'Diretora Amara Okafor',
    title: 'Situação na Terra',
    body:
      'O nível do mar subiu mais 40 centímetros desde a sua partida. Perdemos Jacarta, Miami e boa parte do delta do Nilo.\n\n' +
      'Há protestos, mas também há esperança: cada transmissão sua é exibida em praças do mundo inteiro. ' +
      'As pessoas acompanham a Aurora como acompanhavam as Copas do Mundo.\n\nNão desista.',
  },
  {
    id: 14, at: 12, from: 'Dr. Tomás Iwu — Instituto de Xenologia',
    title: 'O Grande Silêncio',
    body:
      'Astronauta, sou xenólogo. Preciso falar sobre algo que nos tira o sono.\n\n' +
      'A galáxia tem centenas de bilhões de estrelas, muitas mais velhas que o Sol. Deveria estar cheia de vozes. Mas ela está em silêncio. ' +
      'Uma hipótese antiga voltou a ganhar força aqui: a da floresta escura.\n\n' +
      'Imagine cada civilização como um caçador armado andando numa floresta à noite. Ele pisa leve e não acende fogueiras. ' +
      'Se perceber outro caçador, talvez atire primeiro: não por ódio, mas porque não pode saber as intenções do outro, ' +
      'e porque a tecnologia do outro pode crescer mais rápido que a sua. Nesse universo, quem se revela é eliminado.\n\n' +
      'A Aurora faz barulho. Cada salto gera ondas gravitacionais, e coletar energia de uma estrela brilha como um farol. ' +
      'Acompanhe a sua assinatura. E se algo lá fora tentar falar com você, pense duas vezes antes de responder.',
  },
  {
    id: 4, at: 16, from: 'Observatório Lunar Kepler-II',
    title: 'Sinal refinado',
    clueTier: 1,
    body:
      'Com seis anos de integração, conseguimos estreitar a origem do sinal de oxigênio. ' +
      'Nova região: centro perto de X≈{x}, Y≈{y} (setor {sector}), raio de ~{r}.\n\n' +
      'Dica da equipe: procure estrelas amarelas (G) ou laranjas (K). São as mais estáveis.',
  },
  {
    id: 5, at: 23, from: 'Lia, 20 anos',
    title: 'Faz tempo, né?',
    body:
      'Já faz uns onze anos que eu não escrevo. Desculpa. Fiquei com raiva por um tempo, de você ter ido. ' +
      'Depois entendi.\n\nEntrei na faculdade de astrofísica. Acho que dá pra adivinhar por quê. ' +
      'Eu leio todos os relatórios da Aurora. Cada planeta que você escaneia vira uma linha na minha parede.\n\nTô orgulhosa.',
  },
  {
    id: 6, at: 31, from: 'Conselho do Projeto Arca',
    title: 'As Arcas',
    body:
      'Três Arcas estão concluídas em órbita, cada uma com capacidade para 40 mil pessoas em hibernação. ' +
      'Outras nove estão em construção. Elas usarão o mesmo princípio de dobra da Aurora, ' +
      'mas não podem se dar ao luxo de procurar: precisam de coordenadas exatas.\n\nAguardamos a sua declaração.',
  },
  {
    id: 7, at: 39, from: 'Observatório Lunar Kepler-II',
    title: 'Assinatura de biosfera',
    clueTier: 2,
    body:
      'Confirmado: além de oxigênio, detectamos clorofila-análoga (a "borda vermelha" da vegetação). ' +
      'Há um mundo vivo lá fora.\n\nRegião refinada: centro perto de X≈{x}, Y≈{y} (setor {sector}), raio de ~{r}.',
  },
  {
    id: 15, at: 44, from: 'Dra. Lia — AEU',
    title: 'Sobre a declaração',
    body:
      'Andei pensando no que o Dr. Iwu escreveu.\n\n' +
      'Quando você encontrar o planeta, vai precisar nos mandar as coordenadas. Uma transmissão aberta é um farol: ' +
      'qualquer um no caminho vai ouvir para onde a humanidade inteira está indo.\n\n' +
      'Se puder, instale um transmissor de feixe estreito antes. Eu não quero que a gente atravesse a galáxia só pra acender uma fogueira no meio da floresta.',
  },
  {
    id: 8, at: 48, from: 'Dra. Lia — AEU',
    title: 'Agora eu trabalho aqui',
    body:
      'Fui contratada pela Agência. Estou na equipe que processa os dados de Kepler-II. ' +
      'Isso significa que, a partir de agora, as pistas que chegarem até você passam pelas minhas mãos.\n\n' +
      'A Diretora Okafor está doente. Ela pediu pra dizer que confia em você.',
  },
  {
    id: 9, at: 57, from: 'Dra. Lia — AEU',
    title: 'Coordenadas quase exatas',
    clueTier: 3,
    body:
      'Passei três anos reescrevendo o pipeline de interferometria. Funcionou.\n\n' +
      'O mundo vivo está a menos de {r} de X≈{x}, Y≈{y} (setor {sector}). ' +
      'Está tão perto agora. Encontra ele. Por favor.',
  },
  {
    id: 10, at: 68, from: 'Agência Espacial Unificada',
    title: 'Em memória de Amara Okafor',
    body:
      'A Diretora Amara Okafor faleceu aos 91 anos. Suas últimas palavras registradas foram: ' +
      '"Digam à Aurora que a luz ainda está acesa."\n\nA Dra. Lia assumiu a direção do programa.',
  },
  {
    id: 11, at: 80, from: 'Diretora Lia — AEU',
    title: 'Vinte anos',
    body:
      'Restam cerca de vinte anos. As doze Arcas estão prontas. A colheita global caiu 60%.\n\n' +
      'Eu olho pro céu toda noite. Sei que é bobagem, você está longe demais pra ver. Mesmo assim.',
  },
  {
    id: 12, at: 92, from: 'Diretora Lia — AEU',
    title: 'Oito anos',
    body:
      'A atmosfera está ficando irrespirável nas cidades costeiras. Começamos a embarcar as crianças nas Arcas, ' +
      'em hibernação, mesmo sem destino.\n\nSe houver qualquer mundo, qualquer um, declare. Nós vamos.',
  },
  {
    id: 13, at: 98, from: 'Diretora Lia — AEU',
    title: 'Última janela',
    body: 'Temos meses. Amo você. Encontra a nossa casa.',
  },
];
