// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnstileRef } from './Turnstile'

vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')
const { Turnstile, TURNSTILE_ATIVO, TURNSTILE_SITE_KEY } = await import('./Turnstile')

afterEach(cleanup)

describe('Turnstile sem site key', () => {
  it('fica desligado e não renderiza nada nem injeta script', () => {
    expect(TURNSTILE_ATIVO).toBe(false)
    expect(TURNSTILE_SITE_KEY).toBe('')

    const aoMudar = vi.fn()
    const ref = createRef<TurnstileRef>()
    const { container } = render(<Turnstile ref={ref} aoMudarToken={aoMudar} />)

    expect(container.innerHTML).toBe('')
    expect(document.querySelector('script[data-turnstile]')).toBeNull()
    expect(document.querySelectorAll('script').length).toBe(0)

    // Mesmo que alguém peça reset, nada é carregado e nenhum token muda
    act(() => ref.current!.resetar())
    expect(document.querySelector('script[data-turnstile]')).toBeNull()
    expect(aoMudar).not.toHaveBeenCalled()
  })
})
