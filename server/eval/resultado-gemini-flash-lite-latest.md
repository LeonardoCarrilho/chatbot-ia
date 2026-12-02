# Avaliação da triagem

Modelo: `gemini-flash-lite-latest` · 2026-12-02 · 50 mensagens · 0 falhas da IA

| Métrica | Acerto |
|---|---|
| Categoria | 96% |
| Prioridade | 82% |
| Categoria e prioridade | 78% |

## Matriz de confusão (linha = esperado, coluna = obtido)

| | financeiro | acesso | cancelamento | tecnico | outros | falha |
|---|---|---|---|---|---|---|
| **financeiro** | 9 | 0 | 0 | 0 | 1 | 0 |
| **acesso** | 0 | 9 | 0 | 0 | 1 | 0 |
| **cancelamento** | 0 | 0 | 10 | 0 | 0 | 0 |
| **tecnico** | 0 | 0 | 0 | 10 | 0 | 0 |
| **outros** | 0 | 0 | 0 | 0 | 10 | 0 |

## Erros

- "Qual a diferença de preço entre o plano mensal e o anual?": esperado financeiro/baixa, obtido outros/baixa
- "Quero mudar o e-mail que uso para entrar na plataforma.": esperado acesso/baixa, obtido acesso/media
- "Como ativo a verificação em duas etapas?": esperado acesso/baixa, obtido outros/baixa
- "Esqueci qual e-mail usei no cadastro, como recupero o acesso?": esperado acesso/media, obtido acesso/alta
- "Estou pensando em cancelar porque achei caro. Existe algum plano mais barato?": esperado cancelamento/baixa, obtido cancelamento/media
- "Cancelem minha assinatura imediatamente.": esperado cancelamento/media, obtido cancelamento/alta
- "Assinei sem querer pelo teste grátis e quero cancelar antes de ser cobrado.": esperado cancelamento/alta, obtido cancelamento/media
- "A legenda está fora de sincronia no episódio 3.": esperado tecnico/baixa, obtido tecnico/media
- "O modo escuro deixa alguns textos ilegíveis.": esperado tecnico/baixa, obtido tecnico/media
- "As notificações pararam de chegar no celular.": esperado tecnico/baixa, obtido tecnico/media
- "Meu progresso nas aulas sumiu, tudo voltou a zero.": esperado tecnico/alta, obtido tecnico/media
