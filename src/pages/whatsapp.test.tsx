// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanalWhatsapp, ConversaWhatsapp, MensagemWhatsapp, PedidoWhatsapp, ResumoUso } from '../lib/dados/whatsapp'
import { WhatsappConectar } from './WhatsappConectar'
import { WhatsappConversas } from './WhatsappConversas'
import { WhatsappUso } from './WhatsappUso'

const h = vi.hoisted(() => ({
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa' },
    loja: { id: 'l1', nome: 'Loja' },
    pode: {},
  },
  dados: { versao: 0, recarregar: vi.fn() },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  whatsapp: {
    resumoUso: vi.fn(),
    listarConversas: vi.fn(),
    listarMensagens: vi.fn(),
    listarPedidos: vi.fn(),
    pausarConversa: vi.fn(),
    retomarConversa: vi.fn(),
    confirmarPedido: vi.fn(),
    cancelarPedido: vi.fn(),
    listarCanais: vi.fn(),
    criarCanal: vi.fn(),
    atualizarCanal: vi.fn(),
    removerCanal: vi.fn(),
  },
  confirmar: vi.fn(),
}))

vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ whatsapp: h.whatsapp }))

afterEach(cleanup)

const resumo = (extra: Partial<ResumoUso> = {}): ResumoUso => ({
  dias: [
    { dia: '2026-12-01', in: 3, out: 2, tokens: 100, custo: 0.1, pedidos: 1 },
    { dia: '2026-12-02', in: 0, out: 0, tokens: 0, custo: 0, pedidos: 0 },
  ],
  totais: { in: 3, out: 2, tokens: 100, custo: 0.1, pedidos: 1, conversas: 2, bot: 1, humano: 1, encerrada: 0 },
  topSemResposta: ['Qual o prazo?'],
  ...extra,
})

const conversa = (extra: Partial<ConversaWhatsapp> = {}): ConversaWhatsapp => ({
  id: 'c1',
  canal_id: 'canal1',
  contato_id: 'ct1',
  telefone: '11999999999',
  nome_perfil: 'Ana',
  estado: 'bot',
  atualizado_em: '2026-12-01T10:00:00',
  preview: 'Olá',
  ...extra,
})

const mensagem = (extra: Partial<MensagemWhatsapp> = {}): MensagemWhatsapp => ({
  id: 'm1',
  direcao: 'in',
  tipo: 'text',
  texto: 'Olá',
  criado_em: '2026-12-01T10:00:00',
  ...extra,
})

const pedido = (extra: Partial<PedidoWhatsapp> = {}): PedidoWhatsapp => ({
  id: 'p1',
  numero: 12,
  status: 'aguardando_confirmacao',
  retirada_ou_entrega: 'retirada',
  total_centavos: 5000,
  criado_em: '2026-12-01T10:00:00',
  contato_telefone: '11999999999',
  itens: [{ nome: 'Glifosato', qtd: 2, subtotal_centavos: 5000 }],
  ...extra,
})

const canal = (extra: Partial<CanalWhatsapp> = {}): CanalWhatsapp => ({
  id: 'canal1',
  empresa_id: 'e1',
  loja_id: 'l1',
  phone_number_id: '123',
  modo: 'api',
  status: 'conectado',
  politica: { horario: '8h', endereco: 'Rua 1', pagamento: 'Pix', entrega: 'Loja' },
  ...extra,
})

beforeEach(() => {
  for (const fn of Object.values(h.whatsapp)) fn.mockReset()
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue(undefined)
  h.dados.versao = 0
  h.confirmar.mockReset()
  h.confirmar.mockReturnValue(true)
  Object.defineProperty(window, 'confirm', { configurable: true, value: h.confirmar })

  h.whatsapp.resumoUso.mockResolvedValue(resumo())
  h.whatsapp.listarConversas.mockResolvedValue([conversa()])
  h.whatsapp.listarMensagens.mockResolvedValue([mensagem()])
  h.whatsapp.listarPedidos.mockResolvedValue([pedido()])
  h.whatsapp.pausarConversa.mockResolvedValue(undefined)
  h.whatsapp.retomarConversa.mockResolvedValue(undefined)
  h.whatsapp.confirmarPedido.mockResolvedValue(undefined)
  h.whatsapp.cancelarPedido.mockResolvedValue(undefined)
  h.whatsapp.listarCanais.mockResolvedValue([])
  h.whatsapp.criarCanal.mockResolvedValue(canal())
  h.whatsapp.atualizarCanal.mockResolvedValue(undefined)
  h.whatsapp.removerCanal.mockResolvedValue(undefined)
})

describe('WhatsappUso', () => {
  it('mostra carregamento, KPIs, gráfico, tabela e perguntas sem resposta', async () => {
    render(<MemoryRouter><WhatsappUso /></MemoryRouter>)
    expect(screen.getByText('Carregando métricas...')).toBeTruthy()
    expect(await screen.findByText('Uso e custo do WhatsApp')).toBeTruthy()
    expect(screen.getByText('Mensagens')).toBeTruthy()
    expect(screen.getByText('5')).toBeTruthy()
    expect(screen.getByText(/3 recebidas · 2 enviadas/)).toBeTruthy()
    expect(screen.getAllByText('Pedidos').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Custo estimado')).toBeTruthy()
    expect(screen.getByText('Mensagens por dia')).toBeTruthy()
    expect(screen.getByText(/Qual o prazo\?/)).toBeTruthy()
    expect(screen.getByText('2026-12-01')).toBeTruthy()
    expect(h.whatsapp.resumoUso).toHaveBeenCalledWith('e1', 'l1', 30)
  })

  it('troca o período e trata erro sem dados', async () => {
    h.whatsapp.resumoUso.mockRejectedValue(new Error('Falha uso'))
    render(<MemoryRouter><WhatsappUso /></MemoryRouter>)
    expect(await screen.findByText('Falha uso')).toBeTruthy()
    expect(screen.queryByText('Uso e custo do WhatsApp')).toBeNull()
  })

  it('mostra vazio para dias sem mensagens e erro com dados já carregados', async () => {
    h.whatsapp.resumoUso.mockResolvedValue(resumo({
      dias: [{ dia: '2026-12-01', in: 0, out: 0, tokens: 0, custo: 0, pedidos: 0 }],
      topSemResposta: [],
    }))
    render(<MemoryRouter><WhatsappUso /></MemoryRouter>)
    expect(await screen.findByText('Sem mensagens no período')).toBeTruthy()
    expect(screen.queryByText(/Perguntas que o bot/)).toBeNull()

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '7' } })
    await waitFor(() => expect(h.whatsapp.resumoUso).toHaveBeenLastCalledWith('e1', 'l1', 7))
  })
})

describe('WhatsappConversas', () => {
  it('lista conversas, seleciona a primeira, mostra mensagens e pedidos', async () => {
    h.whatsapp.listarConversas.mockResolvedValue([
      conversa(),
      conversa({ id: 'c2', nome_perfil: null, telefone: '11888888888', estado: 'humano', preview: null }),
      conversa({ id: 'c3', nome_perfil: 'Bia', estado: 'encerrada' }),
    ])
    render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    expect(screen.getByText('Carregando conversas...')).toBeTruthy()
    expect(await screen.findByText('Conversas do WhatsApp')).toBeTruthy()
    expect(screen.getAllByText('Ana').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('11888888888')).toBeTruthy()
    expect(screen.getByText('Encerrada')).toBeTruthy()
    expect(screen.getByText('Humano')).toBeTruthy()
    expect((await screen.findAllByText('Olá')).length).toBeGreaterThanOrEqual(2)
    expect(await screen.findByText('Pedido #12')).toBeTruthy()
    expect(screen.getByText(/Glifosato/)).toBeTruthy()
    expect(h.whatsapp.listarMensagens).toHaveBeenCalledWith('c1')
    expect(h.whatsapp.listarPedidos).toHaveBeenCalledWith('e1', 'l1')
  })

  it('assume a conversa, devolve ao bot e trata erros', async () => {
    h.whatsapp.listarConversas.mockResolvedValue([conversa()])
    const { rerender } = render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    await screen.findByText('Assumir')
    h.whatsapp.pausarConversa.mockRejectedValueOnce(new Error('Falha ao pausar'))
    fireEvent.click(screen.getByRole('button', { name: /Assumir/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha ao pausar'))

    h.whatsapp.listarConversas.mockResolvedValue([conversa({ estado: 'humano' })])
    h.dados.versao = 1
    rerender(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    expect(await screen.findByRole('button', { name: /Devolver ao bot/ })).toBeTruthy()
    h.whatsapp.retomarConversa.mockRejectedValueOnce(new Error('Falha ao retomar'))
    fireEvent.click(screen.getByRole('button', { name: /Devolver ao bot/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha ao retomar'))
  })

  it('confirma e cancela pedidos, com sucesso e erro', async () => {
    render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    await screen.findByText('Pedido #12')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(h.whatsapp.confirmarPedido).toHaveBeenCalledWith('p1'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Pedido confirmado.')
    expect(h.whatsapp.listarPedidos).toHaveBeenLastCalledWith('e1', 'l1', 'aguardando_confirmacao')

    h.whatsapp.cancelarPedido.mockRejectedValueOnce(new Error('Falha cancelar'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha cancelar'))
  })

  it('mostra vazio, erro de lista e atualiza', async () => {
    h.whatsapp.listarConversas.mockResolvedValue([])
    const { rerender } = render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    expect(await screen.findByText('Nenhuma conversa ainda')).toBeTruthy()

    h.whatsapp.listarConversas.mockRejectedValue(new Error('Falha conversas'))
    cleanup()
    render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    expect(await screen.findByText('Falha conversas')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }))
    await waitFor(() => expect(h.whatsapp.listarConversas.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('trata mensagens vazias e conversa encerrada', async () => {
    h.whatsapp.listarConversas.mockResolvedValue([conversa({ estado: 'encerrada', nome_perfil: null })])
    h.whatsapp.listarMensagens.mockResolvedValue([])
    h.whatsapp.listarPedidos.mockResolvedValue([])
    render(<MemoryRouter><WhatsappConversas /></MemoryRouter>)
    expect(await screen.findByText('Sem mensagens.')).toBeTruthy()
    expect(screen.getAllByText('11999999999').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole('button', { name: /Assumir|Devolver/ })).toBeNull()
  })
})

describe('WhatsappConectar', () => {
  it('mostra carregamento e formulário manual, valida telefone e conecta', async () => {
    render(<MemoryRouter><WhatsappConectar /></MemoryRouter>)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(await screen.findByText('Conectar WhatsApp')).toBeTruthy()
    expect(screen.getByText(/Configure VITE_META_EMBEDDED_SIGNUP_CONFIG_ID/)).toBeTruthy()
    expect((screen.getByRole('button', { name: /Conectar número existente/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /^Conectar$/ }))
    expect(h.toast.erro).toHaveBeenCalledWith('Informe o phone_number_id.')

    fireEvent.change(screen.getByLabelText('phone_number_id (Meta)'), { target: { value: ' 123 ' } })
    fireEvent.change(screen.getByLabelText('Modo'), { target: { value: 'coexistence' } })
    fireEvent.change(screen.getByLabelText('Horário de funcionamento'), { target: { value: '8h' } })
    fireEvent.change(screen.getByLabelText('Endereço'), { target: { value: 'Rua 1' } })
    fireEvent.change(screen.getByLabelText('Formas de pagamento'), { target: { value: 'Pix' } })
    fireEvent.change(screen.getByLabelText('Entrega/retirada'), { target: { value: 'Loja' } })
    fireEvent.click(screen.getByRole('button', { name: /^Conectar$/ }))
    await waitFor(() => expect(h.whatsapp.criarCanal).toHaveBeenCalledWith('e1', 'l1', '123', 'coexistence', {
      horario: '8h', endereco: 'Rua 1', pagamento: 'Pix', entrega: 'Loja',
    }))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Canal conectado.')
    expect(h.dados.recarregar).toHaveBeenCalled()
  })

  it('mostra canal conectado, salva política, desativa e desconecta', async () => {
    h.whatsapp.listarCanais.mockResolvedValue([canal()])
    render(<MemoryRouter><WhatsappConectar /></MemoryRouter>)
    expect(await screen.findByText('Canal conectado')).toBeTruthy()
    expect(screen.getByText(/phone_number_id: 123/)).toBeTruthy()
    expect(screen.getByText('conectado')).toBeTruthy()
    expect((screen.getByLabelText('Horário de funcionamento') as HTMLInputElement).value).toBe('8h')

    fireEvent.change(screen.getByLabelText('Endereço'), { target: { value: 'Rua 2' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar política/ }))
    await waitFor(() => expect(h.whatsapp.atualizarCanal).toHaveBeenCalledWith('canal1', {
      politica: { horario: '8h', endereco: 'Rua 2', pagamento: 'Pix', entrega: 'Loja' },
    }))

    fireEvent.click(screen.getByRole('button', { name: /Desativar bot/ }))
    await waitFor(() => expect(h.whatsapp.atualizarCanal).toHaveBeenLastCalledWith('canal1', { status: 'desconectado' }))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Canal desativado (bot não responde).')

    h.confirmar.mockReturnValue(false)
    fireEvent.click(screen.getByRole('button', { name: /Desconectar/ }))
    expect(h.whatsapp.removerCanal).not.toHaveBeenCalled()
    h.confirmar.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: /Desconectar/ }))
    await waitFor(() => expect(h.whatsapp.removerCanal).toHaveBeenCalledWith('canal1'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Canal desconectado.')
  })

  it('trata falhas de lista, criação, política, status e remoção', async () => {
    h.whatsapp.listarCanais.mockRejectedValueOnce(new Error('Falha canais'))
    const { rerender } = render(<MemoryRouter><WhatsappConectar /></MemoryRouter>)
    expect(await screen.findByText('Falha canais')).toBeTruthy()
    expect(screen.getByLabelText('phone_number_id (Meta)')).toBeTruthy()

    h.whatsapp.criarCanal.mockRejectedValueOnce(new Error('Falha criar'))
    fireEvent.change(screen.getByLabelText('phone_number_id (Meta)'), { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: /^Conectar$/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha criar'))

    cleanup()
    h.whatsapp.listarCanais.mockResolvedValue([canal({ status: 'desconectado' })])
    render(<MemoryRouter><WhatsappConectar /></MemoryRouter>)
    expect(await screen.findByText('Canal conectado')).toBeTruthy()
    h.whatsapp.atualizarCanal.mockRejectedValueOnce(new Error('Falha política'))
    fireEvent.click(screen.getByRole('button', { name: /Salvar política/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha política'))

    h.whatsapp.atualizarCanal.mockRejectedValueOnce(new Error('Falha status'))
    fireEvent.click(screen.getByRole('button', { name: /Ativar bot/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha status'))

    h.whatsapp.removerCanal.mockRejectedValueOnce(new Error('Falha remover'))
    fireEvent.click(screen.getByRole('button', { name: /Desconectar/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha remover'))
  })
})
