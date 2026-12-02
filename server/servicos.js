// Monta as dependências reais (Gemini e armazenamento) a partir das variáveis
// de ambiente. Usado pelo servidor local e pela função da Vercel.
import { criarGemini } from "./gemini.js";
import { criarTriador, INSTRUCAO_TRIAGEM, CONFIGURACAO } from "./triagem.js";
import { conectarAtendimentos } from "./atendimentos.js";

export async function criarServicos(env = process.env) {
  const base = { chave: env.GEMINI_API_KEY, modelo: env.GEMINI_MODEL || undefined };
  const responder = criarGemini(base);
  const classificar = criarTriador(criarGemini({ ...base, instrucao: INSTRUCAO_TRIAGEM, configuracao: CONFIGURACAO }));
  const atendimentos = await conectarAtendimentos(env);
  return { responder, classificar, atendimentos };
}
