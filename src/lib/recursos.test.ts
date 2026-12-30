import { describe, expect, it } from 'vitest'
import { FISCAL_ATIVO, WHATSAPP_ATIVO } from './recursos'

describe('flags de recursos opcionais', () => {
  it('exibe o fluxo fiscal (T-061) e mantém o WhatsApp desligado', () => {
    expect(FISCAL_ATIVO).toBe(true)
    expect(WHATSAPP_ATIVO).toBe(false)
  })
})
