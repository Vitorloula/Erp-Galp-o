# Laudo QA — T-061: Fluxo de nota fiscal visível ao usuário final (FISCAL_ATIVO=true) — 29-30/12/2026

**Ciclo:** T-061 · Issue #38 · Etapa 3/3 (Arquiteto → Programador → **QA**; plano `memoria/plano-expor-fluxo-fiscal.md`).
**Entrega validada:** working tree de `D:\ErpGalpao` sobre a `saas` b1e669e (sem commit/push).
**Método:** reexecução dos gates do zero em janela única, sem concorrência; suite Playwright no **modo CI** (`--workers=1 --retries=1 --timeout=60000 --max-failures=3`) contra o **build de produção** (o servidor do e2e compila com `vite build` e serve via preview, `e2e/servidor.mjs`) nos 2 viewports (computador e celular). Escopo conferido item a item em código e diffs.

---

## 1. Gates reexecutados do zero (todos verdes, zero flakes — nenhum retry em toda a suite)

| Gate | Resultado | Duração |
|---|---|---|
| `npm run lint` (tsc -p . --noEmit) | 0 erros | < 1 min |
| `npm test` | **910/910** em 69 arquivos | 26,1 s |
| `npm run test:sql` | **740 verificações OK / 0 falhas** | — |
| `npm run build` | verde (PWA 26 entradas, 1108,60 KiB) | — |
| `npx tsc -p e2e` | 0 erros | < 1 min |
| Playwright **completo no modo CI** (todos os 8 projetos, 2 viewports de app) | **265 passou / 0 falhou / 3 pulados legítimos pré-existentes** | 11,8 min |

Números idênticos aos do Programador (265/0/3; a diferença de duração, 11,8 vs 14,0 min, é só a máquina/janela). O sumário final não registra nenhum `flaky` nem retry: **zero flakes**. `acesso/equipe-papeis` fechou **9/9** dentro da suite (incluindo o teste novo do gerente).

**Números por spec** (contagem por `--list` nos 2 projetos + o total da suite com **0 falhas** ⇒ todos passaram; o log do run guardou só o final, então a quebra por spec é derivada com rigor: com 0 falhas no total, cada teste listado passou):

| Spec | Testes |
|---|---|
| `vendas-fila` (T-056, fila NFC-e) | **12** (6 cenários × 2 projetos) |
| `empresa-redesign` (regressão T-060) | **10** (5 × 2) |
| `fiscal-cadastro` | **12** (6 × 2) |
| `equipe-empresa` (regressão T-060) | **12** (6 × 2) |
| `navegacao` (agora com `/fiscal`) | **30** |
| `modais` (wizard 4 etapas) | **12** |
| `lgpd` | **4** |
| `painel-estoque` (bloco fiscal do Painel) | **18** |
| `acesso/equipe-papeis` (+1 do gerente) | **9** |

## 2. Escopo conferido item a item (7/7 conforme)

**(1) Flag + 8 pontos no build real.** `FISCAL_ATIVO = true` (`src/lib/recursos.ts:15`, com comentário documentando que liga só a interface) e `WHATSAPP_ATIVO = false` (:16). Os 8 pontos conferidos no build de produção, desktop e celular: rota `/fiscal` no menu lateral e no "Mais" do celular (`navegacao` 30/30, com `/fiscal` na lista de telas); seção `#fiscal` em `/empresa` visível com o estado vazio "Regime não configurado" e o Cadastro fiscal pendente mantido (`fiscal-cadastro` 12/12); etapa Fiscal do produto como 4ª etapa do wizard (`modais` 12/12, `movimentar`, `formularios.test`); bloco fiscal do Painel com estado vazio e link para `/fiscal` (`painel-estoque` 18/18); aba "Fila NFC-e" com badges e ações (`vendas-fila` 12/12). O botão global "Emitir notas pendentes" segue oculto (`criarEmissorNFCe().configurado` = false, decisão D-9).

**(2) Fronteiras intactas.** `git diff` **vazio** em `supabase/functions/emissor-fiscal/` e `supabase/functions/webhook-notaas/` (sem edição nas Edge Functions), em `supabase/migrations/` (gatilho `CADASTRO_FISCAL_PENDENTE` intocado) e em `worker/`. Nenhum `.env` no tree. Zero custo: nada externo executado (a trava do próprio spec prova zero chamadas de rede ao emissor).

**(3) Trava T-056 — fila com emissor blindado.** `vendas-fila.spec.ts` (reescrito, 6 cenários × 2 projetos = 12): **guarda de rota** `page.route(/notaas\.com\.br|\/functions\/v1\//i)` que aborta e registra qualquer tentativa; **`afterEach` exige zero chamadas** (`expect(chamadasAoEmissor).toEqual([])`). Cenários conferidos um a um: venda do PDV decidida "Emitir" na Conferência entra como "Nota pendente" com o contador "1 pendentes · 0 com erro"; fila vazia com estado vazio e abas Vendas/Caixas funcionando; venda com erro mostra badge "Nota com erro" e o motivo no detalhe ("Rejeição 539…") e na lista; **"Reemitir" com emissor desligado avisa e não muda o status, sem nenhuma chamada de rede**; **"Marcar resolvida" com motivo** tira a venda da fila e grava `nfce_status='resolvida'` + `nfce_resolucao` **conferido por SQL no banco**; segunda venda concluída e numeração seguindo. NUNCA emissor real no CI — cumprido.

**(4) Permissões por papel.** `equipe-papeis.spec.ts` (+72 linhas): **caixa** vê "Conferência fiscal" no menu e a `/fiscal` em modo consulta (nota "Somente o dono ou o gerente decide a nota fiscal", sem "Fechar o dia"), vê a fila e o detalhe da venda pendente **sem nenhum botão** de reemitir/resolver (linha e detalhe); **estoquista** consulta `/fiscal` e a fila vazia; **gerente** decide "Emitir" na Conferência e resolve a venda na fila com motivo (teste novo). 9/9 verde.

**(5) Regressão do T-060.** `empresa-redesign.spec.ts`, `equipe-empresa.spec.ts` e `equipe-empresa.test.tsx` **sem nenhuma linha editada** (git status limpo deles) e verdes (10/10 e 12/12). O `ResizeObserver` (único ajuste de produto, `EmpresaConfig.tsx`) conferido no diff: com `#fiscal` visível, o conteúdo assíncrono muda a altura no meio do salto; o destino fica armado por 2 s e é realinhado com `scrollIntoView` suave; interação manual (wheel/touch/teclado/pointer) cancela; não quebra a navegação por grupos nem o hash `/empresa#cadastro-fiscal` (cenários do `empresa-redesign` com `expect.poll` do `aria-current` verdes).

**(6) Specs editadas legitimamente.** Todas com motivo documentado nos comentários ("T-061"): `fiscal-cadastro` trocou a asserção negativa (Conferência ausente com flag=false) pela positiva (presente com "Regime não configurado") — a flag mudou por decisão do dono, e "Cadastro incompleto (7)" segue; `etapas.ts`/`modais`/`movimentar` mantêm asserções dinâmicas (lêem o total de etapas do próprio indicador, nunca fixam lista); `navegacao` adiciona `/fiscal` (menu e Mais); `painel-estoque` adiciona o bloco fiscal; `recursos.test` espelha a flag; `formularios.test` caminha até a 4ª etapa e o teste novo persiste NCM/CFOP/CST-CSOSN/origem/CEST/unidade tributável. **Nenhuma asserção afrouxada sem motivo.** O diff do tree mostra **só** os arquivos deste ciclo além do publicado (10 de código/spec + registros `memoria/` e `GUIA_DE_TESTES.md`); `check.mjs` é o rascunho de debug pré-existente do Programador (questão aberta do dono, não do ciclo).

**(7) Etapa Fiscal sem classificação não bloqueia.** `formularios.test` salva produto com a etapa Fiscal vazia (`ncm/cfop/cst_csosn/origem` null) — opcional; os e2e do wizard de 4 etapas passam no banco de teste que só tem os placeholders `DADO-CONTADOR-*`; a venda só fica "Pronta" para decisão quando NCM/CFOP existem (cenário 1 planta via SQL, provando que a ausência não trava o cadastro — só deixa a decisão fiscal pendente, por design).

## 3. Observação do Programador validada

A **emissão real pelo app não existe neste ciclo**: o emissor segue o stub desligado no frontend (`configurado=false`, "Emitir notas pendentes" oculto, D-9; "Reemitir" avisa "Integração NFC-e não configurada" sem chamar rede). A tentativa real segue bloqueada no servidor: Edge Functions **sem edição** (emissor só ambiente homologação), gatilho `CADASTRO_FISCAL_PENDENTE` intocado e o 422 externo da chave NotaaS (CPF vs CNPJ PJ) de pé até o dono trocar a chave. Tudo confirmado pelo diff vazio nas functions, pela trava do spec (afterEach zero chamadas) e pelos gates SQL. **Nada neste ciclo emite, gasta ou desbloqueia emissão.**

## 4. Higiene do QA

Nenhuma edição do QA em produto ou spec. Sem commit/push; nenhum segredo lido (não há segredo nesta fatia); log da suite em `Temp/opencode` (só o final do run; quebra por spec derivada por `--list` + 0 falhas do total).

## 5. Conclusão — gate mecânico por critério

| Critério | Resultado |
|---|---|
| lint 0 | ✓ verde |
| npm test 910/910 (69 arquivos) | ✓ verde |
| test:sql 740/740 | ✓ verde |
| build + tsc e2e 0 | ✓ verde |
| Playwright modo CI completo 265/0/3, zero retries (vendas-fila 12, empresa-redesign 10, equipe-papeis 9) | ✓ verde, zero flakes |
| Escopo item a item (7 itens do briefing) | ✓ 7/7 conforme |
| Fronteiras (Edge Functions, gatilho, worker/, WHATSAPP, .env, custo) | ✓ confirmado |
| Trava T-056 (emissor mockado, guarda + afterEach zero chamadas) | ✓ confirmado |

**Todos os gates verdes na reexecução independente e o escopo 7/7 conforme o plano. O gate mecânico aprova a etapa 3/3 do T-061.** O QA não aprova por si; os números acima são a base da decisão. Publicação (PR + CI + merge na saas) fica com o Arquiteto, conforme o fluxo do canal.
