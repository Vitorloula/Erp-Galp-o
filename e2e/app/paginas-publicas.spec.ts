import { expect, testeSemLogin as test } from '../base.ts'

test.describe('Páginas públicas', () => {
  test('/ajuda.html carrega sem login, sem JS e com links relativos', async ({ page }) => {
    await page.goto('/ajuda.html')
    await expect(page).toHaveTitle('Central de Ajuda — ERP Galpão')
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow')
    await expect(page.getByRole('heading', { level: 1, name: 'Central de Ajuda' })).toBeVisible()
    await expect(page.locator('details')).toHaveCount(7)
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(8)
    await expect(page.getByText(/O contato do suporte do piloto ainda não foi cadastrado pelo dono/)).toBeVisible()
    await expect(page.locator('a[href="privacidade.html"]').first()).toBeVisible()
    await expect(page.locator('a[href="termos.html"]').first()).toBeVisible()
    await expect(page.locator('a[href="/"]')).toContainText('Voltar ao sistema')
    await expect(page.locator('script')).toHaveCount(0)
    await expect(page.locator('a[href*="wa.me"], a[href^="mailto:"]')).toHaveCount(0)
  })
})
