/**
 * Edge Function webhook-cobranca (Supabase, server-side) — passo A2 do T-034.
 *
 * Endpoint público para os eventos de pagamento do Asaas (deploy com
 * --no-verify-jwt: a autenticação é o header asaas-access-token conferido
 * contra ASAAS_WEBHOOK_TOKEN, nunca um JWT de usuário do ERP).
 *
 * Segredos server-side (Supabase Edge Functions secrets / runtime):
 *   ASAAS_API_KEY             chave do Asaas (revalidação na API; sandbox agora)
 *   ASAAS_WEBHOOK_TOKEN       authToken configurado no webhook do Asaas
 *   ASAAS_BASE_URL            opcional; padrão https://api-sandbox.asaas.com/v3
 *   SUPABASE_URL              injetado pelo runtime do Supabase
 *   SUPABASE_SERVICE_ROLE_KEY injetado pelo runtime do Supabase (nunca no cliente)
 *
 * Nenhuma variável pública de build do frontend é lida aqui; sem ASAAS_API_KEY
 * (ou sem token/banco) o handler responde "nao_configurado" sem tocar em nada.
 */
import { ClienteAsaasHttp, type ClienteAsaas } from './asaas.ts'
import { BancoWebhookHttp, type BancoWebhook } from './banco.ts'
import { criarHandler } from './handler.ts'

const env = (nome: string) => (Deno.env.get(nome) ?? '').trim()

const apiKey = env('ASAAS_API_KEY')
const baseUrl = env('ASAAS_BASE_URL') || undefined
const webhookToken = env('ASAAS_WEBHOOK_TOKEN')
const supabaseUrl = env('SUPABASE_URL')
const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')

let asaas: ClienteAsaas | null = null
if (apiKey) {
  asaas = new ClienteAsaasHttp({ apiKey, baseUrl })
}

let banco: BancoWebhook | null = null
if (supabaseUrl && serviceRoleKey) {
  banco = new BancoWebhookHttp({ url: supabaseUrl, serviceRoleKey })
}

Deno.serve(criarHandler({ asaas, banco, webhookToken }))
