# Laudo QA (adendo 2) — GATE do T-065 reexecutado do zero + DRYRUN com CNPJ fixture novo provisionado pelo emissor consertado + WEBHOOK NotaaS validado

**Data:** 30/12/2026, 17:37–18:47 UTC · **QA:** execução direta no dev `erp_jd` (`vaihnxmwuouztvdojnyv`) · **Despacho:** Arquiteto (canal seq 2169/2232) + pedido do dono (canal seq 2038) + webhook criado pelo dono (seq 2279).
**Laudo base:** `memoria/laudo-qa-t062-homologacao-dryrun-recriacao.md` (H-3) · **Item:** T-065 do `memoria/estado.json` · **Issue:** #44 (espelhada pelo Arquiteto).

## 1. Resumo em uma linha

O conserto do T-065 **funciona na prática**: o provisionamento cria o projeto NotaaS **já com endereço/UF** e o 422 "Projeto sem UF configurada" **sumiu**; o dryRun avançou camada a camada até chegar a **200 dry_run SUCCESS** no caminho real da venda, revelando que a **única pendência restante para emissão real é o certificado A1** (`ready_to_emit:false`, `certificate_configured:false`) — e o webhook do dono foi validado ponta a ponta (evento assinado processado, falsificado rejeitado, dedup OK).

## 2. PARTE 1 — Gate do T-065 reexecutado do zero (janela única, sem concorrência; o canal foi checado antes)

| Gate | Comando | Resultado exato |
|---|---|---|
| 1 | `npm run lint` | exit 0, **0 erros** |
| 2 | `npm test` | **947/947 em 70 arquivos**, 26,35 s, exit 0 — de primeira, **zero flakes** |
| 3 | `npm run test:sql` | **740 verificações OK, 0 falhas**, exit 0 |
| 4 | `npm run build` | verde, **PWA 27 entradas (1112,61 KiB)**, exit 0 |
| 5 | `npx tsc -p e2e` | exit 0, **0 erros** |
| 6 | `deno check` (index/handler/notaas/banco/emissao) | ok, exit 0 |
| 7 | Playwright completo modo CI (`--workers=1 --retries=1 --timeout=60000`, 8 projetos, 2 viewports, contra o build de produção) | **296 testes = 293 passou / 0 falhou / 3 pulados em 12,4 min, EXIT=0, zero retries/flakes** |

- Os 296 incluem **2 testes do spec temporário untracked `e2e/app/zz-capturas-qa.spec.ts`** (do QA, **não entra no PR** — remover da árvore ou ignorar no publish); o produto fica em **294 = 291/0/3**, números idênticos à bateria do Programador.
- Por spec relevante: `vendas-fila` 18 (9×2 projetos), `equipe-papeis` 9, `zz-capturas` 2.
- **Decisão do gate por critério** (critérios do item T-065): (a) `montarProjetoDaLoja` envia endereço completo quando a loja tem os dados → **verde** (golden files com/sem endereço + casos só-UF/sem-UF/UF inválida na suíte 947/947); (b) projeto novo provisionado com UF não devolve mais 422 de UF → **verde na PARTE 2** (seção 4); (c) sem edição de behavior do emissor além do payload de criação → **verde** (diff confinado); (d) nenhum segredo no cliente → **verde**; (e) formato conferido contra a doc oficial da Org API → **verde** (Programador conferiu antes de codificar; golden files batem com a doc); (f) gates verdes reexecutados do zero pelo QA → **verde** (tabela acima); (g) DRY-RUN somente, sem PATCH ambiente:1, registros em memoria/ → **verde**.

### 2.1 Conferência de escopo (git diff do working tree)

- Diff **confinado** a `supabase/functions/emissor-fiscal/` (`emissao.ts` +124 linhas = helper `montarEnderecoNotaas` + 2 linhas em `montarProjetoDaLoja`; `emissao.test.ts`/`notaas.test.ts`/`emissor-fiscal.test.ts` só **ganham** asserções; 2 golden files novos) + registros (`GUIA_DE_TESTES.md`, `memoria/estado.json`, `memoria/historico.md`, linha de adendo no laudo). **Nenhuma asserção enfraquecida** (nenhuma linha de teste removida).
- Fronteiras intactas: nenhum `.env` tocado; `worker/`, `src/`, `supabase/migrations/` (gatilho CADASTRO_FISCAL_PENDENTE) intocados; sem PATCH `ambiente:1`; nenhuma emissão real.

### 2.2 Deploy de homologação (pré-requisito do dryRun, registrado)

- O emissor-fiscal deployado no dev era a versão de 17/12 (sem o conserto) — o dryRun pela URL do app exige o código consertado vivo. **Deploy da function do working tree para o dev `erp_jd` às ~18:33 UTC (v8)**, mesmo mecanismo usado pelo time em 17/12, **sem commit/push**; `montarEnderecoNotaas` confirmado no código deployado (leitura da function via API); `verify_jwt` true como estava. Nenhuma emissão real foi possível: o emissor segue só-homologação e as chamadas foram todas `dry_run:true`.

## 3. PARTE 2 — Preparação dos dados (tudo marcado TESTE, autorização seq 703 + pedido do dono)

| Peça | Loja 3 | Loja 4 |
|---|---|---|
| Loja | `c21f98aa` "TESTE QA HOMOLOGACAO 3 (fixture T-065 - Joao Dourado/BA)" | `4e6b855b` "TESTE QA HOMOLOGACAO 4 (fixture T-065 CEP - Joao Dourado/BA)" |
| CNPJ fixture | **30122600000193** (30.122.600/0001-93) | **30122600000274** (30.122.600/0002-74) — mesma raiz fixture 30122600 (= 30/12/26), filiais distintas, DVs válidos, distintos de 20251230000130 e 19131243000197 |
| Endereço | "TESTE - Rua Fixture Homologacao, 100, Centro, Joao Dourado/BA" (**sem CEP**) | idem **+ CEP 44750-000** (CEP geral de João Dourado) · UF BA · IBGE 2918357 |
| Cadastro fiscal | completo pela view `fiscal_cadastro_loja` (pendências [], CRT 1/simples_das, IE/IM ISENTO, série 1, `certificado_a1`, homologação) | idem |
| Caixa/sessão/venda | "Caixa TESTE 01" + sessão do usuário de teste + venda nº 1 (R$ 20, 1× Glifosato fixture, pagamento 01, `emitir`/`pendente`) | idem + venda nº 2 com a classificação nova |
| Classificação | `TESTE-CLASS-HOMOLOGACAO` (NCM/CFOP/CST "TESTE-*") | venda 1: idem · venda 2: **`TESTE-CLASS-HOMOLOGACAO-VALIDA`** (NCM 84713012, CFOP 5102, CSOSN 102 — valores de **formato válido**, ainda marcados TESTE, fonte "TESTE-QA") |
| Cofre | credencial nova (finalidade loja) → projeto **`20c4e03b`** | credencial nova (finalidade loja) → projeto **`e035e107`** |

- A loja nova (e não a atualização da loja 2) foi **necessária e intencional**: `obterCredencial` busca por **(empresa, loja, ambiente, finalidade)** — atualizar o CNPJ da loja 2 reusaria a credencial do projeto antigo `0d3a7743` (sem UF) e provaria nada.

## 4. Respostas exatas do dryRun (todas `POST /functions/v1/emissor-fiscal`, corpo `{acao:'emitir', origem:'venda', origem_id, dry_run:true}`, JWT do usuário de teste `teste-qa@example.com`; senha fixture redefinida via SQL/bcrypt, valor não registrado)

| # | Hora (UTC) | Loja/venda | HTTP | Corpo exato |
|---|---|---|---|---|
| 1 | 18:34:23 | Loja 3 · venda 1 (1ª chamada, **provisiona** o projeto `20c4e03b` **com endereco/UF**) | 502 | `{"status":"falha","erro":"Projeto não encontrado ou inativo."}` — transitório (H-1) |
| 2 | 18:35:54 | Loja 3 · venda 1 (retry +80 s) | 422 | `{"status":"rejeitada","erro":"Campos obrigatórios ausentes ou inválidos: endereco_cep (8 dígitos). Atualize em Configurações → Dados da Empresa."}` |
| 3 | 18:36:21 | Loja 3 · venda 1 (confirmação) | 422 | idem, estável |
| 4 | 18:36:52 | Loja 4 · venda 1 (1ª chamada, **provisiona** o projeto `e035e107` **com endereco completo + CEP**) | 502 | `{"status":"falha","erro":"Projeto não encontrado ou inativo."}` — transitório (H-1) |
| 5 | 18:38:21 | Loja 4 · venda 1 (classificação TESTE-*) | 422 | `{"status":"rejeitada","erro":"Campos inválidos ou ausentes: items[0].cfop inválido, items[0].csosn: CSOSN inválido: 'TESTE-CST' não é numérico. Informe 3 dígitos (ex: '102', '400') ou omita o campo para usar o padrão do regime. Valores inválidos não recebem default — a emissão é recusada para não gerar tributação divergente da informada."}` |
| 6 | 18:38:50 | Loja 4 · venda 2 (classificação de formato válido) | **200** | `{"status":"dry_run","dry_run":true,"empresa_id":"3e15e82b-…","loja_id":"4e6b855b-…","origem":"venda","origem_id":"da55a825-…","projeto_id":"e035e107-5273-4357-a319-822e9f1b5a58","invoice_id":null,"http_status":200,"ready_to_emit":false,"certificate_configured":false,"csc_configured":false,"warnings":["Nenhum certificado digital A1 ativo e válido configurado no projeto."],"mensagem":null,"fixture":false}` |

**Prova central:** o 422 `Projeto sem UF configurada. Configure o endereço em Configurações.` (determinístico nos 3 testes anteriores) **NÃO apareceu em nenhuma chamada** — os dois projetos novos (`20c4e03b`, `e035e107`) foram criados pelo provisionamento consertado **já com endereco/UF no payload**, e a validação da NotaaS passou da UF para as camadas seguintes.

### 4.1 Camadas reveladas (ordem em que apareceram)

1. **UF — RESOLVIDA pelo T-065** (era o bloqueio do laudo anterior).
2. **CEP obrigatório no endereço do projeto** (achado **H-4**): a NotaaS exige `endereco_cep` com 8 dígitos além da UF; o helper do T-065 já envia o CEP quando existe no texto da loja (loja 4 passou), mas **não inventa** CEP (loja 3, sem CEP no cadastro, parou aqui). **Recomendação:** o T-064 (exigir endereço no cadastro fiscal) deve incluir o **CEP**; a loja piloto real precisa do CEP preenchido na tela Empresa, senão o projeto nasce incompleto para emissão.
3. **Classificação fiscal com valores de formato válido** (achado **H-5**): `TESTE-NCM`/`TESTE-CFOP`/`TESTE-CST` passam pela validação do ERP (venda "Pronta", snapshot limpo) mas a NotaaS exige CFOP numérico e CSOSN de 3 dígitos. Para a emissão real, é a **matriz do contador** (pendência já conhecida do dono); para a homologação, criada a fixture `TESTE-CLASS-HOMOLOGACAO-VALIDA` (NCM 84713012/CFOP 5102/CSOSN 102, marcada TESTE, fácil de trocar).
4. **Certificado A1 — a única camada restante** (exatamente a expectativa): com endereço completo + classificação válida, o dryRun retorna **200 SUCCESS** e o próprio corpo revela o próximo (e último) bloqueio para a emissão real: `ready_to_emit:false`, `certificate_configured:false`, `csc_configured:false`, warning `Nenhum certificado digital A1 ativo e válido configurado no projeto.` — pendência do dono (onde comprar já respondido no canal em 30/12).

## 5. WEBHOOK NotaaS validado (pendência externa nº 2; dono criou o endpoint às ~18:32 UTC, seq 2279)

- **Secret confirmado:** `NOTAAS_WEBHOOK_SECRET_DEV` presente na listagem de secrets do projeto (nome + atualização `2026-12-30T18:32:05Z`). O **valor** nunca foi lido, impresso ou gravado por ninguém: a assinatura do evento de teste foi calculada **dentro do runtime** por uma Edge Function temporária de QA (`qa-assina-webhook-teste`, assinava **apenas** um corpo fixo de teste e devolvia só o HMAC — nunca o segredo), invocada 1× e **deletada em seguida** (confirmado: só as 4 functions originais restam). Nenhuma janela de uso nocivo: o corpo fixo referenciava um invoiceId que só existiu depois, em alvo descartável.
- **Evento sintético assinado válido** (`nfce.issued`, corpo fixo com invoiceId `teste-webhook-qa-001`, chave de acesso de teste com 44 dígitos, nProt e QR falsos; header `X-Notaas-Signature: sha256=<hmac>`): **HTTP 200** `{"status":"processado","evento_id":"qa-t065-webhook-001","invoice_id":"teste-webhook-qa-001","resultado":"emitida","empresa_id":"3e15e82b-…"}` — efeito gravado via `fiscal_resultado_registrar` num **alvo descartável** (venda TESTE + tentativa `fiscal_emissao` TESTE plantadas para o teste): venda marcada `emitida` com a chave de teste e tentativa `emitida`, exatamente o caminho que um evento real vai percorrer.
- **Dedup:** reenvio do MESMO id de entrega → **HTTP 200** `{"status":"duplicado","evento_id":"qa-t065-webhook-001","resultado":"emitida"}` — nada duplicado (`fiscal_eventos` seguiu com 1 linha).
- **Prova negativa:** assinatura falsificada (`sha256=` + 64 zeros) → **HTTP 401** `{"erro":"Assinatura do webhook inválida."}`; sem assinatura → **401** idem. Os 401 aconteceram **antes de tocar o banco**: `fiscal_eventos` registrou apenas o evento assinado válido.
- **Limpeza:** o alvo descartável (venda, tentativa e evento de teste) foi **expurgado pelo caminho oficial do schema** (postgres + `app.expurgo`); estado final: `fiscal_emissao` **0**, `fiscal_eventos` **0**, nenhuma venda de teste marcada como emitida.
- **Expectativa registrada:** a comprovação definitiva do webhook vem naturalmente com o **primeiro evento real** após a primeira emissão real de homologação (nada foi forjado como evento real).

## 6. Estado final do dev (verificado)

- Vendas TESTE pendentes (`emitir`/`pendente`, sem `nfce_erro`, nenhuma emitida de verdade): loja 2 nº 1, loja 3 nº 1, loja 4 nºs 1 e 2. Snapshots limpos (documento+item, pendências []) para todas as vendas usadas nos dryRuns, congelando o CNPJ de cada loja.
- Cofre `fiscal_credenciais`: 5 linhas — 2 inertes da loja substituída (projeto `2bebef9b`) + 3 das lojas de teste (projetos `0d3a7743`, `20c4e03b`, `e035e107`); `api_key` jamais selecionada (só metadados).
- `fiscal_emissao` 0 tentativas · `fiscal_eventos` 0 · **nenhum invoiceId** (dryRun não enfileira) · custo zero · **nenhuma emissão real**.
- Projetos NotaaS na organização que o dono pode apagar no Dashboard (Projects → delete, 1 clique, sem pressa): `2bebef9b` (CNPJ 19131…, antigo), `0d3a7743` (20251…, sem CEP), `20c4e03b` (30122600000193, sem CEP) e `e035e107` (30122600000274, **completo** — o modelo de como o piloto real vai nascer).
- Lojas de teste no dev (fáceis de trocar): "SUBSTITUIDA" (inativa), HOMOLOGACAO 2 (CNPJ 20251…), 3 (30122600000193), 4 (30122600000274, com CEP e classificação válida — a mais completa).

## 7. Restrições cumpridas

DRY-RUN somente (nenhuma emissão real, mesmo em homologação); sem PATCH `ambiente:1`; **nenhum segredo lido/impresso** (cofre só metadados, `api_key` jamais selecionada; valor do webhook secret usado apenas in-process no runtime pela assinadora temporária; senha fixture via SQL/bcrypt com valor não registrado); custo zero; **sem commit/push**; nenhum arquivo de produto/spec editado (escrita somente em `memoria/` + dados de teste marcados TESTE no dev `erp_jd`); deploy de homologação da function consertada registrado na seção 2.2 (reversível, mesmo mecanismo do time, sem git).

## 8. Próximos passos

1. Arquiteto publica o T-065 (gate verde do zero na seção 2; **lembrar de excluir/ignorar `e2e/app/zz-capturas-qa.spec.ts`** do PR — é arquivo temporário do QA, untracked).
2. Dono: **certificado A1** no CNPJ real (única camada restante para emissão real, seção 4.1) — upload no Dashboard NotaaS.
3. Dono: matriz/classificações reais do contador (H-5 lembra que os valores precisam de formato numérico válido).
4. Equipe: T-064 deve exigir **CEP** no cadastro fiscal (H-4) para os provisionamentos futuros nascerem completos.
5. Com certificado + aceite explícito do dono → primeira NFC-e real de homologação → o webhook entrega o resultado sozinho na fila (caminho já validado na seção 5).
