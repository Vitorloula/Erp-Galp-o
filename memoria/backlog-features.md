# Backlog de features — evidências no código (2026-11-11)

Ordem: valor/custo estimado; os cinco primeiros de cada seção são prioritários.

## Features novas

1. **Ativar emissão real de NFC-e** — Evidência: `src/lib/nfce.ts:11,124` (“stub desligado”; integração não configurada); `memoria/historico.md` (T-034: integrações reais abertas). Impacto alto; esforço L.
2. **Ativar cobrança de assinatura (Asaas)** — Evidência: `src/lib/cobranca.ts:2,25` (integração e serviço stub desligado); `memoria/historico.md` (T-034 aberto). Impacto alto; esforço L.
3. **Piloto em loja real com restauração de produção** — Evidência: `memoria/historico.md` (T-028 permanece aberto; piloto e restauração ainda pendentes). Impacto alto; esforço L.
4. **Fila operacional para resolver vendas NFC-e pendentes/erro** — Evidência: `src/lib/dados/vendas.ts:166-184` lista pendentes; `src/lib/emissao.ts:44-50` emite fila ao reconectar; `src/pages/Vendas.tsx` sem fluxo identificado de gestão dessa fila. Impacto alto; esforço M.
5. **Reimpressão/consulta de NFC-e emitida** — Evidência: `src/lib/dados/vendas.ts:146-162` persiste chave/estado; `src/lib/nfce.ts` modela emissão, mas não foi localizado fluxo/tela de consulta ou impressão do documento fiscal. Impacto médio; esforço M.
6. **Custo no cadastro + faturamento bruto e lucro automáticos** — Pedido direto do usuário (T-036, prioridade 1 no estado.json). Evidência: `produtos.custo_ultimo` já existe e é gravado por `salvar_produto` e a cada entrada com custo (`supabase/migrations/20261010130000_cadastro_para_pdv.sql:16-37`; `20261106120000_transferencias_custo_entrada.sql:67-70`), mas `ProdutoDados`/`ProdutoForm.tsx` não expõem o campo e não há tela de faturamento/lucro. Impacto alto; esforço M.
7. **Ajuda/SAC com contato do suporte e FAQ "como resolver"** — Pedido direto do usuário (T-037). Evidência: `src/pages/Mais.tsx` sem entrada de Ajuda; `BoasVindas.tsx` sem link no primeiro acesso; padrão de páginas públicas em `public/privacidade.html`/`public/termos.html`; `DOCUMENTACAO_ERP.md:90-100`. Contato por WhatsApp + e-mail — dados reais pendentes do dono (placeholder marcado até lá). Impacto médio; esforço S/M.

Outras candidatas: painel de monitoramento de erros (há coleta, `src/lib/monitoramento.ts`, e tabela em migrations); exportação/relatórios de operação offline.

## Melhorias

1. **Cobertura E2E completa em CI do fluxo crítico** — Evidência: `memoria/historico.md` (T-033: suíte completa local ainda não declarada estável com workers padrão; CI executa E2E com retries). Impacto alto; esforço M.
2. **UX de reconciliação da fila de NFC-e** — Evidência: `src/lib/emissao.ts:34-50` mantém venda pendente sem emissor e percorre pendentes ao reconectar; `src/pages/Vendas.tsx` sem interface de acompanhamento confirmada. Impacto alto; esforço M.
3. **Teste de componente/acessibilidade para telas e formulários** — Evidência: `memoria/historico.md` (registros anteriores apontam ausência de testes de componente; T-033 acrescenta testes unitários/SQL/E2E, não registra camada de componente). Impacto médio; esforço M.
4. **Documentar operação de migrações entre instalações** — Evidência: `src/lib/dados/catalogo.ts:58` contém fallback para coluna de estoque mínimo ausente; migração correspondente existe em `supabase/migrations/20261021120000_estoque_minimo.sql`. Impacto médio; esforço S.
5. **Aprimorar diagnóstico de monitoramento** — Evidência: `memoria/historico.md` (T-030 implementa monitoramento silencioso e diagnóstico copiável); melhorar triagem/visibilidade operacional. Impacto médio; esforço M.

## Incompletos

1. **NFC-e real não homologada/configurada** — Evidência: `src/lib/nfce.ts:11,124,127` declara stub e retorna `nao_configurado`; `memoria/historico.md` T-034 aberta. Impacto alto; esforço L.
2. **Cobrança real não integrada** — Evidência: `src/lib/cobranca.ts:2,25` integração desligada/stub; T-034 em `memoria/historico.md`. Impacto alto; esforço L.
3. **Piloto/restore de produção não concluído** — Evidência: `memoria/historico.md` T-028 permanece aberto. Impacto alto; esforço L.
4. **PDV ainda imprime cupom não fiscal** — Evidência: `src/pages/pdv/Cupom.tsx:30` (“Não é documento fiscal: a NFC-e vem na fase fiscal”); dependente de integração real. Impacto alto; esforço L.
5. **Sem evidência de estabilidade da suíte E2E completa local** — Evidência: `memoria/historico.md` T-033 registra que execução completa local com workers padrão não foi declarada estável. Impacto médio; esforço M.

Outros incompletos verificados: não encontrei marcadores TODO/FIXME explícitos em `src/`. Migrações presentes em `supabase/migrations/` incluem base multiempresa, PDV, NFC-e, IBS/CBS, importação, monitoramento e transferências; sem evidência conclusiva de migração órfã, não classifiquei nenhuma como sem uso.


## Modulo fiscal (F1) - status (24/11/2026)

Implementado como simulacao sem custo (T-046). Desligado em producao (FISCAL_ATIVO=false) ate validacao com contador e virada de 2027. F2+ (emissao real via NotaaS) depende de credenciais/secrets e homologacao.

## IA do produto (T-047 WhatsApp + F5 do T-039) — PARKED em 10/12/2026

Decisão do dono por custo: **desativar e ocultar, sem remoção definitiva**. `WHATSAPP_ATIVO = false`
em `src/lib/recursos.ts` (código, 3 telas, `src/lib/dados/whatsapp.ts`, `worker/` e as 8 tabelas ficam;
rollback = 1 linha).
Nenhum uso ou custo observado, agora confirmado por API pelo **DevOps** (`memoria/laudo-devops-custo-2026-12.md`):
1 única conta Cloudflare visível com **0 Workers e 0 Queues** (as filas `whatsapp-in`/`whatsapp-dlq` nem existem),
0 cron, 0 Edge Functions, `vault.secrets` vazio, 0 chaves no cofre do OpenBot, e a única chave de LLM local
(DeepSeek, da fábrica de agentes) está **sem saldo**. No banco de produção só há 1 canal com número placeholder
`1234567890` e 10 mensagens do simulador, com `custo_usd` somando zero. `supabase/functions/admin-ia/index.ts:13-22`
é stub e nenhuma tela do painel chama o agente.

**Achado que ainda incomoda:** o site publicado (Cloudflare Pages `erp-galp-o`) é o build de 24/11 (`f00de32`),
feito **antes** da flag, e o arquivo `index-PACJEdUM.js` no ar ainda contém "Atendimento WhatsApp". No ar, o menu
continua exposto; é vitrine, não cobrança. Ticket **T-051** cuida do próximo deploy — e o DevOps confirmou que a
publicação é **automática no push do branch `saas`** (GitHub → Pages, sem comando e sem CI na frente). Isso virou
o ticket **T-052**: um push com testes vermelhos ia ao ar na frente das lojas do piloto.
**Decisão do dono (10/12/2026):** T-052 adota proteção de branch exigindo workflow verde (prioridade 1, em andamento) e a
mudança `WHATSAPP_ATIVO = false` vai em **commit operacional isolado**, fora do ciclo fiscal (T-048). Nada é enviado
agora: primeiro a proteção provada, depois QA independente nos gates, só então o commit.
**Status da proteção (10/12/2026, DevOps):** a `saas` agora exige pull request e as verificações `qualidade` + `e2e`, sem
aprovador humano. Prova: push direto recusado em **branch de teste com a mesma configuração**, PR vermelho bloqueado, PR verde
permitido, e a produção segue no arquivo antigo, sem disparo de publicação. **Ressalva honesta:** o push direto não foi testado
na própria `saas`, de propósito, para não arriscar publicar algo; a configuração foi lida por interface e a recusa observada no
branch equivalente. T-052 sai como **validado com ressalva** e sobra o **T-054** (opcional: exigir CI no *commit* de merge e
aprovador humano).

**Efeito colateral que vale ler duas vezes:** como `e2e` virou verificação obrigatória, o bug do menu "Empresa" (**T-053**) agora
trava **qualquer** pull request para a `saas`, inclusive o da flag. Ordem real: T-053 → pull request do T-051. Enquanto isso, o menu da IA
continua visível no site publicado (build de 24/11). Fim da linha do que dá para verificar sem login: faturamento e
API tokens na Cloudflare, secrets do repo no GitHub e o painel Meta for Business exigem a conta do dono.

Marcas no backlog: T-047 (parked, prio 4), F5 do T-039 (parked, não remover) e T-049 (requisito futuro de IA,
só se a IA voltar).

Foco no lugar: **fiscal** (T-048) — NotaaS **a integrar e a testar** em homologação (nenhuma chamada autenticada feita até 10/12/2026); emissão real em
produção só depois de alguns clientes assinarem e da aprovação contábil da matriz. `FISCAL_ATIVO` segue
`false` (o dono pediu para não propor ligá-lo agora). **Cobrança Asaas separada da emissão fiscal**: o
T-034 ficou `deferred` (prio 3) justamente para não acrescentar custo antes das adesões.
**Abrangência do fiscal:** vale para **todo regime que cada cliente informar** (CRT 1 Simples, CRT 2 excesso de
sublimite, CRT 3 regime normal incluindo Presumido e Real, CRT 4 MEI, e Simples pelo regime regular de IBS/CBS
quando aplicável), como **configuração por empresa/loja** e com **testes por regime × operação × documento**
(NFC-e 65, NF-e 55, NFS-e conforme regime/município — Emissor Nacional **ou** sistema municipal, ex. Saatri), sem valores/CST inventados. João Dourado/BA é só o **primeiro exemplo de
piloto**: nenhuma regra, alíquota ou default fica fixado nele.

### Incompleto que a IA deixa atrás (não apagar, só não usar)

1. **Service role como token do canal** — Evidência: `worker/src/supabase.ts:27` devolve `SUPABASE_SERVICE_ROLE_KEY` e `worker/src/meta/client.ts:30` a envia como Bearer para a Meta. Impacto: alto (risco latente de segurança se reativar sem corrigir); esforço M. Bloqueia reativação.
2. **Validação E2E da IA não reproduzível** — Evidência: `DOCUMENTACAO_ERP.md` afirmava "motor validado end-to-end com número de teste da Meta"; T-047 e `memoria/auditoria-pendencias-2027.md:14-15` negam no HEAD. Documentação corrigida em 10/12/2026. Impacto: médio (decisão de produto foi tomada sobre promessa falsa); esforço S.
3. **Contas/app Meta e eventual recurso em outra conta Cloudflare** — Evidência: nenhuma (não verificado pelo PO). Impacto: médio (cobrança órfã); esforço S. **Ação do dono/DevOps** antes de dar qualquer coisa como "sem cobrança ativa".


## Dívida de design (D-) — registro do Designer (30/12/2026)

Fonte: spec `memoria/identidade-visual.md` e guia Doop https://doop.design/c/ohD0ZUsPlJ. Ordem = valor/custo.

1. **D-001 — Neutros frios do Tailwind em todo o app** — Evidência: 794 usos de `slate-*` em `src/**/*.tsx` (ex.: `src/components/ui.tsx:49,331`; `src/components/Layout.tsx:220-258`). Trocar pela escala quente da identidade (`--color-chao/borda/texto*`) nas fases 1–2. Impacto: alto (é a principal causa do “cara de template”); esforço M.
2. **D-002 — Cores e raios hardcoded fora dos tokens** — Evidência: `bg-[#F3F4F6] text-[#4B5563]` (`src/components/ui.tsx:121`), `bg-[#fff8dd] text-[#826a1d]` (`src/components/ui.tsx:297`), `rounded-[9px]` (`src/index.css:41,61,71`; `src/components/Layout.tsx:79,186,228,244`), `--color-marca-escura` usado como texto sem par de fundo (`ui.tsx:57,76,120`). Mapear aos tokens novos. Impacto: médio; esforço S.
3. **D-003 — Alvos de toque abaixo de 44 px** — Evidência: `.btn` `py-2.5` ≈ 42 px (`src/index.css:41`), botões do `Segmentado` `py-2` (`src/components/ui.tsx:344`), fechar do `Modal` `p-2` (`src/components/ui.tsx:254`), `.chip` `py-1.5` (`src/index.css:71`). Padronizar `min-h-[44px]`. Impacto: alto (app de loja no celular); esforço S.
4. **D-004 — Listas como cartões empilhados / seções sem cabeçalho** — Evidência: padrão antigo descrito em `memoria/spec-redesign-empresa.md` (7 cartões empilhados antes do T-060) persiste em `src/pages/Vendas.tsx`, `src/pages/Historico.tsx` e `src/pages/Divergencias.tsx` (linhas em `.cartao` individuais). Aplicar anatomia §5: linhas `divide-y` dentro de um `Secao`. Impacto: alto; esforço M.
5. **D-005 — Paleta de badges divergente da semântica** — Evidência: `ESTILO_TIPO` usa violet/sky/`#F3F4F6` (`src/components/ui.tsx:119-129`) e `Kpi` amarelo com hex arbitrário (`ui.tsx:297`), fora das cores funcionais. Recolher ao conjunto info/alerta/erro/sucesso/neutro. Impacto: médio; esforço S.
6. **D-006 — Logo sem sistema** — Evidência: único `public/icone.svg` (14 linhas, sem variações nem área de respiro definida), `index.html:9-10` e `manifest.webmanifest:12-14` apontando para ele. Publicar arquivos de `docs/marca/` (fase 4 da spec) e o README da marca. Impacto: médio (percepção de produto); esforço S.
7. **D-007 — Sem modo escuro** — Evidência: `src/index.css:17` (`color-scheme: light` fixo), `index.html:6` (`theme-color #FAFAF8`), nenhum `prefers-color-scheme` em `src/`. App usado em balcão à noite (caixa fecha dia, depósito trabalha madrugada). Spec `memoria/spec-modo-escuro.md`. Impacto: alto; esforço M.
8. **D-008 — Cor hardcoded impede tema** — Evidência: 21 usos de `bg-[#…]`/`text-[#…]` + hexes soltos (`#fff8dd` ×9 em `src/pages/Mais.tsx:16` e `ui.tsx:297`, `#F3F4F6` ×4 `ui.tsx:121`, `#DC2626`, `#D97706`, `#826a1d`, `#4B5563`), `text-white` ×25 e `bg-white` ×37 em `src/**/*.tsx`. Trocar por tokens pareados (§3 da spec escura) ANTES de ligar o tema. Impacto: alto (pré-requisito de D-007); esforço S/M.
9. **D-009 — Microcopy de assistente (exclamação)** — Evidência: `src/pages/BoasVindas.tsx:120` (“…Explore à vontade!”), toasts “Bom trabalho!” assertados em `src/pages/fluxos-iniciais.test.tsx:215,233`; “Obrigado pela preferência!” (`src/pages/pdv-paginas.test.tsx:318,349` — manter só no cupom impresso). Reescrever seco, atualizar testes no mesmo commit (spec §6). Impacto: médio (percepção de IA); esforço S.
10. **D-010 — Jargão e rótulos longos** — Evidência: “Abrir o caixa (PDV)” exposto em `src/components/Layout.tsx:226-233` e `src/pages/Mais.tsx:53`; aba “Mais opções” em `src/pages/Mais.tsx:35`. Padronizar “Caixa” na nav e manter sigla só em títulos de modal. Impacto: baixo; esforço S.

Regra permanente do Designer: nenhum item acima muda textos, `data-testid`, ids de âncora ou `aria-label` — specs E2E não devem precisar de edição além do listado na §9 da spec.
