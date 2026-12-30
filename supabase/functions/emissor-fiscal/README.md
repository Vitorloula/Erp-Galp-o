# Edge Function `emissor-fiscal` (T-048, P3 + P4)

Camada server-side de emissão fiscal. Exige JWT do Supabase (deploy padrão, sem `--no-verify-jwt`): o handler confere no banco, com o JWT do usuário, que quem pede é **dono ou gerente** da loja e que a assinatura está gravável; chamadas `service_role` também são aceitas para rotinas server-side.

## Segredos (server-side, nunca `VITE_*`, nunca no cliente, nunca em log/resposta)

- `NOTAAS_ORG_API_KEY_DEV`: **token de organização** NotaaS (`ntaas_org_...`) para provisionar projeto e API key do projeto por loja e guardar a API key no cofre `fiscal_credenciais`. Se o segredo contiver uma API key de projeto (`ntaas_...`), a função funciona em modo direto (sem provisionar projeto/cofre); nesse modo o projeto NotaaS escolhido precisa já estar configurado como **CNPJ (PJ)** para NFC-e.
- `NOTAAS_BASE_URL` (opcional): padrão `https://platform.notaas.com.br/api/v1`.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: injetados pelo runtime do Supabase.

Sem `NOTAAS_ORG_API_KEY_DEV` (ou sem config do Supabase) a função responde `200 { "status": "nao_configurado" }` **sem tocar na NotaaS**.

## Deploy

```js
npx supabase functions deploy emissor-fiscal --remote=<ref> --yes
```

## Rotas (`POST`, JSON, `Authorization: Bearer <jwt>`)

### `acao: "emitir"` — venda (NFC-e modelo 65)

```json
{
  "acao": "emitir",
  "origem": "venda",
  "origem_id": "uuid-da-venda",
  "idempotency_key": "opcional; padrão erp:venda:<id>:1",
  "dry_run": false
}
```

- Exige cadastro completo na view `fiscal_cadastro_loja` (`obrigacoes_ativas = true`, sem pendências) e snapshot `fiscal_snapshot` com classificação válida em todos os itens.
- **Produção bloqueada por design nesta etapa** (`ambiente = homologacao`); `ambiente_fiscal = producao` retorna 422.
- `dry_run: true` monta o payload NFC-e a partir do snapshot e chama a NotaaS com `dryRun: true` (sem certificado, sem custo, sem enfileirar nota); **não cria tentativa nem grava resultado**. Resposta `200 { status: "dry_run", dry_run: true, ready_to_emit, certificate_configured, warnings, ... }`. `dryRun` não gera `invoiceId`.
- Emissão real: `POST /api/v1/nfe/emitir` com `Idempotency-Key` (escopo loja/projeto), `202 + invoiceId` guardado em `fiscal_emissao` e venda segue `pendente`; `422` da NotaaS vira `status: "rejeitada"` + venda `erro` com motivo; `409` vira `conflito`; timeout devolve `504 sem_confirmacao` e a próxima tentativa **não reenvia** — consulta `GET /api/v1/nfe/invoices/{id}/status` antes de qualquer decisão.
- `origem: "os"` responde 422 até o P6 (NFS-e da OS).

### `acao: "dry_run_fixture"` — validação de integração em homologação

```json
{ "acao": "dry_run_fixture", "empresa_id": "uuid", "loja_id": "uuid" }
```

Usa projeto e payload de fixture **claramente marcados como teste** (`FIXTURE HOMOLOGACAO ERP GALPAO`, CNPJ fictício com DV válidos `19131243000197`, `ambiente: 2`), credencial separada no cofre com `finalidade = fixture_homologacao` e nunca altera `lojas`/`vendas`/produtos. Requer token de organização ou API key de projeto.

## Respostas principais

- `200 { status: "nao_configurado" }` sem segredo/config.
- `200 { status: "dry_run", ... }` validação sem custo.
- `202 { status: "pendente", invoice_id }` emissão enfileirada.
- `200 { status: "rejeitada", motivo }` rejeição síncrona (venda marcada `erro`).
- `409` conflito de `Idempotency-Key` / venda já emitida/cancelada.
- `422` cadastro/snapshot pendente, produção bloqueada ou dado inválido.
- `401/403/405/400/502/503/504` com `{ erro }` em pt-BR, sem segredos.

## Testes sem chave real

`notaas.test.ts`, `emissao.test.ts` e `emissor-fiscal.test.ts` usam cliente HTTP isolado por interface e respostas gravadas em `fixtures/` (202+invoiceId, rejeitada, timeout, `idempotentReplay`, 409 divergente, status/cancelamento, dryRun, Org API, cofre e payload NFC-e). Nenhuma chave ou valor fiscal real vive no código; valores de fixture de homologação são somente para teste.
