// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hojeISO, somarDias } from '../lib/formato'
import type { FiscalClassificacao, Lote, Movimentacao, Produto } from '../lib/tipos'
import { CorrecaoModal } from './CorrecaoModal'
import { ImportarCatalogo } from './ImportarCatalogo'
import { ProdutoForm } from './ProdutoForm'
import { ReposicaoForm } from './ReposicaoForm'

const h = vi.hoisted(() => ({
  dados: {
    produtos: [] as Produto[],
    categorias: [] as { id: string; nome: string }[],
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
    empresa: { empresa_id: 'e1', nome: 'Empresa', segmento: 'galpao', config: {}, papel: 'dono', estado: 'ativa' },
    loja: { id: 'l1', nome: 'Loja', ativo: true },
    lojas: [],
    vinculos: [],
    pode: { cadastrarProduto: true, movimentar: true },
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  catalogo: {
    criarCategoria: vi.fn(),
    salvarProduto: vi.fn(),
    salvarEstoqueMinimo: vi.fn(),
    importarCatalogo: vi.fn(),
  },
  movimentos: { listarMovimentacoes: vi.fn(), registrarCorrecao: vi.fn() },
  fiscal: { listarClassificacoes: vi.fn() },
  importacao: { lerArquivo: vi.fn(), mapearLinhas: vi.fn() },
  baixarArquivo: vi.fn(),
  leitor: null as null | { aberto: boolean; aoFechar: () => void; aoLer: (lido: { codigo: string; gs1: boolean }) => void },
}))

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('./Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ catalogo: h.catalogo, movimentos: h.movimentos, fiscal: h.fiscal }))
vi.mock('../lib/relatorio', () => ({ baixarArquivo: h.baixarArquivo }))
vi.mock('../lib/importacao', () => ({
  COLUNAS_MODELO: ['nome', 'unidade', 'preco_venda'],
  lerArquivo: h.importacao.lerArquivo,
  mapearLinhas: h.importacao.mapearLinhas,
  modeloCSV: () => 'nome;unidade;preco_venda',
}))
vi.mock('./LeitorCodigo', () => ({
  LeitorCodigo: (props: { aberto: boolean; aoFechar: () => void; aoLer: (lido: { codigo: string; gs1: boolean }) => void }) => {
    h.leitor = props
    return props.aberto ? <div>Leitor de produto</div> : null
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
  classificacao_fiscal_id: null,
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

const continuar = () => fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

beforeEach(() => {
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue([])
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.catalogo.criarCategoria.mockReset()
  h.catalogo.salvarProduto.mockReset()
  h.catalogo.salvarEstoqueMinimo.mockReset()
  h.catalogo.importarCatalogo.mockReset()
  h.movimentos.listarMovimentacoes.mockReset()
  h.movimentos.registrarCorrecao.mockReset()
  h.fiscal.listarClassificacoes.mockReset()
  h.fiscal.listarClassificacoes.mockResolvedValue([])
  h.importacao.lerArquivo.mockReset()
  h.importacao.mapearLinhas.mockReset()
  h.baixarArquivo.mockReset()
  h.leitor = null
  h.ativa.empresa.segmento = 'galpao'
  h.ativa.pode = { cadastrarProduto: true, movimentar: true }
  h.dados.categorias = []
})

describe('ProdutoForm', () => {
  it('não renderiza fechado e valida cada etapa antes de salvar', async () => {
    const aoFechar = vi.fn()
    const aoSalvar = vi.fn()
    const { rerender } = render(<ProdutoForm aberto={false} aoFechar={aoFechar} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<ProdutoForm aberto aoFechar={aoFechar} aoSalvar={aoSalvar} />)
    expect(screen.getByRole('heading', { name: 'Novo produto' })).toBeTruthy()

    continuar()
    expect(screen.getByText('Informe o nome do produto.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Glifosato 480 SL' } })
    expect((screen.getByLabelText('Unidade *') as HTMLSelectElement).value).toBe('L')
    continuar()
    expect(screen.getByLabelText('Preço de venda (R$)')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Conteúdo por embalagem (L)'), { target: { value: '0' } })
    continuar()
    expect(screen.getByText('Conteúdo por embalagem inválido.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Conteúdo por embalagem (L)'), { target: { value: '20' } })

    fireEvent.change(screen.getByLabelText('Preço de venda (R$)'), { target: { value: '-1' } })
    continuar()
    expect(screen.getByText('Preço de venda inválido.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Preço de venda (R$)'), { target: { value: 'R$ 50,00' } })

    fireEvent.change(screen.getByLabelText('Custo (R$)'), { target: { value: 'abc' } })
    continuar()
    expect(screen.getByText('Custo inválido.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Custo (R$)'), { target: { value: '30' } })
    continuar()
    expect(screen.getByLabelText('Estoque mínimo (L)')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Estoque mínimo (L)'), { target: { value: '-2' } })
    continuar()
    expect(screen.getByText('Estoque mínimo inválido.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Estoque mínimo (L)'), { target: { value: '5' } })

    fireEvent.change(screen.getByLabelText('Garantia (meses)'), { target: { value: '1,5' } })
    continuar()
    expect(screen.getByText('Garantia inválida.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Garantia (meses)'), { target: { value: '12' } })

    // T-061: com o fluxo fiscal visível, a 4ª etapa é Fiscal e é opcional.
    continuar()
    expect(screen.getByRole('button', { name: /Etapa 4: Fiscal/ }).getAttribute('aria-current')).toBe('step')
    expect(screen.getByLabelText('NCM')).toBeTruthy()
    expect(screen.getByText(/IBS\/CBS não são digitados como número livre/)).toBeTruthy()

    const salvo = produto({ id: 'p-novo', codigo_interno: 'P0042', nome: 'Glifosato 480 SL' })
    h.catalogo.salvarProduto.mockResolvedValue('p-novo')
    h.dados.recarregar.mockResolvedValue([salvo])
    salvar()

    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalledTimes(1))
    const [empresaId, dados, codigos, id] = h.catalogo.salvarProduto.mock.calls[0]
    expect(empresaId).toBe('e1')
    expect(id).toBeUndefined()
    expect(dados).toMatchObject({
      nome: 'Glifosato 480 SL',
      conteudo_embalagem: 20,
      preco_venda: 50,
      custo_ultimo: 30,
      estoque_minimo: 5,
      garantia_meses: 12,
      ncm: null,
      cfop: null,
      cst_csosn: null,
      origem: null,
    })
    expect(codigos).toEqual([])
    expect(h.dados.recarregar).toHaveBeenCalledWith('catalogo')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Produto cadastrado (P0042).')
    expect(aoSalvar).toHaveBeenCalledWith(salvo)
    expect(aoFechar).toHaveBeenCalled()
  })

  it('edita produto existente e envia o id, mantendo campos preenchidos', async () => {
    const existente = produto({
      nome: 'Produto antigo',
      categoria_id: 'c1',
      unidade: 'kg',
      conteudo_embalagem: 10,
      estoque_minimo: 4,
      preco_venda: 12.5,
      custo_ultimo: 7,
      rastreio: 'lote',
      pesavel: true,
      codigo_balanca: '42',
      ativo: false,
      garantia_meses: 6,
    })
    h.dados.categorias = [{ id: 'c1', nome: 'Defensivos' }]
    h.catalogo.salvarProduto.mockResolvedValue('p1')
    h.dados.recarregar.mockResolvedValue([existente])
    const aoFechar = vi.fn()
    render(<ProdutoForm aberto aoFechar={aoFechar} produto={existente} />)

    expect(screen.getByRole('heading', { name: 'Editar produto' })).toBeTruthy()
    expect((screen.getByLabelText('Nome do produto *') as HTMLInputElement).value).toBe('Produto antigo')
    expect((screen.getByLabelText('Categoria') as HTMLSelectElement).value).toBe('c1')
    expect(screen.getByRole('checkbox', { name: /Produto ativo/ })).toHaveProperty('checked', false)

    continuar()
    expect((screen.getByLabelText('Preço de venda (R$)') as HTMLInputElement).value).toBe('12,5')
    continuar()
    expect((screen.getByLabelText('Código na balança (PLU)') as HTMLInputElement).value).toBe('42')
    expect(screen.getByRole('checkbox', { name: /Controlar lote e validade/ })).toHaveProperty('checked', true)
    continuar()
    expect(screen.getByRole('button', { name: /Etapa 4: Fiscal/ }).getAttribute('aria-current')).toBe('step')
    salvar()

    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalledTimes(1))
    expect(h.catalogo.salvarProduto.mock.calls[0][3]).toBe('p1')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Produto atualizado.')
    expect(aoFechar).toHaveBeenCalled()
  })

  it('cria categoria, gerencia códigos, usa o leitor e salva o código pendente', async () => {
    h.dados.categorias = [{ id: 'c1', nome: 'Defensivos' }]
    h.catalogo.criarCategoria.mockResolvedValue({ id: 'c2', nome: 'Fertilizantes' })
    h.catalogo.salvarProduto.mockResolvedValue('p2')
    h.dados.recarregar.mockResolvedValue([])
    const aoSalvar = vi.fn()
    render(<ProdutoForm aberto aoFechar={() => {}} aoSalvar={aoSalvar} />)

    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Ureia' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '__nova__' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Fertilizantes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar nova categoria' }))
    expect((screen.getByLabelText('Categoria') as HTMLSelectElement).value).toBe('')

    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '__nova__' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Fertilizantes' } })

    const barras = screen.getByLabelText('Código de barras')
    fireEvent.change(barras, { target: { value: '12345678' } })
    fireEvent.keyDown(barras, { key: 'Enter' })
    expect(screen.getByText('0000012345678')).toBeTruthy()

    fireEvent.change(barras, { target: { value: '12345678' } })
    fireEvent.keyDown(barras, { key: 'Enter' })
    expect(screen.getAllByText('0000012345678')).toHaveLength(1)

    const fator = screen.getByLabelText('Quantidade por leitura do código 0000012345678')
    fireEvent.change(fator, { target: { value: '12' } })
    expect((fator as HTMLInputElement).value).toBe('12')
    fireEvent.change(fator, { target: { value: '0' } })
    expect((fator as HTMLInputElement).value).toBe('1')

    fireEvent.click(screen.getByRole('button', { name: 'Escanear com a câmera' }))
    expect(screen.getByText('Leitor de produto')).toBeTruthy()
    act(() => h.leitor?.aoLer({ codigo: '7891234567890', gs1: false }))
    expect(screen.getByText('7891234567890')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remover código 0000012345678' }))
    expect(screen.queryByText('0000012345678')).toBeNull()

    fireEvent.change(barras, { target: { value: '555' } })
    continuar()
    expect(screen.getByLabelText('Preço de venda (R$)')).toBeTruthy()
    continuar()
    expect(screen.getByLabelText('Estoque mínimo (L)')).toBeTruthy()
    continuar()
    expect(screen.getByRole('button', { name: /Etapa 4: Fiscal/ }).getAttribute('aria-current')).toBe('step')
    salvar()

    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalledTimes(1))
    expect(h.catalogo.criarCategoria).toHaveBeenCalledWith('e1', 'Fertilizantes')
    const [, dados, codigos] = h.catalogo.salvarProduto.mock.calls[0]
    expect(dados.categoria_id).toBe('c2')
    expect(codigos).toEqual([
      { codigo: '07891234567890', fator: 1 },
      { codigo: '555', fator: 1 },
    ])
    expect(aoSalvar).toHaveBeenCalled()
  })

  it('valida nova categoria vazia e mostra erro do banco', async () => {
    h.catalogo.salvarProduto.mockRejectedValue(new Error('Sem conexão com o servidor.'))
    render(<ProdutoForm aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Produto' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '__nova__' } })
    continuar()
    continuar()
    continuar()
    salvar()

    await waitFor(() => expect(screen.getByText('Informe o nome da nova categoria.')).toBeTruthy())
    expect(h.catalogo.salvarProduto).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Etapa 1: Dados (concluída)' }))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Nova' } })
    continuar()
    continuar()
    continuar()
    h.catalogo.criarCategoria.mockResolvedValue({ id: 'c9', nome: 'Nova' })
    salvar()
    await waitFor(() => expect(screen.getByText('Sem conexão com o servidor.')).toBeTruthy())
  })

  it('desliga controla estoque, muda unidade ao marcar pesável e salva mínimo vazio', async () => {
    h.catalogo.salvarProduto.mockResolvedValue('p3')
    render(<ProdutoForm aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Serviço' } })
    continuar()
    continuar()
    expect(screen.getByLabelText('Estoque mínimo (L)')).toBeTruthy()

    fireEvent.click(screen.getByRole('checkbox', { name: /Controlar estoque/ }))
    expect(screen.queryByLabelText('Estoque mínimo (L)')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: /Vendido por peso/ }))
    expect(screen.getByLabelText('Código na balança (PLU)')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Código na balança (PLU)'), { target: { value: 'a42b' } })
    expect((screen.getByLabelText('Código na balança (PLU)') as HTMLInputElement).value).toBe('42')

    continuar()
    expect(screen.getByRole('button', { name: /Etapa 4: Fiscal/ }).getAttribute('aria-current')).toBe('step')
    salvar()
    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalled())
    const dados = h.catalogo.salvarProduto.mock.calls[0][1]
    expect(dados.controla_estoque).toBe(false)
    expect(dados.pesavel).toBe(true)
    expect(dados.estoque_minimo).toBeNull()
    expect(dados.codigo_balanca).toBe('42')
  })

  it('usa padrões de eletrônicos e devolve o objeto local quando o catálogo não recarrega', async () => {
    h.ativa.empresa.segmento = 'eletronicos'
    h.catalogo.salvarProduto.mockResolvedValue('p4')
    h.dados.recarregar.mockResolvedValue(null)
    const aoSalvar = vi.fn()
    render(<ProdutoForm aberto aoFechar={() => {}} aoSalvar={aoSalvar} />)
    expect((screen.getByLabelText('Unidade *') as HTMLSelectElement).value).toBe('un')
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Cabo' } })
    continuar()
    continuar()
    expect(screen.getByRole('checkbox', { name: /Controlar lote e validade/ })).toHaveProperty('checked', false)
    continuar()
    expect(screen.getByRole('button', { name: /Etapa 4: Fiscal/ }).getAttribute('aria-current')).toBe('step')
    salvar()

    await waitFor(() => expect(aoSalvar).toHaveBeenCalled())
    expect(h.toast.sucesso).toHaveBeenCalledWith('Produto cadastrado.')
    expect(aoSalvar.mock.calls[0][0]).toMatchObject({ id: 'p4', nome: 'Cabo', unidade: 'un' })
  })

  it('etapa Fiscal lista classificações usáveis hoje, copia códigos e envia classificacao_fiscal_id', async () => {
    const classificacao = (extra: Partial<FiscalClassificacao> = {}): FiscalClassificacao => ({
      id: 'cls-1',
      empresa_id: 'e1',
      codigo: 'FAM-1',
      versao: 1,
      situacao: 'ativa',
      crt: 1,
      regime_ibs_cbs: 'simples_das',
      ncm: '12345678',
      cfop: '5102',
      cst_csosn: '102',
      origem: 0,
      cst_ibs_cbs: 'D001',
      cclass_trib: '123456',
      vigente_de: '2026-01-01',
      vigente_ate: null,
      fonte: 'DADO-CONTADOR-FONTE',
      criado_em: '2026-01-01T10:00:00',
      ...extra,
    })
    h.fiscal.listarClassificacoes.mockResolvedValue([
      classificacao(),
      classificacao({ id: 'cls-vencida', codigo: 'FAM-VENCIDA', vigente_ate: '2020-01-01' }),
      classificacao({ id: 'cls-pendente', codigo: 'FAM-PENDENTE', situacao: 'pendente' }),
      classificacao({ id: 'cls-futura', codigo: 'FAM-FUTURA', vigente_de: '2999-01-01' }),
      classificacao({ id: 'cls-v2', codigo: 'FAM-1', versao: 2, vigente_de: '2026-06-01', ncm: '87654321' }),
    ])
    h.catalogo.salvarProduto.mockResolvedValue('p6')
    h.dados.recarregar.mockResolvedValue([])
    render(<ProdutoForm aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Produto Classificado' } })
    continuar()
    continuar()
    continuar()
    const select = screen.getByLabelText('Classificação fiscal (IBS/CBS)') as HTMLSelectElement
    await waitFor(() => expect(Array.from(select.options).map(o => o.text)).toEqual([
      'Nenhuma (IBS/CBS fica pendente)',
      'NCM 87654321 · v2 · desde 01/06/2026',
    ]))
    expect(screen.queryByText(/FAM-PENDENTE/)).toBeNull()
    fireEvent.change(select, { target: { value: 'cls-v2' } })
    expect(screen.getByText('NCM 87654321')).toBeTruthy()
    expect(screen.getByText('CFOP 5102')).toBeTruthy()
    expect(screen.getByText('CSOSN 102')).toBeTruthy()
    expect(screen.getByText('CST IBS-CBS D001')).toBeTruthy()
    expect(screen.getByText('cClassTrib 123456')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copiar códigos para o produto' }))
    expect((screen.getByLabelText('NCM') as HTMLInputElement).value).toBe('87654321')
    expect((screen.getByLabelText('CFOP') as HTMLInputElement).value).toBe('5102')
    expect((screen.getByLabelText('CST / CSOSN') as HTMLInputElement).value).toBe('102')
    expect((screen.getByLabelText('Origem') as HTMLSelectElement).value).toBe('0')
    salvar()
    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalled())
    expect(h.catalogo.salvarProduto.mock.calls[0][1]).toMatchObject({
      ncm: '87654321', cfop: '5102', cst_csosn: '102', origem: 0, classificacao_fiscal_id: 'cls-v2',
    })
    expect(screen.getByText(/Vincule a classificação do contador para ligar o IBS\/CBS\./)).toBeTruthy()
  })

  it('etapa Fiscal sem classificações usáveis mostra a orientação e o link conforme o papel', async () => {
    render(<ProdutoForm aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Sem Classificação' } })
    continuar()
    continuar()
    continuar()
    expect(await screen.findByText('Nenhuma classificação completa ainda. Peça ao dono para cadastrar em Empresa → Classificação fiscal.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Abrir Empresa → Classificação fiscal' }).getAttribute('href')).toBe('/empresa#classificacoes')
  })

  it('etapa Fiscal é opcional, aceita os campos fiscais e persiste o que foi digitado', async () => {
    h.catalogo.salvarProduto.mockResolvedValue('p5')
    h.dados.recarregar.mockResolvedValue([])
    render(<ProdutoForm aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Nome do produto *'), { target: { value: 'Produto Fiscal' } })
    continuar()
    continuar()
    continuar()
    expect(screen.getByLabelText('NCM')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('NCM'), { target: { value: '3808.91.99' } })
    fireEvent.change(screen.getByLabelText('CFOP'), { target: { value: '5102' } })
    fireEvent.change(screen.getByLabelText('CST / CSOSN'), { target: { value: '102' } })
    fireEvent.change(screen.getByLabelText('Origem'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('CEST'), { target: { value: '0123456' } })
    fireEvent.change(screen.getByLabelText('Unidade tributável'), { target: { value: 'L' } })
    salvar()

    await waitFor(() => expect(h.catalogo.salvarProduto).toHaveBeenCalledTimes(1))
    expect(h.catalogo.salvarProduto.mock.calls[0][1]).toMatchObject({
      nome: 'Produto Fiscal',
      ncm: '38089199',
      cfop: '5102',
      cst_csosn: '102',
      origem: 0,
      cest: '0123456',
      unidade_tributavel: 'L',
    })
  })
})

describe('ReposicaoForm', () => {
  it('não renderiza sem produto', () => {
    const { container } = render(<ReposicaoForm produto={null} aoFechar={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it('salva um mínimo positivo e fecha', async () => {
    const p = produto({ estoque_minimo: 5 })
    h.catalogo.salvarEstoqueMinimo.mockResolvedValue(null)
    const aoFechar = vi.fn()
    render(<ReposicaoForm produto={p} aoFechar={aoFechar} />)
    const campo = screen.getByLabelText('Estoque mínimo (ponto de pedido)')
    expect((campo as HTMLInputElement).value).toBe('5')
    fireEvent.change(campo, { target: { value: '8' } })
    expect(screen.getByText(/Quando o saldo total chegar em 8 L/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(h.catalogo.salvarEstoqueMinimo).toHaveBeenCalledWith('e1', p, 8))
    expect(h.dados.recarregar).toHaveBeenCalledWith('catalogo')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Mínimo de Glifosato atualizado.')
    expect(aoFechar).toHaveBeenCalled()
  })

  it('desliga o mínimo com zero e trata erro do banco', async () => {
    const p = produto({ estoque_minimo: 5 })
    h.catalogo.salvarEstoqueMinimo.mockRejectedValueOnce(new Error('Falhou'))
    render(<ReposicaoForm produto={p} aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Estoque mínimo (ponto de pedido)'), { target: { value: '0' } })
    expect(screen.getByText(/Sem mínimo definido/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.getByText('Falhou')).toBeTruthy())

    h.catalogo.salvarEstoqueMinimo.mockResolvedValue(null)
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('Estoque mínimo de Glifosato desligado.'))
    expect(h.catalogo.salvarEstoqueMinimo).toHaveBeenLastCalledWith('e1', p, null)
  })

  it('mostra mínimo atual e embalagem e cancela', () => {
    const p = produto({ estoque_minimo: 2, conteudo_embalagem: 5 })
    const aoFechar = vi.fn()
    render(<ReposicaoForm produto={p} aoFechar={aoFechar} />)
    expect(screen.getByText(/Mínimo atual:/)).toBeTruthy()
    expect(screen.getByText(/embalagem de 5 L/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(aoFechar).toHaveBeenCalled()
  })
})

describe('CorrecaoModal', () => {
  beforeEach(() => {
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotePorId = new Map([['l1', lote({ saldo: 10 })]])
    h.movimentos.listarMovimentacoes.mockResolvedValue([])
    h.movimentos.registrarCorrecao.mockResolvedValue(11)
  })

  it('não renderiza sem movimentação nem sem produto', async () => {
    const { container, rerender } = render(<CorrecaoModal movimentacao={null} aoFechar={() => {}} />)
    expect(container.innerHTML).toBe('')
    h.dados.produtoPorId = new Map()
    rerender(<CorrecaoModal movimentacao={mov()} aoFechar={() => {}} />)
    await waitFor(() => expect(h.movimentos.listarMovimentacoes).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('valida motivo, calcula a diferença e registra a correção', async () => {
    h.movimentos.registrarCorrecao.mockResolvedValue(12)
    const aoFechar = vi.fn()
    render(<CorrecaoModal movimentacao={mov()} aoFechar={aoFechar} />)
    await screen.findByText(/O lançamento original continua no histórico/)
    const campo = screen.getByLabelText('Quantidade correta da entrada')
    fireEvent.change(campo, { target: { value: '8' } })
    expect(screen.getByText(/Correção de/)).toBeTruthy()
    expect(screen.getByText('−2 L')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Registrar correção' }))
    expect(screen.getByText('Descreva o motivo da correção.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Motivo da correção *'), { target: { value: 'Digitei 10 em vez de 8' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar correção' }))

    await waitFor(() => expect(h.movimentos.registrarCorrecao).toHaveBeenCalledTimes(1))
    const [empresaId, lojaId, correcao, origem] = h.movimentos.registrarCorrecao.mock.calls[0]
    expect(empresaId).toBe('e1')
    expect(lojaId).toBe('l1')
    expect(correcao).toMatchObject({ loteId: 'l1', quantidade: -2, observacao: 'Digitei 10 em vez de 8', referenciaId: 1 })
    expect(typeof origem).toBe('string')
    expect(h.dados.recarregar).toHaveBeenCalled()
    expect(h.toast.sucesso).toHaveBeenCalledWith('Correção #12 registrada (−2 L).')
    expect(aoFechar).toHaveBeenCalled()
  })

  it('estorna totalmente, esconde o campo e desabilita quando não há diferença', async () => {
    render(<CorrecaoModal movimentacao={mov()} aoFechar={() => {}} />)
    await screen.findByText(/O lançamento original continua no histórico/)
    expect((screen.getByRole('button', { name: 'Registrar correção' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('checkbox', { name: /Estornar totalmente/ }))
    expect(screen.queryByLabelText('Quantidade correta da entrada')).toBeNull()
    expect(screen.getByText('−10 L')).toBeTruthy()
  })

  it('avisa quando já foi corrigido e mostra erro ao salvar', async () => {
    h.movimentos.listarMovimentacoes.mockResolvedValue([{ delta: -2 }])
    h.movimentos.registrarCorrecao.mockRejectedValue(new Error('Sem conexão'))
    render(<CorrecaoModal movimentacao={mov()} aoFechar={() => {}} />)
    await screen.findByText(/Já corrigido antes: efeito atual/)
    fireEvent.change(screen.getByLabelText('Quantidade correta da entrada'), { target: { value: '7' } })
    fireEvent.change(screen.getByLabelText('Motivo da correção *'), { target: { value: 'Ajuste fino' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar correção' }))
    await waitFor(() => expect(screen.getByText('Sem conexão')).toBeTruthy())
  })

  it('mostra erro ao consultar correções anteriores', async () => {
    h.movimentos.listarMovimentacoes.mockRejectedValue(new Error('Falha ao listar'))
    render(<CorrecaoModal movimentacao={mov()} aoFechar={() => {}} />)
    await screen.findByText('Falha ao listar')
    expect(screen.getByText('Falha ao listar')).toBeTruthy()
  })
})

describe('ImportarCatalogo', () => {
  const leitura = (linhas: { linha: number; nome: string; unidade: string; preco_venda: number | null; estoque_minimo: number | null; quantidade: number; lote: string }[], erros: string[] = []) => ({ linhas, erros })

  const linha = (n: number) => ({
    linha: n,
    nome: `Produto ${n}`,
    unidade: 'L',
    preco_venda: n === 1 ? null : 10.5,
    estoque_minimo: n === 1 ? null : 2,
    quantidade: n,
    lote: n === 1 ? '' : 'L1',
  })

  it('nega acesso sem permissão e desabilita a importação', () => {
    h.ativa.pode = { cadastrarProduto: false, movimentar: true }
    render(<ImportarCatalogo aberto aoFechar={() => {}} />)
    expect(screen.getByText(/Seu acesso não permite cadastrar produtos/)).toBeTruthy()
    expect((screen.getByRole('button', { name: /Importar 0 produto/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('baixa o modelo, lê o arquivo, mostra prévia e importa com resultado', async () => {
    h.importacao.lerArquivo.mockResolvedValue([['nome'], ['Produto 1']])
    h.importacao.mapearLinhas.mockReturnValue(leitura(Array.from({ length: 13 }, (_, i) => linha(i + 1)), ['Linha 2: unidade inválida']))
    h.catalogo.importarCatalogo.mockResolvedValue({ criados: 12, estoques: 13, erros: [{ linha: 14, mensagem: 'Produto inválido' }] })
    const aoFechar = vi.fn()
    render(<ImportarCatalogo aberto aoFechar={aoFechar} />)

    fireEvent.click(screen.getByRole('button', { name: /Baixar modelo CSV/ }))
    expect(h.baixarArquivo).toHaveBeenCalledTimes(1)

    const arquivo = new File(['nome;unidade'], 'catalogo.csv', { type: 'text/csv' })
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [arquivo] } })
    await screen.findByText(/13 produto\(s\) pronto\(s\)/)
    expect(screen.getByText(/1 linha\(s\) com problema/)).toBeTruthy()
    expect(screen.getByText('Linha 2: unidade inválida')).toBeTruthy()
    expect(screen.getByText('Mostrando 12 de 13 linhas.')).toBeTruthy()
    expect(screen.getAllByText('—')).toHaveLength(3)
    expect(screen.getAllByText('10,50')).toHaveLength(11)

    fireEvent.click(screen.getByRole('button', { name: 'Importar 13 produto(s)' }))
    await screen.findByText(/12 produto\(s\) criado\(s\), 13 saldo\(s\)/)
    expect(h.catalogo.importarCatalogo).toHaveBeenCalledWith('e1', 'l1', expect.any(Array))
    expect(h.toast.sucesso).toHaveBeenCalledWith('12 produto(s) importado(s).')
    expect(h.toast.erro).toHaveBeenCalledWith('1 linha(s) não importada(s).')
    expect(screen.getByText('Linha 14: Produto inválido')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Importar outro arquivo/ }))
    expect(screen.getByLabelText('Arquivo .csv ou .xlsx')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [arquivo] } })
    await screen.findByText(/13 produto\(s\) pronto\(s\)/)
    fireEvent.click(screen.getByRole('button', { name: 'Importar 13 produto(s)' }))
    await screen.findByText(/12 produto\(s\) criado\(s\), 13 saldo\(s\)/)
    fireEvent.click(screen.getByRole('button', { name: /Concluir/ }))
    expect(aoFechar).toHaveBeenCalled()
  })

  it('mostra estado vazio do arquivo e erro de leitura', async () => {
    h.importacao.lerArquivo.mockRejectedValue(new Error('Arquivo inválido'))
    render(<ImportarCatalogo aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [new File(['x'], 'x.csv')] } })
    await screen.findByText('Arquivo inválido')

    h.importacao.lerArquivo.mockResolvedValue([])
    h.importacao.mapearLinhas.mockReturnValue(leitura([], []))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByText('Arquivo inválido')).toBeNull()
  })

  it('mostra erro quando nenhum produto é válido e ao importar', async () => {
    h.importacao.lerArquivo.mockResolvedValue([])
    h.importacao.mapearLinhas.mockReturnValue(leitura([], []))
    render(<ImportarCatalogo aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [new File(['x'], 'x.csv')] } })
    await screen.findByText('Nenhum produto válido encontrado.')

    h.importacao.mapearLinhas.mockReturnValue(leitura([linha(1)]))
    h.catalogo.importarCatalogo.mockRejectedValue(new Error('Falha na importação'))
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [new File(['x'], 'y.csv')] } })
    await screen.findByText(/1 produto\(s\) pronto\(s\)/)
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 produto(s)' }))
    await screen.findByText('Falha na importação')
  })

  it('limpa o arquivo escolhido e mostra o indicador de leitura', async () => {
    let resolver: (v: unknown) => void = () => {}
    h.importacao.lerArquivo.mockReturnValue(new Promise(r => { resolver = r }))
    render(<ImportarCatalogo aberto aoFechar={() => {}} />)
    fireEvent.change(screen.getByLabelText('Arquivo .csv ou .xlsx'), { target: { files: [new File(['x'], 'x.csv')] } })
    expect(screen.getByText('Lendo arquivo...')).toBeTruthy()
    h.importacao.mapearLinhas.mockReturnValue(leitura([linha(1)]))
    resolver([])
    await screen.findByText(/1 produto\(s\) pronto\(s\)/)
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(screen.queryByText(/1 produto\(s\) pronto\(s\)/)).toBeNull()
  })
})
