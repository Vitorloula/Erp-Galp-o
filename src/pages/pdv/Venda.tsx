import { Banknote, Check, Minus, Percent, Plus, Printer, ScanBarcode, Search, ShoppingCart, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LeitorCodigo } from '../../components/LeitorCodigo'
import { useToast } from '../../components/Toast'
import { Aviso, Modal, cx } from '../../components/ui'
import { useAuth } from '../../contexto/Auth'
import { useAtualizacao } from '../../lib/atualizacao'
import { useAtiva } from '../../contexto/Empresa'
import { formatarNumero, lerNumero } from '../../lib/formato'
import { formatarCpf, validarCpf } from '../../lib/cpf'
import { usePdv, type Leitura } from '../../pdv/contexto'
import type { ProdutoLocal } from '../../pdv/local'
import {
  FORMAS,
  adicionarItem,
  brutoItem,
  calcularTotais,
  centavos,
  conferirPagamentos,
  dadosDaVenda,
  formatarReais,
  lerEntrada,
  numeroVenda,
  reais,
  uuidv7,
  type FormaPagamento,
  type ItemCarrinho,
  type Pagamento,
} from '../../pdv/venda'
import { Cupom, type DadosCupom } from './Cupom'
// [PONTO-UI #49] Overlay de ações do caixa (pílula flutuante). REVERTER: remover import e o <BarraAcoesCaixa/> na section de itens.
import { BarraAcoesCaixa } from './BarraAcoesCaixa'
import type { Tela as TelaMenuCaixa } from './MenuCaixa'

type ModalVenda = null | 'busca' | 'desconto' | 'pagamento' | 'preco' | 'camera' | 'cancelar'

interface Alerta {
  tom: 'erro' | 'alerta'
  texto: string
  /** Código não cadastrado (oferece vender como "Diversos"). */
  codigo?: string
}

// [PONTO-UI #49] abrirMenu agora aceita a tela do MenuCaixa (ex.: abrir direto em Sangria).
// REVERTER: voltar para "(abrirMenu: () => void)" e "F10: () => abrirMenu()".
export function TelaVenda({ abrirMenu }: { abrirMenu: (tela?: TelaMenuCaixa) => void }) {
  const pdv = usePdv()
  const { empresa, loja, lojas } = useAtiva()
  const { usuario } = useAuth()
  const toast = useToast()
  const [itens, setItens] = useState<ItemCarrinho[]>([])
  const [descontoVenda, setDescontoVenda] = useState(0)
  const [entrada, setEntrada] = useState('')
  const [alerta, setAlerta] = useState<Alerta | null>(null)
  const [modal, setModal] = useState<ModalVenda>(null)
  const [termoBusca, setTermoBusca] = useState('')
  const [precoPara, setPrecoPara] = useState<{ produto: ProdutoLocal; quantidade: number; codigo: string | null } | null>(null)
  const [editando, setEditando] = useState<ItemCarrinho | null>(null)
  const [concluida, setConcluida] = useState<{ numeroExibicao: string; total: number; troco: number } | null>(null)
  const [cupom, setCupom] = useState<DadosCupom | null>(null)
  const campo = useRef<HTMLInputElement>(null)
  const totais = useMemo(() => calcularTotais(itens, descontoVenda), [itens, descontoVenda])
  const atualizacao = useAtualizacao()

  useEffect(() => {
    if (!modal && !editando && !concluida) campo.current?.focus()
  }, [modal, editando, concluida, itens])

  // Bloqueia a página atrás do resumo de venda concluída (é um modal independente).
  useEffect(() => {
    if (!concluida) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [concluida])

  const adicionar = useCallback(
    async (l: Leitura) => {
      const p = l.produto
      if (!p.ativo) return setAlerta({ tom: 'erro', texto: `${p.nome} está inativo no cadastro.` })
      if (l.precoUnitario === undefined && p.preco_venda === null) {
        setPrecoPara({ produto: p, quantidade: l.quantidade, codigo: l.codigoLido })
        return setModal('preco')
      }
      let aviso: Alerta | null = null
      if (p.controla_estoque) {
        const noCarrinho = itens.filter(i => i.produtoId === p.id).reduce((s, i) => s + i.quantidade, 0)
        const disponivel = (await pdv.disponivel(p)) - noCarrinho
        const politica = empresa.config.venda_sem_estoque ?? 'avisar'
        if (disponivel < l.quantidade && politica !== 'permitir') {
          const texto = `Estoque insuficiente de ${p.nome}: disponível ${formatarNumero(Math.max(0, disponivel))} ${p.unidade}.`
          if (politica === 'bloquear') return setAlerta({ tom: 'erro', texto })
          aviso = { tom: 'alerta', texto: texto + ' A venda continua; confira o estoque depois.' }
        }
      }
      const preco = l.precoUnitario ?? centavos(p.preco_venda ?? 0)
      const novo: ItemCarrinho = {
        id: uuidv7(),
        produtoId: p.id,
        descricao: p.nome,
        unidade: p.unidade,
        codigoLido: l.codigoLido,
        loteId: null,
        quantidade: l.quantidade,
        precoTabela: centavos(p.preco_venda ?? reais(preco)),
        precoUnitario: preco,
        descontoItem: 0,
      }
      setItens(lista => adicionarItem(lista, novo, p.pesavel || l.precoUnitario !== undefined))
      setAlerta(aviso)
    },
    [itens, pdv, empresa.config.venda_sem_estoque],
  )

  async function incrementar(item: ItemCarrinho) {
    const produto = await pdv.banco.produtos.get(item.produtoId)
    if (produto?.controla_estoque) {
      const outros = itens.filter(i => i.produtoId === item.produtoId).reduce((s, i) => s + (i.id === item.id ? 0 : i.quantidade), 0)
      const disponivel = (await pdv.disponivel(produto)) - outros
      const politica = empresa.config.venda_sem_estoque ?? 'avisar'
      if (disponivel < item.quantidade + 1 && politica !== 'permitir') {
        const texto = `Estoque insuficiente de ${item.descricao}: disponível ${formatarNumero(Math.max(0, disponivel))} ${item.unidade}.`
        if (politica === 'bloquear') {
          setAlerta({ tom: 'erro', texto })
          return
        }
        setAlerta({ tom: 'alerta', texto: texto + ' A venda continua; confira o estoque depois.' })
      }
    }
    setItens(l => l.map(x => (x.id === item.id ? { ...x, quantidade: Math.round((x.quantidade + 1) * 1000) / 1000 } : x)))
  }

  async function processar(texto: string) {
    const { quantidade, codigo } = lerEntrada(texto)
    setEntrada('')
    if (!codigo) return
    const l = await pdv.identificar(codigo, quantidade)
    if (l) return adicionar(l)
    if (!/^\d+$/.test(codigo)) {
      setTermoBusca(codigo)
      return setModal('busca')
    }
    setAlerta({ tom: 'erro', texto: `Código ${codigo} não cadastrado.`, codigo })
  }

  function novaVenda() {
    setConcluida(null)
    setAlerta(null)
  }

  async function finalizar(pagamentos: Pagamento[], clienteCpf?: string | null) {
    const caixa = pdv.caixa!
    const sessao = pdv.sessao!
    const numero = await pdv.proximoNumero()
    const agora = pdv.sinc.agora()
    const vendaId = uuidv7(agora.getTime())
    const dados = dadosDaVenda({ caixaId: caixa.caixa_id, sessaoId: sessao.id, vendaId, numero, ocorridoEm: agora.toISOString(), itens, descontoVenda, pagamentos, clienteCpf })
    const numeroExibicao = numeroVenda(caixa.numero, numero)
    await pdv.banco.vendas.put({ id: vendaId, sessao_id: sessao.id, numero, numero_exibicao: numeroExibicao, ocorrido_em: dados.ocorrido_em, total: dados.total, dados, status: 'concluida', sincronizada: false })
    await pdv.sinc.enfileirar('venda', dados)
    setCupom({
      empresa: empresa.nome,
      loja: (lojas?.length ?? 0) > 1 ? loja.nome : null,
      documento: null,
      caixa: caixa.nome,
      numeroExibicao,
      operador: usuario?.nome ?? '',
      ocorridoEm: dados.ocorrido_em,
      venda: dados,
    })
    setConcluida({ numeroExibicao, total: centavos(dados.total), troco: centavos(dados.troco) })
    setItens([])
    setDescontoVenda(0)
    setModal(null)
  }

  // Atalhos de teclado (leitor USB digita o código + Enter no campo).
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (concluida) {
        if (e.key === 'Enter') {
          e.preventDefault()
          novaVenda()
        } else if (e.key === 'F12') {
          e.preventDefault()
          window.print()
        }
        return
      }
      if (modal || editando) return
      const acoes: Record<string, () => void> = {
        F2: () => setModal('busca'),
        F3: () => itens.length && setModal('desconto'),
        F4: () => itens.length && setModal('pagamento'),
        F10: () => abrirMenu(),
        Escape: () => itens.length && setModal('cancelar'),
      }
      if (acoes[e.key]) {
        e.preventDefault()
        acoes[e.key]()
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [concluida, modal, editando, itens.length, abrirMenu])

  const quantidadeItens = itens.reduce((s, i) => s + (i.unidade === 'un' ? i.quantidade : 1), 0)

  return (
    <main className="flex flex-1 flex-col gap-3 p-3 pb-40 lg:flex-row lg:p-4 lg:pb-4">
      {/* [PONTO-UI #49] A BarraAcoesCaixa é o último filho desta section (flex-col): fica fixa no
          rodapé da lista de produtos, posição definida pelo lojista (issue #49).
          REVERTER: remover o <BarraAcoesCaixa/> (e deletar o componente). */}
      <section className="cartao flex min-h-0 flex-1 flex-col overflow-hidden">
        <form
          className="flex gap-2 border-b border-borda p-3"
          onSubmit={e => {
            e.preventDefault()
            processar(entrada)
          }}
        >
          <input
            ref={campo}
            className="campo py-3 text-lg"
            value={entrada}
            onChange={e => setEntrada(e.target.value)}
            placeholder="Código de barras, 3*código ou nome"
            aria-label="Código do produto"
            autoComplete="off"
            enterKeyHint="go"
          />
          <button type="button" className="btn btn-secundario shrink-0 px-3" onClick={() => setModal('camera')} title="Câmera" aria-label="Ler com a câmera">
            <ScanBarcode className="size-5" />
          </button>
          <button type="button" className="btn btn-secundario shrink-0 px-3" onClick={() => setModal('busca')} title="Buscar (F2)" aria-label="Buscar produto (F2)">
            <Search className="size-5" />
          </button>
        </form>
        {alerta && (
          <div className="px-3 pt-3">
            <Aviso tom={alerta.tom}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{alerta.texto}</span>
                {alerta.codigo && (
                  <button
                    type="button"
                    className="btn btn-secundario px-3 py-1.5 text-xs"
                    onClick={async () => {
                      const diversos = await pdv.produtoDiversos()
                      if (!diversos) return toast.erro('Cadastre um produto com código interno DIVERSOS para vender itens sem cadastro.')
                      setPrecoPara({ produto: diversos, quantidade: 1, codigo: alerta.codigo! })
                      setModal('preco')
                    }}
                  >
                    Vender como Diversos
                  </button>
                )}
              </div>
            </Aviso>
          </div>
        )}
        {itens.length === 0 ? (
          <div className="m-auto flex flex-col items-center gap-2 p-10 text-center text-texto-3">
            <ShoppingCart className="size-10" />
            <p className="text-sm">Passe o código de barras ou digite o código/nome do produto.</p>
            <p className="hidden text-xs lg:block">F2 buscar · F3 desconto · F4 pagar · F10 menu</p>
            {/* Versão nova só é aplicada com a venda vazia */}
            {atualizacao.disponivel && (
              <button className="btn btn-secundario mt-3 text-sm text-texto" onClick={atualizacao.atualizar}>
                Atualizar o aplicativo
              </button>
            )}
          </div>
        ) : (
          <ul className="flex-1 divide-y divide-borda overflow-y-auto">
            {itens.map((i, k) => (
              <li key={i.id} data-item={i.descricao} className="flex items-center hover:bg-chao">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left" onClick={() => setEditando(i)}>
                  <span className="w-6 text-xs font-semibold text-texto-3">{k + 1}</span>
                  <span className="min-w-0 flex-1">
                    {/* [PONTO-UI #42] Nome do produto em 18px (antes: padrão ~16px). REVERTER: remover text-lg. */}
                    <span className="block truncate text-lg font-semibold text-tinta">{i.descricao}</span>
                    <span className="block text-xs text-texto-2">
                      {formatarNumero(i.quantidade)} {i.unidade} × {formatarReais(i.precoUnitario)}
                      {i.descontoItem > 0 && ` · desconto ${formatarReais(i.descontoItem)}`}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums text-tinta">{formatarReais(brutoItem(i) - Math.min(i.descontoItem, brutoItem(i)))}</span>
                </button>
                <div className="hidden items-center gap-1 pr-2 sm:flex">
                  {i.unidade === 'un' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-fantasma p-1.5 text-texto-3 hover:text-texto"
                        onClick={() =>
                          setItens(l =>
                            i.quantidade <= 1
                              ? l.filter(x => x.id !== i.id)
                              : l.map(x => (x.id === i.id ? { ...x, quantidade: Math.round((x.quantidade - 1) * 1000) / 1000 } : x)),
                          )
                        }
                        title="Diminuir quantidade"
                        aria-label={`Diminuir ${i.descricao}`}
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-fantasma p-1.5 text-texto-3 hover:text-texto"
                        onClick={() => void incrementar(i)}
                        title="Aumentar quantidade"
                        aria-label={`Aumentar ${i.descricao}`}
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-fantasma p-1.5 text-texto-3 hover:text-erro"
                    onClick={() => setItens(l => l.filter(x => x.id !== i.id))}
                    title="Remover item"
                    aria-label={`Remover ${i.descricao}`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {/* [PONTO-UI #49] Overlay das ações do caixa (ver BarraAcoesCaixa.tsx). REVERTER: remover esta linha. */}
        <BarraAcoesCaixa abrirMenu={abrirMenu} />
      </section>

      {/* Totais: lateral no computador, barra fixa embaixo no celular */}
      <aside className="fixed inset-x-0 bottom-0 z-20 space-y-3 border-t border-borda bg-papel p-3 shadow-lg lg:static lg:w-80 lg:rounded-2xl lg:border lg:shadow-sm">
        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-texto-2">
            <span>{itens.length} item(ns) · {formatarNumero(quantidadeItens)} un.</span>
            <span>Subtotal {formatarReais(totais.subtotal)}</span>
          </div>
          {totais.desconto > 0 && (
            <div className="flex justify-between text-marca">
              <span>Desconto</span>
              <span>− {formatarReais(totais.desconto)}</span>
            </div>
          )}
          <div className="flex items-end justify-between">
            <span className="text-sm font-semibold text-texto-2">Total</span>
            {/* [PONTO-UI #42] Total em 32px+ (antes: text-3xl/30px) — leitura rápida em monitor de caixa ruim. REVERTER: voltar para text-3xl. */}
            <span className="text-[32px] font-black tabular-nums text-tinta" data-total>{formatarReais(totais.total)}</span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button className="btn btn-secundario px-2" disabled={!itens.length} onClick={() => setModal('cancelar')} title="Cancelar venda (Esc)">
            <X className="size-4.5" /> <span className="hidden sm:inline">Cancelar</span>
          </button>
          <button className="btn btn-secundario px-2" disabled={!itens.length} onClick={() => setModal('desconto')} title="Desconto (F3)">
            <Percent className="size-4.5" /> <span className="hidden sm:inline">Desconto</span>
          </button>
          <button className="btn btn-primario px-2" disabled={!itens.length} onClick={() => setModal('pagamento')} title="Pagar (F4)">
            <Banknote className="size-4.5" /> Pagar
          </button>
        </div>
      </aside>

      <BuscaPdv
        aberto={modal === 'busca'}
        termoInicial={termoBusca}
        aoFechar={() => {
          setModal(null)
          setTermoBusca('')
        }}
        aoEscolher={p => {
          setModal(null)
          setTermoBusca('')
          adicionar({ produto: p, quantidade: 1, codigoLido: '' })
        }}
      />
      <PrecoAvulso
        dados={modal === 'preco' ? precoPara : null}
        aoFechar={() => setModal(null)}
        aoConfirmar={(p, preco) => {
          setModal(null)
          adicionar({ produto: p.produto, quantidade: p.quantidade, codigoLido: p.codigo ?? '', precoUnitario: preco })
        }}
      />
      <DescontoVenda
        aberto={modal === 'desconto'}
        subtotal={totais.subtotal - totais.descontoItens}
        atual={descontoVenda}
        aoFechar={() => setModal(null)}
        aoAplicar={d => {
          setDescontoVenda(d)
          setModal(null)
        }}
      />
      <EditarItem
        item={editando}
        aoFechar={() => setEditando(null)}
        aoSalvar={novo => {
          setItens(l => l.map(i => (i.id === novo.id ? novo : i)))
          setEditando(null)
        }}
        aoRemover={id => {
          setItens(l => l.filter(i => i.id !== id))
          setEditando(null)
        }}
      />
      {modal === 'pagamento' && <TelaPagamento total={totais.total} aoVoltar={() => setModal(null)} aoConcluir={finalizar} />}
      <Modal
        aberto={modal === 'cancelar'}
        aoFechar={() => setModal(null)}
        titulo="Cancelar esta venda?"
        rodape={
          <>
            <button className="btn btn-secundario flex-1" onClick={() => setModal(null)}>Continuar vendendo</button>
            <button
              className="btn btn-perigo flex-1"
              autoFocus
              onClick={() => {
                setItens([])
                setDescontoVenda(0)
                setAlerta(null)
                setModal(null)
              }}
            >
              Cancelar venda
            </button>
          </>
        }
      >
        <p className="text-sm text-texto-2">Os {itens.length} item(ns) serão retirados. Nada foi registrado ainda.</p>
      </Modal>
      <LeitorCodigo
        aberto={modal === 'camera'}
        aoFechar={() => setModal(null)}
        aoLer={c => {
          setModal(null)
          processar(c.codigo)
        }}
      />

      {concluida &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center modal-scrim p-4" role="dialog" aria-modal="true" aria-label="Venda concluída" data-modal>
            <div className="max-h-[calc(100dvh-2rem)] w-full max-w-sm space-y-4 overflow-y-auto overscroll-contain rounded-camada bg-papel p-6 text-center shadow-camada" data-modal-painel>
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-sucesso-fundo text-marca">
                <Check className="size-8" />
              </span>
              <div>
                <p className="text-sm text-texto-2">Venda {concluida.numeroExibicao} concluída</p>
                <p className="text-lg font-semibold text-tinta">Total {formatarReais(concluida.total)}</p>
              </div>
              {concluida.troco > 0 && (
                <div className="rounded-2xl bg-alerta-fundo p-3 text-alerta">
                  <p className="text-sm font-semibold">Troco</p>
                  <p className="text-4xl font-black tabular-nums" data-troco>{formatarReais(concluida.troco)}</p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-secundario" onClick={() => window.print()}>
                  <Printer className="size-4.5" /> Cupom (F12)
                </button>
                <button type="button" className="btn btn-primario" onClick={novaVenda} autoFocus>
                  Nova venda
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      <Cupom dados={cupom} />
    </main>
  )
}

function BuscaPdv({ aberto, termoInicial, aoFechar, aoEscolher }: { aberto: boolean; termoInicial: string; aoFechar: () => void; aoEscolher: (p: ProdutoLocal) => void }) {
  const { buscarPorNome } = usePdv()
  const [termo, setTermo] = useState('')
  const [lista, setLista] = useState<ProdutoLocal[]>([])
  useEffect(() => {
    if (aberto) setTermo(termoInicial)
  }, [aberto, termoInicial])
  useEffect(() => {
    let ativo = true
    buscarPorNome(termo).then(l => ativo && setLista(l))
    return () => {
      ativo = false
    }
  }, [termo, buscarPorNome])
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Buscar produto">
      <input
        className="campo mb-3"
        value={termo}
        onChange={e => setTermo(e.target.value)}
        placeholder="Nome ou código interno"
        aria-label="Buscar no caixa"
        autoFocus
        onKeyDown={e => {
          if (e.key === 'Enter' && lista[0]) {
            e.preventDefault()
            aoEscolher(lista[0])
          }
        }}
      />
      <ul className="divide-y divide-borda">
        {lista.map(p => (
          <li key={p.id}>
            <button className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-chao" onClick={() => aoEscolher(p)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-tinta">{p.nome}</span>
                <span className="block text-xs text-texto-2">
                  {p.codigo_interno}
                  {p.controla_estoque && ` · saldo ${formatarNumero(p.saldo)} ${p.unidade}`}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{p.preco_venda === null ? 'sem preço' : formatarReais(centavos(p.preco_venda))}</span>
            </button>
          </li>
        ))}
        {termo && lista.length === 0 && <li className="py-4 text-center text-sm text-texto-2">Nenhum produto encontrado.</li>}
      </ul>
    </Modal>
  )
}

function PrecoAvulso({
  dados,
  aoFechar,
  aoConfirmar,
}: {
  dados: { produto: ProdutoLocal; quantidade: number; codigo: string | null } | null
  aoFechar: () => void
  aoConfirmar: (d: { produto: ProdutoLocal; quantidade: number; codigo: string | null }, preco: number) => void
}) {
  const [valor, setValor] = useState('')
  useEffect(() => setValor(''), [dados])
  const v = lerNumero(valor)
  return (
    <Modal
      aberto={!!dados}
      aoFechar={aoFechar}
      titulo={`Preço de ${dados?.produto.nome ?? ''}`}
      rodape={
        <button className="btn btn-primario flex-1" form="form-preco" disabled={!v || v <= 0}>
          Adicionar
        </button>
      }
    >
      <form
        id="form-preco"
        onSubmit={e => {
          e.preventDefault()
          if (dados && v && v > 0) aoConfirmar(dados, centavos(v))
        }}
      >
        <label className="rotulo" htmlFor="preco-avulso">Preço por {dados?.produto.unidade} (R$)</label>
        <input id="preco-avulso" className="campo text-lg" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} autoFocus />
      </form>
    </Modal>
  )
}

function DescontoVenda({ aberto, subtotal, atual, aoFechar, aoAplicar }: { aberto: boolean; subtotal: number; atual: number; aoFechar: () => void; aoAplicar: (c: number) => void }) {
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<'valor' | 'porcento'>('valor')
  useEffect(() => {
    if (aberto) setTexto(atual ? String(reais(atual)).replace('.', ',') : '')
  }, [aberto, atual])
  const n = lerNumero(texto) ?? 0
  const desconto = Math.min(subtotal, tipo === 'valor' ? centavos(n) : Math.round((subtotal * n) / 100))
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Desconto na venda"
      rodape={
        <button className="btn btn-primario flex-1" form="form-desconto">
          Aplicar {formatarReais(desconto)}
        </button>
      }
    >
      <form
        id="form-desconto"
        className="space-y-3"
        onSubmit={e => {
          e.preventDefault()
          aoAplicar(desconto)
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          {(['valor', 'porcento'] as const).map(t => (
            <button key={t} type="button" className={cx('chip justify-center', tipo === t ? 'chip-ativo' : 'chip-inativo')} onClick={() => setTipo(t)}>
              {t === 'valor' ? 'Em reais' : 'Em %'}
            </button>
          ))}
        </div>
        <input className="campo text-lg" inputMode="decimal" value={texto} onChange={e => setTexto(e.target.value)} aria-label="Valor do desconto" autoFocus />
        <p className="text-xs text-texto-2">O desconto é distribuído entre os itens, proporcional ao valor de cada um.</p>
      </form>
    </Modal>
  )
}

function EditarItem({ item, aoFechar, aoSalvar, aoRemover }: { item: ItemCarrinho | null; aoFechar: () => void; aoSalvar: (i: ItemCarrinho) => void; aoRemover: (id: string) => void }) {
  const [qtd, setQtd] = useState('')
  const [desc, setDesc] = useState('')
  useEffect(() => {
    if (!item) return
    setQtd(String(item.quantidade).replace('.', ','))
    setDesc(item.descontoItem ? String(reais(item.descontoItem)).replace('.', ',') : '')
  }, [item])
  const q = lerNumero(qtd)
  const d = desc.trim() ? lerNumero(desc) : 0
  const valido = !!item && q !== null && q > 0 && d !== null && d >= 0
  const mudar = (delta: number) => setQtd(String(Math.max(1, Math.round(((lerNumero(qtd) ?? 1) + delta) * 1000) / 1000)).replace('.', ','))
  return (
    <Modal
      aberto={!!item}
      aoFechar={aoFechar}
      titulo={item?.descricao ?? ''}
      rodape={
        <>
          <button className="btn btn-perigo" onClick={() => item && aoRemover(item.id)}>
            <Trash2 className="size-4.5" /> Remover
          </button>
          <button className="btn btn-primario flex-1" form="form-item" disabled={!valido}>
            Salvar
          </button>
        </>
      }
    >
      <form
        id="form-item"
        className="space-y-3"
        onSubmit={e => {
          e.preventDefault()
          if (valido) aoSalvar({ ...item!, quantidade: Math.round(q! * 1000) / 1000, descontoItem: centavos(d!) })
        }}
      >
        <label className="rotulo" htmlFor="item-qtd">Quantidade ({item?.unidade})</label>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secundario px-3" onClick={() => mudar(-1)} aria-label="Menos um">
            <Minus className="size-4.5" />
          </button>
          <input id="item-qtd" className="campo text-center text-lg" inputMode="decimal" value={qtd} onChange={e => setQtd(e.target.value)} autoFocus />
          <button type="button" className="btn btn-secundario px-3" onClick={() => mudar(1)} aria-label="Mais um">
            <Plus className="size-4.5" />
          </button>
        </div>
        <div>
          <label className="rotulo" htmlFor="item-desc">Desconto neste item (R$)</label>
          <input id="item-desc" className="campo" inputMode="decimal" value={desc} onChange={e => setDesc(e.target.value)} placeholder="0,00" />
        </div>
      </form>
    </Modal>
  )
}

/** Pagamento: F5 dinheiro, F6 Pix, F7 débito, F8 crédito, F9 outros. Enter sem valor = o que falta. */
function TelaPagamento({ total, aoVoltar, aoConcluir }: { total: number; aoVoltar: () => void; aoConcluir: (p: Pagamento[], clienteCpf?: string | null) => Promise<void> }) {
  const [pagos, setPagos] = useState<Pagamento[]>([])
  const [forma, setForma] = useState<FormaPagamento>('01')
  const [valor, setValor] = useState('')
  const [cpf, setCpf] = useState('')
  const [concluindo, setConcluindo] = useState(false)
  const conf = conferirPagamentos(total, pagos)
  const campo = useRef<HTMLInputElement>(null)

  const cpfInvalido = !!cpf.trim() && !validarCpf(cpf)

  useEffect(() => {
    campo.current?.focus()
  }, [forma, pagos])

  // O pagamento é um modal próprio (não usa o Modal compartilhado): bloqueia a
  // rolagem da tela de venda enquanto estiver aberto.
  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [])

  function adicionar(f: FormaPagamento) {
    const v = valor.trim() ? lerNumero(valor) : reais(conf.falta)
    setForma(f)
    if (!v || v <= 0) return
    setPagos(p => [...p, { id: uuidv7(), forma: f, valor: centavos(v) }])
    setValor('')
  }

  async function concluir() {
    if (conf.erro || concluindo || cpfInvalido) return
    setConcluindo(true)
    try {
      await aoConcluir(pagos, cpf.trim() ? formatarCpf(cpf) : null)
    } finally {
      setConcluindo(false)
    }
  }

  function tecla(e: React.KeyboardEvent) {
    const f = FORMAS.find(x => x.atalho === e.key)
    if (f) {
      e.preventDefault()
      return adicionar(f.valor)
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      return aoVoltar()
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (valor.trim() || conf.falta > 0) adicionar(forma)
      else concluir()
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center modal-scrim p-2 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pagamento"
      onKeyDown={tecla}
      data-modal
    >
      <div
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-t-camada bg-papel shadow-camada sm:max-h-[calc(100dvh-2rem)] sm:rounded-camada"
        data-modal-painel
      >
        <div className="flex shrink-0 items-center justify-between border-b border-borda px-5 py-3.5">
          <h2 className="text-lg font-bold text-tinta">Pagamento</h2>
          <button type="button" className="btn btn-fantasma -mr-2 p-2" onClick={aoVoltar} aria-label="Voltar à venda">
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 pb-6" data-modal-corpo>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Resumo rotulo="Total" valor={formatarReais(total)} />
            <Resumo rotulo="Pago" valor={formatarReais(conf.pago)} />
            {conf.troco > 0 ? <Resumo rotulo="Troco" valor={formatarReais(conf.troco)} destaque /> : <Resumo rotulo="Falta" valor={formatarReais(conf.falta)} destaque />}
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {FORMAS.map(f => (
              <button
                key={f.valor}
                type="button"
                onClick={() => adicionar(f.valor)}
                className={cx('flex min-h-11 flex-col items-center justify-center rounded-xl border px-1 py-2 text-xs font-semibold', forma === f.valor ? 'border-tinta bg-alerta-fundo text-tinta' : 'border-borda text-texto')}
              >
                {f.nome}
                <span className="hidden text-[10px] font-normal text-texto-3 lg:inline">{f.atalho}</span>
              </button>
            ))}
          </div>
          <div>
            <label className="rotulo" htmlFor="valor-pago">Valor recebido (deixe vazio para o valor que falta)</label>
            <input id="valor-pago" ref={campo} className="campo text-lg" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder={formatarReais(conf.falta)} />
          </div>
          <div>
            <label className="rotulo" htmlFor="cpf-nota">CPF na nota (opcional)</label>
            <input id="cpf-nota" className="campo" inputMode="numeric" value={cpf} onChange={e => setCpf(e.target.value)} placeholder="000.000.000-00" />
            {cpfInvalido && <p className="mt-1 text-xs text-erro">CPF inválido.</p>}
          </div>
          {pagos.length > 0 && (
            <ul className="space-y-1 text-sm">
              {pagos.map(p => (
                <li key={p.id} className="flex items-center justify-between rounded-lg bg-chao px-3 py-1.5">
                  <span>{FORMAS.find(f => f.valor === p.forma)?.nome}</span>
                  <span className="flex items-center gap-2 font-semibold tabular-nums">
                    {formatarReais(p.valor)}
                    <button type="button" className="text-texto-3 hover:text-erro" onClick={() => setPagos(l => l.filter(x => x.id !== p.id))} aria-label="Remover pagamento">
                      <X className="size-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {conf.erro && pagos.length > 0 && conf.falta === 0 && <Aviso tom="erro">{conf.erro}</Aviso>}
        </div>
        <div className="shrink-0 border-t border-borda bg-papel px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-modal-rodape>
          <button type="button" className="btn btn-primario btn-grande w-full" disabled={!!conf.erro || concluindo || cpfInvalido} onClick={concluir}>
            <Check className="size-5" /> Concluir venda <span className="hidden lg:inline">(Enter)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Resumo({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div className={cx('rounded-xl p-2', destaque ? 'bg-alerta-fundo text-alerta' : 'bg-chao text-tinta')}>
      <p className="text-xs font-medium opacity-75">{rotulo}</p>
      <p className="text-lg font-bold tabular-nums" data-resumo={rotulo}>{valor}</p>
    </div>
  )
}
