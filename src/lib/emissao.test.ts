import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelarNFCeDaVenda, emitirUmaVenda, emitirVendasPendentes } from './emissao'
import type { VendaPendenteNFCe } from './dados/vendas'
import type { EmissorNFCe } from './nfce'

const mocks = vi.hoisted(() => ({
  numeroVenda: vi.fn(),
  listarCaixas: vi.fn(),
  listarVendasPendentes: vi.fn(),
  itensFiscaisDaVenda: vi.fn(),
  buscarVendaParaCancelamento: vi.fn(),
  criarEmissorNFCe: vi.fn(),
  emitirVenda: vi.fn(),
  montarDadosNFCe: vi.fn(),
}))

vi.mock('../pdv/venda', () => ({ numeroVenda: mocks.numeroVenda }))
vi.mock('./dados/vendas', () => ({
  listarCaixas: mocks.listarCaixas,
  listarVendasPendentes: mocks.listarVendasPendentes,
  itensFiscaisDaVenda: mocks.itensFiscaisDaVenda,
  buscarVendaParaCancelamento: mocks.buscarVendaParaCancelamento,
}))
vi.mock('./nfce', () => ({
  criarEmissorNFCe: mocks.criarEmissorNFCe,
  emitirVenda: mocks.emitirVenda,
  montarDadosNFCe: mocks.montarDadosNFCe,
}))

const venda: VendaPendenteNFCe = {
  id: 'venda-1',
  caixa_id: 'caixa-1',
  numero: 7,
  total: 25.5,
  ocorrido_em: '2026-12-11T12:00:00.000Z',
  cliente_cpf: null,
}

describe('emissão e cancelamento da NFC-e (sem gravação fiscal no cliente — A-3)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.numeroVenda.mockReturnValue('02-000007')
    mocks.itensFiscaisDaVenda.mockResolvedValue([])
    mocks.montarDadosNFCe.mockImplementation((dados: unknown) => dados)
    mocks.criarEmissorNFCe.mockReturnValue({ configurado: false })
  })

  it('devolve o resultado da emissão sem gravar chave/QR no banco pelo cliente', async () => {
    const produto = { codigo_interno: 'P1', nome: 'Produto 1' }
    mocks.itensFiscaisDaVenda.mockResolvedValue([
      { produto, quantidade: 2, valor: 10 },
      { produto: null, quantidade: 1, valor: 5.5 },
    ])
    const emissor = { configurado: true } as unknown as EmissorNFCe
    const resultado = { vendaId: venda.id, status: 'emitida', chave: 'chave-1', qrcode: 'qr-1' }
    mocks.emitirVenda.mockResolvedValue(resultado)

    await expect(emitirUmaVenda(venda, 2, emissor)).resolves.toEqual(resultado)

    expect(mocks.montarDadosNFCe).toHaveBeenCalledWith({
      vendaId: venda.id,
      numero: '02-000007',
      caixaNumero: 2,
      total: venda.total,
      emitidaEm: venda.ocorrido_em,
      cpf: null,
      itens: [{ produto, quantidade: 2, valor: 10 }],
    })
    // A-3: não existe mais chamada de gravação fiscal no cliente (mocks não têm salvarNFCe).
    expect(mocks).not.toHaveProperty('salvarNFCe')
  })

  it('devolve erro e nao_configurado sem intermediar gravação no banco', async () => {
    mocks.emitirVenda.mockResolvedValueOnce({ vendaId: venda.id, status: 'erro', mensagem: 'Falha do emissor' })
    mocks.emitirVenda.mockResolvedValueOnce({ vendaId: venda.id, status: 'nao_configurado' })
    const emissor = { configurado: false } as unknown as EmissorNFCe

    await expect(emitirUmaVenda(venda, 1, emissor)).resolves.toEqual({
      vendaId: venda.id,
      status: 'erro',
      mensagem: 'Falha do emissor',
    })
    await expect(emitirUmaVenda(venda, 1, emissor)).resolves.toEqual({
      vendaId: venda.id,
      status: 'nao_configurado',
    })
  })

  it('processa a fila na ordem recebida e usa 1 como número do caixa desconhecido', async () => {
    const segundaVenda = { ...venda, id: 'venda-2', caixa_id: 'caixa-desconhecido' }
    mocks.listarVendasPendentes.mockResolvedValue([venda, segundaVenda])
    mocks.listarCaixas.mockResolvedValue([{ id: 'caixa-1', numero: 4 }])
    mocks.emitirVenda.mockImplementation(async (_emissor: unknown, dados: { vendaId: string }) => ({
      vendaId: dados.vendaId,
      status: 'nao_configurado',
    }))

    const resultados = await emitirVendasPendentes('empresa-1', 'loja-1')

    expect(mocks.listarVendasPendentes).toHaveBeenCalledWith('empresa-1', 'loja-1')
    expect(mocks.criarEmissorNFCe).toHaveBeenCalledOnce()
    expect(mocks.numeroVenda).toHaveBeenNthCalledWith(1, 4, venda.numero)
    expect(mocks.numeroVenda).toHaveBeenNthCalledWith(2, 1, segundaVenda.numero)
    expect(resultados.map(resultado => resultado.vendaId)).toEqual(['venda-1', 'venda-2'])
  })

  it('não tenta cancelar notas ausentes, pendentes ou sem chave', async () => {
    const cancelar = vi.fn()
    const emissor = { cancelar } as unknown as EmissorNFCe
    mocks.buscarVendaParaCancelamento
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ nfce_status: 'pendente', nfce_chave: 'chave-1' })
      .mockResolvedValueOnce({ nfce_status: 'emitida', nfce_chave: null })

    await cancelarNFCeDaVenda('venda-1', 'motivo', emissor)
    await cancelarNFCeDaVenda('venda-1', 'motivo', emissor)
    await cancelarNFCeDaVenda('venda-1', 'motivo', emissor)

    expect(cancelar).not.toHaveBeenCalled()
  })

  it('solicita o cancelamento ao emissor sem gravar estado fiscal pelo cliente', async () => {
    const cancelar = vi.fn().mockResolvedValue({ status: 'cancelada' })
    const emissor = {
      configurado: true,
      emitir: vi.fn(),
      cancelar,
    } as unknown as EmissorNFCe
    mocks.buscarVendaParaCancelamento
      .mockResolvedValueOnce({ nfce_status: 'emitida', nfce_chave: 'chave-1' })
      .mockResolvedValueOnce({ nfce_status: 'emitida', nfce_chave: 'chave-2' })
    cancelar
      .mockResolvedValueOnce({ status: 'erro', mensagem: 'Não cancelada' })
      .mockResolvedValueOnce({ status: 'cancelada' })

    await cancelarNFCeDaVenda('venda-1', 'motivo', emissor)
    await cancelarNFCeDaVenda('venda-2', 'motivo', emissor)

    expect(cancelar).toHaveBeenNthCalledWith(1, 'chave-1', 'motivo')
    expect(cancelar).toHaveBeenNthCalledWith(2, 'chave-2', 'motivo')
  })
})
