# Baseline de cobertura — T-055 P0

Medição inicial do pacote principal, antes das ondas P4–P7. O escopo inclui
todo arquivo TS/TSX de runtime em `src/`; os 98 arquivos encontrados estão
incluídos. Exclusões: `src/**/*.test.ts`, `src/main.tsx`,
`src/vite-env.d.ts`, `src/lib/tipos.ts` e `src/lib/admin/tipos.ts`.
`worker/`, `e2e/` e `servidor-local/` não pertencem a este denominador.

## Resultado global

| Pasta (inclui subpastas) | Arquivos | Linhas | Statements | Branches | Functions |
|---|---:|---:|---:|---:|---:|
| `src` | 98 | 18,77% (1067/5683) | 18,41% (1260/6843) | 12,74% (804/6307) | 12,71% (261/2052) |

## Resultado por pasta

Cada pasta inclui recursivamente seus arquivos e subpastas. `src` é a soma
completa; linhas, statements, branches e functions usam o mesmo escopo.

| Pasta | Arquivos | Linhas | Statements | Branches | Functions |
|---|---:|---:|---:|---:|---:|
| `src/components` | 21 | 0,60% | 0,51% | 0,00% | 0,33% |
| `src/contexto` | 3 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/lib` | 35 | 54,98% | 52,30% | 43,34% | 42,85% |
| `src/lib/admin` | 1 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/lib/dados` | 12 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/lib/exportar` | 4 | 85,38% | 84,87% | 77,27% | 92,68% |
| `src/pages` | 33 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/pages/admin` | 6 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/pages/pdv` | 4 | 0,00% | 0,00% | 0,00% | 0,00% |
| `src/pdv` | 5 | 55,41% | 56,09% | 41,66% | 59,63% |

## Evidência e thresholds

- Provider instalado: `@vitest/coverage-v8` 5.0.5, alinhado ao Vitest raiz
  5.0.5 no lockfile.
- `npm run test:cobertura -- --coverage.reportsDirectory=C:/Users/vitor/AppData/Local/Temp/opencode/t055-coverage`
  executou os 15 arquivos e 162 testes e gerou os relatórios `text`, `json`
  e `html` no diretório temporário. O comando terminou com código 1 porque o
  baseline (18,77 / 18,41 / 12,74 / 12,71%) ainda fica abaixo dos thresholds
  preexistentes (linhas 80%, statements 80%, branches 75%, functions 80%).
- Os thresholds foram mantidos; este baseline não afirma que 90% foi atingido.
  A meta depende das ondas P4–P7.
- `coverage/` preexistente foi preservado; a medição do P0 foi gravada fora do
  repositório, em `C:/Users/vitor/AppData/Local/Temp/opencode/t055-coverage`.
