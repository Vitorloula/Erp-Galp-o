import { describe, expect, it } from 'vitest'
import { FISCAL_ATIVO, WHATSAPP_ATIVO } from './recursos'

describe('flags de recursos opcionais', () => {
  it('mantém fiscal e WhatsApp desligados neste ciclo', () => {
    expect(FISCAL_ATIVO).toBe(false)
    expect(WHATSAPP_ATIVO).toBe(false)
  })
})
