# Vilma 360

Ferramenta de acompanhamento do Plano Estratégico de Qualidade de Vida da Vilma (PEQV 2027–2030):
remédios dose a dose, diário das cuidadoras, painel da família, modo TV, Companheira de voz
(conversa, jogos de memória, histórias da família) e avisos aos filhos.

O app nasceu como protótipo dentro do claude.ai e aqui vira um app próprio:

| Parte | Onde | O que faz |
|---|---|---|
| `web/` | Firebase Hosting (PWA) | O app usado pela Vilma (celular, tablet, TV), pelas cuidadoras e pelos filhos. Login com Google. |
| `functions/` | Cloud Functions (São Paulo) | Vigia de remédios e atividades, envio de avisos (push e Telegram), resumo diário, Companheira (Claude API), recebimento de dados do Health Connect. |
| `android/` | App Android "Vilma 360 Saúde" | Lê balança, relógio e pressão do Health Connect no celular da Vilma e envia a cada hora. |
| `firestore.rules`, `storage.rules` | Firebase | Só contas convidadas acessam. Papéis: admin, família, cuidadora, Vilma, só leitura. |

Detalhes em [docs/arquitetura.md](docs/arquitetura.md).

## Como colocar no ar (uma vez)

Pré-requisitos: conta Google, Node 22 e `npm i -g firebase-tools`.

1. **Projeto Firebase.** Em <https://console.firebase.google.com> crie um projeto. Ative:
   - Authentication > Método de login > **Google**.
   - Firestore Database (região `southamerica-east1`).
   - Storage.
   - Mude o plano para **Blaze** (pago conforme o uso). É exigido para funções agendadas e para chamar a Claude API e o Telegram. Para uma família, o custo do Firebase fica tipicamente dentro da cota gratuita.
2. **App da Web.** Configurações do projeto > Seus apps > Adicionar app da Web. Copie `web/config.example.js` para `web/config.js` e cole os dados.
   Em Cloud Messaging > Certificados push da Web, gere o par de chaves e cole em `vapidKey`.
3. **Telegram (opcional).** No Telegram, fale com `@BotFather`, crie um bot e guarde o token. Coloque o nome do bot em `telegramBot` no `config.js`.
4. **Claude API.** Crie uma chave em <https://platform.claude.com> (Settings > API keys).
5. **Segredos e parâmetros:**
   ```bash
   cp .firebaserc.example .firebaserc   # troque SEU-PROJETO
   firebase login
   firebase functions:secrets:set ANTHROPIC_API_KEY
   firebase functions:secrets:set TELEGRAM_TOKEN            # se usar Telegram
   firebase functions:secrets:set TELEGRAM_WEBHOOK_SECRET   # uma senha longa qualquer
   ```
   No primeiro deploy o Firebase pergunta `APP_URL` (ex.: `https://SEU-PROJETO.web.app/`) e `CLAUDE_MODEL` (padrão `claude-opus-5-5`; `claude-haiku-5-5` é mais barato e mais rápido para conversas).
6. **Deploy:**
   ```bash
   cd functions && npm install && npm test && cd ..
   firebase deploy
   ```
7. **Webhook do Telegram** (se usar):
   ```bash
   curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     --data-urlencode "url=https://southamerica-east1-SEU-PROJETO.cloudfunctions.net/telegram" \
     --data-urlencode "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```
8. **Primeiro administrador.** No Console > Firestore, crie o documento `invites/<seu-email-em-minúsculas>` com o campo `role` = `admin` e `name` = seu nome. Abra o app, entre com Google: o acesso é liberado. A partir daí, convide as outras pessoas em **Painel > Pessoas e aparelhos > Acessos**.

## Quem usa o quê

- **Vilma**: uma conta Google dela, convidada com papel "Vilma". No tablet e no celular, abra o endereço no Chrome e use "Adicionar à tela inicial". Na TV LG, abra no navegador e escolha **Modo TV**.
- **Filhos**: papel "admin" ou "família". Em **Pessoas e aparelhos**, toque em **Ativar notificações** e/ou **Conectar ao Telegram**. Os avisos vão para esses dois papéis.
- **Cuidadoras**: papel "cuidadora". Usam **Cuidado do dia**.
- **Netos**: papel "família" ou "só leitura", para enviar fotos e histórias em **Memórias**.

## Relógio e balança (Health Connect)

1. No celular da Vilma, o Samsung Health grava no Health Connect os dados do relógio. Confira em Configurações > Health Connect > Apps.
2. Se o app **Okok** oferecer integração com o Health Connect (ou com o Samsung Health), ative-a. Se não oferecer, o peso continua sendo digitado no app (Saúde > Registrar medição).
3. Abra a pasta `android/` no Android Studio (ele baixa o Gradle e atualiza as versões das bibliotecas se preciso). Gere o APK e instale no celular da Vilma.
4. No Vilma 360, em **Pessoas e aparelhos > Relógio e balança**, gere uma chave. No app Android, cole o endereço da função `saude` e a chave, toque em **Permitir acesso ao Health Connect** e em **Sincronizar agora**.

## Testes

`cd functions && npm test` testa as regras do vigia (doses e atividades atrasadas, agenda semanal, fuso de São Paulo).

## Avisos

- O app **não substitui** o SAMU (192), o botão de emergência com detecção de queda nem a orientação médica. A Companheira não dá conselhos médicos e nunca orienta tomar ou repetir remédios.
- São dados de saúde: convide só quem precisa e revogue acessos que não forem mais usados.

## Companheira proativa

Depois do deploy, abra **Painel da família > Companheira** e preencha os horários, o campo "Sobre a Vilma", os interesses e os assuntos a evitar. No celular da Vilma, entre com a conta dela e ative as notificações em **Pessoas e aparelhos**. Assim ela recebe a mensagem da Companheira de manhã, à tarde e à noite. O resumo semanal chega aos filhos pelo Telegram, todo domingo às 18h. Os detalhes estão em `docs/companheira.md`.
