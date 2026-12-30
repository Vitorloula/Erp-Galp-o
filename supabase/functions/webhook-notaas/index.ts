/**
 * Edge Function webhook-notaas (Supabase, server-side) — P4 do T-048.
 *
 * Endpoint público para os webhooks da NotaaS (deploy com --no-verify-jwt:
 * a autenticação é o HMAC X-Notaas-Signature conferido contra o segredo do
 * endpoint, nunca um JWT de usuário do ERP).
 *
 * Segredos server-side (Supabase Edge Functions secrets / runtime):
 *   NOTAAS_WEBHOOK_SECRET_DEV  segredo configurado no endpoint de webhook
 *                              (fallback: NOTAAS_WEBHOOK_SECRET)
 *   SUPABASE_URL               injetado pelo runtime do Supabase
 *   SUPABASE_SERVICE_ROLE_KEY  injetado pelo runtime do Supabase (nunca no cliente)
 *
 * Sem segredo/banco responde "nao_configurado" sem tocar em nada.
 * Nenhuma variável pública de build do frontend é lida aqui.
 */
import { BancoWebhookHttp, type BancoWebhookFiscal } from './banco.ts'
import { criarHandler } from './handler.ts'

const env = (nome: string) => (Deno.env.get(nome) ?? '').trim()

const webhookSecret = env('NOTAAS_WEBHOOK_SECRET_DEV') || env('NOTAAS_WEBHOOK_SECRET')
const supabaseUrl = env('SUPABASE_URL')
const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')

let banco: BancoWebhookFiscal | null = null
if (supabaseUrl && serviceRoleKey) {
  banco = new BancoWebhookHttp({ url: supabaseUrl, serviceRoleKey })
}

Deno.serve(criarHandler({ banco, webhookSecret }))
