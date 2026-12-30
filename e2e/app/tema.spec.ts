import type { Page } from '@playwright/test'
import { expect, test } from '../base.ts'

const FUNDO_CLARO = 'rgb(245, 243, 238)'
const FUNDO_ESCURO = 'rgb(23, 21, 18)'
const PAPEL_CLARO = 'rgb(255, 255, 255)'
const PAPEL_ESCURO = 'rgb(32, 30, 26)'

function paraRgb(valor: string): [number, number, number] {
  const v = valor.trim().toLowerCase()
  if (v.startsWith('#')) {
    const h = v.slice(1)
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
  }
  const m = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (!m) throw new Error(`cor não reconhecida: ${valor}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function luminancia([r, g, b]: [number, number, number]) {
  const canal = (c: number) => {
    const x = c / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b)
}

function contraste(frente: string, fundo: string) {
  const [a, b] = [luminancia(paraRgb(frente)), luminancia(paraRgb(fundo))].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
}

async function tokensDaRaiz(page: Page, nomes: string[]) {
  return page.evaluate(lista => {
    const s = getComputedStyle(document.documentElement)
    return Object.fromEntries(lista.map(n => [n, s.getPropertyValue(n).trim()]))
  }, nomes)
}

async function abrirAparencia(page: Page) {
  await page.goto('/mais')
  const grupo = page.getByRole('group', { name: 'Tema da interface' })
  await expect(grupo).toBeVisible()
  return grupo
}

test.describe('Modo escuro', () => {
  test('padrão automático respeita o esquema do aparelho', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/painel')
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(FUNDO_ESCURO)
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#171512')
    // Escolha "automático" não grava preferência fixa no aparelho.
    expect(await page.evaluate(() => localStorage.getItem('ponto-tema'))).toBeNull()

    await page.emulateMedia({ colorScheme: 'light' })
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'claro')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(FUNDO_CLARO)
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#FAFAF8')
  })

  test('escolher Escuro em Mais aplica na hora, persiste sem flash e alterna 20x sem perder estado', async ({ page }) => {
    const grupo = await abrirAparencia(page)
    await page.evaluate(() => {
      ;(window as unknown as { __marcaDaPagina?: number }).__marcaDaPagina = 42
    })

    // 20 trocas rápidas: sem reload, sem perder o estado da página.
    for (let i = 0; i < 20; i++) {
      await grupo.getByRole('button', { name: i % 2 === 0 ? 'Escuro' : 'Claro', exact: true }).click()
    }
    expect(await page.evaluate(() => (window as unknown as { __marcaDaPagina?: number }).__marcaDaPagina)).toBe(42)
    await grupo.getByRole('button', { name: 'Escuro', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(FUNDO_ESCURO)
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#171512')
    await expect(grupo.getByRole('button', { name: 'Escuro', exact: true })).toHaveAttribute('aria-current', 'true')
    expect(await page.evaluate(() => localStorage.getItem('ponto-tema'))).toBe('"escuro"')

    // Recarrega: o script inline do <head> aplica o tema antes do bundle.
    const scriptNoHead = await page.evaluate(() => document.head.querySelector('script:not([src])')?.textContent ?? '')
    expect(scriptNoHead).toContain("localStorage.getItem('ponto-tema')")
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(FUNDO_ESCURO)
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#171512')
    // A preferência continua marcada na tela de Aparência.
    const grupoDepois = page.getByRole('group', { name: 'Tema da interface' })
    await expect(grupoDepois.getByRole('button', { name: 'Escuro', exact: true })).toHaveAttribute('aria-current', 'true')
  })

  test('contraste AA dos pares críticos no escuro', async ({ page }) => {
    const grupo = await abrirAparencia(page)
    await grupo.getByRole('button', { name: 'Escuro', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')

    const tokens = await tokensDaRaiz(page, [
      '--color-texto',
      '--color-texto-2',
      '--color-texto-3',
      '--color-papel',
      '--color-chao',
      '--color-alerta',
      '--color-alerta-fundo',
      '--color-erro',
      '--color-erro-fundo',
      '--color-info',
      '--color-info-fundo',
      '--color-marca',
      '--color-marca-escura',
      '--color-sucesso-fundo',
      '--color-sinal',
      '--color-sobre-sinal',
    ])
    const pares: [string, string][] = [
      ['--color-texto', '--color-papel'],
      ['--color-texto', '--color-chao'],
      ['--color-texto-2', '--color-papel'],
      ['--color-texto-2', '--color-chao'],
      ['--color-texto-3', '--color-papel'],
      ['--color-alerta', '--color-alerta-fundo'],
      ['--color-erro', '--color-erro-fundo'],
      ['--color-info', '--color-info-fundo'],
      ['--color-marca', '--color-papel'],
      ['--color-marca-escura', '--color-papel'],
      ['--color-marca-escura', '--color-sucesso-fundo'],
      ['--color-sobre-sinal', '--color-sinal'],
    ]
    for (const [frente, fundo] of pares) {
      const r = contraste(tokens[frente], tokens[fundo])
      expect(r, `${frente} sobre ${fundo} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }

    // Componentes reais: botão primário inverte (chalk com texto papel) e o item ativo do menu é legível.
    // A cor de fundo do botão tem transição de 150 ms ao trocar o tema; espera assentar.
    await expect
      .poll(async () => page.locator('.btn-primario').first().evaluate(el => getComputedStyle(el).backgroundColor))
      .toBe('rgb(242, 239, 233)')
    const botao = await page.locator('.btn-primario').first().evaluate(el => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, cor: s.color }
    })
    expect(botao.bg).toBe('rgb(242, 239, 233)')
    expect(botao.cor).toBe(PAPEL_ESCURO)
    expect(contraste(botao.bg, botao.cor)).toBeGreaterThanOrEqual(4.5)
  })

  test('FAB, barra do topo e menu usam tokens (sem bg-white/text-white)', async ({ page }) => {
    await page.goto('/painel')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    const classesProibidas = /(^|\s)(bg-white|text-white|bg-black|text-black|bg-slate-\d+|text-slate-\d+)(\/\d+)?(\s|$)/
    const inspecionar = () =>
      page.evaluate(() => {
        const alvos = ['aside', 'header', 'nav.pb-seguro', '.fab-movimentar', '.btn-primario']
        return alvos.map(sel => {
          const el = document.querySelector<HTMLElement>(sel)
          if (!el) return { sel, ausente: true }
          const s = getComputedStyle(el)
          return {
            sel,
            ausente: false,
            classes: el.getAttribute('class') ?? '',
            bg: s.backgroundColor,
            cor: s.color,
          }
        })
      })

    const claro = await inspecionar()
    for (const a of claro) {
      if (a.ausente) continue
      expect(a.classes, `${a.sel} não pode usar classe de cor crua`).not.toMatch(classesProibidas)
    }
    const pegar = (lista: typeof claro, sel: string) => lista.find(a => a.sel === sel)!
    expect(pegar(claro, 'aside').bg).toBe(PAPEL_CLARO)
    expect(pegar(claro, 'header').bg).toBe(PAPEL_CLARO)
    expect(pegar(claro, 'nav.pb-seguro').classes).toContain('bg-papel/95')
    expect(pegar(claro, '.fab-movimentar').bg).toBe('rgb(23, 23, 23)')
    expect(pegar(claro, '.fab-movimentar').cor).toBe('rgb(244, 197, 66)')

    // Nenhum elemento da tela carrega as classes cruas que travavam o tema.
    const cruas = await page.evaluate(() =>
      document.querySelectorAll('[class*="bg-white"], [class*="text-white"], [class*="bg-black"], [class*="text-black"], [class*="bg-slate-"], [class*="text-slate-"]').length,
    )
    expect(cruas).toBe(0)

    const grupo = await abrirAparencia(page)
    await grupo.getByRole('button', { name: 'Escuro', exact: true }).click()
    await page.goto('/painel')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const escuro = await inspecionar()
    for (const a of escuro) {
      if (a.ausente) continue
      expect(a.classes, `${a.sel} não pode usar classe de cor crua`).not.toMatch(classesProibidas)
    }
    expect(pegar(escuro, 'aside').bg).toBe(PAPEL_ESCURO)
    expect(pegar(escuro, 'header').bg).toBe(PAPEL_ESCURO)
    expect(pegar(escuro, 'nav.pb-seguro').classes).toContain('bg-papel/95')
    expect(pegar(escuro, 'nav.pb-seguro').bg).not.toBe(pegar(claro, 'nav.pb-seguro').bg)
    expect(pegar(escuro, '.fab-movimentar').bg).toBe('rgb(244, 197, 66)')
    expect(pegar(escuro, '.fab-movimentar').cor).toBe('rgb(23, 23, 23)')
  })

  test('impressão do cupom continua clara mesmo com o tema escuro', async ({ page }) => {
    const grupo = await abrirAparencia(page)
    await grupo.getByRole('button', { name: 'Escuro', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')

    await page.emulateMedia({ media: 'print' })
    const impressao = await page.evaluate(() => {
      const cupom = document.createElement('div')
      cupom.className = 'cupom-impressao'
      cupom.textContent = 'CUPOM DE TESTE'
      document.body.appendChild(cupom)
      const sHtml = getComputedStyle(document.documentElement)
      const sBody = getComputedStyle(document.body)
      const sCupom = getComputedStyle(cupom)
      const res = {
        htmlBg: sHtml.backgroundColor,
        bodyBg: sBody.backgroundColor,
        bodyCor: sBody.color,
        cupomDisplay: sCupom.display,
        cupomCor: sCupom.color,
        cupomBg: sCupom.backgroundColor,
        rootDisplay: getComputedStyle(document.getElementById('root')!).display,
      }
      cupom.remove()
      return res
    })
    expect(impressao.htmlBg).toBe('rgb(255, 255, 255)')
    expect(impressao.bodyBg).toBe('rgb(255, 255, 255)')
    expect(impressao.bodyCor).toBe('rgb(0, 0, 0)')
    expect(impressao.cupomDisplay).toBe('block')
    expect(impressao.cupomCor).toBe('rgb(0, 0, 0)')
    expect(impressao.cupomBg).toBe('rgb(255, 255, 255)')
    expect(impressao.rootDisplay).toBe('none')

    await page.emulateMedia({ media: 'screen' })
    const naTela = await page.evaluate(() => {
      const cupom = document.createElement('div')
      cupom.className = 'cupom-impressao'
      document.body.appendChild(cupom)
      const d = getComputedStyle(cupom).display
      cupom.remove()
      return d
    })
    expect(naTela).toBe('none')
  })
})
