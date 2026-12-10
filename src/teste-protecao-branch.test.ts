import { describe, it, expect } from 'vitest'

// Teste temporário (branch de teste, nunca mergeado).
// Existe apenas para provar que o check obrigatório "qualidade" fica vermelho
// quando o código está quebrado, e que o merge na `saas` é bloqueado.
describe('verificacao de protecao da branch saas', () => {
  it('falha de proposito para sinalizar check vermelho', () => {
    expect(1 + 1).toBe(3)
  })
})
