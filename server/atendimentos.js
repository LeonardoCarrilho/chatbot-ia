// Onde os atendimentos ficam guardados. A mensagem do cliente é gravada ANTES
// de chamar a IA: se a IA falhar, nada se perde, o atendimento fica "pendente"
// e pode ser reprocessado depois ou encaminhado manualmente.
//
// Estados: pendente -> classificado (pela IA); qualquer um -> manual (um
// atendente definiu ou corrigiu categoria e prioridade).
//
// Duas implementações com a mesma interface:
// - memória: para desenvolvimento, testes e a demo sem banco;
// - PostgreSQL: com DATABASE_URL.

const RESERVA_MS = 60_000; // quanto tempo um atendimento fica reservado durante o reprocessamento

const TABELA = `CREATE TABLE IF NOT EXISTS atendimentos (
  id SERIAL PRIMARY KEY,
  texto TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pendente',
  categoria VARCHAR(20),
  prioridade VARCHAR(10),
  assunto VARCHAR(120),
  resposta_sugerida TEXT,
  tentativas INTEGER NOT NULL DEFAULT 0,
  ultimo_erro TEXT,
  reservado_ate TIMESTAMPTZ,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now())`;

const COLUNAS = "id, texto, status, categoria, prioridade, assunto, resposta_sugerida, tentativas, ultimo_erro, criado_em, atualizado_em";

const publico = ({ reservado_ate, ...a }) => ({
  ...a,
  criado_em: new Date(a.criado_em).toISOString(),
  atualizado_em: new Date(a.atualizado_em).toISOString(),
});

export function atendimentosEmMemoria({ agora = () => Date.now() } = {}) {
  const lista = [];
  let proximoId = 1;
  const achar = (id) => lista.find((a) => a.id === id);
  const tocar = (a, campos) => Object.assign(a, campos, { atualizado_em: agora() });

  return {
    tipo: "memoria",
    async criar(texto) {
      const a = {
        id: proximoId++, texto, status: "pendente", categoria: null, prioridade: null, assunto: null,
        resposta_sugerida: null, tentativas: 0, ultimo_erro: null, reservado_ate: null,
        criado_em: agora(), atualizado_em: agora(),
      };
      lista.push(a);
      return publico(a);
    },
    async listar({ status } = {}) {
      return lista.filter((a) => !status || a.status === status).sort((x, y) => y.id - x.id).slice(0, 100).map(publico);
    },
    async obter(id) {
      const a = achar(id);
      return a ? publico(a) : null;
    },
    // Reserva até `limite` pendentes que ninguém está processando.
    async reservarPendentes(limite) {
      const livres = lista.filter((a) => a.status === "pendente" && (!a.reservado_ate || a.reservado_ate < agora()));
      return livres.sort((x, y) => x.id - y.id).slice(0, limite).map((a) => publico(tocar(a, { reservado_ate: agora() + RESERVA_MS })));
    },
    // Só classifica o que ainda está pendente: se um atendente já encaminhou
    // manualmente, a resposta atrasada da IA não sobrescreve a decisão dele.
    async classificar(id, dados) {
      const a = achar(id);
      if (!a || a.status !== "pendente") return null;
      return publico(tocar(a, { ...dados, status: "classificado", tentativas: a.tentativas + 1, ultimo_erro: null, reservado_ate: null }));
    },
    async registrarFalha(id, erro) {
      const a = achar(id);
      if (!a || a.status !== "pendente") return null;
      return publico(tocar(a, { tentativas: a.tentativas + 1, ultimo_erro: erro, reservado_ate: null }));
    },
    async encaminhar(id, { categoria, prioridade }) {
      const a = achar(id);
      if (!a) return null;
      return publico(tocar(a, { categoria, prioridade, status: "manual", reservado_ate: null }));
    },
  };
}

export function atendimentosPostgres(pool) {
  let pronto;
  const preparar = () => (pronto ??= pool.query(TABELA).catch((e) => { pronto = undefined; throw e; }));
  const q = async (sql, params) => (await preparar(), (await pool.query(sql, params)).rows);
  const primeiro = async (sql, params) => {
    const [l] = await q(sql, params);
    return l ? publico(l) : null;
  };

  return {
    tipo: "postgres",
    criar: (texto) => primeiro(`INSERT INTO atendimentos (texto) VALUES ($1) RETURNING ${COLUNAS}`, [texto]),
    listar: async ({ status } = {}) =>
      (await q(`SELECT ${COLUNAS} FROM atendimentos WHERE ($1::text IS NULL OR status = $1) ORDER BY id DESC LIMIT 100`, [status ?? null])).map(publico),
    obter: (id) => primeiro(`SELECT ${COLUNAS} FROM atendimentos WHERE id = $1`, [id]),
    // A condição é repetida no UPDATE externo: se dois reprocessamentos rodarem
    // ao mesmo tempo, o segundo reavalia a linha já reservada e a deixa de fora.
    reservarPendentes: async (limite) =>
      (await q(
        `UPDATE atendimentos SET reservado_ate = now() + interval '${RESERVA_MS / 1000} seconds'
         WHERE id IN (SELECT id FROM atendimentos WHERE status = 'pendente'
                      AND (reservado_ate IS NULL OR reservado_ate < now()) ORDER BY id LIMIT $1)
           AND status = 'pendente' AND (reservado_ate IS NULL OR reservado_ate < now())
         RETURNING ${COLUNAS}`,
        [limite],
      )).map(publico).sort((x, y) => x.id - y.id),
    classificar: (id, d) =>
      primeiro(
        `UPDATE atendimentos SET status = 'classificado', categoria = $2, prioridade = $3, assunto = $4,
           resposta_sugerida = $5, tentativas = tentativas + 1, ultimo_erro = NULL, reservado_ate = NULL, atualizado_em = now()
         WHERE id = $1 AND status = 'pendente' RETURNING ${COLUNAS}`,
        [id, d.categoria, d.prioridade, d.assunto, d.resposta_sugerida],
      ),
    registrarFalha: (id, erro) =>
      primeiro(
        `UPDATE atendimentos SET tentativas = tentativas + 1, ultimo_erro = $2, reservado_ate = NULL, atualizado_em = now()
         WHERE id = $1 AND status = 'pendente' RETURNING ${COLUNAS}`,
        [id, erro],
      ),
    encaminhar: (id, { categoria, prioridade }) =>
      primeiro(
        `UPDATE atendimentos SET categoria = $2, prioridade = $3, status = 'manual', reservado_ate = NULL, atualizado_em = now()
         WHERE id = $1 RETURNING ${COLUNAS}`,
        [id, categoria, prioridade],
      ),
  };
}

export async function conectarAtendimentos(env = process.env) {
  const url = env.DATABASE_URL || env.POSTGRES_URL;
  if (!url) return atendimentosEmMemoria();
  const { default: pg } = await import("pg");
  globalThis.__atendimentosPool ??= new pg.Pool({ connectionString: url, max: 3 });
  return atendimentosPostgres(globalThis.__atendimentosPool);
}
