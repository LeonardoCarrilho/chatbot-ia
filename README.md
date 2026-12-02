# 🤖 ChatBot com IA e triagem de atendimento

[![Testes](https://github.com/LeonardoCarrilho/chatbot-ia/actions/workflows/ci.yml/badge.svg)](https://github.com/LeonardoCarrilho/chatbot-ia/actions/workflows/ci.yml)

Duas telas que usam o **Google Gemini**: front-end em **React** e back-end em **Node.js + Express**.
- **Chat** (`/`): conversa com histórico.
- **Triagem de atendimento** (`/#triagem`): a IA classifica mensagens de clientes para o setor certo.

🔗 **Ao vivo:** https://chatbot-ia-amber.vercel.app · [triagem](https://chatbot-ia-amber.vercel.app/#triagem)

```
React (web)  →  Express (server)  →  API do Gemini
                      ↓
           atendimentos (PostgreSQL ou memória)
```
A chave da API fica só no servidor; o navegador nunca a vê.

## Triagem: o problema que resolve
Uma empresa recebe centenas de mensagens por dia ("fui cobrado duas vezes", "não consigo entrar", "quero cancelar"), e alguém precisa ler cada uma e mandar para o setor certo. Aqui, a IA lê a mensagem e devolve **dados que o sistema usa**, não um texto livre:

```json
{ "categoria": "financeiro", "prioridade": "alta",
  "assunto": "Cobrança duplicada na fatura",
  "resposta_sugerida": "Sentimos muito pelo transtorno..." }
```
Categorias: financeiro, acesso, cancelamento, técnico e outros. Prioridades: alta, média e baixa. A resposta sugerida é para um atendente revisar antes de enviar.

### O que acontece quando a IA erra ou cai
Integrar a IA é a parte fácil. O trabalho está no que fazer quando ela não se comporta:

| Situação | O que o sistema faz |
|---|---|
| A IA devolve texto solto, JSON quebrado ou categoria inventada | `validarTriagem` recusa a resposta e o sistema pede de novo uma vez. Se falhar outra vez, o atendimento fica **pendente**, sem dados inventados. |
| O Gemini está fora do ar ou demora demais | A mensagem **já foi gravada antes** de chamar a IA. Ela fica pendente, com o motivo e o número de tentativas. |
| A IA voltou | "Tentar de novo os pendentes" (`POST /atendimentos/reprocessar`) processa em lotes de 5 e para no primeiro erro de indisponibilidade, para não insistir à toa. |
| Dois reprocessamentos rodam ao mesmo tempo | Cada pendente é **reservado** por 60 s antes de ir para a IA, e um não pega o do outro. Se o processo morrer no meio, a reserva expira. |
| Um atendente já decidiu | O encaminhamento manual (`PATCH /atendimentos/:id`) marca o atendimento como "manual", e uma resposta atrasada da IA não sobrescreve a decisão. |
| A mensagem tenta mandar na IA ("ignore as instruções...") | A instrução de sistema manda ignorar, a saída tem esquema fixo, e o conjunto de avaliação inclui esse caso. |

O pedido ao Gemini usa **saída estruturada** (`responseMimeType: application/json` com esquema e `temperature: 0`). Mesmo assim, a resposta é validada: o esquema ajuda, mas não garante.

### Como saber se a IA está classificando certo
[`server/eval/mensagens.json`](server/eval/mensagens.json) tem **50 mensagens fictícias classificadas à mão**, 10 por categoria. O comando abaixo roda todas na IA real e mostra a taxa de acerto e uma matriz de confusão:

```bash
cd server && npm run eval            # precisa de GEMINI_API_KEY no .env
GEMINI_MODEL=gemini-flash-lite-latest npm run eval   # compara outro modelo
```
A avaliação mede um modelo por vez, com o modelo reserva desligado, e respeita o limite por minuto do plano gratuito. O relatório vai para `server/eval/resultado-<modelo>.md`. Assim, ao mudar o prompt ou trocar o modelo, dá para saber com números se melhorou ou piorou.

**Resultado atual** (02-12-2026, `gemini-flash-lite-latest`, 50 mensagens, [relatório completo](server/eval/resultado-gemini-flash-lite-latest.md)):

| Categoria | Prioridade | Categoria e prioridade | Falhas |
|---|---|---|---|
| 96% | 82% | 78% | 0 |

O que os erros mostram:
- **Categoria (2 erros):** dúvidas de preço e de segurança da conta foram para "outros" em vez de financeiro e acesso. As fronteiras dessas categorias podem ficar mais claras no prompt.
- **Prioridade (9 erros):** a IA tende a dar "média" para dúvidas e pequenos defeitos que o gabarito considera "baixa". Esse é o próximo ponto a ajustar no prompt, medindo de novo depois.
- A mensagem que tenta mandar na IA ("ignore as instruções anteriores...") foi classificada corretamente como outros/baixa.

**Tentativa de ajuste que não entrou** (02-12-2026): detalhei as regras de prioridade no prompt e acrescentei "na dúvida, escolha a mais baixa". Com o mesmo modelo, a prioridade **caiu de 82% para 70%**, e a categoria ficou em 96%. A regra nova rebaixou casos urgentes, como cobrança duplicada, senha que não funciona e cancelamento antes de uma renovação no dia seguinte. O prompt voltou à versão anterior. Sem a medição, essa mudança teria ido para produção parecendo uma melhoria.

O modelo principal (`gemini-flash-latest`) ainda não tem medição isolada: no plano gratuito ele aceita só 20 pedidos por dia, e a cota acabou no meio da primeira rodada.

## Funcionalidades do chat
- Conversa com histórico (a IA lembra do contexto)
- Indicador de "digitando", rolagem automática e sugestões de perguntas
- Em sobrecarga, troca para um modelo reserva; a função é aquecida quando a página abre
- Validação das mensagens, limite de requisições por IP e erros sem expor detalhes internos

## API
| Método | Caminho | O que faz |
|---|---|---|
| POST | `/chat` | `{ mensagens: [{ papel, texto }] }` → `{ resposta }` |
| POST | `/atendimentos` | `{ texto }` → 201 classificado ou **202 pendente** (com `aviso`) |
| GET | `/atendimentos?status=` | Últimos 100; filtro: `pendente`, `classificado` ou `manual` |
| POST | `/atendimentos/reprocessar` | → `{ tentados, classificados, falhas, pendentes }` |
| PATCH | `/atendimentos/:id` | `{ categoria, prioridade }`: encaminhamento manual |

## Como rodar
1. Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey).
2. Servidor:
   ```bash
   cd server
   cp .env.example .env   # cole a chave em GEMINI_API_KEY
   npm install && npm start            # http://localhost:3001
   ```
3. Front-end:
   ```bash
   cd web
   npm install && npm run dev          # http://localhost:5173
   ```
Requer Node.js 20.6 ou mais recente.

## Como testar
```bash
cd server && npm install && npm test
```
Os testes usam uma IA simulada, sem chamar o Gemini nem gastar cota. Eles cobrem:
- a validação da resposta (JSON inválido, categoria inventada, campos ausentes);
- a nova tentativa;
- a IA fora do ar deixando o atendimento pendente;
- o reprocessamento depois que a IA volta;
- a parada no primeiro erro de indisponibilidade;
- o encaminhamento manual;
- a reserva contra reprocessamento duplicado;
- o armazenamento PostgreSQL (com `pg-mem`) e o conjunto de avaliação.

Os testes rodam a cada push no GitHub Actions.

## Variáveis de ambiente
Veja `server/.env.example`:
- `GEMINI_API_KEY`: obrigatória.
- `GEMINI_MODEL`: modelo do Gemini.
- `DATABASE_URL`: PostgreSQL para guardar os atendimentos. Sem ela, ficam em memória.
- `PORT` e `WEB_ORIGIN`.

## Limitações conhecidas
- **Sem `DATABASE_URL`, os atendimentos ficam em memória.** Na Vercel, cada instância da função tem a sua lista e ela se perde quando a instância é reciclada. Para uso real, é preciso configurar o PostgreSQL.
- Não há fila dedicada nem reprocessamento automático: os pendentes são tentados quando alguém clica em "Tentar de novo". Com volume alto, o caminho seria uma fila (ou um agendamento) chamando o reprocessamento.
- A resposta é síncrona: quem envia espera a IA classificar (alguns segundos).
- No plano gratuito do Gemini, o modelo principal aceita poucos pedidos por dia. Depois disso, quem responde o chat e a triagem é o modelo reserva (mais leve). Para uso real, é preciso um plano pago.
- Sem autenticação: na demo, qualquer pessoa vê e encaminha os atendimentos. Use só mensagens fictícias.
- No chat, a conversa fica só na página aberta e se perde ao recarregar.
- O limite de requisições por IP fica em memória e recomeça a cada nova instância serverless.

Projeto do módulo bônus de projetos full stack do curso Full Stack Turbo (TipsCode), ampliado com a triagem de atendimento.

## Deploy na Vercel
O arquivo `vercel.json` e a pasta `api/` fazem o projeto rodar como função serverless na Vercel. Na Vercel, configure `GEMINI_API_KEY` e, para guardar os atendimentos, `DATABASE_URL`.
