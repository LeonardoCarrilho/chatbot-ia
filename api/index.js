// Função serverless da Vercel: expõe o servidor do chat e da triagem em /api/*.
import express from "express";
import { criarApp } from "../server/app.js";
import { criarServicos } from "../server/servicos.js";

const servicos = await criarServicos();
const app = express();
app.set("trust proxy", true); // IP real do visitante para o limite de mensagens
app.use("/api", criarApp({ ...servicos, origem: process.env.WEB_ORIGIN || false, limite: 10 }));

export default app;
