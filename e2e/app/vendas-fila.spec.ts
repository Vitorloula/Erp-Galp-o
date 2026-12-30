import type { Page } from '@playwright/test'
import type { SupabaseLocal } from '../../servidor-local/supabase-local.ts'
import { abrirCaixa, esperarSincronizado, ler, novaVenda, pagar } from '../apoio/pdv.ts'
import { expect, test, toast } from '../base.ts'

// Fila NFC-e (T-056/T-061/T-062): com FISCAL_ATIVO=true a aba "Fila NFC-e"
// aparece em /vendas para todos os papéis; dono/gerente emitem a fila e
// reemitem/resolvem, os demais só consultam (mesmo gate em acesso/equipe-papeis).
//
// WIRE T-062: o app chama a Edge Function emissor-fiscal com o JWT da sessão.
// TRAVA T-056 MANTIDA: a rota da Edge Function é respondida LOCALMENTE
// (page.route fulfill com as respostas do emissor); a guarda bloqueia e registra
// qualquer tentativa de falar com a NotaaS ou com qualquer Edge Function fora do
// mock; o afterEach exige ZERO chamadas reais. NUNCA emissor real no CI.
//
// FIXTURE DE HOMOLOGAÇÃO (autorização do dono, seq 703; plano T-062): a
// classificação abaixo é DADO de teste, plantado via SQL no banco local do e2e.
// NCM/CFOP/CST são marcadores "TESTE" (nenhum valor fiscal real, fácil de trocar
// quando o contador entregar a matriz). Nada disso vive no código do app.
const FIXTURE_HOMOLOGACAO = { ncm: 'TESTE-NCM', cfop: 'TESTE-CFOP', cst_csosn: 'TESTE-CST', origem: 0 } as const

async function plantarFixtureHomologacao(servidor: SupabaseLocal, empresaId: string) {
  await servidor.sql(`update public.lojas set crt = 1 where empresa_id = $1`, [empresaId])
  await servidor.sql(
    `update public.produtos set ncm = $1, cfop = $2, cst_csosn = $3, origem = $4 where empresa_id = $5`,
    [FIXTURE_HOMOLOGACAO.ncm, FIXTURE_HOMOLOGACAO.cfop, FIXTURE_HOMOLOGACAO.cst_csosn, FIXTURE_HOMOLOGACAO.origem, empresaId],
  )
}

const chamadasReais: string[] = []

interface ChamadaEmissor {
  url: string
  authorization: string
  corpo: Record<string, unknown>
}

interface RespostaMock {
  status: number
  corpo: Record<string, unknown>
}

const chamadasEmissor: ChamadaEmissor[] = []
let responderEmissor: (chamada: ChamadaEmissor) => RespostaMock | Promise<RespostaMock>

test.beforeEach(async ({ page }) => {
  chamadasReais.length = 0
  chamadasEmissor.length = 0
  responderEmissor = () => ({ status: 202, corpo: { status: 'pendente', invoice_id: 'mock-invoice-1', situacao: 'queued' } })

  // Guarda T-056: NotaaS e qualquer Edge Function fora do mock são bloqueadas e registradas.
  await page.route(/notaas\.com\.br|\/functions\/v1\//i, rota => {
    chamadasReais.push(rota.request().url())
    return rota.abort('blockedbyclient')
  })
  // Mock local do emissor-fiscal. Registrado DEPOIS da guarda: no Playwright as
  // rotas de página rodam em ordem reversa de registro, então esta vence para a URL exata.
  await page.route('**/functions/v1/emissor-fiscal', async rota => {
    const req = rota.request()
    const chamada: ChamadaEmissor = {
      url: req.url(),
      authorization: req.headers()['authorization'] ?? '',
      corpo: (req.postDataJSON() ?? {}) as Record<string, unknown>,
    }
    chamadasEmissor.push(chamada)
    const resposta = await responderEmissor(chamada)
    return rota.fulfill({
      status: resposta.status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(resposta.corpo),
    })
  })
})

test.afterEach(() => {
  expect(chamadasReais, 'nenhuma chamada real ao emissor/NotaaS no CI (T-056)').toEqual([])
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

async function decidirEmitirNoBanco(servidor: SupabaseLocal, empresaId: string, numero = 1) {
  await servidor.sql(`update public.vendas set nfce_decisao = 'emitir' where empresa_id = $1 and numero = $2`, [empresaId, numero])
}

async function idDaVenda(servidor: SupabaseLocal, empresaId: string, numero = 1): Promise<string> {
  const [linha] = await servidor.sql<{ id: string }>(`select id from public.vendas where empresa_id = $1 and numero = $2`, [empresaId, numero])
  expect(linha?.id, `venda ${numero} no banco`).toBeTruthy()
  return linha.id
}

/** Confere o contrato do wire: chamada ao emissor-fiscal mockado, com JWT da sessão e sem segredo. */
function conferirChamadaEmissor(chamada: ChamadaEmissor | undefined, origemId: string) {
  expect(chamada, 'chamada à Edge Function emissor-fiscal mockada').toBeTruthy()
  expect(chamada!.url).toContain('/functions/v1/emissor-fiscal')
  // O JWT do usuário (três partes separadas por ponto), nunca a chave anon do servidor local.
  expect(chamada!.authorization).toMatch(/^Bearer\s+\S+\.\S+\.\S+$/)
  expect(chamada!.authorization).not.toContain('chave-anon')
  expect(chamada!.corpo).toEqual({ acao: 'emitir', origem: 'venda', origem_id: origemId })
  // Nenhuma chave de provedor/segredo sai do cliente.
  expect(JSON.stringify(chamada!.corpo)).not.toMatch(/ntaas|api_key|service_role|secret/i)
}

test.describe('Fila NFC-e', () => {
  test('venda do PDV entra pendente na fila depois de decidida na Conferência fiscal', async ({ page, supabase, conta }) => {
    // Fixture de homologação (dado): regime e classificação TESTE deixam a venda "Pronta".
    await plantarFixtureHomologacao(supabase.servidor, conta.empresaId)
    await venderNoCaixa(page)

    await page.goto('/fiscal')
    await expect(page.getByRole('heading', { level: 1, name: 'Conferência fiscal' })).toBeVisible()
    const naConferencia = page.locator('section[aria-labelledby="conferencia-dia"] li').filter({ hasText: 'Venda 01-000001' })
    await expect(naConferencia).toContainText('Pronta')
    await naConferencia.getByRole('button', { name: 'Emitir', exact: true }).click()
    await expect(toast(page, 'Venda 01-000001 marcada para emitir.')).toBeVisible()

    // A decisão da loja coloca a venda na Fila NFC-e, ainda pendente; o dono
    // logado vê o botão global (D-9: só com emissor configurado).
    await page.goto('/vendas')
    await expect(page.getByRole('button', { name: 'Emitir notas pendentes' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Vendas', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Caixas' })).toBeVisible()
    await page.getByRole('button', { name: 'Fila NFC-e' }).click()
    const linha = linhaDaFila(page)
    await expect(linha).toContainText('01-000001')
    await expect(linha).toContainText('R$ 32,90')
    await expect(linha).toContainText('Nota pendente')
    await expect(page.getByText('1 pendentes · 0 com erro')).toBeVisible()
    // Decidir na Conferência não chama a rede: a nota só entra na fila.
    expect(chamadasEmissor).toHaveLength(0)
  })

  test('Emitir notas pendentes chama o emissor mockado com o JWT da sessão e mantém a venda pendente no 202', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await decidirEmitirNoBanco(supabase.servidor, conta.empresaId)
    await abrirFila(page)

    const linha = linhaDaFila(page)
    await expect(linha).toContainText('Nota pendente')
    responderEmissor = () => ({
      status: 202,
      corpo: { status: 'pendente', invoice_id: 'mock-invoice-1', situacao: 'queued' },
    })

    await page.getByRole('button', { name: 'Emitir notas pendentes' }).click()
    await expect(page.getByText('0 nota(s) emitida(s), 1 em processamento, 0 com erro.')).toBeVisible()
    await expect(linha).toContainText('Nota pendente')
    await expect(page.getByText('1 pendentes · 0 com erro')).toBeVisible()

    const vendaId = await idDaVenda(supabase.servidor, conta.empresaId)
    expect(chamadasEmissor).toHaveLength(1)
    conferirChamadaEmissor(chamadasEmissor[0], vendaId)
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
    expect(chamadasEmissor).toHaveLength(0)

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
    expect(chamadasEmissor).toHaveLength(0)
  })

  test('Reemitir pela linha chama o emissor mockado e mostra a nota emitida com chave e QR no detalhe', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await decidirEmitirNoBanco(supabase.servidor, conta.empresaId)
    await abrirFila(page)

    const chave = '35261212345678000199650010000001231000001234'
    const qrcode = `https://sefaz.example/consulta?p=${chave}`
    responderEmissor = async chamada => {
      // O servidor real grava o resultado fiscal (service_role); o mock replica esse efeito no banco local.
      await supabase.servidor.sql(
        `update public.vendas set nfce_status = 'emitida', nfce_chave = $1, nfce_qrcode = $2, nfce_erro = null where id = $3`,
        [chave, qrcode, chamada.corpo.origem_id],
      )
      return {
        status: 200,
        corpo: { status: 'emitida', invoice_id: 'mock-invoice-1', chave, protocolo: '135260000000001', qrcode },
      }
    }

    const linha = linhaDaFila(page)
    await expect(linha).toContainText('Nota pendente')
    await linha.getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }).click()

    await expect(toast(page, 'Nota da venda 01-000001 emitida.')).toBeVisible()
    await expect(linhaDaFila(page)).toHaveCount(0)
    await expect(page.getByText('Sem vendas na fila da NFC-e')).toBeVisible()

    const vendaId = await idDaVenda(supabase.servidor, conta.empresaId)
    expect(chamadasEmissor).toHaveLength(1)
    conferirChamadaEmissor(chamadasEmissor[0], vendaId)

    // A lista normal de vendas mostra o badge e o detalhe traz chave/QR gravados pelo servidor.
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toContainText('Nota emitida')
    await page.locator('[data-venda="01-000001"]').click()
    const detalhe = page.getByRole('dialog', { name: 'Venda 01-000001' })
    await expect(detalhe).toContainText('Nota emitida')
    await expect(detalhe).toContainText(`Chave: ${chave}`)
    await expect(detalhe.getByRole('link', { name: 'Consultar nota (QR Code)' })).toHaveAttribute('href', qrcode)
  })

  test('Reemitir pelo detalhe com rejeição do emissor grava o motivo e mostra a nota com erro', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await decidirEmitirNoBanco(supabase.servidor, conta.empresaId)
    await abrirFila(page)

    const motivo = 'Rejeição 539: duplicidade de NF-e com diferença na chave de acesso'
    responderEmissor = async chamada => {
      await supabase.servidor.sql(
        `update public.vendas set nfce_status = 'erro', nfce_erro = $1, nfce_chave = null, nfce_qrcode = null where id = $2`,
        [motivo, chamada.corpo.origem_id],
      )
      return { status: 200, corpo: { status: 'rejeitada', invoice_id: 'mock-invoice-1', motivo } }
    }

    const linha = linhaDaFila(page)
    await linha.getByRole('button', { name: 'Ver venda 01-000001 na fila da NFC-e' }).click()
    const detalheFila = page.getByRole('dialog', { name: 'Venda 01-000001 · Fila NFC-e' })
    await expect(detalheFila).toContainText('Nota pendente')
    await detalheFila.getByRole('button', { name: 'Reemitir', exact: true }).click()

    await expect(toast(page, 'Falha ao reemitir a nota da venda 01-000001.')).toBeVisible()
    await expect(detalheFila).toBeHidden()
    await expect(linhaDaFila(page)).toContainText('Nota com erro')
    await expect(page.getByText('0 pendentes · 1 com erro')).toBeVisible()

    const vendaId = await idDaVenda(supabase.servidor, conta.empresaId)
    expect(chamadasEmissor).toHaveLength(1)
    conferirChamadaEmissor(chamadasEmissor[0], vendaId)

    await linhaDaFila(page).getByRole('button', { name: 'Ver detalhe do erro da venda 01-000001' }).click()
    const detalheErro = page.getByRole('dialog', { name: 'Venda 01-000001 · Fila NFC-e' })
    await expect(detalheErro).toContainText('Nota com erro')
    await expect(detalheErro).toContainText('Motivo do erro')
    await expect(detalheErro).toContainText(motivo)
    await expect(detalheErro).toContainText('R$ 32,90')

    // A lista normal de vendas reflete o mesmo estado da nota.
    await detalheErro.getByRole('button', { name: 'Fechar' }).click()
    await page.getByRole('button', { name: 'Vendas', exact: true }).click()
    await expect(page.locator('[data-venda="01-000001"]')).toContainText('Nota com erro')
  })

  test('Reemitir com pré-requisito pendente (422) mostra o motivo e mantém a venda pendente', async ({ page, supabase, conta }) => {
    await venderNoCaixa(page)
    await decidirEmitirNoBanco(supabase.servidor, conta.empresaId)
    await abrirFila(page)

    responderEmissor = () => ({
      status: 422,
      corpo: {
        status: 'rejeitada',
        erro: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.',
        pendencias: ['Informe o CNPJ da loja.', 'Informe a inscrição estadual (ou ISENTO).'],
      },
    })

    await linhaDaFila(page).getByRole('button', { name: 'Reemitir NFC-e da venda 01-000001' }).click()
    await expect(page.getByText(/Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir\./)).toBeVisible()
    await expect(page.getByText(/Informe o CNPJ da loja\./)).toBeVisible()
    await expect(page.getByText(/Informe a inscrição estadual \(ou ISENTO\)\./)).toBeVisible()
    // O 422 do servidor acontece antes de qualquer tentativa: a nota segue pendente.
    await expect(linhaDaFila(page)).toContainText('Nota pendente')
    await expect(page.getByText('1 pendentes · 0 com erro')).toBeVisible()

    const vendaId = await idDaVenda(supabase.servidor, conta.empresaId)
    expect(chamadasEmissor).toHaveLength(1)
    conferirChamadaEmissor(chamadasEmissor[0], vendaId)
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
    // Resolver é decisão local do operador: não chama o emissor.
    expect(chamadasEmissor).toHaveLength(0)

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
    expect(chamadasEmissor).toHaveLength(0)
  })
})
