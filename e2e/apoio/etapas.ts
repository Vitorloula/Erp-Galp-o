import type { Locator, Page } from '@playwright/test'

/** Etapas do cadastro de produto (wizard Dados → Preços → Estoque → Fiscal). */
export type EtapaProduto = 'Dados' | 'Preços' | 'Estoque' | 'Fiscal'

/**
 * Ordem real das etapas do wizard, lida do próprio app: o indicador
 * (`ol[aria-label="Etapas"]` dentro do diálogo) lista as etapas que existem
 * neste build. Com FISCAL_ATIVO=true (T-061) são 4 (Dados → Preços → Estoque → Fiscal).
 * O teste nunca fixa a lista (T-055 §3); o helper caminha até a última etapa real.
 */
async function ordemProduto(dialogo: Locator): Promise<string[]> {
  return dialogo.locator('ol[aria-label="Etapas"] li button').evaluateAll(botoes =>
    botoes.map(botao =>
      (botao.getAttribute('aria-label') ?? '')
        .replace(/^Etapa \d+: /, '')
        .replace(/ \(concluída\)$/, ''),
    ),
  )
}

/**
 * Navega até uma etapa do cadastro de produto, avançando ou voltando.
 * Avançar valida a etapa atual — por isso o teste precisa preencher os campos
 * obrigatórios antes de chamar a próxima etapa.
 */
export async function etapaProduto(dialogo: Locator, etapa: EtapaProduto) {
  const ordem = await ordemProduto(dialogo)
  if (!ordem.includes(etapa)) {
    throw new Error(`Etapa "${etapa}" não existe neste build (etapas: ${ordem.join(' → ')})`)
  }
  const alvo = ordem.indexOf(etapa) + 1
  for (let i = 0; i < ordem.length + 1; i++) {
    const rotulo = await dialogo.locator('[aria-current="step"]').getAttribute('aria-label')
    const atual = Number(rotulo?.match(/Etapa (\d+)/)?.[1] ?? 0)
    if (atual === alvo) return
    await dialogo.getByRole('button', { name: atual < alvo ? 'Continuar' : 'Voltar', exact: true }).click()
  }
  throw new Error(`Não foi possível chegar à etapa ${etapa}`)
}

/** Vai até a última etapa existente e salva o produto. */
export async function salvarProduto(dialogo: Locator) {
  const ordem = await ordemProduto(dialogo)
  await etapaProduto(dialogo, ordem[ordem.length - 1] as EtapaProduto)
  await dialogo.getByRole('button', { name: 'Salvar', exact: true }).click()
}

/** Avança uma etapa do recebimento de OS (Cliente → Aparelho → Problema e prazo). */
export async function continuarEtapa(page: Page) {
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
}

/** Volta uma etapa do recebimento, preservando o que já foi digitado. */
export async function voltarEtapa(page: Page) {
  await page.getByRole('button', { name: 'Voltar', exact: true }).click()
}
