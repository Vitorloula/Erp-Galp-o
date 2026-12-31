// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Caixa } from '../lib/dados/vendas'
import type { EstadoSync } from '../pdv/sincronizador'
import type { EventoPendente, ProdutoLocal, VendaLocal } from '../pdv/local'
import type { Leitura, MovimentoLocal } from '../pdv/contexto'
import { Cupom, type DadosCupom } from './pdv/Cupom'
import { MenuCaixa } from './pdv/MenuCaixa'
import { IndicadorSync, Pdv } from './pdv/Pdv'
import { TelaVenda } from './pdv/Venda'

const h = vi.hoisted(() => ({
  auth: {
    usuario: { id: 'u1', nome: 'Ana', email: 'ana@teste' } as { id: string; nome: string; email: string } | null,
  },
  ativa: {
    empresa: {
      empresa_id: 'e1',
      nome: 'Empresa',
      segmento: 'galpao',
      config: {} as Record<string, unknown>,
      papel: 'dono',
      estado: 'ativa',
      lojas: null as string[] | null,
    },
    loja: { id: 'l1', nome: 'Loja Centro' },
    lojas: [{ id: 'l1', nome: 'Loja Centro' }] as { id: string; nome: string; ativo?: boolean }[],
    pode: {} as Record<string, boolean>,
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  atualizacao: { disponivel: false, atualizar: vi.fn() },
  vendas: { listarCaixas: vi.fn() },
  rpc: vi.fn(),
  dispositivo: 'disp-1',
  fila: [] as EventoPendente[],
  vendasNaoEnviadas: [] as VendaLocal[],
  pdv: {
    banco: {
      produtos: { get: vi.fn() },
      vendas: {
        put: vi.fn(),
        update: vi.fn(),
        filter: vi.fn(() => ({ toArray: vi.fn(async () => [] as VendaLocal[]) })),
      },
      fila: { orderBy: vi.fn(() => ({ toArray: vi.fn(async () => [] as EventoPendente[]) })) },
    },
    sinc: {
      agora: vi.fn(() => new Date(2026, 11, 12, 15, 30)),
      enfileirar: vi.fn(),
      sincronizar: vi.fn(),
    },
    sync: { situacao: 'ok', pendentes: 0, invalidos: 0, ultimaSync: null, mensagem: null, desvioRelogio: 0 } as EstadoSync,
    pronto: true,
    bloqueadoPorOutraAba: false,
    caixa: { caixa_id: 'c1', numero: 2, nome: 'Caixa 2' } as { caixa_id: string; numero: number; nome: string } | null,
    sessao: { id: 's1', aberta_em: '2026-12-12T08:00:00', valor_abertura: 10000 } as { id: string; aberta_em: string; valor_abertura: number } | null,
    licenca: null as unknown,
    podeAbrir: { ok: true } as { ok: boolean; motivo?: string },
    temCatalogo: true,
    definirCaixa: vi.fn(),
    esquecerCaixa: vi.fn(),
    definirSessao: vi.fn(),
    proximoNumero: vi.fn(async () => 123),
    identificar: vi.fn(async (): Promise<Leitura | null> => null),
    buscarPorNome: vi.fn(async (): Promise<ProdutoLocal[]> => []),
    produtoDiversos: vi.fn(async (): Promise<ProdutoLocal | undefined> => undefined),
    disponivel: vi.fn(async (_p: ProdutoLocal) => 100),
    vendasDaSessao: vi.fn(async (): Promise<VendaLocal[]> => []),
    movimentosDaSessao: vi.fn(async (): Promise<MovimentoLocal[]> => []),
    registrarMovimento: vi.fn(async (_m: MovimentoLocal) => {}),
  },
}))

vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../components/TelaCheia', () => ({ TelaCheia: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock('../components/LeitorCodigo', () => ({
  LeitorCodigo: ({
    aberto,
    aoFechar,
    aoLer,
  }: {
    aberto: boolean
    aoFechar: () => void
    aoLer: (codigo: { codigo: string }) => void
  }) =>
    aberto ? (
      <div role="dialog" aria-label="Leitor de teste">
        <button type="button" onClick={() => aoLer({ codigo: '789' })}>Simular leitura</button>
        <button type="button" onClick={aoFechar}>Fechar leitor</button>
      </div>
    ) : null,
}))
vi.mock('../lib/atualizacao', () => ({ useAtualizacao: () => h.atualizacao }))
vi.mock('../lib/dados', () => ({ vendas: h.vendas }))
vi.mock('../lib/dados/cliente', () => ({
  sb: { rpc: h.rpc },
  memoria: { ler: vi.fn(), gravar: vi.fn(), apagar: vi.fn() },
}))
vi.mock('../pdv/local', () => ({ dispositivoId: () => h.dispositivo }))
vi.mock('../pdv/contexto', () => ({
  PdvProvider: ({ children }: { children: React.ReactNode }) => children,
  usePdv: () => h.pdv,
}))

if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => Number(setTimeout(() => cb(Date.now()), 0))
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
}

const imprimir = vi.spyOn(window, 'print').mockImplementation(() => {})

afterEach(cleanup)
afterAll(() => imprimir.mockRestore())

const estadoSync = (extra: Partial<EstadoSync> = {}): EstadoSync => ({
  situacao: 'ok',
  pendentes: 0,
  invalidos: 0,
  ultimaSync: null,
  mensagem: null,
  desvioRelogio: 0,
  ...extra,
})

const produto = (extra: Partial<ProdutoLocal> = {}): ProdutoLocal => ({
  id: 'p1',
  codigo_interno: 'P001',
  nome: 'Glifosato 480',
  unidade: 'L',
  preco_venda: 25.9,
  pesavel: false,
  codigo_balanca: null,
  rastreio: 'nenhum',
  controla_estoque: true,
  conteudo_embalagem: null,
  categoria_id: null,
  ativo: true,
  codigos: [],
  saldo: 10,
  ...extra,
})

const vendaLocal = (extra: Partial<VendaLocal> = {}): VendaLocal => ({
  id: 'v1',
  sessao_id: 's1',
  numero: 1,
  numero_exibicao: '02-000001',
  ocorrido_em: '2026-12-12T15:30:00',
  total: 30,
  dados: {
    subtotal: 30,
    desconto: 0,
    total: 30,
    troco: 0,
    cliente_cpf: null,
    itens: [{ descricao: 'Glifosato 480', quantidade: 1, unidade: 'L', preco_unitario: 30, desconto: 0, total: 30 }],
    pagamentos: [{ forma: '01', valor: 30 }],
  },
  status: 'concluida',
  sincronizada: false,
  ...extra,
})

const caixaAtivo = (extra: Partial<Caixa> = {}): Caixa => ({
  id: 'c1',
  loja_id: 'l1',
  numero: 2,
  nome: 'Caixa 2',
  ativo: true,
  dispositivo_em: null,
  ...extra,
})

beforeEach(() => {
  imprimir.mockClear()
  h.auth.usuario = { id: 'u1', nome: 'Ana', email: 'ana@teste' }
  h.ativa.empresa = {
    empresa_id: 'e1',
    nome: 'Empresa',
    segmento: 'galpao',
    config: {},
    papel: 'dono',
    estado: 'ativa',
    lojas: null,
  }
  h.ativa.loja = { id: 'l1', nome: 'Loja Centro' }
  h.ativa.lojas = [{ id: 'l1', nome: 'Loja Centro' }]
  h.ativa.pode = {
    vender: true,
    cancelarVenda: true,
    movimentar: true,
    verDivergencias: true,
    convidar: true,
    gerenciarEquipe: true,
    gerenciarCaixas: true,
  }
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.atualizacao.disponivel = false
  h.atualizacao.atualizar.mockReset()
  h.vendas.listarCaixas.mockReset()
  h.vendas.listarCaixas.mockResolvedValue([])
  h.rpc.mockReset()
  h.fila = []
  h.vendasNaoEnviadas = []
  h.pdv.banco.produtos.get.mockReset()
  h.pdv.banco.produtos.get.mockResolvedValue(undefined)
  h.pdv.banco.vendas.put.mockReset()
  h.pdv.banco.vendas.put.mockResolvedValue(undefined)
  h.pdv.banco.vendas.update.mockReset()
  h.pdv.banco.vendas.update.mockResolvedValue(undefined)
  h.pdv.banco.vendas.filter.mockReset()
  h.pdv.banco.vendas.filter.mockReturnValue({ toArray: vi.fn(async () => h.vendasNaoEnviadas) })
  h.pdv.banco.fila.orderBy.mockReset()
  h.pdv.banco.fila.orderBy.mockReturnValue({ toArray: vi.fn(async () => h.fila) })
  h.pdv.sinc.agora.mockReset()
  h.pdv.sinc.agora.mockReturnValue(new Date(2026, 11, 12, 15, 30))
  h.pdv.sinc.enfileirar.mockReset()
  h.pdv.sinc.enfileirar.mockResolvedValue(undefined)
  h.pdv.sinc.sincronizar.mockReset()
  h.pdv.sync = estadoSync()
  h.pdv.pronto = true
  h.pdv.bloqueadoPorOutraAba = false
  h.pdv.caixa = { caixa_id: 'c1', numero: 2, nome: 'Caixa 2' }
  h.pdv.sessao = { id: 's1', aberta_em: '2026-12-12T08:00:00', valor_abertura: 10000 }
  h.pdv.podeAbrir = { ok: true }
  h.pdv.temCatalogo = true
  h.pdv.definirCaixa.mockReset()
  h.pdv.definirCaixa.mockResolvedValue(undefined)
  h.pdv.esquecerCaixa.mockReset()
  h.pdv.esquecerCaixa.mockResolvedValue(undefined)
  h.pdv.definirSessao.mockReset()
  h.pdv.definirSessao.mockResolvedValue(undefined)
  h.pdv.proximoNumero.mockReset()
  h.pdv.proximoNumero.mockResolvedValue(123)
  h.pdv.identificar.mockReset()
  h.pdv.identificar.mockResolvedValue(null)
  h.pdv.buscarPorNome.mockReset()
  h.pdv.buscarPorNome.mockResolvedValue([])
  h.pdv.produtoDiversos.mockReset()
  h.pdv.produtoDiversos.mockResolvedValue(undefined)
  h.pdv.disponivel.mockReset()
  h.pdv.disponivel.mockResolvedValue(100)
  h.pdv.vendasDaSessao.mockReset()
  h.pdv.vendasDaSessao.mockResolvedValue([])
  h.pdv.movimentosDaSessao.mockReset()
  h.pdv.movimentosDaSessao.mockResolvedValue([])
  h.pdv.registrarMovimento.mockReset()
  h.pdv.registrarMovimento.mockResolvedValue(undefined)
})

const renderComRota = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)

const pedacos = (texto: string) => texto.replace(/\u00a0/g, ' ')

describe('Cupom', () => {
  it('não renderiza nada sem dados', () => {
    render(<Cupom dados={null} />)
    expect(document.querySelector('[data-cupom]')).toBeNull()
  })

  it('monta o cupom completo com desconto, CPF, cancelamento, troco e forma desconhecida', () => {
    const dados: DadosCupom = {
      empresa: 'Mercado Bom Preço',
      loja: 'Loja Centro',
      documento: '12.345.678/0001-90',
      caixa: 'Caixa 2',
      numeroExibicao: '02-000123',
      operador: 'Ana',
      ocorridoEm: '2026-12-12T15:30:00',
      cancelada: true,
      venda: {
        subtotal: 100,
        desconto: 10,
        total: 90,
        troco: 10,
        cliente_cpf: '529.982.247-25',
        itens: [
          { descricao: 'Glifosato 480', quantidade: 2.5, unidade: 'L', preco_unitario: 30, desconto: 5, total: 70 },
          { descricao: 'Adubo', quantidade: 1, unidade: 'kg', preco_unitario: 20, desconto: 0, total: 20 },
        ],
        pagamentos: [
          { forma: '01', valor: 100 },
          { forma: '42', valor: 0 },
        ],
      },
    }
    render(<Cupom dados={dados} />)
    const cupom = document.querySelector('[data-cupom]') as HTMLElement
    expect(cupom).toBeTruthy()
    const texto = pedacos(cupom.textContent!)

    expect(texto).toContain('Mercado Bom Preço')
    expect(texto).toContain('Loja Centro')
    expect(texto).toContain('CNPJ/CPF 12.345.678/0001-90')
    expect(texto).toContain('*** DOCUMENTO SEM VALOR FISCAL ***')
    expect(texto).toContain('*** VENDA CANCELADA ***')
    expect(texto).toContain('Venda 02-000123 · Caixa 2')
    expect(texto).toContain('12/12/2026 15:30 · Ana')
    expect(texto).toContain('CPF na nota: 529.982.247-25')
    expect(texto).toContain('001 Glifosato 480')
    expect(texto).toContain('2,5 L x 30,00 (-5,00)')
    expect(texto).toContain('70,00')
    expect(texto).toContain('002 Adubo')
    expect(texto).toContain('1 kg x 20,00')
    expect(texto).toContain('Subtotal')
    expect(texto).toContain('-10,00')
    expect(texto).toContain('TOTAL R$')
    expect(texto).toContain('90,00')
    expect(texto).toContain('Dinheiro')
    expect(texto).toContain('42')
    expect(texto).toContain('Troco')
    expect(texto).toContain('10,00')
    expect(texto).toContain('Obrigado pela preferência!')
  })

  it('omite opcionais e linhas de desconto no cupom simples', () => {
    const dados: DadosCupom = {
      empresa: 'Loja',
      loja: null,
      documento: null,
      caixa: 'Caixa 1',
      numeroExibicao: '01-000001',
      operador: 'Bia',
      ocorridoEm: '2026-12-12T08:05:00',
      venda: {
        subtotal: 10,
        desconto: 0,
        total: 10,
        troco: 0,
        itens: [{ descricao: 'Cabo', quantidade: 1, unidade: 'un', preco_unitario: 10, desconto: 0, total: 10 }],
        pagamentos: [{ forma: '17', valor: 10 }],
      },
    }
    render(<Cupom dados={dados} />)
    const texto = pedacos(document.querySelector('[data-cupom]')!.textContent!)

    expect(texto).not.toContain('CNPJ/CPF')
    expect(texto).not.toContain('CPF na nota')
    expect(texto).not.toContain('CANCELADA')
    expect(texto).not.toContain('Subtotal')
    expect(texto).not.toContain('Desconto')
    expect(texto).not.toContain('Troco')
    expect(texto).toContain('Pix')
    expect(texto).toContain('Obrigado pela preferência!')
  })
})

describe('MenuCaixa', () => {
  const abrirNoMenu = (aoFechar = vi.fn()) => {
    render(<MenuCaixa aberto aoFechar={aoFechar} />)
    return aoFechar
  }

  it('abre o menu, mostra pendências de sincronização e navega para a sangria', () => {
    h.pdv.sync = estadoSync({ pendentes: 2, invalidos: 1 })
    const aoFechar = abrirNoMenu()

    const menu = screen.getByRole('dialog', { name: 'Menu do caixa' })
    expect(within(menu).getByText('3 evento(s) aguardando envio')).toBeTruthy()
    expect(within(menu).getByText('Últimas vendas')).toBeTruthy()
    expect(within(menu).getByText('Fechar caixa')).toBeTruthy()

    fireEvent.click(within(menu).getByRole('button', { name: /Sangria/ }))
    const sangria = screen.getByRole('dialog', { name: 'Sangria (retirar dinheiro)' })
    expect(within(sangria).getByLabelText('Valor (R$)')).toBeTruthy()
    expect(within(sangria).getByLabelText('Motivo')).toBeTruthy()

    fireEvent.click(within(sangria).getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalled()
  })

  it('registra sangria em centavos e fecha o menu', async () => {
    const aoFechar = abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Sangria/ }))
    const dialog = screen.getByRole('dialog', { name: 'Sangria (retirar dinheiro)' })
    const registrar = within(dialog).getByRole('button', { name: 'Registrar sangria' }) as HTMLButtonElement
    expect(registrar.disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Valor (R$)'), { target: { value: '50,5' } })
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'Cofre' } })
    expect(registrar.disabled).toBe(false)
    fireEvent.click(registrar)

    await waitFor(() => expect(h.pdv.registrarMovimento).toHaveBeenCalledTimes(1))
    expect(h.pdv.registrarMovimento.mock.calls[0][0]).toMatchObject({ tipo: 'sangria', valor: 5050, motivo: 'Cofre' })
    expect(h.toast.sucesso).toHaveBeenCalledWith('Sangria de R$ 50,50 registrado.')
    expect(aoFechar).toHaveBeenCalled()
  })

  it('registra suprimento e ignora valor inválido', async () => {
    abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Suprimento/ }))
    const dialog = screen.getByRole('dialog', { name: 'Suprimento (colocar dinheiro)' })
    const registrar = within(dialog).getByRole('button', { name: 'Registrar suprimento' }) as HTMLButtonElement

    fireEvent.change(within(dialog).getByLabelText('Valor (R$)'), { target: { value: 'abc' } })
    expect(registrar.disabled).toBe(true)
    fireEvent.submit(within(dialog).getByLabelText('Valor (R$)').closest('form')!)
    expect(h.pdv.registrarMovimento).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText('Valor (R$)'), { target: { value: '10' } })
    fireEvent.click(registrar)
    await waitFor(() => expect(h.pdv.registrarMovimento).toHaveBeenCalledTimes(1))
    expect(h.pdv.registrarMovimento.mock.calls[0][0]).toMatchObject({ tipo: 'suprimento', valor: 1000 })
    expect(h.toast.sucesso).toHaveBeenCalledWith('Suprimento de R$ 10,00 registrado.')
  })

  it('lista vendas da sessão, indica status e reimprime cupom cancelado', async () => {
    h.ativa.pode.cancelarVenda = true
    h.pdv.vendasDaSessao.mockResolvedValue([
      vendaLocal(),
      vendaLocal({
        id: 'v2',
        numero: 2,
        numero_exibicao: '02-000002',
        total: 15,
        sincronizada: true,
        dados: { subtotal: 15, desconto: 0, total: 15, troco: 0, itens: [], pagamentos: [{ forma: '17', valor: 15 }] },
      }),
      vendaLocal({
        id: 'v3',
        numero: 3,
        numero_exibicao: '02-000003',
        total: 5,
        status: 'cancelada',
        dados: { subtotal: 5, desconto: 0, total: 5, troco: 0, itens: [], pagamentos: [{ forma: '01', valor: 5 }] },
      }),
    ])
    abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Últimas vendas/ }))

    expect(await screen.findByText('02-000001 · R$ 30,00')).toBeTruthy()
    expect(screen.getByText(/aguardando envio/)).toBeTruthy()
    expect(screen.getByText(/· enviada/)).toBeTruthy()
    expect(screen.getByText(/· cancelada/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancelar 02-000001' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancelar 02-000002' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar 02-000003' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Reimprimir 02-000003' }))
    await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1))
    const cupom = document.querySelector('[data-cupom]') as HTMLElement
    expect(cupom).toBeTruthy()
    expect(cupom.textContent).toContain('*** VENDA CANCELADA ***')
    expect(cupom.textContent).toContain('Venda 02-000003 · Caixa 2')
  })

  it('cancela venda concluída com motivo e recarrega a lista', async () => {
    h.ativa.pode.cancelarVenda = true
    h.pdv.vendasDaSessao
      .mockResolvedValueOnce([vendaLocal()])
      .mockResolvedValueOnce([vendaLocal({ status: 'cancelada' })])
    abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Últimas vendas/ }))
    await screen.findByText('02-000001 · R$ 30,00')

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar 02-000001' }))
    expect(screen.getByText(/Os itens voltam ao estoque/)).toBeTruthy()
    const cancelar = screen.getByRole('button', { name: 'Cancelar venda' }) as HTMLButtonElement
    expect(cancelar.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Motivo *'), { target: { value: 'ab' } })
    expect(cancelar.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Motivo *'), { target: { value: 'cliente desistiu' } })
    expect(cancelar.disabled).toBe(false)
    fireEvent.click(cancelar)

    await waitFor(() =>
      expect(h.pdv.sinc.enfileirar).toHaveBeenCalledWith('cancelar_venda', {
        caixa_id: 'c1',
        venda_id: 'v1',
        motivo: 'cliente desistiu',
      }),
    )
    expect(h.pdv.banco.vendas.update).toHaveBeenCalledWith('v1', { status: 'cancelada' })
    expect(h.toast.sucesso).toHaveBeenCalledWith('Venda 02-000001 cancelada.')
    expect(h.pdv.vendasDaSessao).toHaveBeenCalledTimes(2)
  })

  it('esconde o cancelamento para quem não tem permissão', async () => {
    h.ativa.pode.cancelarVenda = false
    h.pdv.vendasDaSessao.mockResolvedValue([vendaLocal()])
    abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Últimas vendas/ }))

    expect(await screen.findByText('02-000001 · R$ 30,00')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar 02-000001' })).toBeNull()
    expect(screen.getByText('Para cancelar uma venda, chame o gerente ou o dono.')).toBeTruthy()
  })

  it('fecha o caixa às cegas, confere diferenças e encerra a sessão', async () => {
    h.pdv.vendasDaSessao.mockResolvedValue([
      vendaLocal(),
      vendaLocal({
        id: 'v2',
        numero: 2,
        numero_exibicao: '02-000002',
        total: 20,
        dados: { subtotal: 20, desconto: 0, total: 20, troco: 0, itens: [], pagamentos: [{ forma: '17', valor: 20 }] },
      }),
      vendaLocal({ id: 'v3', numero: 3, numero_exibicao: '02-000003', status: 'cancelada', total: 99 }),
    ])
    h.pdv.movimentosDaSessao.mockResolvedValue([
      { id: 'm1', tipo: 'suprimento', valor: 1000, motivo: 'Troco', ocorrido_em: '2026-12-12T09:00:00' },
      { id: 'm2', tipo: 'sangria', valor: 500, motivo: 'Cofre', ocorrido_em: '2026-12-12T10:00:00' },
    ])
    const aoFechar = abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Fechar caixa/ }))

    expect(await screen.findByText(/2 venda\(s\) nesta sessão/)).toBeTruthy()
    expect(screen.queryByText('Esperado')).toBeNull()

    fireEvent.change(screen.getByLabelText('Dinheiro na gaveta (R$)'), { target: { value: '130' } })
    fireEvent.change(screen.getByLabelText('Total em Pix pelos comprovantes (R$)'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar caixa' }))

    await screen.findByText('Diferença')
    const dinheiro = document.querySelector('[data-fechamento="Dinheiro"]') as HTMLElement
    expect(pedacos(dinheiro.textContent!)).toContain('R$ 135,00')
    expect(pedacos(dinheiro.textContent!)).toContain('R$ 130,00')
    expect(pedacos(dinheiro.textContent!)).toContain('− R$ 5,00')
    const pix = document.querySelector('[data-fechamento="Pix"]') as HTMLElement
    expect(pedacos(pix.textContent!)).toContain('OK')

    expect(h.pdv.sinc.enfileirar).toHaveBeenCalledWith(
      'fechar_sessao',
      expect.objectContaining({ caixa_id: 'c1', sessao_id: 's1', contado: { '01': 130, '17': 20 } }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }))
    await waitFor(() => expect(h.pdv.definirSessao).toHaveBeenCalledWith(null))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Caixa 2 fechado.')
    expect(aoFechar).toHaveBeenCalled()
  })

  it('mostra estado da sincronização, relógio, fila e exporta pendências', async () => {
    h.pdv.sync = estadoSync({
      situacao: 'offline',
      pendentes: 2,
      invalidos: 1,
      ultimaSync: '2026-12-12T10:00:00',
      mensagem: 'Sem conexão',
      desvioRelogio: 10 * 60_000,
    })
    h.fila = [
      { id: 'f1', tipo: 'venda', criado_em: '2026-12-12T09:00:00', tentativas: 1, dados: {} },
      { id: 'f2', tipo: 'cancelar_venda', criado_em: '2026-12-12T09:10:00', tentativas: 2, dados: {}, invalido: true, erro: 'Recusado pelo servidor' },
    ]
    h.vendasNaoEnviadas = [vendaLocal()]
    const clicar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const criarUrl = vi.fn(() => 'blob:teste')
    const revogarUrl = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: criarUrl })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revogarUrl })

    try {
      abrirNoMenu()
      fireEvent.click(screen.getByRole('button', { name: /Sincronização/ }))

      expect(await screen.findByText('Sem internet')).toBeTruthy()
      expect(screen.getByText('Pendentes').parentElement!.textContent).toContain('2')
      expect(screen.getByText('10:00')).toBeTruthy()
      expect(screen.getByText('Sem conexão')).toBeTruthy()
      expect(screen.getByText(/10 minutos atrasado/)).toBeTruthy()
      expect(await screen.findByText('Venda · 09:00')).toBeTruthy()
      expect(screen.getByText('Cancelamento · 09:10')).toBeTruthy()
      expect(screen.getByText('Recusado pelo servidor')).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: /Sincronizar agora/ }))
      expect(h.pdv.sinc.sincronizar).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: /Exportar pendências/ }))
      await waitFor(() => expect(clicar).toHaveBeenCalled())
      expect(criarUrl).toHaveBeenCalledTimes(1)
      const blob = criarUrl.mock.calls[0][0] as Blob
      expect(blob.type).toBe('application/json')
      expect(blob.size).toBeGreaterThan(0)
    } finally {
      clicar.mockRestore()
    }
  })

  it('desabilita a exportação quando não há pendências', async () => {
    abrirNoMenu()
    fireEvent.click(screen.getByRole('button', { name: /Sincronização/ }))

    expect(await screen.findByText('Em dia')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    const exportar = screen.getByRole('button', { name: /Exportar pendências/ }) as HTMLButtonElement
    expect(exportar.disabled).toBe(true)
    expect(screen.queryByText('Venda · 09:00')).toBeNull()
  })
})

describe('Pdv', () => {
  it('bloqueia o caixa sem permissão de venda', () => {
    h.ativa.pode.vender = false
    renderComRota(<Pdv />)

    expect(screen.getByText(/Seu acesso não inclui o caixa/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Voltar ao sistema' }).getAttribute('href')).toBe('/painel')
  })

  it('mostra carregamento e bloqueio por outra aba', () => {
    h.pdv.pronto = false
    const { rerender } = renderComRota(<Pdv />)
    expect(screen.getByText('Abrindo o caixa...')).toBeTruthy()

    h.pdv.pronto = true
    h.pdv.bloqueadoPorOutraAba = true
    rerender(
      <MemoryRouter>
        <Pdv />
      </MemoryRouter>,
    )
    expect(screen.getByText(/O caixa já está aberto em outra aba/)).toBeTruthy()
  })

  it('orienta a preparar o catálogo e distingue offline de carregamento', () => {
    h.pdv.temCatalogo = false
    h.pdv.caixa = null
    h.pdv.sessao = null
    h.pdv.sync = estadoSync({ situacao: 'offline' })
    const { rerender } = renderComRota(<Pdv />)
    expect(screen.getByText(/Conecte o aparelho à internet uma vez/)).toBeTruthy()

    h.pdv.sync = estadoSync({ situacao: 'ok' })
    rerender(
      <MemoryRouter>
        <Pdv />
      </MemoryRouter>,
    )
    expect(screen.getByText('Preparando o caixa: baixando produtos e preços...')).toBeTruthy()
  })

  it('lista só caixas ativos e assume o caixa no servidor', async () => {
    h.pdv.caixa = null
    h.pdv.sessao = null
    h.vendas.listarCaixas.mockResolvedValue([
      caixaAtivo(),
      caixaAtivo({ id: 'c9', numero: 9, nome: 'Caixa Velho', ativo: false }),
    ])
    h.rpc.mockResolvedValue({
      data: { numero: 2, nome: 'Caixa 2', ultimo_numero: 10, sessao_aberta: null },
      error: null,
    })
    renderComRota(<Pdv />)

    expect(await screen.findByText('Caixa 2')).toBeTruthy()
    expect(screen.queryByText('Caixa Velho')).toBeNull()
    expect(h.vendas.listarCaixas).toHaveBeenCalledWith('e1', 'l1')

    fireEvent.click(screen.getByRole('button', { name: /Caixa 2/ }))
    await waitFor(() =>
      expect(h.pdv.definirCaixa).toHaveBeenCalledWith({ caixa_id: 'c1', numero: 2, nome: 'Caixa 2' }, 10),
    )
    expect(h.rpc).toHaveBeenCalledWith('pdv_assumir_caixa', { p_caixa: 'c1', p_dispositivo: 'disp-1' })
    expect(h.pdv.definirSessao).not.toHaveBeenCalled()
  })

  it('continua na sessão que ficou aberta no aparelho', async () => {
    h.pdv.caixa = null
    h.pdv.sessao = null
    h.vendas.listarCaixas.mockResolvedValue([caixaAtivo()])
    h.rpc.mockResolvedValue({
      data: {
        numero: 2,
        nome: 'Caixa 2',
        ultimo_numero: 10,
        sessao_aberta: { id: 's9', aberta_em: '2026-12-12T08:00:00', valor_abertura: 50.5 },
      },
      error: null,
    })
    renderComRota(<Pdv />)

    fireEvent.click(await screen.findByRole('button', { name: /Caixa 2/ }))
    await waitFor(() =>
      expect(h.pdv.definirSessao).toHaveBeenCalledWith({
        id: 's9',
        aberta_em: '2026-12-12T08:00:00',
        valor_abertura: 5050,
      }),
    )
  })

  it('mostra erro ao listar caixas e avisa quando não há nenhum ativo', async () => {
    h.pdv.caixa = null
    h.pdv.sessao = null
    h.vendas.listarCaixas.mockRejectedValue(new Error('Falha ao carregar caixas'))
    const { unmount } = renderComRota(<Pdv />)
    expect(await screen.findByText('Falha ao carregar caixas')).toBeTruthy()
    unmount()

    h.vendas.listarCaixas.mockResolvedValue([])
    renderComRota(<Pdv />)
    expect(await screen.findByText('Nenhum caixa ativo nesta loja. Cadastre em Empresa → Caixas.')).toBeTruthy()
  })

  it('avisa sobre falta de internet ao assumir o caixa', async () => {
    h.pdv.caixa = null
    h.pdv.sessao = null
    h.vendas.listarCaixas.mockResolvedValue([caixaAtivo()])
    h.rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    renderComRota(<Pdv />)

    fireEvent.click(await screen.findByRole('button', { name: /Caixa 2/ }))
    expect(await screen.findByText(/Sem internet: para escolher o caixa a primeira vez/)).toBeTruthy()
  })

  it('abre o caixa com valor de troco e permite esquecer o aparelho', async () => {
    h.pdv.sessao = null
    renderComRota(<Pdv />)

    expect(screen.getByText('Abrir Caixa 2')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Dinheiro na gaveta para troco (R$)'), { target: { value: '100,50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))

    await waitFor(() =>
      expect(h.pdv.sinc.enfileirar).toHaveBeenCalledWith(
        'abrir_sessao',
        expect.objectContaining({ caixa_id: 'c1', valor_abertura: 100.5 }),
      ),
    )
    const sessao = h.pdv.definirSessao.mock.calls[0][0] as { id: string; aberta_em: string; valor_abertura: number }
    expect(sessao.valor_abertura).toBe(10050)
    expect(sessao.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(typeof sessao.aberta_em).toBe('string')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Caixa 2 aberto com R$ 100,50.')

    fireEvent.click(screen.getByRole('button', { name: 'Usar outro caixa neste aparelho' }))
    expect(h.pdv.esquecerCaixa).toHaveBeenCalled()
  })

  it('bloqueia a abertura sem licença e valida o valor digitado', async () => {
    h.pdv.sessao = null
    h.pdv.podeAbrir = { ok: false, motivo: 'Conecte à internet para confirmar a assinatura.' }
    const { rerender } = renderComRota(<Pdv />)

    expect(screen.getByText('Conecte à internet para confirmar a assinatura.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Abrir caixa' }) as HTMLButtonElement).disabled).toBe(true)

    h.pdv.podeAbrir = { ok: true }
    rerender(
      <MemoryRouter>
        <Pdv />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByLabelText('Dinheiro na gaveta para troco (R$)'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))

    expect(await screen.findByText('Valor de abertura inválido.')).toBeTruthy()
    expect(h.pdv.sinc.enfileirar).not.toHaveBeenCalled()
  })

  it('mostra a venda quando a sessão está aberta e abre o menu do caixa', async () => {
    h.ativa.lojas = [
      { id: 'l1', nome: 'Loja Centro' },
      { id: 'l2', nome: 'Loja Sul' },
    ]
    renderComRota(<Pdv />)

    expect(screen.getByText('Caixa 2 · Empresa')).toBeTruthy()
    expect(screen.getByText('Loja Centro · Ana')).toBeTruthy()
    expect(screen.getByText('Passe o código de barras ou digite o código/nome do produto.')).toBeTruthy()

    // [PONTO-UI #49] Botão hambúrguer do topo removido (redundante com a barra de ações);
    // o menu do caixa continua acessível pelo atalho F10.
    fireEvent.keyDown(window, { key: 'F10' })
    const dialog = await screen.findByRole('dialog', { name: 'Menu do caixa' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu do caixa' })).toBeNull())
  })

  it('reflete o estado da sincronização e sincroniza ao clicar', () => {
    const { rerender } = render(<IndicadorSync />)

    expect(screen.getByText('Sincronizado')).toBeTruthy()
    expect(screen.getByRole('button').getAttribute('data-pendentes')).toBe('0')

    h.pdv.sync = estadoSync({ situacao: 'offline', pendentes: 2 })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Offline · 2 pendentes')).toBeTruthy()
    expect(screen.getByRole('button').getAttribute('data-sync')).toBe('offline')
    expect(screen.getByRole('button').getAttribute('data-pendentes')).toBe('2')

    h.pdv.sync = estadoSync({ situacao: 'offline', pendentes: 1 })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Offline · 1 pendente')).toBeTruthy()

    h.pdv.sync = estadoSync({ invalidos: 1 })
    rerender(<IndicadorSync />)
    expect(screen.getByText('1 com erro')).toBeTruthy()

    h.pdv.sync = estadoSync({ situacao: 'erro' })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Erro ao sincronizar')).toBeTruthy()

    h.pdv.sync = estadoSync({ situacao: 'enviando' })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Enviando')).toBeTruthy()

    h.pdv.sync = estadoSync({ pendentes: 3 })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Enviando · 3')).toBeTruthy()

    h.pdv.sync = estadoSync({ mensagem: 'Tudo certo' })
    rerender(<IndicadorSync />)
    expect(screen.getByText('Sincronizado')).toBeTruthy()
    expect(screen.getByRole('button').getAttribute('title')).toBe('Tudo certo')
    fireEvent.click(screen.getByRole('button'))
    expect(h.pdv.sinc.sincronizar).toHaveBeenCalled()
  })
})

describe('TelaVenda', () => {
  const abrirVenda = (abrirMenu = vi.fn()) => {
    renderComRota(<TelaVenda abrirMenu={abrirMenu} />)
    return abrirMenu
  }

  const adicionarProduto = async (p: ProdutoLocal, quantidade = 1) => {
    const codigo = p.codigo_interno
    const entrada = quantidade === 1 ? codigo : `${String(quantidade).replace('.', ',')}*${codigo}`
    h.pdv.identificar.mockResolvedValueOnce({ produto: p, quantidade, codigoLido: codigo })
    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: entrada } })
    fireEvent.submit(campo.closest('form')!)
    await waitFor(() => expect(document.querySelector(`[data-item="${p.nome}"]`)).toBeTruthy())
  }

  const total = () => pedacos(document.querySelector('[data-total]')!.textContent!)

  it('mostra venda vazia com totais zerados e busca por F2', async () => {
    h.pdv.buscarPorNome.mockResolvedValue([produto()])
    abrirVenda()

    expect(screen.getByText('Passe o código de barras ou digite o código/nome do produto.')).toBeTruthy()
    expect(total()).toBe('R$ 0,00')
    expect((screen.getByRole('button', { name: 'Pagar' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Desconto' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.keyDown(window, { key: 'F2' })
    const dialog = screen.getByRole('dialog', { name: 'Buscar produto' })
    const busca = within(dialog).getByLabelText('Buscar no caixa')
    await within(dialog).findByText('Glifosato 480')

    fireEvent.change(busca, { target: { value: 'glifo' } })
    expect(h.pdv.buscarPorNome).toHaveBeenCalledWith('glifo')
    fireEvent.keyDown(busca, { key: 'Enter' })

    await waitFor(() => expect(document.querySelector('[data-item="Glifosato 480"]')).toBeTruthy())
    expect(screen.queryByRole('dialog', { name: 'Buscar produto' })).toBeNull()
  })

  it('adiciona produto por código com multiplicador e soma os totais', async () => {
    abrirVenda()
    await adicionarProduto(produto(), 2)

    expect(h.pdv.identificar).toHaveBeenCalledWith('P001', 2)
    expect(screen.getByText(/2 L × R\$ 25,90/)).toBeTruthy()
    expect(total()).toBe('R$ 51,80')
  })

  it('recusa produto inativo no cadastro', async () => {
    h.pdv.identificar.mockResolvedValueOnce({ produto: produto({ ativo: false }), quantidade: 1, codigoLido: 'P001' })
    abrirVenda()
    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: 'P001' } })
    fireEvent.submit(campo.closest('form')!)

    expect(await screen.findByText('Glifosato 480 está inativo no cadastro.')).toBeTruthy()
    expect(document.querySelector('[data-item]')).toBeNull()
  })

  it('oferece vender código não cadastrado como Diversos', async () => {
    const diversos = produto({
      id: 'pd',
      codigo_interno: 'DIVERSOS',
      nome: 'Diversos',
      unidade: 'un',
      preco_venda: null,
      controla_estoque: false,
    })
    h.pdv.produtoDiversos.mockResolvedValue(undefined)
    abrirVenda()

    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: '999' } })
    fireEvent.submit(campo.closest('form')!)
    expect(await screen.findByText('Código 999 não cadastrado.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Vender como Diversos' }))
    await waitFor(() =>
      expect(h.toast.erro).toHaveBeenCalledWith('Cadastre um produto com código interno DIVERSOS para vender itens sem cadastro.'),
    )

    h.pdv.produtoDiversos.mockResolvedValue(diversos)
    fireEvent.click(screen.getByRole('button', { name: 'Vender como Diversos' }))
    const dialog = await screen.findByRole('dialog', { name: 'Preço de Diversos' })
    fireEvent.change(within(dialog).getByLabelText('Preço por un (R$)'), { target: { value: '7,5' } })
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Adicionar' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(document.querySelector('[data-item="Diversos"]')).toBeTruthy())
    expect(total()).toBe('R$ 7,50')
  })

  it('busca por nome, mostra vazio e escolhe o primeiro ao pressionar Enter', async () => {
    const primeiro = produto({ id: 'p1', nome: 'Adubo NPK', codigo_interno: 'A001' })
    const segundo = produto({ id: 'p2', nome: 'Adubo foliar', codigo_interno: 'A002', preco_venda: 10 })
    h.pdv.buscarPorNome.mockResolvedValue([primeiro, segundo])
    abrirVenda()

    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: 'adubo' } })
    fireEvent.submit(campo.closest('form')!)
    const dialog = await screen.findByRole('dialog', { name: 'Buscar produto' })
    await within(dialog).findByText('Adubo NPK')

    fireEvent.keyDown(within(dialog).getByLabelText('Buscar no caixa'), { key: 'Enter' })
    await waitFor(() => expect(document.querySelector('[data-item="Adubo NPK"]')).toBeTruthy())
    expect(screen.queryByRole('dialog', { name: 'Buscar produto' })).toBeNull()

    h.pdv.buscarPorNome.mockResolvedValue([])
    fireEvent.click(screen.getByRole('button', { name: 'Buscar produto (F2)' }))
    const vazio = await screen.findByRole('dialog', { name: 'Buscar produto' })
    fireEvent.change(within(vazio).getByLabelText('Buscar no caixa'), { target: { value: 'inexistente' } })
    expect(await within(vazio).findByText('Nenhum produto encontrado.')).toBeTruthy()
  })

  it('pede preço quando o produto está sem preço de venda', async () => {
    const p = produto({ preco_venda: null, unidade: 'kg', pesavel: true })
    h.pdv.identificar.mockResolvedValueOnce({ produto: p, quantidade: 0.5, codigoLido: 'P001' })
    abrirVenda()

    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: '0,5*P001' } })
    fireEvent.submit(campo.closest('form')!)

    const dialog = await screen.findByRole('dialog', { name: 'Preço de Glifosato 480' })
    fireEvent.change(within(dialog).getByLabelText('Preço por kg (R$)'), { target: { value: '20' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(document.querySelector('[data-item="Glifosato 480"]')).toBeTruthy())
    expect(screen.getByText(/0,5 kg × R\$ 20,00/)).toBeTruthy()
    expect(total()).toBe('R$ 10,00')
  })

  it('avisa venda acima do estoque e mantém a venda na política avisar', async () => {
    h.ativa.empresa.config = { venda_sem_estoque: 'avisar' }
    h.pdv.disponivel.mockResolvedValue(1)
    abrirVenda()
    await adicionarProduto(produto(), 2)

    expect(await screen.findByText(/Estoque insuficiente de Glifosato 480: disponível 1 L\./)).toBeTruthy()
    expect(screen.getByText(/A venda continua; confira o estoque depois\./)).toBeTruthy()
    expect(document.querySelector('[data-item]')).toBeTruthy()
  })

  it('bloqueia venda acima do estoque na política bloquear', async () => {
    h.ativa.empresa.config = { venda_sem_estoque: 'bloquear' }
    h.pdv.disponivel.mockResolvedValue(1)
    abrirVenda()
    h.pdv.identificar.mockResolvedValueOnce({ produto: produto(), quantidade: 2, codigoLido: 'P001' })
    const campo = screen.getByLabelText('Código do produto')
    fireEvent.change(campo, { target: { value: '2*P001' } })
    fireEvent.submit(campo.closest('form')!)

    expect(await screen.findByText(/Estoque insuficiente de Glifosato 480: disponível 1 L\./)).toBeTruthy()
    expect(screen.queryByText(/A venda continua/)).toBeNull()
    expect(document.querySelector('[data-item]')).toBeNull()
  })

  it('permite venda acima do estoque na política permitir', async () => {
    h.ativa.empresa.config = { venda_sem_estoque: 'permitir' }
    h.pdv.disponivel.mockResolvedValue(0)
    abrirVenda()
    await adicionarProduto(produto(), 2)

    expect(screen.queryByText(/Estoque insuficiente/)).toBeNull()
    expect(document.querySelector('[data-item]')).toBeTruthy()
  })

  it('ajusta quantidades e remove itens pela lista', async () => {
    const p = produto({ unidade: 'un', controla_estoque: false })
    h.pdv.banco.produtos.get.mockResolvedValue(p)
    abrirVenda()
    await adicionarProduto(p)

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar Glifosato 480' }))
    await waitFor(() => expect(screen.getByText(/2 un × R\$ 25,90/)).toBeTruthy())
    expect(total()).toBe('R$ 51,80')

    fireEvent.click(screen.getByRole('button', { name: 'Diminuir Glifosato 480' }))
    await waitFor(() => expect(screen.getByText(/1 un × R\$ 25,90/)).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Remover Glifosato 480' }))
    await waitFor(() => expect(document.querySelector('[data-item]')).toBeNull())
    expect(total()).toBe('R$ 0,00')
  })

  it('edita quantidade e desconto do item e permite removê-lo', async () => {
    const p = produto({ preco_venda: 10, controla_estoque: false })
    abrirVenda()
    await adicionarProduto(p, 2)

    fireEvent.click(screen.getByText('Glifosato 480').closest('button')!)
    let dialog = screen.getByRole('dialog', { name: 'Glifosato 480' })
    expect((within(dialog).getByLabelText('Quantidade (L)') as HTMLInputElement).value).toBe('2')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Mais um' }))
    expect((within(dialog).getByLabelText('Quantidade (L)') as HTMLInputElement).value).toBe('3')
    fireEvent.change(within(dialog).getByLabelText('Desconto neste item (R$)'), { target: { value: '1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Glifosato 480' })).toBeNull())
    expect(screen.getByText(/3 L × R\$ 10,00 · desconto R\$ 1,00/)).toBeTruthy()
    expect(total()).toBe('R$ 29,00')

    fireEvent.click(screen.getByText('Glifosato 480').closest('button')!)
    dialog = screen.getByRole('dialog', { name: 'Glifosato 480' })
    fireEvent.click(within(dialog).getByRole('button', { name: /Remover/ }))
    await waitFor(() => expect(document.querySelector('[data-item]')).toBeNull())
  })

  it('aplica desconto em reais e em percentual no total', async () => {
    const p = produto({ preco_venda: 10, controla_estoque: false })
    abrirVenda()
    await adicionarProduto(p, 2)

    fireEvent.click(screen.getByRole('button', { name: 'Desconto' }))
    let dialog = screen.getByRole('dialog', { name: 'Desconto na venda' })
    fireEvent.change(within(dialog).getByLabelText('Valor do desconto'), { target: { value: '2' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aplicar R$ 2,00' }))

    await waitFor(() => expect(total()).toBe('R$ 18,00'))
    expect(screen.getByText('− R$ 2,00')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Desconto' }))
    dialog = screen.getByRole('dialog', { name: 'Desconto na venda' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Em %' }))
    fireEvent.change(within(dialog).getByLabelText('Valor do desconto'), { target: { value: '5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aplicar R$ 1,00' }))

    await waitFor(() => expect(total()).toBe('R$ 19,00'))
  })

  it('cancela a venda em andamento', async () => {
    abrirVenda()
    await adicionarProduto(produto())

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    let dialog = screen.getByRole('dialog', { name: 'Cancelar esta venda?' })
    expect(within(dialog).getByText(/Os 1 item\(ns\) serão retirados/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar vendendo' }))
    expect(document.querySelector('[data-item]')).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    dialog = screen.getByRole('dialog', { name: 'Cancelar esta venda?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar venda' }))

    await waitFor(() => expect(document.querySelector('[data-item]')).toBeNull())
    expect(screen.getByText('Passe o código de barras ou digite o código/nome do produto.')).toBeTruthy()
  })

  it('responde aos atalhos F3, F4 e F10', async () => {
    const abrirMenu = abrirVenda()
    fireEvent.keyDown(window, { key: 'F3' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(abrirMenu).not.toHaveBeenCalled()

    await adicionarProduto(produto())
    await waitFor(() => expect((screen.getByRole('button', { name: 'Desconto' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.keyDown(window, { key: 'F3' })
    const desconto = screen.getByRole('dialog', { name: 'Desconto na venda' })
    fireEvent.click(within(desconto).getByRole('button', { name: 'Fechar' }))

    fireEvent.keyDown(window, { key: 'F4' })
    const pagamento = screen.getByRole('dialog', { name: 'Pagamento' })
    fireEvent.click(within(pagamento).getByRole('button', { name: 'Voltar à venda' }))
    expect(screen.queryByRole('dialog', { name: 'Pagamento' })).toBeNull()

    fireEvent.keyDown(window, { key: 'F10' })
    expect(abrirMenu).toHaveBeenCalledTimes(1)
  })

  it('conclui venda em dinheiro com troco, registra e imprime cupom', async () => {
    const p = produto({ preco_venda: 10, controla_estoque: false })
    abrirVenda()
    await adicionarProduto(p, 2)

    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }))
    const dialog = screen.getByRole('dialog', { name: 'Pagamento' })
    expect(within(dialog).getByText('Falta').parentElement!.textContent).toContain('R$ 20,00')
    expect((within(dialog).getByRole('button', { name: /Concluir venda/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Valor recebido (deixe vazio para o valor que falta)'), { target: { value: '50' } })
    fireEvent.keyDown(dialog, { key: 'F5' })
    expect(within(dialog).getByText('Troco').parentElement!.textContent).toContain('R$ 30,00')
    expect((within(dialog).getByRole('button', { name: /Concluir venda/ }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(within(dialog).getByRole('button', { name: /Concluir venda/ }))
    const concluida = await screen.findByRole('dialog', { name: 'Venda concluída' })

    expect(within(concluida).getByText('Venda 02-000123 concluída')).toBeTruthy()
    expect(within(concluida).getByText('Total R$ 20,00')).toBeTruthy()
    expect(pedacos(within(concluida).getByText('R$ 30,00').textContent!)).toBe('R$ 30,00')
    expect(concluida.querySelector('[data-troco]')).toBeTruthy()

    expect(h.pdv.banco.vendas.put).toHaveBeenCalledTimes(1)
    const venda = h.pdv.banco.vendas.put.mock.calls[0][0] as VendaLocal
    expect(venda).toMatchObject({ numero: 123, numero_exibicao: '02-000123', total: 20, status: 'concluida', sincronizada: false })
    expect(venda.dados).toMatchObject({ total: 20, troco: 30, cliente_cpf: null })
    expect((venda.dados.pagamentos as { forma: string; valor: number }[])).toEqual([{ id: expect.any(String), forma: '01', valor: 50 }])
    expect(h.pdv.sinc.enfileirar).toHaveBeenCalledWith('venda', venda.dados)

    const cupom = document.querySelector('[data-cupom]') as HTMLElement
    expect(cupom).toBeTruthy()
    const texto = pedacos(cupom.textContent!)
    expect(texto).toContain('Empresa')
    expect(texto).toContain('Venda 02-000123 · Caixa 2')
    expect(texto).toContain('12/12/2026 15:30 · Ana')
    expect(texto).toContain('Glifosato 480')
    expect(texto).toContain('Dinheiro')
    expect(texto).toContain('Troco')

    fireEvent.keyDown(window, { key: 'F12' })
    await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1))

    fireEvent.click(within(concluida).getByRole('button', { name: 'Nova venda' }))
    expect(screen.queryByRole('dialog', { name: 'Venda concluída' })).toBeNull()
    expect(screen.getByText('Passe o código de barras ou digite o código/nome do produto.')).toBeTruthy()
    expect(total()).toBe('R$ 0,00')
  })

  it('valida CPF na nota e envia o CPF formatado', async () => {
    abrirVenda()
    await adicionarProduto(produto({ preco_venda: 10, controla_estoque: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }))
    const dialog = screen.getByRole('dialog', { name: 'Pagamento' })
    const cpf = within(dialog).getByLabelText('CPF na nota (opcional)')
    const concluir = within(dialog).getByRole('button', { name: /Concluir venda/ }) as HTMLButtonElement

    fireEvent.change(cpf, { target: { value: '123' } })
    expect(within(dialog).getByText('CPF inválido.')).toBeTruthy()
    expect(concluir.disabled).toBe(true)

    fireEvent.change(cpf, { target: { value: '52998224725' } })
    expect(within(dialog).queryByText('CPF inválido.')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /Dinheiro/ }))
    await waitFor(() => expect(concluir.disabled).toBe(false))

    fireEvent.click(concluir)
    await screen.findByRole('dialog', { name: 'Venda concluída' })
    const venda = h.pdv.banco.vendas.put.mock.calls[0][0] as VendaLocal
    expect((venda.dados as { cliente_cpf: string | null }).cliente_cpf).toBe('529.982.247-25')
  })

  it('impede cartão dar troco e permite remover o pagamento', async () => {
    abrirVenda()
    await adicionarProduto(produto({ preco_venda: 10, controla_estoque: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }))
    const dialog = screen.getByRole('dialog', { name: 'Pagamento' })
    const concluir = within(dialog).getByRole('button', { name: /Concluir venda/ }) as HTMLButtonElement

    fireEvent.change(within(dialog).getByLabelText('Valor recebido (deixe vazio para o valor que falta)'), { target: { value: '30' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /Crédito/ }))

    expect(
      await within(dialog).findByText('Só o dinheiro pode dar troco: o valor em cartão/Pix passou do total.'),
    ).toBeTruthy()
    expect(concluir.disabled).toBe(true)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover pagamento' }))
    await waitFor(() => expect(within(dialog).queryByText(/Só o dinheiro pode dar troco/)).toBeNull())
    expect(concluir.disabled).toBe(true)
  })

  it('mostra o botão de atualização apenas com a venda vazia', async () => {
    h.atualizacao.disponivel = true
    abrirVenda()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar o aplicativo' }))
    expect(h.atualizacao.atualizar).toHaveBeenCalledTimes(1)

    await adicionarProduto(produto())
    expect(screen.queryByRole('button', { name: 'Atualizar o aplicativo' })).toBeNull()
  })

  it('lê o código pela câmera e adiciona o produto', async () => {
    h.pdv.identificar.mockResolvedValueOnce({ produto: produto(), quantidade: 1, codigoLido: '789' })
    abrirVenda()

    fireEvent.click(screen.getByRole('button', { name: 'Ler com a câmera' }))
    expect(screen.getByRole('dialog', { name: 'Leitor de teste' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Simular leitura' }))

    await waitFor(() => expect(document.querySelector('[data-item="Glifosato 480"]')).toBeTruthy())
    expect(h.pdv.identificar).toHaveBeenCalledWith('789', 1)
  })
})
