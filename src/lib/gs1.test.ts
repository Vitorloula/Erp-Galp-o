import { describe, expect, it } from 'vitest'
import { lerCodigo } from './gs1'

const GS = '\u001d'
const GTIN = '07891000000014'

describe('leitura de códigos GS1', () => {
  it('lê GTIN, validade e lote no formato legível', () => {
    expect(lerCodigo(`(01)${GTIN}(17)260630(10) LOTE-7 `)).toEqual({
      codigo: GTIN,
      validade: '2026-06-30',
      lote: 'LOTE-7',
      gs1: true,
    })
  })

  it('lê DataMatrix com identificador, separador e último dia do mês', () => {
    expect(lerCodigo(`]d2${GS}01${GTIN}17240200${GS}10LOTE-9`)).toEqual({
      codigo: GTIN,
      validade: '2024-02-29',
      lote: 'LOTE-9',
      gs1: true,
    })
  })

  it('aceita o AI 02 e deixa o lote ausente quando o campo variável está vazio', () => {
    expect(lerCodigo(`02${GTIN}10${GS}`)).toEqual({
      codigo: GTIN,
      lote: undefined,
      validade: undefined,
      gs1: true,
    })
  })

  it('preserva códigos comuns e conteúdo sem um GTIN reconhecido', () => {
    expect(lerCodigo(' 7891000000014 ')).toEqual({ codigo: '7891000000014', gs1: false })
    expect(lerCodigo(`]d217260630`)).toEqual({ codigo: `]d217260630`, gs1: false })
    expect(lerCodigo('010123')).toEqual({ codigo: '010123', gs1: false })
  })

  it('mantém o GTIN lido antes de um AI desconhecido e ignora validade malformada', () => {
    expect(lerCodigo(`01${GTIN}05ABC`)).toEqual({ codigo: GTIN, gs1: true })
    expect(lerCodigo(`01${GTIN}17130000`)).toEqual({ codigo: GTIN, validade: undefined, gs1: true })
  })
})
