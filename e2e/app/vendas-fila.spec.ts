import type { Page } from '@playwright/test'
import { abrirCaixa, esperarSincronizado, ler, novaVenda, pagar } from '../apoio/pdv.ts'
import { expect, test, toast } from '../base.ts'

// Fila NFC-e (T-056, destravada pelo T-061): com FISCAL_ATIVO=true a aba "Fila NFC-e"
// aparece em /vendas para todos os papéis; dono/gerente reemitir e resolvem, os demais
// só consultam (papéis cobertos em acesso/equipe-papeis.spec.ts).
//
// EMISSOR MOCKADO / DESLIGADO (TRAVA T-056): o app usa o stub criarEmissorNFCe()
// (configurado=false), que não faz chamada de rede. A guarda de rota abaixo bloqueia
// e registra qualquer tentativa de falar com a NotaaS ou com a Edge Function de
// emissão; o afterEach exige zero chamadas. NUNCA emissor real no CI.
const chamadasAoEmissor: string[] = []

test.beforeEach(async ({ page }) => {
  chamadasAoEmissor.length = 0
  await page.route(/notaas\.com\.br|\/functions\/v1\//i, rota => {
    chamadasAoEmissor.push(rota.request().url())
    return rota.abort('blockedbyclient')
  })
})

test.afterEach(() => {
  expect(chamadasAoEmissor, 'nenhuma chamada ao emissor real/NotaaS no CI (T-056)').toEqual([])
})

const linhaDaFila = (page: Page, rotulo = '01-000001') => page.locator(`[data-fila-venda="${rotulo}"]`)

async function abrirFila(page: Page) {
  await page.goto('/vendas')
  await page.getByRole('button', { name: 'Fila NFC-e' }).click()
}

/** Vende um Glifosato no caixa (mesmo caminho do pdv.spec) e espera a sincronização. */
async function venderNoCaixa(page: Page) {
  await abrirCaixa(page)
  await ler(page, '7891000000014')
  await pagar(page)
  await novaVenda(page)
  await esperarSincronizado(page)
}

test.describe('Fila NFC-e', () => {
  test('venda do PDV entra pendente na fila depois de decidida na Conferência fiscal', async ({ page, supabase, conta }) => {
    // Loja com regime e produtos com NCM: a venda do dia fica "Pronta" para a decisão.
    await supabase.servidor.sql(`update public.lojas set crt = 1 where empresa_id = $1`, [conta.empresaId])
    await supabase.servidor.sql(
      `update public.produtos set ncm = '38089199', cfop = '5102', cst_csosn = '102', origem = 0 where empresa_id = $1`,
      [conta.empresaId],
    )
    await venderNoCaixa(page)

    await page.goto('/fiscal')
    await expect(page.getByRole('heading', { level: 1, name: 'Conferência fiscal' })).toBeVisible()
    const naConferencia = page.locator('section[aria-labelledby="conferencia-dia"] li').filter({ hasText: 'Venda 01-000001' })
    await expect(naConferencia).toContainText('Pronta')
    await naConferencia.getByRole('button', { name: 'Emitir', exact: true }).click()
    await expect(toast(page, 'Venda 01-000001 marcada para emitir.')).toBeVisible()

    // A decisão da loja coloca a venda na Fila NFC-e, ainda pendente (emissor stub).
    await page.goto('/vendas')
    await expect(page.getByRole('button', { name: 'Vendas', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Caixas' })).toBeVisible()
    await page.getByRole('button', { name: 'Fila NFC-e' }).click()
    const linha = linhaDaFila(page)
    await expect(linha).toContainText('01-000001')
    await expect(linha).toContainText('R$ 32,90')
    await expect(linha).toContainText('Nota pendente')
    await expect(page.getByText('1 pendentes · 0 com erro')).toBeVisible()
  })

  test('fila vazia mostra o estado vazio e as abas Vendas e Caixas continuam funcionando', async ({ page }) => {
    await venderNoCaixa(page)
    await page.goto('/vendas')
    const venda = page.locator('[data-venda="01-000001"]')
    await expect(venda).toBeVisible()
    await expect(venda).toContainText('R$ 32,90')
    // O resumo por forma de pagamento acompanha a venda concluída.
    await expect(page.getByText('Dinheiro:').locator('..')).toContainText('R$ 32,90')

    // Sem a decisão "emitir", a venda fica fora da fila: a aba mostra o estado vazio.
    await page.getByRole('button', { name: 'Fila NFC-e' }).click()
    await expect(page.getByText('Sem vendas na fila da NFC-e')).toBeVisible()
    await expect(page.getByText('Todas as notas estão em dia.')).toBeVisible()

    // A lista de vendas é da aba Vendas: na aba Caixas a linha não aparece...
    await page.getByRole('button', { name: 'Caixas' }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toHaveCount(0)
    // ...e voltar para Vendas devolve a lista.
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toBeVisible()
  })

  test('venda com erro mostra o badge e o motivo do erro no detalhe', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await supabase.servidor.sql(
      `update public.vendas set nfce_status = 'erro', nfce_erro = $1, nfce_decisao = 'emitir' where empresa_id = $2 and numero = 1`,
      ['Rejeição 539: duplicidade de NF-e com diferença na chave de acesso', conta.empresaId],
    )
    await abrirFila(page)

    const linha = linhaDaFila(page)
    await expect(linha).toContainText('Nota com erro')
    await expect(page.getByText('0 pendentes · 1 com erro')).toBeVisible()

    await linha.getByRole('button', { name: 'Ver detalhe do erro da venda 01-000001' }).click()
    const detalhe = page.getByRole('dialog', { name: 'Venda 01-000001 · Fila NFC-e' })
    await expect(detalhe).toContainText('Nota com erro')
    await expect(detalhe).toContainText('Motivo do erro')
    await expect(detalhe).toContainText('Rejeição 539: duplicidade de NF-e com diferença na chave de acesso')
    // O detalhe também traz os itens e o total da venda.
    await expect(detalhe).toContainText('R$ 32,90')
    await detalhe.getByRole('button', { name: 'Fechar' }).click()
    await expect(detalhe).toBeHidden()

    // A lista normal de vendas mostra o mesmo estado da nota.
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toContainText('Nota com erro')
  })

  test('Reemitir com o emissor desligado avisa e não muda o status', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await supabase.servidor.sql(`update public.vendas set nfce_decisao = 'emitir' where empresa_id = $1 and numero = 1`, [conta.empresaId])
    await abrirFila(page)

    // O botão global só existe com emissor configurado; o app usa o stub desligado.
    await expect(page.getByRole('button', { name: 'Emitir notas pendentes' })).toHaveCount(0)
    const linha = linhaDaFila(page)
    await expect(linha).toContainText('Nota pendente')

    await linha.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }).click()
    await expect(page.getByText('Integração NFC-e não configurada')).toBeVisible()
    await expect(linha).toContainText('Nota pendente')

    // O mesmo aviso aparece dentro do modal de detalhe (ação de dentro dele).
    await linha.getByRole('button', { name: 'Ver venda 01-000001 na fila da NFC-e' }).click()
    const detalhe = page.getByRole('dialog', { name: 'Venda 01-000001 · Fila NFC-e' })
    await detalhe.getByRole('button', { name: 'Reemitir', exact: true }).click()
    await expect(detalhe.getByText('Integração NFC-e não configurada')).toBeVisible()
    await expect(detalhe).toContainText('Nota pendente')
    await detalhe.getByRole('button', { name: 'Fechar' }).click()
    await expect(linha).toContainText('Nota pendente')
  })

  test('Marcar resolvida com motivo tira a venda da fila', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await supabase.servidor.sql(
      `update public.vendas set nfce_status = 'erro', nfce_erro = $1, nfce_decisao = 'emitir' where empresa_id = $2 and numero = 1`,
      ['Rejeição 204: duplicidade de NF-e', conta.empresaId],
    )
    await abrirFila(page)

    const linha = linhaDaFila(page)
    await expect(linha).toContainText('Nota com erro')
    await linha.getByRole('button', { name: 'Marcar venda 01-000001 como resolvida' }).click()

    const modal = page.getByRole('dialog', { name: 'Marcar venda 01-000001 como resolvida' })
    const confirmar = modal.getByRole('button', { name: 'Marcar como resolvida' })
    await expect(confirmar).toBeDisabled()
    await modal.getByLabel(/Motivo da resolução/).fill('Nota emitida por outro sistema')
    await expect(confirmar).toBeEnabled()
    await confirmar.click()

    await expect(toast(page, 'Venda 01-000001 marcada como resolvida.')).toBeVisible()
    await expect(linhaDaFila(page)).toHaveCount(0)
    await expect(page.getByText('Sem vendas na fila da NFC-e')).toBeVisible()

    // O estado terminal e o motivo ficaram gravados no banco...
    const [resolvida] = await supabase.servidor.sql<{ nfce_status: string; nfce_resolucao: string }>(
      `select nfce_status, nfce_resolucao from public.vendas where empresa_id = $1 and numero = 1`,
      [conta.empresaId],
    )
    expect(resolvida).toEqual({ nfce_status: 'resolvida', nfce_resolucao: 'Nota emitida por outro sistema' })

    // ...e o estado aparece na lista normal de vendas.
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toContainText('Nota resolvida')
  })

  test('segunda venda segue concluída e a numeração continua', async ({ page }) => {
    await venderNoCaixa(page)
    await ler(page, '7891000000014')
    await pagar(page)
    await novaVenda(page)
    await esperarSincronizado(page)
    await page.goto('/vendas')
    await expect(page.getByRole('button', { name: 'Fila NFC-e' })).toBeVisible()
    await expect(page.locator('[data-venda="01-000001"]')).toBeVisible()
    await expect(page.locator('[data-venda="01-000002"]')).toContainText('R$ 32,90')
    // "R$ 65,80" aparece no KPI Vendido e no resumo por forma: escopo ao bloco
    // "Dinheiro:" (mesma estrutura que o teste da fila vazia usa), que soma as duas vendas.
    await expect(page.getByText('Dinheiro:').locator('..')).toContainText('R$ 65,80')
  })
})
