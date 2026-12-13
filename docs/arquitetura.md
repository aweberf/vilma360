# Arquitetura do Vilma 360

```
 Celular / tablet / TV da Vilma        Celulares dos filhos            Celular da Vilma
 (PWA, papel "vilma")                  (PWA + push / Telegram)         (app Android Health Connect)
          │                                     ▲                               │
          │ Firestore (tempo real)              │ FCM / Telegram                │ HTTPS + chave
          ▼                                     │                               ▼
 ┌─────────────────────────── Firebase (southamerica-east1) ──────────────────────────────┐
 │ Firestore: meds, doses, daily, events, alerts, vitals, mem, ativ, people, recados ...  │
 │ Storage: fotos das memórias                                                            │
 │ Functions: vigia (5 min) → alerts → avisar (push + Telegram) · resumoDiario (21h)      │
 │            companheira (Claude API) · telegram (webhook) · saude (Health Connect)      │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

## Decisões

- **Mesmo app do protótipo.** `web/index.html` é o protótipo do claude.ai quase sem mudanças. `web/platform.js` oferece as mesmas interfaces (`claude.use('db' | 'user' | 'assets' | 'sample' | 'tts' | 'dictation')`) usando Firebase, a voz do navegador e o reconhecimento de fala do Chrome. Assim, uma melhoria feita no protótipo passa para cá copiando o arquivo.
- **Avisos no servidor.** No protótipo, o vigia só rodava com o app aberto em algum aparelho. Aqui a função `vigia` roda a cada 5 minutos e cria o aviso com id fixo (`late_<dose>`, `ev_<evento>_<dia>`), então nunca avisa duas vezes. A criação de qualquer aviso (vigia, pedido de ajuda, Companheira, dúvida de remédio) dispara `avisar`, que manda push e Telegram para os papéis `admin` e `familia`. O botão "Resolvido" no Telegram fecha o aviso no app.
- **Companheira.** O navegador nunca vê a chave da Claude API: chama a função `companheira`, que confere se a conta foi convidada, limita 300 chamadas por pessoa por dia e usa `claude-opus-5-5` com esforço baixo e fallback automático do servidor quando há recusa. O modelo pode ser trocado pelo parâmetro `CLAUDE_MODEL`.
- **Health Connect por chave de aparelho.** O app Android não precisa de login Google: usa uma chave gerada pelo administrador (só o hash fica guardado) e pode ser revogada. Medições têm id derivado do registro do Health Connect, então reenviar não duplica.
- **Acesso por convite.** As regras do Firestore só deixam uma conta criar seu cadastro se houver convite para o e-mail dela, com o papel do convite.

## Próximos passos possíveis

- WhatsApp (Cloud API da Meta) como mais um canal em `avisar`.
- Lembrete por voz na TV na hora do remédio.
- Relatório mensal em PDF para as consultas.
