# T-055 — progresso das ondas de cobertura (2026-12-12)

## Resultado final

- `npm test`: **58 arquivos, 764 testes verdes em 40,23 s**.
- `npm run lint`: verde.
- `npm run test:cobertura`: verde com thresholds **90/90/90/90**.
- Cobertura global: **96,20% statements · 90,49% branches · 95,02% funções · 97,58% linhas**.
- Pisos por pasta (`test:cobertura:pastas`): todas as pastas ≥85% nas quatro métricas.

## Revalidação independente (12/12, janela limpa)

- Contextos + WhatsApp: 4 arquivos, 34 testes verdes em 5,23 s.
- `npm run test:cobertura` com thresholds 90/90/90/90: verde; 96,20% statements, 90,49% branches, 95,02% funções, 97,58% linhas.
- `test:cobertura:pastas`: todas as pastas ≥85% (números da tabela abaixo).

| Pasta | Linhas | Statements | Branches | Funções |
|---|---:|---:|---:|---:|
| `src (arquivos diretos)` | 100% | 100% | 100% | 100% |
| `src/components` | 96,11% | 94,29% | 89,96% | 88,78% |
| `src/contexto` | 99,31% | 98,84% | 93,33% | 97,96% |
| `src/lib` | 98,78% | 97,63% | 95,28% | 98,55% |
| `src/lib/admin` | 100% | 100% | 86,21% | 100% |
| `src/lib/dados` | 99,41% | 98,94% | 91,49% | 99,48% |
| `src/lib/exportar` | 98,25% | 98,32% | 93,18% | 97,56% |
| `src/pages` | 97,09% | 95,42% | 89,38% | 94,99% |
| `src/pdv` | 98,09% | 95,43% | 85,56% | 94,50% |



## P0 — baseline oficial

- Denominador: 98 arquivos runtime em `src/` (exclusões já aprovadas: `*.test.ts`, `src/main.tsx`, `src/vite-env.d.ts`, `src/lib/tipos.ts`, `src/lib/admin/tipos.ts`).
- Baseline medido: 18,77% linhas · 18,41% statements · 12,74% branches · 12,71% funções.
- `test:cobertura` continua saindo 1 de propósito enquanto os thresholds 80/80/75/80 não forem atingidos.

## F2 — componentes (`src/components`)

- 5 arquivos novos: `ui.test.tsx`, `listas.test.tsx`, `formularios.test.tsx`, `fluxos.test.tsx`, `operacao.test.tsx`.
- 103 testes verdes; `jsdom` + `@testing-library/react` adicionados como devDependencies.
- Cobertura medida só na pasta: **95,99% linhas · 94,08% statements · 89,26% branches · 88,77% funções** (21 arquivos, todos acima do piso de 85%).
- Comando:
  `npx vitest run src/components --coverage --coverage.include="src/components/**" --coverage.exclude="src/components/**/*.test.tsx" ...`

## F3 — páginas e App

Cobertura focada reportada por arquivo de teste:

| Área | Arquivo de teste | Testes | Linhas | Statements | Branches | Funções |
|---|---|---:|---:|---:|---:|---:|
| Serviços (4 páginas) | `src/pages/servicos.test.tsx` | 39 | 97,51% | 95,39% | 90,65% | 95,03% |
| Produtos/Estoque/Histórico (4) | `src/pages/produtos-estoque.test.tsx` | 36 | 97,68% | 96,72% | 90,37% | 97,29% |
| Movimentar/Inventário/Vendas (3) | `src/pages/operacoes.test.tsx` | 41 | 100% | 97,83% | 89,58% | 96,77% |
| Login/BoasVindas/Mais/Divergências | `src/pages/fluxos-iniciais.test.tsx` | 20 | — | — | — | — |
| Admin (6 páginas) | `src/pages/admin.test.tsx` | 14 | — | — | — | — |
| WhatsApp (3 páginas) | `src/pages/whatsapp.test.tsx` | 11 | — | — | — | — |
| Equipe/EmpresaConfig | `src/pages/equipe-empresa.test.tsx` | 14 | — | — | — | — |
| App e rotas | `src/App.test.tsx` | 9 | — | — | — | — |

Também cobertos nesta onda:

- `src/lib/dados/whatsapp.test.ts` — 12 testes de canais, conversas, mensagens, pedidos e resumo de uso.
- `src/pdv/contexto.test.tsx` — 9 testes de PdvProvider, sessão, licença, identificação e fila.

## Defeitos encontrados pelos testes (não corrigidos — fora do escopo autorizado D4/D-A/D-B)

1. `src/pages/Divergencias.tsx`: se `listarDivergencias` rejeita, `lista` fica `null` e o render executa `lista!.length`, derrubando a tela. O caminho de erro precisa de um guard.
2. `src/pages/Historico.tsx`: ao trocar “Hoje” → “Personalizado”, os campos De/Até exibem o intervalo inicial de 7 dias, não o período atual; `setPersonalizado` não é chamado na troca.
3. `src/pages/Servicos.tsx` / `ServicosAgenda.tsx`: `listarOrdens(...).then(...).finally(...)` sem `.catch`, então falha de rede vira rejeição não tratada e a tela cai no vazio.
4. `src/pages/ServicosDetalhe.tsx`: erro de ação substitui a página inteira pelo cartão de erro e fecha o modal, perdendo o texto digitado.
5. `src/pages/Movimentar.tsx`: entrada em produto com lotes existentes pode seguir sem lote selecionado; não há validação para `lote: ''`.
6. `src/pages/Inventario.tsx`: rastreio `serie` permite criar lote vazio, ao contrário de `lote`.
7. `src/pages/Vendas.tsx`: erro ao carregar o detalhe mantém “Carregando...” eterno; erro de carga mostra KPIs zerados junto do aviso.

## Comandos de validação usados

- `npm test`
- `npx vitest run <arquivo>` para cada onda
- `npm run test:cobertura -- --coverage.reportsDirectory=<temp>` (nunca em `coverage/`, que pertence ao QA)
- `npm run test:cobertura:pastas -- <temp>/coverage-final.json`
- `npm run lint`

Nada foi commitado, enviado ou publicado. A pasta `coverage/` do QA e os arquivos de outras ondas foram preservados.
