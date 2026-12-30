# Edge Function `webhook-notaas` (T-048, P4)

Endpoint **público** (deploy com `--no-verify-jwt`): a autenticação é a assinatura HMAC do webhook, nunca um JWT de usuário do ERP.

## Segredos (server-side)

- `NOTAAS_WEBHOOK_SECRET_DEV` (ou fallback `NOTAAS_WEBHOOK_SECRET`): segredo configurado no endpoint de webhook do Dashboard NotaaS. Sem ele a função responde `200 { "status": "nao_configurado" }` sem tocar no banco.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: injetados pelo runtime; usados só nas RPCs `SECURITY DEFINER` do webhook.

## Deploy

```js
npx supabase functions deploy webhook-notaas --remote=<ref> --no-verify-jwt --yes
```

## Configuração no Dashboard NotaaS (pendente do dono/DevOps)

Cadastrar a URL `https://<project-ref>.supabase.co/functions/v1/webhook-notaas` com o mesmo segredo de `NOTAAS_WEBHOOK_SECRET_DEV` e os eventos `nfce.issued`, `nfce.error` e `nfce.cancelled`.

## Contrato

- `POST` JSON bruto; valida `X-Notaas-Signature: sha256=<HMAC-SHA256(secret, rawBody)>` em tempo constante **antes** de qualquer parse de negócio ou acesso ao banco. Assinatura ausente/falsificada/adulterada → `401` sem chamar o banco.
- Dedup pelo id de entrega (`X-Notaas-Delivery` ou `deliveryId`) em `fiscal_eventos`: entrega repetida já processada → `200 { status: "duplicado" }` sem aplicar de novo.
- Eventos: `nfce.issued` (chave 44 dígitos + `nProt` + `qrCode`), `nfce.error` (motivo) e `nfce.cancelled` (protocolo/motivo). Evento desconhecido é ignorado sem tocar no banco.
- Aplicação só via RPC `fiscal_resultado_registrar` (`service_role`, `search_path = ''`): grava chave/QR/protocolo/erro em `vendas` e em `fiscal_emissao`, valida o vínculo `invoiceId`, nunca sobrescreve nota autorizada e é idempotente.

## Testes

`webhook-notaas.test.ts` usa HMAC independente (`node:crypto`) e fixtures/golden files em `fixtures/` (nfce.issued/error/cancelled, duplicado, falsificado, nao_configurado, erros de banco). Nenhum segredo real nas fixtures.
