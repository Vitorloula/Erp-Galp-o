/**
 * Edge Function emissor-fiscal (Supabase, server-side) — P3 + P4 do T-048.
 *
 * Segredos server-side (Supabase Edge Functions secrets / runtime):
 *   NOTAAS_ORG_API_KEY_DEV    token de organização ou chave de projeto dev
 *   NOTAAS_BASE_URL           opcional; padrão https://platform.notaas.com.br/api/v1
 *   SUPABASE_URL              injetado pelo runtime do Supabase
 *   SUPABASE_ANON_KEY         injetado pelo runtime do Supabase (contexto do usuário)
 *   SUPABASE_SERVICE_ROLE_KEY injetado pelo runtime do Supabase (RPCs server-side)
 *
 * Sem NOTAAS_ORG_API_KEY_DEV (ou sem config do Supabase) responde
 * "nao_configurado" sem tocar na NotaaS. Deploy com JWT exigido (padrão).
 * Nenhuma variável pública de build do frontend é lida aqui.
 */
import { ClienteNotaasHttp, type ClienteNotaas } from './notaas.ts'
import { BancoFiscalHttp, type BancoFiscal } from './banco.ts'
import { criarHandler } from './handler.ts'

const env = (nome: string) => (Deno.env.get(nome) ?? '').trim()

const apiKey = env('NOTAAS_ORG_API_KEY_DEV')
const baseUrl = env('NOTAAS_BASE_URL') || undefined
const supabaseUrl = env('SUPABASE_URL')
const anonKey = env('SUPABASE_ANON_KEY')
const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')

let notaas: ClienteNotaas | null = null
if (apiKey) {
  notaas = new ClienteNotaasHttp({ apiKey, baseUrl })
}

let banco: BancoFiscal | null = null
if (supabaseUrl && anonKey && serviceRoleKey) {
  banco = new BancoFiscalHttp({ url: supabaseUrl, anonKey, serviceRoleKey })
}

Deno.serve(criarHandler({ notaas, banco }))
