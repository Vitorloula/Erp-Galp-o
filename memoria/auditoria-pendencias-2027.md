# Auditoria de pendencias e plano paralelo - ERP Galpao

**Data da auditoria:** 10/12/2026  
**Branch auditada:** `saas`, commit `f00de32`  
**Escopo:** repositorio local, backlog/documentacao, modulos fiscal e de IA, migrations e testes existentes. Pesquisa normativa consultada em fontes oficiais ate esta data.

## 1. Resumo executivo

O ERP tem um bom esqueleto operacional, mas ainda nao esta pronto para emissao fiscal real nem para operar agentes de IA em producao sem concluir seguranca, integracao e homologacao.

Pendencias confirmadas no codigo e/ou backlog:

- **Fiscal:** `src/lib/nfce.ts` e `src/lib/cobranca.ts` sao stubs; `FISCAL_ATIVO=false`. A tela fiscal existente e de conferencia, nao emite documento. A classificacao atual nao representa integralmente os novos codigos e regimes de 2027.
- **WhatsApp IA:** ha Worker e telas no repositorio, mas o Embedded Signup/token exchange esta TODO, o token do canal e um placeholder perigoso, a ferramenta `politica_loja` e placeholder e nao ha testes do Worker. A listagem Cloudflare nao encontrou Workers implantados.
- **IA Super Admin:** a Edge Function local `supabase/functions/admin-ia/index.ts` devolve texto fixo mesmo quando encontra chave. A listagem Supabase nao encontrou Edge Functions implantadas. F5 nao deve ser descrita como agente funcional.
- **Operacao:** T-028, piloto real e ensaio de restauracao do banco, continua aberto. A consulta ao historico remoto de migrations do Supabase deu timeout; o estado real de aplicacao das migrations recentes nao foi confirmado.
- **Outras tarefas:** T-035 (rastreio de unidade/IMEI), T-037 (Ajuda/SAC, faltam contatos reais) e T-040 (Resend, falta dominio proprio) continuam abertas. O codigo de servicos guarda IMEI como texto da OS, mas isso nao e rastreio de estoque por unidade.
- **Seguranca de dados:** o T-041 esconde lucro no frontend, mas o registro do projeto diz que falta impedir leitura direta de `vendas_itens.custo_unitario` por SQL.
- **Backlog/documentacao:** T-047 (WhatsApp) aparece na documentacao, mas nao esta registrado no `memoria/estado.json`; alguns documentos ainda chamam o Worker de esqueleto/desligado, enquanto `WHATSAPP_ATIVO=true` no codigo. Reconciliar a fonte de verdade.

## 2. Regras de implementacao para o fiscal 2027

Estas notas servem para orientar o produto, nao substituem a decisao do contador da loja nem um parecer fiscal. Nenhuma aliquota, excecao ou data deve ser codificada sem uma regra aprovada e versionada.

- **A partir de 2027**, a transicao muda a incidencia e a composicao dos tributos. A LC 214/2025 estabelece CBS e IBS; PIS/Cofins deixam de ser cobrados conforme as regras de transicao. Em 2027-2028, o IBS geral da transicao e 0,05% estadual + 0,05% municipal, e a CBS e a aliquota de referencia reduzida em 0,1 ponto percentual. Isso nao equivale a uma aliquota universal simples para toda loja ou produto.
- **Simples Nacional:** IBS/CBS podem permanecer dentro do Simples ou, havendo opcao valida pelo regime regular, ser apurados fora. O `crt` sozinho nao representa essa escolha nem sua vigencia por periodo.
- **MEI:** a Res. CGSN 195/2026 permite usar a DASN-Simei como documento fiscal eletronico para venda/prestacao a consumidor final pessoa fisica nao inscrita no CNPJ. Nao assumir que cada venda B2C de MEI precisa gerar uma NFC-e individual. As operacoes com pessoa juridica, o modelo de documento e as excecoes devem seguir a regra aplicavel e validacao contabil.
- **Obrigacao e leiaute variam por modelo, regime e operacao.** O cronograma RFB/CGIBS foi alterado pelo Ato 7/2026; para optantes do Simples ha datas escalonadas em janeiro e marco de 2027. NFS-e tem categorias e datas proprias. A obrigacao de emitir um documento fiscal comercial e a obrigacao de preencher os novos grupos IBS/CBS nao devem ser tratadas como a mesma regra.
- **Prazos tecnicos mudam rapidamente.** Em 04/12/2026 a NF-e/NFC-e publicou NT 2025.002 v1.60, com implantacoes em 14/12/2026, 22/03/2027 e 26/04/2027. NT 2026.005 v1.01 e outras notas tambem foram atualizadas. NFS-e implantou releases 1-3 da NT009 v1.02 em producao em 08/12/2026, com endpoints v2; endpoints anteriores continuam em transicao.
- **Correcao fiscal imediata no codigo:** `src/lib/nfce.ts` afirma que MEI deve emitir documento em toda venda desde 01/01/2027. Essa frase precisa ser corrigida para refletir a Res. CGSN 195/2026. `MOTIVOS_SEM_NOTA` inclui "Cliente nao pediu a nota" e `fechar_dia_fiscal` transforma automaticamente vendas sem decisao em `sem_nota`; nao habilitar esse comportamento para producao sem validar sua legalidade por regime e documento.
- **Modelo fiscal alvo:** mercadorias no varejo podem exigir NFC-e modelo 65 ou NF-e modelo 55, conforme operacao e regra local; servicos da OS podem exigir NFS-e. Pecas e mao de obra precisam de regra contabil aprovada, nao de uma suposicao do ERP.

## 3. Frentes de trabalho paralelas

Cada pacote tem escopo separado. Podem ser distribuidos para pesquisa, desenho, QA e operacao simultaneamente. A implementacao deve aguardar os gates e decisoes indicados; ha somente um Programador ERP, portanto evitar duas frentes de codigo alterando ao mesmo tempo `ProdutoForm`, `Fiscal.tsx`, `src/lib/tipos.ts` ou migrations compartilhadas.

### Frente A - Matriz fiscal 2027 e rebase da especificacao

**Prioridade:** P0, bloqueia habilitar emissao.  
**Lider sugerido:** Arquiteto ERP + Product Owner ERP; contador do dono valida os enquadramentos.  
**Pode rodar em paralelo com:** auditoria do Worker, piloto/restauracao e desenho UX.

**Escopo**

- Definir matriz suportada para MEI/SIMEI, Simples (IBS/CBS dentro do DAS), Simples com opcao pelo regime regular, Simples com excesso de sublimite e regime normal.
- Para cada matriz, indicar quais modelos o ERP suporta (NFC-e 65, NF-e 55, NFS-e), consumidor PF/PJ, emissao individual/consolidada quando permitido, gatilho e datas.
- Mapear produto/servico para NCM, CFOP, CST/CSOSN, origem, CST IBS/CBS, cClassTrib, cIndOp e, para servicos, item de servico/NBS. Confirmar quais campos ficam sob orientacao do contador e quais podem ser sugeridos pelo fornecedor.
- Versionar regras por vigencia e origem normativa; nao sobrescrever a configuracao historica de uma venda.
- Corrigir a afirmacao de obrigatoriedade universal do MEI e revisar a politica `automatica`/`assistida` e o fechamento fiscal.

**Criterios de aceite**

- Documento aprovado pelo Product Owner e contador, com fontes oficiais, modelo fiscal, perfil/regime, evento, data de vigencia e regra de excecao.
- Nenhuma aliquota de referencia, CST ou cClassTrib e aplicada automaticamente sem enquadramento aprovado.
- Vendas historicas preservam a regra vigente na data da operacao.
- `cliente nao pediu` nao e motivo valido para omitir documento quando a matriz indicar obrigatoriedade.
- Configuracao desconhecida leva a bloqueio/pendencia explicita, nunca a emissao ou classificacao silenciosa.

**Testes**

- Casos unitarios de transicao de datas, perfis, regime e documentos.
- Testes SQL positivos/negativos por papel, loja, regime e dia.
- Casos de venda sem decisao, fechamento do dia, cancelamento e reprocessamento; provar que nao se cria uma declaracao fiscal falsa.
- QA confere cada regra contra a versao publicada das normas e o aceite contabil.

### Frente B - Seguranca e readiness do Worker WhatsApp

**Prioridade:** P0 antes de qualquer deploy ou conexao real.  
**Lider sugerido:** Seguranca ERP + DevOps ERP.  
**Pode rodar em paralelo com:** Frente A, piloto e desenho da tela de pedidos.

**Achados no codigo**

- `worker/src/supabase.ts` retorna `SUPABASE_SERVICE_ROLE_KEY` como token do canal, e `worker/src/meta/client.ts` envia esse valor como Bearer para a Meta. Sao credenciais de servicos diferentes; remover o placeholder antes de implantar.
- O TODO de Embedded Signup em `src/pages/WhatsappConectar.tsx` ainda nao troca o codigo por business token nem cria o canal no servidor.
- `worker/src/agent/tools.ts` implementa `politica_loja` com texto placeholder.
- Nao foram localizados testes `worker/**/*.test.ts`.

**Escopo**

- Criar armazenamento server-side apropriado para tokens Meta por canal, com troca/renovacao/revogacao; manter service role somente para chamadas ao Supabase.
- Auditar eventual uso/saida de token em qualquer ambiente; se algum segredo real tiver sido enviado a terceiro, planejar rotacao com o responsavel.
- Implementar idempotencia por ID do evento Meta e transacao de consumo da fila; separar aceitar, processar, responder e gravar estado.
- Respeitar `bot`, `humano` e `encerrada`; processar echoes para pausa e retomada segura, com controles de concorrencia por conversa.
- Completar validacao de payload, limites, eventos nao textuais, rate/custo por canal, logs redigidos e rotacao de chaves.

**Criterios de aceite**

- Nenhum caminho envia service-role para a Meta nem aceita token de cliente como autoridade.
- Um evento repetido nao duplica mensagem, pedido, acao nem cobranca de LLM.
- Conversa em modo humano nao chama LLM nem tool; o atendente consegue devolver o controle ao bot.
- Falha de Meta/LLM e retry nao perde conversa, nao envia duplicata e fica visivel para reprocessamento.
- Secrets sao distintos para teste/homologacao/producao, nao aparecem em `VITE_*`, log, resposta API ou repositorio.

**Testes**

- Worker: `npm run typecheck` e `npm test` com testes novos; fetches da Meta, LLM e Supabase simulados.
- Casos de assinatura valida/invalida, reenvio do mesmo webhook, evento sem texto, timeout, retry, conversa humana, token expirado e limites.
- SQL: deduplicacao, isolamento de empresa, permissoes e transicoes de pedido.
- Playwright: conectar, desconectar, pausar, retomar, erro de token e pedido pendente; workers=1.

### Frente C - Modelo de dados e nucleo fiscal

**Prioridade:** P1, apos Frente A.  
**Lider sugerido:** Arquiteto ERP; Programador ERP implementa; Seguranca ERP revisa migrations.

**Escopo**

- Substituir o modelo atual de `ibs_aliquota`/`cbs_aliquota` como numeros livres por classificacao fiscal suficiente para formar documentos segundo a matriz aprovada, incluindo codigos IBS/CBS e vigencia.
- Separar cadastro fiscal do CNPJ/estabelecimento, regime e opcao de apuracao, ambiente, serie, certificado, municipio e parametros do emissor.
- Guardar snapshot fiscal por item e por venda/OS, alem de versao de regra/tabela. Alteracao futura no cadastro nao reescreve nota passada.
- Preparar migration reversivel/compativel e garantir multiempresa, multilojas e RLS.

**Criterios de aceite**

- Importacao/edicao nao aceita classificacao invalida ou vencida sem alerta.
- Cada documento guarda o snapshot usado e o resultado do calculo/emissor.
- Loja sem CNPJ/regime/certificado/serie ou classificacao necessaria nao pode entrar em producao.
- Segredos e certificados nao ficam em tabelas legiveis ao cliente, no frontend ou em exportacoes.

**Testes**

- PGlite `test:sql`: inserts/updates validos e invalidos, isolamento por empresa/loja, usuario sem papel, vigencia de classificacao e historico imutavel.
- Unitarios: arredondamento por linha e total, desconto, quantidade fracionaria, imposto zero/reduzido e arredondamento residual.
- Teste de migration sobre schema anterior e schema limpo.

### Frente D - Emissao real de NFC-e/NF-e para mercadorias

**Prioridade:** P1, apos A-C e T-028 piloto controlado.  
**Lider sugerido:** Programador ERP + DevOps ERP; QA ERP aprova.  
**Fornecedor escolhido pelo dono:** NotaaS, conforme `memoria/decisao-notaas.md`; validar documentacao, endpoints, limites/precos, homologacao e cobertura atuais antes de codificar.

**Escopo**

- Criar adaptador server-side NotaaS para NFC-e 65 e, somente se aprovado no escopo, NF-e 55. Credencial por CNPJ/loja, ambientes distintos e endpoint/projeto isolado.
- Mover chave, QR, autorizacao, consulta, cancelamento e resultado para o servidor; hoje `salvar_nfce` aceita os dados fiscais enviados pelo cliente.
- Implementar idempotencia por venda, controle de serie/numero, fila duravel para PDV offline, backoff com limites, consulta de resultado antes de retry ambiguo, rejeicao, contingencia permitida, cancelamento dentro das regras e reconciliacao.
- Reimprimir/consultar DANFE/DANFE NFC-e e QR, com aviso claro de comprovante nao fiscal quando ainda nao emitido.
- Habilitar por loja somente apos homologacao, credenciais, certificado e aceite do contador. A flag global permanece off ate gate.

**Criterios de aceite**

- Uma venda conclui uma unica emissao, inclusive com timeout, repeticao do webhook ou reconexao do PDV.
- O status `emitida` so e gravado depois de validar retorno, chave/protocolo e QR conforme contrato do fornecedor.
- Erros nao alteram total, estoque, venda nem cancelamento; a fila permite diagnostico e reprocessamento seguro.
- Cancelamento de venda com nota segue fluxo fiscal correspondente; nota autorizada nao e apagada/rebaixada por RPC de cliente.
- Nao se marca nota como emitida em modo offline; contingencia respeita o modelo e UF suportados.

**Testes**

- Sandbox NotaaS, fixtures de autorizada, rejeitada, duplicada, timeout, indisponibilidade, cancelamento e contingencia.
- Test:SQL prova que `anon`/caixa nao grava chave/QR; a origem autorizada e o servidor.
- Teste end-to-end: venda online, venda offline/reconexao, CPF opcional, reimpressao e cancelamento.
- QA valida os arquivos fiscais de exemplo em homologacao antes de qualquer producao.

### Frente E - NFS-e para Ordem de Servico

**Prioridade:** P1/P2, separada da NFC-e; depende da classificacao contabil da OS.  
**Lider sugerido:** Product Owner + contador definem composicao; Programador e Designer implementam.

**Escopo**

- Definir quais lojas/municipios usam NFS-e nacional e qual codigo de servico/NBS/classificacao representa conserto, mao de obra e pecas. Confirmar quando a peca exige documento de mercadoria separado.
- Integrar o adaptador NotaaS para NFS-e, incluindo a versao nacional do layout vigente, novos endpoints v2 da Sefin/ADN e convivio temporario com endpoints anteriores quando o provedor exigir.
- Ligar emissao a um comando explicito de faturar/entregar a OS, sem emitir automaticamente por mero status `pronta`.
- Guardar autorizacao, consulta, DANFSe, cancelamento/substituicao/ajuste, serie/DPS e estado de sincronizacao.

**Criterios de aceite**

- NFS-e identifica prestador, tomador, municipio, item de servico e IBS/CBS conforme regime, versao de layout e data aprovados.
- Reemissao e cancelamento sao idempotentes e auditados.
- Uma OS nao gera nota de servico se faltarem dados obrigatorios ou a cobertura municipal nao estiver confirmada.
- Pecas e mao de obra nao sao somadas numa categoria fiscal sem decisao contabil registrada.

**Testes**

- Homologacao para autorizacao, rejeicao, duplicidade, cancelamento, consulta e novas versoes de layout.
- Casos sem CPF/CNPJ, municipio nao suportado, desconto, pagamento parcial, pecas + mao de obra e OS cancelada.
- E2E da OS ate emissao, recibo/DANFSe e reconciliacao.

### Frente F - Agente IA de atendimento WhatsApp

**Prioridade:** P1 antes de oferecer o produto a lojas reais.  
**Lider sugerido:** Programador ERP para Worker; Designer para Conversas/Pedidos; Seguranca ERP revisa.

**Escopo adicional ao hardening da Frente B**

- Concluir Embedded Signup, troca de token, verificacao Meta/Tech Provider e conexao real; manter modo de teste isolado.
- Fazer a ferramenta de politica responder os dados reais configurados; implementar status de envio/entrega/leitura e templates aprovados quando fora da janela permitida.
- Criar operacao de pedidos para a loja: aceitar, recusar, separar, retirar/entregar, cancelar, avisar cliente e resolver pedido duplicado. Hoje a tela de Pedidos operacional e declarada pendente.
- Definir reserva ou nao-reserva de estoque e expiracao de pedido com decisao do Product Owner; o pedido atual nao deve prometer disponibilidade como venda concluida.
- Criar conjunto dourado de pelo menos 40 conversas, medicao de custo e limite diario por loja, fallback para humano e avaliacao de respostas.

**Criterios de aceite**

- Bot nao inventa preco/estoque/politica; devolve ferramenta ou handoff quando nao sabe.
- Criacao de pedido exige confirmacao explicita do cliente e confirmacao operacional da loja; nada e pago/faturado ou baixado sem o fluxo aprovado.
- Conteudo de mensagem nao altera as regras do agente nem autoriza acesso a outra empresa.
- Loja consegue desligar bot e identificar rapidamente conversas paradas, falhas e custo.
- Testes de avaliacao atingem limiares definidos com Product Owner; falhas fiscais/financeiras sempre vao para atendente, nunca para decisao autonoma.

**Testes**

- Golden set de 40+ casos em pt-BR, incluindo prompt injection, pedido ambiguo, preco desatualizado, produto sem estoque, cliente pedindo humano, duplicidade e texto ofensivo.
- Testes de carga/custo com limite, status Meta, janela de atendimento, templates, retries e webhooks repetidos.
- E2E da conexao real em ambiente Meta de teste e ciclo completo de pedido; nenhum teste usa dados reais de clientes.

### Frente G - Agente IA de incidentes do Super Admin (F5)

**Prioridade:** P1/P2; leitura/diagnostico primeiro, nunca corrigir dados automaticamente na primeira versao.  
**Lider sugerido:** Arquiteto ERP + Seguranca ERP; Programador ERP e QA ERP.

**Estado constatado**

- `supabase/functions/admin-ia/index.ts` retorna resposta fixa, tambem quando encontra `OPENAI_API_KEY`/`LLM_API_KEY`.
- A migration e as telas criam o historico e o pacote sanitizado, mas o motor de IA real nao esta no codigo funcional.
- A lista de Edge Functions implantadas no Supabase veio vazia. A consulta de migrations remotas expirou; isso deixa o estado remoto de schema sem confirmacao.

**Escopo**

- Implementar inferencia server-side com provedor/modelo aprovado, timeout, limite, custo, redacao de CPF/e-mail/IMEI/segredos e resposta estruturada com evidencias do log.
- Revalidar autorizacao de super admin no servidor; validar tamanho/formato do pacote e limitar dados enviados ao fornecedor.
- A IA pode resumir, classificar gravidade e sugerir diagnostico/proximos passos. Nenhuma escrita em tenant, assinatura, usuario, dados financeiros ou codigo na v1.
- Qualquer futura acao mutavel requer allowlist, aprovacao explicita do dono, previas, reversao e log de auditoria separado.

**Criterios de aceite**

- Sem chave ou erro do provedor, mostra indisponibilidade honesta, nao uma analise ficticia.
- Somente super admin autorizado executa; usuario comum e caixa recebem negacao comprovada no backend.
- Resultado identifica como sugestao da IA, inclui fontes/ocorrencias do pacote e nunca inventa causa como fato.
- Limite diario configurado e testado; pacote e resposta persistem sem PII desnecessaria.

**Testes**

- Testes de autorizacao, payload malformado, prompt injection no texto do log, redacao, quota, timeout, resposta invalida e provedor fora.
- Test:SQL para isolamento e trilha de auditoria; teste de Edge Function local/homologacao.
- E2E Super Admin: analisar, falha sem chave, persistir, revisar e copiar sugestao; provar que nenhuma acao operacional foi executada.

### Frente H - Cobranca de assinatura Asaas

**Prioridade:** P2, independente da emissao de nota.  
**Lider sugerido:** Arquiteto ERP + DevOps ERP + Programador; Seguranca e QA validam.

**Escopo**

- Manter o stub `src/lib/cobranca.ts` fora do cliente e implementar API Asaas server-side, com cliente, assinatura, vencimento, Pix/boleto/cartao conforme decisao comercial.
- Webhook validado, revalidacao do pagamento na API, deduplicacao por evento/pagamento, retries assincronos, conciliacao, falha/estorno e desligamento seguro.
- Decidir planos, precos, ciclo, cobranca por loja/CNPJ e comportamento de inadimplencia. Nao guardar dados de cartao.

**Criterios de aceite**

- Pagamento confirmado apenas por evento autenticado e reconsultado no Asaas.
- Eventos duplicados nao prorrogam assinatura duas vezes; falha nao bloqueia acesso indevidamente; transicao trial/pago/atraso/suspenso e auditavel.
- Nenhum segredo ou dado sensivel no frontend, log ou tabela sem necessidade.

**Testes**

- Sandbox do Asaas: sucesso, atraso, pagamento duplicado, estorno, cancelamento, webhook falsificado, API fora e conciliacao manual.
- SQL prova que usuario nao altera sua propria assinatura/estado financeiro.

### Frente I - Piloto real, backup e restauracao (T-028)

**Prioridade:** P1 operacional; pode ocorrer em paralelo ao desenho fiscal sem emissao real.  
**Lider sugerido:** QA ERP + DevOps ERP; dono libera acesso/janela e a loja piloto.

**Escopo**

- Seguir `PILOTO.md` e `MANUAL_TESTE.md` numa loja real, explicitamente sem emissao fiscal/Asaas ate as frentes D/H passarem.
- Confirmar backup/PITR contratado, executar backup de producao por processo aprovado e ensaiar restauracao em ambiente isolado, nao sobre a base de producao.
- Validar saldos, vendas, OS, usuarios, RLS, eventos offline, falhas, restauracao e runbook.

**Criterios de aceite**

- Restauracao isolada concluida com contagens e `app.verificar_saldos` sem diferencas inexplicadas.
- Loja piloto conclui tarefas do manual; incidentes criticos ficam em zero ou com plano/owner.
- Nenhuma migracao ou expurgo de producao sem etapa de aprovacao operacional.

**Testes/evidencias**

- Checklist assinado, relatorio antes/depois, tempos de RPO/RTO observados e plano de retorno.
- Playwright dirigido `--workers=1`; teste manual em equipamento e rede da loja.

### Frente J - Rastreio por unidade, numero de serie/IMEI (T-035)

**Prioridade:** P2; desenho pode ser feito em paralelo, codigo nao deve conflitar com a Frente C.  
**Lider sugerido:** Arquiteto ERP + Designer; Programador e QA depois.

**Escopo**

- Entidade de unidade serializada vinculada a produto, lote, empresa e loja; unicidade de IMEI/serie no escopo correto.
- Recebimento, transferencia, venda, cancelamento, devolucao, garantia, OS, inventario e historico auditavel por unidade.
- Nao confundir com `aparelho_serie_imei` texto livre na OS nem com a coluna legada `movimentacoes.serie_id`.

**Criterios de aceite**

- Cada unidade tem estado unico e transicoes permitidas; nao pode vender duas vezes, nem atribuir a outra empresa.
- Cancelamento/devolucao restaura a unidade correta com historico imutavel; OS pode vincular um aparelho a uma unidade existente.
- Produto sem serial continua usando lote/saldo atual sem regressao.

**Testes**

- Test:SQL multiempresa, unicidade, transicoes proibidas, venda/cancelamento/devolucao e inventario.
- E2E recebimento -> venda -> consulta de garantia -> OS -> devolucao/cancelamento.

### Frente K - Ajuda/SAC e e-mails de marca (T-037/T-040)

**Prioridade:** P2. Podem correr como preparacao, mas dependem de dados do dono.  
**Lider sugerido:** Product Owner + Designer; DevOps para DNS/SMTP.

**T-037, Ajuda/SAC**

- Criar tela Ajuda, pagina publica `/ajuda.html` e link no primeiro acesso; FAQ baseada em `PILOTO.md`, `MANUAL_TESTE.md` e `DOCUMENTACAO_ERP.md`.
- **Bloqueio:** WhatsApp/e-mail reais do suporte ainda nao foram fornecidos. Manter placeholder explicito; nao inventar contato.
- Aceite: links e respostas testados em desktop/celular, texto atualizado, acessibilidade e contato real fornecido antes de publicar como canal de suporte.
- Testes: E2E busca/links/contato e checagem de URL; nenhuma afirmacao sem fonte do manual.

**T-040, Resend/SMTP**

- **Bloqueio:** dominio proprio e DNS verificavel ainda faltam; `pages.dev` nao e dominio de envio proprio.
- Levantar fluxos reais: Auth/convites/recuperacao; definir remetente da plataforma e configurar SPF/DKIM/DMARC.
- Aceite: dominio verificado, segredos server-side, templates aprovados, bounce/defer, retries e opt-out/entregabilidade conforme uso.
- Testes: ambiente de teste com destinatario autorizado, entrega/rejeicao/bounce e idempotencia. Nao substituir SMTP de Auth sem validar recuperacao e convites.

### Frente L - Seguranca transversal, A-2, CI e reconciliacao documental

**Prioridade:** P1 para release; pode ser auditada em paralelo pelas equipes de Seguranca, QA e DevOps.

**Escopo**

- Fechar o follow-up T-041: caixa/estoquista nao podem ler `vendas_itens.custo_unitario` via SQL/REST, alem de esconder lucro no frontend.
- Confirmar branch protection/gates de producao; impedir deploy fiscal/IA com checks vermelhos ou sem aprovacao.
- Exigir migration com teste SQL, metatests e revisao de Seguranca. Rever backups, inventario/rotacao de segredos e observabilidade.
- Reconciliar `memoria/estado.json`, `memoria/backlog-features.md`, `DOCUMENTACAO_ERP.md`, `worker/README.md` e `memoria/devops-estado.md`. Marcar T-047 no backlog canonico, documentar o estado de deploy, remover contradicoes de flags e de funcionalidades feitas.

**Criterios de aceite**

- Prova SQL negativa e positiva para leitura de custo/lucro por todos os papeis.
- Deploy de producao exige checks definidos; testes que rodam no CI correspondem aos comandos de release.
- Documentacao indica corretamente o que esta no repositorio, o que foi implantado e o que foi homologado.

**Testes**

- SQL/RLS, testes de seguranca do pipeline, secret scan e verificacao de migration drift em projeto de homologacao.
- Gates de release: lint, Vitest, test:sql, build, `tsc -p e2e`, Playwright direcionado com `--workers=1`; Worker `typecheck`/test independente.

## 4. Dependencias e ordem recomendada

1. **Em paralelo, sem tocar codigo:** Frente A (matriz fiscal), B (revisao de seguranca WhatsApp), I (plano do piloto/restauracao), J (spec serial/IMEI), L (auditoria de release e backlog). Designer pode desenhar telas fiscais e pedidos.
2. **Gate de produto:** contador aprova a matriz fiscal e o responsavel aprova os regimes/operacao alvo. Sem isso nao ligar `FISCAL_ATIVO`.
3. **Implementacao de plataforma:** Frente C (modelo fiscal) e hardening B; schemas e segredos passam por QA/Seguranca antes de deploy.
4. **Integracoes em paralelo apos interfaces aprovadas:** D (NFC-e/NF-e), E (NFS-e) e H (Asaas) podem ter adaptadores separados; nunca compartilhar chaves, callbacks ou modelos fiscais sem contratos definidos.
5. **Agentes:** F (WhatsApp) so apos B e com fluxo de pedidos aprovado; G (Super Admin) e somente diagnostico/read-only na primeira entrega.
6. **Pronto para producao:** I (piloto e restauracao), homologacao do emissor, migrations remotas verificadas, secrets/flags, gates verdes e aprovacao do dono/contador. Depois liberar gradualmente por loja.
7. **T-035, T-037 e T-040:** seguem como frentes independentes, com a dependencia de ProdutoForm/contato/dominio explicitada acima.

## 5. Observacoes da auditoria e itens nao verificados

- O repositorio tinha os gates raiz informados em `memoria/historico.md` (162 testes Vitest, 378 verificacoes SQL e build). Nao executei E2E nem os testes/typecheck do Worker nesta auditoria.
- Nao foram encontrados arquivos de teste em `worker/**/*.test.ts`.
- Cloudflare retornou lista vazia de Workers e Supabase retornou lista vazia de Edge Functions. Isso indica que as integracoes nao foram encontradas implantadas na conta acessivel nesta verificacao.
- A chamada de leitura do historico remoto de migrations do Supabase expirou repetidamente; nao afirmar que migrations de fiscal/WhatsApp estao ou nao aplicadas em producao ate comparar schema remoto.
- Nao foram confirmados cadastro/limites/contrato NotaaS, certificados por CNPJ, credenciais Meta, aprovacao Tech Provider, plano/conta Asaas, dominio proprio, dados de contato do suporte nem aprovacao fiscal do contador.
- A `memoria/backlog-features.md` possui itens antigos que ja foram implementados e nao deve ser usada sozinha como fonte de tarefas abertas. Use `memoria/estado.json` mais esta auditoria reconciliada.

## 6. Fontes oficiais consultadas

- [LC 214/2025, texto compilado](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214compilado.htm)
- [RFB: cronograma de documentos fiscais eletronicos](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria-do-consumo/orientacoes-da-reforma-tributaria/cronograma)
- [Ato Conjunto RFB/CGIBS 7/2026](https://cgibs.gov.br/upload/arquivos/202611/13061456-ato-conjunto-7-rfb-cgibs-alteracao-ato-4.pdf)
- [CGSN 195/2026: DASN-Simei como documento fiscal B2C do MEI](https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-195-de-21-de-outubro-de-2026-739705999)
- [RFB: novas medidas para nanoempreendedores e MEIs](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/outubro/novas-medidas-simplificam-obrigacoes-da-reforma-tributaria-para-nanoempreendedores-e-meis)
- [Portal NF-e: notas tecnicas vigentes, incluindo NT 2025.002 v1.60 e NT 2026.005 v1.01](https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=04BIflQt1aY=)
- [Portal NFS-e: implantacao de Releases 1-3 em producao em 08/12/2026 e endpoints v2](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-em-producao)
- [Portal NFS-e: documentacao RTC/NT009](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc)
