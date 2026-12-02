// Avalia a triagem contra mensagens classificadas à mão (eval/mensagens.json).
// Serve para comparar prompts e modelos com números, não com impressão:
//   npm run eval                       -> usa GEMINI_API_KEY e GEMINI_MODEL do .env
//   GEMINI_MODEL=outro npm run eval    -> compara outro modelo
// O resultado também é gravado em eval/resultado.md.
import fs from "node:fs";
import { pontuar, relatorio } from "./pontuacao.js";
import { criarServicos } from "../servicos.js";

async function principal() {
  const gabarito = JSON.parse(fs.readFileSync(new URL("./mensagens.json", import.meta.url), "utf8"));
  const { classificar } = await criarServicos({ ...process.env, DATABASE_URL: "" });
  const respostas = [];
  for (const [i, g] of gabarito.entries()) {
    try {
      respostas.push(await classificar(g.texto));
    } catch (e) {
      respostas.push({ falha: e.message });
    }
    process.stdout.write(`\r${i + 1}/${gabarito.length}`);
    await new Promise((ok) => setTimeout(ok, Number(process.env.EVAL_PAUSA_MS ?? 1500))); // respeita o limite do plano gratuito
  }
  const r = pontuar(gabarito, respostas);
  const texto = relatorio(r, { modelo: process.env.GEMINI_MODEL || "gemini-flash-latest", data: new Date().toISOString().slice(0, 10) });
  fs.writeFileSync(new URL("./resultado.md", import.meta.url), texto);
  console.log(`\n\nCategoria: ${r.categoria}% · Prioridade: ${r.prioridade}% · Ambas: ${r.ambas}% · Falhas: ${r.falhas}`);
  console.log("Detalhes em eval/resultado.md");
}

await principal();
