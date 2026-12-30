import { describe, expect, it } from 'vitest'
import type { Env } from '../env'
import { verificarAssinatura } from './verify'

async function assinatura(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  const hex = [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `sha256=${hex}`
}

describe('assinatura do webhook Meta', () => {
  it('rejeita quando assinatura ou segredo não existem', async () => {
    const body = '{"object":"whatsapp_business_account"}'
    const semHeader = new Request('https://worker.example.invalid/webhook/test')
    const comHeader = new Request('https://worker.example.invalid/webhook/test', {
      headers: { 'x-hub-signature-256': 'sha256=abc' },
    })

    await expect(verificarAssinatura(semHeader, { META_APP_SECRET: 'secret' } as Env, body)).resolves.toBe(false)
    await expect(verificarAssinatura(comHeader, { META_APP_SECRET: '' } as Env, body)).resolves.toBe(false)
  })

  it('aceita somente HMAC correto para o corpo recebido', async () => {
    const body = '{"object":"whatsapp_business_account"}'
    const secret = 'secret-de-teste'
    const sig = await assinatura(secret, body)
    const request = new Request('https://worker.example.invalid/webhook/test', {
      headers: { 'x-hub-signature-256': sig },
    })
    const invalida = new Request('https://worker.example.invalid/webhook/test', {
      headers: { 'x-hub-signature-256': `${sig.slice(0, -1)}0` },
    })

    await expect(verificarAssinatura(request, { META_APP_SECRET: secret } as Env, body)).resolves.toBe(true)
    await expect(verificarAssinatura(invalida, { META_APP_SECRET: secret } as Env, body)).resolves.toBe(false)
  })
})
