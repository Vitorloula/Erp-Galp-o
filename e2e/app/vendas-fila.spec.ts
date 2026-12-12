import type { Page } from '@playwright/test'
import { abrirCaixa, esperarSincronizado, ler, novaVenda, pagar } from '../apoio/pdv.ts'
import { expect, test } from '../base.ts'

// Fila NFC-e (D7, T-055): com FISCAL_ATIVO=false a aba "Fila NFC-e" fica OCULTA em
// /vendas (Vendas.tsx:163/207) — comportamento correto de produção, não defeito.
// A cobertura de UI da fila (pendente, erro, reemitir, resolvida com motivo) fica
// rastreada no T-056: variante de build com FISCAL_ATIVO=true e emissor MOCKADO
// (nunca emissor real no CI); a lógica de dados da fila segue coberta por test:sql
// (20261111090000_nfce_fila_gestao.sql) e por src/pdv/sincronizador.test.ts.
// Aqui os MESMOS 4 testes afirmam o que o usuário vê com o fiscal desligado.

/** Vende um Glifosato no caixa (mesmo caminho do pdv.spec) e espera a sincronização. */
async function venderNoCaixa(page: Page) {
  await abrirCaixa(page)
  await ler(page, '7891000000014')
  await pagar(page)
  await novaVenda(page)
  await esperarSincronizado(page)
}

test.describe('Fila NFC-e', () => {
  test('aba Fila NFC-e fica oculta com o fiscal desligado', async ({ page }) => {
    await venderNoCaixa(page)
    await page.goto('/vendas')
    // As abas de sempre continuam no ar...
    await expect(page.getByRole('button', { name: 'Vendas', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Caixas' })).toBeVisible()
    // ...e a fila fiscal não aparece com FISCAL_ATIVO=false (D7: ocultar é o
    // comportamento de produção; a fila volta a ser testada no T-056 com emissor mockado).
    await expect(page.getByRole('button', { name: 'Fila NFC-e' })).toHaveCount(0)
  })

  test('venda do PDV aparece na aba Vendas com número e valor', async ({ page }) => {
    await venderNoCaixa(page)
    await page.goto('/vendas')
    const linha = page.locator('[data-venda="01-000001"]')
    await expect(linha).toBeVisible()
    await expect(linha).toContainText('R$ 32,90')
    // O resumo por forma de pagamento acompanha a venda concluída.
    await expect(page.getByText('Dinheiro:').locator('..')).toContainText('R$ 32,90')
  })

  test('aba Caixas continua funcionando com o fiscal desligado', async ({ page }) => {
    await venderNoCaixa(page)
    await page.goto('/vendas')
    await expect(page.locator('[data-venda="01-000001"]')).toBeVisible()
    await page.getByRole('button', { name: 'Caixas' }).click()
    // A lista de vendas é da aba Vendas: na aba Caixas a linha não aparece...
    await expect(page.locator('[data-venda="01-000001"]')).toHaveCount(0)
    // ...e voltar para Vendas devolve a lista.
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toBeVisible()
  })

  test('segunda venda segue concluída e a numeração continua', async ({ page }) => {
    await venderNoCaixa(page)
    await ler(page, '7891000000014')
    await pagar(page)
    await novaVenda(page)
    await esperarSincronizado(page)
    await page.goto('/vendas')
    await expect(page.locator('[data-venda="01-000001"]')).toBeVisible()
    await expect(page.locator('[data-venda="01-000002"]')).toContainText('R$ 32,90')
    // "R$ 65,80" aparece no KPI Vendido e no resumo por forma: escopo ao bloco
    // "Dinheiro:" (mesma estrutura que o teste 2 usa), que soma as duas vendas.
    await expect(page.getByText('Dinheiro:').locator('..')).toContainText('R$ 65,80')
  })
})
