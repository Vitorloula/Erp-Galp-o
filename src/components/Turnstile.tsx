import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Aviso } from './ui'

/** Chave pública do widget (Cloudflare → Turnstile). Vazia = captcha desligado. */
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim()
export const TURNSTILE_ATIVO = TURNSTILE_SITE_KEY !== ''

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const ESPERA_SCRIPT_MS = 15_000

interface OpcoesRender {
  sitekey: string
  language: string
  theme: string
  callback(token: string): void
  'error-callback'(): void
  'expired-callback'(): void
  'timeout-callback'(): void
}

interface TurnstileAPI {
  render(elemento: HTMLElement, opcoes: OpcoesRender): string
  reset(id?: string): void
  remove(id?: string): void
}

declare global {
  interface Window {
    turnstile?: TurnstileAPI
  }
}

export interface TurnstileRef {
  /** Renova o desafio e limpa o token atual (uso único no Supabase). */
  resetar(): void
}

let carregamento: Promise<void> | null = null

/** Injeta o script do Cloudflare uma única vez; chamadas seguintes reaproveitam a mesma promessa. */
function carregarScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (carregamento) return carregamento
  carregamento = new Promise<void>((resolver, rejeitar) => {
    const antigo = document.querySelector<HTMLScriptElement>('script[data-turnstile]')
    if (antigo?.dataset.falhou === '1') antigo.remove()
    const script = document.querySelector<HTMLScriptElement>('script[data-turnstile]') ?? document.createElement('script')
    let prazo: ReturnType<typeof setTimeout> | undefined
    const concluir = (erro?: Error) => {
      if (prazo) clearTimeout(prazo)
      script.removeEventListener('load', aoCarregar)
      script.removeEventListener('error', aoFalhar)
      carregamento = null
      if (erro) {
        script.dataset.falhou = '1'
        rejeitar(erro)
      } else {
        resolver()
      }
    }
    const aoCarregar = () => (window.turnstile ? concluir() : concluir(new Error('Verificação de segurança indisponível.')))
    const aoFalhar = () => concluir(new Error('Não foi possível carregar a verificação de segurança.'))
    script.addEventListener('load', aoCarregar)
    script.addEventListener('error', aoFalhar)
    if (!script.parentNode) {
      script.src = SCRIPT_URL
      script.async = true
      script.defer = true
      script.dataset.turnstile = '1'
      document.head.appendChild(script)
    }
    prazo = setTimeout(aoFalhar, ESPERA_SCRIPT_MS)
  })
  return carregamento
}

/**
 * Widget do Cloudflare Turnstile (managed, em português). Sem `VITE_TURNSTILE_SITE_KEY`
 * não renderiza nada e não carrega o script: o login fica idêntico ao de antes.
 */
export function Turnstile({ aoMudarToken, ref }: { aoMudarToken: (token: string | null) => void; ref?: Ref<TurnstileRef> }) {
  const caixa = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const avisar = useRef(aoMudarToken)
  const [falhou, setFalhou] = useState(false)
  const [expirou, setExpirou] = useState(false)

  useEffect(() => {
    avisar.current = aoMudarToken
  })

  const montar = useCallback(() => {
    if (!window.turnstile || !caixa.current || widget.current) return
    widget.current = window.turnstile.render(caixa.current, {
      sitekey: TURNSTILE_SITE_KEY,
      language: 'pt-BR',
      theme: 'auto',
      callback: token => {
        setFalhou(false)
        setExpirou(false)
        avisar.current(token)
      },
      'error-callback': () => {
        avisar.current(null)
        setFalhou(true)
      },
      'expired-callback': () => {
        avisar.current(null)
        setExpirou(true)
        if (window.turnstile && widget.current) window.turnstile.reset(widget.current)
      },
      'timeout-callback': () => {
        avisar.current(null)
        setFalhou(true)
      },
    })
  }, [])

  useEffect(() => {
    if (!TURNSTILE_ATIVO) return
    let ativo = true
    const carregar = () => {
      carregarScript().then(
        () => { if (ativo) montar() },
        () => { if (ativo) setFalhou(true) },
      )
    }
    if (window.turnstile) montar()
    else carregar()
    return () => {
      ativo = false
      if (window.turnstile && widget.current) {
        try {
          window.turnstile.remove(widget.current)
        } catch {
          // O widget já pode ter sido removido pelo próprio Cloudflare.
        }
      }
      widget.current = null
    }
  }, [montar])

  const resetar = useCallback(() => {
    if (!TURNSTILE_ATIVO) return
    avisar.current(null)
    setFalhou(false)
    setExpirou(false)
    if (window.turnstile && widget.current) {
      try {
        window.turnstile.reset(widget.current)
        return
      } catch {
        widget.current = null
      }
    }
    // Script ainda não carregou (ou falhou): tenta de novo sem recarregar a página.
    carregarScript().then(montar, () => setFalhou(true))
  }, [montar])

  useImperativeHandle(ref, () => ({ resetar }), [resetar])

  if (!TURNSTILE_ATIVO) return null

  return (
    <div className="space-y-2">
      {falhou && (
        <Aviso tom="erro">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1">Não foi possível carregar a verificação de segurança. Verifique sua internet e tente novamente.</p>
            <button type="button" className="btn btn-secundario" onClick={resetar}>Tentar de novo</button>
          </div>
        </Aviso>
      )}
      {expirou && !falhou && (
        <Aviso tom="alerta">A verificação de segurança expirou. Ela foi renovada — confirme o quadro acima e tente novamente.</Aviso>
      )}
      <div role="region" aria-label="Verificação de segurança" className="min-h-[72px] w-full overflow-hidden rounded-botao bg-papel">
        <div ref={caixa} className="w-full" />
      </div>
    </div>
  )
}
