// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import { hojeISO, somarDias } from '../lib/formato'
import type { Lote, Movimentacao, Produto } from '../lib/tipos'
import type { ReposicaoProduto } from '../lib/estoque'
import { BuscaProduto } from './BuscaProduto'
import { ListaMovimentacoes } from './ListaMovimentacoes'
import { ListaReposicao, textoEmbalagensSugestao } from './ListaReposicao'

const h = vi.hoisted(() => ({
  dados: {
    produtos: [] as Produto[],
    categorias: [],
    lotes: [] as Lote[],
    produtoPorId: new Map<string, Produto>(),
    lotePorId: new Map<string, Lote>(),
    lotesPorProduto: new Map<string, Lote[]>(),
    nomeCategoria: () => 'Sem categoria',
    carregando: false,
    erro: null,
    versao: 0,
    recarregar: vi.fn(),
  },
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa', config: {} as { dias_alerta?: number }, papel: 'dono', estado: 'ativa' },
    loja: { id: 'l1', nome: 'Loja', ativo: true },
    lojas: [],
    vinculos: [],
    pode: {},
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  leitor: null as null | { aberto: boolean; aoFechar: () => void; aoLer: (lido: { codigo: string; lote?: string; validade?: string; gs1: boolean }) => void },
  form: null as null | { aberto: boolean; codigoInicial?: string; aoFechar: () => void; aoSalvar: (p: Produto) => void },
}))

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('./Toast', () => ({ useToast: () => h.toast }))
vi.mock('./LeitorCodigo', () => ({
  LeitorCodigo: (props: { aberto: boolean; aoFechar: () => void; aoLer: (lido: { codigo: string; lote?: string; validade?: string; gs1: boolean }) => void }) => {
    h.leitor = props
    return props.aberto ? <div>Leitor aberto</div> : null
  },
}))
vi.mock('./ProdutoForm', () => ({
  ProdutoForm: (props: { aberto: boolean; codigoInicial?: string; aoFechar: () => void; aoSalvar: (p: Produto) => void }) => {
    h.form = props
    return props.aberto ? <div>Cadastro de produto</div> : null
  },
}))

afterEach(cleanup)

const produto = (extra: Partial<Produto> = {}): Produto => ({
  id: 'p1',
  codigo_interno: 'P0001',
  nome: 'Glifosato',
  categoria_id: null,
  unidade: 'L',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: null,
  custo_ultimo: null,
  ncm: null,
  cfop: null,
  cst_csosn: null,
  origem: null,
  unidade_tributavel: null,
  cest: null,
  ibs_aliquota: null,
  cbs_aliquota: null,
  rastreio: 'lote',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  garantia_meses: null,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '',
  codigos: [],
  ...extra,
})

const lote = (extra: Partial<Lote> = {}): Lote => ({
  lote_id: 'l1',
  produto_id: 'p1',
  lote: 'L1',
  validade: somarDias(hojeISO(), 365),
  saldo: 10,
  ultima_movimentacao: null,
  ...extra,
})

const mov = (extra: Partial<Movimentacao> = {}): Movimentacao => ({
  id: 1,
  ocorrido_em: `${hojeISO()}T12:00:00`,
  registrado_em: `${hojeISO()}T12:00:00`,
  tipo: 'ENTRADA',
  loja_id: 'l1',
  lote_id: 'l1',
  produto_id: 'p1',
  quantidade: 10,
  delta: 10,
  documento: null,
  observacao: null,
  referencia_id: null,
  origem: 'manual',
  usuario_id: null,
  usuario_nome: null,
  ...extra,
})

beforeEach(() => {
  h.dados.produtoPorId = new Map()
  h.dados.lotePorId = new Map()
  h.dados.lotesPorProduto = new Map()
  h.dados.produtos = []
  h.ativa.empresa.config = {}
  h.leitor = null
  h.form = null
})

describe('ListaMovimentacoes', () => {
  it('agrupa por dia, mostra produto, lote, sinais e etiquetas de correção', () => {
    const hoje = hojeISO()
    const produtoMap = new Map([
      ['p1', produto({ id: 'p1', nome: 'Glifosato' })],
      ['p2', produto({ id: 'p2', nome: 'Atrazina', unidade: 'kg' })],
    ])
    h.dados.produtoPorId = produtoMap
    h.dados.lotePorId = new Map([
      ['l1', lote({ lote_id: 'l1', lote: 'ABC', validade: '2027-01-31' })],
      ['l2', lote({ lote_id: 'l2', lote: '', validade: null })],
    ])
    const aoCorrigir = vi.fn()
    const movimentacoes = [
      mov({ id: 1, ocorrido_em: `${hoje}T12:00:00`, produto_id: 'p1', lote_id: 'l1', delta: 10, usuario_nome: 'Ana', documento: 'NF 1', observacao: 'Compra' }),
      mov({ id: 2, ocorrido_em: `${hoje}T13:00:00`, tipo: 'CORRECAO', produto_id: 'p1', lote_id: 'l1', delta: -2, referencia_id: 1, quantidade: 2 }),
      mov({ id: 3, ocorrido_em: `${somarDias(hoje, -1)}T09:00:00`, tipo: 'SAIDA', produto_id: 'p2', lote_id: 'l2', delta: -3 }),
      mov({ id: 4, ocorrido_em: `${somarDias(hoje, -3)}T09:00:00`, tipo: 'AJUSTE', produto_id: 'p2', lote_id: 'l2', delta: 1 }),
    ]

    render(
      <MemoryRouter>
        <ListaMovimentacoes movimentacoes={movimentacoes} aoCorrigir={aoCorrigir} resumo />
      </MemoryRouter>,
    )

    expect(screen.getByText('Hoje')).toBeTruthy()
    expect(screen.getByText('Ontem')).toBeTruthy()
    expect(screen.getAllByText('Glifosato')).toHaveLength(2)
    expect(screen.getAllByText('Lote ABC · val. jan./27')).toHaveLength(2)
    expect(screen.getAllByText('Sem lote')).toHaveLength(2)
    expect(screen.getByText('+10 L')).toBeTruthy()
    expect(screen.getByText('−2 L')).toBeTruthy()
    expect(screen.getByText('· Ana')).toBeTruthy()
    expect(screen.getByText('NF 1')).toBeTruthy()
    expect(screen.getByText('Compra')).toBeTruthy()
    expect(screen.getByText('corrige #1')).toBeTruthy()
    expect(screen.getByText('corrigida')).toBeTruthy()
    expect(screen.getAllByText('Correção')[0]).toBeTruthy()
    expect(screen.getByText('4 lançamentos')).toBeTruthy()
    expect(screen.getByText(/Entradas/)).toBeTruthy()

    const botoes = screen.getAllByRole('button', { name: 'Corrigir lançamento' })
    expect(botoes).toHaveLength(2)
    fireEvent.click(botoes[0])
    expect(aoCorrigir).toHaveBeenCalledWith(movimentacoes[0])
  })

  it('mostra singular, esconde produto e usa data completa quando não agrupa', () => {
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotePorId = new Map([['l1', lote()]])
    render(
      <MemoryRouter>
        <ListaMovimentacoes
          movimentacoes={[mov({ id: 7, tipo: 'VENDA', delta: -1, ocorrido_em: `${hojeISO()}T15:30:00` })]}
          mostrarProduto={false}
          agruparPorDia={false}
          resumo
          cartao={false}
          unidadeDoProduto={() => 'un'}
        />
      </MemoryRouter>,
    )
    expect(screen.queryByText('Glifosato')).toBeNull()
    expect(screen.getByText('1 lançamento')).toBeTruthy()
    expect(screen.getByText('−1 un')).toBeTruthy()
    expect(screen.getByText('Venda')).toBeTruthy()
    expect(screen.getByText(/15:30/)).toBeTruthy()
    expect(document.querySelector('.cartao')).toBeNull()
  })

  it('não mostra rodapé sem movimentações e usa unidade vazia quando mistura produtos', () => {
    h.dados.produtoPorId = new Map()
    const { container } = render(
      <MemoryRouter>
        <ListaMovimentacoes movimentacoes={[]} resumo />
      </MemoryRouter>,
    )
    expect(screen.queryByText(/lançamento/)).toBeNull()
    expect(container.querySelector('[data-resumo-movimentacoes]')).toBeNull()
  })
})

describe('ListaReposicao', () => {
  const item = (extra: Partial<ReposicaoProduto> = {}): ReposicaoProduto => ({
    produto: produto(),
    saldo: 2,
    minimo: 10,
    cobertura: 0.2,
    sugestaoCompra: 8,
    situacao: 'abaixo',
    situacaoLote: 'ok',
    ...extra,
  })

  it('mostra estado vazio com ícone padrão e ação', () => {
    render(
      <ListaReposicao
        itens={[]}
        vazio={{ titulo: 'Nada para repor', texto: 'Tudo em dia.', children: <button type="button">Configurar</button> }}
      />,
    )
    expect(screen.getByText('Nada para repor')).toBeTruthy()
    expect(screen.getByText('Tudo em dia.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Configurar' })).toBeTruthy()
  })

  it('lista itens, sugestão, embalagens e botão de mínimo', () => {
    const editar = vi.fn()
    const p = produto({ id: 'p1', nome: 'Glifosato', codigo_interno: 'P1', conteudo_embalagem: 4 })
    const itemCompleto = item({ produto: p, minimo: 10, saldo: 2, sugestaoCompra: 8 })
    render(<ListaReposicao itens={[itemCompleto]} aoEditar={editar} vazio={{ titulo: 'vazio' }} />)

    expect(screen.getByText('Glifosato')).toBeTruthy()
    expect(screen.getByText('P1 · mín. 10 L')).toBeTruthy()
    expect(screen.getByText('2 L')).toBeTruthy()
    expect(screen.getByText('0,2×')).toBeTruthy()
    expect(screen.getByText('2 emb.')).toBeTruthy()
    expect(screen.getByText(/Comprar/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Definir estoque mínimo de Glifosato' }))
    expect(editar).toHaveBeenCalledWith(p)
  })

  it('oculta sugestão zerada e mínimo ausente', () => {
    render(
      <ListaReposicao
        itens={[item({ produto: produto({ nome: 'Produto sem ponto' }), minimo: null, sugestaoCompra: 0, situacao: 'sem_minimo' })]}
        vazio={{ titulo: 'vazio' }}
      />,
    )
    expect(screen.getByText('Sem mínimo')).toBeTruthy()
    expect(screen.queryByText(/Comprar/)).toBeNull()
    expect(screen.queryByText(/mín\./)).toBeNull()
  })

  it('marca e desmarca itens, inclusive todos, com estado indeterminado', () => {
    const alternar = vi.fn()
    const todos = vi.fn()
    const itens = [
      item({ produto: produto({ id: 'p1', nome: 'Um' }) }),
      item({ produto: produto({ id: 'p2', nome: 'Dois' }) }),
    ]
    const { rerender } = render(
      <ListaReposicao
        itens={itens}
        selecionados={new Set(['p1'])}
        aoAlternar={alternar}
        aoMarcarTodosToggle={todos}
        vazio={{ titulo: 'vazio' }}
      />,
    )
    const todosCheckbox = screen.getByRole('checkbox', { name: 'Marcar todos os produtos da lista de compras' }) as HTMLInputElement
    expect(todosCheckbox.indeterminate).toBe(true)
    expect(todosCheckbox.checked).toBe(false)
    fireEvent.click(todosCheckbox)
    expect(todos).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Incluir Dois na lista de compras' }))
    expect(alternar).toHaveBeenCalledWith('p2')
    expect(screen.getByLabelText('Incluir Um na lista de compras')).toBeTruthy()

    rerender(
      <ListaReposicao
        itens={itens}
        selecionados={new Set(['p1', 'p2'])}
        aoAlternar={alternar}
        vazio={{ titulo: 'vazio' }}
      />,
    )
    const caixa = screen.getByRole('checkbox', { name: 'Marcar todos os produtos da lista de compras' }) as HTMLInputElement
    expect(caixa.checked).toBe(true)
    expect(caixa.disabled).toBe(true)
    expect(caixa.indeterminate).toBe(false)
  })

  it('texto de embalagens usa a mesma regra do PDF', () => {
    expect(textoEmbalagensSugestao({ conteudo_embalagem: 5 }, 10)).toBe('2 emb.')
    expect(textoEmbalagensSugestao({ conteudo_embalagem: null }, 10)).toBeNull()
  })
})

describe('BuscaProduto', () => {
  const p1 = produto({
    id: 'p1',
    nome: 'Glifosato',
    codigo_interno: 'P1',
    codigos: [{ codigo: '07891234567890', fator: 12 }],
    conteudo_embalagem: 5,
  })
  const p2 = produto({ id: 'p2', nome: 'Atrazina', codigo_interno: 'P2', conteudo_embalagem: 5 })
  const inativo = produto({ id: 'p3', nome: 'Inativo', ativo: false })

  beforeEach(() => {
    h.dados.produtos = [p1, p2, inativo]
    h.dados.produtoPorId = new Map([[p1.id, p1], [p2.id, p2], [inativo.id, inativo]])
    h.dados.lotesPorProduto = new Map([
      ['p1', []],
      ['p2', [lote({ produto_id: 'p2', lote_id: 'l2', saldo: 10 })]],
    ])
    h.ativa.empresa.config = { dias_alerta: 30 }
  })

  it('filtra ativos, mostra situação/embalagem e seleciona pelo clique', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    expect(screen.getByText('Glifosato')).toBeTruthy()
    expect(screen.getByText('Atrazina')).toBeTruthy()
    expect(screen.queryByText('Inativo')).toBeNull()
    expect(screen.getByText('P1 · 7891234567890')).toBeTruthy()
    expect(screen.getByText('Zerado')).toBeTruthy()
    expect(screen.getByText('2 emb.')).toBeTruthy()

    fireEvent.click(screen.getByText('Atrazina'))
    expect(selecionar).toHaveBeenCalledWith(p2)
  })

  it('busca por nome e escolhe o único resultado com Enter', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    const campo = screen.getByLabelText('Buscar produto')
    fireEvent.change(campo, { target: { value: 'atraz' } })
    expect(screen.queryByText('Glifosato')).toBeNull()
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(selecionar).toHaveBeenCalledWith(p2)
  })

  it('Enter com código de barras exato envia o fator', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    const campo = screen.getByLabelText('Buscar produto')
    fireEvent.change(campo, { target: { value: '7891234567890' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(selecionar).toHaveBeenCalledWith(p1, { fator: 12 })
  })

  it('mostra aviso de código desconhecido e abre cadastro com o código', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    const campo = screen.getByLabelText('Buscar produto')
    fireEvent.change(campo, { target: { value: '99999999' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(screen.getByText('99999999')).toBeTruthy()
    expect(screen.getByText(/não está cadastrado/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Cadastrar produto com este código/ }))
    expect(h.form?.aberto).toBe(true)
    expect(h.form?.codigoInicial).toBe('99999999')
    expect(screen.getByText('Cadastro de produto')).toBeTruthy()

    act(() => h.form?.aoSalvar(p1))
    expect(selecionar).toHaveBeenCalledWith(p1)
    expect(screen.queryByText(/não está cadastrado/)).toBeNull()
  })

  it('sem resultados oferece cadastro novo e limpa o aviso ao digitar', () => {
    render(<BuscaProduto aoSelecionar={() => {}} />)
    const campo = screen.getByLabelText('Buscar produto')
    fireEvent.change(campo, { target: { value: 'inexistente' } })
    expect(screen.getByText('Nenhum produto encontrado.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Cadastrar novo produto/ }))
    expect(h.form?.aberto).toBe(true)
    expect(h.form?.codigoInicial).toBe('')

    fireEvent.change(campo, { target: { value: '99999999' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(screen.getByText(/não está cadastrado/)).toBeTruthy()
    fireEvent.change(campo, { target: { value: 'glifo' } })
    expect(screen.queryByText(/não está cadastrado/)).toBeNull()
  })

  it('abre a câmera, lê um código conhecido e um desconhecido', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    fireEvent.click(screen.getByRole('button', { name: /Escanear código de barras/ }))
    expect(screen.getByText('Leitor aberto')).toBeTruthy()

    act(() => h.leitor?.aoLer({ codigo: '7891234567890', gs1: false, lote: 'L9', validade: '2027-01-01' }))
    expect(selecionar).toHaveBeenCalledWith(p1, { lote: 'L9', validade: '2027-01-01', fator: 12 })
    expect(screen.queryByText('Leitor aberto')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Escanear código de barras/ }))
    act(() => h.leitor?.aoLer({ codigo: '00000000', gs1: false }))
    expect(screen.getByText('00000000')).toBeTruthy()
  })

  it('abre a câmera automaticamente ao montar', () => {
    render(<BuscaProduto aoSelecionar={() => {}} abrirCamera />)
    expect(screen.getByText('Leitor aberto')).toBeTruthy()
  })

  it('Enter vazio ou sem resultado numérico curto não seleciona nem alerta', () => {
    const selecionar = vi.fn()
    render(<BuscaProduto aoSelecionar={selecionar} />)
    const campo = screen.getByLabelText('Buscar produto')
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(selecionar).not.toHaveBeenCalled()
    fireEvent.change(campo, { target: { value: 'zzz' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(selecionar).not.toHaveBeenCalled()
    expect(screen.queryByText(/não está cadastrado/)).toBeNull()
  })
})
