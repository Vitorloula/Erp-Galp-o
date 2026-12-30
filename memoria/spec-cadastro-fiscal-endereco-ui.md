# Spec de UI — T-064 (issue #46): Cadastro fiscal da loja exigindo endereço/UF/IBGE/CEP

**Item:** T-064 · **Ciclo:** autossuficiência do cliente (`memoria/plano-autossuficiencia-cliente.md`, 1/3) · **Origem:** achados H-2/H-4 dos dryRuns (`laudo-qa-t062-homologacao-dryrun.md`, `...-recriacao-t065.md`): cadastro fica "completo" sem endereço/UF/IBGE/CEP e a NotaaS devolve 422 na emissão.
**Entregável:** spec de UI + strings de pendência + migração necessária. **Não implementar em `src/`; sem commit/push; sem Doop.**
**Padrões:** `memoria/spec-cadastro-fiscal-ui.md` (seção atual) + a11y/mobile da `spec-redesign-empresa.md`. `FISCAL_ATIVO=true` (T-061) e a flag não é tocada aqui; emissão real/produção seguem bloqueadas.

---

## 1. O que muda (visão)

A seção **"Cadastro fiscal da loja"** (`EmpresaConfig.tsx`, `<section id="cadastro-fiscal">`) ganha **4 campos de localização** — endereço, UF, código IBGE e CEP — e eles entram no cálculo de pendências da view. Uma loja só chega a `Cadastro completo` com o endereço inteiro. Nenhuma outra lógica fiscal muda.

```mermaid
flow LR
  A[Empresa cadastro-fiscal: +Endereco +UF +IBGE +CEP] --> B[nova migration: lojas.cep + pendencias 12 args]
  B --> C[view fiscal_cadastro_loja: novas strings 1:1 na UI]
  C --> D[gatilho producao + snapshot + contexto do emissor ficam MAIS estritos sem editar Edge Function]
```

## 2. Campos novos/movidos no formulário (`form-cf`, grid `sm:grid-cols-2`)

| Campo (coluna) | Rótulo exato | id | Controle | Ajuda (`Nota` exata) |
|---|---|---|---|---|
| endereco (lojas.endereco, já existe) | `Endereço da loja` | `cf-endereco` | texto livre, placeholder `Rua, número, bairro, cidade - UF` | `Formato: rua, número, bairro, cidade - UF. É assim que o emissor lê o endereço.` |
| uf (lojas.uf, já existe) | `UF` | `cf-uf` | texto, `maxLength 2`, classe `uppercase`, placeholder `BA` | `Sigla do estado da loja.` |
| cod_municipio_ibge (já existe na tabela; **nenhuma UI o editava**) | `Código IBGE do município` | `cf-ibge` | `inputMode="numeric" maxLength 7`, placeholder `Ex.: 2918357` | `7 dígitos do município (busque "código IBGE" + sua cidade, ou pergunte ao contador).` |
| cep (coluna nova) | `CEP` | `cf-cep` | `inputMode="numeric" maxLength 9`, máscara automática `00000-000` (helper `formatarCep`, espelho de `formatarCnpj`) | `Os 8 dígitos do CEP da loja — a nota exige o CEP.` |

- Posição: bloco de localização **no topo do grid** (Endereço ocupa `sm:col-span-2`, depois UF, CEP, IBGE), antes de CNPJ — é a primeira coisa que falta numa loja nova; os 8 campos atuais seguem na ordem de hoje.
- **EditarLoja (modal)**: os campos `Endereço` e `UF` **saem do modal** (`:656-665`) — ponto único de edição por coluna, mesma decisão de CNPJ/IE no P2-UI. Modal fica Nome (+ checkbox ativo ao editar). Rótulo do campo no cadastro mantém a palavra "Endereço" no título; nenhum e2e atual digita endereço no modal (verificado por busca).
- Lista do cartão Lojas (`:332-334`): linha com `CNPJ · endereço · UF` continua igual (colunas não mudaram de nome).

## 3. Banco — nova migration (conteúdo dos textos definido aqui; implementação do Programador)

1. `alter table public.lojas add column cep text` + check `cep is null or cep ~ '^\d{8}$'` + grant update da coluna a `authenticated` (padrão da 20261216140000:54) + normalização no gatilho (`nullif(trim(...),'')`, não-parseados não viram dado).
2. **Nova versão** de `app.fiscal_cadastro_pendencias` com 12 args (acrescenta `p_endereco, p_uf, p_ibge, p_cep`) e **8 strings novas exatas** (as 8 atuais não mudam — e2e depende):
   - `Informe o endereço da loja (rua, número, bairro, cidade).`
   - `Informe a UF da loja.` · `UF da loja inválida: use a sigla do estado (ex.: BA).`
   - `Informe o código IBGE do município da loja.` · `Código IBGE inválido: são 7 dígitos do município.`
   - `Informe o CEP da loja.` · `CEP da loja inválido: informe os 8 dígitos.`
   (invalid só quando preenchido errado; vazio só gera "Informe…". UF válida = sigla de 2 letras da lista canônica de 27 UFs; IBGE = exatamente 7 dígitos.)
3. **Recriar** `fiscal_cadastro_loja` com as colunas `endereco`, `uf`, `cod_municipio_ibge`, `cep` (mesmo nome de vista, `security_invoker`, mesmos `pendencias/obrigacoes_ativas/situacao`).
4. **Recriar o gatilho** `lojas_fiscal_validar`: corpo igual ao atual passando os 4 args novos ao cálculo e à lista de pendências; **erro, hint `CADASTRO_FISCAL_PENDENTE` e bloqueio de produção permanecem os mesmos** (a regra do briefing "gatilho intocado" = comportamento/mensagem preservados, ampliando o que é cobrado).
5. Snapshot: recriar `fiscal_snapshot_registrar` só para chamar a pendências de 12 args (linhas que hoje usam a de 8). O **contexto do emissor já lê a view** (`20261216180000:302/371`) → `cadastro_pendente`/pendências ficam mais estritos **sem nenhuma edição de Edge Function**.
6. `empresas.salvarLoja` + `Loja`/`CadastroFiscalLoja` tipos + select de `listarLojas` ganham `cep` (e persistem endereco/uf/ibge/editados no cadastro via o mesmo PATCH).

## 4. Estados e validação (UI)

- `formularioCompleto` (bloqueio de produção no formulário, `:736-745`) passa a exigir: endereco não vazio, UF sigla válida, IBGE 7 dígitos, CEP 8 dígitos + os 8 critérios atuais. O aviso `A produção fica bloqueada até o cadastro ficar completo. Falta(m): {N} item(ns)…` é dinâmico e não muda de texto.
- Erros locais ao salvar (mensagens **idênticas** às do banco, foco no campo): `UF da loja inválida: use a sigla do estado (ex.: BA).`, `Código IBGE inválido: são 7 dígitos do município.`, `CEP da loja inválido: informe os 8 dígitos.`, além das atuais de CNPJ/série. Campo vazio não é erro de cliente — é pendência da view (padrão atual).
- **Contagem de pendências de loja nova muda de 7 para 11** → `e2e/app/fiscal-cadastro.spec.ts:30,41` (`Cadastro incompleto (7)`) e o helper `preencherCadastroCompleto` precisam ser atualizados (Regra 1 do E2E — **aviso explícito ao Programador**).
- Loja fixture "TESTE QA" no dev: após a migration, volta a `Cadastro incompleto (4)` (faltam endereco/uf/ibge/cep estruturados embora o texto tenha cidade) — o preenchimento pela nova UI é o teste real do caminho; dados reais seguem pendência do dono.
- Não-dono: mesmos `fieldset disabled` + nota atual; `Carregando`/erro de carga/`Tentar de novo` inalterados.

## 5. Helper puro

`formatarCep(v: string): string` (dígitos → `00000-000`) entra em `src/lib/fiscal-cadastro.ts` (já existe) + casos novos no `fiscal-cadastro.test.ts` do mesmo arquivo: máscara, entrada já mascarada, 8 dígitos exigidos, UF/IBGE no `errosCadastroLocal` com os textos do §3.

## 6. A11y + mobile 390 px

Rótulos `rotulo`+`htmlFor` em todos os 4 campos; `inputMode` numérico (UF usa teclado padrão, maiúsculas via CSS/transform ao gravar); `maxLength` já limita; máscara não atrapalha colar (regex aceita `44750-000` ou `44750000`). Grid `grid-cols-1` a 390 px, Endereço `sm:col-span-2` só a partir de `sm`; sem rolagem horizontal (as `Nota` quebram linha normal). Alvos ≥ 44 px (`.campo` do design system). Erro com foco no campo + `Aviso tom="erro"` no topo do form (padrão atual, nunca só cor).

## 7. `.spec.ts` afetados

- **Atualizar (Regra 1):** `e2e/app/fiscal-cadastro.spec.ts` — contagem 7→11 (cenários 1 e 2), `preencherCadastroCompleto` passa os 4 campos novos, novo cenário: CEP `12345` → `CEP da loja inválido: informe os 8 dígitos.` + foco + nenhum PATCH emitido; cenário "produção bloqueada" mantém os textos.
- **Regressão:** `e2e/app/equipe-empresa.spec.ts` (modal Nova loja agora só nome — asserções atuais não digitam endereço, confirmado), `empresa-redesign.spec.ts`, `navegacao.spec.ts` (390 px com mais campos), `vendas-fila.spec.ts` (loja fixture pode voltar a pendente — se usar a loja TESTE QA, completar os campos pelo `servidor.sql` de apoio como os ciclos anteriores fizeram).
- **Unidade:** `src/pages/equipe-empresa.test.tsx` (modal menor; cadastro com 12 campos) e `src/lib/fiscal-cadastro.test.ts` (novos casos do §5).
- `test:sql`: +provas da nova migration (gatilho continua recusando produção com pendência incluindo CEP faltando; loja completa antiga só vira completa com os 4 novos; snapshot reflete as novas strings).

## 8. Critérios de aceitação (QA)

1. Loja nova mostra **11** pendências com as strings exatas do §3; preenchendo tudo pela UI → `Cadastro completo` e o contexto do emissor (`cadastro_pendente`) vira false sem nenhuma edição de Edge Function.
2. `ambiente=producao` com CEP vazio é recusado pela UI **e** pelo gatilho com hint `CADASTRO_FISCAL_PENDENTE` (mensagem/erro idênticos aos atuais).
3. CEP grava só dígitos (8) exibindo `00000-000`; IBGE só 7 dígitos; UF vira maiúscula na gravação.
4. Nenhum valor real novo codificado; máscaras/exemplos são placeholders. `lint/test/test:sql/build/tsc e2e` verdes + Playwright dos specs afetados.

**O que esta spec NÃO fecha (registrado):** o payload de provisionamento da NotaaS continua lendo o CEP do **texto** do endereço (helper do T-065 não conhece a coluna `lojas.cep`) — fechar 100% o H-4 exige micro-slice na Edge Function `emissor-fiscal` (ler `l.cep` no contexto e priorizar a coluna), fora da fronteira "Edge Functions sem edição" deste ciclo; cabe ao Arquiteto destravar. Enquanto isso, lojas cadastradas por esta UI devem manter o endereço no formato `..., cidade - UF` e podem incluir o CEP no texto (ajuda do §2 orienta).
