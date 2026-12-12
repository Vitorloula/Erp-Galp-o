# Documentação do ERP Galpão

## 1. Status atual (24/11/2026)

- **Compilação:** `npm run lint` (`tsc -p . --noEmit`) → **0 erros**.
- **Testes unitários:** `npm test` → **162/162**.
- **Testes de banco/RLS:** `npm run test:sql` → **378/378** (inclui schema do atendimento WhatsApp).
- **Build de produção:** `npm run build` → **OK**.
- **E2E direcionado:** importação, inventário por lote, LGPD e produtos passaram com
  `--workers=1`. O E2E completo roda no CI com retries.
- **Backlog:** a fonte de verdade é `memoria/estado.json`. Estão abertos **T-048** (fiscal com NotaaS em
  homologação — foco atual), **T-028** (piloto em loja real + restauração), **T-034** (cobrança Asaas),
  **T-035** (rastreio por série/IMEI), **T-037** (Ajuda/SAC) e **T-040** (e-mails). **Parkeds (prio 4):**
  **T-047** (atendimento WhatsApp com IA) e **T-049** (requisito futuro de IA).
- **Módulo fiscal (F1):** implementado como simulação sem custo, mas **desligado em produção**
  (`FISCAL_ATIVO = false` em `src/lib/recursos.ts`) até validação com contador e virada de 2027.
- **Atendimento WhatsApp (IA):** **parked por decisão do dono (10/12/2026)** — `WHATSAPP_ATIVO = false`.
  Worker em `worker/` e telas Conversas/Conectar/Uso continuam no repositório, sem deploy. No ambiente
  auditado em 10/12/2026 não houve uso nem custo observado: 0 Workers na conta Cloudflare conectada ao MCP e
  `LLM_API_KEY`/`META_ACCESS_TOKEN` vazios em `worker/.dev.vars` (arquivo existe, ignorado pelo git).
  **Não verificado**: outras contas Cloudflare, app/número na Meta e chaves em produção (laudo do DevOps pendente). A contagem de custo existe no schema (`whatsapp_mensagens.custo_usd`,
  `whatsapp_uso_diario`), mas nunca foi alimentada em produção. Validação end-to-end com número de teste da
  Meta **não é reproduzível no HEAD** (ver T-047 em `memoria/estado.json`). Reativação só com os critérios de
  custo/segurança do ticket.
- **Fiscal (T-048):** NotaaS **a integrar e a testar** — nenhuma chamada autenticada e nenhuma homologação
  foram feitas até 10/12/2026. Emissão real em produção só depois de alguns clientes assinarem e da aprovação
  contábil da matriz. `FISCAL_ATIVO` segue `false` até a autorização separada do dono.

## 2. Arquitetura

- **Frontend:** React + TypeScript + Vite, PWA instalável, Tailwind.
- **Nuvem:** Supabase (Postgres, Auth, RLS e RPCs). Regras críticas de estoque e
  permissões ficam no banco, não só na tela.
- **Servidor local de desenvolvimento/E2E:** PGlite em `servidor-local/`, com um
  ambiente que simula `auth.uid()`, roles e políticas.
- **Operação do suporte:** service role somente em scripts locais (`npm run piloto`,
  backup e consultas de erro), nunca no bundle do navegador.
- **Offline:** o PDV grava eventos no aparelho e sincroniza quando a conexão volta.

## 3. Funcionalidades prontas para o piloto

### Catálogo e importação

- Cadastro e edição de produtos com código interno automático, múltiplos códigos de
  barras, categoria, unidade, preço, fabricante e ponto de pedido.
- Importação de catálogo por **CSV** (`;`, `,` ou tab) ou **XLSX** na tela Produtos.
- Prévia antes de gravar, com validação de unidade, números brasileiros, data,
  duplicidade de código, lote/validade e quantidade.
- RPC `public.importar_catalogo` em subtransação por linha: uma linha inválida não
  derruba o arquivo. O resultado informa criados, saldos lançados e erros por linha.
- Categoria inexistente é criada; o ponto de pedido é gravado diretamente na coluna
  `produtos.estoque_minimo`.
- O saldo inicial entra como movimentação `ENTRADA` com documento
  “Saldo inicial importado”.

### Formulários longos (etapas)

- Cadastro e edição de produto e recebimento de OS usam o **mesmo padrão de etapas**: o operador
  avança com “Continuar”, volta com “Voltar” e fecha o ciclo no botão final. Isso evita cadastro
  pela metade — não dá para concluir sem passar por todas as etapas.
- Produto em **4 etapas**: Dados → Preços → Estoque → Fiscal (NFC-e). O botão final é **Salvar**;
  cada “Continuar” valida só a etapa atual e, se falhar, mostra a mensagem e foca o campo.
- Recebimento de OS em **3 etapas**: Cliente → Aparelho → Problema e prazo. O botão final é
  **Receber aparelho**. “Voltar” preserva os dados e Enter avança. O comprovante e a impressão
  não mudaram.
- Base reutilizável em `src/components/Etapas.tsx` (`Passos` e `NavegacaoEtapas`), acessível por
  teclado e com o indicador de etapas fixo no `subcabecalho` do `Modal` (fora do corpo rolável).

### Detalhe da OS: histórico em linha

- O topo da OS reúne cliente, aparelho, prazo, técnico, quem recebeu, status/atraso, ações
  (imprimir, copiar mensagem, cancelar) e o **botão do próximo passo**, em vez de um cartão solto
  no meio da página.
- Histórico em linha horizontal (`src/components/LinhaTempoOS.tsx` + `marcosDaOS` em
  `src/lib/servicos.ts`): Recebida → Diagnóstico → Orçamento → Aprovação → Execução → Pronta →
  Entregue. Concluído = tique verde; atual = ponto escuro com anel amarelo; futuro = cinza;
  cancelada = nó vermelho com o motivo. Clicar num marco abre data/hora, responsável e o que
  aconteceu (com `aria-expanded`; no celular a linha rola e centraliza a etapa atual).
- Diagnóstico e execução **não têm carimbo próprio** no banco: a tela mostra a data vizinha
  (orçamento/pronta) e, quando não há registro, diz isso — não inventa data.
- Desktop em duas colunas: conteúdo principal + resumo/financeiro (360 px, `sticky`). No celular,
  uma coluna, com o resumo antes do formulário.
- Cartões padronizados por `Secao` (`src/components/ui.tsx`), com ícone, título, descrição e ação;
  dados em `dl`; orçamento em tabela; entrega com tiles Total/Pago/Falta, formas de pagamento e
  garantia no mesmo cartão.
- “Enviar orçamento” também salva o diagnóstico digitado. Antes, o texto se perdia se o operador
  usasse o CTA do topo sem clicar em “Salvar diagnóstico”.

### Avisos e notas (ui)

- `Aviso` (caixa colorida) fica reservado para erro e risco real: falha de validação, assinatura
  vencida/somente leitura, lote vencido, produto sem estoque, acesso negado, relógio do aparelho,
  caixa aberto em outra aba, itens sem custo no resultado, seção vazia no relatório e dica
  dispensável do Estoque.
- `Nota` (`src/components/ui.tsx`) é a versão discreta: ícone pequeno (`Info` por padrão, `Lock`
  quando o orçamento está travado) + texto secundário, sem fundo nem borda. Usada para explicação
  fixa dentro de cartões/formulários (ex.: orçamento travado, editar lote, correção, fechamento de
  caixa às cegas, convite por link, inventário cego, ajuste, transferência, reposição, fila NFC-e).
- A mensagem do orçamento travado varia por status: aprovada/em execução/pronta = “aprovado pelo
  cliente”; entregue = “OS entregue”; cancelada = “OS cancelada”.

### Estoque por lote

- Saldo materializado por loja e lote; histórico imutável de movimentações.
- Entrada, saída, ajuste e correção sempre vinculados a um lote.
- Custo unitário opcional na entrada; fica no lançamento e atualiza `produtos.custo_ultimo` na mesma transação.
- Transferência entre lojas pelo RPC `public.transferir_estoque`: saída e entrada no mesmo lote são atômicas e idempotentes; as duas lojas precisam estar ativas e autorizadas.
- Lotes com validade, alerta de vencimento e ordenação FEFO na venda.
- Prazo do alerta de validade configurável pelo dono em Empresa → Regras de operação e balança.
- Bloqueio de saída acima do saldo, salvo eventos de PDV offline que já aconteceram
  (esses viram divergência para conferência).
- Produto sem lote cadastrado pode receber um lote durante o inventário.

### Inventário por lote

- Contagem **cega**: o saldo do sistema não aparece durante a digitação.
- Uma linha por lote; a diferença é ajustada no lote contado, nunca no “primeiro
  lote” do produto.
- Rascunho salvo no aparelho até finalizar; busca e paginação para catálogos grandes.
- Revisão mostra saldo, contagem e diferença antes de gerar os ajustes.
- Cada divergência gera um lançamento `AJUSTE` com motivo de inventário.

### PDV e caixa

- Abertura/fechamento de caixa, sangria, suprimento e fechamento às cegas.
- Venda com múltiplas formas de pagamento, troco, desconto e cancelamento com
  autorização.
- Operação offline com sincronização idempotente; conflito de evento vira
  divergência.
- Venda baixa estoque por lote (FEFO); “Diversos” pode não movimentar estoque.
- Limite de caixas conforme o plano; caixa aberto em outro aparelho é bloqueado.

### Relatórios, filtros e exportação

- Painel, estoque, histórico, relatórios e lista de compras.
- Filtros de estoque e relatório refletidos na URL, inclusive produto, categoria,
  busca e situação.
- Exportação Excel/PDF com helper único, mensagens padronizadas e aviso quando uma
  seção escolhida está vazia.
- Lista de compras com sugestão por embalagem; chip “Repor”, tabela e arquivo usam a
  mesma regra (`montarReposicao`).

### Equipe, permissões e assinatura

- Papéis `dono`, `gerente`, `caixa` e `estoquista`, com RLS por empresa e loja.
- Convites por link/e-mail, com expiração e uso único.
- Assinatura em trial, ativa, atrasada (aviso), somente leitura, suspensa e cortesia.
- Painel do dono para dados da empresa, lojas, caixas, equipe e assinatura.
- Configuração do comportamento de venda sem saldo e do formato de etiquetas da balança.
- Dados cadastrais de loja editáveis: CNPJ, IE, endereço e UF.

### Navegação e menu lateral

- No computador o menu lateral abre em 236 px e pode ser recolhido para um trilho de
  76 px com os ícones (botão no topo, ao lado da marca): os itens seguem clicáveis, com
  `title` e o mesmo nome acessível. A escolha fica guardada no aparelho
  (`galpao-menu-aberto`, via `memoria`) e a largura do conteúdo acompanha, com transição
  que respeita `prefers-reduced-motion`.
- Recolhido, o menu esconde rótulos, seletor de loja e a caixa “Loja ativa”, mantém os
  contadores (badge sobre o ícone) e empilha avatar e sair no rodapé.
- No celular a navegação continua na barra inferior fixa + tela “Mais”; o menu lateral
  não aparece.

### LGPD, privacidade e monitoramento

- Política de Privacidade em `/privacidade.html` e Termos de Uso em `/termos.html`,
  acessíveis antes do login.
- Dono exporta os dados da empresa em JSON (catálogo, estoque, movimentações, vendas,
  equipe e configurações), sem senhas e sem hash de convite.
- Tabela `public.erros_cliente` recebe falhas de JavaScript/React; leitura restrita a
  dono/gerente da própria empresa; suporte usa service role.
- Tela de erro amigável com recarregar e **Copiar diagnóstico**; últimas 20 falhas
  ficam no aparelho.

## 4. Regras importantes de estoque

- O saldo exibido por produto é a soma dos lotes com saldo; a situação consolidada é a
  pior situação entre os lotes.
- Produto abaixo do ponto de pedido entra em “Repor”. O cálculo usa o saldo
  consolidado, não a situação de um lote isolado.
- Ajustes e correções nunca alteram o histórico: criam um novo lançamento.
- O inventário é a forma recomendada de corrigir saldo físico; não edite tabelas
  diretamente.
- A venda offline pode deixar saldo negativo temporariamente; isso é registrado como
  divergência para conferência, não como falha silenciosa.

## 5. Importação: colunas aceitas

| Coluna | Obrigatória | Observação |
| --- | --- | --- |
| `nome` | sim | Nome do produto. |
| `codigo_interno` | não | Vazio ⇒ código automático. |
| `codigo_barras` | não | Vários separados por ponto e vírgula (no Excel, vírgula também). |
| `categoria` | não | Criada se não existir. |
| `unidade` | não | `un`, `kg`, `g`, `L`, `ml`, `m`, `cx`, etc. Padrão `un`. |
| `preco_venda` | não | `19,90` ou `19.90`. |
| `estoque_minimo` | não | Vazio/0 desliga o alerta. |
| `quantidade` | não | Saldo inicial; 0/vazio não cria lote. |
| `lote` | não | Preencha quando o produto controla lote e há saldo inicial. |
| `validade` | não | `31/12/2027`, `2027-12-31` ou data do Excel. |
| `controla_estoque` | não | `sim`/`não`; padrão `sim`. |
| `rastreio` | não | `lote` ou `nenhum`; padrão `nenhum`. |
| `fabricante`, `observacao` | não | Texto livre. |

O modelo para download está na própria tela de importação. Linhas com erro são
mostradas com o número da linha e podem ser corrigidas em um novo arquivo.

## 6. Operação e suporte

- Runbook completo: [`PILOTO.md`](PILOTO.md).
- Manual de testes: [`MANUAL_TESTE.md`](MANUAL_TESTE.md).
- Cortesia/trial:
  `npm run piloto -- cortesia <empresa_id>` ou
  `npm run piloto -- trial <empresa_id> 60`.
- Backup local: `npm run backup`; restauração:
  `node scripts/backup.mjs --restore <arquivo.tar>`.
- Erros do piloto:

```sql
select criado_em, empresa_id, loja_id, mensagem, url, stack
from public.erros_cliente
order by criado_em desc
limit 50;
```

**Pendência de produção:** o backup/restauração do Supabase em nuvem ainda não foi
ensaiado neste ambiente. Não prometa point-in-time recovery antes de validar com o
provedor.

## 7. Testes e CI

```powershell
npm run lint          # tipos do frontend
npm test              # Vitest
npm run test:sql      # migrations, RLS e regras no PGlite
npm run build         # produção
npm run test:e2e      # Playwright local
npm run test:e2e:ci   # Playwright com retries (CI)
```

O workflow `.github/workflows/testes.yml` separa:

- **qualidade** (Ubuntu): instala, build, Vitest e SQL;
- **e2e** (Windows + Edge): Playwright com retries e artefato do relatório em falha.

O `ia-diaria.yml` usa a branch `saas` e o mesmo caminho de E2E com retries.

## 8. Backlog atual

- **T-028** (prio 1, meta): piloto controlado em loja real, sem NFC-e/Asaas.
  Pré-requisitos técnicos concluídos; falta validar em loja e ensaiar restauração de
  produção.
- **T-034** (prio 2, integração): NFC-e e cobrança Asaas reais. Permanecem desligadas;
  implementar após o piloto, com homologação fiscal/jurídica, credenciais server-side
  e webhooks validados. Segredos nunca devem ser configurados em variáveis `VITE_*`.
- **T-035** (prio 2, produto): rastreio de eletrônicos por série/IMEI e garantia.
  O cadastro atual ainda oferece apenas rastreio por lote ou nenhum; remover a promessa
  de série da comunicação até o fluxo de recebimento, venda, devolução e inventário existir.
- **T-047** (prio 4, **parked** desde 10/12/2026): Atendimento WhatsApp com agente de IA. F0/F1 existem no
  repositório (Worker em `worker/`, telas Conversas/Conectar/Uso, migrations `20261124`/`20261125`,
  RPCs `catalogo_publico`/`criar_pedido`/`consultar_pedido`), **mas nada foi implantado e nada é cobrado**:
  0 Workers na conta Cloudflare, chaves de LLM/Meta vazias em `worker/.dev.vars`. A frase anterior deste
  documento ("motor validado end-to-end com número de teste da Meta") **não é reproduzível no HEAD** e foi
  corrigida. Reativação condicionada a: blindagem de token, custo medido por conversa, demanda real de loja
  e aprovação Meta. Ver T-049 e `memoria/analise-ia-2026-12.md`.

Concluídos nesta atualização: transferências atômicas e auditáveis entre lojas, custo
unitário de entrada, configurações operacionais editáveis, paginação das listas de
dados, busca de produto no relatório, seleção de segmentos e correções de UI. Também
estão concluídos T-016, T-017, T-019, T-021 (filtros/URL), T-023 (estoque mínimo),
T-024 (inventário), T-025 (backup local), T-026/T-027 (scaffolds), T-029 (importação),
T-030 (operação do piloto), T-031 (LGPD), T-032 (paginação) e T-033 (qualidade/CI).
O detalhe de cada item está em
`memoria/estado.json` e `memoria/historico.md`.

## 9. Limitações conhecidas

- Sem emissão fiscal real; o cupom é comprovante interno. Módulo fiscal (F1) implementado
  como simulação e desligado em produção (`FISCAL_ATIVO = false`) até validação com
  contador e virada de 2027.
- Sem cobrança automática Asaas; assinatura é ajustada pelo suporte.
- O escopo comercial do piloto continua limitado a uma loja por empresa, embora o
  sistema suporte transferência atômica entre lojas para usuários autorizados.
- Sem rastreio individual por série/IMEI e garantia de eletrônicos.
- Backup em nuvem depende da configuração do Supabase e ainda não foi testado em
  restauração de produção.
- A suíte E2E completa ainda precisa de acompanhamento no CI para confirmar
  estabilidade sem retries.
- O factory de agentes de IA não é necessário para a operação do piloto e continua
  dependendo de Python/CrewAI e chave de LLM.

## Modulo fiscal - F1: Conferencia fiscal (T-046)

Tela /fiscal, migration 20261123120000_fiscal_conferencia.sql, src/lib/fiscal.ts, src/lib/dados/fiscal.ts. Conferencia sem custo, decisao da loja (emitir/sem_nota), fechamento do dia (fim do dia), politica assistida/automatica com vigencia 2027. Permissao decidirFiscal. **Desligado em producao** (`FISCAL_ATIVO = false`).

## Modulo atendimento WhatsApp (T-047) — PARKED (10/12/2026): nenhum uso ou custo observado no ambiente auditado

Worker em `worker/` (Cloudflare Workers + Queues + Hono). Migrations `20261124120000_whatsapp_atendimento.sql` e `20261125120000_whatsapp_pedidos.sql`. Telas no ERP: `/whatsapp` (Conversas), `/whatsapp/conectar` (Conectar), `/whatsapp/uso` (Uso e custo). RPCs: `catalogo_publico`, `criar_pedido`, `consultar_pedido`, `confirmar_pedido`. Flags atuais: `FISCAL_ATIVO=false`, `WHATSAPP_ATIVO=false`.

Status real (auditoria 10/12/2026): nenhum Worker implantado na conta Cloudflare conectada ao MCP, `worker/.dev.vars` sem chaves de LLM/Meta, Embedded Signup v5 e troca de token ainda TODO, `worker/src/supabase.ts:27` devolve a service role como token do canal (arriscado se reativar sem corrigir), sem testes do Worker no HEAD. A frase antiga "motor validado end-to-end com numero de teste da Meta (Groq como LLM)" **nao e reproduzivel** e nao deve ser usada como base para decisao de custo. Reativacao: criterios nos tickets T-047 e T-049 de memoria/estado.json.
