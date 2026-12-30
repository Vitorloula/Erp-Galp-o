# Plano T-062 — Fluxo completo até a NFC-e em homologação (wire UI → Edge Function emissor-fiscal)

Pedido do dono (canal erp-galpao, seq 1628, 30/12/2026): "Bora testar o fluxo completo, de criar a conta, cadastrar produto, vender e emitir nota em homologação. Oq falta para emitir uma nota em homologação?"

## 1. Mapa do que falta (resposta direta)

| # | O quê | Quem | Estado |
|---|---|---|---|
| A | Criar conta, cadastrar produto (etapa Fiscal opcional), vender no PDV, decidir "Emitir" na Conferência, ver a Fila NFC-e | — | **Já funciona e está no ar** (T-061, PR #39; e2e 265/0/3) |
| B | Chave NotaaS correta: token org `ntaas_org_...` (escopos de projetos/API keys) OU API key de projeto **CNPJ PJ** no segredo `NOTAAS_ORG_API_KEY_DEV` | **Dono** | Pendente. A atual é API key de projeto CPF (Produtor Rural) sem IE; NFC-e 65 exige emitente CNPJ PJ → **422 externo** em qualquer dryRun/emissão |
| C | `NOTAAS_WEBHOOK_SECRET_DEV` + URL/eventos cadastrados no Dashboard NotaaS | **Dono** | Pendente. Sem isso o webhook fiscal fica inerte; o teste usa a via **consulta/status** (funciona, só não é automático) |
| D | Ligação UI → Edge Function `emissor-fiscal` (stub desligado, decisão D-9: `criarEmissorNFCe()` em `src/lib/nfce.ts:119`, botão global oculto em `Vendas.tsx:101`, "Reemitir" só avisa) | **Time (este ciclo)** | A Edge Function **já existe** deployada (JWT, NFC-e 65, dry_run, status antes de retry, bloqueio de produção/pendência); falta o cliente real no app |
| E | Classificação do produto de teste (NCM/CFOP marcados **TESTE**) para a venda ficar "Pronta" | **Time** | Fixture de homologação no padrão da autorização seq 703 (dado claramente marcado TESTE, fácil de trocar; **nenhum valor fiscal real codificado** — matriz do contador segue pendência) |

A loja TESTE QA já está preenchida com a fixture autorizada (CNPJ 19131243000197, IE/IM ISENTO, série 1, CRT 1, ambiente homologação, seq 703).

## 2. Escopo da fatia (Programador, etapa 1/3)

1. **`criarEmissorNFCe()` real** (`src/lib/nfce.ts`): `configurado: true` quando há sessão (o botão aparece respeitando D-9); `emitir()`/`cancelar()` chamando a Edge Function `emissor-fiscal` **com o JWT da sessão** (`supabase.functions.invoke` ou fetch assinado); mapear a resposta para a fila (badges, motivo de erro, chave/QR quando existir); erros com mensagem clara, **sem segredo no cliente** (a chave NotaaS segue só no servidor).
2. **Fila NFC-e** (`src/pages/Vendas.tsx`): "Emitir notas pendentes" (global) e "Reemitir" passam a chamar o emissor; permissões por papel preservadas (caixa/estoquista seguem sem botões de gestão; dono/gerente decidem e gerenciam).
3. **e2e `vendas-fila.spec.ts`**: reescrever mockando **localmente** a rota da Edge Function (`page.route` fulfill: 202/pendente, erro com motivo, resolvida), **mantendo a trava T-056**: `notaas.com.br` bloqueado + `afterEach` exigindo **zero chamadas reais** — NUNCA emissor real no CI.
4. **Fixture de homologação**: classificação do produto de teste com NCM/CFOP claramente marcados TESTE, aplicada como **dado** no ambiente de homologação (nunca hardcoded; nada de valores fiscais reais até a matriz do contador).

### Fronteiras intocadas
- Edge Functions `emissor-fiscal`/`webhook-notaas` **sem edição** (o cliente chama o endpoint existente); gatilho `CADASTRO_FISCAL_PENDENTE` intocado; `worker/`, `migrations/` e `.env` não; `WHATSAPP_ATIVO=false`; `FISCAL_ATIVO=true` já publicado.
- Emissão real/produção **seguem bloqueadas por design**: emissor só ambiente homologação, sem `PATCH ambiente:1`; zero custo até a troca da chave.

### Gates
`npm run lint` · `npm test` · `npm run test:sql` · `npm run build` · `npx tsc -p e2e` · Playwright completo no modo CI (`--workers=1 --retries=1 --timeout=60000 --max-failures=3`). Regressão esperada sem edição: `empresa-redesign`, `equipe-empresa`, `equipe-papeis` (9/9), `fiscal-cadastro`.

## 3. Roteiro do teste com o dono (após o gate)

1. **Hoje (nada externo)**: no app publicado (https://erp-galp-o.pages.dev), com a loja de teste fixture: criar conta → cadastrar produto (etapa Fiscal opcional) → vender no PDV → decidir "Emitir" na Conferência → Fila NFC-e pendente. Trecho coberto pelos e2e e no ar.
2. **Chave trocada (B)**: dryRun NFC-e na loja TESTE QA (custo zero, sem valor fiscal) → se verde, **primeira NFC-e de homologação** pelo caminho do servidor (chamada autenticada; resultado por consulta/status).
3. **Wire publicado (D)**: o mesmo fluxo **inteiro pelo app**: conta → produto → venda → fila → "Emitir notas pendentes"/"Reemitir" → badge/chave na tela.
4. **Webhook cadastrado (C)**: o resultado chega sozinho e a fila atualiza automática (webhook HMAC + dedup já implementados no servidor).

## 4. Pendências externas (dono) — registradas
1. `NOTAAS_ORG_API_KEY_DEV` ← token org `ntaas_org_...` ou API key de projeto CNPJ PJ (resolve o 422).
2. `NOTAAS_WEBHOOK_SECRET_DEV` + URL/eventos no Dashboard NotaaS (webhook fiscal hoje inerte).
3. (já registradas) dados reais da loja piloto + matriz/classificações do contador para além do teste.
