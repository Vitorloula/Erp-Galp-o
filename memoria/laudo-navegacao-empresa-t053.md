# Laudo QA — T-053: link "Empresa" no menu lateral do computador

Data: 10/12/2026 (rodada independente; nada aceito do Programador sem reexecução)
Plano de referência: `memoria/plano-navegacao-empresa.md` · HEAD local `saas` @ `f00de32` + mudanças não commitadas.

## 1. Escopo do diff — confirmado

- `git diff src/components/Layout.tsx` = **exatamente 1 linha** no array `menu`:
  `{ para: '/empresa', rotulo: 'Empresa', icone: Building2 },` (após "Equipe", mesma ordem
  do celular em `Mais.tsx`), como pede o plano §3. Nenhuma outra mudança no arquivo.
- `git diff e2e/app/navegacao.spec.ts` = **vazio** — o teste NÃO foi enfraquecido (critério §7.1).
- Ícone `Building2` já importado (`Layout.tsx:6`); nenhuma edição além da linha.
- Cartão do topo inalterado (decisão do PO preservada): o modal "Empresa e loja" só troca
  empresa/loja e mantém apenas "Cadastrar outra empresa" (`/empresas/nova`), **sem** link
  para `/empresa` (§7.5).
- Item sem guarda de permissão, igual ao celular (`Mais.tsx:66`) e à tela `EmpresaConfig`
  (§7.6); barra inferior, `Mais.tsx`, `Fiscal.tsx` e `App.tsx` intocados (§3 "não tocar").
- **Alterações preexistentes preservadas**: `WHATSAPP_ATIVO=false` em
  `src/lib/recursos.ts:12` segue no lugar; `worker/` interrompido (6 arquivos modificados +
  7 testes não rastreados) intocado; `check.mjs` (alheio) ainda na raiz; documentos de
  `memoria/` e meus (`GUIA_DE_TESTES.md`, `historico.md`, `laudo-whatsapp-flag-t051.md`)
  preservados. Em `src/` + `e2e/` o diff total é só: a linha do T-053 + a flag do T-051.

## 2. Gates reexecutados por mim (serialmente, sem concorrência)

| Gate | Resultado real |
|---|---|
| `npm run lint` (`tsc -p . --noEmit`) | exit 0 |
| `npm test` (Vitest) | **162/162** (15 arquivos) |
| `npm run test:sql` (PGlite) | **378/378**, 0 falhas |
| `npm run build` | exit 0 |
| `npx tsc -p e2e` | exit 0 |
| Playwright `navegacao.spec.ts` `--workers=1` | **27 passou, 1 pulado, 0 falhou** (o pulado é o skip documentado do menu lateral no celular, `navegacao.spec.ts:61`) |
| Playwright `pdv.spec.ts` `--workers=1` (regressão) | **12 passou, 0 falhou** |

O defeito D-1 do laudo anterior (`navegacao.spec.ts:52`, computador) está **fechado**: o
teste "menu leva a todas as telas" passou nas duas pontas — no computador clicando "Empresa"
no menu lateral até `/empresa`, e no celular pelo caminho de `/mais` que segue intacto.
Critérios §7.2 (link exato "Empresa" → URL `/empresa`), §7.3 (menu recolhido, coberto pelo
spec "menu lateral recolhe...") e §7.4 (celular intacto) verdes pela própria suíte.

## 3. Observações (não bloqueiam)

- O item aparece para **todos** os papéis autenticados (sem guarda, por decisão do PO §3);
  o e2e roda como dono — leitura para caixa/estoquista é a regra da própria tela, não
  retestada por mim perfil a perfil nesta rodada.
- A árvore continua misturada (flag do T-051 + worker/ interrompido + `check.mjs`): o commit
  do T-053 deve levar **só** `src/components/Layout.tsx`; a flag vai no commit isolado do
  T-051, e o `worker/` não sobe agora.

## 4. Não verificado

- Commit/push e CI no GitHub (proibido nesta rodada; o workflow "Testes" deve ficar verde
  com este diff, mas a prova em PR é passo do T-052).
- Perfis não-dono no menu novo (ver observação acima).
- Deploy do Pages (segue no `f00de32` publicado até a cadeia T-052 → T-051 subir).

## 5. Registro

- Laudo: este arquivo. Ciclo em `memoria/historico.md` (append). `GUIA_DE_TESTES.md` §1/§6
  atualizados com os números verdes e o fechamento do D-1.
- Sem commit/push; nenhum arquivo de código/spec alterado por mim; spec temporário nenhum
  desta vez (a suíte do repo cobria tudo); `test-results/` removido após as rodadas.
