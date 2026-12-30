import { expect, semRolagemHorizontal, test } from '../base.ts'

test.describe('Ajuda/SAC (T-037)', () => {
  test('/mais abre /ajuda com as 7 perguntas, acordeão nativo e suporte pendente sem contato inventado', async ({ page }) => {
    await page.goto('/mais')
    await page.getByRole('link', { name: /^Ajuda/ }).click()
    await expect(page).toHaveURL(/\/ajuda$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Ajuda' })).toBeVisible()

    const perguntas = page.locator('summary')
    await expect(perguntas).toHaveCount(7)
    await expect(perguntas.filter({ hasText: 'Aparelhos mostrando coisas diferentes (sincronização)' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'Uma venda ou nota ficou pendente com erro na fila' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'Como cadastrar todos os produtos de uma vez (importação)' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'Convidar a equipe e definir o que cada um pode fazer' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'Controlar lote e validade' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'A internet caiu no caixa' })).toBeVisible()
    await expect(perguntas.filter({ hasText: 'Backup dos dados e restauração' })).toBeVisible()

    await perguntas.filter({ hasText: 'Aparelhos mostrando coisas diferentes' }).click()
    await expect(page.getByText(/mesma empresa e loja/)).toBeVisible()

    await expect(
      page.getByText('O contato do suporte do piloto ainda não foi cadastrado pelo dono. Enquanto isso, use o canal de suporte descrito na Política de Privacidade.'),
    ).toBeVisible()
    await expect(page.locator('a[href*="wa.me"], a[href^="mailto:"]')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Central de ajuda (para mandar para a equipe)' })).toHaveAttribute('href', '/ajuda.html')
  })

  test('em 390 px a central de ajuda não tem rolagem horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/ajuda')
    await expect(page.getByRole('heading', { level: 1, name: 'Ajuda' })).toBeVisible()
    await expect(page.locator('summary')).toHaveCount(7)
    await semRolagemHorizontal(page)
  })
})
