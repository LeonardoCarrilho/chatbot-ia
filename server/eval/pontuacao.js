// Pontuação da avaliação: compara as respostas da IA com o gabarito.
import { CATEGORIAS } from "../triagem.js";

// Compara as respostas com o gabarito. Uma falha da IA conta como erro.
export function pontuar(gabarito, respostas) {
  const total = gabarito.length;
  let categoria = 0, prioridade = 0, ambas = 0, falhas = 0;
  const confusao = Object.fromEntries(CATEGORIAS.map((c) => [c, Object.fromEntries([...CATEGORIAS, "falha"].map((d) => [d, 0]))]));
  const erros = [];
  gabarito.forEach((g, i) => {
    const r = respostas[i];
    if (!r || r.falha) {
      falhas++;
      confusao[g.categoria].falha++;
      erros.push({ texto: g.texto, esperado: `${g.categoria}/${g.prioridade}`, obtido: `falha: ${r?.falha ?? "sem resposta"}` });
      return;
    }
    const okC = r.categoria === g.categoria, okP = r.prioridade === g.prioridade;
    categoria += okC; prioridade += okP; ambas += okC && okP;
    confusao[g.categoria][r.categoria]++;
    if (!okC || !okP) erros.push({ texto: g.texto, esperado: `${g.categoria}/${g.prioridade}`, obtido: `${r.categoria}/${r.prioridade}` });
  });
  const pct = (n) => Math.round((n / total) * 1000) / 10;
  return { total, falhas, categoria: pct(categoria), prioridade: pct(prioridade), ambas: pct(ambas), confusao, erros };
}

export function relatorio(r, { modelo, data }) {
  const linhas = [
    `# Avaliação da triagem`,
    ``,
    `Modelo: \`${modelo}\` · ${data} · ${r.total} mensagens · ${r.falhas} falhas da IA`,
    ``,
    `| Métrica | Acerto |`,
    `|---|---|`,
    `| Categoria | ${r.categoria}% |`,
    `| Prioridade | ${r.prioridade}% |`,
    `| Categoria e prioridade | ${r.ambas}% |`,
    ``,
    `## Matriz de confusão (linha = esperado, coluna = obtido)`,
    ``,
    `| | ${[...CATEGORIAS, "falha"].join(" | ")} |`,
    `|---|${[...CATEGORIAS, "falha"].map(() => "---").join("|")}|`,
    ...CATEGORIAS.map((c) => `| **${c}** | ${[...CATEGORIAS, "falha"].map((d) => r.confusao[c][d]).join(" | ")} |`),
    ``,
    `## Erros`,
    ``,
    ...(r.erros.length ? r.erros.map((e) => `- "${e.texto}": esperado ${e.esperado}, obtido ${e.obtido}`) : ["Nenhum."]),
    ``,
  ];
  return linhas.join("\n");
}
