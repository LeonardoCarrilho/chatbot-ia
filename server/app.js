import express from "express";
import cors from "cors";
import { CATEGORIAS, PRIORIDADES, RespostaInvalida } from "./triagem.js";

const MAX_MENSAGENS = 30;
const MAX_CARACTERES = 4000;

// Limite simples por IP: N requisições por minuto (protege a chave de uso abusivo).
function limitador(maximo = 20, janelaMs = 60_000) {
  const acessos = new Map();
  return (req, res, next) => {
    const agora = Date.now();
    const lista = (acessos.get(req.ip) || []).filter((t) => agora - t < janelaMs);
    if (lista.length >= maximo) return res.status(429).json({ erro: "Muitas mensagens. Aguarde um minuto." });
    lista.push(agora);
    acessos.set(req.ip, lista);
    next();
  };
}

export function validarMensagens(mensagens) {
  if (!Array.isArray(mensagens) || mensagens.length === 0) return "Envie ao menos uma mensagem.";
  if (mensagens.length > MAX_MENSAGENS) return "Conversa longa demais. Comece uma nova.";
  for (const m of mensagens) {
    if (!m || !["usuario", "bot"].includes(m.papel) || typeof m.texto !== "string" || !m.texto.trim()) {
      return "Formato de mensagem inválido.";
    }
    if (m.texto.length > MAX_CARACTERES) return `Cada mensagem pode ter até ${MAX_CARACTERES} caracteres.`;
  }
  if (mensagens.at(-1).papel !== "usuario") return "A última mensagem deve ser do usuário.";
  return null;
}

const TEXTO_MIN = 5;
const TEXTO_MAX = 2000;
const LOTE_REPROCESSAMENTO = 5;

// Motivo legível para guardar no atendimento quando a IA falha.
function motivoDaFalha(e) {
  if (e instanceof RespostaInvalida) return e.message;
  if (e.sobrecarga) return "IA indisponível no momento (sobrecarga ou sem resposta).";
  return "Falha ao falar com a IA.";
}

// Rotas da triagem de atendimento.
function rotasDeAtendimento(app, { atendimentos, classificar, limite }) {
  const rota = (fn) => (req, res, next) => fn(req, res).catch(next);

  // Tenta classificar um atendimento já gravado. Nunca lança: se a IA falhar,
  // o atendimento continua pendente, com o motivo registrado.
  async function processar(a) {
    try {
      const dados = await classificar(a.texto);
      return (await atendimentos.classificar(a.id, dados)) ?? (await atendimentos.obter(a.id));
    } catch (e) {
      console.error(`Triagem do atendimento ${a.id} falhou:`, e.message);
      return (await atendimentos.registrarFalha(a.id, motivoDaFalha(e))) ?? (await atendimentos.obter(a.id));
    }
  }

  app.get("/atendimentos", rota(async (req, res) => {
    const { status } = req.query;
    if (status && !["pendente", "classificado", "manual"].includes(status)) {
      return res.status(400).json({ erro: "status deve ser pendente, classificado ou manual." });
    }
    res.json(await atendimentos.listar({ status }));
  }));

  app.post("/atendimentos", limitador(limite), rota(async (req, res) => {
    const texto = typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
    if (texto.length < TEXTO_MIN || texto.length > TEXTO_MAX) {
      return res.status(400).json({ erro: `A mensagem deve ter de ${TEXTO_MIN} a ${TEXTO_MAX} caracteres.` });
    }
    // 1) grava; 2) classifica. Se o passo 2 falhar, a mensagem já está salva.
    const atendimento = await processar(await atendimentos.criar(texto));
    if (atendimento.status === "pendente") {
      return res.status(202).json({
        atendimento,
        aviso: "Mensagem recebida. A IA não conseguiu classificar agora; ela fica pendente para nova tentativa ou encaminhamento manual.",
      });
    }
    res.status(201).json({ atendimento });
  }));

  // Tenta de novo os pendentes, em lotes pequenos. Se a IA continuar fora,
  // para no primeiro erro de indisponibilidade em vez de insistir no lote todo.
  app.post("/atendimentos/reprocessar", limitador(limite), rota(async (req, res) => {
    const reservados = await atendimentos.reservarPendentes(LOTE_REPROCESSAMENTO);
    let classificados = 0, falhas = 0;
    for (const a of reservados) {
      const r = await processar(a);
      if (r.status === "classificado") classificados++;
      else if (r.status === "pendente") {
        falhas++;
        if (/indisponível/.test(r.ultimo_erro ?? "")) break;
      }
    }
    const restantes = (await atendimentos.listar({ status: "pendente" })).length;
    res.json({ tentados: classificados + falhas, classificados, falhas, pendentes: restantes });
  }));

  // Encaminhamento manual: o atendente define (ou corrige) categoria e prioridade.
  app.patch("/atendimentos/:id", rota(async (req, res) => {
    const { categoria, prioridade } = req.body ?? {};
    if (!CATEGORIAS.includes(categoria) || !PRIORIDADES.includes(prioridade)) {
      return res.status(400).json({ erro: `categoria (${CATEGORIAS.join(", ")}) e prioridade (${PRIORIDADES.join(", ")}) são obrigatórias.` });
    }
    const a = await atendimentos.encaminhar(Number(req.params.id), { categoria, prioridade });
    if (!a) return res.status(404).json({ erro: "Atendimento não encontrado." });
    res.json({ atendimento: a });
  }));
}

export function criarApp({ responder, origem = "*", limite = 20, atendimentos, classificar }) {
  const app = express();
  app.use(cors({ origin: origem }));
  app.use(express.json({ limit: "200kb" }));

  app.get("/saude", (req, res) => res.json({ ok: true }));

  app.post("/chat", limitador(limite), async (req, res) => {
    const erro = validarMensagens(req.body?.mensagens);
    if (erro) return res.status(400).json({ erro });
    try {
      res.json({ resposta: await responder(req.body.mensagens) });
    } catch (e) {
      console.error("Erro na IA:", e.message);
      if (e.sobrecarga) {
        return res.status(503).json({ erro: "A IA está com muita demanda agora. Tente de novo em alguns segundos." });
      }
      res.status(502).json({ erro: "Não consegui falar com a IA agora. Tente novamente." });
    }
  });

  if (atendimentos && classificar) rotasDeAtendimento(app, { atendimentos, classificar, limite });

  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ erro: "JSON inválido." });
    console.error(err);
    res.status(500).json({ erro: "Erro interno no servidor." });
  });

  return app;
}
