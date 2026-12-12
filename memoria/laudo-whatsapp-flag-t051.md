# Laudo QA — WHATSAPP_ATIVO=false (park da IA) e commit operacional isolado (T-051/T-047/T-049)

Data: 10/12/2026 (rodada independente do QA; nada aqui vem do relatório do PO — tudo reexecutado)
Escopo pedido pelo coordenador (Teste): a mudança local `WHATSAPP_ATIVO=false` e o park
reversível da IA. Fora de escopo: ciclo fiscal T-048, arquivos interrompidos de `worker/`
(inspecionados, não tocados), commit/push.

## 1. A mudança inspecionada

`git status`/`git diff` na árvore local (branch `saas`, HEAD `f00de32`):

- **`src/lib/recursos.ts`** é a ÚNICA alteração em `src/`: `WHATSAPP_ATIVO = true → false`
  (+ comentário documentando a decisão do dono de 10/12/2026). É a mudança alvo do T-051.
- Fora de `src/`, a árvore tem: alterações interrompidas em `worker/` (6 arquivos) e 7 testes
  novos não rastreados de `worker/`; `check.mjs` não rastreado na raiz (script de depuração
  Playwright alheio, não meu); documentos em `memoria/` e `DOCUMENTACAO_ERP.md`.
- **Implicação para o commit isolado (T-051):** o commit operacional deve conter SÓ
  `src/lib/recursos.ts` (nada de `worker/`, nada de `check.mjs`). O resto segue aguardando
  o dono/coordenador.

## 2. Park reversível — provas no código e no build

- **Rotas:** `src/App.tsx:90-92` — as 3 rotas `/whatsapp`, `/whatsapp/conectar`, `/whatsapp/uso`
  só existem com a flag ligada; sem ela caem no curinga `*` → redireciona para `/painel`.
- **Menu:** `src/components/Layout.tsx:165` — o item "Atendimento WhatsApp" é condicional à flag.
- **Nenhum outro ponto de entrada:** busca em `src/pages/Mais.tsx`, `BoasVindas.tsx` e `Layout.tsx`
  não acha outra referência a WhatsApp; só os dois pontos acima.
- **Bundle publicado:** `npm run build` gera `dist/` SEM a string "Atendimento WhatsApp"
  (eliminação de código morto tira as telas do pacote). Quando o commit isolado subir, o deploy
  do Pages deixa de expor as telas — objetivo direto do T-051.
- **Reversibilidade:** nenhum teste unitário ou E2E do repo referencia WhatsApp ou
  `recursos.ts` (busca em `src/**/*.test.*` e `e2e/` = 0 ocorrências). Voltar a flag para
  `true` reativa tudo sem tocar em mais nada.
- **Runtime (spec temporário meu, rodado e REMOVIDO):** `/whatsapp`, `/whatsapp/conectar` e
  `/whatsapp/uso` redirecionam para `/painel` nos dois viewports (computador e celular), e o
  menu lateral do computador não tem "Atendimento WhatsApp". 7 passou, 1 pulado (skip
  documentado do menu no celular).
- **Demais superfícies de IA (park do T-049):** Edge Function `supabase/functions/admin-ia/index.ts`
  continua stub fail-closed (sem chave devolve "IA não configurada", tokens 0);
  `worker/.dev.vars` com `SUPABASE_SERVICE_ROLE_KEY`, `META_ACCESS_TOKEN`, `META_APP_SECRET`,
  `META_VERIFY_TOKEN` e `LLM_API_KEY` vazios (conferido sem ler valores).

## 3. Gates reexecutados por mim

| Gate | Resultado real |
|---|---|
| `npm run lint` (`tsc -p . --noEmit`) | exit 0 |
| `npm test` (Vitest) | **162/162** (15 arquivos) |
| `npm run test:sql` (PGlite) | **378/378**, 0 falhas |
| `npm run build` | exit 0 (bundle sem as telas de WhatsApp) |
| `npx tsc -p e2e` | exit 0 |
| Playwright `navegacao.spec.ts` `--workers=1` | **26 passou, 1 FALHOU (pré-existente), 1 pulado** |

O `tsc -p .` da raiz só inclui `src` (o `worker/` tem projeto/tsconfig próprio), então o estado
interrompido do worker NÃO contamina os gates da raiz.

## 4. Defeito pré-existente D-1 (não é da flag; bloqueia o fluxo T-051/T-052)

`e2e/app/navegacao.spec.ts:51` ("menu leva a todas as telas", app-computador) **falha no HEAD
`f00de32`**: o spec clica em "Empresa" no menu lateral, mas o item saiu do menu no commit
`52cb279` (24/11, ancestral do HEAD e do deploy publicado) — a troca de empresa virou o botão
"Trocar de empresa" no topo da barra lateral (`src/components/Layout.tsx:205-206`), e o spec
nunca foi atualizado. Prova: snapshot da falha mostra o menu completo SEM "Empresa"; o array do
menu (`Layout.tsx:152-167`) não tem o item; `git log -S "para: '/empresa'"` confirma a remoção
em `52cb279`. Determinístico (não é flakiness; retry do CI não resolve).

**Impacto:** o workflow "Testes" do CI roda E2E completo (`npm run test:e2e:ci`, `.github/workflows/testes.yml`),
então **o CI está vermelho no HEAD desde 24/11**. Com a opção (b) do T-052 (proteção de branch
exigindo workflow verde), **o commit isolado da flag não passa no CI enquanto isso não for
resolvido**. Decisão de produto necessária: ou o menu volta a ter "Empresa", ou o spec é
atualizado para o seletor (volta para o PO/Programador; eu não mexi em `e2e/`).

## 5. Não verificado

- Deploy/publicação (proibido commit/push nesta rodada; produção segue no `f00de32` de 24/11
  EXPOSTO com `WHATSAPP_ATIVO=true` até o push coordenado).
- `worker/` interrompido: testes novos não rastreados não foram rodados por mim (fora do
  escopo; decisão do dono de park veio depois dessas edições).
- Contas externas (Cloudflare/Meta/LLM em outras contas) — laudo DevOps, não meu.
- Supabase hospedado (nenhuma migration neste escopo).

## 6. Registro

- Gates e provas acima; spec temporário e `test-results/` removidos; sem commit; `src/`,
  `supabase/`, `e2e/` e `worker/` intactos por mim.
- `memoria/historico.md` (append) e `GUIA_DE_TESTES.md` (§1 e §6) atualizados.
