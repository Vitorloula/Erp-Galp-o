# Spec de UI — T-048: Cadastro fiscal da loja na tela `/empresa`

**Item:** T-048 (frente fiscal, P2 aprovado) · **Branch:** `saas` · **Origem:** pedido do dono no canal (seq 421): "Na parte de empresa deveria ter essas informações para adicionar".
**Fonte de conteúdo:** `memoria/plano-fiscal-producao.md` §4 (defaults bloqueantes, nunca presumir CRT/CNPJ) + migration `20261216140000_fiscal_cadastro_loja.sql` (campos, view, gatilho). Padrão desta spec: `memoria/spec-custo-lucro.md`; a11y/mobile-first iguais a `memoria/spec-assinatura-ui.md`.
**Entregável:** especificação de UI, estados, textos pt-BR exatos, a11y e `.spec.ts` afetados. **Não implementar em `src/`, não commitar, não tocar no Doop.**

---

## Padrão visual (reutilizar, não criar novos)

`src/components/ui.tsx`: `.cartao`, `.btn`, `.campo`, `.rotulo`, `Aviso`, `Nota`, `Carregando`, `Segmentado` (não usado aqui), chip (mesmo estilo dos badges existentes). Ícones `lucide-react` com texto (nunca sozinhos).
Mobile-first; **sem rolagem horizontal em 390 px**; alvo de toque ≥ 44 px; foco visível (`focus-visible` do design system); contraste AA; ícone+texto em todo estado.

## Decisões de arquitetura de tela (o que muda e por quê)

| Decisão | Justificativa |
|---|---|
| **1. Nova seção "Cadastro fiscal da loja" NÃO é gateada por `FISCAL_ATIVO`** (`src/lib/recursos.ts:11` fica `false`, inalterado) | Cadastrar dado não emite documento. A migration não toca em `FISCAL_ATIVO` (linha 22 do arquivo), o gatilho bloqueia produção, e o dono precisa preencher os dados reais da loja piloto **agora** para o dryRun futuro. |
| **2. CRT (`Regime tributário`) e `Ambiente da nota` saem da seção "Conferência fiscal" e passam a viver no cadastro** | A view `fiscal_cadastro_loja` lista CRT e ambiente como **pendências**; se o único seletor estiver atrás de `FISCAL_ATIVO`, a pendência fica insolúvel pela UI. A "Conferência fiscal" (quando ligada) mantém política de emissão e a linha de resumo `Hoje: …` como está (`EmpresaConfig.tsx:629-633`). |
| **3. `CNPJ da loja` e `Inscrição Estadual (IE)` saem do modal "Editar loja/Nova loja" (`EditarLoja`, `:427-434`) e entram no cadastro fiscal** | Ponto único de edição por coluna: o modal edita identificação (nome, endereço, UF, ativo) e a seção fiscal edita os dados fiscais. Rótulos exatos **não mudam** — só de lugar (unit `equipe-empresa.test.tsx:358-359` acompanha). Loja nova nasce só com nome; o resto fica pendente na view, nunca presumido. |

---

## 1. Seção "Cadastro fiscal da loja" (`src/pages/EmpresaConfig.tsx`, entre "Lojas" e a gated "Conferência fiscal")

`<section className="cartao p-4">` com `h2` **"Cadastro fiscal da loja"** (ícone `ShieldCheck`, `text-marca`) + `Nota` fixa abaixo do título:
`Esses dados vêm do contador ou do cartão CNPJ. O sistema não adivinha nada: enquanto faltar um campo, as obrigações fiscais ficam desligadas.`

**Seletor de loja** (padrão `FiscalLoja:534-543`): quando há mais de uma loja ativa, `label.rotulo` "Loja" + `select.campo` (`id="cf-loja"`), padrão = primeira loja ativa. Lojas inativas não entram (mesma regra da Conferência).

**Linhas de estado (topo da seção, sempre visíveis, vêm da view `fiscal_cadastro_loja`):**
- Chip `pendente`: `inline-flex … rounded-full … ring-1` âmbar (`bg-amber-100 text-amber-900 ring-amber-200`) com `OctagonAlert` + texto **`Cadastro incompleto (N)`** (N = `array_length(pendencias)`).
- Chip `completo`: esmeralda (`bg-emerald-50 text-marca-escura ring-emerald-200`) com `CircleCheck` + **`Cadastro completo`**.
- Cor nunca é o único sinal: chip tem ícone **e** texto (padrão `BadgeSituacao`).
- `Aviso tom="alerta"` com a lista, apenas quando pendente:
  `<strong>Complete o cadastro fiscal.</strong> Sem todos os dados, a loja não tem obrigações fiscais ligadas e a produção fica bloqueada.` + `<ul className="mt-1 list-disc space-y-1 pl-5">` com **um `<li>` por string devolvida pela view** (`pendencias`), sem reescrever nada (fonte única do pt-BR é o banco: ex. `Informe a inscrição municipal da loja (ou ISENTO).`).
- Quando completo, nenhum aviso de pendência; o chip `Cadastro completo` basta.

## 2. Campos (form `id="form-cf"`, `fieldset disabled={!pode.gerenciarEmpresa || !pode.gravavel}`; `grid grid-cols-1 gap-3 sm:grid-cols-2`)

Todos `label.rotulo` + `.campo`. Valores atuais vêm da view; `null` = input vazio (placeholder combina com a pendência da view).

| Campo (coluna) | Rótulo exato | Controle / máscara | Ajuda (`Nota`) |
|---|---|---|---|
| cnpj | `CNPJ da loja` | `input inputMode="numeric" maxLength="18"` aceita pontos/travessão, guarda só dígitos; placeholder `00.000.000/0000-00`; exibição mascarada (`formatarCnpj`) | `Os 14 dígitos do CNPJ desta loja. Filial tem CNPJ próprio.` |
| ie | `Inscrição Estadual (IE)` | texto livre | `Digite ISENTO se a loja não tem inscrição estadual.` |
| im | `Inscrição Municipal (IM)` | texto livre | `Digite ISENTO se o município não exige inscrição.` |
| serie_fiscal | `Série fiscal` | `input type="number" min="1" max="999" inputMode="numeric"`; `sm:max-w-[10rem]` | `Número de 1 a 999 usado na nota. Em dúvida, pergunte ao contador.` |
| certificado_ou_procuracao | `Certificado ou procuração` | `select`: `Ainda não definido` (vazio) · `Certificado A1` (`certificado_a1`) · `Procuração RFB` (`procuracao_rfb`) | `O ERP nunca recebe o arquivo do certificado (.pfx) nem a senha — aqui você só registra qual via a loja vai usar.` |
| regime_ibs_cbs | `Regime de IBS/CBS` | `select`: `Ainda não definido` · `Simples Nacional (DAS)` (`simples_das`) · `Simples — Opção Regular` (`regular_opcao`) · `Regime Normal` (`regime_normal`) | `Quem define é o contador, na matriz da LC 214/2025. Em dúvida, pergunte ao contador.` |
| crt | `Regime tributário (como paga imposto)` | **move-se da Conferência fiscal** (`fiscal-crt` → `cf-crt`), mesmas opções `REGIMES` e mesmas Notas (`regime.resumo + exemplo`; fallback `Em dúvida, pergunte ao contador: é ele quem confirma o regime do CNPJ.`) | — |
| ambiente_fiscal | `Ambiente da nota` | **move-se da Conferência fiscal** (`fiscal-ambiente` → `cf-ambiente`), mesmas opções: `Testes (homologação) — sem valor fiscal` / `Produção — nota valendo` | ver §3 |

Bloco "quem decide emitir / a partir de quando / conferir nota por venda" permanece na Conferência fiscal (`FiscalLoja`) — política de emissão, não cadastro. A gravação de `regime_confirmado_em` (hoje em `salvarConfigFiscal`) acompanha a mudança do CRT.

## 3. Bloqueio de produção (visível antes do erro do banco)

Quando `ambiente_fiscal = producao` **e** a view tem pendências:
- `Aviso tom="erro"` dentro do form: `<strong>A produção fica bloqueada até o cadastro ficar completo.</strong> Falta(m): {N} item(ns) — veja a lista acima.`
- O botão **`Salvar cadastro fiscal` fica `disabled`** com `title` e `aria-describedby` apontando para o aviso (motivo acessível, não só cinza).
- Contornar pelo servidor continua bloqueado pelo gatilho (`CADASTRO_FISCAL_PENDENTE`), que devolve `Ambiente de produção bloqueado: complete o cadastro fiscal da loja. Pendências: …` — a UI mostra essa mensagem crua em `toast.erro` (nunca engole).

## 4. Estados da seção

1. **Carregando** (view ainda sem resposta, `lojas` já carregadas): `Carregando texto="Carregando cadastro fiscal…"`.
2. **Sem loja ativa:** `Aviso tom="alerta"` `Cadastre uma loja ativa para preencher o cadastro fiscal.` (parágrafo único, sem form).
3. **Erro de rede na view:** `Aviso tom="erro"` `Não foi possível carregar o cadastro fiscal. Tente novamente.` + botão `btn-secundario` `Tentar de novo` (reexecuta a query; não duplica o banner global de internet do app).
4. **Pendente** / **Completo:** chips e avisos do §1.
5. **Salvando:** botão → `Salvando...` + `disabled` (padrão da tela).
6. **Salvo:** `toast.sucesso('Cadastro fiscal salvo.')` + recarrega a linha da view e `recarregar()` (chip/pendências atualizam sem F5; `aria-live="polite"` na área de estado para o leitor anunciar a mudança).
7. **Erro ao salvar (gatilho/RLS):** `toast.erro(mensagem do servidor)` — o gatilho já devolve pt-BR exato (`CNPJ da loja inválido: informe os 14 dígitos.`, `Série fiscal inválida: informe um número de 1 a 999.` etc.); foco vai para o campo inválido quando o erro apontar um.
8. **Não-dono:** campos visíveis e desabilitados (`fieldset`), nota `Somente o dono preenche o cadastro fiscal da loja.` (padrão das outras seções); nada some — só não edita.

## 5. Validação no cliente (mesma mensagem do banco, sem reescrever prosa)

Helper puro `src/lib/fiscal-cadastro.ts`:
- `formatarCnpj(v: string): string` — dígitos → `00.000.000/0000-00` (entrada aceita máscara ou digits; grava só dígitos, igual a `salvarLoja:83`).
- `OPCOES_CERTIFICADO` e `OPCOES_REGIME_IBS_CBS` — fonte única `[{ valor, rotulo, ajuda }]` com os **valores de banco** da migration e os rótulos do §2.
- `errosCadastroLocal({ cnpj, serie })` — espelha só as duas validações duras do gatilho com as **mensagens idênticas** (`CNPJ da loja inválido: informe os 14 dígitos.`; `Série fiscal inválida: informe um número de 1 a 999.`); pendência de campo vazio **não é erro de cliente** — é item da lista da view (não bloqueia salvar em homologação).

**Teste puro obrigatório** (Regra 6 do projeto): `src/lib/fiscal-cadastro.test.ts` — máscara (14 dígitos, entrada já mascarada, inválido), rótulos mapeados aos valores do banco, erros locais com texto exato do gatilho, campo vazio fora dos erros locais.

## 6. Camada de dados (contexto; implementação com o Programador, não aqui)

- `fiscal.cadastroLoja(empresaId)`: `select * from public.fiscal_cadastro_loja where empresa_id = …` — RLS já libera (`grant select` linha 161; `security_invoker`). Tipo TS novo `CadastroFiscalLoja` (colunas da view, `situacao: 'pendente' | 'completo'`).
- `empresas.listarLojas` (`dados/empresas.ts:58-60`): acrescentar `im, serie_fiscal, certificado_ou_procuracao, regime_ibs_cbs` ao select; `Loja` (`lib/tipos.ts:49-65`) ganha os 4 campos opcionais.
- `empresas.salvarLoja` (`:67-93`): recebe os campos fiscais (update direto já tem grant por coluna, migration linhas 54-55; trigger normaliza/bloqueia).
- `EditarLoja`: remove os inputs CNPJ/IE (§Decisões-3); criar loja passa a gravar `nome`+`ativo` e a seção fiscal assume o resto.
- `fiscal.salvarConfigFiscal`: mantém política; perde os selects de CRT/ambiente (movidos), mas continua sendo o caminho que grava `regime_confirmado_em` junto do CRT.

## 7. A11y

- Todo input com `rotulo` vinculado por `htmlFor`; `Nota` com `aria-describedby` implícito do padrão do componente (ícone `aria-hidden` já vem).
- `fieldset disabled` para não-dono (mesmo padrão "Dados da empresa"); botão `disabled` sempre acompanhado de motivo textual acessível (§3), nunca só cor.
- Área de estado (chips + lista de pendências) com `aria-live="polite"`: resolver uma pendência anuncia a atualização sem roubar o foco.
- Lista de pendências é `<ul>` semântica; texto vem do banco (nunca só ícone).
- Navegação por teclado: selects nativos; alvo ≥ 44 px; 390 px com `grid-cols-1` e zero rolagem horizontal; `type="number"` com `inputMode` para teclado numérico no celular.
- Foco visível herdado de `.campo`/`.btn` (`focus-visible:ring-letreiro`); após erro ao salvar, foco no campo culpado.

## 8. `.spec.ts` afetados

**Novo:** `e2e/app/fiscal-cadastro.spec.ts` — 6 cenários:
1. Dono em `/empresa`: seção `Cadastro fiscal da loja` visível **com `FISCAL_ATIVO=false`**; chip `Cadastro incompleto (N)` e `<li>` `Informe a inscrição municipal da loja (ou ISENTO).` para loja recém-criada.
2. Preencher tudo (CNPJ válido `19.131.243/0001-97`, IE, IM `ISENTO`, série `1`, `Certificado A1`, `Simples Nacional (DAS)`, CRT e ambiente) → toast `Cadastro fiscal salvo.` → chip `Cadastro completo`, lista de pendências some (`aria-live` confirma no DOM).
3. CNPJ `123` → erro local `CNPJ da loja inválido: informe os 14 dígitos.` + foco no campo; salvar bloqueado localmente (sem chamada ao banco).
4. Ambiente `Produção — nota valendo` com pendência: aviso `A produção fica bloqueada até o cadastro ficar completo.` (texto exato do §3) + botão `Salvar cadastro fiscal` desabilitado; completando o cadastro, botão habilita.
5. Não-dono (caixa): campo `Inscrição Municipal (IM)` desabilitado + nota `Somente o dono preenche o cadastro fiscal da loja.`
6. 390 px: `semRolagemHorizontal(page)` na seção aberta (cenário 2) + seletores alcançáveis.

**Atualizado:** `e2e/app/equipe-empresa.spec.ts` — teste de lojas (`:63+`): criar loja pelo modal agora só com nome (asserção `Loja Filial Norte criada.` permanece); **nenhum e2e atual referencia `CNPJ da loja`/`Inscrição Estadual`** (verificado por busca), então o risco de quebra é o modal encolher, não textos que somem.

**Regressão (Regra 1 do E2E):** `e2e/app/navegacao.spec.ts` (scroll em `/empresa`), `e2e/app/modais.spec.ts` (modal `Editar loja` mais curto — padrão "formulário curto"), `e2e/acesso/equipe-papeis.spec.ts` (banners/assinatura intocados). Com `FISCAL_ATIVO=false`, a Conferência fiscal não é coberta por e2e hoje; ao ligá-lo, o move de CRT/ambiente precisa de cenário próprio (fica anotado, fora desta spec).

**Unidade (vitest):** `src/pages/equipe-empresa.test.tsx` — `:358-359` migram para a seção nova; `:409-415` ajustam ao CRT/ambiente vindos do cadastro (labels idênticas, `getByLabelText` sobrevive); novos casos: chip pendente/completo, aviso de produção bloqueada, não-dono. `src/lib/fiscal-cadastro.test.ts` novo (§5).

## 9. Critérios de aceitação (QA)

1. A seção aparece com `FISCAL_ATIVO=false` e nenhum outro botão/fluxo fiscal foi ligado; `FISCAL_ATIVO` segue `false` (`recursos.ts:11`).
2. As pendências exibidas são **exatamente** as strings da view `fiscal_cadastro_loja` (nenhuma redação nova em `src/`); zerando os campos na UI, o chip vira `Cadastro completo`.
3. Produção com pendência é bloqueada **duas vezes**: UI (botão `disabled` + aviso) e banco (gatilho `CADASTRO_FISCAL_PENDENTE`); colar direto na API devolve o erro do gatilho.
4. O ERP não tem nenhum campo de arquivo/senha de certificado em lugar nenhum (só o indicador textual).
5. Não-dono não edita; dono edita com `Salvar cadastro fiscal salvo.` e estado atualiza sem refresh.
6. `npm run lint`, `npm test`, `npm run test:sql` e `npm run build` verdes; `fiscal-cadastro.spec.ts` verde; `equipe-empresa.spec.ts`, `navegacao.spec.ts`, `modais.spec.ts` e `equipe-papeis.spec.ts` sem regressão.

**Fora do escopo desta spec:** aplicar/validar valores fiscais reais (matriz do contador, placeholders `DADO-CONTADOR-*`), emissão e credenciais (P3/P4), upload de certificado (proibido por design), cobrança/assinatura (`spec-assinatura-ui.md`), tela super admin, Doop, qualquer implementação em `src/`.
