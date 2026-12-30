// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinhaConferencia } from '../lib/dados/fiscal'
import { diasAte } from '../lib/fiscal'
import { formatarData, hojeISO, somarDias } from '../lib/formato'
import { Fiscal } from './Fiscal'

type LojaTeste = {
  id: string
  nome: string
  crt: 1 | 2 | 3 | 4 | null
  modo_conferencia?: boolean
  politica_emissao?: 'assistida' | 'automatica'
  politica_vigencia?: string
  regime_confirmado_em?: string | null
}

const h = vi.hoisted(() => ({
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa Teste' },
    loja: {
      id: 'l1',
      nome: 'Loja Centro',
      crt: 1,
      modo_conferencia: true,
      politica_emissao: 'assistida',
    } as LojaTeste,
    pode: { gerenciarEmpresa: true, decidirFiscal: true } as Record<string, boolean>,
  },
  dados: { versao: 0, recarregar: vi.fn() },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  fiscal: {
    listarConferencia: vi.fn(),
    pendentesAnteriores: vi.fn(),
    decidirNFCe: vi.fn(),
    fecharDiaFiscal: vi.fn(),
  },
}))

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ fiscal: h.fiscal }))

if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => Number(setTimeout(() => cb(Date.now()), 0))
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
}

// A suíte roda junto de outras ondas; dá folga para os fluxos assíncronos.
vi.setConfig({ testTimeout: 20000 })

afterEach(cleanup)

type Adiada<T> = {
  promise: Promise<T>
  resolver: (valor: T) => void
}

function adiada<T>(): Adiada<T> {
  let resolver!: (valor: T) => void
  const promise = new Promise<T>(resolve => {
    resolver = resolve
  })
  return { promise, resolver }
}

const linha = (extra: Partial<LinhaConferencia> = {}): LinhaConferencia => ({
  venda_id: 'v1',
  numero: 1,
  caixa_numero: 1,
  caixa_nome: 'Caixa 1',
  ocorrido_em: `${hojeISO()}T10:30:00`,
  operador_nome: 'Ana',
  total: 100,
  cliente_cpf: null,
  nfce_status: 'pendente',
  nfce_decisao: null,
  nfce_motivo: null,
  nfce_decidido_em: null,
  crt: 1,
  itens: 2,
  itens_sem_produto: 0,
  itens_sem_ncm: 0,
  produtos_sem_ncm: [],
  ...extra,
})

const renderFiscal = () =>
  render(
    <MemoryRouter initialEntries={['/fiscal']}>
      <Routes>
        <Route path="*" element={<Fiscal />} />
      </Routes>
    </MemoryRouter>,
  )

const cartaoKpi = (titulo: string) => {
  const cartao = screen.getByText(titulo).closest('.cartao')
  expect(cartao).toBeTruthy()
  return cartao as HTMLElement
}

const valorKpi = (titulo: string) => cartaoKpi(titulo).querySelector('span.text-2xl, span.text-xl')?.textContent?.trim()

const linhaDaVenda = (numero: string) => {
  const item = screen.getByText(`Venda ${numero}`).closest('li')
  expect(item).toBeTruthy()
  return item as HTMLElement
}

const esperarVazio = () => screen.findByText('Nenhuma venda concluída neste dia')

beforeEach(() => {
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa Teste' }
  h.ativa.loja = {
    id: 'l1',
    nome: 'Loja Centro',
    crt: 1,
    modo_conferencia: true,
    politica_emissao: 'assistida',
  }
  h.ativa.pode = { gerenciarEmpresa: true, decidirFiscal: true }

  h.dados.versao = 0
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue(null)

  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()

  for (const fn of Object.values(h.fiscal)) fn.mockReset()
  h.fiscal.listarConferencia.mockResolvedValue([])
  h.fiscal.pendentesAnteriores.mockResolvedValue({ quantidade: 0, primeira: null })
  h.fiscal.decidirNFCe.mockResolvedValue(undefined)
  h.fiscal.fecharDiaFiscal.mockResolvedValue(0)
})

describe('Fiscal — carga e conferência', () => {
  it('mostra carregando e consulta a conferência e as pendências anteriores', () => {
    h.fiscal.listarConferencia.mockReturnValue(new Promise(() => {}))
    h.fiscal.pendentesAnteriores.mockReturnValue(new Promise(() => {}))

    renderFiscal()

    expect(screen.getByRole('heading', { name: 'Conferência fiscal' })).toBeTruthy()
    expect(screen.getByText('Conferindo as vendas do dia...')).toBeTruthy()
    expect(h.fiscal.listarConferencia).toHaveBeenCalledWith('e1', 'l1', hojeISO())
    expect(h.fiscal.pendentesAnteriores).toHaveBeenCalledWith('e1', 'l1')
  })

  it('mostra o erro de carga e mantém a tela vazia', async () => {
    h.fiscal.listarConferencia.mockRejectedValue(new Error('Sem conexão com o servidor'))
    h.fiscal.pendentesAnteriores.mockRejectedValue(new Error('Falha nas anteriores'))

    renderFiscal()

    expect(await screen.findByText('Sem conexão com o servidor')).toBeTruthy()
    expect(screen.queryByText('Conferindo as vendas do dia...')).toBeNull()
    await esperarVazio()
    expect(valorKpi('Vendas do dia')).toBe('0')
    expect(valorKpi('Prontas para decidir')).toBe('0')
    expect(within(cartaoKpi('Notas emitidas')).getByText('0 sem nota')).toBeTruthy()
  })

  it('lista vendas pronta, pendente e bloqueada com detalhes, KPIs e ações', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({
        venda_id: 'v1',
        numero: 1,
        total: 100,
        itens: 2,
        cliente_cpf: '123.456.789-00',
        ocorrido_em: `${hojeISO()}T10:30:00`,
      }),
      linha({
        venda_id: 'v2',
        numero: 2,
        caixa_numero: 2,
        caixa_nome: 'Caixa 2',
        operador_nome: null,
        total: 50,
        itens: 1,
        itens_sem_ncm: 1,
        produtos_sem_ncm: ['Fertilizante'],
        ocorrido_em: `${hojeISO()}T11:00:00`,
      }),
      linha({
        venda_id: 'v3',
        numero: 3,
        operador_nome: 'Bia',
        total: 0,
        itens: 0,
        ocorrido_em: `${hojeISO()}T12:00:00`,
      }),
    ])

    renderFiscal()

    expect(await screen.findByText('Venda 01-000003')).toBeTruthy()

    const pronta = linhaDaVenda('01-000001')
    expect(within(pronta).getByText('Pronta')).toBeTruthy()
    expect(pronta.textContent).toMatch(/10:30 · Caixa 1 · Ana/)
    expect(pronta.textContent).toMatch(/2 itens · R\$\s*100,00 · CPF 123\.456\.789-00/)

    const pendente = linhaDaVenda('02-000002')
    expect(within(pendente).getByText('Precisa de ajuste')).toBeTruthy()
    expect(within(pendente).getByText('1 produto está sem código fiscal (NCM): Fertilizante')).toBeTruthy()
    expect(pendente.textContent).toMatch(/11:00 · Caixa 2/)
    expect(pendente.textContent).not.toMatch(/· Ana/)

    const bloqueada = linhaDaVenda('01-000003')
    expect(within(bloqueada).getByText('Bloqueada')).toBeTruthy()
    expect(within(bloqueada).getByText('A venda não tem itens para entrar na nota.')).toBeTruthy()
    expect(within(bloqueada).getByText('A venda está com total zerado.')).toBeTruthy()
    expect(bloqueada.textContent).toMatch(/0 itens · R\$\s*0,00/)

    expect(screen.getByText('1 prontas')).toBeTruthy()
    expect(screen.getByText('1 com ajuste')).toBeTruthy()
    expect(screen.getByText('1 bloqueadas')).toBeTruthy()
    expect(
      within(screen.getByRole('region', { name: 'Conferência de hoje' })).getByText('0 sem nota'),
    ).toBeTruthy()

    expect(valorKpi('Vendas do dia')).toBe('3')
    expect(within(cartaoKpi('Vendas do dia')).getByText('R$ 150,00')).toBeTruthy()
    expect(valorKpi('Prontas para decidir')).toBe('1')
    expect(valorKpi('Precisam de ajuste')).toBe('2')
    expect(valorKpi('Notas emitidas')).toBe('0')

    const botoesEmitir = screen.getAllByRole('button', { name: /^Emitir$/ }) as HTMLButtonElement[]
    expect(botoesEmitir).toHaveLength(3)
    expect(botoesEmitir.map(b => b.disabled)).toEqual([false, true, true])
    expect(botoesEmitir[1].title).toBe('Corrija as pendências antes de emitir')
    expect(screen.getAllByRole('button', { name: 'Sem nota' })).toHaveLength(3)

    expect(screen.getByRole('button', { name: /Emitir as 1 prontas/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Fechar o dia$/ })).toBeTruthy()

    // A seção de 2027 usa o regime padrão (assistido, ainda a confirmar).
    expect(screen.getByText('A loja decide')).toBeTruthy()
    expect(screen.getByText('Você escolhe venda por venda')).toBeTruthy()
    expect(screen.getByText('A confirmar com o contador')).toBeTruthy()
  })

  it('mostra as decisões já tomadas sem oferecer novas ações', async () => {
    const base = {
      ocorrido_em: `${hojeISO()}T09:00:00`,
      total: 10,
      itens: 1,
    }
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ ...base, venda_id: 'v1', numero: 1, nfce_status: 'emitida', nfce_decisao: 'emitir' }),
      linha({ ...base, venda_id: 'v2', numero: 2, nfce_status: 'cancelada', nfce_decisao: 'emitir' }),
      linha({
        ...base,
        venda_id: 'v3',
        numero: 3,
        nfce_status: 'pendente',
        nfce_decisao: 'sem_nota',
        nfce_motivo: 'Venda encerrada sem nota',
        nfce_decidido_em: `${hojeISO()}T12:05:00`,
      }),
      linha({ ...base, venda_id: 'v4', numero: 4, nfce_status: 'pendente', nfce_decisao: 'emitir' }),
      linha({ ...base, venda_id: 'v5', numero: 5, nfce_status: 'erro', nfce_decisao: 'emitir' }),
    ])

    renderFiscal()

    expect(await screen.findByText('Venda 01-000001')).toBeTruthy()
    expect(screen.getByText('Nota emitida')).toBeTruthy()
    expect(screen.getByText('Nota cancelada')).toBeTruthy()
    expect(screen.getByText('Sem nota')).toBeTruthy()
    expect(screen.getByText('Na fila para emitir')).toBeTruthy()
    expect(screen.getByText('Na fila (falhou)')).toBeTruthy()
    expect(screen.getByText('Motivo: Venda encerrada sem nota · 12:05')).toBeTruthy()

    expect(screen.queryByRole('button', { name: /^Emitir$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sem nota' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Emitir as/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Fechar o dia$/ })).toBeNull()

    expect(valorKpi('Vendas do dia')).toBe('5')
    expect(valorKpi('Notas emitidas')).toBe('1')
    expect(within(cartaoKpi('Notas emitidas')).getByText('1 sem nota')).toBeTruthy()
    expect(screen.getByText('5 prontas')).toBeTruthy()
  })

  it('troca o dia, desabilita decisões em dia passado e volta para hoje', async () => {
    const hoje = hojeISO()
    const ontem = somarDias(hoje, -1)
    h.fiscal.listarConferencia.mockImplementation(async (_empresa: string, _loja: string, dia: string) =>
      dia === ontem
        ? [linha({ venda_id: 'v2', numero: 2, ocorrido_em: `${ontem}T09:15:00` })]
        : [linha({ venda_id: 'v1', numero: 1 })],
    )

    renderFiscal()
    expect(await screen.findByText('Venda 01-000001')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Conferência de hoje' })).toBeTruthy()

    const campoDia = screen.getByLabelText('Dia da conferência') as HTMLInputElement
    expect(campoDia.value).toBe(hoje)
    expect(campoDia.max).toBe(hoje)

    fireEvent.change(campoDia, { target: { value: ontem } })

    expect(
      await screen.findByRole('heading', { name: `Conferência de ${formatarData(ontem)}` }),
    ).toBeTruthy()
    expect(h.fiscal.listarConferencia).toHaveBeenLastCalledWith('e1', 'l1', ontem)
    expect(
      screen.getByText(/Este dia já passou: as vendas sem decisão continuam pendentes, não podem mais ser emitidas/),
    ).toBeTruthy()

    const venda = linhaDaVenda('01-000002')
    expect(venda.textContent).toMatch(new RegExp(`${formatarData(ontem)} · Caixa 1 · Ana`))
    expect(
      within(venda).getByText('Ficou sem decisão no dia: pendência em aberto, não foi marcada como sem nota.'),
    ).toBeTruthy()
    expect(within(venda).queryByRole('button', { name: /^Emitir$/ })).toBeNull()
    expect(within(venda).queryByRole('button', { name: 'Sem nota' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Emitir as/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Fechar o dia$/ })).toBeNull()

    fireEvent.change(campoDia, { target: { value: '' } })

    await waitFor(() => expect(h.fiscal.listarConferencia).toHaveBeenLastCalledWith('e1', 'l1', hoje))
    expect(await screen.findByText('Venda 01-000001')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Conferência de hoje' })).toBeTruthy()
    expect(campoDia.value).toBe(hoje)
    expect(screen.getByRole('button', { name: /^Fechar o dia$/ })).toBeTruthy()
  })

  it('descarta a resposta atrasada do dia anterior ao trocar de dia', async () => {
    const hoje = hojeISO()
    const ontem = somarDias(hoje, -1)
    const doHoje = adiada<LinhaConferencia[]>()
    const deOntem = adiada<LinhaConferencia[]>()
    h.fiscal.listarConferencia.mockImplementation((_empresa: string, _loja: string, dia: string) =>
      dia === hoje ? doHoje.promise : deOntem.promise,
    )

    renderFiscal()
    expect(screen.getByText('Conferindo as vendas do dia...')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Dia da conferência'), { target: { value: ontem } })
    await waitFor(() => expect(h.fiscal.listarConferencia).toHaveBeenCalledTimes(2))

    await act(async () => {
      deOntem.resolver([linha({ venda_id: 'v2', numero: 2, ocorrido_em: `${ontem}T09:00:00` })])
    })
    expect(await screen.findByText('Venda 01-000002')).toBeTruthy()

    await act(async () => {
      doHoje.resolver([linha({ venda_id: 'v1', numero: 1 })])
    })
    expect(screen.queryByText('Venda 01-000001')).toBeNull()
    expect(screen.getByText('Venda 01-000002')).toBeTruthy()
  })

  it('exibe os avisos de conferência desligada, regime ausente e anteriores sem decisão', async () => {
    h.ativa.loja.modo_conferencia = false
    h.ativa.loja.crt = null
    h.fiscal.pendentesAnteriores.mockResolvedValue({ quantidade: 3, primeira: '2026-12-01' })

    renderFiscal()

    await esperarVazio()
    expect(screen.getByText('Conferência desligada nesta loja.')).toBeTruthy()
    expect(
      screen.getByText(/As vendas não passam pela conferência até o dono ligar o modo na configuração da empresa/),
    ).toBeTruthy()
    expect(screen.getByText('Falta dizer como esta loja paga imposto.')).toBeTruthy()
    expect(screen.getByText('Regime não configurado')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Informar regime' }).getAttribute('href')).toBe('/empresa')
    expect(screen.getByText('3 venda(s) de dias anteriores ficaram sem decisão')).toBeTruthy()
    expect(screen.getByText(/\(desde 01\/12\/2026\)/)).toBeTruthy()
    expect(screen.getByText(/Elas continuam como pendência explícita e não foram marcadas como sem nota/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Conferir pendências' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Configurar/ }).getAttribute('href')).toBe('/empresa')
    expect(screen.getByRole('link', { name: 'Ajustar na Empresa' }).getAttribute('href')).toBe('/empresa')
  })

  it('mostra o regime confirmado e a política automática na seção de 2027', async () => {
    h.ativa.loja = {
      id: 'l1',
      nome: 'Loja Centro',
      crt: 4,
      politica_emissao: 'automatica',
      politica_vigencia: '2027-01-01',
      regime_confirmado_em: '2026-12-01',
    }

    renderFiscal()
    await esperarVazio()

    expect(screen.getByText('MEI')).toBeTruthy()
    expect(screen.getByText('Confirmado em 01/12/2026')).toBeTruthy()
    expect(screen.getByText('Automático')).toBeTruthy()
    expect(screen.getByText('A partir de 01/01/2027')).toBeTruthy()
    expect(screen.getByText('Vigência em 01/01/2027')).toBeTruthy()
    expect(screen.getByText('Como sei qual é o meu regime? (4 opções)')).toBeTruthy()
    expect(screen.getByText('Lucro Presumido ou Lucro Real:')).toBeTruthy()
    expect(screen.getByText('Simples Nacional (ME ou EPP):')).toBeTruthy()

    const faltam = diasAte('2027-01-01')
    expect(screen.getByText(faltam > 0 ? 'Faltam' : 'Obrigação')).toBeTruthy()
    expect(
      screen.getByText(faltam > 0 ? `${faltam} dia${faltam === 1 ? '' : 's'}` : 'Já está valendo'),
    ).toBeTruthy()
  })
})

describe('Fiscal — decisões', () => {
  it('emite uma venda individual, mostra o processamento e recarrega os dados', async () => {
    const decisao = adiada<void>()
    h.fiscal.decidirNFCe.mockReturnValue(decisao.promise)
    h.fiscal.listarConferencia.mockResolvedValue([linha()])

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    const venda = linhaDaVenda('01-000001')
    fireEvent.click(within(venda).getByRole('button', { name: /^Emitir$/ }))

    expect(screen.getByRole('button', { name: '...' })).toBeTruthy()
    expect((screen.getByRole('button', { name: /Emitir as 1 prontas/ }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => {
      decisao.resolver(undefined)
    })

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith('Venda 01-000001 marcada para emitir.'),
    )
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledWith('v1', 'emitir')
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByRole('button', { name: /^Emitir$/ })).toBeTruthy())
  })

  it('mantém a venda decidível e mostra o erro ao falhar a emissão individual', async () => {
    h.fiscal.decidirNFCe.mockRejectedValue(new Error('Nota travada pela SEFAZ'))
    h.fiscal.listarConferencia.mockResolvedValue([linha()])

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    fireEvent.click(within(linhaDaVenda('01-000001')).getByRole('button', { name: /^Emitir$/ }))

    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Nota travada pela SEFAZ'))
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(h.dados.recarregar).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(
        (within(linhaDaVenda('01-000001')).getByRole('button', { name: /^Emitir$/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    )
  })

  it('emite em lote somente as vendas prontas', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2, operador_nome: null }),
      linha({ venda_id: 'v3', numero: 3, itens: 1, itens_sem_produto: 1 }),
    ])

    renderFiscal()
    await screen.findByText('Venda 01-000003')

    fireEvent.click(screen.getByRole('button', { name: /Emitir as 2 prontas/ }))

    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('2 venda(s) marcada(s) para emitir.'))
    expect(h.fiscal.decidirNFCe.mock.calls.map(c => c[0])).toEqual(['v1', 'v2'])
    expect(h.fiscal.decidirNFCe).not.toHaveBeenCalledWith('v3', 'emitir')
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: /Emitir as 2 prontas/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('avisa quando parte do lote falhou e recarrega mesmo assim', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2 }),
    ])
    h.fiscal.decidirNFCe
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Venda já faturada'))

    renderFiscal()
    await screen.findByText('Venda 01-000002')

    fireEvent.click(screen.getByRole('button', { name: /Emitir as 2 prontas/ }))

    await waitFor(() =>
      expect(h.toast.erro).toHaveBeenCalledWith(
        '1 marcada(s) para emitir, mas houve erro: Venda já faturada',
      ),
    )
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledTimes(2)
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
  })

  it('mostra o primeiro erro quando nenhuma venda do lote pôde ser marcada', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2 }),
    ])
    h.fiscal.decidirNFCe
      .mockRejectedValueOnce(new Error('Falha geral'))
      .mockRejectedValueOnce(new Error('Outra falha'))

    renderFiscal()
    await screen.findByText('Venda 01-000002')

    fireEvent.click(screen.getByRole('button', { name: /Emitir as 2 prontas/ }))

    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha geral'))
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledTimes(2)
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
  })

  it('valida o motivo, permite usar um motivo pronto e registrar sem nota', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([linha()])

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    fireEvent.click(within(linhaDaVenda('01-000001')).getByRole('button', { name: 'Sem nota' }))

    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Venda 01-000001 sem nota' })).toBeTruthy()
    const salvar = within(dialogo).getByRole('button', { name: 'Deixar sem nota' }) as HTMLButtonElement
    const motivo = within(dialogo).getByLabelText('Motivo (mínimo 3 letras)') as HTMLInputElement
    expect(salvar.disabled).toBe(true)

    fireEvent.change(motivo, { target: { value: 'ab' } })
    expect(salvar.disabled).toBe(true)
    fireEvent.click(salvar)
    expect(h.fiscal.decidirNFCe).not.toHaveBeenCalled()

    expect(within(dialogo).queryByText(/pediu/i)).toBeNull()
    expect(within(dialogo).getByRole('button', { name: 'Faltam dados fiscais no produto' })).toBeTruthy()
    expect(within(dialogo).getByRole('button', { name: 'Venda encerrada sem nota' })).toBeTruthy()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Faltam dados fiscais no produto' }))
    expect(motivo.value).toBe('Faltam dados fiscais no produto')
    expect(salvar.disabled).toBe(false)

    fireEvent.click(salvar)

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith('Venda 01-000001 registrada sem nota.'),
    )
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledWith('v1', 'sem_nota', 'Faltam dados fiscais no produto')
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(within(linhaDaVenda('01-000001')).getByRole('button', { name: 'Sem nota' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledTimes(1)
  })

  it('mantém o modal de sem nota aberto e mostra o erro ao falhar', async () => {
    h.fiscal.decidirNFCe.mockRejectedValue(new Error('Motivo recusado pelo servidor'))
    h.fiscal.listarConferencia.mockResolvedValue([linha()])

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    fireEvent.click(within(linhaDaVenda('01-000001')).getByRole('button', { name: 'Sem nota' }))
    const dialogo = screen.getByRole('dialog')
    const motivo = within(dialogo).getByLabelText('Motivo (mínimo 3 letras)') as HTMLInputElement
    fireEvent.change(motivo, { target: { value: 'Cliente desistiu da compra' } })
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Deixar sem nota' }))

    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Motivo recusado pelo servidor'))
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect((within(screen.getByRole('dialog')).getByLabelText('Motivo (mínimo 3 letras)') as HTMLInputElement).value).toBe(
      'Cliente desistiu da compra',
    )
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledWith('v1', 'sem_nota', 'Cliente desistiu da compra')
    expect(h.dados.recarregar).not.toHaveBeenCalled()
  })
})

describe('Fiscal — fechamento do dia', () => {
  it('fecha o dia marcando as prontas para emitir antes', async () => {
    const hoje = hojeISO()
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2 }),
      linha({ venda_id: 'v3', numero: 3, itens: 1, itens_sem_ncm: 1 }),
    ])
    h.fiscal.fecharDiaFiscal.mockResolvedValue(1)

    renderFiscal()
    await screen.findByText('Venda 01-000003')

    fireEvent.click(screen.getByRole('button', { name: /^Fechar o dia$/ }))
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Fim do dia' })).toBeTruthy()
    expect(dialogo.textContent).toContain('pendência explícita')
    expect(dialogo.textContent).toContain('não marca nenhuma venda como sem nota automaticamente')

    const emitirAntes = within(dialogo).getByRole('checkbox', {
      name: /Marcar as 2 prontas para emitir antes de fechar/,
    }) as HTMLInputElement
    expect(emitirAntes.checked).toBe(true)
    expect(dialogo.textContent).toMatch(/Prontas para emitir2/)
    expect(dialogo.textContent).toMatch(/Com pendência \(sem corrigir\)1/)
    expect(dialogo.textContent).toMatch(/Já decididas0/)

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Fechar o dia' }))

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith(
        '2 venda(s) marcada(s) para emitir. 1 venda(s) continuam pendentes de decisão (não foram marcadas como sem nota).',
      ),
    )
    expect(h.fiscal.decidirNFCe.mock.calls.map(c => c[0])).toEqual(['v1', 'v2'])
    expect(h.fiscal.fecharDiaFiscal).toHaveBeenCalledWith('e1', 'l1', hoje)
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('fecha o dia sem marcar as prontas quando a opção é desmarcada', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2, itens: 0, total: 0 }),
    ])
    h.fiscal.fecharDiaFiscal.mockResolvedValue(2)

    renderFiscal()
    await screen.findByText('Venda 01-000002')

    fireEvent.click(screen.getByRole('button', { name: /^Fechar o dia$/ }))
    const dialogo = screen.getByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /Marcar as 1 prontas/ }))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Fechar o dia' }))

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith(
        '2 venda(s) continuam pendentes de decisão (não foram marcadas como sem nota).',
      ),
    )
    expect(h.fiscal.decidirNFCe).not.toHaveBeenCalled()
    expect(h.fiscal.fecharDiaFiscal).toHaveBeenCalledWith('e1', 'l1', hojeISO())
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
  })

  it('informa quando nenhuma venda estava sem decisão ao fechar', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1, itens: 1, itens_sem_ncm: 1 }),
    ])
    h.fiscal.fecharDiaFiscal.mockResolvedValue(0)

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    fireEvent.click(screen.getByRole('button', { name: /^Fechar o dia$/ }))
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).queryByRole('checkbox')).toBeNull()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Fechar o dia' }))

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith('Nenhuma venda estava sem decisão.'),
    )
    expect(h.fiscal.decidirNFCe).not.toHaveBeenCalled()
    expect(h.fiscal.fecharDiaFiscal).toHaveBeenCalledWith('e1', 'l1', hojeISO())
  })

  it('mantém o modal aberto com o erro ao falhar o fechamento', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1, itens: 1, itens_sem_ncm: 1 }),
    ])
    h.fiscal.fecharDiaFiscal.mockRejectedValue(new Error('Banco fora do ar'))

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    fireEvent.click(screen.getByRole('button', { name: /^Fechar o dia$/ }))
    const dialogo = screen.getByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Fechar o dia' }))

    expect(await within(dialogo).findByText('Banco fora do ar')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(h.dados.recarregar).not.toHaveBeenCalled()
    expect(
      (within(screen.getByRole('dialog')).getByRole('button', { name: 'Fechar o dia' }) as HTMLButtonElement).disabled,
    ).toBe(false)
  })

  it('não fecha o dia quando falha ao marcar as prontas para emitir', async () => {
    h.fiscal.listarConferencia.mockResolvedValue([
      linha({ venda_id: 'v1', numero: 1 }),
      linha({ venda_id: 'v2', numero: 2, itens: 1, itens_sem_ncm: 1 }),
    ])
    h.fiscal.decidirNFCe.mockRejectedValue(new Error('Venda bloqueada no faturamento'))

    renderFiscal()
    await screen.findByText('Venda 01-000002')

    fireEvent.click(screen.getByRole('button', { name: /^Fechar o dia$/ }))
    const dialogo = screen.getByRole('dialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Fechar o dia' }))

    expect(await within(dialogo).findByText('Venda bloqueada no faturamento')).toBeTruthy()
    expect(h.fiscal.decidirNFCe).toHaveBeenCalledWith('v1', 'emitir')
    expect(h.fiscal.fecharDiaFiscal).not.toHaveBeenCalled()
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('mantém as vendas de dias anteriores como pendência explícita, sem virar sem nota', async () => {
    h.fiscal.pendentesAnteriores.mockResolvedValue({ quantidade: 2, primeira: '2026-12-01' })
    h.fiscal.fecharDiaFiscal.mockResolvedValue(2)

    renderFiscal()
    await esperarVazio()

    fireEvent.click(screen.getByRole('button', { name: 'Conferir pendências' }))
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Pendências de dias anteriores' })).toBeTruthy()
    expect(within(dialogo).getByText('2 venda(s)')).toBeTruthy()
    expect(dialogo.textContent).toContain('pendência explícita')
    expect(dialogo.textContent).toMatch(/não são marcadas como sem nota automaticamente/)
    expect(within(dialogo).getByRole('button', { name: 'Conferir pendências' })).toBeTruthy()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Conferir pendências' }))

    await waitFor(() =>
      expect(h.toast.sucesso).toHaveBeenCalledWith(
        '2 venda(s) continuam pendentes de decisão (não foram marcadas como sem nota).',
      ),
    )
    expect(h.fiscal.decidirNFCe).not.toHaveBeenCalled()
    expect(h.fiscal.fecharDiaFiscal).toHaveBeenCalledWith('e1', 'l1', undefined)
    expect(h.dados.recarregar).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('Fiscal — permissões', () => {
  it('esconde decisões sem decidirFiscal e mantém o aviso de somente leitura', async () => {
    h.ativa.pode = { gerenciarEmpresa: true, decidirFiscal: false }
    h.fiscal.pendentesAnteriores.mockResolvedValue({ quantidade: 1, primeira: '2026-12-01' })
    h.fiscal.listarConferencia.mockResolvedValue([linha()])

    renderFiscal()
    await screen.findByText('Venda 01-000001')

    expect(
      screen.getByText(/Somente o dono ou o gerente decide a nota fiscal/),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Emitir$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sem nota' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Emitir as/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Fechar o dia$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Conferir pendências' })).toBeNull()
    expect(screen.getByText('1 venda(s) de dias anteriores ficaram sem decisão')).toBeTruthy()
  })

  it('esconde os ajustes da empresa sem gerenciarEmpresa e orienta falar com o dono', async () => {
    h.ativa.pode = { gerenciarEmpresa: false, decidirFiscal: true }
    h.ativa.loja.crt = null

    renderFiscal()
    await esperarVazio()

    expect(screen.queryByRole('link', { name: /Configurar/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Informar regime' })).toBeNull()
    expect(screen.getByText('Fale com o dono da empresa.')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Ajustar na Empresa' })).toBeNull()
    expect(screen.queryByText(/Somente o dono ou o gerente decide a nota fiscal/)).toBeNull()
    expect(screen.getByText('Regime não configurado')).toBeTruthy()
  })
})
