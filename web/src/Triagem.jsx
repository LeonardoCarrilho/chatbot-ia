import { useCallback, useEffect, useState } from "react";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:3001" : "/api");

const CATEGORIAS = { financeiro: "Financeiro", acesso: "Acesso", cancelamento: "Cancelamento", tecnico: "Técnico", outros: "Outros" };
const PRIORIDADES = { alta: "Alta", media: "Média", baixa: "Baixa" };
const STATUS = { pendente: "Pendente", classificado: "Classificado pela IA", manual: "Encaminhado manualmente" };
const FILTROS = [["", "Todos"], ["pendente", "Pendentes"], ["classificado", "Classificados"], ["manual", "Manuais"]];
const EXEMPLOS = [
  "Fui cobrado duas vezes na fatura deste mês e quero o estorno.",
  "O e-mail para redefinir a senha não chega e não consigo entrar.",
  "Vocês têm aplicativo para TV?",
];

async function pedir(metodo, caminho, corpo) {
  const r = await fetch(API + caminho, {
    method: metodo,
    headers: corpo ? { "Content-Type": "application/json" } : undefined,
    body: corpo && JSON.stringify(corpo),
    signal: AbortSignal.timeout(60000),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || "Falha na comunicação com o servidor.");
  return dados;
}

function Atendimento({ a, aoMudar, aoAvisar }) {
  const [categoria, setCategoria] = useState(a.categoria ?? "");
  const [prioridade, setPrioridade] = useState(a.prioridade ?? "");
  const [editando, setEditando] = useState(false);
  const manual = a.status === "pendente" || editando;

  async function encaminhar() {
    try {
      const { atendimento } = await pedir("PATCH", `/atendimentos/${a.id}`, { categoria, prioridade });
      setEditando(false);
      aoMudar(atendimento);
      aoAvisar(`Atendimento #${a.id} encaminhado para ${CATEGORIAS[categoria]}.`);
    } catch (e) {
      aoAvisar(e.message, true);
    }
  }

  return (
    <article className={`ticket ${a.status}`}>
      <div className="ticket-topo">
        <span className="ticket-id">#{a.id}</span>
        {a.categoria && <span className={`selo cat-${a.categoria}`}>{CATEGORIAS[a.categoria]}</span>}
        {a.prioridade && <span className={`selo pri-${a.prioridade}`}>Prioridade {PRIORIDADES[a.prioridade].toLowerCase()}</span>}
        <span className="ticket-status">{STATUS[a.status]}</span>
      </div>
      <p className="ticket-texto">“{a.texto}”</p>
      {a.assunto && <p className="ticket-assunto"><strong>Assunto:</strong> {a.assunto}</p>}
      {a.resposta_sugerida && (
        <div className="sugerida">
          <span>Resposta sugerida (revise antes de enviar)</span>
          <p>{a.resposta_sugerida}</p>
          <button type="button" className="mini" onClick={() => navigator.clipboard?.writeText(a.resposta_sugerida).then(() => aoAvisar("Resposta copiada."))}>Copiar</button>
        </div>
      )}
      {a.status === "pendente" && a.ultimo_erro && (
        <p className="motivo">Ainda sem classificação ({a.tentativas} {a.tentativas === 1 ? "tentativa" : "tentativas"}): {a.ultimo_erro}</p>
      )}
      {manual ? (
        <div className="manual">
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Categoria">
            <option value="">Categoria…</option>
            {Object.entries(CATEGORIAS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
          <select value={prioridade} onChange={(e) => setPrioridade(e.target.value)} aria-label="Prioridade">
            <option value="">Prioridade…</option>
            {Object.entries(PRIORIDADES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
          <button type="button" className="mini cheio" disabled={!categoria || !prioridade} onClick={encaminhar}>Encaminhar</button>
          {editando && <button type="button" className="mini" onClick={() => setEditando(false)}>Cancelar</button>}
        </div>
      ) : (
        <button type="button" className="mini corrigir" onClick={() => setEditando(true)}>Corrigir classificação</button>
      )}
    </article>
  );
}

export default function Triagem() {
  const [lista, setLista] = useState([]);
  const [filtro, setFiltro] = useState("");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [reprocessando, setReprocessando] = useState(false);
  const [aviso, setAviso] = useState(null);

  const avisar = (msg, erro = false) => setAviso({ msg, erro });
  const carregar = useCallback(async () => {
    try {
      setLista(await pedir("GET", "/atendimentos"));
    } catch (e) {
      avisar(e.message, true);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  async function enviar(conteudo) {
    const msg = conteudo.trim();
    if (!msg || enviando) return;
    setEnviando(true);
    try {
      const r = await pedir("POST", "/atendimentos", { texto: msg });
      setTexto("");
      setLista((l) => [r.atendimento, ...l]);
      avisar(r.aviso ?? `Classificado como ${CATEGORIAS[r.atendimento.categoria]}, prioridade ${PRIORIDADES[r.atendimento.prioridade].toLowerCase()}.`, Boolean(r.aviso));
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setEnviando(false);
    }
  }

  async function reprocessar() {
    setReprocessando(true);
    try {
      const r = await pedir("POST", "/atendimentos/reprocessar");
      avisar(r.tentados ? `${r.classificados} de ${r.tentados} classificados. Restam ${r.pendentes} pendentes.` : "Nenhum pendente para tentar agora.", r.falhas > 0);
      await carregar();
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setReprocessando(false);
    }
  }

  const pendentes = lista.filter((a) => a.status === "pendente").length;
  const visiveis = lista.filter((a) => !filtro || a.status === filtro);
  const porCategoria = Object.keys(CATEGORIAS).map((c) => [c, lista.filter((a) => a.categoria === c).length]);

  return (
    <div className="app triagem">
      <header>
        <h1>Triagem <span>de atendimento</span></h1>
        <a className="limpar" href="#">Ir para o chat</a>
      </header>

      <p className="intro">
        A IA lê a mensagem do cliente, define categoria e prioridade e sugere uma resposta para o atendente revisar.
        Se a IA falhar, a mensagem fica salva como pendente.
      </p>

      <form className="entrada" onSubmit={(e) => { e.preventDefault(); enviar(texto); }}>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Cole aqui a mensagem de um cliente (fictícia)."
          aria-label="Mensagem do cliente"
          rows={2}
          maxLength={2000}
        />
        <button type="submit" disabled={enviando || texto.trim().length < 5}>{enviando ? "Classificando…" : "Classificar"}</button>
      </form>
      <div className="exemplos">
        <span>Exemplos:</span>
        {EXEMPLOS.map((e) => <button key={e} type="button" className="sugestao" disabled={enviando} onClick={() => enviar(e)}>{e}</button>)}
      </div>

      {aviso && <p className={aviso.erro ? "erro" : "ok"} role="status">{aviso.msg}</p>}

      <section className="painel" aria-label="Resumo por categoria">
        {porCategoria.map(([c, n]) => (
          <div key={c} className={`contador cat-${c}`}><strong>{n}</strong><span>{CATEGORIAS[c]}</span></div>
        ))}
        <div className="contador pendentes"><strong>{pendentes}</strong><span>Pendentes</span></div>
      </section>

      <div className="barra">
        <div className="filtros" role="group" aria-label="Filtrar por situação">
          {FILTROS.map(([v, t]) => (
            <button key={v} type="button" className={filtro === v ? "ativo" : ""} aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{t}</button>
          ))}
        </div>
        <button type="button" className="mini cheio" disabled={!pendentes || reprocessando} onClick={reprocessar}>
          {reprocessando ? "Tentando…" : `Tentar de novo os pendentes (${pendentes})`}
        </button>
      </div>

      <main className="tickets">
        {visiveis.length === 0 && <p className="vazio">Nenhum atendimento aqui ainda. Envie uma mensagem ou use um exemplo.</p>}
        {visiveis.map((a) => (
          <Atendimento key={`${a.id}-${a.atualizado_em}`} a={a} aoAvisar={avisar} aoMudar={(n) => setLista((l) => l.map((x) => (x.id === n.id ? n : x)))} />
        ))}
      </main>
      <footer>Feito por Leonardo Carrilho com React, Node.js e Gemini.</footer>
    </div>
  );
}
