// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHAVE_TEMA,
  COR_TEMA,
  aplicarPreferenciaTema,
  aplicarTema,
  definirPreferenciaTema,
  gravarPreferenciaTema,
  iniciarTema,
  lerPreferenciaTema,
  normalizarPreferencia,
  resolverTema,
  temaDoSistema,
} from './tema'

type Ouvinte = (e: { matches: boolean }) => void

function midiaFalsa(inicial: boolean) {
  let matches = inicial
  const ouvintes = new Set<Ouvinte>()
  const mql = {
    get matches() {
      return matches
    },
    addEventListener: vi.fn((_tipo: string, fn: Ouvinte) => ouvintes.add(fn)),
    removeEventListener: vi.fn((_tipo: string, fn: Ouvinte) => ouvintes.delete(fn)),
  }
  return {
    mql,
    mudar(valor: boolean) {
      matches = valor
      for (const fn of [...ouvintes]) fn({ matches: valor })
    },
    ouvintes,
  }
}

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.tema
  document.head.innerHTML = '<meta name="theme-color" content="#FAFAF8">'
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  delete document.documentElement.dataset.tema
})

describe('tema da interface', () => {
  it('normaliza preferências e lê o valor salvo (inclusive lixo)', () => {
    expect(normalizarPreferencia('claro')).toBe('claro')
    expect(normalizarPreferencia('escuro')).toBe('escuro')
    expect(normalizarPreferencia('auto')).toBe('auto')
    expect(normalizarPreferencia('outro')).toBe('auto')
    expect(normalizarPreferencia(null)).toBe('auto')
    expect(lerPreferenciaTema()).toBe('auto')

    gravarPreferenciaTema('escuro')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('"escuro"')
    expect(lerPreferenciaTema()).toBe('escuro')

    localStorage.setItem(CHAVE_TEMA, '"claro"')
    expect(lerPreferenciaTema()).toBe('claro')

    localStorage.setItem(CHAVE_TEMA, '"roxo"')
    expect(lerPreferenciaTema()).toBe('auto')

    localStorage.setItem(CHAVE_TEMA, '{quebrado')
    expect(lerPreferenciaTema()).toBe('auto')
  })

  it('tolera armazenamento indisponível ao gravar e ao ler', () => {
    const ler = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('sem armazenamento')
    })
    expect(lerPreferenciaTema()).toBe('auto')
    ler.mockRestore()

    const gravar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('cheio')
    })
    expect(() => gravarPreferenciaTema('claro')).not.toThrow()
    gravar.mockRestore()
  })

  it('resolve auto pelo sistema e prefere o valor explícito', () => {
    expect(resolverTema('claro', 'escuro')).toBe('claro')
    expect(resolverTema('escuro', 'claro')).toBe('escuro')
    expect(resolverTema('auto', 'escuro')).toBe('escuro')
    expect(resolverTema('auto', 'claro')).toBe('claro')
  })

  it('lê o tema do sistema pelo matchMedia', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    expect(temaDoSistema()).toBe('escuro')
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    expect(temaDoSistema()).toBe('claro')
    vi.stubGlobal('matchMedia', vi.fn(() => {
      throw new Error('sem matchMedia')
    }))
    expect(temaDoSistema()).toBe('claro')
    vi.stubGlobal('matchMedia', undefined)
    expect(temaDoSistema()).toBe('claro')
  })

  it('aplica o atributo no html e sincroniza o meta theme-color', () => {
    aplicarTema('escuro')
    expect(document.documentElement.dataset.tema).toBe('escuro')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(COR_TEMA.escuro)

    aplicarTema('claro')
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(COR_TEMA.claro)

    document.head.innerHTML = ''
    expect(() => aplicarTema('escuro')).not.toThrow()
  })

  it('aplica a preferência salva e grava ao definir uma nova', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    gravarPreferenciaTema('auto')
    expect(aplicarPreferenciaTema()).toBe('escuro')

    localStorage.clear()
    expect(aplicarPreferenciaTema()).toBe('escuro')

    expect(definirPreferenciaTema('claro')).toBe('claro')
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(lerPreferenciaTema()).toBe('claro')

    expect(definirPreferenciaTema('escuro')).toBe('escuro')
    expect(lerPreferenciaTema()).toBe('escuro')

    expect(definirPreferenciaTema('invalido' as never)).toBe('escuro')
    expect(lerPreferenciaTema()).toBe('auto')
  })

  it('inicia acompanhando o sistema quando está em automático e limpa os ouvintes', () => {
    const midia = midiaFalsa(false)
    vi.stubGlobal('matchMedia', vi.fn(() => midia.mql))
    localStorage.setItem(CHAVE_TEMA, '"auto"')

    const parar = iniciarTema()
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(midia.mql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function))

    midia.mudar(true)
    expect(document.documentElement.dataset.tema).toBe('escuro')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(COR_TEMA.escuro)

    // Com preferência explícita, mudança do sistema não troca o tema.
    definirPreferenciaTema('claro')
    midia.mudar(true)
    expect(document.documentElement.dataset.tema).toBe('claro')

    // Outra aba gravou uma preferência: a aba atual acompanha.
    localStorage.setItem(CHAVE_TEMA, '"escuro"')
    window.dispatchEvent(new StorageEvent('storage', { key: CHAVE_TEMA }))
    expect(document.documentElement.dataset.tema).toBe('escuro')

    // Chave diferente não mexe no tema.
    localStorage.setItem(CHAVE_TEMA, '"claro"')
    window.dispatchEvent(new StorageEvent('storage', { key: 'outra-chave' }))
    expect(document.documentElement.dataset.tema).toBe('escuro')

    parar()
    expect(midia.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
    midia.mudar(true)
    expect(document.documentElement.dataset.tema).toBe('escuro')
  })

  it('inicia sem matchMedia disponível', () => {
    vi.stubGlobal('matchMedia', undefined)
    const parar = iniciarTema()
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(() => parar()).not.toThrow()
  })
})
