# Área dos filhos (administradores)

Só quem entra como **filho ou filha** (papel `admin` no Firebase) cadastra e altera. As regras do Firestore garantem isso nas coleções `meds`, `dieta`, `people`, `apoio` e `cfg`. As profissionais de apoio registram doses, preparos, estoque de ingredientes, relatos e ocorrências.

| Pedido | Onde fica | Como funciona |
|---|---|---|
| Remédios com dose, horários e duração | Painel > Remédios | Duração em dias ou data de fim. Cada remédio guarda quem cadastrou, a data e a hora, além de todas as alterações. |
| Estoque de remédios | Painel > Remédios > Atualizar estoque | O estoque é estimado pelas doses prescritas desde a última contagem. O aviso "Hora de comprar" chega aos filhos com a antecedência escolhida (padrão: 7 dias). Se o tratamento termina antes, não há aviso. |
| Dieta prescrita | Painel > Alimentação | Refeições com horário, dias, ingredientes e quantidades, valor nutricional, modo de preparo e foto. |
| Estoque de ingredientes | Painel > Alimentação e Cuidado do dia | Depois de cada preparo, a profissional informa quanto sobrou. O consumo diário vem da dieta, e o aviso de compra sai com a antecedência escolhida (padrão: 3 dias). |
| Fichas de pessoas e contatos | Painel > Pessoas e contatos | Família, profissionais de apoio, saúde (médico, fisioterapeuta, nutricionista), cursos, esportes e fornecedores. Cada ficha tem foto, WhatsApp, e-mail, endereço, especialidades e "para conversar". A Companheira usa esse último campo. |
| Histórico e relatos | Ficha da pessoa e Painel > Histórico | Doses, preparos, ocorrências, medições, cadastros, recados e memórias, com data, hora e autor. Notas em texto, áudio (gravado no aparelho) ou vídeo. |
| Agenda de atividades e consultas | Painel > Agenda | Hora, local, duração, tempo para se arrumar e tempo de deslocamento. A Vilma recebe um aviso para se arrumar e outro para sair, no aparelho, na TV e por notificação. |
| Agenda de apoio | Painel > Agenda de apoio | Data, horário e pessoas na casa, com repetição semanal. Mostra os horários sem ninguém. A Vilma vê quem está com ela, e a Companheira também sabe. |
| Limites de alerta | Painel > Limites e alertas | Prazo para confirmar remédio e atividade, e mínimo e máximo de cada medição. O app não sugere valores: os limites devem ser combinados com o médico. |
| Revisão das memórias | Painel > Memórias | O que os familiares enviam fica "Aguardando revisão" até um filho aprovar. Antes disso, a Companheira não usa. Aceita foto ou vídeo. |

## Painéis de cada pessoa

- **Vilma (celular, tablet) e Modo TV** mostram as mesmas informações: o remédio da hora, com as fotos da embalagem e do comprimido; o Mimo; a programação do dia; as refeições previstas, com foto; e a agenda dos próximos 7 dias, com quem estará com ela e as atividades, o local e a hora de sair.
- **Profissionais de apoio e familiares que ficam com a Vilma** abrem o "Cuidado do dia". Ali registram o início e o fim do turno, confirmam os remédios (com as fotos), registram o preparo das refeições e gravam relatos em texto, áudio ou vídeo. Os turnos aparecem no Histórico e na ficha da pessoa.
- **Conversa com o Mimo**: "Terminar conversa" encerra e volta ao início. "Nova conversa" encerra a atual e o Mimo começa outra. A conversa encerrada não entra mais no que o Mimo considera, mas o que ele aprendeu sobre a Vilma continua guardado.
