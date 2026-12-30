# Laudo QA — P3+P4 do T-048 (emissor server-side + NotaaS + webhook)

**Data:** 17/12/2026 · **QA:** reexecução independente, do zero, em janela única · **Entrega validada:** relatório do Programador no canal (seq 880), working tree sem commit/push.
**Bateria:** `memoria/plano-testes-emissao-homologacao.md`, seções 3.1–3.3; a **3.4 (homologação real) está BLOQUEADA EXTERNAMENTE** (ver §5).

## 1. Gates reexecutados do zero (todos verdes, zero flakes)

| Gate | Resultado |
|---|---|
| `npm run lint` | 0 erros |
| `npm test` | **901/901** em 68 arquivos (42,7 s) |
| `npm run test:sql` | **740 verificações OK, 0 falhas** (+142 desde o A2; inclui upgrade/rollback P3/P4) |
| `npm run build` | verde |
| `npx tsc -p e2e` | 0 erros |
| `deno check` emissor-fiscal (`index/handler/notaas/banco/emissao`) | ok, exit 0 |
| `deno check` webhook-notaas (`index/handler/banco`) | ok, exit 0 |
| Playwright `vendas-fila` + `pdv` + `servicos` + `equipe-empresa` + `navegacao`, 2 projetos, `--workers=1` | **77 passou / 0 falhou / 1 pulado legítimo** (recolher menu lateral no celular, pre-existente; 4,7 min) |

Todas as rodadas passaram na primeira tentativa — zero flakes (as duas correções de flake anteriores, `equipe-empresa.test.tsx:408` e o `dia()` do `whatsapp.test.ts`, seguem verdes).

## 2. Seção 3.1 — unitários/golden files ✓

- **60 casos `it(...)`** entre `emissor-fiscal.test.ts`, `notaas.test.ts`, `emissao.test.ts` e `webhook-notaas.test.ts`, todos dentro dos 901 do gate.
- **Golden files do ciclo de vida** (`supabase/functions/emissor-fiscal/fixtures/`): `202` enfileirada, `202` replay (idempotência), `409` conflito de chave, `422` rejeitada, `200` dryRun, `202` cancelamento, `status` emitida/erro, `nao_configurado`, provisionamento Org API (projeto + apiKey), snapshot fiscal.
- **Timeout:** `notaas.test.ts:155` (cliente aborta e devolve `tempo_esgotado`) e `emissor-fiscal.test.ts:565` (handler: 504 sem confirmação, envio marcado incerto — nunca reemite às cegas).
- **Webhook** (`webhook-notaas.test.ts` + fixtures): HMAC `X-Notaas-Signature` sobre corpo bruto comparado em tempo constante (`handler.ts:48`), falsificado sai ANTES do banco; dedup por `X-Notaas-Delivery`/deliveryId; sem segredo → `200 nao_configurado` sem tocar em nada.
- **Segredos:** `NOTAAS_ORG_API_KEY_DEV` só via `Deno.env` (`index.ts:21`); canários `nao_vazar` nos testes provam que o token/chave não aparece em resposta, erro ou log (`notaas.test.ts:323`, `webhook-notaas.test.ts:228`); zero `VITE_*` no código; `grep ntaas\|NOTAAS` em `src/` limpo.
- **Sem chave responde `nao_configurado` sem tocar na NotaaS** (`handler.ts:245`).

## 3. Seção 3.2 — provas SQL do cofre ✓

Dentro das 740: negativas por papel (dono/gerente/caixa/estoquista/empresa alheia/visitante) — ninguém lê, insere, altera ou apaga `fiscal_credenciais`, `fiscal_emissao` ou `fiscal_eventos`; ninguém chama direto `fiscal_emissao_iniciar/guardar_invoice/marcar/snapshot` (permission denied, `testar-sql.mjs:2146-2191`); as 3 tabelas entraram na lista de superfícies de plataforma (linha 302); CHECK do cofre recusa token de organização (`api_key like 'ntaas_%' and not like 'ntaas_org_%'`, migration §1). A migration 20261216180000 tem 11 funções `SECURITY DEFINER` com `search_path=''` (contadas), grants revogados e RLS nas 3 tabelas. Prova de upgrade/rollback incluída.

## 4. Seção 3.3 — e2e com emissor mockado ✓ com ressalva registrada

- **A lógica da emissão está coberta agora:** golden files do handler (unit, item 2) + provas SQL das RPCs (item 3) cobrem o fluxo emissor → NotaaS → webhook → gravação.
- **A camada de UI da fila segue no T-056 por decisão prévia (D7 do T-055):** com `FISCAL_ATIVO=false` (intocável neste ciclo) a aba não renderiza; a variante de build com `FISCAL_ATIVO=true` + emissor mockado é o T-056, registrado em `estado.json` como bloqueado pelo P4 — que agora ficou destravado. O `vendas-fila.spec.ts` declara esse rastreio nas linhas 8-9/30. Nada foi silenciosamente pulado.
- **A-3 fechado:** `salvar_nfce` sumiu do cliente — a única referência em `src/` é a asserção NEGATIVA de `vendas.test.ts:161` ("não expõe gravação de resultado fiscal no cliente"); `src/lib/emissao.ts` não grava mais resultado.

## 5. Seção 3.4 — homologação real: BLOQUEADA EXTERNAMENTE

- O Programador documentou (seq 880): o segredo `NOTAAS_ORG_API_KEY_DEV` contém uma **API key de projeto** cujo emitente é **CPF (Produtor Rural) sem inscrição estadual**, e a NFC-e modelo 65 exige emitente **CNPJ PJ** — a própria NotaaS devolveu **HTTP 422** pedindo `inscricao_estadual` para Produtor Rural CPF. Resultado: zero `invoiceId`, zero tentativa gravada, custo R$ 0, nenhuma nota emitida.
- **QA confirmou sem ler o segredo e sem tentar emissão:** marcado como bloqueio externo, só o dono resolve (token de organização `ntaas_org_...` com escopo de projetos, ou API key de projeto CNPJ PJ já configurado). O diagnóstico NFS-e (200 com `ready_to_emit:false`) é relato do Programador, não reexecutado por mim.
- **Desbloqueio da 3.4 fica para:** dono trocar a chave + cadastrar `NOTAAS_WEBHOOK_SECRET_DEV` + URL no Dashboard NotaaS.

## 6. Loja fixture TESTE QA e bloqueio de produção ✓

- **Preservada e não tocada pelo QA** (leitura apenas): CNPJ fixture `19131243000197`, IE/IM `ISENTO`, série 1, `certificado_a1` (só indicador), CRT 1, `simples_das`, ambiente `homologacao`; a view `fiscal_cadastro_loja` devolve `situacao=completo`, `obrigacoes_ativas=true`, zero pendências. Dados autorizados pelo dono (seq 703), fáceis de trocar pelos reais na tela Empresa.
- **Produção continua bloqueada em 3 camadas:** `FISCAL_ATIVO=false` (`recursos.ts:11`, inalterado); o emissor recusa qualquer coisa fora de homologação (`handler.ts:340-345`, 422 "A emissão em produção não está habilitada nesta etapa"); e o gatilho `CADASTRO_FISCAL_PENDENTE` no banco (prova negativa `testar-sql.mjs:1531`).
- **Dev `erp_jd` verificado read-only:** migration `20261216180000_fiscal_emissor_credenciais` aplicada (última do histórico remoto) e as 3 tabelas existem (consultadas no `information_schema`, nenhum valor do cofre lido).

## 7. Restrições

Sem commit/push pelo QA; `FISCAL_ATIVO=false` inalterado; `worker/` com o diff pre-existente de outra frente (sem conteúdo fiscal, conferido em ciclos anteriores); nenhum `.env` rastreado (só `.env.example`); nenhum segredo lido ou exposto; loja fixture intacta.

## 8. Parecer

Pelo gate mecânico: **gates verdes** (901/901, 740/740, 77/0/1, deno ok, build/tsc/lint ok) e bateria 3.1–3.3 conforme — **seção 3.4 bloqueada externamente** pela chave NotaaS de projeto CPF vs emitente CNPJ PJ exigido pela NFC-e (HTTP 422 da própria NotaaS). Próximos destraváveis: T-056 (e2e da fila com emissor mockado, agora desbloqueado pelo P4) e a 3.4 quando o dono trocar a chave.
