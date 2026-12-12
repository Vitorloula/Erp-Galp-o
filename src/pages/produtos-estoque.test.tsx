// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hojeISO, somarDias, somarMeses } from '../lib/formato'
import { intervaloParaInstantes, intervaloRapido } from '../lib/periodos'
import type { Categoria, Lote, Movimentacao, Produto } from '../lib/tipos'
import { Estoque } from './Estoque'
import { Historico } from './Historico'
import { ProdutoDetalhe } from './ProdutoDetalhe'
import { Produtos } from './Produtos'

const h = vi.hoisted(() => ({
  dados: {
    produtos: [] as Produto[],
    categorias: [] as Categoria[],
    lotes: [] as Lote[],
    produtoPorId: new Map<string, Produto>(),
    lotePorId: new Map<string, Lote>(),
    lotesPorProduto: new Map<string, Lote[]>(),
    nomeCategoria: (_id: string | null): string => 'Sem categoria',
    carregando: false,
    erro: null as string | null,
    versao: 0,
    recarregar: vi.fn(),
  },
  ativa: {
    empresa: {
      empresa_id: 'e1',
      nome: 'Empresa',
      segmento: 'galpao',
      config: { dias_alerta: 30 } as { dias_alerta?: number },
      papel: 'dono',
      estado: 'ativa',
    },
    loja: { id: 'l1', nome: 'Loja', ativo: true },
    lojas: [] as { id: string; nome: string; ativo: boolean }[],
    vinculos: [] as unknown[],
    pode: {} as Record<string, boolean>,
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  catalogo: {
    criarCategoria: vi.fn(),
    renomearCategoria: vi.fn(),
    excluirCategoria: vi.fn(),
    atualizarLote: vi.fn(),
    salvarEstoqueMinimo: vi.fn(),
  },
  movimentos: { listarMovimentacoes: vi.fn(), registrarCorrecao: vi.fn() },
  relatorio: { exportarComToast: vi.fn() },
}))

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ catalogo: h.catalogo, movimentos: h.movimentos }))
vi.mock('../lib/relatorio', () => ({
  exportarComToast: h.relatorio.exportarComToast,
  nomeArquivoListaCompra: (ext: 'xlsx' | 'pdf') => `lista-de-compras_teste.${ext}`,
  tituloEmpresa: (empresa: string, loja: string, variasLojas: boolean) => (variasLojas ? `${empresa} — ${loja}` : empresa),
}))
vi.mock('../components/ProdutoForm', () => ({
  ProdutoForm: (props: { aberto: boolean; produto?: Produto | null; aoFechar: () => void }) =>
    props.aberto ? (
      <div role="dialog" aria-label={props.produto ? 'Formulário de edição' : 'Formulário de cadastro'}>
        <p>{props.produto ? `Editando ${props.produto.nome}` : 'Novo produto'}</p>
        <button onClick={props.aoFechar}>Fechar formulário</button>
      </div>
    ) : null,
}))
vi.mock('../components/ImportarCatalogo', () => ({
  ImportarCatalogo: (props: { aberto: boolean; aoFechar: () => void }) =>
    props.aberto ? (
      <div role="dialog" aria-label="Importar catálogo">
        <p>Importação de catálogo</p>
        <button onClick={props.aoFechar}>Fechar importação</button>
      </div>
    ) : null,
}))
vi.mock('../components/CorrecaoModal', () => ({
  CorrecaoModal: (props: { movimentacao: { id: number } | null; aoFechar: () => void }) =>
    props.movimentacao ? (
      <div role="dialog" aria-label={`Correção do lançamento ${props.movimentacao.id}`}>
        <p>Corrigir lançamento #{props.movimentacao.id}</p>
        <button onClick={props.aoFechar}>Fechar correção</button>
      </div>
    ) : null,
}))

afterEach(cleanup)

const TODAS_PERMISSOES = {
  gravavel: true,
  movimentar: true,
  cadastrarProduto: true,
  corrigirLote: true,
  gerenciarCategorias: true,
  convidar: true,
  convidarGerente: true,
  gerenciarEquipe: true,
  gerenciarEmpresa: true,
  vender: true,
  cancelarVenda: true,
  gerenciarCaixas: true,
  verDivergencias: true,
  criarOrdem: true,
  moverOrdem: true,
  entregarOrdem: true,
  cancelarOrdem: true,
  verResultado: true,
  decidirFiscal: true,
}

const produto = (extra: Partial<Produto> = {}): Produto => ({
  id: 'p1',
  codigo_interno: 'P001',
  nome: 'Glifosato 480',
  categoria_id: 'c1',
  unidade: 'L',
  conteudo_embalagem: 20,
  estoque_minimo: 5,
  preco_venda: 120,
  custo_ultimo: 80,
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
  garantia_meses: 2,
  fabricante: 'Agro',
  observacao: 'Classe III',
  ativo: true,
  criado_em: '2026-01-01',
  codigos: [{ codigo: '07891234567890', fator: 1 }],
  ...extra,
})

const lote = (extra: Partial<Lote> = {}): Lote => ({
  lote_id: 'l1',
  produto_id: 'p1',
  lote: 'L1',
  validade: somarDias(hojeISO(), 300),
  saldo: 10,
  ultima_movimentacao: null,
  ...extra,
})

const categoria = (id: string, nome: string): Categoria => ({ id, nome })

const mov = (extra: Partial<Movimentacao> = {}): Movimentacao => ({
  id: 1,
  ocorrido_em: `${hojeISO()}T10:00:00`,
  registrado_em: `${hojeISO()}T10:00:00`,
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
  usuario_nome: 'Ana',
  ...extra,
})

function preparar(produtos: Produto[], categorias: Categoria[] = [], lotes: Lote[] = []) {
  h.dados.produtos = produtos
  h.dados.categorias = categorias
  h.dados.lotes = lotes
  h.dados.produtoPorId = new Map(produtos.map(p => [p.id, p]))
  h.dados.lotePorId = new Map(lotes.map(l => [l.lote_id, l]))
  const porProduto = new Map<string, Lote[]>()
  for (const l of lotes) {
    const lista = porProduto.get(l.produto_id)
    if (lista) lista.push(l)
    else porProduto.set(l.produto_id, [l])
  }
  h.dados.lotesPorProduto = porProduto
}

function renderProdutos() {
  return render(
    <MemoryRouter>
      <Produtos />
    </MemoryRouter>,
  )
}

function renderDetalhe(id = 'p1') {
  return render(
    <MemoryRouter initialEntries={[`/produtos/${id}`]}>
      <Routes>
        <Route path="/produtos/:id" element={<ProdutoDetalhe />} />
        <Route path="*" element={<p>Fora do produto</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderEstoque(entrada = '/estoque') {
  return render(
    <MemoryRouter initialEntries={[entrada]}>
      <Routes>
        <Route path="/estoque" element={<Estoque />} />
        <Route path="/produtos/:id" element={<p>Detalhe do produto</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderHistorico(entrada = '/historico') {
  return render(
    <MemoryRouter initialEntries={[entrada]}>
      <Routes>
        <Route path="/historico" element={<Historico />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  localStorage.clear()
  h.dados.produtos = []
  h.dados.categorias = []
  h.dados.lotes = []
  h.dados.produtoPorId = new Map()
  h.dados.lotePorId = new Map()
  h.dados.lotesPorProduto = new Map()
  h.dados.nomeCategoria = (id: string | null) => {
    const achada = h.dados.categorias.find(c => c.id === id)
    return achada?.nome ?? 'Sem categoria'
  }
  h.dados.carregando = false
  h.dados.erro = null
  h.dados.versao = 0
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue([])

  h.ativa.empresa = {
    empresa_id: 'e1',
    nome: 'Empresa',
    segmento: 'galpao',
    config: { dias_alerta: 30 },
    papel: 'dono',
    estado: 'ativa',
  }
  h.ativa.loja = { id: 'l1', nome: 'Loja', ativo: true }
  h.ativa.lojas = [h.ativa.loja]
  h.ativa.pode = { ...TODAS_PERMISSOES }

  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()

  h.catalogo.criarCategoria.mockReset()
  h.catalogo.criarCategoria.mockResolvedValue({ id: 'c3', nome: 'Nova categoria' })
  h.catalogo.renomearCategoria.mockReset()
  h.catalogo.renomearCategoria.mockResolvedValue(undefined)
  h.catalogo.excluirCategoria.mockReset()
  h.catalogo.excluirCategoria.mockResolvedValue(undefined)
  h.catalogo.atualizarLote.mockReset()
  h.catalogo.atualizarLote.mockResolvedValue(undefined)
  h.catalogo.salvarEstoqueMinimo.mockReset()
  h.catalogo.salvarEstoqueMinimo.mockResolvedValue(null)

  h.movimentos.listarMovimentacoes.mockReset()
  h.movimentos.listarMovimentacoes.mockResolvedValue([])
  h.movimentos.registrarCorrecao.mockReset()

  h.relatorio.exportarComToast.mockReset()
  h.relatorio.exportarComToast.mockResolvedValue(true)
})

// ───────────────────────────────────────── Produtos ─────────────────────────────────────────

describe('Produtos', () => {
  it('mostra carregando enquanto o catálogo não chegou', () => {
    h.dados.carregando = true
    renderProdutos()
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Produtos' })).toBeNull()
  })

  it('lista produtos ativos, busca por texto, filtra categoria e exibe inativos', () => {
    preparar(
      [
        produto(),
        produto({ id: 'p2', codigo_interno: 'P002', nome: 'Adubo NPK', categoria_id: 'c2', preco_venda: 45, fabricante: 'Campo', observacao: null }),
        produto({ id: 'p3', codigo_interno: 'P003', nome: 'Produto antigo', categoria_id: 'c2', ativo: false }),
      ],
      [categoria('c1', 'Defensivos'), categoria('c2', 'Fertilizantes')],
      [
        lote({ lote_id: 'l1', produto_id: 'p1', lote: 'L1', validade: somarDias(hojeISO(), -2), saldo: 10 }),
        lote({ lote_id: 'l2', produto_id: 'p2', lote: 'L2', validade: somarDias(hojeISO(), 300), saldo: 0 }),
      ],
    )
    renderProdutos()

    expect(screen.getByRole('heading', { name: 'Produtos' })).toBeTruthy()
    expect(screen.getByText('2 produtos ativos')).toBeTruthy()
    expect(screen.getByText('Glifosato 480')).toBeTruthy()
    expect(screen.getByText('Adubo NPK')).toBeTruthy()
    expect(screen.getByText('Defensivos')).toBeTruthy()
    expect(screen.getByText(/120,00/)).toBeTruthy()
    expect(screen.getByText('Vencido')).toBeTruthy()
    expect(screen.getByText('Zerado')).toBeTruthy()
    expect(screen.queryByText('Produto antigo')).toBeNull()
    expect(screen.getAllByRole('link').some(a => a.getAttribute('href') === '/produtos/p1')).toBe(true)

    const busca = screen.getByLabelText('Buscar')
    fireEvent.change(busca, { target: { value: 'campo' } })
    expect(screen.getByText('Adubo NPK')).toBeTruthy()
    expect(screen.queryByText('Glifosato 480')).toBeNull()

    fireEvent.change(busca, { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c2' } })
    expect(screen.getByText('Adubo NPK')).toBeTruthy()
    expect(screen.queryByText('Glifosato 480')).toBeNull()

    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '' } })
    fireEvent.click(screen.getByLabelText('Mostrar inativos'))
    expect(screen.getByText('Produto antigo')).toBeTruthy()
    expect(screen.getByText('inativo')).toBeTruthy()
  })

  it('pagina a lista e volta à primeira página ao buscar', () => {
    preparar(
      Array.from({ length: 51 }, (_, i) =>
        produto({
          id: `p${i + 1}`,
          codigo_interno: `P${String(i + 1).padStart(3, '0')}`,
          nome: `Produto ${i + 1}`,
          categoria_id: null,
          estoque_minimo: null,
          fabricante: null,
          observacao: null,
        }),
      ),
      [],
      [],
    )
    renderProdutos()

    expect(screen.getByText('51 produtos ativos')).toBeTruthy()
    expect(screen.getByText(/1–50 de 51 produtos/)).toBeTruthy()
    expect(screen.getByText('Produto 1')).toBeTruthy()
    expect(screen.queryByText('Produto 51')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(screen.getByText(/51–51 de 51 produtos/)).toBeTruthy()
    expect(screen.getByText('Produto 51')).toBeTruthy()
    expect(screen.queryByText('Produto 1')).toBeNull()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'Produto 51' } })
    expect(screen.getByText('Produto 51')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: /Paginação de produtos/ })).toBeNull()
  })

  it('mostra estado vazio e abre o cadastro pelo botão do vazio', () => {
    preparar([produto()], [categoria('c1', 'Defensivos')], [lote()])
    renderProdutos()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'inexistente' } })
    expect(screen.getByText('Nenhum produto encontrado')).toBeTruthy()

    const botoes = screen.getAllByRole('button', { name: 'Novo produto' })
    fireEvent.click(botoes[botoes.length - 1])
    expect(screen.getByRole('dialog', { name: 'Formulário de cadastro' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar formulário' }))
    expect(screen.queryByRole('dialog', { name: 'Formulário de cadastro' })).toBeNull()
  })

  it('abre importação e cadastro quando tem permissão; esconde sem permissão', () => {
    preparar([produto()], [categoria('c1', 'Defensivos')], [lote()])
    const { rerender } = renderProdutos()

    expect(screen.queryByRole('button', { name: 'Categorias' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }))
    expect(screen.getByRole('dialog', { name: 'Importar catálogo' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar importação' }))

    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    expect(screen.getByRole('dialog', { name: 'Formulário de cadastro' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar formulário' }))

    h.ativa.pode = { ...TODAS_PERMISSOES, cadastrarProduto: false, gerenciarCategorias: false }
    rerender(
      <MemoryRouter>
        <Produtos />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: 'Categorias' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Importar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Novo produto' })).toBeNull()
  })

  it('gerencia categorias: cria, renomeia, exclui e mostra erro', async () => {
    preparar([produto()], [categoria('c1', 'Defensivos'), categoria('c2', 'Bebidas')], [lote()])
    renderProdutos()

    fireEvent.click(screen.getByRole('button', { name: 'Categorias' }))
    expect(screen.getByRole('heading', { name: 'Categorias de produtos' })).toBeTruthy()
    expect(screen.getByText('1 produto(s)')).toBeTruthy()
    expect(screen.getByText('0 produto(s)')).toBeTruthy()

    const nova = screen.getByLabelText('Nova categoria') as HTMLInputElement
    const criar = screen.getByRole('button', { name: 'Criar' }) as HTMLButtonElement
    expect(criar.disabled).toBe(true)
    fireEvent.change(nova, { target: { value: 'Sementes' } })
    expect(criar.disabled).toBe(false)
    fireEvent.submit(nova.closest('form')!)
    await waitFor(() => expect(h.catalogo.criarCategoria).toHaveBeenCalledWith('e1', 'Sementes'))
    expect(h.dados.recarregar).toHaveBeenCalledWith('catalogo')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Categoria Sementes criada.')
    await waitFor(() => expect(nova.value).toBe(''))

    fireEvent.click(screen.getByRole('button', { name: 'Renomear Bebidas' }))
    const nome = screen.getByLabelText('Novo nome para Bebidas') as HTMLInputElement
    expect(nome.value).toBe('Bebidas')
    fireEvent.change(nome, { target: { value: 'Bebidas finas' } })
    fireEvent.submit(nome.closest('form')!)
    await waitFor(() => expect(h.catalogo.renomearCategoria).toHaveBeenCalledWith('c2', 'Bebidas finas'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Categoria renomeada.')
    expect(screen.queryByLabelText('Novo nome para Bebidas')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Excluir Bebidas' }))
    expect(screen.getByText('Excluir Bebidas?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Não' }))
    expect(screen.queryByText('Excluir Bebidas?')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Excluir Bebidas' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(h.catalogo.excluirCategoria).toHaveBeenCalledWith('c2'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Categoria Bebidas excluída.')

    h.catalogo.criarCategoria.mockRejectedValueOnce(new Error('Categoria duplicada'))
    fireEvent.change(nova, { target: { value: 'Defensivos' } })
    fireEvent.submit(nova.closest('form')!)
    expect(await screen.findByText('Categoria duplicada')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('heading', { name: 'Categorias de produtos' })).toBeNull()
  })
})

// ─────────────────────────────────────── ProdutoDetalhe ───────────────────────────────────────

describe('ProdutoDetalhe', () => {
  const prepararDetalhe = () => {
    const p = produto({
      codigos: [
        { codigo: '07891234567890', fator: 1 },
        { codigo: '17891234567897', fator: 12 },
      ],
    })
    const antigo = lote({
      lote_id: 'l2',
      lote: 'L-OLD',
      validade: somarDias(hojeISO(), -10),
      saldo: 5,
      ultima_movimentacao: `${hojeISO()}T09:00:00`,
    })
    const novo = lote({ lote_id: 'l1', lote: 'L-NEW', validade: somarDias(hojeISO(), 200), saldo: 10 })
    const zerado = lote({ lote_id: 'l3', lote: 'L-ZERO', validade: null, saldo: 0 })
    preparar([p], [categoria('c1', 'Defensivos')], [novo, antigo, zerado])
    h.movimentos.listarMovimentacoes.mockResolvedValue([
      mov({ id: 1, ocorrido_em: `${hojeISO()}T10:00:00`, documento: 'NF-1', usuario_nome: 'Ana', observacao: 'Compra' }),
      mov({ id: 2, tipo: 'SAIDA', quantidade: 2, delta: -2, ocorrido_em: `${hojeISO()}T11:00:00`, usuario_nome: 'Bia', observacao: null }),
    ])
    return { p, antigo }
  }

  it('mostra carregando antes do catálogo', () => {
    h.dados.carregando = true
    renderDetalhe()
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(screen.queryByText('Produto não encontrado')).toBeNull()
  })

  it('mostra produto não encontrado com link de volta', () => {
    preparar([], [], [])
    renderDetalhe('p404')
    expect(screen.getByText('Produto não encontrado')).toBeTruthy()
    const voltar = screen.getByRole('link', { name: 'Voltar para produtos' })
    expect(voltar.getAttribute('href')).toBe('/produtos')
  })

  it('exibe dados, lotes em FEFO, movimentações e abre edição/correção', async () => {
    prepararDetalhe()
    renderDetalhe()

    expect(await screen.findByRole('heading', { name: 'Glifosato 480' })).toBeTruthy()
    expect(screen.getByText('Defensivos')).toBeTruthy()
    expect(screen.getByText('15 L')).toBeTruthy()
    expect(screen.getByText('0,75 emb.')).toBeTruthy()
    expect(screen.getByText('Códigos de barras')).toBeTruthy()
    expect(screen.getByText(/7891234567890, 17891234567897 \(×12\)/)).toBeTruthy()
    expect(screen.getByText(/120,00/)).toBeTruthy()
    expect(screen.getByText(/80,00/)).toBeTruthy()
    expect(screen.getByText('2 meses')).toBeTruthy()
    expect(screen.getByText('Litros (L)')).toBeTruthy()
    expect(screen.getByText('Classe III')).toBeTruthy()
    expect(screen.getAllByText(/Vencido há 10 dias/).length).toBeGreaterThan(0)

    expect(screen.getByRole('link', { name: /Entrada/ }).getAttribute('href')).toBe('/movimentar?tipo=entrada&produto=p1')
    expect(screen.getByRole('link', { name: /Saída/ }).getAttribute('href')).toBe('/movimentar?tipo=saida&produto=p1')
    expect(screen.getByRole('link', { name: /Ajuste/ }).getAttribute('href')).toBe('/movimentar?tipo=ajuste&produto=p1')

    const lotesVisiveis = Array.from(document.querySelectorAll('[data-lote]')).map(el => el.getAttribute('data-lote'))
    expect(lotesVisiveis).toEqual(['L-OLD', 'L-NEW'])
    fireEvent.click(screen.getByLabelText('Mostrar lotes zerados'))
    await waitFor(() =>
      expect(Array.from(document.querySelectorAll('[data-lote]')).map(el => el.getAttribute('data-lote'))).toEqual([
        'L-OLD',
        'L-NEW',
        'L-ZERO',
      ]),
    )

    expect(await screen.findByText('NF-1')).toBeTruthy()
    expect(screen.getByText('#1')).toBeTruthy()
    expect(screen.getByText('#2')).toBeTruthy()
    expect(screen.getAllByText(/Ana/).length).toBeGreaterThan(0)
    expect(screen.getByText('Compra')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: 'Corrigir lançamento' })[0])
    expect(screen.getByRole('dialog', { name: 'Correção do lançamento 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar correção' }))

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.getByRole('dialog', { name: 'Formulário de edição' })).toBeTruthy()
    expect(screen.getByText('Editando Glifosato 480')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar formulário' }))
  })

  it('corrige o lote com presets, salva e exibe erro sem fechar', async () => {
    prepararDetalhe()
    renderDetalhe()
    await screen.findByText('NF-1')

    fireEvent.click(screen.getAllByTitle('Corrigir número do lote / validade')[0])
    expect(screen.getByRole('heading', { name: 'Corrigir dados do lote' })).toBeTruthy()
    const numero = screen.getByLabelText('Lote') as HTMLInputElement
    const validade = screen.getByLabelText('Validade') as HTMLInputElement
    expect(numero.value).toBe('L-OLD')
    expect(validade.value).toBe(somarDias(hojeISO(), -10))

    fireEvent.change(numero, { target: { value: 'L-CORRIGIDO' } })
    fireEvent.click(screen.getByRole('button', { name: '+3 meses' }))
    expect(validade.value).toBe(somarMeses(hojeISO(), 3))
    fireEvent.click(screen.getByRole('button', { name: 'Sem validade' }))
    expect(validade.value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '+3 meses' }))

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(h.catalogo.atualizarLote).toHaveBeenCalledWith('l2', { lote: 'L-CORRIGIDO', validade: somarMeses(hojeISO(), 3) }),
    )
    expect(h.toast.sucesso).toHaveBeenCalledWith('Lote atualizado.')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Corrigir dados do lote' })).toBeNull())

    h.catalogo.atualizarLote.mockRejectedValueOnce(new Error('Lote já existe'))
    fireEvent.click(screen.getAllByTitle('Corrigir número do lote / validade')[0])
    fireEvent.change(screen.getByLabelText('Lote'), { target: { value: 'L-DUPLICADO' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Lote já existe')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Corrigir dados do lote' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('heading', { name: 'Corrigir dados do lote' })).toBeNull()
  })

  it('esconde ações sem permissão', async () => {
    prepararDetalhe()
    h.ativa.pode = { ...TODAS_PERMISSOES, movimentar: false, cadastrarProduto: false, corrigirLote: false }
    renderDetalhe()
    await screen.findByText('NF-1')

    expect(screen.queryByRole('link', { name: /Entrada/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Saída/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Ajuste/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    expect(screen.queryAllByTitle('Corrigir número do lote / validade')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Corrigir lançamento' })).toBeNull()
  })

  it('mostra produto inativo sem códigos, sem lotes e sem movimentações', async () => {
    const semDados = produto({
      ativo: false,
      categoria_id: null,
      unidade: 'un',
      conteudo_embalagem: null,
      estoque_minimo: null,
      preco_venda: null,
      custo_ultimo: null,
      garantia_meses: 1,
      fabricante: null,
      observacao: null,
      codigos: [],
    })
    preparar([semDados], [], [])
    renderDetalhe()

    expect(await screen.findByRole('heading', { name: 'Glifosato 480' })).toBeTruthy()
    expect(screen.getByText('inativo')).toBeTruthy()
    expect(screen.getByText('Sem categoria')).toBeTruthy()
    expect(screen.getByText('Sem código (busca manual)')).toBeTruthy()
    expect(screen.getByText('1 mês')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5)
    expect(screen.getByText('Nenhum lote com saldo. Produto sem estoque.')).toBeTruthy()
    expect(await screen.findByText('Nenhuma movimentação para este produto.')).toBeTruthy()
  })

  it('cai para lista vazia quando o histórico falha', async () => {
    const p = produto({ codigos: [] })
    preparar([p], [categoria('c1', 'Defensivos')], [lote()])
    h.movimentos.listarMovimentacoes.mockRejectedValue(new Error('Sem conexão'))
    renderDetalhe()

    expect(await screen.findByText('Nenhuma movimentação para este produto.')).toBeTruthy()
    expect(screen.queryByText('Sem conexão')).toBeNull()
  })
})

// ───────────────────────────────────────── Estoque ─────────────────────────────────────────

describe('Estoque', () => {
  const prepararEstoque = () => {
    const p1 = produto({ id: 'p1', nome: 'Glifosato', codigo_interno: 'P001', categoria_id: 'c1', unidade: 'L' })
    const p2 = produto({
      id: 'p2',
      nome: 'Adubo',
      codigo_interno: 'P002',
      categoria_id: 'c1',
      unidade: 'kg',
      conteudo_embalagem: null,
      estoque_minimo: 10,
      preco_venda: 10,
      custo_ultimo: 5,
      garantia_meses: null,
      fabricante: null,
      observacao: null,
      codigos: [],
    })
    const p3 = produto({
      id: 'p3',
      nome: 'Semente',
      codigo_interno: 'P003',
      categoria_id: 'c1',
      unidade: 'sc',
      conteudo_embalagem: null,
      estoque_minimo: 3,
      codigos: [],
    })
    const p4 = produto({
      id: 'p4',
      nome: 'Ureia',
      codigo_interno: 'P004',
      categoria_id: 'c2',
      unidade: 'kg',
      conteudo_embalagem: null,
      estoque_minimo: null,
      codigos: [],
    })
    const p5 = produto({ id: 'p5', nome: 'Serviço', codigo_interno: 'P005', controla_estoque: false, ativo: true })
    const p6 = produto({ id: 'p6', nome: 'Inativo', codigo_interno: 'P006', ativo: false })
    const lotes = [
      lote({ lote_id: 'l1', produto_id: 'p1', lote: 'L1', saldo: 10, validade: somarDias(hojeISO(), 300) }),
      lote({ lote_id: 'l2', produto_id: 'p2', lote: 'L2', saldo: 2, validade: somarDias(hojeISO(), -5) }),
      lote({ lote_id: 'l4', produto_id: 'p4', lote: 'L4', saldo: 20, validade: somarDias(hojeISO(), 10) }),
    ]
    preparar([p1, p2, p3, p4, p5, p6], [categoria('c1', 'Defensivos'), categoria('c2', 'Fertilizantes')], lotes)
    return { p1, p2, p3, p4 }
  }

  it('mostra carregando enquanto o estoque não chegou', () => {
    h.dados.carregando = true
    renderEstoque()
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Estoque atual' })).toBeNull()
  })

  it('lista linhas por lote, contadores e navega ao clicar na linha', () => {
    prepararEstoque()
    renderEstoque()

    expect(screen.getByRole('heading', { name: 'Estoque atual' })).toBeTruthy()
    const grupo = screen.getByRole('group', { name: 'Filtrar estoque' })
    expect(within(grupo).getByRole('button', { name: /^Todos\s*4$/ })).toBeTruthy()
    expect(within(grupo).getByRole('button', { name: /^Vencidos\s*1$/ })).toBeTruthy()
    expect(within(grupo).getByRole('button', { name: /^Zerados\s*1$/ })).toBeTruthy()
    expect(within(grupo).getByRole('button', { name: /^Vencem em 30 dias\s*1$/ })).toBeTruthy()
    expect(within(grupo).getByRole('button', { name: /^Repor\s*2$/ })).toBeTruthy()
    expect(within(grupo).getByRole('button', { name: /^Em dia\s*1$/ })).toBeTruthy()

    const linhas = document.querySelectorAll('tbody tr')
    expect(linhas).toHaveLength(4)
    expect(Array.from(linhas).map(tr => tr.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Glifosato'), expect.stringContaining('Adubo'), expect.stringContaining('Semente'), expect.stringContaining('Ureia')]),
    )
    expect(document.body.textContent).not.toContain('Serviço')

    expect(screen.getAllByRole('link', { name: 'Baixa' }).length).toBe(3)
    expect(screen.getAllByRole('link', { name: 'Baixa' })[0].getAttribute('href')).toContain('/movimentar?tipo=saida&produto=p2&lote=l2')
    expect(screen.getByRole('link', { name: 'Exportar' }).getAttribute('href')).toBe('/relatorios')

    fireEvent.click(linhas[0])
    expect(screen.getByText('Detalhe do produto')).toBeTruthy()
  })

  it('filtra por busca, categoria, situação e ordena as linhas', () => {
    prepararEstoque()
    renderEstoque()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'Adubo' } })
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(document.querySelector('tbody tr')?.textContent).toContain('Adubo')
    expect(screen.queryByText('Glifosato')).toBeNull()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c2' } })
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(document.querySelector('tbody tr')?.textContent).toContain('Ureia')
    expect(screen.queryByText('Adubo')).toBeNull()

    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'validade' } })
    expect(document.querySelector('tbody tr')?.textContent).toContain('Adubo')

    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'situacao' } })
    expect(Array.from(document.querySelectorAll('tbody tr')).map(tr => tr.getAttribute('data-situacao'))).toEqual([
      'vencido',
      'zerado',
      'vencendo',
      'ok',
    ])

    fireEvent.click(screen.getByRole('button', { name: /^Vencidos\s*1$/ }))
    expect(screen.getByRole('button', { name: /^Vencidos\s*1$/ }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(document.querySelector('tbody tr')?.textContent).toContain('Adubo')

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'Glifosato' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c1' } })
    expect(screen.getByText('Nada encontrado')).toBeTruthy()

    const link = screen.getByRole('link', { name: 'Exportar' }).getAttribute('href')!
    const url = new URL(link, 'http://local')
    expect(url.pathname).toBe('/relatorios')
    expect(url.searchParams.get('situacao')).toBe('vencido')
    expect(url.searchParams.get('q')).toBe('Glifosato')
    expect(url.searchParams.get('categoria')).toBe('c1')
  })

  it('mostra vazio quando a busca não encontra nada', () => {
    prepararEstoque()
    renderEstoque()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'produto que não existe' } })
    expect(screen.getByText('Nada encontrado')).toBeTruthy()
    expect(screen.getByText('Ajuste a busca ou os filtros.')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: /Paginação de lotes/ })).toBeNull()
  })

  it('lista de compras: dica, seleção, marcar todos, limpar e definir mínimo', async () => {
    const { p2 } = prepararEstoque()
    renderEstoque()

    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*2$/ }))
    expect(screen.getByText(/Marque os produtos que vai comprar/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Fechar dica'))
    expect(localStorage.getItem('dica-lista-compras')).toBe('1')
    expect(screen.queryByText(/Marque os produtos que vai comprar/)).toBeNull()

    expect(document.querySelectorAll('[data-reposicao]')).toHaveLength(2)
    expect(stripAcentos(document.querySelector('[data-reposicao]')?.textContent ?? '')).toContain('Adubo')
    expect(screen.getByText('Selecione produtos para baixar a lista')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Baixar PDF/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'validade' } })
    expect(document.querySelector('[data-reposicao]')?.getAttribute('data-reposicao')).toBe('p3')
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'nome' } })
    expect(document.querySelector('[data-reposicao]')?.getAttribute('data-reposicao')).toBe('p2')

    fireEvent.click(screen.getByLabelText('Incluir Adubo na lista de compras'))
    expect(screen.getByText('1 de 2 selecionado')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Marcar todos' }))
    expect(screen.getByText('2 de 2 selecionados')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Desmarcar todos' })).toBeTruthy()
    expect((screen.getByLabelText('Marcar todos os produtos da lista de compras') as HTMLInputElement).checked).toBe(true)

    fireEvent.click(screen.getByLabelText('Marcar todos os produtos da lista de compras'))
    expect(screen.getByText('Selecione produtos para baixar a lista')).toBeTruthy()
    expect((screen.getByLabelText('Marcar todos os produtos da lista de compras') as HTMLInputElement).checked).toBe(false)

    fireEvent.click(screen.getByLabelText('Incluir Adubo na lista de compras'))
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(screen.getByText('Selecione produtos para baixar a lista')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Definir estoque mínimo de Adubo' }))
    expect(screen.getByRole('heading', { name: 'Estoque mínimo — Adubo' })).toBeTruthy()
    const campo = screen.getByLabelText('Estoque mínimo (ponto de pedido)')
    expect((campo as HTMLInputElement).value).toBe('10')
    fireEvent.change(campo, { target: { value: '8' } })
    fireEvent.submit(document.getElementById('form-minimo')!)
    await waitFor(() => expect(h.catalogo.salvarEstoqueMinimo).toHaveBeenCalledWith('e1', p2, 8))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Mínimo de Adubo atualizado.')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Estoque mínimo — Adubo' })).toBeNull())

    h.catalogo.salvarEstoqueMinimo.mockRejectedValueOnce(new Error('Falha ao salvar mínimo'))
    fireEvent.click(screen.getByRole('button', { name: 'Definir estoque mínimo de Adubo' }))
    fireEvent.change(screen.getByLabelText('Estoque mínimo (ponto de pedido)'), { target: { value: '4' } })
    fireEvent.submit(document.getElementById('form-minimo')!)
    expect(await screen.findByText('Falha ao salvar mínimo')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Estoque mínimo — Adubo' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('heading', { name: 'Estoque mínimo — Adubo' })).toBeNull()
  })

  it('lista de compras vazia: nada para repor e recorte sem resultado', () => {
    const { p1, p2, p3, p4 } = prepararEstoque()
    const semMinimo = [p1, p2, p3, p4].map(p => ({ ...p, estoque_minimo: null }))
    preparar([...semMinimo], [categoria('c1', 'Defensivos'), categoria('c2', 'Fertilizantes')], h.dados.lotes)
    renderEstoque()

    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*0$/ }))
    expect(screen.getByText('Nada para repor')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Ações da lista de compras' })).toBeNull()
  })

  it('não repete a dica quando ela já foi dispensada', () => {
    prepararEstoque()
    localStorage.setItem('dica-lista-compras', '1')
    renderEstoque()

    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*2$/ }))
    expect(screen.queryByText(/Marque os produtos que vai comprar/)).toBeNull()
    expect(screen.queryByLabelText('Fechar dica')).toBeNull()
  })

  it('recorte da lista de compras sem resultado permite limpar os filtros', () => {
    prepararEstoque()
    renderEstoque()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'nada aqui' } })
    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*0$/ }))
    expect(screen.getByText('Nada encontrado')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('')
    expect(document.querySelectorAll('[data-reposicao]').length).toBe(2)
  })

  it('exporta a lista de compras em Excel e PDF com o recorte selecionado', async () => {
    prepararEstoque()
    let liberar: () => void = () => {}
    h.relatorio.exportarComToast.mockImplementationOnce((opcoes: { aoMudarEstado?: (f: string | null) => void }) => {
      opcoes.aoMudarEstado?.('xlsx')
      return new Promise<boolean>(resolve => {
        liberar = () => {
          opcoes.aoMudarEstado?.(null)
          resolve(true)
        }
      })
    })
    renderEstoque()

    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*2$/ }))
    fireEvent.click(screen.getByLabelText('Incluir Adubo na lista de compras'))
    fireEvent.click(screen.getByRole('button', { name: /Baixar Excel/ }))

    const opcoes = h.relatorio.exportarComToast.mock.calls[0][0] as {
      formato: string
      nome: string
      avisos: unknown
      gerar: unknown
    }
    expect(opcoes.formato).toBe('xlsx')
    expect(opcoes.nome).toBe('lista-de-compras_teste.xlsx')
    expect(opcoes.avisos).toBe(h.toast)
    expect(typeof opcoes.gerar).toBe('function')
    expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Gerando arquivo…')).toBeTruthy()

    await act(async () => {
      liberar()
    })
    await waitFor(() => expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(false))

    fireEvent.click(screen.getByRole('button', { name: /Baixar PDF/ }))
    expect(h.relatorio.exportarComToast.mock.calls[1][0].formato).toBe('pdf')
    expect(h.relatorio.exportarComToast.mock.calls[1][0].nome).toBe('lista-de-compras_teste.pdf')
  })

  it('sem permissão de movimentar esconde baixa e edição de mínimo', () => {
    prepararEstoque()
    h.ativa.pode = { ...TODAS_PERMISSOES, movimentar: false }
    renderEstoque()

    expect(screen.queryAllByRole('link', { name: 'Baixa' })).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: /^Repor\s*2$/ }))
    expect(screen.queryByRole('button', { name: 'Definir estoque mínimo de Adubo' })).toBeNull()
  })
})

// ───────────────────────────────────────── Histórico ─────────────────────────────────────────

describe('Histórico', () => {
  const prepararHistorico = () => {
    const p1 = produto({ id: 'p1', nome: 'Glifosato', codigo_interno: 'P001', codigos: [{ codigo: '07891234567890', fator: 1 }] })
    const p2 = produto({ id: 'p2', nome: 'Adubo', codigo_interno: 'P002', codigos: [] })
    const l1 = lote({ lote_id: 'l1', produto_id: 'p1', lote: 'L1', saldo: 10, validade: somarDias(hojeISO(), 300) })
    const l2 = lote({ lote_id: 'l2', produto_id: 'p2', lote: 'L2', saldo: 5, validade: null })
    preparar([p1, p2], [categoria('c1', 'Defensivos')], [l1, l2])
    h.movimentos.listarMovimentacoes.mockResolvedValue([
      mov({ id: 1, lote_id: 'l1', documento: 'NF-1', usuario_nome: 'Ana', observacao: 'Compra inicial' }),
      mov({ id: 2, tipo: 'SAIDA', quantidade: 2, delta: -2, ocorrido_em: `${hojeISO()}T11:00:00`, usuario_nome: 'Bia', observacao: null }),
      mov({ id: 3, tipo: 'AJUSTE', produto_id: 'p2', lote_id: 'l2', quantidade: 1, delta: 1, ocorrido_em: `${hojeISO()}T12:00:00`, documento: 'INV', observacao: 'Inventário' }),
      mov({ id: 4, tipo: 'CORRECAO', produto_id: 'p2', lote_id: 'l2', quantidade: 1, delta: 1, ocorrido_em: `${hojeISO()}T13:00:00`, referencia_id: 1, usuario_nome: 'Ana', observacao: null }),
    ])
  }

  it('mostra carregando antes da consulta', () => {
    h.movimentos.listarMovimentacoes.mockReturnValue(new Promise(() => {}))
    renderHistorico()
    expect(screen.getByText('Carregando...')).toBeTruthy()
  })

  it('lista movimentações com resumo, correção e aviso de proteção', async () => {
    prepararHistorico()
    renderHistorico()

    expect(await screen.findByText('4 lançamento(s) no período')).toBeTruthy()
    expect(screen.getAllByText('Glifosato').length).toBe(2)
    expect(screen.getAllByText('Adubo').length).toBe(2)
    expect(screen.getByText('NF-1')).toBeTruthy()
    expect(screen.getByText('INV')).toBeTruthy()
    expect(screen.getByText('corrige #1')).toBeTruthy()
    expect(screen.getByText('corrigida')).toBeTruthy()
    expect(screen.getByText(/O histórico é protegido/)).toBeTruthy()

    const resumo = document.querySelector('[data-resumo-movimentacoes]') as HTMLElement
    expect(within(resumo).getByText('4 lançamentos')).toBeTruthy()
    expect(within(resumo).getByText('+10 L')).toBeTruthy()
    expect(within(resumo).getByText('−2 L')).toBeTruthy()
    expect(within(resumo).getByText('+2 L')).toBeTruthy()

    const corrigir = screen.getAllByRole('button', { name: 'Corrigir lançamento' })
    expect(corrigir).toHaveLength(2)
    fireEvent.click(corrigir[0])
    expect(screen.getByRole('dialog', { name: 'Correção do lançamento 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar correção' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('filtra por tipo de movimentação', async () => {
    prepararHistorico()
    renderHistorico()
    await screen.findByText('4 lançamento(s) no período')

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'SAIDA' } })
    expect(await screen.findByText('1 lançamento(s) no período')).toBeTruthy()
    expect(screen.getByText('#2')).toBeTruthy()
    expect(screen.queryByText('#1')).toBeNull()

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'ENTRADA' } })
    expect(await screen.findByText('#1')).toBeTruthy()
    expect(screen.queryByText('#2')).toBeNull()

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: '' } })
    expect(await screen.findByText('4 lançamento(s) no período')).toBeTruthy()
  })

  it('busca por texto ignorando acentos depois do debounce', async () => {
    prepararHistorico()
    renderHistorico()
    await screen.findByText('4 lançamento(s) no período')

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'inventario' } })
    await waitFor(() => expect(screen.queryByText('#1')).toBeNull())
    expect(screen.getByText('#3')).toBeTruthy()
    expect(screen.queryByText('#2')).toBeNull()
  })

  it.each([
    ['L2', '#3'],
    ['NF-1', '#1'],
    ['Bia', '#2'],
  ])('busca por %s vinda da URL', async (termo, esperado) => {
    prepararHistorico()
    renderHistorico(`/historico?q=${encodeURIComponent(termo)}`)

    expect(await screen.findByText(esperado)).toBeTruthy()
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe(termo)
  })

  it('troca período rápido e personalizado e consulta os instantes certos', async () => {
    prepararHistorico()
    renderHistorico()
    await screen.findByText('4 lançamento(s) no período')

    expect(h.movimentos.listarMovimentacoes.mock.calls[0][2]).toEqual(intervaloParaInstantes(intervaloRapido('7dias')))

    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(h.movimentos.listarMovimentacoes.mock.calls.length).toBe(2))
    expect(h.movimentos.listarMovimentacoes.mock.calls[1][2]).toEqual(intervaloParaInstantes(intervaloRapido('hoje')))
    expect(screen.getByRole('button', { name: 'Hoje' }).getAttribute('aria-pressed')).toBe('true')

    // Volta ao período padrão: o intervalo inicial é o de 7 dias (o mesmo estado de "personalizado").
    fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 dias' }))
    await waitFor(() => expect(h.movimentos.listarMovimentacoes.mock.calls.length).toBe(3))
    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }))
    const de = screen.getByLabelText('De') as HTMLInputElement
    const ate = screen.getByLabelText('Até') as HTMLInputElement
    expect(de.value).toBe(somarDias(hojeISO(), -6))
    expect(ate.value).toBe(hojeISO())

    fireEvent.change(de, { target: { value: somarDias(hojeISO(), -2) } })
    await waitFor(() =>
      expect(h.movimentos.listarMovimentacoes.mock.calls.at(-1)![2]).toEqual(
        intervaloParaInstantes({ de: somarDias(hojeISO(), -2), ate: hojeISO() }),
      ),
    )

    fireEvent.change(ate, { target: { value: somarDias(hojeISO(), -1) } })
    await waitFor(() =>
      expect(h.movimentos.listarMovimentacoes.mock.calls.at(-1)![2]).toEqual(
        intervaloParaInstantes({ de: somarDias(hojeISO(), -2), ate: somarDias(hojeISO(), -1) }),
      ),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 dias' }))
    await waitFor(() => expect(screen.queryByLabelText('De')).toBeNull())
    expect(h.movimentos.listarMovimentacoes.mock.calls.at(-1)![2]).toEqual(intervaloParaInstantes(intervaloRapido('7dias')))
  })

  it('lê filtros da URL e limpa tudo ao clicar em limpar', async () => {
    prepararHistorico()
    const de = somarDias(hojeISO(), -5)
    const ate = somarDias(hojeISO(), -1)
    renderHistorico(`/historico?de=${de}&ate=${ate}&tipo=ENTRADA&q=Glifo`)

    expect(await screen.findByText('#1')).toBeTruthy()
    expect((screen.getByLabelText('De') as HTMLInputElement).value).toBe(de)
    expect((screen.getByLabelText('Até') as HTMLInputElement).value).toBe(ate)
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('ENTRADA')
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('Glifo')
    expect(screen.getByRole('button', { name: 'Personalizado' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('#2')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    await waitFor(() => expect(screen.queryByLabelText('De')).toBeNull())
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('')
    expect(screen.getByRole('button', { name: 'Últimos 7 dias' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Hoje' })).toBe(document.activeElement)
    expect(await screen.findByText('4 lançamento(s) no período')).toBeTruthy()
  })

  it('mostra textos de vazio conforme o filtro e permite limpar', async () => {
    prepararHistorico()
    renderHistorico()
    await screen.findByText('4 lançamento(s) no período')

    const busca = screen.getByLabelText('Buscar')
    fireEvent.change(busca, { target: { value: 'xyz' } })
    expect(await screen.findByText(/Nenhum lançamento corresponde a “xyz”/)).toBeTruthy()
    const limpar = screen.getAllByRole('button', { name: 'Limpar filtros' })
    fireEvent.click(limpar[limpar.length - 1])
    await waitFor(() => expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe(''))
    expect(screen.getByText('4 lançamento(s) no período')).toBeTruthy()

    h.movimentos.listarMovimentacoes.mockResolvedValue([])
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(await screen.findByText('Nenhuma movimentação')).toBeTruthy()
    expect(screen.getByText('Não há lançamentos para os filtros escolhidos.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'ENTRADA' } })
    expect(await screen.findByText(/Não há lançamentos de Entradas/)).toBeTruthy()
  })

  it('mostra erro de consulta sem derrubar a tela', async () => {
    prepararHistorico()
    h.movimentos.listarMovimentacoes.mockRejectedValue(new Error('Falha ao carregar histórico'))
    renderHistorico()

    expect(await screen.findByText('Falha ao carregar histórico')).toBeTruthy()
    expect(screen.queryByText('Carregando...')).toBeNull()
    expect(screen.getByText('Nenhuma movimentação')).toBeTruthy()
  })

  it('pagina o histórico e volta à primeira página ao filtrar', async () => {
    prepararHistorico()
    const muitos = Array.from({ length: 101 }, (_, i) =>
      mov({
        id: i + 1,
        tipo: i < 51 ? 'ENTRADA' : 'SAIDA',
        ocorrido_em: `${hojeISO()}T10:00:00`,
        delta: i < 51 ? 1 : -1,
        quantidade: 1,
      }),
    )
    h.movimentos.listarMovimentacoes.mockResolvedValue(muitos)
    renderHistorico()

    expect(await screen.findByText('101 lançamento(s) no período')).toBeTruthy()
    expect(screen.getByText(/1–50 de 101 lançamentos/)).toBeTruthy()
    expect(screen.queryByText('#51')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(await screen.findByText(/51–100 de 101 lançamentos/)).toBeTruthy()
    expect(screen.getByText('#51')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'ENTRADA' } })
    expect(await screen.findByText('51 lançamento(s) no período')).toBeTruthy()
    expect(screen.getByText(/1–50 de 51 lançamentos/)).toBeTruthy()
  })

  it('esconde o botão de correção sem permissão de movimentar', async () => {
    prepararHistorico()
    h.ativa.pode = { ...TODAS_PERMISSOES, movimentar: false }
    renderHistorico()
    await screen.findByText('4 lançamento(s) no período')

    expect(screen.queryByRole('button', { name: 'Corrigir lançamento' })).toBeNull()
  })
})

/** Remove acentos para comparações de texto sem depender do Intl. */
function stripAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}
