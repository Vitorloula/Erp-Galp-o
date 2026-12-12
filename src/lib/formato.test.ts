import { describe, expect, it } from 'vitest'
import {
  arred,
  canonizarCodigo,
  dataLocal,
  diferencaDias,
  exibirCodigo,
  formatarData,
  formatarDataHora,
  formatarDelta,
  formatarEmbalagens,
  formatarHora,
  formatarMoeda,
  formatarNumero,
  formatarQtd,
  hojeISO,
  lerNumero,
  normalizarBusca,
  somarDias,
  somarMeses,
} from './formato'

describe('formato - datas e valores', () => {
  it('formata datas locais, datas com hora e soma dias sem desvio de fuso', () => {
    expect(hojeISO(new Date(2026, 0, 9))).toBe('2026-01-09')
    expect(dataLocal('2026-02-03T23:59:00Z')).toEqual(new Date(2026, 1, 3))
    expect(somarDias('2024-02-28', 1)).toBe('2024-02-29')
    expect(somarDias('2026-01-01', -1)).toBe('2025-12-31')
    expect(somarMeses('2026-10-03', 3)).toBe('2027-01-03')
    expect(diferencaDias('2026-03-02', '2026-02-27')).toBe(-3)
  })

  it('formata data e hora com os formatos da interface', () => {
    expect(formatarData(null)).toBe('—')
    expect(formatarData('2026-03-08')).toBe('08/03/2026')

    const iso = '2026-08-03T04:05:00.000Z'
    const data = new Date(iso)
    const pad = (n: number) => String(n).padStart(2, '0')
    const dia = `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()}`
    const hora = `${pad(data.getHours())}:${pad(data.getMinutes())}`
    expect(formatarData(iso)).toBe(dia)
    expect(formatarDataHora(iso)).toBe(`${dia} ${hora}`)
    expect(formatarDataHora(undefined)).toBe('—')
    expect(formatarHora(iso)).toBe(hora)
  })

  it('formata moeda, números, quantidades e deltas sem sinal negativo em zero', () => {
    expect(formatarMoeda(null)).toBe('—')
    expect(formatarMoeda(Number.NaN)).toBe('—')
    expect(formatarMoeda(1234.5)).toMatch(/1\.234,50/)
    expect(formatarNumero(undefined)).toBe('—')
    expect(formatarNumero(Number.NaN)).toBe('—')
    expect(formatarNumero(-0)).toBe('0')
    expect(formatarQtd(2.5, 'kg')).toBe('2,5 kg')
    expect(formatarDelta(2, 'un')).toBe('+2 un')
    expect(formatarDelta(-2, 'un')).toBe('−2 un')
    expect(formatarDelta(0, 'un')).toBe('0 un')
  })

  it('converte quantidades em embalagens apenas quando os valores permitem', () => {
    expect(formatarEmbalagens(12, 5)).toBe('2,4 emb.')
    expect(formatarEmbalagens(0, 5)).toBeNull()
    expect(formatarEmbalagens(-1, 5)).toBeNull()
    expect(formatarEmbalagens(12, 0)).toBeNull()
    expect(formatarEmbalagens(12, null)).toBeNull()
  })

  it('lê números brasileiros, internacionais e rejeita entradas inválidas', () => {
    expect(lerNumero(0)).toBe(0)
    expect(lerNumero(3.25)).toBe(3.25)
    expect(lerNumero(Number.POSITIVE_INFINITY)).toBeNull()
    expect(lerNumero('1.234,56')).toBe(1234.56)
    expect(lerNumero('1.234.567')).toBe(1234567)
    expect(lerNumero(' .5 ')).toBe(0.5)
    expect(lerNumero('+2,5')).toBe(2.5)
    expect(lerNumero(null)).toBeNull()
    expect(lerNumero('   ')).toBeNull()
    expect(lerNumero('2a')).toBeNull()
  })

  it('normaliza códigos e termos de busca preservando códigos não numéricos', () => {
    expect(canonizarCodigo('123456789012')).toBe('00123456789012')
    expect(canonizarCodigo('12345678901234')).toBe('12345678901234')
    expect(canonizarCodigo('123456789')).toBe('123456789')
    expect(canonizarCodigo(' ab-1 ')).toBe('AB-1')
    expect(exibirCodigo('07891000000014')).toBe('7891000000014')
    expect(exibirCodigo('17891000000011')).toBe('17891000000011')
    expect(normalizarBusca('  ÓLEO São João  ')).toBe('oleo sao joao')
    expect(arred(1.23456)).toBe(1.235)
  })
})
