# Batcomputer

O hub do dia, do acordar ao dormir. Lê tudo do Kinetic (mesma conta e mesmo backend em `../backend`)
e não grava treino, refeição nem série: isso continua no Kinetic.

Visual: a mesma paleta, fontes e componentes do Kinetic. `src/theme.ts` é uma cópia de
`../mobile/src/theme.ts`, e `src/__tests__/palette.test.ts` falha se as duas paletas se separarem.

## O que o app faz
O Batcomputer é a ponte e o controle do dia: lê o que o Kinetic sabe (perfil, sessão, prontidão, rotina,
nutrição) e guarda só o que é dele (blocos, regras, checklist, fechamento), no mesmo backend.

- **Hoje (briefing):** as 3 prioridades travadas na noite anterior; o bloco de agora ou o próximo, com
  "Iniciar o Modo Missão"; o status do Kinetic (prontidão, treino do dia ou feito, proteína e kcal contra a
  meta, com atalho para registrar lá); a rotina; e o **plano do dia**.
  - O plano começa pelos blocos fixos: os do Kinetic (acordar, Early Bird, treino, telas desligadas, sono) e
    os fixos da semana (aulas, deslocamentos). Os blocos variáveis entram nas janelas livres em ordem de
    prioridade, inteiros, entre acordar e desligar as telas (`src/engine/plan.ts`). Bloco com horário fixo fica
    no horário ou é recusado se colide.
  - **Se não cabe, não entra:** ao criar, o app mostra a maior janela livre e oferece "Planejar para amanhã".
    Blocos que deixaram de caber vão para "Não cabe hoje".
  - Tocar num bloco: iniciar, feito, feito em parte (minutos + motivo), não fiz (motivo), editar, para amanhã,
    excluir. Motivos objetivos em atalhos (cansaço, imprevisto, distração…) ou texto livre.
  - Perto da hora das telas, um aviso para fechar o dia.
- **Modo Missão** (`src/app/mission/[id].tsx`): tela cheia só com o bloco ativo. Antes do cronômetro, o
  checklist de ambiente (padrão: celular fora de alcance, notificações bloqueadas, água na mesa). O tempo
  corre pelo relógio (continua com o celular bloqueado ou o app fechado, e retoma ao abrir); tela acesa,
  voz no início e no fim, notificação no fim. As regras "Se X, então Y" ficam a um toque; "Vou seguir esta
  regra" conta o uso. No fim: feito, em parte (minutos já preenchidos) ou não fiz.
- **Rotina** (veio do Kinetic): hábitos de manhã, dia e noite, água, sequência da semana, mobilidade e
  respiração guiadas, lembretes de água, telas e cama, e Personalizar (horário do treino, passos, sono, hábitos).
  - O que o Kinetic sabe marca sozinho no servidor (sono, acordar, cardio em jejum, séries do dia,
    suplementos, passos do relógio).
  - O horário de acordar continua no Early Bird do Kinetic (é o alarme); os lembretes daqui se reagendam
    quando os horários mudam (`reconcileRoutineReminders`).
- **Noite (fechamento):** planejado × executado em minutos e %, blocos sem registro para resolver, os
  motivos do dia e as regras seguidas, as 3 prioridades de amanhã (pelo menos uma) e uma nota. Depois da
  meia-noite e antes de acordar, fecha o dia anterior. Histórico de 14 dias e motivos mais comuns.
  Lembrete diário 15 min antes das telas.
- **Ajustes:** blocos fixos da semana, regras, checklist, tema, voz e sair.

## Sem internet
Mudanças em blocos, usos de regra e o fechamento entram numa fila no aparelho (`src/command.ts`), são
mostradas na hora e sobem em ordem quando a conexão volta. O que o servidor recusa sai da fila; outra falha
mantém a fila. Os editores de Ajustes (blocos fixos, regras, checklist) pedem internet.

## Ponte com o Kinetic
`src/kinetic.ts` abre telas dele por deep link (`knightfall:///today`, `…/early-bird`, `…/nutrition`); o
Kinetic abre a rotina daqui com `batcomputer:///routine`.

## Rodar
```bash
cd batcomputer
npm install
EXPO_PUBLIC_API_URL=http://<ip-da-máquina>:8000 npx expo run:android   # backend do Kinetic rodando
npm test
npm run typecheck
npm run lint
```

- **Tipos da API:** `npm run gen:api` gera `src/api/schema.ts` a partir de `../mobile/src/api/openapi.json`,
  o mesmo schema do Kinetic. Depois de mudar o backend, regenere os dois apps.
