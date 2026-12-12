// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProdutoLocal, VendaLocal } from '../pdv/local'
import { PdvProvider, usePdv } from './contexto'

const h = vi.hoisted(() => ({
  ativa: {
    empresa: {
      empresa_id: 'e1',
      estado: 'ativa',
      config: { balanca: { prefixo: '2', digitos_codigo: 4, tipo: 'preco' } },
    },
    loja: { id: 'l1' },
  },
  banco: null as unknown as Record<string, unknown>,
  sinc: null as unknown as {
    atual: Record<string, unknown>
    emitir(e: Record<string, unknown>): void
    ouvir(cb: (e: Record<string, unknown>) => void): () => void
    iniciar: ReturnType<typeof vi.fn>
    sincronizar: ReturnType<typeof vi.fn>
    enfileirar: ReturnType<typeof vi.fn>
    pararOuvinte: ReturnType<typeof vi.fn>
  },
  pdv: null as unknown as ReturnType<typeof usePdv>,
  lerEtiqueta: vi.fn(),
  mesmoPlu: vi.fn(),
  produtos: [] as ProdutoLocal[],
  codigos: new Map<string, { produto_id: string; fator: number }>(),
  vendas: [] as VendaLocal[],
  meta: new Map<string, unknown>(),
}))

vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../lib/dados/cliente', () => ({ sb: {} }))
vi.mock('./balanca', () => ({ lerEtiquetaBalanca: h.lerEtiqueta, mesmoPlu: h.mesmoPlu }))
vi.mock('./local', () => ({
  bancoDaLoja: () => h.banco,
  dispositivoId: () => 'dev1',
}))
vi.mock('./sincronizador', () => {
  class Sincronizador {
    atual = { situacao: 'ok', pendentes: 0, invalidos: 0, ultimaSync: null, mensagem: null, desvioRelogio: 0 }
    ouvintes = new Set<(e: Record<string, unknown>) => void>()
    iniciar = vi.fn(async () => {})
    sincronizar = vi.fn()
    enfileirar = vi.fn(async () => {})
    pararOuvinte = vi.fn()
    constructor() {
      h.sinc = this as never
    }
    ouvir(cb: (e: Record<string, unknown>) => void) {
      this.ouvintes.add(cb)
      cb(this.atual)
      return () => {
        this.pararOuvinte()
        this.ouvintes.delete(cb)
      }
    }
    emitir(e: Record<string, unknown>) {
      this.atual = e
      this.ouvintes.forEach(cb => cb(e))
    }
  }
  return { Sincronizador }
})

afterEach(cleanup)

const produto = (extra: Partial<ProdutoLocal> = {}): ProdutoLocal => ({
  id: 'p1',
  codigo_interno: 'P1',
  nome: 'Glifosato',
  unidade: 'L',
  preco_venda: 5,
  pesavel: false,
  codigo_balanca: null,
  rastreio: 'lote',
  controla_estoque: true,
  conteudo_embalagem: null,
  categoria_id: null,
  ativo: true,
  codigos: [],
  saldo: 10,
  ...extra,
})

const venda = (extra: Partial<VendaLocal> = {}): VendaLocal => ({
  id: 'v1',
  sessao_id: 's1',
  numero: 1,
  numero_exibicao: '01-000001',
  ocorrido_em: '2026-12-01T10:00:00',
  total: 1000,
  dados: { itens: [] },
  status: 'concluida',
  sincronizada: false,
  ...extra,
})

function Sonda() {
  h.pdv = usePdv()
  return <p>{h.pdv.pronto ? 'pronto' : 'carregando'}</p>
}

beforeEach(() => {
  h.produtos = [produto()]
  h.codigos = new Map()
  h.vendas = []
  h.meta = new Map()
  h.lerEtiqueta.mockReset()
  h.lerEtiqueta.mockReturnValue(null)
  h.mesmoPlu.mockReset()
  h.mesmoPlu.mockImplementation((a: string, b: string | null) => a === b)

  const tabelaProdutos = {
    count: vi.fn(async () => h.produtos.length),
    get: vi.fn(async (id: string) => h.produtos.find(p => p.id === id)),
    where: vi.fn((campo: string) => ({
      equals: (valor: string) => ({
        first: async () => h.produtos.find(p => p[campo as keyof ProdutoLocal] === valor),
        toArray: async () => h.produtos.filter(p => p[campo as keyof ProdutoLocal] === valor),
      }),
    })),
    filter: vi.fn((fn: (p: ProdutoLocal) => boolean) => {
      const lista = h.produtos.filter(fn)
      return {
        toArray: async () => lista,
        limit: (n: number) => ({ toArray: async () => lista.slice(0, n) }),
      }
    }),
  }
  const tabelaVendas = {
    filter: vi.fn((fn: (v: VendaLocal) => boolean) => ({ toArray: async () => h.vendas.filter(fn) })),
    where: vi.fn((campo: string) => ({
      equals: (valor: string) => ({ toArray: async () => h.vendas.filter(v => v[campo as keyof VendaLocal] === valor) }),
    })),
  }
  h.banco = {
    produtos: tabelaProdutos,
    codigos: { get: vi.fn(async (codigo: string) => h.codigos.get(codigo)) },
    vendas: tabelaVendas,
    ler: vi.fn(async (chave: string) => h.meta.get(chave) ?? null),
    gravar: vi.fn(async (chave: string, valor: unknown) => { h.meta.set(chave, valor) }),
  }
  h.ativa.empresa.estado = 'ativa'
  h.ativa.empresa.config = { balanca: { prefixo: '2', digitos_codigo: 4, tipo: 'preco' } }
  h.meta.set('caixa', { caixa_id: 'c1', numero: 1, nome: 'Caixa 1' })
  h.meta.set('sessao', { id: 's1', aberta_em: '2026-12-01T08:00:00', valor_abertura: 10000 })
  h.meta.set('licenca', { estado: 'ativa', papel: 'dono', verificada_em: new Date().toISOString() })
  h.meta.set('ultimo_numero-c1', 4)
})

const montar = async () => {
  const r = render(<PdvProvider><Sonda /></PdvProvider>)
  await waitFor(() => expect(h.pdv?.pronto).toBe(true))
  return r
}

describe('PdvProvider', () => {
  it('exige o provider para usar o hook', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Sonda />)).toThrow('usePdv fora do PdvProvider')
    spy.mockRestore()
  })

  it('carrega caixa, sessão, licença, catálogo e sincronização', async () => {
    const { unmount } = await montar()
    expect(h.pdv.caixa).toEqual({ caixa_id: 'c1', numero: 1, nome: 'Caixa 1' })
    expect(h.pdv.sessao).toEqual({ id: 's1', aberta_em: '2026-12-01T08:00:00', valor_abertura: 10000 })
    expect(h.pdv.licenca?.estado).toBe('ativa')
    expect(h.pdv.temCatalogo).toBe(true)
    expect(h.pdv.podeAbrir).toEqual({ ok: true })
    expect(h.pdv.sync.situacao).toBe('ok')
    expect(h.sinc.iniciar).toHaveBeenCalled()
    expect(h.sinc.sincronizar).toHaveBeenCalled()
    unmount()
    expect(h.sinc.pararOuvinte).toHaveBeenCalled()
  })

  it('define e esquece caixa, sessão e próximo número', async () => {
    await montar()
    await act(async () => h.pdv.definirCaixa({ caixa_id: 'c2', numero: 2, nome: 'Caixa 2' }, 5))
    expect(h.meta.get('caixa')).toEqual({ caixa_id: 'c2', numero: 2, nome: 'Caixa 2' })
    expect(h.meta.get('ultimo_numero-c2')).toBe(5)
    expect(h.pdv.caixa?.caixa_id).toBe('c2')

    await act(async () => { expect(await h.pdv.proximoNumero()).toBe(6) })
    expect(h.meta.get('ultimo_numero-c2')).toBe(6)

    await act(async () => h.pdv.definirSessao({ id: 's2', aberta_em: '2026-12-02', valor_abertura: 0 }))
    expect(h.meta.get('sessao')).toEqual({ id: 's2', aberta_em: '2026-12-02', valor_abertura: 0 })

    await act(async () => h.pdv.esquecerCaixa())
    expect(h.meta.get('caixa')).toBeNull()
    expect(h.pdv.caixa).toBeNull()
  })

  it('calcula podeAbrir por assinatura, licença e conexão', async () => {
    h.ativa.empresa.estado = 'suspensa'
    h.meta.set('licenca', null)
    h.sinc.atual = { situacao: 'offline' }
    await montar()
    expect(h.pdv.podeAbrir).toMatchObject({ ok: false, motivo: expect.stringContaining('suspensa') })

    h.ativa.empresa.estado = 'ativa'
    act(() => h.sinc.emitir({ situacao: 'offline' }))
    expect(h.pdv.podeAbrir).toMatchObject({ ok: false, motivo: expect.stringContaining('Conecte à internet') })

    act(() => h.sinc.emitir({ situacao: 'ok' }))
    expect(h.pdv.podeAbrir.ok).toBe(true)
  })

  it('identifica etiqueta de balança por peso e por preço', async () => {
    const pesavel = produto({ pesavel: true, codigo_balanca: '42', preco_venda: 5 })
    h.produtos = [pesavel]
    h.lerEtiqueta.mockReturnValue({ plu: '42', peso: 1.5, precoTotal: 750, texto: 'x' })
    await montar()
    await expect(h.pdv.identificar('etiqueta', 1)).resolves.toEqual({ produto: pesavel, quantidade: 1.5, codigoLido: 'etiqueta' })

    h.lerEtiqueta.mockReturnValue({ plu: '42', precoTotal: 1050 })
    await expect(h.pdv.identificar('etiqueta', 1)).resolves.toEqual({
      produto: pesavel, quantidade: 2.1, precoUnitario: 500, codigoLido: 'etiqueta',
    })

    h.lerEtiqueta.mockReturnValue({ plu: '42', precoTotal: 1050 })
    h.produtos = [{ ...pesavel, preco_venda: null }]
    await expect(h.pdv.identificar('etiqueta', 1)).resolves.toEqual({
      produto: h.produtos[0], quantidade: 1, precoUnitario: 1050, codigoLido: 'etiqueta',
    })
  })

  it('identifica código de barras, código interno, GS1 e quantidade com fator', async () => {
    const p = produto()
    h.produtos = [p]
    h.codigos.set('00000012345678', { produto_id: 'p1', fator: 3 })
    await montar()
    await expect(h.pdv.identificar('12345678', 2)).resolves.toEqual({ produto: p, quantidade: 6, codigoLido: '12345678' })
    await expect(h.pdv.identificar('p1', 1)).resolves.toEqual({ produto: p, quantidade: 1, codigoLido: 'p1' })
    await expect(h.pdv.identificar('não existe', 1)).resolves.toBeNull()

    h.codigos.set('07891234567895', { produto_id: 'p1', fator: 2 })
    await expect(h.pdv.identificar('(01)07891234567895', 1)).resolves.toEqual({ produto: p, quantidade: 2, codigoLido: '(01)07891234567895' })
  })

  it('busca por nome, retorna diversos e calcula disponível', async () => {
    h.produtos = [
      produto(),
      produto({ id: 'p2', nome: 'Atrazina', codigo_interno: 'P2' }),
      produto({ id: 'p3', nome: 'Inativo', ativo: false }),
    ]
    h.vendas = [
      venda({ dados: { itens: [{ produto_id: 'p1', quantidade: 2 }] } }),
      venda({ id: 'v2', dados: { itens: [{ produto_id: 'p1', quantidade: 1 }] } }),
      venda({ id: 'v3', sincronizada: true, dados: { itens: [{ produto_id: 'p1', quantidade: 9 }] } }),
      venda({ id: 'v4', status: 'cancelada', dados: { itens: [{ produto_id: 'p1', quantidade: 9 }] } }),
    ]
    await montar()
    await expect(h.pdv.buscarPorNome('  ')).resolves.toEqual([])
    await expect(h.pdv.buscarPorNome('atraz')).resolves.toEqual([h.produtos[1]])
    await expect(h.pdv.buscarPorNome('P2')).resolves.toEqual([h.produtos[1]])
    await expect(h.pdv.buscarPorNome('inativo')).resolves.toEqual([])
    await expect(h.pdv.disponivel(h.produtos[0])).resolves.toBe(7)
    await expect(h.pdv.produtoDiversos()).resolves.toBeUndefined()
  })

  it('considera venda pendente sem itens no saldo disponível', async () => {
    h.vendas = [venda({ dados: {} })]
    await montar()
    await expect(h.pdv.disponivel(h.produtos[0])).resolves.toBe(10)
  })

  it('não bloqueia quando a trava de outra aba é obtida', async () => {
    const locks = { request: vi.fn((_nome: string, _opcoes: unknown, cb: (lock: unknown) => void) => { void cb({ name: 'lock' }); return Promise.resolve() }) }
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    try {
      const { unmount } = await montar()
      await waitFor(() => expect(locks.request).toHaveBeenCalled())
      expect(h.pdv.bloqueadoPorOutraAba).toBe(false)
      unmount()
    } finally {
      delete (navigator as unknown as { locks?: unknown }).locks
    }
  })

  it('lista vendas e movimentos da sessão e registra movimento', async () => {
    h.vendas = [
      venda({ id: 'v1', numero: 1 }),
      venda({ id: 'v2', numero: 2 }),
      venda({ id: 'v3', sessao_id: 's2', numero: 3 }),
    ]
    await montar()
    await expect(h.pdv.vendasDaSessao()).resolves.toEqual([h.vendas[1], h.vendas[0]])
    await expect(h.pdv.movimentosDaSessao()).resolves.toEqual([])

    const movimento = { id: 'm1', tipo: 'sangria' as const, valor: 500, motivo: 'Caixa', ocorrido_em: '2026-12-01T12:00:00' }
    await act(async () => h.pdv.registrarMovimento(movimento))
    expect(await h.pdv.movimentosDaSessao()).toEqual([movimento])
    expect(h.sinc.enfileirar).toHaveBeenCalledWith('movimento_caixa', {
      caixa_id: 'c1', sessao_id: 's1', movimento_id: 'm1', tipo: 'sangria', valor: 5, motivo: 'Caixa', ocorrido_em: '2026-12-01T12:00:00',
    })

    await act(async () => h.pdv.definirSessao(null))
    await expect(h.pdv.vendasDaSessao()).resolves.toEqual([])
    await expect(h.pdv.movimentosDaSessao()).resolves.toEqual([])
    await act(async () => h.pdv.registrarMovimento({ ...movimento, id: 'm2' }))
    expect(h.sinc.enfileirar).toHaveBeenCalledTimes(1)
  })

  it('reage a eventos de sincronização atualizando licença e catálogo', async () => {
    await montar()
    h.produtos = []
    h.meta.set('licenca', { estado: 'atrasada', papel: 'dono', verificada_em: new Date().toISOString() })
    act(() => h.sinc.emitir({ situacao: 'offline', pendentes: 2 }))
    await waitFor(() => expect(h.pdv.sync.situacao).toBe('offline'))
    await waitFor(() => expect(h.pdv.licenca?.estado).toBe('atrasada'))
    await waitFor(() => expect(h.pdv.temCatalogo).toBe(false))
  })
})
