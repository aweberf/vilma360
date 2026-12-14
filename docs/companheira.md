# Companheira da Vilma

A Companheira é a acompanhante de IA do Vilma 360. Ela se inspira no que Claude Duet, Muse e Dots fazem bem: puxar conversa por conta própria, lembrar do que a pessoa conta, manter uma conversa contínua por voz e texto, e pedir confirmação antes de qualquer ação. Tudo isso foi adaptado ao propósito do Plano Estratégico de Qualidade de Vida (PEQV 2027–2030).

## De onde vem cada recurso

| Recurso | Objetivo do plano | Como funciona |
|---|---|---|
| Conversa contínua por voz e texto (`#conversa`) | OE01, OE03 | Uma conversa única, em letras grandes, com microfone e leitura em voz alta. Tem atalhos para as respostas mais comuns. |
| Iniciativa (manhã, tarde e noite) | OE01 (orientação temporal), IE05.04 | De manhã: dia, data e programação. À tarde: um convite que leva em conta as metas da semana e a água. À noite: como foi o dia e o que tem amanhã. O servidor envia uma notificação para o celular da Vilma. |
| Metas da semana no contexto | OE01, OE02, OE03 | 5 atividades de estimulação, 5 dias com atividade física e convivência diária. A Companheira usa essas metas para escolher o convite. |
| Memória revisada pela família (`perfil`) | IE03.05, valores de individualidade e dignidade | O que a Vilma conta vira um fato marcado como "Novo". A família confirma, corrige ou descarta. |
| Recados da Vilma para a família | IE03.02, convivência familiar | A Vilma pede, a Companheira redige e a Vilma confirma. O recado chega por push e Telegram. |
| Avisos | IE03.04, IE05.03 | Dor, queda, confusão, tristeza forte, solidão ou tentativa de golpe geram um aviso imediato para os filhos. |
| Proteção contra golpes | IE05.05, responsabilidade financeira | A Companheira nunca faz pagamentos e nunca pede senhas. Orienta a Vilma a não passar dados e avisa a família. |
| Remédios | IE04.03 | A Companheira só informa o que está registrado. Nunca orienta tomar, repetir ou pular uma dose. |
| Privacidade | Valor de privacidade | Por padrão, a família vê os avisos, os recados e o resumo semanal, mas não as conversas. A leitura das conversas só é ligada se a Vilma concordar. Esse controle é da tela: o banco continua legível para quem tem acesso. |
| Resumo semanal | IE03.04, OE06 | Todo domingo às 18h, os filhos recebem no Telegram um resumo sobre ânimo, interesses, sinais de atenção e duas sugestões. |
| Assuntos a evitar | Dignidade | A família indica assuntos sensíveis, como perdas recentes, e a Companheira respeita essa lista. |

## Onde fica o código

- `web/index.html`: o texto da Companheira (`COMP`, `COMP_TASK`), a conversa, a iniciativa no aparelho da Vilma e a tela da família (`#companheira`).
- `functions/persona.js`: cópia do mesmo texto, gerada com `npm run persona`. O teste falha se o texto divergir do app.
- `functions/comp.js`: o contexto e as ações no servidor (funções puras, com testes).
- `functions/index.js`: `iniciativa` (a cada 10 minutos, dentro da janela de cada horário), `resumoSemanal` e `companheira` (chamadas do app).

Coleções novas no Firestore: `conv` (a conversa), `perfil` (o que a Companheira sabe), `insights` (resumos semanais) e `cfg/companheira` (horários, assuntos e privacidade).
