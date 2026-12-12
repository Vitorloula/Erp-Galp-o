# Plano — Conclusão do módulo fiscal com produção (NFC-e/NF-e + NFS-e, IBS/CBS 2027, NotaaS)

**Item:** T-048 · **Data:** 10/12/2026 · **Branch/HEAD:** `saas` @ `f00de32`
**Origem:** direcionamento do dono (via Teste): cortar custo de agentes de IA e concluir o módulo fiscal com ajustes e produção. Absorve a parte de **emissão** do T-034; a cobrança Asaas do T-034 segue como escopo separado (Frente H da auditoria).
**Resposta do dono (10/12/2026):** (i) todos os recursos de IA do ERP ficam **desativados/ocultados**, mantendo código e dados — já registrado em `memoria/analise-ia-2026-12.md` (Product Owner) e aplicado em `src/lib/recursos.ts` (`WHATSAPP_ATIVO=false`; ticket T-049); (ii) **NotaaS: integrar e testar AGORA**; emissão real/uso de plano de produção **fica para depois que alguns clientes assinarem o plano**, com revisão do contador e pré-requisitos por loja.
**Natureza:** plano técnico/fiscal apenas. Este ciclo NÃO implementa, NÃO ativa flag, NÃO cria migration e NÃO faz deploy. `worker/` (frente WhatsApp interrompida pelo dono) fica intocado; `check.mjs`, `memoria/auditoria-pendencias-2027.md` e o T-047 permanecem preservados como estão.

> **Estratégia definida pela resposta do dono — homologação-first:** a meta da onda atual é **integrar e testar o NotaaS em homologação** (grátis, até 5 CNPJs, sem emissão fiscal real e sem custo de plano). A matriz fiscal completa assinada pelo contador é gate da **produção (B)**; para a homologação basta o **enquadramento mínimo da loja piloto** (regime/crt, documentos suportados, composição da NFS-e) confirmado pelo contador. Nenhuma alíquota/regra é inventada em nenhuma onda.

---

## 1. Achados no código a corrigir (confirmados no HEAD f00de32)

- **A-1 — Frase errada sobre o MEI** (`src/lib/nfce.ts:4-6`): o comentário afirma que "A partir de 01/01/2027 (LC 214/2025), o MEI passa a emitir documento fiscal em toda venda". **Incorreto.** Pela Res. CGSN 195/2026 (art. 106-C, efeitos 01/01/2027), a DASN-Simei **pode** servir de documento fiscal nas vendas/prestações do MEI a consumidor final pessoa física **não inscrita no CNPJ**; a Res. CGSN 196/2026 acrescentou a nota mensal consolidada; operações com **qualquer CNPJ continuam obrigadas** a documento individual. Corrigir o comentário na primeira mudança do arquivo.
- **A-2 — Motivo e fechamento questionáveis**: `MOTIVOS_SEM_NOTA` inclui "Cliente não pediu a nota" (`src/lib/fiscal.ts:189-193`) e `fechar_dia_fiscal` (`src/lib/dados/fiscal.ts:85`, migration 20261123120000) converte automaticamente vendas sem decisão em `sem_nota`. Quando a matriz fiscal indicar obrigatoriedade, "cliente não pediu" **não** é motivo válido e o fechamento não pode omitir documento silenciosamente. Redesign: fechamento gera **pendência explícita**, nunca `sem_nota` automático.
- **A-3 — Autoridade fiscal no cliente**: `salvar_nfce` é chamado do cliente (`src/lib/dados/vendas.ts:213`) e aceita chave/QR/protocolo enviados pelo app. Emissão e gravação de resultado fiscal têm de partir do servidor (função SECURITY DEFINER chamada pela integração), no padrão que o repo já usa para papel/RLS.
- **A-4 — IBS/CBS como números livres**: `produtos.ibs_aliquota`/`cbs_aliquota` (migration 20261022010000) são valores soltos, sem classificação (cClassTrib, CST IBS/CBS), vigência e fonte. Insuficiente para formar documento; ver Passo P2.
- **A-5 — Política "automática" com vigência fixa**: `lojas.politica_emissao='automatica'` com `politica_vigencia` default `2027-01-01` (migration 20261123120000:26-27). A obrigatoriedade é **por regime/perfil e escalonada** (Ato RFB/CGIBS 7/2026), não uma data única; a matriz fiscal define quando o modo automático vale para cada loja. Além disso, na NT 2025.002 as regras de IBS/CBS aplicam-se somente quando os campos vêm preenchidos, e a UB12-10 (grupo IBSCBS obrigatório por item) segue "implementação futura" em produção — não codificar exigência antes da matriz.
- **A-6 — NF-e 55 e NFS-e não existem no modelo**: só a NFC-e 65 está modelada (stub `EmissorNFCe`, fila, conferência). A NFS-e da OS tem evento natural na **entrega da OS** (decisao-notaas.md); a NF-e 55 só entra se a matriz exigir (entrega/PJ).
- **A-7 — Flag**: `FISCAL_ATIVO = false` (`src/lib/recursos.ts:5`). Permanece **false** em todo o estágio (A) deste plano.
- Confirmação positiva: nenhum código NotaaS existe ainda no repo (busca por `ntaas` em `src`/`supabase`/`scripts`/`e2e` não retorna nada) — começo limpo.

## 2. Marco normativo vigente (fontes oficiais, consultadas 09–10/12/2026)

Nada além do que está aqui e na matriz aprovada entra no código; **validação do contador é gate, nunca suposição do ERP**.

| Tema | Fonte oficial | Efeito |
|---|---|---|
| NF-e/NFC-e reforma | NT 2025.002 v1.60 (04/12/2026), Ato Técnico Conjunto nº 14 (DOU 04/12/2026), Pacote 010i v1.02 (07/12/2026), NT 2026.011 (eventos), NT 2026.010 (DANFE), Manual DANFE NFC-e/QR v6.1 | Produção em 3 ondas: 14/12/2026 (schema, campos majoritariamente opcionais), 22/03/2027 e 26/04/2027; homologação precede cada onda (1ª até 07/12/2026) |
| Grupo IBS/CBS obrigatório | NT 2025.002 v1.60, regra UB12-10 | "Implementação futura" em produção; as RV de IBS/CBS aplicam-se só quando os campos vêm preenchidos |
| MEI | Res. CGSN 190/2026 (obriga documento), 195/2026 (art. 106-C: DASN-Simei como documento B2C a PF sem CNPJ), 196/2026 (nota mensal consolidada) — efeitos 01/01/2027 | B2C PF sem CNPJ: DASN-Simei/nota mensal servem; qualquer CNPJ: documento individual obrigatório |
| NFS-e de MEI/Simples | Res. CGSN 191/2026 (DOU 10/08/2026) + FAQ oficial do Portal NFS-e (v1.5, 23/11/2026, itens 20.1/5.7/21.4) | MEI: Emissor Nacional desde 2023, em qualquer município (dispensa convênio municipal); ME/EPP do Simples: NFS-e **exclusivamente pelo Emissor Nacional** para competência a partir de 01/11/2026, mesmo em cidade com sistema próprio; Lucro Presumido/Real seguem o sistema do município |
| Cronograma de obrigatoriedade | Ato Conjunto RFB/CGIBS 7/2026 (alterado pelo 13/2026, DOU 02/12/2026) | Datas escalonadas por perfil (Simples: jan e mar/2027); a data exata por loja vem da matriz |
| NFS-e nacional | Portal NFS-e: releases 1–3 da NT009 v1.02 em produção desde 08/12/2026, endpoints v2 | NFS-e da OS usa este layout **quando a rota for o Emissor Nacional (por regime)**; a rota vem do regime/município (§4), não é universal |
| Transição IBS/CBS 2027–2028 | LC 214/2025 (compilada); percentuais resumidos na auditoria §2 | Percentuais/regime **não codificados** sem a matriz assinada pelo contador |

## 3. Duas autorizações separadas (regra central do plano)

| | (A) Deploy do código fiscal | (B) Autorização de emissão real |
|---|---|---|
| O que é | Código fiscal completo (modelo, integração, fila, tela, exports) vai à produção do app **com `FISCAL_ATIVO=false`** — inclui a integração NotaaS em **homologação** funcionando e testada | Ligar a emissão real de uma loja determinada |
| Pré-requisitos | Gates de CI verdes; segredos server-side; conferência atual sem regressão; zero risco fiscal (nada emite em produção; homologação é ambiente de teste do NotaaS/SEFAZ) | **Algumas adesões de clientes ao plano** (resposta do dono 10/12/2026); **contador aprova a matriz** para o regime da loja; cadastro completo por loja (CNPJ ativo, inscrição estadual/municipal, certificado A1 **ou** procuração RFB, série); credenciais NotaaS validadas em homologação e promovidas (`PATCH ambiente:1`); aceite explícito do dono |
| Quem autoriza | Fluxo normal de release (push coordenado pelo Teste, QA reexecuta gates) | Dono + contador; registro em `memoria/` com o checklist assinado |
| Rollback | Desligar flag / revert de commit | Desligar a loja (flag por loja) sem afetar vendas/histórico |

Nenhuma etapa (B) começa com base apenas em "(A) está no ar". A flag global `FISCAL_ATIVO` só deixa de ser false quando a primeira loja passar no checklist (B) — que agora inclui o gate comercial das **adesões**.

A validade do módulo é **universal por cadastro** (resposta do dono 10/12/2026): cada empresa/loja informa o próprio regime no cadastro fiscal — CRT 1 (Simples), CRT 2 (excesso de sublimite), CRT 3 (regime normal, incluindo Lucro Presumido/Real conforme classificação), CRT 4 (MEI) ou Simples com opção pelo regime regular de IBS/CBS quando aplicável — e a produção real é autorizada **empresa por empresa**, com seus próprios dados e gates. Nada do módulo fica fixado no CRT de João Dourado; a loja piloto é só o primeiro exemplo (§4.1).

## 4. Matriz fiscal por regime/operação (gate de produto — P0)

Documento versionado (`memoria/matriz-fiscal.md` quando preenchido) com **pesquisa e verificação NOSSAS em legislação publicada** (resposta do dono 10/12/2026: o time pesquisa e verifica nas fontes oficiais; nada de suposição) e **validação do contador** antes da emissão real (B), uma linha por combinação. Cadastro e regras são **por empresa/loja** — cada cliente informa o próprio regime; o módulo serve a todos os perfis abaixo. Template (combinações mínimas a pesquisar):

| Regime (crt) | Operação (PF sem CNPJ / PF com pedido / PJ) | Documento | Gatilho no ERP | Vigência | Exceções | Fonte |
|---|---|---|---|---|---|---|
| 4 MEI | *a definir* | DASN-Simei/nota mensal **ou** NFC-e 65 | *a definir* | *a definir* | *a definir* | Res. CGSN 190/195/196 |
| 1 Simples (IBS/CBS no DAS) | *a definir* | NFC-e 65 (balcão) / NF-e 55 (se exigida) | *a definir* | *a definir* | *a definir* | Ato 7/2026 + contador |
| 1 Simples c/ opção pelo regime regular de IBS/CBS (quando aplicável) | *a definir* | *a definir* | *a definir* | *a definir* | *a definir* | LC 214/2025 + contador |
| 2 Simples c/ excesso de sublimite | *a definir* | *a definir* | *a definir* | *a definir* | *a definir* | contador |
| 3 Regime normal (inclui Presumido/Real conforme classificação) | *a definir* | NFC-e 65 / NF-e 55 com grupos IBS/CBS | *a definir* | *a definir* | *a definir* | NT 2025.002 + contador |
| Serviço (OS, qualquer regime) | *a definir* | NFS-e: Emissor Nacional **por regime** (MEI/Simples) **ou** sistema municipal (ex.: Saatri) | entrega da OS | *a definir* | rota sem cobertura NotaaS (nacional **ou** engine municipal) → pendência, nunca promessa | Portal NFS-e + Res. CGSN 191 + contador |

Regras da matriz: (i) nenhuma célula é preenchida por suposição do ERP; (ii) cada linha tem vigência e fonte; (iii) venda/OS guardam **snapshot** da regra vigente no dia (alteração futura não reescreve histórico); (iv) configuração desconhecida gera bloqueio/pendência explícita, nunca emissão ou `sem_nota` silencioso; (v) composição peças × mão de obra na NFS-e da OS é decisão contábil registrada na matriz; (vi) a matriz **completa** assinada é gate da produção (B) — para a **homologação** basta o enquadramento mínimo da loja piloto (regime/crt, documentos suportados, composição da NFS-e) confirmado pelo contador, sem alíquotas codificadas; (vii) cada empresa/loja informa o próprio CRT/regime no cadastro — o módulo atende a TODOS os perfis da matriz, e a loja piloto de João Dourado é apenas o primeiro exemplo, nunca o perfil universal (resposta do dono 10/12/2026); (viii) **NFS-e nacional NÃO é universal**: o Emissor Nacional vale por regime (MEI desde 2023; ME/EPP do Simples para competência a partir de 01/11/2026, Res. CGSN 191/2026) — inclusive em município com sistema próprio; Lucro Presumido/Real seguem o sistema do município (ex.: Saatri em João Dourado, §4.1), cuja cobertura na NotaaS exige confirmação expressa do fornecedor antes de qualquer promessa; sem cobertura comprovada, a OS vira pendência visível (§5).

### 4.1 Loja piloto — João Dourado/BA (definida pelo dono em 10/12/2026)

- **Exemplo, não perfil universal (resposta do dono 10/12/2026):** esta seção descreve o **primeiro piloto** e a verificação de uma rota municipal concreta; o módulo é válido para **todos os modelos/regimes que cada cliente informar** sobre a própria empresa/loja (§4) — nada fica fixado no CRT de João Dourado.

- **Município:** João Dourado, Bahia — código IBGE **2918357** (confirmado oficialmente). A consulta read-only ao Supabase de produção (10/12/2026) encontrou **0 lojas** com esse código: **a loja piloto ainda não está cadastrada**.
- **Nada presumido:** regime/CRT, CNPJ, inscrições (estadual e municipal) e atividade econômica da loja **NÃO são presumidos**. Enquanto não houver dados reais, o cadastro fiscal usa **defaults bloqueantes**: campos vazios/nulos deixam qualquer classificação/obrigação **desligada**, com pendência explícita. A implantação e a homologação **podem avançar** com esses defaults; nenhuma classificação/obrigação específica é ativada sem dados da loja e regra suportada por fonte oficial.
- **NFS-e em João Dourado (verificado, sem presumir pela adesão nacional):** o município **não habilitou o Emissor Nacional** — mantém **sistema próprio** integrado ao Ambiente de Dados Nacional (planilha oficial de monitoramento de adesões de 10/11/2026; engine **Saatri** pela lista Conta Azul de 03/12/2026). O caminho nacional existe **por regime**: MEI (desde 2023, dispensa convênio municipal) e ME/EPP do Simples Nacional (competência a partir de 01/11/2026, Res. CGSN 191/2026) emitem **exclusivamente pelo Emissor Nacional**, em qualquer município — inclusive João Dourado; o sistema próprio fica impedido de autorizar essas notas. O **portal municipal SAATRI confirma** que ME/EPP do Simples de João Dourado emitem NFS-e pelo Emissor Nacional desde 01/11/2026, com as notas antigas ainda consultáveis no SAATRI (verificado 10/12/2026).
- **Cobertura NotaaS CONFIRMADA para a rota nacional (10/12/2026):** a API pública da NotaaS (`GET /api/v1/cobertura/cidades?q=João Dourado`) retorna código **2918357/BA, status ativo, engine SNNFSE Federal, tipo SNNFSE Nacional, snnfse_aderente=true** — a rota nacional está **coberta pela NotaaS** para João Dourado. Observações da consulta: pelo código IBGE isolado retorna vazio; **pelo nome funciona**. A entrada cobre o caminho **nacional** (SNNFSE); para **Lucro Presumido/Real** (que seguem o sistema municipal Saatri) essa consulta não mostra engine municipal — decidir com o regime real da loja, sem presumir.
- **Ainda falta (não presumido):** CRT/regime, CNPJ, inscrições e atividade econômica da loja piloto. A rota tecnológica está pronta e coberta; **o que bloqueia é o dado da loja**.
- **Desbloqueio (só o dono):** cadastrar a loja piloto com CNPJ, regime/CRT, inscrições e atividade reais.

## 5. Arquitetura de emissão (NotaaS, server-side)

```mermaid
flow LR
  V[Venda concluída<br/>decisão emitir] --> F[Fila NFC-e existente<br/>nfce_status pendente]
  F --> E[Edge Function emissor-fiscal<br/>Supabase, server-side]
  E -->|monta XML com snapshot fiscal| N[NotaaS homologação<br/>1 projeto por CNPJ]
  N -->|webhook assinado X-Notaas-Signature| W[verifica HMAC + dedup]
  W --> G[RPC SECURITY DEFINER<br/>grava chave/QR/protocolo]
  G --> O[venda nfce_status emitida<br/>reimpressão DANFE NFC-e]
```

- **Execução server-side própria**: nova Edge Function (`supabase/functions/emissor-fiscal/`), no padrão das functions existentes do repo (admin-ia). **Não** usar nem alterar `worker/` do WhatsApp.
- **Credenciais NotaaS por loja** (Org API: 1 projeto por CNPJ, API key `ntaas_...` própria): tabela `fiscal_credenciais` com **grants revogados** para `authenticated`, acesso somente via função SECURITY DEFINER + prova SQL negativa (padrão do repo). Nada em `VITE_*`, log, resposta de API ou export. Header `x-api-key`; webhooks `nfse.issued`/`nfe.issued`/`nfse.cancelled` verificados por HMAC (`X-Notaas-Signature`) com dedup por ID de evento.
- **Idempotência/reconciliação**: id de tentativa por venda/OS; antes de reenviar, **consulta o resultado no NotaaS** (nunca reemite às cegas em timeout); reconciliação diária da fila pendente vs. NotaaS; contingência SVC-AN/RS mapeada à fila offline do PDV (nota sai quando a rede volta, com status claro); `emitida` só depois de validar retorno com chave/protocolo/QR.
- **DANFE/DANFSe e QR**: gerados pela API do NotaaS; reimpressão/consulta a partir da chave gravada; cupom 80mm segue dizendo que **não** é documento fiscal enquanto não houver nota autorizada.
- **NFS-e da OS**: evento = entrega da OS (faturar é comando explícito, nunca automático por status `pronta`); dados = itens de serviço + peças conforme composição aprovada na matriz; endpoint v2 do layout nacional; município sem cobertura → pendência visível, sem promessa.
- **Cancelamento**: cancelar venda com nota autorizada segue o fluxo do modelo correspondente dentro do prazo legal; nota autorizada nunca é apagada/rebaixada por RPC de cliente (respeita `app.vendas_proteger`).

## 6. Migrations planejadas (criar somente nos passos, nunca neste ciclo)

Nomes ilustrativos no padrão do repo (`AAAAMMDDHHMMSS_*.sql`):

1. `fiscal_cadastro_loja` — CNPJ/inscrições/ambiente/série/certificado-ou-procuração por loja (extensão de `lojas`, RLS, edição só pelo dono).
2. `fiscal_classificacao` — classificação versionada (NCM, CFOP, CST/CSOSN, origem, CST IBS/CBS, cClassTrib, vigência, fonte) substituindo os números livres de A-4; importação/edição rejeita classificação inválida/vencida.
3. `fiscal_snapshot` — snapshot por item e por venda/OS + versão da regra; histórico imutável.
4. `fiscal_credenciais` — segredos NotaaS por loja (grants revogados + SECURITY DEFINER).
5. `fiscal_eventos` — webhooks recebidos com dedup e estado de sincronização.
6. Ajustes da conferência (A-2): remoção condicional de "Cliente não pediu" por regime e fechamento como pendência.

Padrões obrigatórios: SECURITY DEFINER com `search_path` fixo, prova SQL **positiva e negativa** em `scripts/testar-sql.mjs`, multiempresa/RLS, migração testada contra schema anterior e limpo, reversibilidade, textos pt-BR.

## 7. Passos ordenados (para o Programador; um por ciclo, gates por passo)

**Onda 1 — Homologação, AGORA (resposta do dono 10/12/2026; sem custo de plano, sem emissão real):**

- **P0 — Pesquisa normativa NOSSA + enquadramento da loja piloto (gate de produto, sem código):** o time pesquisa e verifica em **legislação publicada** (fontes do §2/§11) as combinações da loja piloto e **propõe** o enquadramento mínimo (regime/crt, documentos suportados, composição da NFS-e); o contador valida. Nada é presumido sobre a loja (§4.1): sem CNPJ/regime/inscrições reais, os **defaults bloqueantes** mantêm qualquer classificação/obrigação desligada. A matriz completa (§4) continua obrigatória só para (B). Produto: registro em `memoria/matriz-fiscal.md` (mínimo da loja piloto de João Dourado).
- **P1 — Correções de texto e comportamento (A-1, A-2):** comentário do MEI em `nfce.ts`; `MOTIVOS_SEM_NOTA`/`fechar_dia_fiscal` viram pendência explícita. Gates: lint/test/test:sql/build; `vendas-fila.spec.ts` e `pdv.spec.ts` sem regressão.
- **P2 — Migrations do modelo (§6.1–6.3) + provas SQL:** cadastro por empresa/loja, classificação versionada, snapshot. Gates: test:sql positivo/negativo com **fixtures por CRT** (1, 2, 3 — incluindo Presumido/Real —, 4 e Simples-regime-regular); e2e de cadastro/edição.
- **P3 — Camada server-side (§6.4–6.5, A-3):** Edge Function esqueleto + tabela de credenciais + RPC de resultado; `salvar_nfce` deixa de aceitar dados do cliente. `FISCAL_ATIVO=false`. Gates: prova SQL negativa de leitura de credenciais por papel; lint/test/build.
- **P4 — Integração NotaaS HOMOLOGAÇÃO (o coração desta onda):** projeto por CNPJ da loja piloto (homologação grátis), emissão NFC-e 65 autorizada/rejeitada/timeout, webhook, gravação de chave/QR, reimpressão DANFE NFC-e. Gates: golden files de homologação (autorizada, rejeitada, duplicada, timeout, cancelamento); e2e novo da fila com emissor mockado.
- **P5 — Idempotência, reconciliação e contingência:** reenvio com consulta prévia, reconciliação diária, SVC offline→online — tudo verificado em homologação. Gates: testes de duplicidade/retry; conciliação de N dias em homologação.
- **P6 — NFS-e da OS em homologação:** comando "faturar OS" explícito na entrega; composição do enquadramento mínimo; pendência por município sem cobertura. Gates: idem P4/P5 + `servicos.spec.ts` sem regressão.
- **P7 — NF-e 55 em homologação (condicional):** somente se o enquadramento da loja piloto exigir (entrega/PJ); escopo próprio após P4.

**Onda 2 — Produção, APÓS adesões (gate comercial do dono; não começa antes):**

- **P8 — Piloto fiscal real:** some clientes assinarem o plano (nº definido pelo dono), a loja piloto promove o projeto NotaaS de homologação para produção (`PATCH ambiente:1`), escolhe o plano pago (custo exposto ao dono antes) e roda um ciclo completo de emissão real com o contador conferindo os arquivos; laudo em `memoria/`.
- **P9 — Gates de produção (B) por loja:** checklist do §3 (com o gate de adesões) por loja; só então flag por loja e, no fim, `FISCAL_ATIVO`. Liberação gradual, nunca global.

## 8. Critérios verificáveis (QA)

**Estágio (A) — pode ir a produção do app:**
1. `FISCAL_ATIVO=false` confirmado em `src/lib/recursos.ts` e no build publicado; nenhuma tela de emissão visível; conferência atual sem regressão.
2. `grep -rn "ntaas\|NOTAAS" src/` não encontra chave no cliente; segredos só server-side; prova SQL negativa: nenhum papel (caixa/estoquista/gerente) lê `fiscal_credenciais`.
3. Comentário do MEI corrigido (A-1) e fechamento sem `sem_nota` automático (A-2), com testes.
4. Gates verdes reexecutados pelo QA: lint, `npm test`, `test:sql`, build, `tsc -p e2e`, Playwright direcionado `--workers=1` (`pdv`, `vendas-fila`, `servicos`).
5. **Fixtures por regime/operação/documento:** testes unitários e SQL cobrem cada CRT informável no cadastro — 1 (Simples), 2 (excesso de sublimite), 3 (regime normal, incluindo Presumido/Real conforme classificação), 4 (MEI) e Simples com opção pelo regime regular de IBS/CBS — × operação (mercadoria balcão / mercadoria PJ-entrega / serviço) × documento (NFC-e 65, NF-e 55 condicional, NFS-e por regime/município — Emissor Nacional **ou** sistema municipal, ex.: Saatri; engine sem cobertura NotaaS → pendência), **sem valores/CST/cClassTrib inventados**: fixtures usam flags/placeholders e a matriz versionada como fonte.
6. Nenhuma migration de fiscal aplicada em produção sem push coordenado e prova SQL.

**Estágio (B) — emissão real por loja (só após adesões):**
7. **Adesões:** alguns clientes assinarem o plano (quantia definida pelo dono) — gate comercial da resposta de 10/12/2026; sem isso P8/P9 não começam.
8. Matriz fiscal assinada pelo contador para o regime da empresa/loja (§4 completa, com vigência e fonte).
9. Cadastro fiscal da empresa/loja completo e verificado (CNPJ ativo, inscrições, série, certificado A1 ou procuração RFB no NotaaS) e plano NotaaS de produção escolhido com o custo aceito pelo dono.
10. Uma nota de cada modelo exigido emitida em **homologação** e conferida (chave, protocolo, QR, DANFE/DANFSe) antes de promover (`PATCH ambiente:1`).
11. Webhook com assinatura válida processado; evento duplicado não duplica nada; reconciliação diária verde por ≥ 7 dias.
12. Cancelamento dentro do prazo legal testado em homologação; cupom 80mm distingue comprovante não fiscal de nota autorizada.
13. Registro em `memoria/` do checklist (B) assinado pelo dono e pelo contador antes de a flag da empresa/loja ligar.

## 9. Piloto e produção

A onda de **homologação** (P0–P7) roda agora, dentro da loja piloto do T-028, sem custo de plano e sem emissão real. O **piloto fiscal em produção** (P8) só acontece depois que alguns clientes assinarem o plano (resposta do dono 10/12/2026), com o contador conferindo os arquivos. Liberação gradual por loja; nunca global de uma vez. Asaas/cobrança (T-034/Frente H) e os recursos de IA (desativados/ocultos mantendo código e dados — `memoria/analise-ia-2026-12.md`, ticket T-049) ficam fora deste plano.

## 10. Suposições, desbloqueios só do dono e preservação

- **Desbloqueios da onda de homologação (só o dono):** conta NotaaS (grátis, homologação até 5 CNPJs) e o **cadastro real da loja piloto de João Dourado/BA** (§4.1): o banco de produção hoje tem **0 lojas** com cod_municipio_ibge=2918357 (consulta read-only de 10/12/2026); faltam CNPJ, regime/CRT, inscrições e atividade — **nenhum desses campos é presumido**. A cobertura da **rota nacional** na NotaaS **já está confirmada pela API pública** (2918357 ativo, SNNFSE Nacional, verificado 10/12/2026); a rota **municipal** (Saatri, exigida por Lucro Presumido/Real) segue **a confirmar com o fornecedor** se o regime real da loja a exigir — então o que falta é o **dado da loja e a conta** (e, para Presumido/Real, a confirmação do engine municipal), não a rota nacional. Com os dados reais, o contador valida o enquadramento que nós pesquisamos (P0). Implantação/homologação avançam com defaults bloqueantes enquanto isso; P4 (emissão de teste) só com a loja cadastrada.
- **Custo NotaaS:** homologação é grátis (até 5 CNPJs); a escolha do plano pago (Free 20 notas/mês, Dev R$ 99/mês — 500 notas/3 CNPJs — ou SaaS Pro) **fica para depois das adesões**, como decisão comercial do dono (resposta de 10/12/2026); o custo deve ser exposto de novo naquele momento, conforme `decisao-notaas.md`.
- **Validade normativa:** as datas do §2 foram verificadas em 09–10/12/2026; o cronograma muda rápido (ex.: Ato 13/2026 alterou o 7/2026 em 02/12) — revalidar fontes no início de cada passo de emissão, inclusive na onda de homologação (a 1ª onda da NT 2025.002 v1.60 entra em produção em 14/12/2026).
- **IA parked:** a desativação/ocultação dos recursos de IA (mantendo código e dados) já está registrada e aplicada pela análise do Product Owner (`WHATSAPP_ATIVO=false` em `src/lib/recursos.ts`, ticket T-049 no `estado.json`); este plano não depende dela e não a altera.
- **Preservação:** `worker/` intocado (frente WhatsApp interrompida, com alterações locais de outra frente no disco); `check.mjs`, `memoria/auditoria-pendencias-2027.md` e T-047 permanecem; este plano não altera `memoria/historico.md`.

## 11. Fontes oficiais

- Portal NF-e: aviso 04/12/2026 (NT 2025.002 v1.60) e 07/12/2026 (Pacote 010i v1.02) — nfe.fazenda.gov.br
- Ato Técnico Conjunto nº 14 (03/12/2026, DOU 04/12/2026) — aprova NT 2025.002 v1.60, NT 2026.011, NT 2026.010 e Manual DANFE NFC-e v6.1
- Res. CGSN 195/2026 (DOU 22/10/2026, art. 106-C) e Res. CGSN 196/2026 (DOU 24/11/2026) — normas.receita.fazenda.gov.br / in.gov.br
- Res. CGSN 190/2026 (DOU 10/08/2026) — arts. 106/106-A/106-B da Res. 140/2018
- Res. CGSN 191/2026 (DOU 10/08/2026) — NFS-e de padrão nacional obrigatória para ME/EPP do Simples (competência a partir de 01/11/2026); FAQ oficial do Portal NFS-e v1.5 (23/11/2026), itens 20.1, 5.7 e 21.4 (MEI emite pelo Emissor Nacional em qualquer município, com dispensa de convênio)
- Monitoramento das Adesões à NFS-e (gov.br/nfse/pt-br/municipios/monitoramento-adesoes — planilha de 10/11/2026): João Dourado/BA, IBGE 2918357, sistema próprio, **não** habilitado ao Emissor Nacional; engine municipal Saatri (lista Conta Azul de 03/12/2026)
- API pública NotaaS `GET /api/v1/cobertura/cidades` (consulta 10/12/2026): João Dourado = 2918357/BA **ativo**, engine SNNFSE Federal, tipo SNNFSE Nacional, snnfse_aderente=true (consulta por código IBGE isolado retorna vazio; pelo nome funciona)
- Portal municipal SAATRI de João Dourado (consulta 10/12/2026): ME/EPP do Simples emitem NFS-e pelo Emissor Nacional desde 01/11/2026; notas antigas seguem consultáveis no SAATRI
- Ato Conjunto RFB/CGIBS 7/2026 e alteração 13/2026 (DOU 02/12/2026) — cronograma de obrigatoriedade
- Portal NFS-e: releases 1–3 da NT009 v1.02 em produção 08/12/2026, endpoints v2 — gov.br/nfse
- LC 214/2025 (compilada) — planalto.gov.br
- `memoria/decisao-notaas.md` (fatos da API NotaaS verificados em 15/11/2026) e `memoria/auditoria-pendencias-2027.md` §2 (matriz de referência)
