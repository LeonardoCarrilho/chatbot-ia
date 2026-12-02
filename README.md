# 🤖 ChatBot com IA

[![Testes](https://github.com/LeonardoCarrilho/chatbot-ia/actions/workflows/ci.yml/badge.svg)](https://github.com/LeonardoCarrilho/chatbot-ia/actions/workflows/ci.yml)

Chat com inteligência artificial: front-end em **React**, back-end em **Node.js + Express** e respostas do **Google Gemini**.

🔗 **Ao vivo:** https://chatbot-ia-amber.vercel.app

```
React (web)  →  Express (server)  →  API do Gemini
```
A chave da API fica só no servidor; o navegador nunca a vê.

## Funcionalidades
- Conversa com histórico (a IA lembra do contexto)
- Indicador de "digitando", rolagem automática e sugestões de perguntas
- Enter envia, Shift+Enter quebra linha
- Validação das mensagens, limite de requisições por IP e erros sem expor detalhes internos
- Testes do servidor com `node:test` e IA simulada (`cd server && npm test`)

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
Os testes usam uma IA simulada, sem chamar o Gemini nem gastar cota. Rodam a cada push no GitHub Actions.

## Variáveis de ambiente
Veja `server/.env.example`: `GEMINI_API_KEY` (obrigatória), `GEMINI_MODEL`, `PORT` e `WEB_ORIGIN`.

## Limitações conhecidas
- A conversa fica só na página aberta e se perde ao recarregar; nada é salvo no servidor.
- Se o Gemini e o modelo reserva estiverem indisponíveis, a mensagem não é guardada para nova tentativa.
- Não há medição da qualidade das respostas (conjunto de avaliação) nem autenticação.
- O limite de requisições por IP fica em memória e recomeça a cada nova instância serverless.

Projeto do módulo bônus de projetos full stack do curso Full Stack Turbo (TipsCode).

## Deploy na Vercel
O arquivo `vercel.json` e a pasta `api/` fazem o projeto rodar como função serverless na Vercel. Na Vercel, configure `GEMINI_API_KEY` nas variáveis de ambiente do projeto.
