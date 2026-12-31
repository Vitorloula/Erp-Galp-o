# Ajuda e SAC — ERP Galpão

## Primeiros passos

### Como começo a usar o sistema?

1. Clique em **Criar conta**.
2. Escolha o segmento da sua loja.
3. Escolha **Conhecer com dados de exemplo** ou cadastre sua própria empresa.
4. Confira a loja principal e o **Caixa 01**, que são criados no início.

O dono que cadastra a empresa é o primeiro usuário. Depois, ele pode convidar gerente, estoquista e caixa por **Equipe → Convidar pessoa**.

### Existe teste grátis?

Sim. O teste grátis dura **14 dias**. [CONFERIR: confirmar com o atendimento se o início do teste depende de alguma ação de cadastro ou convite.]

### Como cadastro minha empresa e minha loja?

Na criação da conta, escolha **cadastrar sua empresa** e preencha os dados pedidos. A primeira loja é criada junto. Para criar outra loja ou ajustar dados, use **Empresa**. Cada loja tem seu próprio estoque.

## Produtos e estoque

### Como passo meus produtos para o sistema?

Você pode importar uma planilha do Excel:

1. Abra **Produtos → Importar**.
2. Clique em **Baixar modelo**.
3. Preencha pelo menos a coluna `nome`. Para começar com saldo, preencha também `quantidade`, `lote` e `validade`.
4. Escolha o arquivo `.csv` ou `.xlsx`.
5. Confira a prévia e os erros por linha.
6. Clique em **Importar** e confira alguns produtos, preços e saldos.

São aceitos CSV separado por ponto e vírgula, vírgula ou tabulação. É melhor testar primeiro com 5 a 10 linhas.

### O que são lote e validade?

**Lote** identifica um grupo de produtos que entrou junto. **Validade** é a data até a qual aquele lote pode ser usado ou vendido. Quando o produto usa rastreio por lote, informe esses dados na entrada, na planilha ou no inventário.

### O que significam as cores vermelha e amarela?

- 🟥 **Vermelha:** estoque zerado ou validade vencida.
- 🟨 **Amarela:** a validade vence nos próximos 30 dias.

### Como faço uma contagem de estoque?

1. Abra **Inventário** (ou **Mais → Inventário** no celular).
2. Procure o produto e informe quanto encontrou em cada lote.
3. A contagem fica salva como rascunho no aparelho.
4. Toque em **Revisar** para ver a diferença.
5. Toque em **Gerar ajustes**.

A correção é lançada no lote contado, não em um lote escolhido automaticamente. Se a internet cair durante o lançamento, confira o resultado e repita somente o que faltou.

## Caixa e vendas

### Como faço uma venda?

1. Abra **Abrir o caixa (PDV)**.
2. Na primeira vez, escolha o caixa do aparelho e informe o dinheiro inicial.
3. Passe o código no leitor, digite o código e pressione Enter, ou busque pelo nome.
4. Pressione **F4** para pagar e escolha dinheiro, Pix, débito, crédito ou outra forma.
5. Pressione **F12** para imprimir o cupom, se precisar.

O cupom é um comprovante interno e **não é documento fiscal**.

### E se a internet cair no meio do dia?

Depois que o aparelho já carregou os produtos, o caixa continua vendendo sem internet. As vendas ficam guardadas no aparelho e são enviadas quando a conexão volta. O indicador mostra as vendas pendentes; o reenvio não duplica a venda.

Não apague os dados do navegador nem desinstale o aplicativo se houver vendas pendentes. Se a sincronização não terminar, não abra outro caixa no mesmo aparelho: copie o diagnóstico e fale com o suporte.

### Como reimprimo ou cancelo uma venda?

No caixa, abra o menu com **F10 → Últimas vendas** para reimprimir ou cancelar. Também é possível reimprimir pelo detalhe da venda. O cancelamento de uma venda concluída só pode ser feito pelo dono ou gerente; os produtos voltam ao estoque e o motivo fica registrado.

### O que faço se a venda não apareceu ou ficou diferente?

Confira o indicador de sincronização e a conexão, sem limpar os dados do navegador. Depois, verifique **Vendas** e **Divergências**. Se continuar diferente, copie o diagnóstico da tela de erro e envie ao suporte.

## Celular e leitor

### Posso usar o sistema no celular?

Sim. Abra o endereço do sistema no Chrome (Android) ou Safari (iPhone). Entre uma vez e use **Adicionar à tela inicial** ou o botão de instalar do navegador. Assim, o caixa pode abrir o sistema mesmo sem internet depois da primeira carga.

### Como uso a câmera para ler código de barras?

Em **Movimentar**, toque em **Escanear** e permita o acesso à câmera. O leitor aceita códigos comuns, QR e DataMatrix. Quando o código traz lote e validade, esses dados podem ser preenchidos automaticamente. [CONFERIR: confirmar os nomes exatos dos botões no celular da versão publicada.]

### O produto não foi encontrado no leitor. O que faço?

Confira se o produto está cadastrado com aquele código. Tente digitar o código ou buscar pelo nome. Se ainda não encontrar, cadastre outro código no produto ou peça ajuda ao suporte. No caixa, existe também o produto **Diversos** para registrar um item sem cadastro, quando essa opção estiver disponível na loja. [CONFERIR: confirmar a orientação de uso de “Diversos” para a versão publicada.]

## Assinatura

### O que acontece quando o teste grátis acaba ou a assinatura vence?

Quando há atraso, o sistema avisa por 7 dias. Depois, fica disponível somente para consulta. **Nada é apagado**: os dados e relatórios continuam disponíveis, mas os lançamentos ficam bloqueados até a situação ser regularizada.

## Privacidade e seus dados

### Meus dados estão seguros?

Cada empresa vê somente os próprios dados. O acesso depende do usuário e do papel dele, e cada lançamento registra data e responsável. O sistema também não permite alterar ou apagar movimentações do histórico. [CONFERIR: confirmar com o responsável pela loja quais usuários devem ter cada papel.]

### Posso baixar tudo?

Sim. O dono deve abrir **Empresa → Privacidade e seus dados → Baixar dados (JSON)**. O arquivo inclui catálogo, estoque, movimentações, vendas, equipe e configurações. Não inclui senhas nem token de convite.

### Como trato um pedido de correção ou exclusão de dados?

Fale com o suporte. O pedido precisa ser registrado e avaliado antes de qualquer alteração, principalmente quando envolver histórico de vendas ou obrigação legal. [CONFERIR: confirmar o prazo e o procedimento de atendimento da loja.]

## Problemas comuns

### Esqueci minha senha. O que faço?

Na tela de entrada, use **Esqueci a senha** e siga o link recebido por e-mail. Se o e-mail não chegar, confira a pasta de spam e fale com o suporte. [CONFERIR: confirmar o texto exato do botão e o canal de envio no ambiente publicado.]

### Não consigo entrar no sistema.

Confira e-mail, senha e internet. Se você recebeu um convite, abra o link de uso único enviado pelo dono ou gerente. Se ainda não conseguir, envie ao suporte a mensagem exibida na tela, sem compartilhar sua senha.

### O caixa travou ou apareceu um erro.

Feche e abra o aplicativo novamente. Se o problema voltar, use **Copiar diagnóstico** na tela de erro e envie o texto ao suporte. Não informe sua senha.

## SAC

### Como falo com o suporte?

**WhatsApp:** [PREENCHER: número do WhatsApp do suporte]  
**E-mail:** [PREENCHER: e-mail do suporte]  
**Horário de atendimento:** [PREENCHER: dias e horários]

Ao pedir ajuda, informe o nome da empresa, a tela onde o problema aconteceu e o horário aproximado. Nunca envie senha, chave de acesso ou código de convite.

### Não encontrou sua pergunta? Fale com a gente:

- **WhatsApp:** [PREENCHER: número do WhatsApp do suporte]
- **E-mail:** [PREENCHER: e-mail do suporte]
- **Horário:** [PREENCHER: dias e horários de atendimento]
