import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { formatoNumero, linhaGeradoEm, textoCobertura, textoGeradoEm, textoNumero } from './comum'

describe('formatação compartilhada dos exportadores', () => {
  it('formata números com sinal opcional, sem sinal extra para zero ou negativos', () => {
    expect(textoNumero(12.5)).toBe('12,5')
    expect(textoNumero(12, true)).toBe('+12')
    expect(textoNumero(0, true)).toBe('0')
    expect(textoNumero(-3, true)).toBe('-3')
  })

  it('mostra cobertura ausente como traço e cobertura numérica com x', () => {
    expect(textoCobertura(null)).toBe('—')
    expect(textoCobertura(1.256)).toBe('1,26x')
  })

  it('define máscara de célula inteira, decimal e assinada no Excel', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('Teste')
    const inteiro = ws.getCell('A1')
    const decimal = ws.getCell('A2')
    const assinado = ws.getCell('A3')

    formatoNumero(inteiro, 12)
    formatoNumero(decimal, 1.25)
    formatoNumero(assinado, -2, true)

    expect([inteiro.value, inteiro.numFmt]).toEqual([12, '#,##0'])
    expect([decimal.value, decimal.numFmt]).toEqual([1.25, '#,##0.0##'])
    expect([assinado.value, assinado.numFmt]).toEqual([-2, '+#,##0;-#,##0;0'])
  })

  it('formata a linha de data/hora de geração do relatório', () => {
    const geradoEm = new Date('2026-10-03T14:05:00.000Z')
    expect(textoGeradoEm(geradoEm)).toContain('/')
    expect(linhaGeradoEm(geradoEm)).toBe(`Gerado em ${textoGeradoEm(geradoEm)}`)
  })
})
