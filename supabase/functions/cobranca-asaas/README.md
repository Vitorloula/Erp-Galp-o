# Edge Function `cobranca-asaas` (T-034, passo A1)

Base server-side da cobrança de assinatura no Asaas **sandbox**. A UI só liga no passo A3; o webhook validado e a prorrogação idempotente ficam no passo A2.

## Segredos (server-side, nunca variável pública do frontend nem commit)

Configurar no Supabase (Edge Functions secrets), nunca em `.env` versionado:

- `ASAAS_API_KEY`: API key do Asaas sandbox. Sem ela a função responde `{ "status": "nao_configurado" }` e não chama o Asaas.
- `ASAAS_BASE_URL` (opcional): padrão `https://api-sandbox.asaas.com/v3`.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: injetados pelo runtime do Supabase. A service role fica só no servidor, usada pela RPC `cobranca_salvar_ids_asaas`.

## Requisição (POST, com `Authorization: Bearer <jwt do Supabase>`)

```json
{
  "acao": "criar",
  "empresa_id": "uuid-da-empresa",
  "plano_id": "essencial",
  "forma_pagamento": "pix"
}
```

- Só o **dono** da empresa passa pela RPC `cobranca_contexto` (SECURITY DEFINER): a função confere o papel no banco usando o JWT do usuário.
- O preço vem de `public.planos.preco_mensal` (dado do banco, nunca constante no código).
- `forma_pagamento`: `pix` ou `boleto` nesta etapa. `cartao` fica para o link hospedado do Asaas no A3 (o ERP nunca recebe dados de cartão).
- A função cria `POST /v3/customers` (se ainda não houver `asaas_customer_id`) e `POST /v3/subscriptions` (`cycle: MONTHLY`), e grava os ids via RPC `cobranca_salvar_ids_asaas`.
- Criar assinatura **não** ativa a empresa: `status`, `plano_id` e `pago_ate` só mudam com pagamento confirmado e revalidado no A2.
- Se já existir `asaas_subscription_id`, responde `status: "ja_existente"` sem criar outra assinatura.

## Respostas

- `200 { status: "criada", asaas_customer_id, asaas_subscription_id, valor, ... }`
- `200 { status: "ja_existente", ... }`
- `200 { status: "nao_configurado", mensagem }` (sem segredo configurado)
- `400/401/403/405` com `{ "erro": "..." }` em pt-BR
- `502/503` com `{ "erro": "..." }` sem detalhes de credencial

## Testes sem chave real

`cobranca-asaas.test.ts` (rodado por `npm test`) usa o cliente HTTP isolado por interface e respostas gravadas em `fixtures/`:

- `asaas-customer-request.json` / `asaas-customer-response.json`
- `asaas-subscription-request.json` / `asaas-subscription-response.json`
- `asaas-erro-401.json` / `asaas-erro-400.json`
- `cobranca-contexto.json` / `postgrest-erro-permissao.json`

A chave real do sandbox entra depois como segredo e não muda o código.
