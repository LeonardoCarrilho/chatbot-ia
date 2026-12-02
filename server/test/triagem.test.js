// Triagem de atendimento: validação da resposta da IA, falhas e reprocessamento.
// A IA é sempre simulada: nenhum teste chama o Gemini.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { newDb } from "pg-mem";
import { criarApp } from "../app.js";
import { criarTriador, validarTriagem, RespostaInvalida } from "../triagem.js";
import { atendimentosEmMemoria, atendimentosPostgres } from "../atendimentos.js";
import { criarGemini } from "../gemini.js";

const valido = {
  categoria: "financeiro",
  prioridade: "alta",
  assunto: "Cobrança duplicada no cartão",
  resposta_sugerida: "Sentimos muito pelo transtorno. Vamos verificar a cobrança e retornamos em breve.",
};
const json = (o) => JSON.stringify(o);
const indisponivel = () => Object.assign(new Error("[modelo] high demand"), { status: 503, sobrecarga: true });

// IA simulada que devolve, em ordem, as respostas da lista (texto ou erro).
function iaRoteirizada(...respostas) {
  const chamadas = [];
  const gerar = async (mensagens) => {
    chamadas.push(mensagens);
    const r = respostas.length > 1 ? respostas.shift() : respostas[0];
    if (r instanceof Error) throw r;
    return r;
  };
  return { gerar, chamadas };
}

async function subir({ gerar, atendimentos = atendimentosEmMemoria() }) {
  const app = criarApp({ responder: async () => "x", classificar: criarTriador(gerar), atendimentos, limite: 1000 });
  const servidor = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const pedir = async (metodo, caminho, corpo) => {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: corpo && JSON.stringify(corpo),
    });
    return { status: r.status, json: await r.json() };
  };
  return { pedir, fechar: () => servidor.close() };
}

describe("validarTriagem", () => {
  test("aceita a resposta no formato combinado e limpa espaços", () => {
    const { dados } = validarTriagem(json({ ...valido, assunto: "  Cobrança duplicada  " }));
    assert.equal(dados.assunto, "Cobrança duplicada");
    assert.equal(dados.categoria, "financeiro");
  });

  test("aceita JSON embrulhado em bloco de código", () => {
    assert.ok(validarTriagem("```json\n" + json(valido) + "\n```").dados);
  });

  test("recusa texto que não é JSON", () => {
    assert.match(validarTriagem("Claro! A categoria é financeiro.").erro, /JSON válido/);
  });

  test("recusa categoria e prioridade fora da lista", () => {
    const { erro } = validarTriagem(json({ ...valido, categoria: "billing", prioridade: "urgente" }));
    assert.match(erro, /categoria inválida/);
    assert.match(erro, /prioridade inválida/);
  });

  test("recusa campos ausentes, vazios ou longos demais", () => {
    assert.match(validarTriagem(json({ ...valido, assunto: "" })).erro, /assunto/);
    assert.match(validarTriagem(json({ ...valido, resposta_sugerida: "x".repeat(1300) })).erro, /resposta_sugerida/);
    assert.match(validarTriagem(json([valido])).erro, /objeto/);
  });
});

describe("criarTriador", () => {
  test("tenta de novo quando a resposta vem fora do formato", async () => {
    const ia = iaRoteirizada("isto não é json", json(valido));
    assert.deepEqual(await criarTriador(ia.gerar)("Fui cobrado duas vezes"), valido);
    assert.equal(ia.chamadas.length, 2);
  });

  test("desiste depois de duas respostas inválidas", async () => {
    const ia = iaRoteirizada(json({ ...valido, categoria: "x" }));
    await assert.rejects(criarTriador(ia.gerar)("Fui cobrado duas vezes"), RespostaInvalida);
    assert.equal(ia.chamadas.length, 2);
  });

  test("pede ao Gemini resposta em JSON com esquema e temperatura zero", async () => {
    let corpo;
    const fetchFalso = async (url, op) => {
      corpo = JSON.parse(op.body);
      return new Response(json({ candidates: [{ content: { parts: [{ text: json(valido) }] } }] }), { status: 200 });
    };
    const { CONFIGURACAO, INSTRUCAO_TRIAGEM } = await import("../triagem.js");
    const gemini = criarGemini({ chave: "k", fetchFn: fetchFalso, instrucao: INSTRUCAO_TRIAGEM, configuracao: CONFIGURACAO });
    assert.deepEqual(await criarTriador(gemini)("Fui cobrado duas vezes"), valido);
    assert.equal(corpo.generationConfig.responseMimeType, "application/json");
    assert.equal(corpo.generationConfig.temperature, 0);
    assert.deepEqual(corpo.generationConfig.responseSchema.properties.categoria.enum.length, 5);
    assert.match(corpo.systemInstruction.parts[0].text, /triagem/);
  });
});

describe("API de atendimentos", () => {
  test("grava, classifica e lista o atendimento", async () => {
    const { pedir, fechar } = await subir({ gerar: iaRoteirizada(json(valido)).gerar });
    const r = await pedir("POST", "/atendimentos", { texto: "Fui cobrado duas vezes este mês" });
    assert.equal(r.status, 201);
    assert.equal(r.json.atendimento.status, "classificado");
    assert.equal(r.json.atendimento.categoria, "financeiro");
    const lista = await pedir("GET", "/atendimentos?status=classificado");
    assert.equal(lista.json.length, 1);
    assert.equal(lista.json[0].texto, "Fui cobrado duas vezes este mês");
    fechar();
  });

  test("valida o texto e o filtro", async () => {
    const { pedir, fechar } = await subir({ gerar: iaRoteirizada(json(valido)).gerar });
    assert.equal((await pedir("POST", "/atendimentos", { texto: "oi" })).status, 400);
    assert.equal((await pedir("POST", "/atendimentos", { texto: "x".repeat(2001) })).status, 400);
    assert.equal((await pedir("POST", "/atendimentos", {})).status, 400);
    assert.equal((await pedir("GET", "/atendimentos?status=qualquer")).status, 400);
    fechar();
  });

  test("com a IA fora do ar, a mensagem não se perde: fica pendente com o motivo", async () => {
    const { pedir, fechar } = await subir({ gerar: iaRoteirizada(indisponivel()).gerar });
    const r = await pedir("POST", "/atendimentos", { texto: "Não consigo entrar na minha conta" });
    assert.equal(r.status, 202);
    assert.match(r.json.aviso, /pendente/);
    assert.equal(r.json.atendimento.status, "pendente");
    assert.match(r.json.atendimento.ultimo_erro, /indisponível/);
    assert.equal(r.json.atendimento.tentativas, 1);
    assert.equal((await pedir("GET", "/atendimentos?status=pendente")).json.length, 1);
    fechar();
  });

  test("resposta inválida da IA também deixa pendente, sem dados inventados", async () => {
    const { pedir, fechar } = await subir({ gerar: iaRoteirizada("não sei classificar").gerar });
    const r = await pedir("POST", "/atendimentos", { texto: "Quero cancelar minha assinatura" });
    assert.equal(r.status, 202);
    assert.equal(r.json.atendimento.categoria, null);
    assert.match(r.json.atendimento.ultimo_erro, /fora do formato/);
    fechar();
  });

  test("quando a IA volta, o reprocessamento classifica os pendentes", async () => {
    const ia = iaRoteirizada(indisponivel(), indisponivel(), json(valido));
    const { pedir, fechar } = await subir({ gerar: ia.gerar });
    await pedir("POST", "/atendimentos", { texto: "Fui cobrado duas vezes" });
    await pedir("POST", "/atendimentos", { texto: "Cobraram em dobro de novo" });
    const r = await pedir("POST", "/atendimentos/reprocessar");
    assert.deepEqual(r.json, { tentados: 2, classificados: 2, falhas: 0, pendentes: 0 });
    const [a] = (await pedir("GET", "/atendimentos")).json;
    assert.equal(a.status, "classificado");
    assert.equal(a.tentativas, 2);
    assert.equal(a.ultimo_erro, null);
    fechar();
  });

  test("reprocessamento para no primeiro erro de indisponibilidade", async () => {
    const ia = iaRoteirizada(indisponivel());
    const { pedir, fechar } = await subir({ gerar: ia.gerar });
    for (const t of ["Mensagem um", "Mensagem dois", "Mensagem três"]) await pedir("POST", "/atendimentos", { texto: t });
    ia.chamadas.length = 0;
    const r = await pedir("POST", "/atendimentos/reprocessar");
    assert.equal(r.json.tentados, 1);
    assert.equal(r.json.pendentes, 3);
    assert.equal(ia.chamadas.length, 1);
    fechar();
  });

  test("encaminhamento manual define categoria e não é sobrescrito pela IA", async () => {
    const ia = iaRoteirizada(indisponivel(), json(valido));
    const { pedir, fechar } = await subir({ gerar: ia.gerar });
    const { atendimento } = (await pedir("POST", "/atendimentos", { texto: "Problema com a conta" })).json;
    const m = await pedir("PATCH", `/atendimentos/${atendimento.id}`, { categoria: "acesso", prioridade: "media" });
    assert.equal(m.status, 200);
    assert.equal(m.json.atendimento.status, "manual");
    const r = await pedir("POST", "/atendimentos/reprocessar");
    assert.equal(r.json.tentados, 0);
    const [a] = (await pedir("GET", "/atendimentos")).json;
    assert.equal(a.categoria, "acesso");
    assert.equal((await pedir("PATCH", "/atendimentos/999", { categoria: "acesso", prioridade: "media" })).status, 404);
    assert.equal((await pedir("PATCH", `/atendimentos/${a.id}`, { categoria: "x", prioridade: "media" })).status, 400);
    fechar();
  });
});

describe("armazenamento", () => {
  test("pendente reservado não é pego por outro reprocessamento ao mesmo tempo", async () => {
    let agora = 1_000;
    const repo = atendimentosEmMemoria({ agora: () => agora });
    await repo.criar("Mensagem pendente");
    assert.equal((await repo.reservarPendentes(5)).length, 1);
    assert.equal((await repo.reservarPendentes(5)).length, 0);
    agora += 61_000; // a reserva expira se o processamento morrer no meio
    assert.equal((await repo.reservarPendentes(5)).length, 1);
  });

  test("implementação PostgreSQL (banco em memória) segue o mesmo fluxo", async () => {
    const { Pool } = newDb().adapters.createPg();
    const repo = atendimentosPostgres(new Pool());
    const a = await repo.criar("Fui cobrado duas vezes");
    assert.equal(a.status, "pendente");
    assert.equal((await repo.registrarFalha(a.id, "IA indisponível")).tentativas, 1);
    const [reservado] = await repo.reservarPendentes(5);
    assert.equal(reservado.id, a.id);
    const c = await repo.classificar(a.id, valido);
    assert.equal(c.status, "classificado");
    assert.equal(c.ultimo_erro, null);
    assert.equal(await repo.classificar(a.id, valido), null); // só classifica pendentes
    assert.equal((await repo.encaminhar(a.id, { categoria: "acesso", prioridade: "baixa" })).status, "manual");
    assert.equal((await repo.listar({ status: "manual" })).length, 1);
    assert.equal(await repo.obter(999), null);
  });
});
