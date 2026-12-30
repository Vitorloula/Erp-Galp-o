/**
 * Handler HTTP da Edge Function emissor-fiscal (T-048 / P3 + P4).
 *
 * Portas:
 *   acao: "emitir"           → emite a NFC-e (modelo 65) de uma venda; exige
 *                              cadastro fiscal completo e classificação válida
 *                              no snapshot. Usa Idempotency-Key por tentativa,
 *                              consulta o status antes de qualquer retry e
 *                              nunca grava resultado fiscal pelo cliente.
 *   acao: "dry_run_fixture"  → valida a integração inteira na NotaaS em modo
 *                              dryRun (sem certificado, sem custo, sem nota),
 *                              usando um projeto/CNPJ de fixture claramente
 *                              marcado como teste. Não altera lojas/produtos.
 *
 * Sem NOTAAS_ORG_API_KEY_DEV (ou sem banco configurado) responde
 * "nao_configurado" sem tocar na NotaaS. Nenhuma chave aparece em resposta,
 * erro ou log.
 */
import {
  chaveIdempotenciaPadrao,
  idempotencyKeyValida,
  montarPayloadNFCe,
  montarProjetoDaLoja,
  hashPayload,
  PAYLOAD_FIXTURE_DRYRUN,
  PROJETO_FIXTURE_DRYRUN,
  FIXTURE_HOMOLOGACAO_NOME,
  somenteDigitos,
  type CadastroFiscalSnapshot,
  type ContextoEmissao,
  type SnapshotFiscalEmissao,
} from './emissao.ts'
import { ErroBanco, type BancoFiscal, type CredencialFiscal } from './banco.ts'
import { ErroNotaas, type ClienteNotaas, type ProjetoNotaas, type RespostaEmissaoNotaas } from './notaas.ts'

const CABECALHOS_JSON: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, idempotency-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface DependenciasEmissor {
  notaas: ClienteNotaas | null
  banco: BancoFiscal | null
}

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: CABECALHOS_JSON })
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

function tokenBearer(req: Request): string {
  const auth = req.headers.get('Authorization') ?? req.headers.get('authorization') ?? ''
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
}

function respostaFalhaNotaas(resp: RespostaEmissaoNotaas): Response {
  if (resp.tipo === 'tempo_esgotado') {
    return json(504, {
      status: 'sem_confirmacao',
      erro: resp.mensagem || 'Tempo esgotado ao falar com a NotaaS.',
    })
  }
  if (resp.tipo === 'erro_credencial') {
    return json(502, { status: 'erro_credencial', erro: resp.mensagem || 'A NotaaS recusou a credencial do servidor.' })
  }
  if (resp.tipo === 'limite') {
    return json(503, { status: 'limite', erro: resp.mensagem || 'Muitas requisições à NotaaS. Aguarde um pouco e tente novamente.' })
  }
  if (resp.tipo === 'rejeitada') {
    return json(422, { status: 'rejeitada', erro: resp.mensagem || 'A NotaaS rejeitou a emissão.' })
  }
  if (resp.tipo === 'conflito') {
    return json(409, { status: 'conflito', erro: resp.mensagem || 'A NotaaS recusou a chave de idempotência.' })
  }
  return json(502, { status: 'falha', erro: resp.mensagem || 'Não foi possível falar com a NotaaS agora. Tente novamente.' })
}

/**
 * Tenta usar a credencial como token de organização (GET /org/projects).
 * Se a NotaaS recusar a autenticação (401/403), a chave pode ser uma API
 * key de projeto (formato/configuração já existentes): devolve null para o
 * fluxo direto. Não depende do prefixo textual da chave.
 */
async function tentarListarProjetosOrg(notaas: ClienteNotaas): Promise<ProjetoNotaas[] | null> {
  try {
    return await notaas.listarProjetos()
  } catch (erro) {
    if (erro instanceof ErroNotaas && (erro.status === 401 || erro.status === 403)) return null
    throw erro
  }
}

async function obterProjetoHomologacao(notaas: ClienteNotaas, projetoId: string): Promise<ProjetoNotaas> {
  const projeto = await notaas.obterProjeto(projetoId)
  if (Number(projeto.ambiente) !== 2) {
    throw new ErroNotaas(
      'credencial',
      'O projeto NotaaS desta loja não está em homologação; esta etapa não emite em produção.',
      422,
    )
  }
  return projeto
}

async function obterOuCriarCredencialLoja(
  notaas: ClienteNotaas,
  banco: BancoFiscal,
  contexto: ContextoEmissao,
  cadastro: CadastroFiscalSnapshot,
): Promise<CredencialFiscal> {
  const existente = await banco.obterCredencial({
    empresaId: contexto.empresa_id,
    lojaId: contexto.loja_id,
    ambiente: 'homologacao',
    finalidade: 'loja',
  })
  if (existente) {
    if (existente.projeto_externo_id) {
      await obterProjetoHomologacao(notaas, existente.projeto_externo_id)
    } else if (notaas.modoOrg) {
      throw new ErroNotaas('credencial', 'Credencial fiscal sem projeto NotaaS vinculado; refaça o cadastro da credencial.', 422)
    }
    return existente
  }

  const projetosOrg = await tentarListarProjetosOrg(notaas)
  if (projetosOrg === null) {
    const direta = notaas.chaveProjetoDireta
    if (!direta) throw new ErroNotaas('credencial', 'Credencial NotaaS do projeto ausente no servidor.', 401)
    return { projeto_externo_id: null, api_key: direta }
  }

  const dadosProjeto = montarProjetoDaLoja(contexto, cadastro)
  const achado = projetosOrg.find(p => {
    if (p.ativo === false) return false
    const cnpjProjeto = somenteDigitos(p.cnpj)
    return cnpjProjeto.length > 0 && cnpjProjeto === dadosProjeto.cnpj
  })
  let projeto: ProjetoNotaas
  if (achado) {
    projeto = await obterProjetoHomologacao(notaas, achado.id)
  } else {
    projeto = await notaas.criarProjeto(dadosProjeto)
    if (projeto.ambiente === undefined) projeto = await obterProjetoHomologacao(notaas, projeto.id)
    else if (Number(projeto.ambiente) !== 2) {
      throw new ErroNotaas(
        'credencial',
        'O projeto NotaaS desta loja não está em homologação; esta etapa não emite em produção.',
        422,
      )
    }
  }

  const chave = await notaas.criarApiKeyProjeto(projeto.id, 'ERP Galpao - emissor-fiscal homologacao')
  await banco.salvarCredencial({
    empresaId: contexto.empresa_id,
    lojaId: contexto.loja_id,
    ambiente: 'homologacao',
    finalidade: 'loja',
    projetoExternoId: projeto.id,
    apiKey: chave.key,
  })
  return { projeto_externo_id: projeto.id, api_key: chave.key }
}

async function obterOuCriarCredencialFixture(
  notaas: ClienteNotaas,
  banco: BancoFiscal,
  empresaId: string,
  lojaId: string,
): Promise<CredencialFiscal> {
  const existente = await banco.obterCredencial({
    empresaId,
    lojaId,
    ambiente: 'homologacao',
    finalidade: 'fixture_homologacao',
  })
  if (existente) {
    if (existente.projeto_externo_id) {
      await obterProjetoHomologacao(notaas, existente.projeto_externo_id)
    } else if (notaas.modoOrg) {
      throw new ErroNotaas('credencial', 'Credencial de fixture sem projeto NotaaS vinculado.', 422)
    }
    return existente
  }

  const projetosOrg = await tentarListarProjetosOrg(notaas)
  if (projetosOrg === null) {
    const direta = notaas.chaveProjetoDireta
    if (!direta) throw new ErroNotaas('credencial', 'Credencial NotaaS do projeto ausente no servidor.', 401)
    return { projeto_externo_id: null, api_key: direta }
  }

  const achado = projetosOrg.find(p => {
    if (p.ativo === false) return false
    const nome = (p.name ?? '').trim().toUpperCase()
    if (nome.startsWith(FIXTURE_HOMOLOGACAO_NOME)) return true
    return somenteDigitos(p.cnpj) === PROJETO_FIXTURE_DRYRUN.cnpj
  })
  let projeto: ProjetoNotaas
  if (achado) {
    projeto = await obterProjetoHomologacao(notaas, achado.id)
  } else {
    projeto = await notaas.criarProjeto(PROJETO_FIXTURE_DRYRUN)
    if (projeto.ambiente === undefined) projeto = await obterProjetoHomologacao(notaas, projeto.id)
    else if (Number(projeto.ambiente) !== 2) {
      throw new ErroNotaas('credencial', 'O projeto de fixture NotaaS não está em homologação; dryRun bloqueado.', 422)
    }
  }

  const chave = await notaas.criarApiKeyProjeto(projeto.id, 'ERP Galpao - dryRun homologacao')
  await banco.salvarCredencial({
    empresaId,
    lojaId,
    ambiente: 'homologacao',
    finalidade: 'fixture_homologacao',
    projetoExternoId: projeto.id,
    apiKey: chave.key,
  })
  return { projeto_externo_id: projeto.id, api_key: chave.key }
}

export function criarHandler(deps: DependenciasEmissor) {
  return async function handler(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CABECALHOS_JSON })
    }
    if (req.method !== 'POST') {
      return json(405, { erro: 'Método não permitido.' })
    }

    // Sem segredo/config server-side: modo seguro, nada é lido nem enviado.
    if (!deps.notaas || !deps.banco) {
      return json(200, { status: 'nao_configurado', mensagem: 'Emissão fiscal não configurada no servidor.' })
    }
    const notaas = deps.notaas
    const banco = deps.banco

    const token = tokenBearer(req)
    if (!token) return json(401, { erro: 'Sessão inválida. Entre novamente.' })

    let corpo: Record<string, unknown>
    try {
      const lido: unknown = await req.json()
      const obj = objeto(lido)
      if (!obj) throw new Error('corpo inválido')
      corpo = obj
    } catch {
      return json(400, { erro: 'Envie os dados da emissão em JSON.' })
    }

    const acao = texto(corpo.acao) ?? ''
    if (acao !== 'emitir' && acao !== 'dry_run_fixture') {
      return json(400, { erro: 'Ação não disponível nesta etapa.' })
    }

    try {
      if (acao === 'dry_run_fixture') {
        const empresaId = texto(corpo.empresa_id)
        const lojaId = texto(corpo.loja_id)
        if (!empresaId || !lojaId || !UUID.test(empresaId) || !UUID.test(lojaId)) {
          return json(400, { erro: 'Informe empresa_id e loja_id válidos para o dryRun.' })
        }
        const contexto = await banco.contextoLoja(lojaId, token)
        if (contexto.empresa_id !== empresaId) {
          return json(403, { erro: 'A loja informada não pertence à empresa.' })
        }
        const credencial = await obterOuCriarCredencialFixture(notaas, banco, empresaId, lojaId)
        const resp = await notaas.emitirNFe({
          payload: PAYLOAD_FIXTURE_DRYRUN,
          apiKey: credencial.api_key,
          dryRun: true,
          idempotencyKey: null,
        })
        if (resp.tipo !== 'dry_run') return respostaFalhaNotaas(resp)
        return json(200, {
          status: 'dry_run',
          dry_run: true,
          empresa_id: empresaId,
          loja_id: lojaId,
          projeto_id: credencial.projeto_externo_id,
          invoice_id: resp.invoiceId ?? null,
          http_status: resp.httpStatus,
          ready_to_emit: resp.readyToEmit ?? null,
          certificate_configured: resp.certificateConfigured ?? null,
          csc_configured: resp.cscConfigured ?? null,
          warnings: resp.warnings ?? [],
          mensagem: resp.mensagem ?? null,
          fixture: true,
        })
      }

      const dryRunBruto = corpo.dry_run
      if (dryRunBruto !== undefined && typeof dryRunBruto !== 'boolean') {
        return json(400, { erro: 'O campo dry_run deve ser booleano.' })
      }
      const dryRunPedido = dryRunBruto === true

      const origemBruta = texto(corpo.origem)?.toLowerCase()
      const origem: 'venda' | 'os' | null = origemBruta === 'venda' ? 'venda' : origemBruta === 'os' ? 'os' : null
      const origemId = texto(corpo.origem_id)
      if (!origem || !origemId || !UUID.test(origemId)) {
        return json(400, { erro: 'Informe a origem (venda ou os) e o identificador do documento.' })
      }

      const contexto = await banco.contexto(origem, origemId, token)
      if (contexto.cancelada) {
        return json(409, { erro: origem === 'venda' ? 'Esta venda está cancelada.' : 'Esta ordem de serviço está cancelada.' })
      }
      if (contexto.ja_emitida) {
        return json(409, {
          erro: contexto.nfce_status === 'cancelada' ? 'Esta venda já tem nota cancelada.' : 'Esta venda já tem nota emitida.',
        })
      }

      const cadastro = contexto.cadastro
      const pendenciasCadastro = cadastro?.pendencias ?? []
      if (
        !cadastro ||
        cadastro.situacao !== 'completo' ||
        cadastro.obrigacoes_ativas !== true ||
        pendenciasCadastro.length > 0
      ) {
        return json(422, {
          erro: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.',
          pendencias: pendenciasCadastro.length > 0 ? pendenciasCadastro : ['Cadastro fiscal da loja não encontrado.'],
        })
      }
      if (cadastro.ambiente !== 'homologacao') {
        return json(422, {
          erro: 'A emissão em produção não está habilitada nesta etapa. Use o ambiente de homologação.',
          pendencias: [],
        })
      }
      if (origem === 'os') {
        return json(422, { erro: 'A emissão de NFS-e da ordem de serviço será habilitada no passo P6. Por enquanto só a NFC-e de venda é suportada.' })
      }

      await banco.registrarSnapshot(contexto.empresa_id, origem, origemId)
      const snapshot: SnapshotFiscalEmissao | null = await banco.obterSnapshot(contexto.empresa_id, origem, origemId)
      if (!snapshot) {
        return json(502, { erro: 'Snapshot fiscal não encontrado para o documento.' })
      }
      if (!snapshot.obrigacoes_ativas || (snapshot.pendencias?.length ?? 0) > 0) {
        return json(422, {
          erro: 'Cadastro ou classificação fiscal pendente no snapshot: complete os dados antes de emitir.',
          pendencias: snapshot.pendencias ?? [],
        })
      }

      let payload: Record<string, unknown>
      try {
        payload = montarPayloadNFCe(snapshot)
      } catch (erro) {
        return json(422, { erro: (erro as Error).message, pendencias: [] })
      }
      if (dryRunPedido) {
        const credencialDry = await obterOuCriarCredencialLoja(notaas, banco, contexto, cadastro)
        const respDry = await notaas.emitirNFe({
          payload,
          apiKey: credencialDry.api_key,
          dryRun: true,
          idempotencyKey: null,
        })
        if (respDry.tipo !== 'dry_run') return respostaFalhaNotaas(respDry)
        return json(200, {
          status: 'dry_run',
          dry_run: true,
          empresa_id: contexto.empresa_id,
          loja_id: contexto.loja_id,
          origem,
          origem_id: origemId,
          projeto_id: credencialDry.projeto_externo_id,
          invoice_id: respDry.invoiceId ?? null,
          http_status: respDry.httpStatus,
          ready_to_emit: respDry.readyToEmit ?? null,
          certificate_configured: respDry.certificateConfigured ?? null,
          csc_configured: respDry.cscConfigured ?? null,
          warnings: respDry.warnings ?? [],
          mensagem: respDry.mensagem ?? null,
          fixture: false,
        })
      }

      const payloadHash = await hashPayload(payload)

      const idemCorpo = texto(corpo.idempotency_key)
      const idemKey = idemCorpo || chaveIdempotenciaPadrao(origem, origemId)
      if (!idempotencyKeyValida(idemKey)) {
        return json(400, {
          erro: 'Idempotency-Key inválida: use de 8 a 255 caracteres entre letras, números, ponto, dois-pontos, hífen ou sublinhado.',
        })
      }

      const credencial = await obterOuCriarCredencialLoja(notaas, banco, contexto, cadastro)
      const inicio = await banco.iniciarEmissao({
        empresaId: contexto.empresa_id,
        lojaId: contexto.loja_id,
        origem,
        origemId,
        idempotencyKey: idemKey,
        payloadHash,
        payload,
        ambiente: 'homologacao',
      })

      if (inicio.acao === 'conflito') {
        return json(409, {
          status: 'conflito',
          erro: inicio.mensagem || 'Idempotency-Key já usada com outro conteúdo para esta loja.',
        })
      }
      if (inicio.acao === 'ja_emitida') {
        return json(409, { erro: 'Esta venda já tem nota emitida ou cancelada.' })
      }
      if (inicio.acao === 'documento_cancelado') {
        return json(409, { erro: 'Esta venda está cancelada.' })
      }

      if (inicio.acao === 'existente') {
        if (inicio.situacao === 'emitida') {
          return json(200, {
            status: 'emitida',
            invoice_id: inicio.invoice_id ?? null,
            chave: inicio.chave_acesso ?? null,
            protocolo: inicio.protocolo ?? null,
            qrcode: inicio.qrcode ?? null,
          })
        }
        if (inicio.situacao === 'erro') {
          return json(200, {
            status: 'rejeitada',
            invoice_id: inicio.invoice_id ?? null,
            motivo: inicio.mensagem ?? 'Emissão rejeitada.',
          })
        }
        if (inicio.situacao === 'cancelada') {
          return json(200, { status: 'cancelada', invoice_id: inicio.invoice_id ?? null })
        }
        if (!inicio.invoice_id) {
          // Envio anterior sem confirmação (timeout/rede): nunca reenvia às cegas.
          return json(202, {
            status: 'pendente',
            situacao: 'aguardando_conciliacao',
            mensagem: 'A tentativa anterior está sem confirmação da NotaaS; aguarde o webhook/reconciliação. A nota não é reenviada automaticamente.',
          })
        }

        // Antes de qualquer decisão de retry, consulta o status atual na NotaaS.
        const status = await notaas.consultarStatusNFe(inicio.invoice_id, credencial.api_key)
        if (status.tipo === 'status') {
          if (status.status === 'issued') {
            const r = await banco.registrarResultado({
              eventoId: null,
              invoiceId: inicio.invoice_id,
              status: 'emitida',
              chave: status.chaveAcesso ?? null,
              protocolo: status.nProt ?? null,
              qrcode: status.qrcode ?? null,
            })
            if (r.resultado === 'emitida' || r.resultado === 'ja_aplicado') {
              return json(200, {
                status: 'emitida',
                invoice_id: inicio.invoice_id,
                chave: status.chaveAcesso ?? null,
                protocolo: status.nProt ?? null,
                qrcode: status.qrcode ?? null,
              })
            }
            return json(409, { status: 'ignorado_estado', erro: 'A nota não pôde ser atualizada no estado atual.' })
          }
          if (status.status === 'error') {
            const motivo = status.mensagem || status.xMotivo || 'Rejeitada pela NotaaS.'
            await banco.registrarResultado({
              eventoId: null,
              invoiceId: inicio.invoice_id,
              status: 'erro',
              mensagem: motivo,
            })
            return json(200, { status: 'rejeitada', invoice_id: inicio.invoice_id, motivo })
          }
          if (status.status === 'cancelled') {
            await banco.registrarResultado({
              eventoId: null,
              invoiceId: inicio.invoice_id,
              status: 'cancelada',
              chave: status.chaveAcesso ?? null,
              protocolo: status.nProt ?? null,
              mensagem: status.xMotivo ?? null,
            })
            return json(200, { status: 'cancelada', invoice_id: inicio.invoice_id })
          }
          return json(202, { status: 'pendente', invoice_id: inicio.invoice_id, situacao: status.status ?? 'pendente' })
        }
        if (status.tipo === 'nao_encontrada') {
          return json(404, {
            status: 'sem_confirmacao',
            invoice_id: inicio.invoice_id,
            erro: 'Nota não encontrada na NotaaS para conciliação; não será reenviada automaticamente.',
          })
        }
        if (status.tipo === 'erro_credencial') {
          return json(502, { status: 'erro_credencial', erro: status.mensagem || 'A NotaaS recusou a credencial do projeto.' })
        }
        return json(502, {
          status: 'pendente',
          invoice_id: inicio.invoice_id,
          erro: 'Não foi possível consultar o status da nota na NotaaS agora. Tente novamente.',
        })
      }

      // inicio.acao === 'nova': primeira chamada à NotaaS para esta tentativa.
      const resp = await notaas.emitirNFe({
        payload,
        idempotencyKey: idemKey,
        apiKey: credencial.api_key,
        dryRun: false,
      })

      if (resp.tipo === 'enfileirada') {
        if (!resp.invoiceId) return json(502, { erro: 'A NotaaS respondeu sem invoiceId.' })
        await banco.guardarInvoice({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          invoiceId: resp.invoiceId,
        })
        return json(202, {
          status: 'pendente',
          invoice_id: resp.invoiceId,
          idempotent_replay: resp.idempotentReplay === true,
        })
      }

      if (resp.tipo === 'replay') {
        if (!resp.invoiceId) {
          if (resp.mensagem) {
            await banco.marcarEmissao({
              empresaId: contexto.empresa_id,
              lojaId: contexto.loja_id,
              idempotencyKey: idemKey,
              situacao: 'erro',
              mensagem: resp.mensagem,
            })
            return json(200, { status: 'rejeitada', motivo: resp.mensagem })
          }
          return json(502, { erro: 'A NotaaS respondeu sem invoiceId.' })
        }
        await banco.guardarInvoice({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          invoiceId: resp.invoiceId,
        })
        if (resp.status === 'error' || (resp.mensagem && resp.status !== 'issued' && resp.status !== 'cancelled')) {
          const motivo = resp.mensagem || 'Rejeitada pela NotaaS.'
          await banco.registrarResultado({
            eventoId: null,
            invoiceId: resp.invoiceId,
            status: 'erro',
            mensagem: motivo,
          })
          return json(200, { status: 'rejeitada', invoice_id: resp.invoiceId, motivo })
        }
        return json(202, {
          status: 'pendente',
          invoice_id: resp.invoiceId,
          idempotent_replay: true,
        })
      }

      if (resp.tipo === 'rejeitada') {
        const motivo = resp.mensagem || 'A NotaaS rejeitou a emissão.'
        await banco.marcarEmissao({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          situacao: 'erro',
          mensagem: motivo,
        })
        return json(200, { status: 'rejeitada', motivo })
      }
      if (resp.tipo === 'conflito') {
        const msg = resp.mensagem || 'Idempotency-Key já usada na NotaaS com outro conteúdo.'
        await banco.marcarEmissao({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          situacao: 'conflito',
          mensagem: msg,
        })
        return json(409, { status: 'conflito', erro: msg })
      }
      if (resp.tipo === 'tempo_esgotado') {
        const msg = 'Tempo esgotado ao falar com a NotaaS. A nota pode ter sido enfileirada: aguarde o webhook/consulta antes de tentar novamente.'
        await banco.marcarEmissao({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          situacao: 'enviando',
          mensagem: msg,
        })
        return json(504, { status: 'sem_confirmacao', erro: msg })
      }
      if (resp.tipo === 'erro_credencial') {
        const msg = resp.mensagem || 'A NotaaS recusou a credencial do projeto.'
        await banco.marcarEmissao({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          situacao: 'erro',
          mensagem: msg,
        })
        return json(502, { status: 'erro_credencial', erro: msg })
      }
      if (resp.tipo === 'limite') {
        const msg = resp.mensagem || 'Muitas requisições à NotaaS. Aguarde um pouco e tente novamente.'
        await banco.marcarEmissao({
          empresaId: contexto.empresa_id,
          lojaId: contexto.loja_id,
          idempotencyKey: idemKey,
          situacao: 'enviando',
          mensagem: msg,
        })
        return json(503, { status: 'limite', erro: msg })
      }
      const msg = resp.mensagem || 'Não foi possível falar com a NotaaS agora. Tente novamente.'
      await banco.marcarEmissao({
        empresaId: contexto.empresa_id,
        lojaId: contexto.loja_id,
        idempotencyKey: idemKey,
        situacao: 'enviando',
        mensagem: msg,
      })
      return json(502, { status: 'pendente', erro: msg })
    } catch (erro) {
      if (erro instanceof ErroNotaas) {
        if (erro.tipo === 'tempo_esgotado') return json(504, { status: 'sem_confirmacao', erro: erro.message })
        if (erro.tipo === 'limite') return json(503, { status: 'limite', erro: erro.message })
        if (erro.tipo === 'credencial') return json(502, { status: 'erro_credencial', erro: erro.message })
        return json(502, { status: 'falha', erro: erro.message })
      }
      if (erro instanceof ErroBanco) {
        if (erro.status === 403) return json(403, { erro: erro.message })
        if (erro.status === 400) return json(400, { erro: erro.message })
        return json(502, { erro: 'Não foi possível consultar os dados fiscais agora. Tente novamente.' })
      }
      return json(502, { erro: 'Não foi possível concluir a emissão fiscal agora. Tente novamente.' })
    }
  }
}
