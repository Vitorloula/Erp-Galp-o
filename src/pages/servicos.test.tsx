// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DetalheOS } from '../lib/dados/os'
import type { ItemOS, OS, PagamentoOS, StatusOS } from '../lib/tipos'
import { Servicos } from './Servicos'
import { ServicosAgenda } from './ServicosAgenda'
import { ServicosDetalhe } from './ServicosDetalhe'
import { ServicosRecebimento } from './ServicosRecebimento'

const h = vi.hoisted(() => ({
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa Teste', papel: 'dono', estado: 'ativa' },
    loja: { id: 'l1', nome: 'Loja Centro', cnpj: '123', uf: 'SP', endereco: 'Rua A' },
    pode: {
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
    },
  },
  auth: { usuario: { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' } },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  os: {
    listarOrdens: vi.fn(),
    detalheDaOrdem: vi.fn(),
    criarOrdem: vi.fn(),
    salvarOrdem: vi.fn(),
    definirItens: vi.fn(),
    mudarStatus: vi.fn(),
    registrarPagamento: vi.fn(),
  },
  clipboard: { writeText: vi.fn() },
  produto: { id: 'p2', nome: 'Bateria', preco_venda: 120, garantia_meses: 3 },
}))

vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ os: h.os }))
vi.mock('../components/BuscaProduto', () => ({
  BuscaProduto: ({ aoSelecionar }: { aoSelecionar: (p: typeof h.produto) => void }) => (
    <button type="button" onClick={() => aoSelecionar(h.produto)}>Selecionar peça de teste</button>
  ),
}))
// Mantém o cupom real (portal), mas evita window.print/requestAnimationFrame na suíte.
vi.mock('../components/ImpressaoOS', async importOriginal => {
  const real = await importOriginal<typeof import('../components/ImpressaoOS')>()
  return { ...real, useImpressaoAutomatica: () => undefined }
})

if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => Number(setTimeout(() => cb(Date.now()), 0))
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id)
}

// A suíte cobre fluxos de formulário com várias esperas; sob carga (outra onda rodando
// cobertura no mesmo repositório) o padrão de 5s fica apertado.
vi.setConfig({ testTimeout: 20000 })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa Teste', papel: 'dono', estado: 'ativa' }
  h.ativa.loja = { id: 'l1', nome: 'Loja Centro', cnpj: '123', uf: 'SP', endereco: 'Rua A' }
  h.ativa.pode = {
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
  h.auth.usuario = { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' }
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  for (const fn of Object.values(h.os)) fn.mockReset()
  h.os.listarOrdens.mockResolvedValue([])
  h.os.criarOrdem.mockResolvedValue({ id: 'o1', numero: 7 })
  h.os.salvarOrdem.mockResolvedValue(undefined)
  h.os.definirItens.mockResolvedValue(undefined)
  h.os.mudarStatus.mockResolvedValue(undefined)
  h.os.registrarPagamento.mockResolvedValue({ id: 'pag1', forma: '01', valor: 100, registrado_em: '2026-12-10T10:00:00', registrado_por_nome: 'Ana' })
  h.clipboard.writeText.mockReset()
  h.clipboard.writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: h.clipboard })
  vi.spyOn(window, 'prompt').mockReturnValue(null)
})

const pad = (n: number) => String(n).padStart(2, '0')
const isoDe = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const emDias = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return isoDe(d)
}

const ordemOS = (extra: Partial<OS> = {}): OS => ({
  id: 'o1',
  loja_id: 'l1',
  numero: 7,
  status: 'aberta',
  cliente_nome: 'Maria Souza',
  cliente_telefone: '(11) 99999-0000',
  cliente_documento: '123',
  aparelho_tipo: 'Celular',
  aparelho_marca_modelo: 'Samsung A54',
  aparelho_serie_imei: '354899109583011',
  aparelho_cor: 'Preto',
  aparelho_senha: '1234',
  aparelho_acessorios: 'carregador',
  aparelho_estado: 'bom',
  defeito_relatado: 'Não liga',
  diagnostico: null,
  prazo_prometido: null,
  valor_mao_de_obra: 100,
  desconto: 0,
  garantia_dias: null,
  tecnico_id: null,
  tecnico_nome: 'Téo',
  criado_em: '2026-12-01T10:00:00',
  criado_por_nome: 'Ana',
  orcado_em: null,
  aprovada_em: null,
  aprovada_por_nome: null,
  pronta_em: null,
  entregue_em: null,
  entregue_por_nome: null,
  cancelada_em: null,
  cancelada_por_nome: null,
  motivo_cancelamento: null,
  ...extra,
})

const itemOS = (extra: Partial<ItemOS> = {}): ItemOS => ({
  id: 'i1',
  os_id: 'o1',
  ordem: 1,
  origem: 'estoque',
  produto_id: 'p1',
  descricao: 'Tela',
  quantidade: 1,
  preco_unitario: 250,
  total: 250,
  baixado_em: null,
  garantia_meses: 3,
  ...extra,
})

const pagamentoOS = (extra: Partial<PagamentoOS> = {}): PagamentoOS => ({
  id: 'pg1',
  forma: '01',
  valor: 350,
  registrado_em: '2026-12-10T10:00:00',
  registrado_por_nome: 'Ana',
  ...extra,
})

const detalheOS = (os: OS, itens: ItemOS[] = [itemOS()], pagamentos: PagamentoOS[] = []): DetalheOS => ({ os, itens, pagamentos })

function renderServicos(inicial = '/os') {
  return render(
    <MemoryRouter initialEntries={[inicial]}>
      <Routes>
        <Route path="/os" element={<Servicos />} />
        <Route path="/os/agenda" element={<p>Rota agenda</p>} />
        <Route path="/os/nova" element={<p>Rota nova OS</p>} />
        <Route path="/os/:id" element={<p>Rota detalhe</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderAgenda() {
  return render(
    <MemoryRouter initialEntries={['/os/agenda']}>
      <Routes>
        <Route path="/os/agenda" element={<ServicosAgenda />} />
        <Route path="/os" element={<p>Rota lista</p>} />
        <Route path="/os/nova" element={<p>Rota nova OS</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function DetalheDaRota() {
  const { id } = useParams()
  return <p>Detalhe da OS {id}</p>
}

function renderRecebimento() {
  return render(
    <MemoryRouter initialEntries={['/os/nova']}>
      <Routes>
        <Route path="/os/nova" element={<ServicosRecebimento />} />
        <Route path="/os/:id" element={<DetalheDaRota />} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderDetalhe() {
  return render(
    <MemoryRouter initialEntries={['/os/o1']}>
      <Routes>
        <Route path="/os" element={<p>Rota lista</p>} />
        <Route path="/os/:id" element={<ServicosDetalhe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Servicos', () => {
  it('mostra carregando e lista ordens com prazo, aparelho e atraso', async () => {
    const atrasada = ordemOS({ id: 'o12', numero: 12, status: 'pronta', cliente_nome: 'Caio', cliente_telefone: null, prazo_prometido: emDias(-1) })
    const normal = ordemOS({
      id: 'o11',
      numero: 11,
      status: 'em_diagnostico',
      cliente_nome: 'Bia',
      cliente_telefone: '11999990000',
      aparelho_tipo: 'Notebook',
      aparelho_marca_modelo: 'Dell',
      aparelho_serie_imei: 'ABC123',
      prazo_prometido: emDias(3),
    })
    const semPrazo = ordemOS({ id: 'o10', numero: 10, status: 'aberta', cliente_nome: 'Ana', aparelho_tipo: null, aparelho_marca_modelo: null, aparelho_serie_imei: null })
    h.os.listarOrdens.mockResolvedValue([semPrazo, normal, atrasada])

    const { container } = renderServicos()
    expect(screen.getByText('Carregando…')).toBeTruthy()
    expect(await screen.findByText('OS 000011')).toBeTruthy()
    expect(h.os.listarOrdens).toHaveBeenCalledWith('e1', 'l1')

    const cartoes = container.querySelectorAll('[data-os]')
    expect(cartoes).toHaveLength(3)
    expect(cartoes[0].getAttribute('data-os')).toBe('000012')
    expect(cartoes[0].getAttribute('data-status')).toBe('pronta')
    expect(within(cartoes[0] as HTMLElement).getByText('Atrasada')).toBeTruthy()
    expect(screen.getByText('Bia · 11999990000')).toBeTruthy()
    expect(screen.getByText(/Notebook · Dell/)).toBeTruthy()
    expect(screen.getByText(/IMEI ABC123/)).toBeTruthy()
    expect(screen.getAllByText(/Prazo: \d{2}\/\d{2}\/\d{4}/)).toHaveLength(2)
    expect(screen.getByText(/Aparelho ·/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Agenda' }).getAttribute('href')).toBe('/os/agenda')
    expect(screen.getByRole('link', { name: 'Nova OS' }).getAttribute('href')).toBe('/os/nova')
  })

  it('mostra o vazio e o atalho de nova OS quando permitido', async () => {
    h.os.listarOrdens.mockResolvedValue([])
    renderServicos()
    expect(await screen.findByText('Nenhuma ordem de serviço')).toBeTruthy()
    expect(screen.getByText('Receba o primeiro aparelho no botão Nova OS.')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Nova OS' })).toHaveLength(2)
  })

  it('esconde os atalhos de criação sem permissão', async () => {
    h.ativa.pode = { ...h.ativa.pode, criarOrdem: false }
    h.os.listarOrdens.mockResolvedValue([])
    renderServicos()
    expect(await screen.findByText('Nenhuma ordem de serviço')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Nova OS' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Agenda' })).toBeTruthy()
  })

  it('filtra pelos chips, atualiza contadores e mostra nada encontrado na busca', async () => {
    const ordens = [
      ordemOS({ id: 'a', numero: 1, status: 'aberta', cliente_nome: 'Ana', prazo_prometido: null }),
      ordemOS({ id: 'b', numero: 2, status: 'em_diagnostico', cliente_nome: 'Bia', prazo_prometido: null }),
      ordemOS({ id: 'c', numero: 3, status: 'em_execucao', cliente_nome: 'Caio', prazo_prometido: emDias(5) }),
      ordemOS({ id: 'd', numero: 4, status: 'pronta', cliente_nome: 'Dora', prazo_prometido: emDias(-1) }),
      ordemOS({ id: 'e', numero: 5, status: 'entregue', cliente_nome: 'Eva', prazo_prometido: emDias(-2) }),
      ordemOS({ id: 'f', numero: 6, status: 'cancelada', cliente_nome: 'Fábio', prazo_prometido: null }),
    ]
    h.os.listarOrdens.mockResolvedValue(ordens)
    const { container } = renderServicos()
    await screen.findByText('OS 000006')

    const contar = () => container.querySelectorAll('[data-os]').length
    const chip = (nome: RegExp) => screen.getByRole('button', { name: nome })
    expect(contar()).toBe(6)
    expect(chip(/^Todos/).textContent).toContain('6')
    expect(chip(/^Sem prazo/).textContent).toContain('2')
    expect(chip(/^Atrasadas/).textContent).toContain('1')
    expect(chip(/^Cancelada/).textContent).toContain('1')

    fireEvent.click(chip(/^Em diagnóstico/))
    expect(chip(/^Em diagnóstico/).getAttribute('aria-pressed')).toBe('true')
    expect(contar()).toBe(1)
    expect(container.querySelector('[data-os]')!.getAttribute('data-os')).toBe('000002')

    fireEvent.click(chip(/^Atrasadas/))
    expect(contar()).toBe(1)
    expect(container.querySelector('[data-os]')!.getAttribute('data-os')).toBe('000004')

    fireEvent.click(chip(/^Sem prazo/))
    expect(contar()).toBe(2)

    fireEvent.click(chip(/^Aberta/))
    expect(contar()).toBe(1)

    fireEvent.click(chip(/^Entregue/))
    expect(contar()).toBe(1)

    fireEvent.click(chip(/^Cancelada/))
    expect(contar()).toBe(1)

    fireEvent.click(chip(/^Todos/))
    expect(contar()).toBe(6)

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'zzz' } })
    expect(await screen.findByText('Nada encontrado')).toBeTruthy()
    expect(contar()).toBe(0)

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'OS 000042' } })
    await waitFor(() => expect(contar()).toBe(0))

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'OS 000002' } })
    await waitFor(() => expect(contar()).toBe(1))
    expect(screen.getByText('OS 000002')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: '' } })
    await waitFor(() => expect(contar()).toBe(6))
  })

  it('inicia com a busca da URL', async () => {
    h.os.listarOrdens.mockResolvedValue([
      ordemOS({ id: 'a', numero: 1, cliente_nome: 'Ana', aparelho_marca_modelo: 'Samsung' }),
      ordemOS({ id: 'b', numero: 2, cliente_nome: 'Bia', aparelho_marca_modelo: 'Dell' }),
    ])
    const { container } = renderServicos('/os?q=ana')
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('ana')
    await screen.findByText('OS 000001')
    expect(container.querySelectorAll('[data-os]')).toHaveLength(1)
  })

  it('aplica o grupo em andamento da URL (sem chip próprio)', async () => {
    h.os.listarOrdens.mockResolvedValue([
      ordemOS({ id: 'a', numero: 1, status: 'aberta' }),
      ordemOS({ id: 'b', numero: 2, status: 'em_diagnostico' }),
      ordemOS({ id: 'c', numero: 3, status: 'em_execucao' }),
      ordemOS({ id: 'd', numero: 4, status: 'pronta' }),
      ordemOS({ id: 'e', numero: 5, status: 'entregue' }),
    ])
    const { container } = renderServicos('/os?grupo=em_andamento')
    await waitFor(() => expect(container.querySelectorAll('[data-os]')).toHaveLength(3))
    expect(screen.getByText('Filtro de grupo: Em andamento')).toBeTruthy()
  })

  const filtrosDaUrl: [string, RegExp, number][] = [
    ['/os?filtro=atrasada', /^Atrasadas/, 1],
    ['/os?status=pronta', /^Pronta/, 1],
    ['/os?chip=entregue', /^Entregue/, 1],
  ]

  it.each(filtrosDaUrl)('aplica o filtro inicial de %s', async (caminho, nomeChip, quantidade) => {
    h.os.listarOrdens.mockResolvedValue([
      ordemOS({ id: 'a', numero: 1, status: 'aberta' }),
      ordemOS({ id: 'b', numero: 2, status: 'em_diagnostico' }),
      ordemOS({ id: 'c', numero: 3, status: 'em_execucao' }),
      ordemOS({ id: 'd', numero: 4, status: 'pronta', prazo_prometido: emDias(-1) }),
      ordemOS({ id: 'e', numero: 5, status: 'entregue' }),
    ])
    const { container } = renderServicos(caminho)
    await waitFor(() => expect(container.querySelectorAll('[data-os]')).toHaveLength(quantidade))
    expect(screen.getByRole('button', { name: nomeChip }).getAttribute('aria-pressed')).toBe('true')
  })

  it('pagina a lista de ordens', async () => {
    h.os.listarOrdens.mockResolvedValue(
      Array.from({ length: 55 }, (_, i) =>
        ordemOS({ id: `o${i + 1}`, numero: i + 1, status: 'aberta', prazo_prometido: emDias(10) }),
      ),
    )
    const { container } = renderServicos()
    expect(await screen.findByText('1–50 de 55 ordens de serviço')).toBeTruthy()
    expect(container.querySelectorAll('[data-os]')).toHaveLength(50)

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(screen.getByText('51–55 de 55 ordens de serviço')).toBeTruthy()
    expect(container.querySelectorAll('[data-os]')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Página anterior' }))
    expect(screen.getByText('1–50 de 55 ordens de serviço')).toBeTruthy()
  })
})

describe('ServicosAgenda', () => {
  it('mostra carregando enquanto a agenda não chega', () => {
    h.os.listarOrdens.mockReturnValue(new Promise(() => {}))
    renderAgenda()
    expect(screen.getByText('Carregando…')).toBeTruthy()
    expect(screen.queryByText(/Nada previsto para/)).toBeNull()
  })

  it('mostra legenda, grade e ordens do dia selecionado', async () => {
    const hoje = new Date()
    const hojeIso = isoDe(hoje)
    h.os.listarOrdens.mockResolvedValue([
      ordemOS({ id: 'a', numero: 1, status: 'em_diagnostico', cliente_nome: 'Ana', prazo_prometido: hojeIso }),
      ordemOS({ id: 'b', numero: 2, status: 'aguardando_aprovacao', cliente_nome: 'Bia', prazo_prometido: hojeIso }),
      ordemOS({ id: 'c', numero: 3, status: 'pronta', cliente_nome: 'Caio', prazo_prometido: hojeIso }),
      ordemOS({ id: 'd', numero: 4, status: 'aberta', cliente_nome: 'Dora', prazo_prometido: null }),
      ordemOS({ id: 'e', numero: 5, status: 'entregue', cliente_nome: 'Eva', prazo_prometido: null }),
    ])
    renderAgenda()
    expect(await screen.findByText('Sem prazo (1)')).toBeTruthy()

    expect(screen.getByText('Orçamento (1)')).toBeTruthy()
    expect(screen.getByText('Em andamento (1)')).toBeTruthy()
    expect(screen.getByText('Prontas (1)')).toBeTruthy()
    expect(screen.getByText('Atrasadas (0)')).toBeTruthy()
    expect(screen.getByRole('link', { name: /OS 000001 · Ana/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /OS 000002 · Bia/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /OS 000003 · Caio/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /OS 000004 · Dora/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /OS 000005/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Nova OS' }).getAttribute('href')).toBe('/os/nova')

    const outroDia = hoje.getDate() === 1 ? 2 : 1
    fireEvent.click(screen.getByRole('gridcell', { name: new RegExp(`^${outroDia} de `) }))
    expect(screen.getByText('Nenhuma ordem com prazo neste dia.')).toBeTruthy()

    fireEvent.click(screen.getByRole('gridcell', { name: new RegExp(`^${hoje.getDate()} de `) }))
    expect(screen.getByRole('link', { name: /OS 000003 · Caio/ })).toBeTruthy()
  })

  it('navega entre meses e mostra o vazio do mês', async () => {
    h.os.listarOrdens.mockResolvedValue([])
    renderAgenda()
    expect(await screen.findByText(/Nada previsto para/)).toBeTruthy()
    const tituloAtual = screen.getByRole('heading', { level: 2 }).textContent

    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(tituloAtual)
    expect(screen.getByText(/Nada previsto para/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Mês próximo' }))
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(tituloAtual)
    expect(screen.getByText(/Nada previsto para/)).toBeTruthy()
  })

  it('destaca atrasadas no mês anterior e abre o dia', async () => {
    const hoje = new Date()
    const anterior = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 15)
    h.os.listarOrdens.mockResolvedValue([
      ordemOS({ id: 'x', numero: 9, status: 'aberta', cliente_nome: 'Eva', prazo_prometido: isoDe(anterior) }),
    ])
    renderAgenda()
    await screen.findByText(/Nada previsto para/)

    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByText('Atrasadas (1)')).toBeTruthy()
    fireEvent.click(screen.getByRole('gridcell', { name: /15 de .*1 ordens, 1 atrasada/ }))
    expect(screen.getByRole('link', { name: /OS 000009 · Eva/ })).toBeTruthy()
    expect(screen.getByText('Atrasadas')).toBeTruthy()
  })

  it('esconde a criação de OS sem permissão mantendo o link da lista', async () => {
    h.ativa.pode = { ...h.ativa.pode, criarOrdem: false }
    h.os.listarOrdens.mockResolvedValue([])
    renderAgenda()
    expect(await screen.findByText(/Nada previsto para/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Nova OS' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Lista' }).getAttribute('href')).toBe('/os')
  })
})

function preencherAteProblema({ opcionais = true, prazo = '2026-12-20' }: { opcionais?: boolean; prazo?: string } = {}) {
  fireEvent.change(screen.getByLabelText('Nome do cliente *'), { target: { value: 'Maria Souza' } })
  if (opcionais) {
    fireEvent.change(screen.getByLabelText('Telefone'), { target: { value: '(11) 99999-0000' } })
    fireEvent.change(screen.getByLabelText('CPF ou CNPJ'), { target: { value: '123' } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  fireEvent.change(screen.getByLabelText('Tipo de aparelho *'), { target: { value: 'Celular' } })
  fireEvent.change(screen.getByLabelText('Marca e modelo *'), { target: { value: 'Samsung A54' } })
  if (opcionais) {
    fireEvent.change(screen.getByLabelText('IMEI ou nº de série'), { target: { value: '354899109583011' } })
    fireEvent.change(screen.getByLabelText('Cor'), { target: { value: 'Preto' } })
    fireEvent.change(screen.getByLabelText('Senha de desbloqueio (opcional)'), { target: { value: '1234' } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  if (opcionais) {
    fireEvent.change(screen.getByLabelText('Acessórios entregues'), { target: { value: 'carregador' } })
    fireEvent.change(screen.getByLabelText('Estado de conservação'), { target: { value: 'bom' } })
    fireEvent.change(screen.getByLabelText('Prazo prometido'), { target: { value: prazo } })
    fireEvent.change(screen.getByLabelText('Técnico responsável'), { target: { value: 'Téo' } })
  }
  fireEvent.change(screen.getByLabelText('Defeito relatado *'), { target: { value: 'Não liga' } })
}

describe('ServicosRecebimento', () => {
  it('valida cada etapa, volta e mantém os dados preenchidos', () => {
    renderRecebimento()

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Informe o nome do cliente.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Nome do cliente *'), { target: { value: 'Maria' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByRole('heading', { name: 'Aparelho', level: 2 })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Etapa 1: Cliente (concluída)' }))
    expect((screen.getByLabelText('Nome do cliente *') as HTMLInputElement).value).toBe('Maria')
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Informe o tipo de aparelho.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Tipo de aparelho *'), { target: { value: 'Celular' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Informe a marca e o modelo.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Marca e modelo *'), { target: { value: 'Samsung' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByRole('heading', { name: 'Estado e problema', level: 2 })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Prazo prometido'), { target: { value: '2026-12-20' } })
    fireEvent.change(screen.getByLabelText('Prazo prometido'), { target: { value: '' } })

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByRole('heading', { name: 'Aparelho', level: 2 })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))

    fireEvent.click(screen.getByRole('button', { name: 'Receber aparelho' }))
    expect(screen.getByText('Informe o defeito relatado.')).toBeTruthy()
  })

  it('recebe o aparelho, imprime o comprovante e abre a OS', async () => {
    renderRecebimento()
    preencherAteProblema()

    fireEvent.click(screen.getByRole('button', { name: 'Receber aparelho' }))
    expect(await screen.findByRole('heading', { name: 'Aparelho recebido' })).toBeTruthy()
    expect(h.os.criarOrdem).toHaveBeenCalledWith(
      'e1',
      'l1',
      expect.objectContaining({
        cliente_nome: 'Maria Souza',
        cliente_telefone: '(11) 99999-0000',
        cliente_documento: '123',
        aparelho_tipo: 'Celular',
        aparelho_marca_modelo: 'Samsung A54',
        aparelho_serie_imei: '354899109583011',
        aparelho_cor: 'Preto',
        aparelho_senha: '1234',
        aparelho_acessorios: 'carregador',
        aparelho_estado: 'bom',
        defeito_relatado: 'Não liga',
        prazo_prometido: '2026-12-20',
        tecnico_nome: 'Téo',
      }),
    )
    expect(h.toast.sucesso).toHaveBeenCalledWith('OS 000007 recebida.')
    expect(screen.getByText('OS 000007 · Maria Souza')).toBeTruthy()
    expect(screen.getByText('OS 000007 aberta. O comprovante está pronto para impressão.')).toBeTruthy()

    const cupom = document.querySelector('[data-comprovante-os="000007"]') as HTMLElement
    expect(cupom).toBeTruthy()
    expect(cupom.textContent).toContain('COMPROVANTE DE RECEBIMENTO')
    expect(cupom.textContent).toContain('CLIENTE: Maria Souza')
    expect(cupom.textContent).toContain('TELEFONE: (11) 99999-0000')
    expect(cupom.textContent).toContain('CPF/CNPJ: 123')
    expect(cupom.textContent).toContain('IMEI/SÉRIE: 354899109583011')
    expect(cupom.textContent).toContain('COR: Preto')
    expect(cupom.textContent).toContain('ACESSÓRIOS: carregador')
    expect(cupom.textContent).toContain('ESTADO: bom')
    expect(cupom.textContent).toContain('DEFEITO: Não liga')
    expect(cupom.textContent).toContain('TÉCNICO: Téo')
    expect(cupom.textContent).toContain('Recebido por: Ana Vitor')
    expect(cupom.textContent).not.toContain('1234')

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir novamente' }))
    fireEvent.click(screen.getByRole('button', { name: 'Abrir OS' }))
    expect(await screen.findByText('Detalhe da OS o1')).toBeTruthy()
  })

  it('trata erro ao salvar, permite tentar de novo e receber outro aparelho', async () => {
    h.os.criarOrdem.mockRejectedValueOnce(new Error('Falha ao abrir OS')).mockResolvedValueOnce({ id: 'o2', numero: 8 })
    renderRecebimento()
    preencherAteProblema({ opcionais: false })

    fireEvent.click(screen.getByRole('button', { name: 'Receber aparelho' }))
    expect(await screen.findByText('Falha ao abrir OS')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Estado e problema', level: 2 })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Receber aparelho' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Receber aparelho' }))
    expect(await screen.findByText('OS 000008 aberta. O comprovante está pronto para impressão.')).toBeTruthy()

    const cupom = document.querySelector('[data-comprovante-os="000008"]') as HTMLElement
    expect(cupom.textContent).toContain('ACESSÓRIOS: Nenhum')
    expect(cupom.textContent).toContain('PRAZO: A combinar')
    expect(cupom.textContent).toContain('Recebido por: Ana Vitor')
    expect(cupom.textContent).not.toContain('TELEFONE:')
    expect(cupom.textContent).not.toContain('IMEI/SÉRIE:')

    fireEvent.click(screen.getByRole('button', { name: 'Receber outro aparelho' }))
    expect(screen.getByRole('heading', { name: 'Receber aparelho', level: 1 })).toBeTruthy()
    expect((screen.getByLabelText('Nome do cliente *') as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('button', { name: 'Etapa 1: Cliente' }).getAttribute('aria-current')).toBe('step')
  })

  it('bloqueia o recebimento sem permissão depois das validações', async () => {
    h.ativa.pode = { ...h.ativa.pode, criarOrdem: false }
    renderRecebimento()
    preencherAteProblema({ opcionais: false })

    fireEvent.click(screen.getByRole('button', { name: 'Receber aparelho' }))
    expect(await screen.findByText('Sem permissão para receber aparelho.')).toBeTruthy()
    expect(h.os.criarOrdem).not.toHaveBeenCalled()
  })
})

describe('ServicosDetalhe', () => {
  it('mostra carregando e o erro de carregamento', async () => {
    h.os.detalheDaOrdem.mockReturnValue(new Promise(() => {}))
    renderDetalhe()
    expect(screen.getByText('Carregando…')).toBeTruthy()

    cleanup()
    h.os.detalheDaOrdem.mockRejectedValue(new Error('Sem conexão'))
    renderDetalhe()
    expect(await screen.findByText('Sem conexão')).toBeTruthy()
    expect(screen.queryByText('Carregando…')).toBeNull()
  })

  it('mostra resumo, orçamento, senha, IMEI, histórico e cupom', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ prazo_prometido: emDias(-1) })))
    renderDetalhe()
    expect(await screen.findByRole('heading', { name: 'OS 000007' })).toBeTruthy()

    expect(screen.getAllByText('Atrasada')).toHaveLength(1)
    expect(screen.getAllByText('Aberta').length).toBeGreaterThan(0)
    const telefones = screen.getAllByRole('link', { name: '(11) 99999-0000' })
    expect(telefones.length).toBeGreaterThanOrEqual(2)
    expect(telefones[0].getAttribute('href')).toBe('tel:11999990000')
    expect(screen.getByText('Celular Samsung A54')).toBeTruthy()
    expect(screen.getByText('Téo')).toBeTruthy()
    expect(screen.getByText('Recebido por Ana')).toBeTruthy()
    expect(screen.getByText('Estoque')).toBeTruthy()
    expect(screen.getByText('Tela')).toBeTruthy()
    expect(screen.getAllByText(/250,00/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/350,00/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Entrega e pagamento')).toBeNull()

    expect(screen.getByText('••••••')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(screen.getByText('1234')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }))
    expect(screen.getByText('••••••')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Copiar IMEI' }))
    await waitFor(() => expect(h.clipboard.writeText).toHaveBeenCalledWith('354899109583011'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('IMEI copiado.')

    h.clipboard.writeText.mockRejectedValueOnce(new Error('Sem clipboard'))
    fireEvent.click(screen.getByRole('button', { name: 'Copiar IMEI' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Não foi possível copiar.'))

    fireEvent.click(screen.getByRole('button', { name: /^Recebida/ }))
    expect(screen.getByRole('region', { name: 'Detalhes de Recebida' }).textContent).toContain('Aparelho recebido e OS aberta.')
    fireEvent.click(screen.getByRole('button', { name: /^Recebida/ }))
    expect(screen.queryByRole('region', { name: 'Detalhes de Recebida' })).toBeNull()

    const cupom = document.querySelector('[data-comprovante-os="000007"]') as HTMLElement
    expect(cupom).toBeTruthy()
    expect(cupom.textContent).toContain('COMPROVANTE DE RECEBIMENTO')
    expect(cupom.textContent).toContain('CLIENTE: Maria Souza')
    expect(cupom.textContent).toContain('APARELHO: Celular Samsung A54')
  })

  it('mostra os campos opcionais ausentes e respeita o modo somente leitura', async () => {
    h.ativa.pode = { ...h.ativa.pode, moverOrdem: false, entregarOrdem: false, cancelarOrdem: false }
    h.os.detalheDaOrdem.mockResolvedValue(
      detalheOS(
        ordemOS({
          cliente_telefone: null,
          cliente_documento: null,
          aparelho_tipo: null,
          aparelho_marca_modelo: null,
          aparelho_serie_imei: null,
          aparelho_cor: null,
          aparelho_acessorios: null,
          aparelho_estado: null,
          tecnico_nome: null,
          criado_por_nome: null,
        }),
        [],
      ),
    )
    renderDetalhe()
    expect(await screen.findByRole('heading', { name: 'OS 000007' })).toBeTruthy()

    expect(screen.getAllByText('Aparelho').length).toBeGreaterThan(0)
    expect(screen.getByText('A combinar')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /99999/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copiar IMEI' })).toBeNull()
    expect(screen.queryByText(/Técnico:/)).toBeNull()
    expect(screen.queryByText('Recebido por Ana')).toBeNull()
    expect(screen.getByText('Nenhuma peça adicionada ao orçamento.')).toBeTruthy()

    expect((screen.getByLabelText('Defeito relatado') as HTMLTextAreaElement).disabled).toBe(true)
    expect((screen.getByLabelText('Diagnóstico') as HTMLTextAreaElement).disabled).toBe(true)
    expect((screen.getByLabelText('Mão de obra (R$)') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Desconto (R$)') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Salvar diagnóstico' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Adicionar peça do estoque' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Adicionar item avulso' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Salvar orçamento' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Avançar para outro status' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancelar OS' })).toBeNull()
  })

  it('salva o diagnóstico e trata falha', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ diagnostico: 'Antigo' })))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.change(screen.getByLabelText('Defeito relatado'), { target: { value: 'Não carrega' } })
    fireEvent.change(screen.getByLabelText('Diagnóstico'), { target: { value: 'Conector ruim' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar diagnóstico' }))

    await waitFor(() =>
      expect(h.os.salvarOrdem).toHaveBeenCalledWith('o1', { defeito_relatado: 'Não carrega', diagnostico: 'Conector ruim' }),
    )
    expect(h.toast.sucesso).toHaveBeenCalledWith('Diagnóstico salvo.')
    expect(h.os.detalheDaOrdem).toHaveBeenCalledTimes(2)

    h.os.salvarOrdem.mockRejectedValueOnce(new Error('Diagnóstico travado'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar diagnóstico' }))
    expect(await screen.findByText('Diagnóstico travado')).toBeTruthy()
  })

  it('edita itens, adiciona avulso e peça do estoque, salva e descarta o orçamento', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(
      detalheOS(ordemOS(), [itemOS(), itemOS({ id: 'i2', ordem: 2, origem: 'avulsa', produto_id: null, descricao: 'Película', quantidade: 1, preco_unitario: 40, total: 40, garantia_meses: null })]),
    )
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.change(screen.getByLabelText('Mão de obra (R$)'), { target: { value: '200' } })
    fireEvent.change(screen.getByLabelText('Desconto (R$)'), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remover Película' }))
    expect(screen.queryByText('Película')).toBeNull()

    vi.mocked(window.prompt).mockReturnValueOnce(null)
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item avulso' }))
    expect(screen.queryByText('Película')).toBeNull()

    vi.mocked(window.prompt)
      .mockReturnValueOnce('Película')
      .mockReturnValueOnce('2')
      .mockReturnValueOnce('30')
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item avulso' }))
    expect(screen.getByText('Película')).toBeTruthy()
    expect(screen.getByText('Avulsa')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar peça do estoque' }))
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar peça de teste' }))
    expect(screen.getByText('Bateria')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Salvar orçamento' }))
    await waitFor(() => expect(h.os.definirItens).toHaveBeenCalledTimes(1))
    const [osId, enviados] = h.os.definirItens.mock.calls[0]
    expect(osId).toBe('o1')
    expect(enviados).toHaveLength(3)
    expect(enviados[0]).toEqual({ origem: 'estoque', produto_id: 'p1', descricao: 'Tela', quantidade: 1, preco_unitario: 250 })
    expect(enviados[2]).toEqual({ origem: 'estoque', produto_id: 'p2', descricao: 'Bateria', quantidade: 1, preco_unitario: 120 })
    expect(h.os.salvarOrdem).toHaveBeenCalledWith('o1', { valor_mao_de_obra: 200, desconto: 50 })
    expect(h.toast.sucesso).toHaveBeenCalledWith('Orçamento salvo.')
    expect(h.os.detalheDaOrdem).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(h.os.detalheDaOrdem).toHaveBeenCalledTimes(3))

    h.os.definirItens.mockRejectedValueOnce(new Error('Orçamento travado'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar orçamento' }))
    expect(await screen.findByText('Orçamento travado')).toBeTruthy()
  })

  const casosDeAvanco: { status: StatusOS; rotulo: string; proximo: StatusOS; mensagem: string }[] = [
    { status: 'aberta', rotulo: 'Iniciar diagnóstico', proximo: 'em_diagnostico', mensagem: 'Status atualizado.' },
    { status: 'em_diagnostico', rotulo: 'Enviar orçamento', proximo: 'aguardando_aprovacao', mensagem: 'Orçamento enviado.' },
    { status: 'aguardando_aprovacao', rotulo: 'Cliente aprovou o orçamento', proximo: 'aprovada', mensagem: 'Aprovação registrada.' },
    { status: 'aprovada', rotulo: 'Iniciar execução', proximo: 'em_execucao', mensagem: 'Status atualizado.' },
    { status: 'em_execucao', rotulo: 'Marcar como pronta', proximo: 'pronta', mensagem: 'Status atualizado.' },
  ]

  it.each(casosDeAvanco)('avança $status pelo CTA principal', async ({ status, rotulo, proximo, mensagem }) => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status, diagnostico: 'Placa oxidada' })))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.click(screen.getByRole('button', { name: rotulo }))
    await waitFor(() => expect(h.os.mudarStatus).toHaveBeenCalledWith('o1', proximo))

    if (status === 'em_diagnostico') {
      expect(h.os.salvarOrdem).toHaveBeenCalledWith(
        'o1',
        expect.objectContaining({
          valor_mao_de_obra: 100,
          desconto: 0,
          defeito_relatado: 'Não liga',
          diagnostico: 'Placa oxidada',
        }),
      )
      expect(h.os.definirItens).toHaveBeenCalledTimes(1)
    } else {
      expect(h.os.salvarOrdem).not.toHaveBeenCalled()
    }
    expect(h.toast.sucesso).toHaveBeenCalledWith(mensagem)
  })

  it('avança para outro status pelo modal e trata erro', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS()))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.click(screen.getByRole('button', { name: 'Avançar para outro status' }))
    let dialog = screen.getByRole('dialog')
    const avancar = within(dialog).getByRole('button', { name: 'Avançar' }) as HTMLButtonElement
    expect(avancar.disabled).toBe(true)

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Pronta' }))
    expect(avancar.disabled).toBe(false)
    fireEvent.click(avancar)
    await waitFor(() => expect(h.os.mudarStatus).toHaveBeenCalledWith('o1', 'pronta'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Status atualizado.')
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Avançar para outro status' }))
    dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Avançar para outro status' }))
    dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Em execução' }))
    h.os.mudarStatus.mockRejectedValueOnce(new Error('Transição inválida'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Avançar' }))
    expect(await screen.findByText('Transição inválida')).toBeTruthy()
    // O erro da ação substitui a tela inteira pelo aviso (comportamento atual).
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('calcula o financeiro, registra pagamento e valida valores', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status: 'pronta' })))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByText('Entrega e pagamento')).toBeTruthy()
    expect(screen.getAllByText('Falta').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Registre o pagamento total para liberar a entrega.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Entregar' }) as HTMLButtonElement).disabled).toBe(true)

    // Campo vazio recebe o valor que falta.
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    await waitFor(() => expect(h.os.registrarPagamento).toHaveBeenCalledWith('e1', 'l1', 'o1', '01', 350))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Pagamento de R$ 350,00 registrado.')

    const valor = screen.getByPlaceholderText(/Valor recebido/)
    fireEvent.click(screen.getByRole('button', { name: /Receber o que falta/ }))
    expect((valor as HTMLInputElement).value).toBe('R$ 350,00')

    fireEvent.change(valor, { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    expect(screen.getByText('Informe um valor maior que zero.')).toBeTruthy()

    fireEvent.change(valor, { target: { value: '999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    expect(screen.getByText(/O valor passa do que falta/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Pix' }))
    fireEvent.change(valor, { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    await waitFor(() => expect(h.os.registrarPagamento).toHaveBeenCalledWith('e1', 'l1', 'o1', '17', 100))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Pagamento de R$ 100,00 registrado.')
    expect((valor as HTMLInputElement).value).toBe('')

    h.os.registrarPagamento.mockRejectedValueOnce(new Error('Caixa fechado'))
    fireEvent.change(valor, { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }))
    expect(await screen.findByText('Caixa fechado')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Copiar mensagem de aparelho pronto' }))
    await waitFor(() => expect(h.clipboard.writeText).toHaveBeenCalled())
    expect(String(h.clipboard.writeText.mock.calls[0][0])).toContain('está pronta')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Mensagem copiada. Cole no WhatsApp do cliente.')

    h.clipboard.writeText.mockRejectedValueOnce(new Error('Sem clipboard'))
    fireEvent.click(screen.getByRole('button', { name: 'Copiar mensagem de aparelho pronto' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Não foi possível copiar.'))
  })

  it('sugere a garantia, entrega com recibo e salva a garantia manualmente', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status: 'pronta' }), [itemOS()], [pagamentoOS()]))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    const garantia = screen.getByLabelText('Garantia (dias)') as HTMLInputElement
    expect(garantia.value).toBe('90')
    expect(screen.getByText('Sugestão: maior garantia entre as peças (90 dias).')).toBeTruthy()
    expect(screen.getByText('Tudo pago')).toBeTruthy()
    expect(screen.getByText('Quitado')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Usar sugestão (90 dias)' }))
    expect(garantia.value).toBe('90')

    fireEvent.click(screen.getByRole('button', { name: 'Entregar' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Entregar' }))
    await waitFor(() => expect(h.os.salvarOrdem).toHaveBeenCalledWith('o1', { garantia_dias: 90 }))
    await waitFor(() => expect(h.os.mudarStatus).toHaveBeenCalledWith('o1', 'entregue'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Aparelho entregue. Recibo liberado para impressão.')
    expect(screen.queryByRole('dialog')).toBeNull()

    h.os.salvarOrdem.mockClear()
    fireEvent.change(garantia, { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar garantia' }))
    await waitFor(() => expect(h.os.salvarOrdem).toHaveBeenCalledWith('o1', { garantia_dias: 30 }))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Garantia salva.')

    h.os.salvarOrdem.mockRejectedValueOnce(new Error('Garantia travada'))
    fireEvent.change(garantia, { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar garantia' }))
    expect(await screen.findByText('Garantia travada')).toBeTruthy()
  })

  it('trata falha na entrega mantendo o modal aberto', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status: 'pronta', garantia_dias: 90 }), [itemOS()], [pagamentoOS()]))
    h.os.mudarStatus.mockRejectedValueOnce(new Error('Pagamento ainda pendente'))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.click(screen.getByRole('button', { name: 'Entregar' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Entregar' }))
    expect(await screen.findByText('Pagamento ainda pendente')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(h.os.salvarOrdem).not.toHaveBeenCalled()
  })

  it('cancela a OS com motivo e trata falha', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS()))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar OS' }))
    let dialog = screen.getByRole('dialog')
    const confirmar = within(dialog).getByRole('button', { name: 'Cancelar OS' }) as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Motivo *'), { target: { value: 'ab' } })
    expect(within(dialog).getByText('Descreva o motivo (mínimo de 3 letras).')).toBeTruthy()
    expect(confirmar.disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Motivo *'), { target: { value: 'abc' } })
    expect(confirmar.disabled).toBe(false)
    fireEvent.click(confirmar)
    await waitFor(() => expect(h.os.mudarStatus).toHaveBeenCalledWith('o1', 'cancelada', 'abc'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('OS 000007 cancelada.')
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar OS' }))
    dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Motivo *'), { target: { value: 'cliente desistiu' } })
    h.os.mudarStatus.mockRejectedValueOnce(new Error('Falha ao cancelar'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar OS' }))
    expect(await screen.findByText('Falha ao cancelar')).toBeTruthy()
    // O erro da ação substitui a tela inteira pelo aviso (comportamento atual).
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('copia a mensagem do orçamento enviado', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(
      detalheOS(ordemOS({ status: 'aguardando_aprovacao', diagnostico: 'Sem sinal' })),
    )
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByRole('button', { name: 'Imprimir orçamento' })).toBeTruthy()
    expect(document.querySelector('[data-orcamento-os="000007"]')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cliente aprovou o orçamento' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Copiar mensagem do orçamento' }))
    await waitFor(() => expect(h.clipboard.writeText).toHaveBeenCalled())
    expect(String(h.clipboard.writeText.mock.calls[0][0])).toContain('Olá, Maria Souza')
    expect(String(h.clipboard.writeText.mock.calls[0][0])).toContain('orçamento')
  })

  it('trava o orçamento depois da aprovação', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status: 'aprovada' })))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByText('Orçamento aprovado pelo cliente: itens, mão de obra e desconto não podem mais mudar.')).toBeTruthy()
    expect((screen.getByLabelText('Mão de obra (R$)') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Desconto (R$)') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Salvar orçamento' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remover Tela' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Iniciar execução' })).toBeTruthy()
  })

  it('mostra a OS entregue com recibo e dados da entrega', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(
      detalheOS(
        ordemOS({
          status: 'entregue',
          garantia_dias: 90,
          entregue_em: '2026-12-05T10:00:00',
          entregue_por_nome: 'Bia',
        }),
        [itemOS()],
        [pagamentoOS()],
      ),
    )
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByRole('button', { name: 'Imprimir recibo de entrega' })).toBeTruthy()
    expect(screen.getByText('OS entregue: orçamento e pagamento estão fechados.')).toBeTruthy()
    expect(screen.getByText('Pagamento e entrega')).toBeTruthy()
    expect(screen.getAllByText(/Entregue em 05\/12\/2026 por Bia/).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByRole('button', { name: 'Cancelar OS' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Avançar/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Copiar mensagem/ })).toBeNull()

    const cupom = document.querySelector('[data-recibo-os="000007"]') as HTMLElement
    expect(cupom).toBeTruthy()
    expect(cupom.textContent).toContain('RECIBO DE ENTREGA')
    expect(cupom.textContent).toContain('Garantia até')
  })

  it('mostra a OS cancelada com motivo e sem ações de fluxo', async () => {
    h.os.detalheDaOrdem.mockResolvedValue(
      detalheOS(
        ordemOS({
          status: 'cancelada',
          motivo_cancelamento: 'Cliente desistiu',
          cancelada_em: '2026-12-05T10:00:00',
          cancelada_por_nome: 'Gerente',
        }),
      ),
    )
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByRole('button', { name: 'Imprimir comprovante de recebimento' })).toBeTruthy()
    expect(screen.getByText('OS cancelada: o orçamento não pode mais mudar.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar OS' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Avançar/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^Cancelada/ }))
    expect(screen.getByRole('region', { name: 'Detalhes de Cancelada' }).textContent).toContain('Motivo: Cliente desistiu')
  })

  it('avisa que a entrega exige um perfil autorizado', async () => {
    h.ativa.pode = { ...h.ativa.pode, entregarOrdem: false }
    h.os.detalheDaOrdem.mockResolvedValue(detalheOS(ordemOS({ status: 'pronta' })))
    renderDetalhe()
    await screen.findByRole('heading', { name: 'OS 000007' })

    expect(screen.getByText(/A entrega é feita por dono, gerente ou caixa/)).toBeTruthy()
    expect(screen.queryByText('Entrega e pagamento')).toBeNull()
  })
})
