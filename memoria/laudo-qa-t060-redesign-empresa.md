# Laudo QA — T-060: Redesign da tela /empresa (4 grupos por âncora + resumo) — 29/12/2026

**Ciclo:** T-060 · Issue #35 · Etapa 3/3 (Arquiteto → Designer → Programador → **QA**).
**Entrega validada:** working tree de `D:\ErpGalpao` (sem commit/push), spec `memoria/spec-redesign-empresa.md`.
**Método:** reexecução dos gates do zero em janela única, `--workers=1`, 2 projetos, zero execuções concorrentes; escopo conferido item a item no código e nos diffs, sem aceitar números de cabeça.

---

## 1. Gates reexecutados do zero (todos verdes, zero flakes — nenhuma rodada precisou de retry)

| Gate | Resultado | Duração |
|---|---|---|
| `npm run lint` (tsc -p . --noEmit) | 0 erros | < 1 min |
| `npm test` | **909/909** em 69 arquivos | 26,7 s |
| `npm run test:sql` | **740 verificações OK / 0 falhas** | — |
| `npm run build` | verde (PWA 26 entradas, 1108,61 KiB) | — |
| `npx tsc -p e2e` | 0 erros | < 1 min |
| Playwright `--workers=1` (app-computador + app-celular): `empresa-redesign` + `fiscal-cadastro` + `equipe-empresa` + `navegacao` + `modais` + `lgpd` | **77 passou / 0 falhou / 1 pulado legítimo** (menu lateral recolhe no celular, desktop-only, pre-existente) | 3,3 min |
| `acesso/equipe-papeis.spec.ts` (`--workers=1`) | **8/8** | 41,3 s |

Números idênticos aos reportados pelo Programador. O novo `empresa-redesign.spec.ts` fechou **10/10** (5 cenários × 2 projetos) na primeira tentativa.

## 2. Escopo conferido item a item (7/7 conforme)

**(1) 4 grupos na ordem da spec, 7 cartões intactos, nenhum conteúdo reescrito.** `#grupo-empresa` (Dados da empresa) → `#grupo-lojas` (Lojas, Cadastro fiscal, Conferência fiscal gateada por `FISCAL_ATIVO`) → `#grupo-operacao` (Regras, Caixas) → `#grupo-conta` (Assinatura, Privacidade só dono). Prova de preservação de conteúdo: extraí do `git diff` todas as linhas de texto removidas de `EmpresaConfig.tsx` e verifiquei por script que cada uma existe **idêntica** no arquivo atual (as seções foram movidas, não reescritas; a única linha "perdida" foi o `import` do React, que ganhou `useCallback` e `Segmentado`). Rótulos que os e2e procuram confirmados no lugar: `Em dia`, `Teste grátis até`, `Cadastro completo`, `Cadastro incompleto (N)`, `Conferência fiscal`.

**(2) Âncoras nos mesmos elementos + link direto posicionando.** `#cadastro-fiscal` (`EmpresaConfig.tsx:773`) e `#fiscal` (:968) continuam em `section.cartao p-4` (mesmo padrão de antes, agora com `scroll-mt-28`); `/empresa#cadastro-fiscal` abre posicionado — provado no e2e cenário 1 (`heading "Cadastro fiscal da loja"` in viewport + `aria-current` migrou para "Lojas e fiscal" via `expect.poll`).

**(3) Resumo com os textos exatos da spec e `—` antes da fonte resolver.** Helper puro `chipsResumo` (`src/lib/empresa-resumo.ts`) com `N lojas ativas`/`1 loja ativa`/`Nenhuma loja`, `Fiscal: completo`/`Fiscal: N pendentes`/`Fiscal: 1 pendente` (só com ≥1 loja ativa), `N caixas ativos`/`1 caixa ativo`/`Nenhum caixa` (conta só `c.ativo === true`), degradação para `—` com fonte `null`, sem plano/assinatura (regra P3 anti-duplicação — nenhum texto do resumo colide com as asserções de página inteira dos specs). 8 testes unitários cobrem plural, singular, tom e ignorância de lojas inativas.

**(4) CRITÉRIO DE ACEITE: specs atuais sem nenhuma linha editada.** `git diff` **vazio** (zero linhas) em `fiscal-cadastro.spec.ts`, `equipe-empresa.spec.ts`, `navegacao.spec.ts`, `modais.spec.ts`, `lgpd.spec.ts`, `acesso/equipe-papeis.spec.ts` e `src/pages/equipe-empresa.test.tsx` — e todos passaram. O T-060 tocou exatamente 5 arquivos: `EmpresaConfig.tsx`, `ui.tsx` (+1 linha `aria-current` no `Segmentado`), `empresa-resumo.ts`, `empresa-resumo.test.ts`, `empresa-redesign.spec.ts` (timestamps 29/12; `worker/` e demais mudanças do tree são de ciclos anteriores, 09-14/12).

**(5) Preservação total.** 30 ids antigos conferidos por contagem (13 `cf-*`, `fiscal-*`+`fiscal`, `loja-*`, `form-*`, `e-*`, `cfg-*`, `caixa-nome`, `cadastro-fiscal`) + 8 ids novos de grupo (`grupo-*` + `grupo-*-titulo`). Pendências continuam renderizadas 1:1 da view `fiscal_cadastro_loja` (map direto, sem reescrita — o `fiscal-cadastro.spec` verde sem edição é a prova). Permissões: dono edita, equipe só vê (e2e cenário 4: campos desabilitados, nota "Somente o dono preenche o cadastro fiscal da loja.", sem botão de salvar). Bloqueios de produção em 2 camadas preservados (aviso + botão desabilitado + gatilho do banco, já aprovados no ciclo P2-UI).

**(6) a11y + 390px.** Nav `<nav aria-label="Seções da empresa">`; `aria-current="true"` no botão ativo e **único** (assertion `toHaveCount(1)` no e2e); foco no grupo após o salto (`tabIndex={-1}` + anel `focus-visible` — provado com `toBeFocused` em `#grupo-conta`, `#grupo-lojas` e `#grupo-operacao` nos cenários 2, 4 e 5); chips são botões com `aria-label="Ir para {grupo}"`, ícone+texto e `min-h-[44px]` no toque; `prefers-reduced-motion` respeitado no scroll; `IntersectionObserver` com fallback (sem IO fica no primeiro grupo); sticky só em `lg`. 390px **sem rolagem horizontal** (asserção `semRolagemHorizontal` no cenário 5, antes e depois de rolar até Caixas).

**(7) Intocáveis.** `FISCAL_ATIVO=false` (`src/lib/recursos.ts:11`, diff zero no arquivo); `worker/` intocado pelo T-060 (todas as mudanças do tree em `worker/` são pré-existentes de ciclos anteriores); zero custo (tudo local, nenhum deploy, nenhum serviço externo); nenhum `.env` no tree (git status limpo de .env).

## 3. Observação do Programador validada (cenário "Nenhuma loja → 1 loja ativa")

O SQL que desativa a "Loja principal" roda **entre o boot e a ida a `/empresa`** por navegação SPA. Quando a tela monta, ela busca a lista real de lojas no banco — ou seja, o chip `Nenhuma loja` reflete um estado **real de banco** lido pelo app, não um estado forjado na UI. A criação da "Filial A" pelo modal existente e a reação do resumo **sem reload** (`carregar()` dispara quando `todasLojas` muda) é exatamente o comportamento aprovado na P2-UI. **Não mascara regressão**; o setup por SQL é prática padrão do e2e (`adicionarMembro`/`entrarComo` fazem o mesmo). Nota menor, sem impacto: o caminho UI de desativar loja não é exercitado por esse cenário, mas já é coberto pelos specs existentes que passaram sem edição.

## 4. Higiene do QA

Nenhuma edição do QA em produto ou spec neste ciclo. Sem commit/push/deploy; nenhum segredo lido (não há segredo nesta fatia); `test-results/` e `playwright-report/` não gerados (rodada limpa).

## 5. Conclusão — gate mecânico por critério

| Critério | Resultado |
|---|---|
| lint 0 | ✓ verde |
| npm test 909/909 (69 arquivos) | ✓ verde |
| test:sql 740/740 | ✓ verde |
| build + tsc e2e 0 | ✓ verde |
| Playwright janela única 77/0/1 + equipe-papeis 8/8 | ✓ verde, zero flakes |
| Escopo item a item (7 itens da spec) | ✓ 7/7 conforme |
| Specs atuais sem edição (git diff vazio) | ✓ confirmado |
| Intocáveis (FISCAL_ATIVO, worker/, .env, custo) | ✓ confirmado |

**Todos os gates verdes na reexecução independente e o escopo 7/7 conforme a spec. O gate mecânico aprova a etapa 3/3 do T-060.** O QA não aprova por si; os números acima são a base da decisão.
