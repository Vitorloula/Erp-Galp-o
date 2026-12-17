/**
 * Edge Function cobranca-asaas (Supabase, server-side) — passo A1 do T-034.
 *
 * Segredos server-side (Supabase Edge Functions secrets / runtime):
 *   ASAAS_API_KEY             chave do Asaas (sandbox agora; produção só no A7)
 *   ASAAS_BASE_URL            opcional; padrão https://api-sandbox.asaas.com/v3
 *   SUPABASE_URL              injetado pelo runtime do Supabase
 *   SUPABASE_ANON_KEY         injetado pelo runtime do Supabase
 *   SUPABASE_SERVICE_ROLE_KEY injetado pelo runtime do Supabase (nunca no cliente)
 *
 * Nenhuma variável pública de build do frontend é lida aqui; o navegador só
 * recebe o resultado da ação.
 */
import { ClienteAsaasHttp, type ClienteAsaas } from './asaas.ts'
import { BancoCobrancaHttp, type BancoCobranca } from './banco.ts'
import { criarHandler } from './handler.ts'

const env = (nome: string) => (Deno.env.get(nome) ?? '').trim()

const apiKey = env('ASAAS_API_KEY')
const baseUrl = env('ASAAS_BASE_URL') || undefined
const supabaseUrl = env('SUPABASE_URL')
const anonKey = env('SUPABASE_ANON_KEY')
const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')

let asaas: ClienteAsaas | null = null
if (apiKey) {
  asaas = new ClienteAsaasHttp({ apiKey, baseUrl })
}

let banco: BancoCobranca | null = null
if (supabaseUrl && anonKey && serviceRoleKey) {
  banco = new BancoCobrancaHttp({ url: supabaseUrl, anonKey, serviceRoleKey })
}

Deno.serve(criarHandler({ asaas, banco }))
