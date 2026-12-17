// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TurnstileRef } from './Turnstile'

vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '  chave-publica-teste  ')
const { Turnstile, TURNSTILE_ATIVO, TURNSTILE_SITE_KEY } = await import('./Turnstile')

interface OpcoesRender {
  sitekey: string
  language: string
  theme: string
  callback(token: string): void
  'error-callback'(): void
  'expired-callback'(): void
  'timeout-callback'(): void
}

let renderizar: ReturnType<typeof vi.fn>
let resetarApi: ReturnType<typeof vi.fn>
let remover: ReturnType<typeof vi.fn>
let opcoes: OpcoesRender | undefined

function instalarApi() {
  opcoes = undefined
  renderizar = vi.fn((_elemento: HTMLElement, o: OpcoesRender) => {
    opcoes = o
    return 'widget-1'
  })
  resetarApi = vi.fn()
  remover = vi.fn()
  window.turnstile = { render: renderizar as never, reset: resetarApi as never, remove: remover as never }
}

const scriptInjetado = () => document.querySelector<HTMLScriptElement>('script[data-turnstile]')

beforeEach(() => {
  document.querySelectorAll('script[data-turnstile]').forEach(s => s.remove())
  // Mocks prontos, mas sem API global: cada teste decide se o script já carregou.
  instalarApi()
  delete window.turnstile
})

afterEach(() => {
  cleanup()
  document.querySelectorAll('script[data-turnstile]').forEach(s => s.remove())
  delete window.turnstile
})

describe('Turnstile com site key', () => {
  it('lê e apara a chave pública e liga o widget', () => {
    expect(TURNSTILE_SITE_KEY).toBe('chave-publica-teste')
    expect(TURNSTILE_ATIVO).toBe(true)
  })

  it('injeta o api.js uma única vez e chama render com sitekey, pt-BR e theme auto', async () => {
    const { unmount } = render(
      <>
        <Turnstile aoMudarToken={vi.fn()} />
        <Turnstile aoMudarToken={vi.fn()} />
      </>,
    )
    const script = scriptInjetado()!
    expect(script).toBeTruthy()
    expect(script.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
    expect(document.querySelectorAll('script[data-turnstile]')).toHaveLength(1)
    expect(renderizar).not.toHaveBeenCalled()

    // O script terminou de carregar e disponibilizou a API global
    window.turnstile = { render: renderizar as never, reset: resetarApi as never, remove: remover as never }
    await act(async () => {
      script.dispatchEvent(new Event('load'))
      await Promise.resolve()
    })

    await waitFor(() => expect(renderizar).toHaveBeenCalledTimes(2))
    expect(opcoes).toMatchObject({ sitekey: 'chave-publica-teste', language: 'pt-BR', theme: 'auto' })
    expect(typeof opcoes!.callback).toBe('function')
    expect(typeof opcoes!['error-callback']).toBe('function')
    expect(typeof opcoes!['expired-callback']).toBe('function')
    expect(typeof opcoes!['timeout-callback']).toBe('function')

    // Desmontar e montar outro widget não injeta outro script
    unmount()
    render(<Turnstile aoMudarToken={vi.fn()} />)
    await waitFor(() => expect(renderizar).toHaveBeenCalledTimes(3))
    expect(document.querySelectorAll('script[data-turnstile]')).toHaveLength(1)

    const regiao = screen.getAllByRole('region', { name: 'Verificação de segurança' })
    expect(regiao.length).toBeGreaterThan(0)
    expect(regiao[0].className).toContain('min-h-[72px]')
  })

  it('script que não carrega mostra o aviso sem travar e "Tentar de novo" recarrega', async () => {
    const aoMudar = vi.fn()
    render(<Turnstile aoMudarToken={aoMudar} />)
    const script = scriptInjetado()!
    expect(script).toBeTruthy()

    await act(async () => {
      script.dispatchEvent(new Event('error'))
      await Promise.resolve()
    })

    expect(await screen.findByText('Não foi possível carregar a verificação de segurança. Verifique sua internet e tente novamente.')).toBeTruthy()
    expect(aoMudar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    const novo = scriptInjetado()!
    expect(novo).toBeTruthy()
    expect(novo).not.toBe(script)
    expect(document.querySelectorAll('script[data-turnstile]')).toHaveLength(1)
    expect(screen.queryByText(/Não foi possível carregar a verificação/)).toBeNull()

    // Ao tentar de novo o script carrega e o widget é montado
    window.turnstile = { render: renderizar as never, reset: resetarApi as never, remove: remover as never }
    await act(async () => {
      novo.dispatchEvent(new Event('load'))
      await Promise.resolve()
    })
    await waitFor(() => expect(renderizar).toHaveBeenCalledTimes(1))
  })

  it('callback entrega o token ao pai e limpa os avisos', async () => {
    instalarApi()
    const aoMudar = vi.fn()
    render(<Turnstile aoMudarToken={aoMudar} />)
    expect(renderizar).toHaveBeenCalledTimes(1)

    act(() => opcoes!['expired-callback']())
    expect(screen.getByText('A verificação de segurança expirou. Ela foi renovada — confirme o quadro acima e tente novamente.')).toBeTruthy()

    act(() => opcoes!.callback('token-resolvido'))
    expect(aoMudar).toHaveBeenLastCalledWith('token-resolvido')
    expect(screen.queryByText(/A verificação de segurança expirou/)).toBeNull()
  })

  it('expiração limpa o token, avisa com o texto exato e renova o desafio automaticamente', () => {
    instalarApi()
    const aoMudar = vi.fn()
    render(<Turnstile aoMudarToken={aoMudar} />)

    act(() => opcoes!['expired-callback']())
    expect(aoMudar).toHaveBeenLastCalledWith(null)
    expect(screen.getByText('A verificação de segurança expirou. Ela foi renovada — confirme o quadro acima e tente novamente.')).toBeTruthy()
    expect(resetarApi).toHaveBeenCalledWith('widget-1')
  })

  it('erro do widget limpa o token, mostra o aviso e "Tentar de novo" chama reset', () => {
    instalarApi()
    const aoMudar = vi.fn()
    render(<Turnstile aoMudarToken={aoMudar} />)

    act(() => opcoes!['error-callback']())
    expect(aoMudar).toHaveBeenLastCalledWith(null)
    expect(screen.getByText('Não foi possível carregar a verificação de segurança. Verifique sua internet e tente novamente.')).toBeTruthy()
    expect(resetarApi).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(resetarApi).toHaveBeenCalledWith('widget-1')
    expect(screen.queryByText(/Não foi possível carregar a verificação/)).toBeNull()
  })

  it('timeout do desafio mostra o mesmo aviso de falha e limpa o token', () => {
    instalarApi()
    const aoMudar = vi.fn()
    render(<Turnstile aoMudarToken={aoMudar} />)

    act(() => opcoes!['timeout-callback']())
    expect(aoMudar).toHaveBeenLastCalledWith(null)
    expect(screen.getByText('Não foi possível carregar a verificação de segurança. Verifique sua internet e tente novamente.')).toBeTruthy()
  })

  it('resetar() da ref chama turnstile.reset e limpa o token', () => {
    instalarApi()
    const aoMudar = vi.fn()
    const ref = createRef<TurnstileRef>()
    render(<Turnstile ref={ref} aoMudarToken={aoMudar} />)
    expect(renderizar).toHaveBeenCalledTimes(1)

    act(() => ref.current!.resetar())
    expect(aoMudar).toHaveBeenLastCalledWith(null)
    expect(resetarApi).toHaveBeenCalledWith('widget-1')
  })

  it('resetar() refaz o widget se o reset da API falhar', async () => {
    instalarApi()
    resetarApi.mockImplementationOnce(() => { throw new Error('widget sumiu') })
    const ref = createRef<TurnstileRef>()
    render(<Turnstile ref={ref} aoMudarToken={vi.fn()} />)

    act(() => ref.current!.resetar())
    await waitFor(() => expect(renderizar).toHaveBeenCalledTimes(2))
    expect(remover).not.toHaveBeenCalled()
  })

  it('remove o widget ao desmontar sem quebrar se a API reclamar', () => {
    instalarApi()
    const { unmount } = render(<Turnstile aoMudarToken={vi.fn()} />)
    unmount()
    expect(remover).toHaveBeenCalledWith('widget-1')

    instalarApi()
    remover.mockImplementationOnce(() => { throw new Error('já removido') })
    const segundo = render(<Turnstile aoMudarToken={vi.fn()} />)
    expect(() => segundo.unmount()).not.toThrow()
  })
})
