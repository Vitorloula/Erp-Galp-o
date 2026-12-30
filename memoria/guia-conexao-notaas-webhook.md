# Guia — Conexão do ERP Galpão com a NotaaS (webhook-first)

**Item:** T-048 (P4/P5) · **Data:** 16/12/2026 · **Origem:** dono colou o Quick Start da NotaaS (API assíncrona: `POST /api/v1/emitir` → `invoiceId` → polling ou webhook) e pediu "o passo a passo para conectar, de preferência com o webhook".
**Base:** Quick Start NotaaS (colado pelo dono) + fatos verificados em `memoria/decisao-notaas.md` (webhooks HMAC-SHA256 `X-Notaas-Signature`, eventos `nfse.issued`/`nfe.issued`/`nfse.cancelled`, homologação grátis até 5 CNPJs, 1 projeto por CNPJ, `PATCH {"ambiente": 1}` promove sem trocar chave) + arquitetura do `memoria/plano-fiscal-producao.md` (seção 5).
**Decisão de arquitetura (webhook-first, como o dono pediu):** o webhook é o caminho **principal** de confirmação; o polling (3–5 s) vira só o **fallback** da reconciliação diária e de timeouts — nunca o caminho único.

```mermaid
flow LR
  E[Edge Function emissor-fiscal<br/>server-side] -->|POST /api/v1/emitir<br/>+ Idempotency-Key| N[NotaaS homologacao<br/>1 projeto por CNPJ]
  N -->|202 + invoiceId| F[fila do ERP<br/>status pendente]
  N -->|webhook nfse.issued| W[Edge Function webhook<br/>valida X-Notaas-Signature + dedup]
  W --> R[RPC SECURITY DEFINER<br/>grava chave/QR/protocolo]
  R --> V[venda/OS emitida<br/>DANFSe/DANFE reimpressivel]
  X[reconciliacao diaria<br/>polling de sobrevivencia] --> N
```

## Fase 1 — Preparação no Dashboard NotaaS (sem código; dono + contador)

1. **Criar conta e a Org API key.** Dashboard → API Keys → Organization Tokens: criar e copiar a chave `ntaas_org_...`. **Segredo server-side desde o primeiro dia**: nada de `VITE_*`, nada de commit (regra do canal: nunca commitar `.env`). **Nome do segredo no Supabase (registrado pelo dono em 16/12/2026): `NOTAAS_ORG_API_KEY_DEV`** — a Edge Function do P3/P4 lê exatamente esse nome; a chave de produção futura (checklist B) segue a mesma convenção com sufixo de ambiente (ex.: `NOTAAS_ORG_API_KEY_PROD`), decidida no momento da onda 2. Se o valor salvo for uma API key de projeto (`ntaas_...`, não `ntaas_org_...`), a função opera em modo direto (sem provisionar projeto/cofre) e o projeto escolhido precisa estar configurado como CNPJ (PJ) — para NFC-e não serve projeto CPF (Produtor Rural/Prestador PF).
2. **Criar o projeto da loja em HOMOLOGAÇÃO** (`POST /api/v1/org/projects`, 1 projeto por CNPJ) — grátis até 5 CNPJs. Cada loja do ERP vira um projeto com API key própria (`ntaas_...`) gravada na tabela `fiscal_credenciais` (grants revogados, acesso só via RPC SECURITY DEFINER, prova SQL negativa).
3. **Cadastrar o emitente com dados REAIS da loja** (CNPJ ativo, inscrição municipal, regime/CRT). **Pendência do dono:** a loja piloto de João Dourado ainda não está cadastrada (0 lojas com IBGE 2918357 no banco) e o regime/CRT não pode ser presumido — defaults bloqueantes mantêm tudo desligado até os dados chegarem.
4. **Certificado:** upload do A1 (.pfx) **ou** Procuração Eletrônica RFB (Serviço 00233, motor SNNFSE). Enquanto não há certificado, usar `dryRun: true` para validar a integração inteira sem consumir crédito.
5. **Conferir cobertura da cidade** — João Dourado/BA já verificada: IBGE 2918357 ativo, engine SNNFSE Federal (rota nacional, por regime). Outras cidades: consulta pública da NotaaS antes de prometer.

## Fase 2 — Construção no ERP (Programador; passos P3/P4 do plano fiscal)

6. **Edge Function `emissor-fiscal`** (padrão das functions existentes, `worker/` intocado): monta o payload com o **snapshot fiscal** da venda/OS e chama a API de emissão de NFC-e **`POST /api/v1/nfe/emitir`** (modelo 65) com o header **`Idempotency-Key`** = id de tentativa da venda/OS (regex `^[A-Za-z0-9_.:-]{8,255}$`). A rota `POST /api/v1/emitir` é a NFS-e (P6); status NFC-e em `GET /api/v1/nfe/invoices/{id}/status`, cancelamento em `POST /api/v1/nfe/cancelar`. Nos retries, **a mesma chave + o mesmo payload**: replay devolve `idempotentReplay: true` sem emitir de novo; payload diferente devolve 409 e vira pendência visível. `dry_run: true` (ou `acao: "dry_run_fixture"`) chama a NotaaS com `dryRun: true` sem certificado, custo zero e sem enfileirar nota (não gera invoiceId). Em homologação a NFC-e exige emitente **CNPJ (PJ)** configurado no projeto.
7. **Guardar o `invoiceId`** da resposta 202 na fila existente (status `pendente`) — é ele que liga a venda ao documento no NotaaS.
8. **Edge Function de webhook** (`supabase/functions/webhook-notaas`, deploy público `--no-verify-jwt`) + **configurar a URL no Dashboard → Webhooks** (eventos `nfce.issued`, `nfce.error`, `nfce.cancelled`) e o segredo `NOTAAS_WEBHOOK_SECRET_DEV` (fallback `NOTAAS_WEBHOOK_SECRET`) nas secrets: o ERP recebe `nfse.issued` / `nfe.issued` / `nfse.error` / `nfse.cancelled` automaticamente. O handler **obrigatoriamente**: valida o HMAC-SHA256 do header `X-Notaas-Signature` sobre o corpo bruto (rejeita webhook falsificado com 401 antes de tocar no banco), faz **dedup por id de evento** (`X-Notaas-Delivery`/`deliveryId`) em `fiscal_eventos` e grava o resultado (chave/QR/protocolo/erro) via RPC SECURITY DEFINER — o cliente nunca grava resultado fiscal.
9. **Polling como fallback, não como caminho:** `GET /api/v1/invoices/{id}/status` roda só na reconciliação diária e quando o webhook não confirma em X minutos (timeout). Antes de reenviar qualquer nota: **consultar o resultado no NotaaS** (nunca reemitir às cegas).
10. **Validação sem custo:** começar tudo com `dryRun: true` (HTTP 200, valida autenticação, cadastro, schema e `readyToEmit` sem certificado e sem crédito) → depois emissões reais em **homologação** com golden files: autorizada, rejeitada, duplicada (replay), timeout, cancelamento.

## Fase 3 — Antes de emitir de verdade (gates que não mudaram)

11. **Homologação verde ≠ produção.** Promover a loja é `PATCH {"ambiente": 1}` (sem trocar chaves), mas só depois do **checklist (B)**: algumas **adesões de clientes ao plano** (a frente de assinatura reaberta no T-034 é o caminho), **matriz fiscal assinada pelo contador**, cadastro completo da loja e aceite explícito do dono. `FISCAL_ATIVO=false` permanece até a primeira loja passar em tudo.
12. **Produção gradual:** uma loja por vez, com a fila, a reconciliação diária (≥7 dias verdes) e o cancelamento dentro do prazo legal testados — nunca um lance global.

## Quem faz o quê

| Passo | Quem | Bloqueia se faltar |
|---|---|---|
| 1–2 (conta, projeto, chave) | Dono/equipe | tudo |
| 3 (dados reais da loja) | **Dono** | enquadramento e emissão |
| 4 (certificado/procuração) | Dono + contador | emissão real (dryRun funciona sem) |
| 6–10 (integração + webhook) | Programador, QA reexecuta gates | homologação |
| 11 (matriz + adesões + aceite) | **Dono + contador** | produção |

**Custo desta fase: R$ 0** (homologação grátis até 5 CNPJs). Plano pago (Free 20 notas/mês → Dev R$ 99) só entra na decisão da onda 2, com as adesões na mão.
