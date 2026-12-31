# Alterações da nossa equipe — registro e reversão

> **Propósito:** todo cambio hecho por nuestro equipo queda registrado aquí con su estado y cómo revertirlo. Ningún cambio nuestro entra en `main` directamente: siempre branch separada + Pull Request aprobado por Vitor.

---

## 1. Alterações JÁ FEITAS (por nós, até 30/12/2026)

> **Estado atual:** as alterações 7–10 abaixo estão **implementadas no clone local (não commitadas)** como
> visualização aprovada pelo lojista em 30/12/2026. Aguardam branch + PR. Reverter hoje = descartar os
> arquivos/linhas marcados com `[PONTO-UI]` no working tree.

| # | Alteração | Onde | Tipo | Como reverter |
|---|-----------|------|------|---------------|
| 1 | Issue **#49** — proposta de barra de ação fixa no PDV (substituir menu F10 em duas etapas) | GitHub, issue aberta | **Proposta apenas, zero código** | Fechar a issue (#49) — nada no código para reverter |
| 2 | Comentário na issue **#42** — proposta de identidade visual "Ponto" (paleta clara, tokens, tamanhos PDV) | GitHub, comentário | **Proposta apenas, zero código** | Deletar o comentário na #42 — nada no código |
| 3 | Comentário na issue **#42** — complemento: tema **claro como padrão** para operação de caixa (hoje herdado do Windows) + descobribilidade da opção | GitHub, comentário | **Proposta apenas, zero código** | Deletar o comentário na #42 |
| 4 | Documento **FAQ/SAC** (23 perguntas, PT-BR simples, resolve issue #24) | `erp-galpao-docs/faq-sac.md` (fora do repo) | Documento externo | Deletar o arquivo; se já virou PR, fechar o PR |
| 5 | Documento **identidade-ponto.md** (especificação visual, 32 tokens, tema claro único) | `erp-galpao-docs/identidade-ponto.md` (fora do repo) | Documento externo | Deletar o arquivo |
| 6 | Skill interna do time **"Ponto UI: tema claro de alta legibilidade"** (regras de design para telas novas) | OpenBot, local da equipe | Ferramenta interna do time | Remover a skill no OpenBot — não afeta o produto |
| 7 | **Barra de ações do caixa** (#49): faixa fixa no rodapé da lista de produtos — Vendas, Sangria, Suprimento, Sincronizar (com selo de pendências e cor de estado), Fechar caixa. F10 e menu originais mantidos | `src/pages/pdv/BarraAcoesCaixa.tsx` (novo) + `Venda.tsx`, `Pdv.tsx`, `MenuCaixa.tsx` | **Código local, aprovado visualmente, aguardando PR** | Remover o `<BarraAcoesCaixa/>` e deletar o componente; demais pontos têm `REVERTER:` inline |
| 8 | **Tema claro como padrão** (#42): sem preferência salva abre claro; "Automático" e "Escuro" seguem disponíveis em Mais → Aparência | `src/lib/tema.ts` + `index.html` (script anti-flash) | **Código local, aprovado visualmente, aguardando PR** | `REVERTER:` documentado nos dois arquivos (voltar default para 'auto') |
| 9 | **Tamanhos de leitura PDV** (#42): nome do produto 18px, total 32px | `src/pages/pdv/Venda.tsx` | **Código local, aguardando PR** | Remover as classes marcadas `[PONTO-UI #42]` |
| 10 | **IndicadorSync removido do topo do PDV** (redundante com o botão Sincronizar da nova barra): estado de sync passa a ser mostrado no próprio botão (vermelho = erro, laranja = offline, selo = pendências). Componente mantido no código para reuso | `src/pages/pdv/Pdv.tsx` (uso) + `BarraAcoesCaixa.tsx` (estado) | **Código local, aguardando PR** | Recolocar `<IndicadorSync />` no BarraTopo (instrução no comentário) |
| 11 | **Banner offline verdadeiro** (auditoria UX interna, prioridade P1): o aviso de sem internet da retaguarda prometia que lançamentos seriam salvos quando a conexão voltasse, mas não há fila offline (RPC direta em `src/lib/dados/movimentos.ts`). Texto agora honesto: novos lançamentos não são salvos — aguarde a conexão para registrar | `src/components/Layout.tsx` (~L299) + comentário `[PONTO-UI banner-offline]` no código | **Visual/UI (texto), PR #54** | `git revert` do commit do PR; ou restaurar a frase antiga indicada no comentário `[PONTO-UI banner-offline]` do Layout.tsx |

---

## 2. Alterações PLANEJADAS (pendentes de aprovação do Vitor)

| # | Alteração prevista | Issue | Estado | Plano de reversão (já definido) |
|---|-------------------|-------|--------|-------------------------------|
| 1 | **FAQ/SAC no repo** (arquivo `docs/faq-sac.md` + link no README) | #24 | Pronto para PR | Novo arquivo apenas → reverter = deletar o arquivo no PR de rollback; sem migration |
| 2 | ~~Tema claro como padrão~~ | #42 | ✅ Implementado localmente (ver item 8 da seção 1) | `REVERTER:` inline em `tema.ts` e `index.html` |
| 3 | **Tokens de identidade** (aplicar paleta/tipografia do identidade-ponto.md no `index.css`) | #42 | Aguardando aprovação do Vitor | Valores antigos ficam no PR diff → reverter = `git revert` do commit de tokens; tokens antigos documentados no próprio PR |
| 4 | ~~Tamanhos PDV~~ | #42/#49 | ✅ Parcial: produto 18px e total 32px feitos (item 9 da seção 1); restam controles 20px e rótulos 16px se o Vitor pedir | Classes marcadas `[PONTO-UI #42]` |
| 5 | ~~Barra de ação no PDV~~ | #49 | ✅ Implementado localmente, aprovado pelo lojista (item 7 da seção 1) | Ver item 7 da seção 1 |

---

## 3. Convenção de comentário no código (a partir de agora)

Toda alteração nossa em código carrega um comentário padronizado, no formato:

```tsx
// [PONTO-UI #42] Tema claro como padrão (antes: herdava o Windows).
// Motivo: legibilidade em monitores de caixa de baixa qualidade (issue #42).
// REVERTER: voltar o default abaixo para "auto" — nenhum outro arquivo é afetado.
const TEMA_PADRAO = 'light';
```

Regras do bloco `[PONTO-UI #<issue>]`:

1. **O que mudou** — uma linha, comparando com o estado anterior.
2. **Por quê** — a issue que originou (rastreabilidade).
3. **REVERTER:** — o caminho mais curto de volta ao estado anterior, verificável.

Commits nossos seguem o mesmo padrão: `feat(ui): ... (#42) [reversível: ver docs/ALTERACOES-E-REVERSAO.md]`.

---

## 4. Princípios de reversão do nosso time

- **Nada direto na `main`** — toda entrega em branch + PR; reverter em produção = reverter o merge commit, nunca editar em cima.
- **Mudança aditiva quando possível** — arquivos novos, classes com prefixo, componentes novos: reversão é deletar, não desmontar.
- **Migrations só com downgrade documentado** — se um dia tocarmos no banco, o PR inclui o script de ida E o de volta.
- **Este documento é atualizado a cada PR nosso** — a tabela da seção 1 cresce, a da seção 2 encolhe.
