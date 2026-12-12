import { describe, expect, it } from 'vitest'
import { intervaloParaInstantes, intervaloRapido, periodoDaUrl, produtoDaUrl, juntarFiltros } from './periodos'
import type { PeriodoRapido } from './periodos'

describe('períodos rápidos e filtros por URL', () => {
  it('calcula hoje e os últimos 30 dias com limites inclusivos', () => {
    expect(intervaloRapido('hoje', '2026-12-11')).toEqual({ de: '2026-12-11', ate: '2026-12-11' })
    expect(intervaloRapido('30dias', '2026-03-01')).toEqual({ de: '2026-01-31', ate: '2026-03-01' })
  })

  it('usa o padrão seguro de sete dias para um período desconhecido', () => {
    expect(intervaloRapido('desconhecido' as PeriodoRapido, '2026-01-07'))
      .toEqual({ de: '2026-01-01', ate: '2026-01-07' })
  })

  it('converte datas locais para o início e o fim inclusivo do intervalo', () => {
    const intervalo = { de: '2026-04-04', ate: '2026-04-05' }
    expect(intervaloParaInstantes(intervalo)).toEqual({
      desde: new Date(2026, 3, 4).toISOString(),
      ate: new Date(2026, 3, 5, 23, 59, 59, 999).toISOString(),
    })
  })

  it('ignora valores de URL que não são strings e remove filtros vazios', () => {
    expect(produtoDaUrl({ produto: 7 as unknown as string })).toBe('')
    const params = new URLSearchParams('de=2026-01-01&q=oleo')
    expect(juntarFiltros(params, { q: undefined, tipo: ' ENTRADA ' }).toString())
      .toBe('de=2026-01-01&tipo=ENTRADA')
    expect(periodoDaUrl({ de: '2026-01-06', ate: '2026-01-07' }, '2026-01-07').personalizado).toBe(true)
  })
})
