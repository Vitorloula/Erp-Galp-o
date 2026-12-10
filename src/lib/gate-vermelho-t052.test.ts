import { describe, it, expect } from 'vitest'

// Teste descartavel T-052: prova de que o gate de publicacao bloqueia
// merge quando o workflow esta vermelho. Nao faz parte do produto.
describe('gate de publicacao T-052', () => {
  it('falha de proposito para validar o bloqueio do merge', () => {
    expect('workflow-vermelho').toBe('workflow-verde')
  })
})
