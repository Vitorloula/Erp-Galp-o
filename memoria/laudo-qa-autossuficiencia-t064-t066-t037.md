# Laudo QA — Ciclo da autossuficiência do cliente (T-064 + fatia 1b + T-066 + T-037) — gates reexecutados do zero

**Data:** 30/12/2026 · **QA:** reexecução independente no working tree de `D:\ErpGalpao` (sem commit/push, sem edição do QA em produto ou spec) · **Pedido do dono:** canal erp-galpão, seq 2441 ("Faça o topico 1,2 e 3") · **Fluxo:** Arquiteto → Designer (specs) → Programador (entrega) → **QA (este laudo)** → gate mecânico → publicação (Arquiteto).

**Fontes conferidas antes do gate:** `memoria/plano-autossuficiencia-cliente.md`, `agents/regras_projeto.md`, `agents/REGRAS_E2E.md` e as 3 specs (`memoria/spec-cadastro-fiscal-endereco-ui.md`, `memoria/spec-classificacao-fiscal-ui.md`, `memoria/spec-ajuda-sac-ui.md`).

---

## 1. Resumo do veredito

**GATE MECÂNICO: APROVADO — 7/7 gates verdes na reexecução independente do zero + escopo 4/4 conforme às specs (T-064 com fatia 1b, T-066, T-037, fronteiras gerais).** Registro factual: nenhum agente aprova ou reprova; o veredito é a leitura dos logs abaixo. O Arquiteto espelha este laudo nas issues #46/#47/#24 e publica um PR por tópico.

## 2. Gates reexecutados do zero (números lidos dos logs; um gate por vez, log + exit conferidos antes do próximo; nenhuma bateria em paralelo)

| # | Gate | Resultado real | Exit | Log |
|---|---|---|---|---|
| 1 | `npm run lint` | 0 erros | 0 | `%TEMP%/opencode/qa-gate-lint.log` |
| 2 | `npm test` | **971/971 em 71 arquivos** (31,84 s; start 17:27:24) | 0 | `qa-gate-test.log` |
| 3 | `npm run test:sql` | **749 verificações OK / 0 falhas** | 0 | `qa-gate-sql.log` |
| 4 | `npm run build` | verde, **PWA 28 entradas (1118,64 KiB)** | 0 | `qa-gate-build.log` |
| 5 | `npx tsc -p e2e` | 0 erros | 0 | `qa-gate-tsc.log` |
| 6 | `deno check` emissor-fiscal (index/handler/notaas/banco/emissao) | 5 módulos ok | 0 | `qa-gate-deno.log` |
| 7 | Playwright completo modo CI (CI=1, `--workers=1 --retries=1 --timeout=60000 --max-failures=3`, 8 projetos, 2 viewports, build de produção) | **316 testes = 313 passou / 0 falhou / 3 pulados em 13,7 min** (17:45–17:58:46) | `passed` (ver §3) | `qa-gate-e2e-full2.log` |

- Gates 1–6: janela única às 17:26–17:29 locais (20:26–20:29 UTC). Gate 7: reexecutado às 17:45–17:58 (21:45–22:58 UTC) na sessão de follow-up, após o encerramento da sessão anterior anular a primeira rodada (§3).
- Zero flakes/retries no gate 7: nenhuma linha `flaky`/`failed` no log; `failedTests: []` no veredito da ferramenta. Os 3 pulados são os mesmos legítimos dos ciclos anteriores. Dos 316, **2 são do meu arquivo temporário untracked `e2e/app/zz-capturas-qa.spec.ts` (fora do futuro PR; produto = 314 = 311 passou / 0 falhou / 3 pulados)** — mesma conta do relato do Programador.
- Especificações do ciclo, todas verdes na suíte: `fiscal-cadastro.spec.ts` 14 (7 cenários × 2, incl. CEP inválido), `classificacao.spec.ts` 12 (6 × 2), `ajuda.spec.ts` 4 (2 × 2), `paginas-publicas.spec.ts` 2 (1 × 2) — 32/32.

## 3. Nota de execução do gate 7 (transparência completa)

1. **Execução 1 (sessão anterior, `qa-gate-e2e-full.log`) — ANULADA, não é evidência de defeito.** A suíte sobreviveu ao encerramento da sessão, mas os servidores de teste (5180/5182) ficaram órfãos; durante a limpeza de portas às 17:44 o QA os encerrou no meio da rodada, e a colisão do `test-results/` com a execução nova gerou os erros `ENOENT` de traces. O resumo dela (231 passou / 3 falhou / 1 flaky / 78 não rodaram) é **artefato dessa limpeza**, não falha de produto.
2. **Tentativa 1 da execução final** falhou rápido no webServer: a porta 5180 ainda estava ocupada pelo órfão (log `qa-gate-e2e-full2-tentativa1-porta.log`). Relançada às 17:45 com as portas livres; a partir daí, limpa até o fim.
3. **Exit code do gate 7:** o runner `.cmd` não gravou o `echo EXIT=` por um bug clássico de batch (`npx.cmd` chamado sem `call` num `.cmd` transfere o controle e o echo nunca roda; runner já corrigido para usos futuros). O código de saída está evidenciado pelo **veredito gravado pelo próprio Playwright** em `test-results/.last-run.json` (17:58:46): `{"status": "passed", "failedTests": []}` — equivalente exato de EXIT=0 (o Playwright só devolve 0 com status `passed`) — somado ao resumo do log sem nenhuma linha de falha.
4. Processo disparado via `Start-Process` (fora da árvore da sessão), comprovadamente independente do encerramento da sessão.

## 4. Delta de unitários 968 → 971 reconciliado (evidência)

- O Programador registrou **968/968 em 71 arquivos**: confirmado nos logs dele (`%TEMP%/opencode/test-out.txt`, rodada 16:57:31, e `gate-test.txt`, rodada 17:02:11 — ambas 968/968 em 71 arquivos).
- `src/lib/dados/fiscal.test.ts` foi editado às **17:04** — DEPOIS dessas duas rodadas e ANTES dos gates seguintes dele (deno check 17:12; suíte e2e 17:09–17:24) e da minha reexecução (17:27). A edição acrescentou **3 testes da camada de dados do T-066**: "lista classificações da empresa ordenadas por código e versão decrescente" (:191), "cria classificação completa já ativa, sem versão (gatilho calcula) e traduz erro do banco" (:212) e "lista os ids de classificação usados pelos produtos da empresa" (:244) — 9 testes no arquivo hoje.
- Minha reexecução: **971/971 nos MESMOS 71 arquivos**. Nenhum arquivo de produto mudou depois das 17:04 (mtimes conferidos: última alteração do tree = 17:04, `fiscal.test.ts`; registros de memória às 17:25 não são produto). O QA não editou nada (só leitura e logs em `%TEMP%`).
- **Conclusão:** mesmo working tree da entrega; o número do relato dele apenas desatualizou em relação ao último ajuste dele (rodada de unitários anterior à edição das 17:04). Suíte verde em ambas as contagens — nenhum impacto no gate.

## 5. Conformidade de escopo — 4/4 CONFORME

### 5.1 T-064 — cadastro fiscal exigindo endereço/UF/IBGE/CEP (spec seções 1–7) — CONFORME
- **Migration `20261230120000_fiscal_cadastro_endereco_cep.sql`:** `lojas.cep text` com check `cep is null or cep ~ '^\d{8}$'`; grant `update (cep)` a `authenticated` no padrão da 20261216140000; normalização no gatilho (`regexp_replace \D` + `nullif` — não-parseados não viram dado).
- **`app.fiscal_cadastro_pendencias` de 12 args** com as strings novas EXATAS da spec seção 3 ("Informe o endereço da loja (rua, número, bairro, cidade).", "Informe a UF da loja.", "UF da loja inválida: use a sigla do estado (ex.: BA).", "Informe o código IBGE do município da loja.", "Código IBGE inválido: são 7 dígitos do município.", "Informe o CEP da loja.", "CEP da loja inválido: informe os 8 dígitos."); UF válida = lista canônica de 27 siglas; as 8 pendências/strings antigas **idênticas** (e2e continua dependendo delas).
- **View `fiscal_cadastro_loja` recriada** (`security_invoker`, mesmas colunas + `endereco/uf/cod_municipio_ibge/cep`); versão de 8 args dropada só depois de todos os chamadores recriados.
- **Gatilho `lojas_fiscal_validar` recriado** normalizando os 4 campos novos e mantendo erro, **hint `CADASTRO_FISCAL_PENDENTE`** e bloqueio de produção idênticos; **`fiscal_snapshot_registrar`** recriado chamando a versão de 12 args; **contexto do emissor já lê a view** (o `cadastro_pendente` aperta sem editar Edge Function nesta parte).
- **UI:** bloco de localização no topo do grid do `form-cf` (Endereço `sm:col-span-2`, UF, CEP com máscara `formatarCep` 00000-000, IBGE `inputMode="numeric"`), campo Endereço movido do modal (Editar/Nova loja ficou só Nome + ativo), erros locais com foco no campo.
- **E2E:** `fiscal-cadastro.spec.ts` atualizado 7 → **11 pendências** + helper com os 4 campos + cenário novo de CEP inválido (erro exato, foco, zero chamadas ao banco) — 14/14 nos 2 projetos. **test:sql +9 provas.**
- Nota cosmética (sem efeito funcional): cabeçalho de comentário duplicado na seção 5 da migration (linhas 251–256); só comentário.

### 5.2 Fatia 1b do T-064 (única exceção de Edge Function do ciclo, decisão do Arquiteto na issue #46) — CONFORME
- Diff confinado a `emissor-fiscal/emissao.ts` (+17 linhas: `loja_cep` nas interfaces `ContextoEmissao`/`ContextoLoja`; `montarEnderecoNotaas` prioriza a coluna, **só 8 dígitos**; coluna preenchida mesmo inválida bloqueia o texto — coluna vence; texto só quando a coluna está vazia; nada inventado) + `emissao.test.ts` (+79) + `emissor-fiscal.test.ts` (+22, caso de provisionamento). Nenhuma outra edição em Edge Functions.
- **Golden files do T-065 não precisaram mudar — e isso é correto:** eles já continham `endereco.cep: "01310100"` (o T-065 extraía o CEP do texto); o payload com o CEP da coluna nova é idêntico, provado por `toEqual(PROJETO_COM_ENDERECO)` passando.
- **4 casos exigidos presentes:** CEP na coluna, só no texto, ambos (coluna vence e o CEP do texto não vaza), nenhum (coluna inválida não vira dado e não cai no texto).
- `deno check` nos 5 módulos exit 0; provisionamento sempre `ambiente: 2` (homologação); **sem PATCH ambiente:1; emissão real/produção bloqueadas.**

### 5.3 T-066 — UI de classificação fiscal versionada (spec) — CONFORME
- **SEM migration nova** (a única nova do tree é a do T-064); imutabilidade de `fiscal_classificacao` preservada: nenhum `UPDATE`/`DELETE` na tabela em `src` (só `listarClassificacoes` (select) e `criarClassificacao` = **INSERT** com `situacao: 'ativa'`, versão calculada pelo gatilho — nunca rascunho).
- Validação local espelhando H-5 com mensagens exatas: `NCM deve ter 8 dígitos.` / `CFOP deve ter 4 dígitos.` / `CST/CSOSN deve ter 3 dígitos.` (só dígitos, `errosClassificacaoLocal`); confirmação obrigatória do contador (checkbox) e vigência/fonte visíveis.
- **Vínculo no ProdutoForm:** `select p-classificacao` com `versaoCorrente` (ativa, vigente, maior versão por família) + botão **"Copiar códigos para o produto"** + `classificacao_fiscal_id` no `salvar_produto`.
- **Nenhum valor fiscal real codificado:** `DADO-CONTADOR-*` só em arquivos de teste.
- E2E `classificacao.spec.ts` 12/12 (6 cenários × 2 projetos).

### 5.4 T-037 — Ajuda/SAC (spec) — CONFORME
- `src/lib/contato.ts` com `SUPORTE { whatsapp: '', email: '' }`; **nenhum link `wa.me`/`mailto:` no DOM** com campos vazios (provado pelo unit `fluxos-iniciais.test.tsx:279` e pelo e2e `ajuda.spec.ts`, 4/4) + aviso literal de pendência; com strings preenchidas os botões aparecem com os valores visíveis (unit :289/:293).
- Rota `/ajuda` (App.tsx), item Ajuda em `Mais`, link "Precisa de ajuda? Ver a central de ajuda" no BoasVindas; `public/ajuda.html` **sem JavaScript (0 tags `<script>`)**, `lang="pt-BR"`, robots index,follow, mesmas 7 perguntas, aviso de contato pendente, links relativos privacidade/termos e voltar (e2e `paginas-publicas.spec.ts` 2/2).
- FAQ ancorada nos docs reais (PILOTO/MANUAL/DOCUMENTACAO); **nenhum contato inventado** (pendência do dono registrada).

### 5.5 Fronteiras gerais — CONFORME
- `FISCAL_ATIVO = true` e `WHATSAPP_ATIVO = false` intactos (`src/lib/recursos.ts` não modificado); **`worker/` intacto** (git status limpo para o diretório); **migrations existentes preservadas** (única nova = T-064); **`.env`** é gitignored (não verificável por git; nenhum caminho deste ciclo o toca, nenhum segredo lido/impresso).
- `e2e/app/zz-capturas-qa.spec.ts` (temporário do QA) e `check.mjs` (rascunho do Programador) **untracked e fora do futuro PR** — lembrar o corte no PR.
- Permissões por papel preservadas (dono edita, equipe visualiza — coberto por e2e/unit); **zero custo**; **sem commit/push**; nenhuma edição do QA em produto ou spec.

## 6. DryRun opcional (não executado — decisão do QA)

O dryRun da fatia 1b com CNPJ fixture novo exigiria aplicar a migration nova e deployar a function no dev — mudança de estado fora do escopo do gate (e o briefing marca o dryRun como opcional, não requisito). O payload da fatia já está provado sem custo: golden files (payload com CEP da coluna idêntico ao golden do T-065), 4 casos do `emissao.test.ts` e o caso de provisionamento do `emissor-fiscal.test.ts`. O caminho vivo no dev fica para depois da publicação, no padrão do T-065.

## 7. Registros e próximo passo

- Laudo (este arquivo) + `memoria/estado.json` (T-064/T-066/T-037 → `aprovado_aguardando_publicacao`; `plano_atual` com etapa/andamento/próximo passo) + `memoria/historico.md` + `GUIA_DE_TESTES.md` (gate do QA).
- Issues #46/#47/#24: espelhamento pelo Arquiteto com este laudo (fechamento só com gate aprovado).
- Próximo: Arquiteto publica **um PR por tópico** (diff confinado; `zz-capturas-qa.spec.ts` e `check.mjs` fora), CI verde, merge em `saas`.
- Pendências externas inalteradas (dono): certificado A1 no CNPJ real, matriz/classificações reais do contador (T-066), contatos reais de suporte (T-037), aceite explícito para a 1ª NFC-e real.
