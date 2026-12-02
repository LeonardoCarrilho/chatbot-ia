import { criarApp } from "./app.js";
import { criarServicos } from "./servicos.js";

const servicos = await criarServicos();
const porta = process.env.PORT || 3001;

criarApp({ ...servicos, origem: process.env.WEB_ORIGIN || "http://localhost:5173" })
  .listen(porta, () => console.log(`Servidor do chatbot em http://localhost:${porta} (atendimentos: ${servicos.atendimentos.tipo})`));
