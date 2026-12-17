# Plano de Testes — Emissão fiscal em homologação (T-048, P3–P5)

**Item:** T-048 · **Data:** 16/12/2026 · **Autor:** QA ERP
**Origem:** pedido do dono no canal (seq 433): *"Depois que colocar essas informações como já tem a chave nas secrets, teste uma emissão de nota para essa loja teste que você criou e valide todo o fluxo e aumente a cobertura de teste"*.
**Segredo confirmado pelo dono:** `NOTAAS_ORG_API_KEY_DEV` já registrado nos secrets do Supabase (nome fixado pelo Arquiteto; o QA não lê nem valida o valor — só o código server-side o faz no dryRun).

Este plano define **o que o QA executa e exige** quando o Programador entregar o P3 (emissor server-side) e o P4/P5 (integração NotaaS, webhook, idempotência). Ele também registra **o estado verificado hoje**, para ninguém assumir que a emissão já pode rodar.

---

## 1. Estado verificado em 16/12/2026 (QA, ferramenta + SQL no dev)

| Peça | Estado | Evidência |
|---|---|---|
| Chave da Org NotaaS | **Registrada** (nome `NOTAAS_ORG_API_KEY_DEV`) | dono confirmou no canal; valor não é lido por design |
| Emissor fiscal (P3/P4) | **Não existe** | `supabase/functions/` só tem `admin-ia`, `cobranca-asaas`, `webhook-cobranca` |
| Webhook NotaaS | **Não existe** | idem |
| UI do cadastro fiscal (P2-UI) | **Em implementação** (spec entregue; sem código no tree ainda) | spec `memoria/spec-cadastro-fiscal-ui.md` |
| Migrations fiscais no banco dev | **Não aplicadas** | última migration no dev: `20261120120000_agente_ia`; sem `fiscal_classificacao`/`fiscal_snapshot`/colunas fiscais em `lojas` |
| Edge Functions deployadas | **Nenhuma** | lista vazia no projeto dev |
| Loja de teste no dev | **Existe, sem dados fiscais** | empresa "TESTE QA" com "Loja principal" (e outras lojas de teste), todas com `cnpj=null`, `crt=null`; as colunas fiscais nem existem lá |
| Modelo fiscal no tree | **Aprovado pelo gate** (P1, P2, A1, A2) | laudos nos ciclos de 16/12 em `memoria/historico.md` |
| Cobertura pós-P2 | **Sem regressão** | `test:cobertura`: 96,27 st / 90,62 br / 95,12 fn / 97,68 lin (thresholds 90/90/90/90); pastas: todas ≥85 (piores `pdv` br 85,56, `pages` br 89,47) |

**Conclusão honesta:** a emissão de teste **não pode rodar hoje** — falta o emissor (P3/P4) ser construído, as migrations aprovadas serem aplicadas no dev (push coordenado, nunca aplicação direta pelo QA) e a loja de teste receber os dados fiscais pela UI nova. O caminho até a primeira nota segue em §2.

## 2. Cadeia de desbloqueio até a primeira nota de teste

1. **P2-UI implementada e aprovada no gate** (Programador → QA) — seção "Cadastro fiscal da loja" em /empresa.
2. **Migrations fiscais aprovadas aplicadas no dev** (commit/push coordenado; nenhuma migration aplicada sem push — regra §8.6 do plano fiscal).
3. **Dono preenche os dados da loja de teste** pela UI (CNPJ, inscrições, série, certificado-ou-procuração, CRT, regime IBS/CBS). Sem certificado real, o **dryRun** valida a integração inteira sem consumir crédito — é o primeiro teste.
4. **P3:** Edge Function emissor + cofre `fiscal_credenciais` + RPC de resultado (gravação de nota deixa o cliente; achado A-3).
5. **P4:** emissão NFC-e 65 em homologação com `dryRun: true` primeiro; depois emissões reais de homologação com golden files.
6. **P5:** idempotência, reconciliação diária e contingência.
7. **QA executa a bateria deste plano** (§4) e o gate mecânico decide cada passo.

## 3. Cobertura exigida por camada (aumento de cobertura a cobrar do P3/P4/P5)

Padrão de referência: as functions aprovadas `cobranca-asaas` (18 testes, golden files) e `webhook-cobranca` (23 testes) — cliente HTTP isolado por interface, fixtures gravadas, prova de que segredo não vaza em resposta/erro, `deno check` verde.

**3.1 Unitários / golden files (vitest, rodar via `npm test`)**
- Cliente NotaaS isolado por interface com respostas gravadas: `202 + invoiceId`, rejeitada, timeout, `idempotentReplay`, `409` (payload divergente na mesma chave), cancelamento.
- Handler do emissor: sem `NOTAAS_ORG_API_KEY_DEV` responde `nao_configurado` **sem tocar na NotaaS**; loja com pendência de cadastro/classificação **não emite** (usa a view `fiscal_cadastro_loja` e a validação da classificação — nunca presume); segredo não aparece em resposta, erro ou log; nenhuma variável `VITE_*`.
- Idempotência (P5): mesma `Idempotency-Key` + mesmo payload não emite duas notas; payload diferente devolve 409 e vira pendência visível; **antes de reenviar, sempre consultar** (`GET /api/v1/invoices/{id}/status`), nunca reemitir às cegas.
- Webhook: `X-Notaas-Signature` (HMAC) falsificado sai com 401 **antes** de tocar o banco; evento duplicado não grava duas vezes; gravação de chave/QR/protocolo só via RPC `SECURITY DEFINER` com `search_path` fixo.

**3.2 Provas SQL (`scripts/testar-sql.mjs`)**
- Negativas de cofre: **nenhum papel** (dono/gerente/caixa/estoquista/visitante) lê ou escreve `fiscal_credenciais` (§8.2 do plano fiscal); gravação de resultado fiscal só por RPC server-side (`service_role`).
- RPCs novas `SECURITY DEFINER` com `search_path = ''`, revogadas de `public/anon/authenticated`.
- Migrations aplicadas **do zero e sobre schema anterior** (padrão já usado no P2), com rollback documentado.
- Idempotência no banco: reprocessar o mesmo evento/invoice não duplica linha nem sobrescreve resultado.

**3.3 E2E (Playwright, `--workers=1`, 2 projetos)**
- Spec novo da fila com **emissor mockado** (golden): pendente → emitida (chave/QR aparecem), rejeitada com motivo em pt-BR, pendência de dias anteriores, reimpressão de DANFE distingue comprovante não fiscal de nota autorizada.
- Regressão: `vendas-fila`, `pdv`, `servicos` (P6), `equipe-empresa`, `navegacao` sem falhas novas.

**3.4 Homologação real (com a chave das secrets; só após 3.1–3.3 verdes)**
Sequência fixa, uma etapa por vez, tudo registrado com invoiceId:
1. **dryRun** (sem certificado, custo zero): valida autenticação, cadastro, schema e `readyToEmit`.
2. **NFC-e autorizada** em homologação: conferir chave de acesso, protocolo, QR e DANFE reimpresso.
3. **Rejeitada**: motivo em pt-BR, venda segue pendente visível (nunca "sem nota" automática).
4. **Duplicada**: mesmo idempotency-key → `idempotentReplay`, nada novo emitido.
5. **Timeout**: webhook não confirma → fila pendente; polling de reconciliação resolve **sem reemitir**.
6. **Cancelamento** dentro do prazo legal em homologação.
7. **Webhook assinado** processado + **evento duplicado** ignorado.
8. **Reconciliação diária verde** por N dias seguidos (critério §8.11: ≥7 dias para o estágio B).

## 4. Gates que o QA reexecuta por entrega (gate mecânico decide)

- P2-UI: lint, `npm test`, `test:sql`, build, `tsc -p e2e`, Playwright (`fiscal-cadastro.spec.ts` novo + `equipe-empresa` + regressão `navegacao`/`modais`/`equipe-papeis`), 2 projetos, `--workers=1`.
- P3: idem + `deno check` do emissor + provas SQL do cofre.
- P4: idem + golden files + e2e com emissor mockado + **sequência de homologação §3.4 (1–6)**.
- P5: idem + testes de duplicidade/retry + reconciliação.
- Restrições em todos: `FISCAL_ATIVO=false` inalterado; `worker/` intocado; nenhum `.env`; sem commit/push pelo QA; nenhuma chave no cliente (`grep -rn "ntaas\|NOTAAS" src/` limpo).

## 5. Pendências que não dependem do QA

| # | Pendência | Quem |
|---|---|---|
| 1 | Preencher os dados da loja de teste na UI nova (após P2-UI + migrations no dev) | Dono |
| 2 | Certificado A1 (.pfx) ou procuração RFB — **dryRun dispensa** | Dono + contador |
| 3 | Credencial do projeto da loja (por CNPJ) no cofre `fiscal_credenciais` | Programador (P3) |
| 4 | Cadastrar a URL do webhook no Dashboard NotaaS | Dono/Programador (P4) |
| 5 | Valores reais da matriz/classificação (placeholders `DADO-CONTADOR-*`) | Contador |
