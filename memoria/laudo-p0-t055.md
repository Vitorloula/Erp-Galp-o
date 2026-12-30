# Laudo do P0 do T-055 — edição dos specs pós-redesign + fechamento do RC-3

QA ERP, 11/12/2026. Execução da sequência §6 de `memoria/lista-seletores-t055.md`
com as decisões D1-D5 de `memoria/decisoes-po-t055-p0.md` (PO) e o D4 já aplicado
pelo Programador em `src/pages/Painel.tsx:288-289` (`role="region"` +
`aria-label="Resumo de hoje"`, confirmado no arquivo).

Escopo: **somente `e2e/`** (helper + specs) e `memoria/`. Nenhuma linha de produto
editada pelo QA. Sem commit/push/deploy. Sem thresholds alterados.

## 1. Veredito

**P0 executado; suíte não pode ficar 239/25 ainda** — as 13 falhas da validação
inicial se dividiram em **2 defeitos reais de produto** (bloqueiam 11 testes ×
2 projetos = 22 instâncias) e **6 ajustes de spec** (todos aplicados e
validados verdes). O RC-3 foi fechado por trace + reprodução instrumentada:
**não é flakiness nem debounce** — são duas regressões de código com janela
identificada no git.

## 2. RC-3 fechado — as duas causas confirmadas

### RC-3a: `equipe-empresa.spec:145` "Tempo real" — bug de produto (D-B)

**Sintoma:** a busca 'Óleo' da 1ª aba some e a lista volta a 13 linhas quando a
2ª aba abre o app; a saída em si propaga (a linha do Óleo mostra 25 L no
snapshot final).

**Prova por reprodução instrumentada** (spec temporário com amostragem de
50-100 ms dentro da página, removido ao final):

```
12:22-12:23  value='Óleo' rows=2  h1='Estoque atual'   (após newPage() e about:blank: intacto)
12:23.927    value='Óleo'                                (última amostra boa)
12:24.035    value='<sem campo>' h1='<sem h1>'           (~200 ms de tela de carregamento)
12:24.200    value='' rows=26                            (app remontado: busca perdida)
```

O gatilho **não é** a saída nem o WebSocket: é o **boot do app na 2ª aba**.
Cadeia completa:

1. supabase-js com `persistSession: true` (`src/lib/dados/cliente.ts:19-21`)
   sincroniza sessão entre abas; a 2ª aba bootando reemite `SIGNED_IN` na 1ª.
2. `aoMudarSessao` (`src/lib/dados/sessao.ts:91-101`) ignora
   TOKEN_REFRESHED/INITIAL_SESSION/USER_UPDATED, **mas não SIGNED_IN** →
   `perfil()` → `setUsuario(novo objeto)`.
3. `Rotas` (`src/App.tsx:107-123`): efeito em `[usuario]` faz
   `setEhSuperAdmin(null)` → o gate `if (usuario && ehSuperAdmin === null)
   return <Carregando>` **desmonta o app inteiro** até `admin_sou_admin` voltar
   (~200 ms). Estado local de toda tela (busca, formulários) é perdido.

**Regressão:** efeito introduzido pelo super-admin — `396c620`/`df5fe5d`
(18/11). Antes disso o mesmo evento causava só re-render. Impacto real: dois
monitores/abas do mesmo navegador; a aba que fica perde o que o operador
digitou quando a outra recarrega. Correção sugerida (decisão do
Programador/PO): comparar por `usuario.id` em vez da identidade do objeto (não
re-checar super-admin quando é o mesmo usuário), e/ou ignorar `SIGNED_IN`
cross-tab quando a sessão é do mesmo usuário.

**Spec:** mantido como gate honesto do comportamento ("a busca sobrevive ao
boot da outra aba"); acrescentei `toHaveCount(1)` antes dos `toContainText`
(Rule 6 — elimina strict-mode violation e dá mensagem clara). Continua
vermelho **enquanto D-B existir** — não é possível deixar verde sem mascarar o
defeito.

### RC-3b: `relatorios.spec:89` — resolvido na rodada anterior (verde)

Validação P0: `relatorios.spec:89` passou (43 passed incluíam ele). Não havia
regressão dos commits de PDF; era o seletor/checkbox já ajustado.

## 3. Defeito de produto D-A — o wizard de produto não salva (crítico)

**Sintoma (10 testes):** `produtos.spec:18/51/87/99`, `resultado.spec:48/63/81/
94/112` e `movimentar.spec:179` clicam "Salvar" e o app **não faz nada**: sem
toast, sem erro, o diálogo continua aberto na etapa Estoque (error-context de
`produtos:18`: diálogo em "Etapa 3: Estoque", campos preenchidos, esperando
"Produto cadastrado" que não vem).

**Causa:** `ProdutoForm.tsx:213-217` — o botão "Salvar" é `type="submit"`
(`Etapas.tsx:113-120`, `form="form-produto"`), e o handler:

```ts
function enviar(e: React.FormEvent) {
  e.preventDefault()
  if (FISCAL_ATIVO && etapa === 'fiscal') return void salvar()
  avancar()                     // ← com a flag false, cai sempre aqui
}
```

Com `FISCAL_ATIVO=false` a última etapa é **Estoque**: `enviar` nunca chama
`salvar()` e `avancar()` na última etapa é um no-op (não há próxima). O
helper `etapas.ts` dinâmico está **correto** — o app é que não salva.

**Regressão:** a flag virou `false` no commit `52cb279` (24/11, "desligar
fiscal por flag"), **commitado na saas** — o defeito está no HEAD da saas e,
se o deploy segue a branch, **no site publicado desde 24/11**: nenhum
produto pode ser cadastrado/editado pelo app com a flag atual. A validação de
comando do Programador não pegou porque o fluxo manual de teste antedata a
flag.

**Correção sugerida (Programador):** `if (etapa === ETAPAS_PRODUTO.at(-1).id)
return void salvar()` — salvar na última etapa existente, fiscal ou não.

## 4. Ajustes de spec aplicados (asserts preservados ou reforçados)

| # | Onde | O que estava errado | Ajuste |
|---|---|---|---|
| 1 | `e2e/apoio/etapas.ts` | `ORDEM_PRODUTO` fixava 4 etapas; wizard tem 3 com a flag | Ordem lida do app (`ol[aria-label="Etapas"]`), `salvarProduto` para na última existente (feito na rodada anterior, revalidado) |
| 2 | `equipe-empresa.spec:116-118` | `getByText(/de \d+ cadastrados/)` resolvia só o `<span>` interno ("de 12 cadastrados", sem o número) | Lê o `<p>` inteiro: `locator('p', { hasText: /de \d+ cadastrados/ })` |
| 3 | idem, expectativa "0 de 0" | Empresa nova (mercadinho) tem **1 produto**: o RPC `criar_empresa` chama `app.seed_segmento`, que semeia "Diversos" (`20261010120000_pdv.sql:50-53`) | Espera **"0 de 1"** (comSaldo 0 — "Diversos" não controla estoque); troca de volta espera "10 de 12" |
| 4 | `painel-estoque.spec:12-16` | Mesmo problema do banner + **dois** links "Ver disponibilidade" no Painel (o do card "Atenção na loja") | Lê o `<p>` inteiro; clique escopado à região "Produtos e disponibilidade" |
| 5 | `painel-estoque.spec:26-28` | `toHaveClass(/linha-vencido/)` no item do Painel — classes `linha-*` **nunca existiram** no card (são da tabela do Estoque); a cor vem do badge | Asserção de cor no badge real: 1º item `/#DC2626/` (vermelho), `nth(4)` `/#D97706/` (âmbar) |
| 6 | `painel-estoque.spec:44-47` | D2.3 assumia `?filtro=vencendo` ordenado por validade; a ordem padrão da tela é **nome** | `getByLabel('Ordenar por').selectOption('validade')` antes de comparar com o `nth(4)` do card |
| 7 | `painel-estoque.spec` "atalhos rápidos do celular" | **Achado novo** (o CI nunca chegou ao projeto celular — cancelado antes): o redesign deixou **dois** links "Entrada" no Painel mobile (card "Ações rápidas" + grade inferior) | Grade inferior escopada pelo vizinho único: `getByRole('link', { name: 'Escanear baixa' }).locator('..')` |
| 8 | `equipe-empresa.spec` "Tempo real" | Strict-mode com 13 linhas mascarava a causa | `toHaveCount(1)` antes dos dois `toContainText` (reforço, Regra 6) |

Nenhuma asserção foi removida; #5 troca o elemento que carrega a cor (mesma
intenção), #7 delimita qual "Entrada" (mesma URL e mesmo assert de destino).

## 5. Execuções (todas minhas, --workers=1, rodada única)

| Rodada | Resultado |
|---|---|
| Validação dos 7 specs editados (57 testes, app-computador) | 43 passou / **13 falhou** / 1 pulou — base da classificação acima |
| `painel-estoque` (app-computador, pós-ajustes) | **8 passou / 1 pulou** — verde |
| `painel-estoque` (app-celular, pós-ajustes) | **8 passou / 1 pulou** — verde (inclui o atalhos do celular) |
| `equipe-empresa` + `painel-estoque` (2 projetos) | 25 passou / 3 falhou — só "Tempo real" ×2 (D-B) e atalhos (corrigido depois) |
| `tsc -p e2e` | 0 erros |
| Suíte completa (2 projetos de app, `--workers=1`) | **171 passou / 30 falhou / 3 pulou** (204 testes) — ver §5.1 |

### 5.1 Baseline E2E completa (204 testes, 16 arquivos, 2 projetos) — fechada 11/12

**Resultado: 171 passou / 30 falhou / 3 pulou, em ~33:45 de execução.**
A falha é 100% explicável pelos 2 defeitos já registrados — nenhuma falha nova:

| Defeito | Testes quebrados | Assinatura |
|---|---:|---|
| **D-A** (wizard não salva com `FISCAL_ATIVO=false`) | **28** | `produtos` 18/51/87/99 (×2 projetos), `resultado` 48/63/81/94/112 (×2), `vendas-fila` 25/37/53/74 (×2, timeout 2 min), `movimentar` 179 (×2) |
| **D-B** (remount cross-tab em `App.tsx`) | **2** | `equipe-empresa:145` "Tempo real" (computador + celular) |

- Os 3 pulos são condicionais pré-existentes por viewport
  (`painel-estoque:88` no computador; `navegacao:60` e
  `painel-estoque:180` no celular) — **nenhum pulo novo**.
- Execução em 2 pernas: a 1ª (08:29–08:50, 21:09, 171 testes) foi
  interrompida sem erro no log (processo do runner morto externamente, sem
  stack nem falha de teste); a retomada cobriu os 33 restantes + 5
  re-executados (12:36). Logs: `p0-rodada-completa.log` e
  `p0-rodada-completa-2.log` (Temp/opencode). Soma distinta = 204 ✓.
- Portas 5180/5182 liberadas ao fim; nenhum runner meu ativo.

### 5.2 Cobertura atual (comando e resultado) e plano >90%

- **Comando:** `npm run test:cobertura` (= `vitest run --coverage`,
  provider v8, `include src/**/*.{ts,tsx}`, 6 exclusões do §3.1 =
  denominador fixo de 98 arquivos; thresholds 80/80/75/80 falham de
  propósito no baseline).
- **Resultado (baseline medido, reproduzido por mim):** lines **18,77%**,
  statements **18,41%**, branches **12,74%**, functions **12,71%** —
  1260/6843 statements. Por pasta (statements): `pages` 0,0% (2583 st),
  `pages/pdv` 0,0% (497), `components` 0,5% (964), `lib/dados` 0,0% (661),
  `pages/admin` 0,0% (195), `contexto` 0,0% (173), `pdv` 56,1% (394),
  `lib` 78,8% (928), `lib/exportar` 84,9% (357), `App.tsx` 0% (60),
  `lib/admin` 0% (31). Doc: `memoria/cobertura-baseline-2026-12.md`.
- **Plano de ganho (>90% global, >=85% por pasta), denominador e asserts
  intactos:**
  1. **F1 — lógica pura (barato):** `lib/dados` + `lib/admin` + `contexto`
     + `App.tsx` (~925 st) só com testes unitários, sem DOM. Global → ~32%.
  2. **F2 — componentes:** `components` (964 st) com render/hook via
     Testing Library + mocks de contexto. Global → ~46%.
  3. **F3 — decisivo:** `pages` + `pages/pdv` + `pages/admin` (3275 st),
     testes de render + interação por tela; aqui o 90% se define. Global
     → ~80-85%.
  4. **F4 — topo:** subir `pdv` 56→85, `lib` 79→85, `lib/exportar` 85→85+.
     Global → **>90%**.
  - Gates: thresholds atuais (80/80/75/80) sobem para 90/90/85/90 (e por
    pasta >=85) **só quando cada fase atingir o valor** — nunca antes e
    nunca abaixando para mascarar; `npm test` + `test:cobertura` verdes a
    cada onda; nenhum assert removido; denominator inalterado.

**Conciliação de contagem (239/25):** `npx playwright test --list` no tree
atual = **239 testes em 25 arquivos (8 projetos)** — o total da suíte
completa. A rodada baseline acima cobre só app-computador + app-celular =
**204 testes em 16 arquivos**; os 35 testes restantes estão nos 6 projetos não
alterados neste ciclo (camera ×2, pdv, pwa, acesso, servidor-local) e entram
na rodada final do gate. Nenhum `test()` novo foi criado pelo QA (só edição de
seletores/asserts existentes) — o total segue 239/25. Correção: um status
anterior meu citou "~264" por somar 239 + "25" (que são arquivos, não skips) —
estava errado.

Evidências: `C:/Users/vitor/AppData/Local/Temp/opencode/p0-validacao.log`,
`p0-rodada-completa.log`, traces/copias em `C:/Users/vitor/AppData/Local/Temp/opencode/rc3-trace/`.
Spec temporário de investigação (`e2e/app/_qa-rc3a.spec.ts`) **removido**;
`test-results/` da rodada de reprodução é descartável.

## 6. O que trava o 239/25 (e quem destrava)

- **D-A (crítico, Programador):** `ProdutoForm.enviar()` — 10 testes × 2
  projetos. Correção de 1 linha + gates. Impacto além de teste: cadastro/edição
  de produto quebrado no build com a flag fiscal desligada (saas desde 24/11).
- **D-B (médio, Programador/PO):** remount cross-tab em `App.tsx` — "Tempo
  real" ×2 projetos. Impacto de UX real (aba perde estado digitado).

**ATUALIZAÇÃO (11/12, PO via Teste): D-A e D-B AUTORIZADOS**, cada correção em
commit próprio. Gates exigidos na revisão do QA: (1) produto salvo aparece no
estoque e na rota de edição (além do toast); (2) troca de conta real continua
remontando (o gate de super-admin só reseta em login com id novo);
(3) spec "Tempo real" **intocado** como gate do D-B; (4) `FISCAL_ATIVO=false`
e emissão fiscal intactos; (5) nenhum assert removido para ficar verde.

## 7. Não verificado

- Suíte do `worker/` (parked, fora do CI — ressalva mantida).
- Projeto `servidor-local`/PDV/PWA/câmera (não alterados neste ciclo; suíte
  completa cobre).
- Deploy/produção (proibido nesta rodada); a alegação de impacto em produção
  (D-A no site publicado) é **inferência** do commit da flag na saas +
  deployment vigente (f00de32) — confirmação é do DevOps.

## 8. Revalidação pós-correções D-A/D-B (11/12, após o Programador aplicar) — estado final do gate

Diff do Programador revisado: exatamente as 2 correções autorizadas
(`ProdutoForm.tsx` 1 linha — `enviar()` salva na última etapa de
`ETAPAS_PRODUTO`; `App.tsx` — efeito do super-admin depende de `usuario.id`);
`FISCAL_ATIVO` e caminho fiscal intactos; nenhum spec tocado por ele.

**Gates D-A e D-B: FECHADOS.**
- D-A: `produtos.spec` 9/9 verde (cadastro e edição salvam; os specs já
  asserem listagem/detalhe/edição); `movimentar:179` (cadastro rápido),
  `resultado` 4/5 e a venda do `vendas-fila` (01-000001 concluída) todos
  funcionam.
- D-B: spec "Tempo real" **intocado e verde** (busca da 1ª aba sobrevive ao
  boot da 2ª); troca de conta real provada com spec temporário (removido
  depois): 2ª aba entrando como outro `usuario.id` remonta a 1ª aba para a
  conta nova (avatar/nome trocam, menu "Equipe" some para o estoquista,
  filtro de busca é zerado) — o gate de super-admin revalida por construção
  (o efeito re-executa quando o id muda).

**Suíte completa 8 projetos (239, `--workers=1`, 29,5 min):
225 passou / 11 falhou / 3 pulou** (0 pulos novos). Pós-análise:

| Falha | Causa-raiz | Ação |
|---|---|---|
| `resultado:94` ×2 | Seletor velho "Resultado de hoje" (markup antigo); asserts ("R$ 0,00", "Sem vendas concluídas hoje") existem no card D4 | Corrigido pelo QA conforme D4: região "Resumo de hoje". Revalidado: 10/10 verde |
| `servidor-local:22` | Mesma vítima do redesign que o Painel: esperava o botão "Produtos com saldo"; fora da lista dos 7 specs do Arquiteto | Corrigido pelo QA conforme D1: banner "10 de 12 cadastrados". Revalidado: verde |
| `vendas-fila` 25/37/53/74 ×2 | **Não é D-A nem redesign**: a aba "Fila NFC-e" é fiscal-gated (`Vendas.tsx:163`, desde 11/11); o spec foi alinhado em 23/11 e a flag `FISCAL_ATIVO=false` (24/11) escondeu a aba — spec testa UI fiscal-only em build sem fiscal | **Pendente de decisão do PO**: (a) variante de build fiscal para o e2e, (b) mover/skip documentado, (c) outro rumo. QA recomenda (a). A venda em si funciona |

**Correção de classificação:** no §5.1 da baseline eu atribuí as 4 falhas do
`vendas-fila` ao D-A — estava errado (o cadastro/venda funcionam; o que falta
é a aba escondida pela flag). Soma das 30 falhas da baseline: D-A eliminou 18
(produtos 8, resultado 48/63/81/112 ×2, movimentar 2), D-B 2, seletor velho
2 (`resultado:94`, corrigido agora) e fila 8 (flag fiscal, pendente no PO).

**Estado final do gate 239/25: 228 passou / 8 falhou / 3 pulou** — só o
`vendas-fila` pendura, bloqueado em decisão do PO sobre o build fiscal.
Questionamento registrado para o DevOps: runs verdes do CI mostram 216/216 —
ou o CI não roda o `vendas-fila`/projetos de app no mesmo escopo, ou roda
com flag fiscal diferente; conferir antes de usar o CI como referência.

## 9. Gate D-B permanente + rodada focada pós-D-A/D-B (11/12, 2ª janela)

- **Troca de conta virou teste permanente:** o único teste da suíte com a
  estrutura do caso (mesma sessão, 2 abas) é o "Tempo real"
  (`equipe-empresa.spec:145`). Extensão **aditiva**: todas as linhas e
  asserts originais intactos; assinatura ganhou `servidor, conta, info`; ao
  final, cria uma estoquista (`adicionarMembro`), entra com o
  `usuario.id` dela na 2ª aba (`entrarComo`) e asserem a remontagem da 1ª
  aba (busca zerada nos 2 viewports; "Equipe" some do menu no computador).
  `tsc -p e2e` 0 erros; `--list` = **239/25 exato** (total não subiu).
- **Rodada focada** (produtos+resultado+movimentar+equipe-empresa, 2
  projetos, `--workers=1`, 4,7 min): **67 passou / 5 falhou**. D-A verde nos
  dois projetos (produtos 9/9, movimentar 15/15, resultado verde no
  computador); "Tempo real" **estendido passou nos 2 viewports** — gate da
  troca coberto permanentemente.
- **As 5 falhas (resultado, celular) são colateral, não defeito:** o
  `node_modules` foi reescrito às 10:02:39 — install do P4 do Programador
  rodando no mesmo minuto do fim da rodada; `.bin` esvaziado e nem os
  artefatos de `test-results` foram gravados. A revalidar na janela limpa;
  suíte 239 completa em espera até o aviso de fim do P4.

## 10. D7 aplicada: vendas-fila adaptado à aba fiscal oculta (11/12, rodada 3)

O PO aprovou a alternativa B (`memoria/decisoes-po-t055-p0.md` D7): a aba
"Fila NFC-e" oculta com `FISCAL_ATIVO=false` é o comportamento correto de
produção (`Vendas.tsx:163/207` exige flag E emissor configurado). Os
**mesmos 4 testes** de `e2e/app/vendas-fila.spec.ts` foram adaptados
(contagem 239/25 e zero skips preservados; nenhum teste removido,
duplicado ou pulado; nada de `FISCAL_ATIVO`/emissão/`Vendas.tsx` tocado):

1. aba "Fila NFC-e" oculta com o fiscal desligado (abas Vendas/Caixas
   seguem visíveis);
2. venda do PDV aparece na aba Vendas com número, valor e forma de
   pagamento;
3. aba Caixas continua funcionando (troca de aba preserva a lista);
4. segunda venda segue concluída com numeração 01-000001/01-000002 e
   total do dia (R$ 65,80).

A cobertura de UI da fila (pendente, erro, reemitir, resolvida com motivo)
fica rastreada no **T-056** (já registrado no `estado.json`: build
`FISCAL_ATIVO=true` + emissor mockado, nunca emissor real no CI; trava do
T-048). A lógica de dados segue coberta por `test:sql`
(`20261111090000_nfce_fila_gestao.sql`) e `sincronizador.test.ts`.

**Validação pendente da janela:** o Programador abriu a janela de medição
do P6 (`npm test` + `test:cobertura` + agregador por pasta) e o
`node_modules` segue em reconstrução — os gates (focado D7 + resultado
celular do colateral + suíte 239) rodam na janela que ele entregar.

## 11. Janela final (12/12) — GATE 239/25 VERDE

Janela sequencial retomada após o P6 do Programador (sem concorrência;
`.bin` restaurado, verificado por mim e pelo Teste):

- **Focados:** `resultado.spec` ×10 verde (colateral do install
  desfeito — nunca foi defeito) e `vendas-fila.spec` D7 ×8 verde em
  47,3 s (os timeouts de 2 min sumiram). Um ajuste de locator no MEU
  teste 4: `getByText('R$ 65,80')` era ambíguo (aparece no KPI Vendido e
  no resumo "Dinheiro:") — escopado ao bloco "Dinheiro:", sem afrouxar
  nada.
- **`npm test`:** 222/222 verde em 13,6 s (P4/P6 do Programador somaram
  ~60 testes aos 162).
- **`npm run test:cobertura`:** lines **21,86%** / statements **21,66%**
  / branches **15,19%** / functions **15,10%** (antes do P4/P6:
  18,77/18,41/12,74/12,71) — thresholds 80/80/75/80 falham de propósito
  (baseline abaixo do piso, sem mascaramento).
- **`npm run test:cobertura:pastas`** (agregador novo): piso 85% por
  pasta — `lib` **98,78%** (onda P4), `lib/exportar` 98,25%, `pdv`
  55,41%; reprovadas por design: `components` 0,61, `contexto` 0,
  `lib/admin` 0, `lib/dados` 0, `pages` 0, raiz (`App.tsx`) 0.
- **Suíte E2E completa:** `npx playwright test --workers=1`, 8 projetos
  = **236 passou / 0 falhou / 3 pulou, 11,1 min** (15:00:06–15:11:15).
  Pulos = os 3 condicionais por viewport, zero novos. `tsc -p e2e` 0
  erros; `--list` = 239/25 exato.

**Evolução da duração:** baseline quebrada dos 204 = ~33:45 → 1ª suíte
pós-fix com as 11 falhas = 29,5 min → **gate verde completo = 11,1 min**
(a D7 cortou os 8 timeouts de 2 min; a suíte verde dos 2 projetos de app
fica em ~9 min, demais projetos ~2 min).

**GATE P0 DO T-055: FECHADO.** Sem commit/push/deploy em nenhuma rodada
QA.

## 12. Validação independente do fechamento do T-055 (12/12, ondas F2-F9)

O Programador declarou o T-055 concluído (764 unitários, cobertura >90%
global, pastas >=85%, thresholds 90/90/90/90). Reexecução QA completa:

| Gate | Resultado |
|---|---|
| `npm test` | **764/764 em 45,2 s** (meta <=60 s ok) |
| `npm run test:cobertura` | statements **96,2%** (6584/6844) / branches **90,48%** (5705/6305) / functions **95,02%** (1950/2052) / lines **97,58%** (5547/5684) — thresholds 90/90/90/90 **PASSAM** (exit 0) |
| `npm run test:cobertura:pastas` | **exit 0 — todas as pastas >=85%** (piores: `pdv` branches 85,56%, `lib/admin` branches 86,21%) |
| `npm run lint` / `npm run build` | 0 erros / verde |
| **Suíte E2E 239/25, 8 projetos, `--workers=1`** | **236 passou / 0 falhou / 3 pulou em 12,7 min** (17:29–17:42, janela limpa) |

**Meta do T-055 atingida e verificada:** suíte E2E verde com contagem exata
(239/25, zero skips novos) e cobertura global >90% nas 4 métricas com piso
por pasta >=85% — denominador inalterado (98 arquivos, mesmas exclusões),
nenhum assert afrouxado.

**Ressalvas:**
1. **Flake 1/3 no `test:cobertura`** (timeout jsdom na 1ª rodada sob carga;
   verde nas 2 seguintes) — vigia de flake do plano deve acompanhar.
2. **Correção do flake do `servidor-local` aplicada (achado do DevOps,
   laudo-p1-aplicado-fastfail-e2e §10):** (a) banco único por execução em
   `playwright.config.ts` (timestamp+pid+aleatório); (b) e-mails únicos por
   tentativa no `compartilhado.spec.ts` — o DevOps apontou o e-mail do
   gerente; o repro mostrou que o **celular tinha um segundo e-mail fixo**
   (`patio@teste.local`) travando o retry mais adiante; ambos corrigidos.
   Prova `--repeat-each=2`: **2/2 em 46,1 s** (antes: 1 falha com timeout de
   90 s). Nota (c) do DevOps (seed "Conhecer com dados de exemplo" lento)
   fica registrada para o vigia, sem ação.
3. **Rodada F9 descartada por contenção:** 1ª tentativa da suíte (16:34)
   colidiu com execuções concorrentes de outro agente (porta 5180 ocupada,
   artefatos com ENOENT, 18,7 min, 1 falha em `servicos:123` celular) —
   `servicos:123` revalidado **verde isolado** e a suíte limpa final
   confirma; falha era contenção, não defeito.

## 13. Pós-fechamento (14/12) — gates no tree com WIP de Turnstile + higiene do %TEMP%

O tree local ganhou trabalho **não commitado** de captcha/Turnstile (Auth.tsx,
cliente.ts, sessao.ts, Login.tsx, `src/components/Turnstile.tsx`, worker/).
Reverificação QA sobre esse tree (janela única, `--workers=1`):

| Verificação | Resultado |
|---|---|
| Gates E2E D-A/D-B (produtos+resultado+movimentar+equipe-empresa, 2 projetos) | **72 passou / 0 falhou em 7,3 min** — o WIP não regrediu o ciclo |
| `npm run lint` | 0 |
| `npm test` | **763/764 — 1 falha: `src/contexto/Auth.test.tsx`** |

**A falha é do WIP, não do ciclo:** o teste comprometido espera
`sessao.entrar('ana@teste.com', 'segredo')` (2 args); o WIP acrescentou
`captchaToken` e `Auth.entrar` repassa 3 (`…, undefined`). Determinístico.
Pendência do Programador antes de commitar o Turnstile: atualizar o teste
(ou o mock) para a nova assinatura — **não corrigi por ser trabalho alheio
em andamento**.

**Higiene do %TEMP% (sugestão do DevOps ao QA, laudo-p1 §10):** implementada
no globalSetup `e2e/preparar.ts` — `limparBancosAntigos()` remove
`galpao-e2e-banco-*` com mais de 24 h, preservando execuções recentes/em
curso; falha de remoção (Windows travado) ignora e a próxima rodada retenta.
`tsc -p e2e` 0; validada em rodada real: **129 → 2 diretórios** (o da rodada
+ um de <24 h), spec lgpd verde (2/2). Crescimento de ~2,2 GB contido.
