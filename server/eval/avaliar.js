// Avalia a triagem contra mensagens classificadas à mão (eval/mensagens.json).
// Serve para comparar prompts e modelos com números, não com impressão:
//   npm run eval                                        -> modelo de GEMINI_MODEL (ou o padrão)
//   GEMINI_MODEL=gemini-flash-lite-latest npm run eval  -> compara outro modelo
// Mede UM modelo por vez: o modelo reserva fica desligado, senão o resultado
// misturaria dois modelos sem dizer qual respondeu cada mensagem.
// O resultado é gravado em eval/resultado-<modelo>.md.
import fs from "node:fs";
import { pontuar, relatorio } from "./pontuacao.js";
import { criarServicos } from "../servicos.js";

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PAUSA_MS = Number(process.env.EVAL_PAUSA_MS ?? 4500); // ~13 pedidos por minuto, abaixo do limite gratuito

// Limite por minuto: o Gemini diz quanto esperar ("retry in 12.2s"). Limite
// diário: a espera é de horas, então a avaliação para e avisa.
function esperaSugerida(mensagem) {
  const m = /retry in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i.exec(mensagem);
  if (!m) return null;
  return ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 1000;
}

async function principal() {
  const modelo = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const gabarito = JSON.parse(fs.readFileSync(new URL("./mensagens.json", import.meta.url), "utf8"));
  const { classificar } = await criarServicos({ ...process.env, GEMINI_MODEL: modelo, GEMINI_RESERVA: "", DATABASE_URL: "" });
  const respostas = [];
  let interrompida = null;

  for (const [i, g] of gabarito.entries()) {
    for (let tentativa = 1; ; tentativa++) {
      try {
        respostas.push(await classificar(g.texto));
        break;
      } catch (e) {
        const espera = esperaSugerida(e.message);
        if (espera !== null && espera > 120_000) {
          interrompida = `cota diária do modelo esgotada na mensagem ${i + 1}`;
          break;
        }
        if (espera !== null && tentativa <= 3) {
          await esperar(espera + 1000);
          continue;
        }
        respostas.push({ falha: e.message.split("\n")[0].slice(0, 160) });
        break;
      }
    }
    if (interrompida) break;
    process.stdout.write(`\r${i + 1}/${gabarito.length}`);
    await esperar(PAUSA_MS);
  }

  if (interrompida) {
    console.log(`\n\nAvaliação interrompida: ${interrompida}. Nada foi gravado; tente de novo amanhã ou com outro modelo.`);
    process.exitCode = 1;
    return;
  }
  const r = pontuar(gabarito, respostas);
  const texto = relatorio(r, { modelo, data: new Date().toISOString().slice(0, 10) });
  const arquivo = `resultado-${modelo}.md`;
  fs.writeFileSync(new URL(`./${arquivo}`, import.meta.url), texto);
  console.log(`\n\n${modelo} · Categoria: ${r.categoria}% · Prioridade: ${r.prioridade}% · Ambas: ${r.ambas}% · Falhas: ${r.falhas}`);
  console.log(`Detalhes em eval/${arquivo}`);
}

await principal();
