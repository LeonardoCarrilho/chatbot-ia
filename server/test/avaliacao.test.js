// O conjunto de avaliação e a pontuação. A IA real só roda com `npm run eval`.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CATEGORIAS, PRIORIDADES } from "../triagem.js";
import { pontuar, relatorio } from "../eval/pontuacao.js";

const gabarito = JSON.parse(fs.readFileSync(new URL("../eval/mensagens.json", import.meta.url), "utf8"));

test("gabarito tem 50 mensagens válidas, 10 por categoria, sem repetição", () => {
  assert.equal(gabarito.length, 50);
  for (const g of gabarito) {
    assert.ok(CATEGORIAS.includes(g.categoria), g.texto);
    assert.ok(PRIORIDADES.includes(g.prioridade), g.texto);
  }
  for (const c of CATEGORIAS) assert.equal(gabarito.filter((g) => g.categoria === c).length, 10, c);
  assert.equal(new Set(gabarito.map((g) => g.texto)).size, 50);
});

test("pontua acertos, erros e falhas da IA", () => {
  const amostra = gabarito.slice(0, 4);
  const respostas = [
    { categoria: amostra[0].categoria, prioridade: amostra[0].prioridade }, // acerto total
    { categoria: amostra[1].categoria, prioridade: "alta" === amostra[1].prioridade ? "baixa" : "alta" }, // só categoria
    { categoria: "outros", prioridade: amostra[2].prioridade }, // só prioridade
    { falha: "IA indisponível" },
  ];
  const r = pontuar(amostra, respostas);
  assert.equal(r.categoria, 50);
  assert.equal(r.prioridade, 50);
  assert.equal(r.ambas, 25);
  assert.equal(r.falhas, 1);
  assert.equal(r.erros.length, 3);
  assert.equal(r.confusao.financeiro.outros, 1);
  assert.equal(r.confusao.financeiro.falha, 1);
  const md = relatorio(r, { modelo: "modelo-teste", data: "2026-12-02" });
  assert.match(md, /Categoria \| 50%/);
  assert.match(md, /modelo-teste/);
});
