import { describe, expect, it } from 'vitest'
import { criarServicoCobranca } from './cobranca'

describe('serviço de cobrança desligado', () => {
  it('permanece não configurado e não inicia cobrança externa', async () => {
    const servico = criarServicoCobranca()

    expect(servico.configurado).toBe(false)
    await expect(servico.cobrar({ empresaId: 'empresa-1', valor: 125, forma: 'pix' }))
      .resolves.toEqual({ status: 'nao_configurado', mensagem: 'Cobrança não configurada no servidor.' })
  })
})
