# Edge Function `webhook-cobranca` (T-034, passo A2)

Endpoint público que recebe os eventos de pagamento do Asaas, valida o token do webhook, registra o evento com deduplicação, **reconsulta o pagamento/assinatura na API do Asaas** e só então chama a RPC server-side que prorroga `pago_ate` de forma idempotente (ou estorna/cancela com estado claro). A UI liga no passo A3; a conciliação diária dos pendentes é o passo A4.

## Segredos (server-side, nunca variável pública do frontend nem commit)

Configurar no Supabase (Edge Functions secrets), nunca em `.env` versionado:

- `ASAAS_API_KEY`: API key do Asaas sandbox, usada só para revalidar (`GET /v3/payments/{id}` e `GET /v3/subscriptions/{id}`). Sem ela a função responde `{ "status": "nao_configurado" }` e não toca no Asaas nem no banco.
- `ASAAS_WEBHOOK_TOKEN`: o mesmo `authToken` (32 a 255 caracteres, sem espaços, diferente da API key) cadastrado no webhook do Asaas. O Asaas envia esse valor no header `asaas-access-token`; sem ele a função também responde `nao_configurado`.
- `ASAAS_BASE_URL` (opcional): padrão `https://api-sandbox.asaas.com/v3`.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: injetados pelo runtime do Supabase. A service role fica só no servidor e chama apenas as RPCs `cobranca_*`.

## Deploy e cadastro no Asaas

- A função é um webhook público: implantar com `--no-verify-jwt` (o Supabase não deve exigir JWT de usuário do ERP). A autenticação é o header `asaas-access-token`.
- No painel do Asaas (sandbox), cadastrar o webhook com a URL `https://<projeto>.supabase.co/functions/v1/webhook-cobranca`, um `authToken` forte (guardado em `ASAAS_WEBHOOK_TOKEN`) e os eventos: `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_DELETED`, `SUBSCRIPTION_INACTIVATED`, `SUBSCRIPTION_DELETED`.

## Fluxo (critério da Frente H da auditoria)

1. Sem `ASAAS_API_KEY` (ou sem token/banco): `200 { status: "nao_configurado" }` sem tocar em nada.
2. Valida `asaas-access-token` em tempo constante contra `ASAAS_WEBHOOK_TOKEN`: token ausente ou errado sai com `401` **antes** de qualquer acesso ao banco ou ao Asaas.
3. Registra o evento via RPC `cobranca_evento_registrar` (dedup por `evento_id`, único). Se a RPC devolver `false`, responde `200 { status: "duplicado", evento_id }` e **não** processa de novo.
4. Reconsulta o recurso na API do Asaas (nunca confia só no payload do webhook).
5. Só com a revalidação confirmando chama a RPC server-side correspondente:
   - `cobranca_pagamento_confirmar`: prorroga `pago_ate` em +1 mês a partir do maior entre `pago_ate` e agora, faz `trial → ativa` no primeiro pagamento e não prorroga duas vezes o mesmo pagamento (`cobranca_pagamentos.asaas_pagamento_id` único).
   - `cobranca_pagamento_estornar`: reverte a prorrogação do pagamento estornado; se não sobrar cobertura paga futura a assinatura fica `cancelada` (`app.estado_empresa = 'cancelada'`), senão continua `ativa`. Idempotente por pagamento.
   - `cobranca_pagamento_cancelar`: cobrança removida e não paga fica registrada como `cancelado`, sem alterar a assinatura; cobrança já paga não é revertida por cancelamento (só estorno reverte).
   - `cobranca_assinatura_cancelar`: assinatura inativada/removida no Asaas fica com `status = 'cancelada'`.
6. API do Asaas fora, status inconclusivo, dados divergentes ou empresa não identificada: o evento fica registrado como `pendente_conciliacao` (`processado_em` nulo) e **nada é prorrogado**; a conciliação diária (A4) reconsulta a fila.

## Eventos tratados

| Evento | Revalidação na API | Ação |
|---|---|---|
| `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED` | pagamento com status `RECEIVED`, `CONFIRMED` ou `RECEIVED_IN_CASH` | confirma e prorroga (idempotente por pagamento) |
| `PAYMENT_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE` | pagamento com status `REFUNDED`, `CHARGEBACK_REQUESTED`, `CHARGEBACK_DISPUTE` ou `AWAITING_CHARGEBACK_REVERSAL` | estorna e reverte a prorrogação |
| `PAYMENT_DELETED` | `404` no pagamento ou `deleted: true` | cancela a cobrança não paga |
| `SUBSCRIPTION_INACTIVATED`, `SUBSCRIPTION_DELETED` | `404` ou assinatura `INACTIVE`/`EXPIRED`/`deleted: true` | cancela a assinatura (`status = 'cancelada'`) |
| demais (ex.: `PAYMENT_CREATED`, `PAYMENT_OVERDUE`, `PAYMENT_PARTIALLY_REFUNDED`) | não chama a API | registra e marca `ignorado` |

## Respostas

- `200 { status: "nao_configurado", mensagem }` sem segredo configurado
- `401 { erro: "Token do webhook inválido." }` webhook falsificado (sem tocar no banco)
- `400 { erro }` JSON ou evento malformado
- `405 { erro }` método diferente de POST
- `200 { status: "duplicado", evento_id }` evento repetido (dedup)
- `200 { status: "ignorado", evento_id, evento }` evento fora do escopo
- `200 { status: "processado", evento_id, resultado, empresa_id, assinatura }` confirmação/estorno/cancelamento processado pela RPC
- `200 { status: "pendente_conciliacao", evento_id, motivo }` fila para o A4 (API fora, status inconclusivo, dados divergentes, empresa não encontrada, erro de RPC)
- `503 { erro }` não foi possível nem registrar o evento (o Asaas pode reenviar)

Nenhuma resposta, erro ou fixture contém a API key, o token do webhook ou a service role.

## Testes sem chave real

`webhook-cobranca.test.ts` (rodado por `npm test`) usa os golden files em `fixtures/`:

- Eventos do Asaas: `evento-pagamento-recebido.json`, `evento-pagamento-confirmado.json`, `evento-pagamento-pendente.json`, `evento-pagamento-estornado.json`, `evento-pagamento-excluido.json`, `evento-assinatura-cancelada.json`, `evento-ignorado.json`
- Respostas da API: `asaas-pagamento-recebido.json`, `asaas-pagamento-confirmado.json`, `asaas-pagamento-pendente.json`, `asaas-pagamento-estornado.json`, `asaas-pagamento-excluido.json`, `asaas-assinatura-inativa.json`, `asaas-erro-404.json`, `asaas-erro-500.json`
- Respostas esperadas do webhook: `golden-falsificado.json`, `golden-duplicado.json`, `golden-confirmado.json`, `golden-estorno.json`, `golden-api-fora.json`
- Apoio: `postgrest-erro-permissao.json`

Cobrem: falsificado (401 sem tocar no banco), duplicado (dedup, não prorroga 2x), confirmado após revalidação, revalidação divergente não prorroga, estorno revertendo com estado claro, cancelamento de cobrança e de assinatura, API fora (fila de conciliação), falha de RPC, eventos ignorados, gateway PostgREST e cliente Asaas. A prova real de idempotência das RPCs (mesmo evento/pagamento não prorroga duas vezes) e as provas negativas de permissão estão em `scripts/testar-sql.mjs`.

A chave real do sandbox entra depois como segredo e não muda o código; o teste real (A5) segue pendente da conta Asaas sandbox do dono.
