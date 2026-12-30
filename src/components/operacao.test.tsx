// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Caixa, ItemVenda, VendaFilaNFCe } from '../lib/dados/vendas'
import type { DadosImpressaoOS } from './ImpressaoOS'
import { FilaNFCe } from './FilaNFCe'
import { ImpressaoOS, rotuloStatusOS, useImpressaoAutomatica } from './ImpressaoOS'
import { Layout, Marca } from './Layout'
import { LeitorCodigo } from './LeitorCodigo'

const h = vi.hoisted(() => ({
  dados: { erro: null as string | null, recarregar: vi.fn(), versao: 0 },
  auth: { usuario: { id: 'u1', nome: 'Ana' }, sair: vi.fn() },
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa', segmento: 'galpao', config: {}, papel: 'dono', estado: 'ativa' },
    loja: { id: 'l1', nome: 'Loja' },
    lojas: [{ id: 'l1', nome: 'Loja' }],
    vinculos: [] as { empresa_id: string; nome: string; papel: string }[],
    pode: { vender: true, movimentar: true, verDivergencias: true, convidar: true, gerenciarEquipe: true, cadastrarProduto: true },
    trocarLoja: vi.fn(),
    trocarEmpresa: vi.fn(),
    recarregar: vi.fn(),
  },
  atualizacao: { disponivel: false, atualizar: vi.fn() },
  vendas: {
    listarVendasFilaNFCe: vi.fn(),
    detalheDaVenda: vi.fn(),
    marcarNFCeResolvida: vi.fn(),
    contarDivergenciasAbertas: vi.fn(),
  },
  emitir: vi.fn(),
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  memoria: { ler: vi.fn(), gravar: vi.fn(), apagar: vi.fn() },
  admin: vi.fn(),
  monitoramento: { configurarMonitoramento: vi.fn() },
  leitor: { instancias: [] as FakeScanner[], inicioErro: null as Error | null, capacidades: {} as { torch?: boolean }, pararErro: false, tochaErro: false },
}))

class FakeScanner {
  id: string
  config: unknown
  lido: ((texto: string) => void) | null = null
  isScanning = false
  estado = 2
  aplicar = vi.fn(async () => {
    if (h.leitor.tochaErro) throw new Error('sem tocha')
  })
  parar = vi.fn(async () => {
    if (h.leitor.pararErro) throw new Error('já parado')
  })
  limpar = vi.fn(() => {})
  constructor(id: string, config: unknown) {
    this.id = id
    this.config = config
    h.leitor.instancias.push(this)
  }
  start(_camera: unknown, _config: unknown, lido: (texto: string) => void) {
    this.lido = lido
    if (h.leitor.inicioErro) return Promise.reject(h.leitor.inicioErro)
    this.isScanning = true
    return Promise.resolve()
  }
  getRunningTrackCapabilities() {
    return h.leitor.capacidades
  }
  getState() {
    return this.estado
  }
  stop() {
    return this.parar()
  }
  clear() {
    this.limpar()
  }
  applyVideoConstraints() {
    return this.aplicar()
  }
}

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('../lib/dados', () => ({ vendas: h.vendas }))
vi.mock('../lib/dados/cliente', () => ({ memoria: h.memoria }))
vi.mock('../lib/atualizacao', () => ({ useAtualizacao: () => h.atualizacao }))
vi.mock('../lib/admin/cliente', () => ({ adminSouAdmin: () => h.admin() }))
vi.mock('../lib/monitoramento', () => h.monitoramento)
vi.mock('../lib/recursos', () => ({ FISCAL_ATIVO: true, WHATSAPP_ATIVO: true }))
vi.mock('../lib/emissao', () => ({ emitirUmaVenda: h.emitir }))
vi.mock('../lib/nfce', () => ({ criarEmissorNFCe: () => 'emissor' }))
vi.mock('./Toast', () => ({ useToast: () => h.toast }))
vi.mock('html5-qrcode', () => ({
  Html5Qrcode: FakeScanner,
  Html5QrcodeSupportedFormats: { EAN_13: 1, EAN_8: 2, UPC_A: 3, UPC_E: 4, CODE_128: 5, CODE_39: 6, ITF: 7, QR_CODE: 8, DATA_MATRIX: 9 },
}))

afterEach(cleanup)

const caixa = (id: string, numero: number, nome: string): Caixa => ({ id, loja_id: 'l1', numero, nome, ativo: true, dispositivo_em: null })

const vendaFila = (extra: Partial<VendaFilaNFCe> = {}): VendaFilaNFCe => ({
  id: 'v1',
  caixa_id: 'c1',
  numero: 1,
  total: 12.5,
  ocorrido_em: `${new Date().toISOString().slice(0, 10)}T12:00:00`,
  cliente_cpf: null,
  operador_nome: 'Ana',
  nfce_status: 'pendente',
  nfce_erro: null,
  ...extra,
})

const item = (extra: Partial<ItemVenda> = {}): ItemVenda => ({
  id: 'i1',
  ordem: 1,
  descricao: 'Glifosato',
  quantidade: 2,
  unidade: 'L',
  preco_unitario: 5,
  desconto: 1,
  total: 9,
  custo_unitario: 2,
  ...extra,
})

beforeEach(() => {
  h.dados.erro = null
  h.dados.versao = 0
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue(undefined)
  h.auth.sair.mockReset()
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa', segmento: 'galpao', config: {}, papel: 'dono', estado: 'ativa' }
  h.ativa.loja = { id: 'l1', nome: 'Loja' }
  h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }]
  h.ativa.vinculos = []
  h.ativa.pode = { vender: true, movimentar: true, verDivergencias: true, convidar: true, gerenciarEquipe: true, cadastrarProduto: true }
  h.ativa.trocarLoja.mockReset()
  h.ativa.trocarEmpresa.mockReset()
  h.atualizacao.disponivel = false
  h.atualizacao.atualizar.mockReset()
  h.vendas.listarVendasFilaNFCe.mockReset()
  h.vendas.detalheDaVenda.mockReset()
  h.vendas.detalheDaVenda.mockResolvedValue({ itens: [], pagamentos: [] })
  h.vendas.marcarNFCeResolvida.mockReset()
  h.vendas.contarDivergenciasAbertas.mockReset()
  h.vendas.contarDivergenciasAbertas.mockResolvedValue(0)
  h.emitir.mockReset()
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.memoria.ler.mockReset()
  h.memoria.gravar.mockReset()
  h.admin.mockReset()
  h.admin.mockResolvedValue(false)
  h.monitoramento.configurarMonitoramento.mockReset()
  h.leitor.instancias = []
  h.leitor.inicioErro = null
  h.leitor.capacidades = {}
  h.leitor.pararErro = false
  h.leitor.tochaErro = false
})

describe('FilaNFCe', () => {
  const caixas = new Map([['c1', caixa('c1', 1, 'Caixa 1')]])

  it('mostra carregamento, fila vazia e erro com nova tentativa', async () => {
    let resolver: (v: VendaFilaNFCe[]) => void = () => {}
    h.vendas.listarVendasFilaNFCe.mockReturnValue(new Promise(r => { resolver = r }))
    const { rerender } = render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    expect(screen.getByText('Carregando fila da NFC-e…')).toBeTruthy()
    resolver([])
    expect(await screen.findByText('Sem vendas na fila da NFC-e')).toBeTruthy()

    h.vendas.listarVendasFilaNFCe.mockRejectedValue(new Error('Sem conexão'))
    rerender(<FilaNFCe empresaId="e2" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    expect(await screen.findByText(/Não foi possível carregar a fila/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(h.dados.recarregar).toHaveBeenCalled()
  })

  it('lista pendentes e erros, abre o detalhe e reemite', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([
      vendaFila(),
      vendaFila({ id: 'v2', numero: 2, nfce_status: 'erro', nfce_erro: 'Rejeição 999', ocorrido_em: '2026-12-01T10:00:00' }),
    ])
    h.vendas.detalheDaVenda.mockResolvedValue({ itens: [item()], pagamentos: [{ forma: '01', valor: 12.5 }] })
    h.emitir.mockResolvedValue({ status: 'emitida' })
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)

    expect(await screen.findByText('1 pendentes · 1 com erro')).toBeTruthy()
    expect(screen.getByText('Nota pendente')).toBeTruthy()
    expect(screen.getByText('Nota com erro')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Ver venda 01-000001 na fila da NFC-e' }))
    expect(await screen.findByText('Venda 01-000001 · Fila NFC-e')).toBeTruthy()
    expect(await screen.findByText('Glifosato')).toBeTruthy()
    expect(screen.getByText(/desconto/)).toBeTruthy()
    expect(screen.getByText('Dinheiro')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^Reemitir$/ }))
    await waitFor(() => expect(h.emitir).toHaveBeenCalled())
    expect(h.toast.sucesso).toHaveBeenCalledWith('Nota da venda 01-000001 emitida.')
    expect(h.dados.recarregar).toHaveBeenCalled()
  })

  it('reemite pela linha, avisa sem integração e trata erro do emissor', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila()])
    const { rerender } = render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado={false} />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }))
    expect(screen.getByText('Integração NFC-e não configurada')).toBeTruthy()
    expect(h.emitir).not.toHaveBeenCalled()

    h.emitir.mockResolvedValue({ status: 'nao_configurado' })
    rerender(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    fireEvent.click(screen.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }))
    await waitFor(() => expect(h.emitir).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Integração NFC-e não configurada')).toBeTruthy()

    h.emitir.mockResolvedValue({ status: 'erro', mensagem: 'Falha da SEFAZ' })
    fireEvent.click(screen.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha ao reemitir a nota da venda 01-000001.'))
    expect(screen.getByText('Falha da SEFAZ')).toBeTruthy()
  })

  it('reemitir pendente (202) avisa que aguarda confirmação e mantém a nota na fila', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila()])
    h.emitir.mockResolvedValue({ status: 'pendente', mensagem: 'Nota enviada ao emissor. Aguardando confirmação da SEFAZ.' })
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('Nota da venda 01-000001 enviada ao emissor.'))
    expect(screen.getByText('Nota enviada ao emissor. Aguardando confirmação da SEFAZ.')).toBeTruthy()
    expect(screen.getByText('Nota pendente')).toBeTruthy()
    expect(h.dados.recarregar).toHaveBeenCalled()
    expect(h.toast.erro).not.toHaveBeenCalled()
  })

  it('mostra chave e QR no detalhe da fila quando o servidor já os gravou', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([
      vendaFila({ nfce_chave: '35261212345678000199650010000001231000001234', nfce_qrcode: 'https://sefaz.example/qr' }),
    ])
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Ver venda 01-000001 na fila da NFC-e' }))
    expect(await screen.findByText(/Chave: 35261212345678000199650010000001231000001234/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Consultar nota (QR Code)' }).getAttribute('href')).toBe('https://sefaz.example/qr')
  })

  it('mostra erro de exceção ao reemitir e abre o detalhe do erro', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila({ nfce_erro: 'Erro anterior' })])
    h.emitir.mockRejectedValue(new Error('Rede caiu'))
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }))
    expect(await screen.findByText('Rede caiu')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhe do erro da venda 01-000001' }))
    expect(await screen.findByText('Motivo do erro')).toBeTruthy()
    expect(screen.getByText('Erro anterior')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByText('Motivo do erro')).toBeNull()
  })

  it('não oferece ações para quem só consulta', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila()])
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar={false} emissorConfigurado />)
    await screen.findByText('Nota pendente')
    expect(screen.queryByRole('button', { name: /Reemitir/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Marcar venda/ })).toBeNull()
  })

  it('marca como resolvida com motivo e trata falha', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila()])
    h.vendas.marcarNFCeResolvida.mockResolvedValue(undefined)
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Marcar venda 01-000001 como resolvida' }))
    const botao = screen.getByRole('button', { name: 'Marcar como resolvida' }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Motivo da resolução *'), { target: { value: 'Venda sem nota' } })
    expect((screen.getByRole('button', { name: 'Marcar como resolvida' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como resolvida' }))
    await waitFor(() => expect(h.vendas.marcarNFCeResolvida).toHaveBeenCalledWith('v1', 'Venda sem nota'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Venda 01-000001 marcada como resolvida.')
    expect(h.dados.recarregar).toHaveBeenCalled()

    h.vendas.marcarNFCeResolvida.mockRejectedValue(new Error('Falha ao gravar'))
    fireEvent.click(screen.getByRole('button', { name: 'Marcar venda 01-000001 como resolvida' }))
    fireEvent.change(screen.getByLabelText('Motivo da resolução *'), { target: { value: 'Outro motivo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como resolvida' }))
    await waitFor(() => expect(screen.getAllByText('Falha ao gravar').length).toBeGreaterThan(0))
  })

  it('mostra erro no detalhe ao carregar itens da venda', async () => {
    h.vendas.listarVendasFilaNFCe.mockResolvedValue([vendaFila()])
    h.vendas.detalheDaVenda.mockRejectedValue(new Error('Sem detalhe'))
    render(<FilaNFCe empresaId="e1" lojaId="l1" caixas={caixas} podeGerenciar emissorConfigurado />)
    await screen.findByText('Nota pendente')
    fireEvent.click(screen.getByRole('button', { name: 'Ver venda 01-000001 na fila da NFC-e' }))
    expect(await screen.findByText('Sem detalhe')).toBeTruthy()
  })
})

describe('Layout', () => {
  function renderLayout(path = '/painel') {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Layout />
      </MemoryRouter>,
    )
  }

  it('monta o menu completo, loja, usuário e contadores', async () => {
    h.vendas.contarDivergenciasAbertas.mockResolvedValue(3)
    h.admin.mockResolvedValue(true)
    h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }, { id: 'l2', nome: 'Loja 2' }]
    renderLayout()

    expect(screen.getByText('Visão geral')).toBeTruthy()
    expect(screen.getByText('Conferência fiscal')).toBeTruthy()
    expect(screen.getByText('Atendimento WhatsApp')).toBeTruthy()
    expect(await screen.findByText('Painel da plataforma')).toBeTruthy()
    expect(screen.getByText('Divergências')).toBeTruthy()
    expect((await screen.findAllByText('3')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByLabelText('Abrir o caixa (PDV)')).toBeTruthy()
    expect(screen.getByText('Ana')).toBeTruthy()
    expect(screen.getByText('Dono')).toBeTruthy()
    expect(screen.getByLabelText('Loja')).toBeTruthy()
    expect(h.monitoramento.configurarMonitoramento).toHaveBeenCalledWith({ empresaId: 'e1', lojaId: 'l1', usuarioId: 'u1' })
    expect(h.vendas.contarDivergenciasAbertas).toHaveBeenCalledWith('e1', 'l1')
  })

  it('recolhe e expande o menu gravando a preferência', () => {
    renderLayout()
    const recolher = screen.getByRole('button', { name: 'Recolher menu' })
    fireEvent.click(recolher)
    expect(h.memoria.gravar).toHaveBeenCalledWith('galpao-menu-aberto', false)
    fireEvent.click(screen.getByRole('button', { name: 'Expandir menu' }))
    expect(h.memoria.gravar).toHaveBeenLastCalledWith('galpao-menu-aberto', true)
  })

  it('troca loja e empresa pelo modal', () => {
    h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }, { id: 'l2', nome: 'Loja 2' }]
    h.ativa.vinculos = [
      { empresa_id: 'e1', nome: 'Empresa', papel: 'dono' },
      { empresa_id: 'e2', nome: 'Outra', papel: 'caixa' },
    ]
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: 'Trocar de empresa: Empresa' }))
    expect(screen.getByRole('heading', { name: 'Empresa e loja' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Loja 2' }))
    expect(h.ativa.trocarLoja).toHaveBeenCalledWith('l2')

    fireEvent.click(screen.getByRole('button', { name: 'Trocar de empresa: Empresa' }))
    expect(screen.getByRole('link', { name: /Cadastrar outra empresa/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Outra/ }))
    expect(h.ativa.trocarEmpresa).toHaveBeenCalledWith('e2')
  })

  it('mostra avisos offline, erro de dados, atualização, assinatura e exemplo', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    h.dados.erro = 'Falha na rede'
    h.atualizacao.disponivel = true
    h.ativa.empresa = { ...h.ativa.empresa, estado: 'atrasada', pago_ate: '2026-11-01', config: { exemplo: true } }
    let resolver: () => void = () => {}
    h.dados.recarregar.mockReturnValue(new Promise<void>(r => { resolver = r }))
    renderLayout()

    expect(screen.getByText(/Sem internet/)).toBeTruthy()
    expect(screen.queryByText(/Não foi possível atualizar os dados/)).toBeNull()
    fireEvent(window, new Event('online'))
    expect(await screen.findByText(/Não foi possível atualizar os dados/)).toBeTruthy()
    expect(screen.getByText(/Assinatura em atraso/)).toBeTruthy()
    expect(screen.getByText(/Empresa de exemplo:/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Atualizar agora/ }))
    expect(h.atualizacao.atualizar).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    expect(screen.getByText('Tentando...')).toBeTruthy()
    resolver()
    await waitFor(() => expect(screen.getByText('Tentar de novo')).toBeTruthy())
  })

  it('mostra assinatura suspensa para dono e funcionário e esconde recursos sem permissão', () => {
    h.ativa.empresa = { ...h.ativa.empresa, estado: 'suspensa' }
    const { rerender } = renderLayout()
    expect(screen.getByText(/Regularize a assinatura/)).toBeTruthy()

    h.ativa.empresa = { ...h.ativa.empresa, estado: 'suspensa', papel: 'caixa' }
    h.ativa.pode = { vender: false, movimentar: false, verDivergencias: false, convidar: false, gerenciarEquipe: false, cadastrarProduto: false }
    rerender(
      <MemoryRouter initialEntries={['/painel']}>
        <Layout />
      </MemoryRouter>,
    )
    expect(screen.getByText(/Fale com o responsável/)).toBeTruthy()
    expect(screen.queryByLabelText('Abrir o caixa (PDV)')).toBeNull()
    expect(screen.queryByText('Movimentar')).toBeNull()
    expect(screen.queryByText('Inventário')).toBeNull()
    expect(screen.queryByText('Equipe')).toBeNull()
    expect(screen.queryByText('Divergências')).toBeNull()
  })

  it('sai da conta e testa a marca clara', () => {
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(h.auth.sair).toHaveBeenCalled()
    cleanup()
    render(<Marca claro titulo="Sistema" subtitulo="loja" />)
    expect(screen.getByText('Sistema')).toBeTruthy()
    expect(document.querySelector('.marca-clara')).toBeTruthy()
  })
})

describe('LeitorCodigo', () => {
  const props = { aberto: true, aoFechar: vi.fn(), aoLer: vi.fn() }

  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vi.fn() })
    h.leitor.instancias = []
    h.leitor.inicioErro = null
    h.leitor.capacidades = {}
    h.leitor.pararErro = false
    h.leitor.tochaErro = false
    props.aoFechar.mockReset()
    props.aoLer.mockReset()
  })

  it('não renderiza fechado', () => {
    const { container } = render(<LeitorCodigo {...props} aberto={false} />)
    expect(container.innerHTML).toBe('')
  })

  it('explica que a câmera exige conexão segura', () => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false })
    render(<LeitorCodigo {...props} />)
    expect(screen.getByText(/A câmera só funciona com conexão segura/)).toBeTruthy()
  })

  it('abre a câmera, lê uma vez, vibra e fecha com Escape', async () => {
    render(<LeitorCodigo {...props} titulo="Ler etiqueta" />)
    expect(screen.getByText('Abrindo a câmera...')).toBeTruthy()
    expect(await screen.findByText('Aponte para o código de barras da embalagem')).toBeTruthy()
    expect(h.leitor.instancias).toHaveLength(1)

    act(() => h.leitor.instancias[0].lido?.('(01)07891234567895(17)260630(10)ABC123'))
    expect(props.aoLer).toHaveBeenCalledWith({ codigo: '07891234567895', lote: 'ABC123', validade: '2026-06-30', gs1: true })
    expect(navigator.vibrate).toHaveBeenCalledWith(90)
    act(() => h.leitor.instancias[0].lido?.('7891234567890'))
    expect(props.aoLer).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(props.aoFechar).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar leitor' }))
    expect(props.aoFechar).toHaveBeenCalledTimes(2)
  })

  it('permite digitar o código e confirma com Enter', () => {
    render(<LeitorCodigo {...props} />)
    const campo = screen.getByPlaceholderText('Ou digite o código')
    const ok = screen.getByRole('button', { name: 'OK' }) as HTMLButtonElement
    expect(ok.disabled).toBe(true)
    fireEvent.change(campo, { target: { value: '  ' } })
    expect(ok.disabled).toBe(true)
    fireEvent.change(campo, { target: { value: '7891234567890' } })
    fireEvent.submit(campo.closest('form')!)
    expect(props.aoLer).toHaveBeenCalledWith({ codigo: '7891234567890', gs1: false })
  })

  it('controla a lanterna quando o aparelho oferece tocha', async () => {
    h.leitor.capacidades = { torch: true }
    render(<LeitorCodigo {...props} />)
    const ligar = await screen.findByRole('button', { name: /Ligar lanterna/ })
    fireEvent.click(ligar)
    expect(h.leitor.instancias[0].aplicar).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: /Desligar lanterna/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Desligar lanterna/ }))
    expect(h.leitor.instancias[0].aplicar).toHaveBeenCalledTimes(2)

    h.leitor.tochaErro = true
    fireEvent.click(screen.getByRole('button', { name: /Desligar lanterna/ }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /lanterna/ })).toBeNull())
  })

  it('traduz falhas conhecidas ao abrir a câmera', async () => {
    const erros: [Error, RegExp][] = [
      [Object.assign(new Error('x'), { name: 'NotAllowedError' }), /Permissão da câmera negada/],
      [new Error('Requested device not found'), /Nenhuma câmera encontrada/],
      [new Error('Could not start video source'), /usada por outro aplicativo/],
      [new Error('qualquer coisa'), /Não foi possível abrir a câmera/],
    ]
    for (const [erro, texto] of erros) {
      h.leitor.inicioErro = erro
      const { unmount } = render(<LeitorCodigo {...props} />)
      expect(await screen.findByText(texto)).toBeTruthy()
      unmount()
    }
  })

  it('desliga o vídeo ao fechar, ignorando falhas de parada', async () => {
    h.leitor.pararErro = true
    const { unmount } = render(<LeitorCodigo {...props} />)
    await screen.findByText('Aponte para o código de barras da embalagem')
    unmount()
    await waitFor(() => expect(h.leitor.instancias[0].parar).toHaveBeenCalled())
    expect(h.leitor.instancias[0].limpar).toHaveBeenCalled()
  })
})

const dadosImpressao = (extra: Partial<DadosImpressaoOS> = {}): DadosImpressaoOS => ({
  tipo: 'comprovante',
  numero: 12,
  criadoEm: '2026-12-01T10:30:00',
  status: 'aberta',
  cliente: { nome: 'Ana', telefone: '11999999999', documento: '123' },
  aparelho: { tipo: 'Celular', marcaModelo: 'Galaxy', serie: 'ABC', cor: 'Preto', acessorios: 'Capa', estado: 'Bom' },
  defeito: 'Tela quebrada',
  diagnostico: 'Trocar tela',
  prazo: '2026-12-10',
  tecnico: 'Bia',
  recebidoPor: 'Ana',
  itens: [],
  maoDeObra: 100,
  desconto: 10,
  total: 9000,
  pagamentos: [],
  entregueEm: null,
  entreguePor: null,
  garantiaDias: null,
  motivoCancelamento: null,
  empresa: 'Empresa',
  loja: { id: 'l1', nome: 'Loja', cnpj: '123', endereco: 'Rua 1', uf: 'SP' } as never,
  ...extra,
})

describe('ImpressaoOS', () => {
  it('não renderiza sem dados e formata o comprovante completo', () => {
    const { container, rerender } = render(<ImpressaoOS dados={null} />)
    expect(container.innerHTML).toBe('')
    rerender(<ImpressaoOS dados={dadosImpressao({ status: 'cancelada', motivoCancelamento: 'Cliente desistiu' }) } />)
    const texto = document.body.textContent!.replace(/\u00A0/g, ' ')
    expect(texto).toContain('Empresa')
    expect(texto).toContain('Loja')
    expect(texto).toContain('CNPJ 123')
    expect(texto).toContain('Rua 1 — SP')
    expect(texto).toContain('*** DOCUMENTO SEM VALOR FISCAL ***')
    expect(texto).toContain('*** OS CANCELADA ***')
    expect(texto).toContain('COMPROVANTE DE RECEBIMENTO')
    expect(texto).toContain('OS 000012')
    expect(texto).toContain('CLIENTE: Ana')
    expect(texto).toContain('TELEFONE: 11999999999')
    expect(texto).toContain('CPF/CNPJ: 123')
    expect(texto).toContain('APARELHO: Celular Galaxy')
    expect(texto).toContain('ACESSÓRIOS: Capa')
    expect(texto).toContain('DEFEITO: Tela quebrada')
    expect(texto).toContain('PRAZO: 10/12/2026')
    expect(texto).toContain('TÉCNICO: Bia')
    expect(texto).toContain('Motivo do cancelamento: Cliente desistiu')
    expect(document.querySelector('[data-comprovante-os="000012"]')).toBeTruthy()
  })

  it('monta orçamento com e sem itens', () => {
    const { rerender } = render(<ImpressaoOS dados={dadosImpressao({ tipo: 'orcamento', itens: [] })} />)
    const texto = document.body.textContent!.replace(/\u00A0/g, ' ')
    expect(texto).toContain('ORÇAMENTO')
    expect(texto).toContain('Sem peças no orçamento.')
    expect(texto).toContain('Desconto: R$ 10,00')
    expect(texto).toContain('TOTAL R$ 90,00')
    expect(document.querySelector('[data-orcamento-os="000012"]')).toBeTruthy()

    rerender(<ImpressaoOS dados={dadosImpressao({
      tipo: 'orcamento',
      itens: [{ id: 'i1', descricao: 'Tela', quantidade: 2, preco_unitario: 50, total: 100 } as never],
      prazo: null,
    })} />)
    const texto2 = document.body.textContent!.replace(/\u00A0/g, ' ')
    expect(texto2).toContain('Tela · 2 × R$ 50,00 = R$ 100,00')
    expect(texto2).toContain('PRAZO: A combinar')
  })

  it('monta recibo com pagamentos, garantia e entrega', () => {
    const { rerender } = render(<ImpressaoOS dados={dadosImpressao({
      tipo: 'recibo',
      itens: [{ id: 'i1', descricao: 'Tela', quantidade: 1, preco_unitario: 50, total: 50 } as never],
      pagamentos: [{ id: 'p1', forma: '01', valor: 90 }, { id: 'p2', forma: '99', valor: 10 }] as never,
      entregueEm: '2026-12-01T10:00:00',
      entreguePor: 'Bia',
      garantiaDias: 30,
    })} />)
    const texto = document.body.textContent!.replace(/\u00A0/g, ' ')
    expect(texto).toContain('RECIBO DE ENTREGA')
    expect(texto).toContain('Tela · 1 × R$ 50,00 = R$ 50,00')
    expect(texto).toContain('Dinheiro: R$ 90,00')
    expect(texto).toContain('Outros: R$ 10,00')
    expect(texto).toContain('Garantia até 31/12/2026')
    expect(texto).toContain('Entregue em 01/12/2026 por Bia.')
    expect(document.querySelector('[data-recibo-os="000012"]')).toBeTruthy()

    rerender(<ImpressaoOS dados={dadosImpressao({ tipo: 'recibo', itens: [], garantiaDias: 0, entregueEm: '2026-12-01' })} />)
    const texto2 = document.body.textContent!.replace(/\u00A0/g, ' ')
    expect(texto2).toContain('Sem garantia')
    expect(texto2).toContain('Mão de obra: R$ 100,00')
  })

  it('imprime automaticamente uma vez por pedido', () => {
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => {})
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 1 })
    const cancelar = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    function Harness({ pedido }: { pedido: number }) {
      useImpressaoAutomatica(pedido)
      return <p>pedido {pedido}</p>
    }
    try {
      const { rerender } = render(<Harness pedido={0} />)
      expect(imprimir).not.toHaveBeenCalled()
      rerender(<Harness pedido={5} />)
      expect(imprimir).toHaveBeenCalledTimes(1)
      rerender(<Harness pedido={5} />)
      expect(imprimir).toHaveBeenCalledTimes(1)
      rerender(<Harness pedido={6} />)
      expect(imprimir).toHaveBeenCalledTimes(2)
      expect(frame).toHaveBeenCalled()
      expect(cancelar).toHaveBeenCalled()
    } finally {
      imprimir.mockRestore()
      frame.mockRestore()
      cancelar.mockRestore()
    }
  })

  it('expõe o rótulo de status', () => {
    expect(rotuloStatusOS('em_execucao')).toBe('Em execução')
  })
})
