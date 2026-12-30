import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ErroBanco, type BancoFiscal, type DadosCredencial } from './banco.ts'
import {
  hashPayload,
  montarPayloadNFCe,
  PAYLOAD_FIXTURE_DRYRUN,
  PROJETO_FIXTURE_DRYRUN,
  type ContextoEmissao,
  type ContextoLoja,
  type SnapshotFiscalEmissao,
} from './emissao.ts'
import { criarHandler } from './handler.ts'
import { ErroNotaas, type ClienteNotaas, type ProjetoNotaas, type RespostaEmissaoNotaas, type RespostaStatusNotaas } from './notaas.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const LOJA_ID = '22222222-2222-4222-8222-222222222222'
const VENDA_ID = '33333333-3333-4333-8333-333333333333'
const INVOICE_ID = 'inv_fixture_0001'
const CHAVE = '35261219131243000197650010000000011000000010'
const PROTOCOLO = '135260000000001'
const QRCODE = 'https://www.nfce.fazenda.sp.gov.br/qrcode?p=fixture'
const PROJECT_KEY = 'ntaas_projeto_teste_nao_vazar_0001'
const ORG_KEY = 'ntaas_org_segredo_golden_nao_vazar_0001'
const TOKEN = 'jwt-do-dono'

const SNAPSHOT = fixture<SnapshotFiscalEmissao>('snapshot-fiscal.json')
const GOLDEN_NAO_CONFIGURADO = fixture<Record<string, unknown>>('golden-emissor-nao-configurado.json')
const GOLDEN_ENFILEIRADA = fixture<Record<string, unknown>>('golden-emissao-enfileirada.json')
const GOLDEN_REJEITADA = fixture<Record<string, unknown>>('golden-emissao-rejeitada.json')
const DRYRUN_BODY = fixture<Record<string, unknown>>('notaas-dryrun-200.json')
const DRYRUN_200: RespostaEmissaoNotaas = {
  tipo: 'dry_run',
  httpStatus: 200,
  dryRun: true,
  readyToEmit: DRYRUN_BODY.readyToEmit === true,
  certificateConfigured: DRYRUN_BODY.certificateConfigured === true,
  cscConfigured: DRYRUN_BODY.cscConfigured === true,
  warnings: DRYRUN_BODY.warnings as string[],
  mensagem: String(DRYRUN_BODY.message ?? ''),
  invoiceId: null,
}

function contexto(extra: Partial<ContextoEmissao> = {}): ContextoEmissao {
  return {
    empresa_id: EMPRESA_ID,
    loja_id: LOJA_ID,
    origem: 'venda',
    origem_id: VENDA_ID,
    empresa_nome: 'Empresa Teste',
    razao_social: 'EMPRESA TESTE LTDA',
    loja_nome: 'Loja Teste',
    loja_endereco: 'Rua Teste, 100',
    loja_uf: 'BA',
    loja_cod_municipio_ibge: '2918357',
    loja_cep: null,
    documento_numero: 7,
    documento_status: 'concluida',
    nfce_status: 'pendente',
    cancelada: false,
    ja_emitida: false,
    cadastro: structuredClone(SNAPSHOT.cadastro!),
    ...extra,
  }
}

function contextoLoja(extra: Partial<ContextoLoja> = {}): ContextoLoja {
  return {
    empresa_id: EMPRESA_ID,
    loja_id: LOJA_ID,
    empresa_nome: 'Empresa Teste',
    razao_social: 'EMPRESA TESTE LTDA',
    loja_nome: 'Loja Teste',
    loja_endereco: 'Rua Teste, 100',
    loja_uf: 'BA',
    loja_cod_municipio_ibge: '2918357',
    cadastro_pendente: true,
    pendencias: ['Informe o CNPJ da loja.'],
    ...extra,
  }
}

interface EstadoBanco {
  contexto?: ContextoEmissao | Error
  contextoLoja?: ContextoLoja | Error
  snapshot?: SnapshotFiscalEmissao | null
  credencial?: { projeto_externo_id: string | null; api_key: string; ambiente?: string; finalidade?: string } | null
  inicio?: Record<string, unknown>
  resultado?: string
}

function bancoFalso(estado: EstadoBanco = {}) {
  const chamadas = {
    contexto: [] as Array<{ origem: string; origemId: string; token: string }>,
    contextoLoja: [] as Array<{ lojaId: string; token: string }>,
    registrarSnapshot: [] as Array<{ empresaId: string; origem: string; origemId: string }>,
    obterSnapshot: [] as Array<{ empresaId: string; origem: string; origemId: string }>,
    salvarCredencial: [] as DadosCredencial[],
    obterCredencial: [] as Array<{ empresaId: string; lojaId: string; ambiente: string; finalidade: string }>,
    iniciarEmissao: [] as Array<Record<string, unknown>>,
    guardarInvoice: [] as Array<Record<string, unknown>>,
    marcarEmissao: [] as Array<Record<string, unknown>>,
    registrarResultado: [] as Array<Record<string, unknown>>,
  }
  const banco: BancoFiscal = {
    async contexto(origem, origemId, token) {
      chamadas.contexto.push({ origem, origemId, token })
      const valor = estado.contexto ?? contexto()
      if (valor instanceof Error) throw valor
      return structuredClone(valor)
    },
    async contextoLoja(lojaId, token) {
      chamadas.contextoLoja.push({ lojaId, token })
      const valor = estado.contextoLoja ?? contextoLoja()
      if (valor instanceof Error) throw valor
      return structuredClone(valor)
    },
    async registrarSnapshot(empresaId, origem, origemId) {
      chamadas.registrarSnapshot.push({ empresaId, origem, origemId })
      return 2
    },
    async obterSnapshot(empresaId, origem, origemId) {
      chamadas.obterSnapshot.push({ empresaId, origem, origemId })
      return estado.snapshot === undefined ? structuredClone(SNAPSHOT) : estado.snapshot
    },
    async salvarCredencial(dados) {
      chamadas.salvarCredencial.push(dados)
    },
    async obterCredencial(dados) {
      chamadas.obterCredencial.push(dados)
      if (estado.credencial === undefined) {
        return { projeto_externo_id: 'proj_fixture_001', api_key: PROJECT_KEY, ambiente: dados.ambiente, finalidade: dados.finalidade }
      }
      return estado.credencial ? structuredClone(estado.credencial) : null
    },
    async iniciarEmissao(dados) {
      chamadas.iniciarEmissao.push(dados)
      return (estado.inicio ?? { acao: 'nova', id: 'emissao-1', situacao: 'enviando' }) as never
    },
    async guardarInvoice(dados) {
      chamadas.guardarInvoice.push(dados)
      return { id: 'emissao-1', situacao: 'pendente', invoice_id: dados.invoiceId }
    },
    async marcarEmissao(dados) {
      chamadas.marcarEmissao.push(dados)
      return { id: 'emissao-1', situacao: dados.situacao, mensagem: dados.mensagem ?? null }
    },
    async registrarResultado(dados) {
      chamadas.registrarResultado.push(dados)
      return {
        resultado: estado.resultado ?? 'emitida',
        evento_id: dados.eventoId ?? null,
        invoice_id: dados.invoiceId,
        empresa_id: EMPRESA_ID,
        origem: 'venda',
        origem_id: VENDA_ID,
        situacao: estado.resultado ?? 'emitida',
      }
    },
  }
  return { banco, chamadas }
}

interface OpcoesNotaas {
  modoOrg?: boolean
  projetos?: ProjetoNotaas[]
  ambienteProjeto?: number | Error
  emitir?: (dados: Parameters<ClienteNotaas['emitirNFe']>[0]) => RespostaEmissaoNotaas
  status?: (invoiceId: string, apiKey: string) => RespostaStatusNotaas
}

function notaasFalso(opcoes: OpcoesNotaas = {}) {
  const chamadas = {
    listarProjetos: 0,
    obterProjeto: [] as string[],
    criarProjeto: [] as unknown[],
    criarApiKeyProjeto: [] as Array<{ projetoId: string; nome: string }>,
    emitirNFe: [] as Array<Parameters<ClienteNotaas['emitirNFe']>[0]>,
    consultarStatusNFe: [] as Array<{ invoiceId: string; apiKey: string }>,
  }
  const modoOrg = opcoes.modoOrg ?? true
  const cliente: ClienteNotaas = {
    modoOrg,
    chaveProjetoDireta: modoOrg ? null : PROJECT_KEY,
    async listarProjetos() {
      chamadas.listarProjetos++
      if (!modoOrg) throw new ErroNotaas('credencial', 'A NotaaS recusou a credencial do servidor.', 401)
      return opcoes.projetos ?? []
    },
    async obterProjeto(id) {
      chamadas.obterProjeto.push(id)
      const amb = opcoes.ambienteProjeto ?? 2
      if (amb instanceof Error) throw amb
      return { id, ambiente: amb, name: 'proj', ativo: true }
    },
    async criarProjeto(dados) {
      chamadas.criarProjeto.push(dados)
      return { id: 'proj_fixture_001', cnpj: dados.cnpj, name: dados.name, ambiente: 2, ativo: true }
    },
    async criarApiKeyProjeto(projetoId, nome) {
      chamadas.criarApiKeyProjeto.push({ projetoId, nome })
      return { id: 'key_fixture_001', key: PROJECT_KEY }
    },
    async emitirNFe(dados) {
      chamadas.emitirNFe.push(dados)
      if (opcoes.emitir) return opcoes.emitir(dados)
      return { tipo: 'enfileirada', httpStatus: 202, invoiceId: INVOICE_ID, status: 'queued', idempotentReplay: false }
    },
    async consultarStatusNFe(invoiceId, apiKey) {
      chamadas.consultarStatusNFe.push({ invoiceId, apiKey })
      if (opcoes.status) return opcoes.status(invoiceId, apiKey)
      return {
        tipo: 'status',
        httpStatus: 200,
        invoiceId,
        status: 'issued',
        chaveAcesso: CHAVE,
        nProt: PROTOCOLO,
        qrcode: QRCODE,
        cStat: 100,
        xMotivo: 'Autorizado o uso da NF-e',
      }
    },
    async cancelarNFe(dados) {
      return { tipo: 'enfileirado', httpStatus: 202, invoiceId: dados.invoiceId, status: 'cancelling' }
    },
  }
  return { notaas: cliente, chamadas }
}

function requisicao(corpo: unknown, token: string | null = TOKEN, metodo = 'POST'): Request {
  return new Request('https://projeto.supabase.co/functions/v1/emissor-fiscal', {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: metodo === 'GET' || metodo === 'OPTIONS' ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  })
}

async function ler(resp: Response): Promise<Record<string, unknown>> {
  return (await resp.json()) as Record<string, unknown>
}

const CORPO_EMITIR = { acao: 'emitir', origem: 'venda', origem_id: VENDA_ID }

describe('emissor-fiscal — guardas HTTP, configuração e autenticação', () => {
  it('OPTIONS 204, método != POST 405 e sem chave/banco responde nao_configurado sem tocar na NotaaS', async () => {
    const { banco, chamadas } = bancoFalso()
    const handler = criarHandler({ notaas: null, banco })
    expect((await handler(requisicao(null, null, 'OPTIONS'))).status).toBe(204)
    expect((await handler(requisicao(null, TOKEN, 'GET'))).status).toBe(405)
    const r = await handler(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(200)
    expect(await ler(r)).toEqual(GOLDEN_NAO_CONFIGURADO)
    expect(chamadas.contexto).toHaveLength(0)

    const semBanco = criarHandler({ notaas: notaasFalso().notaas, banco: null })
    const r2 = await semBanco(requisicao(CORPO_EMITIR))
    expect(r2.status).toBe(200)
    expect(await ler(r2)).toEqual(GOLDEN_NAO_CONFIGURADO)
  })

  it('exige Bearer, JSON objeto e ação conhecida', async () => {
    const { banco } = bancoFalso()
    const handler = criarHandler({ notaas: notaasFalso().notaas, banco })
    expect((await handler(requisicao(CORPO_EMITIR, null))).status).toBe(401)
    expect((await handler(requisicao('[]'))).status).toBe(400)
    expect((await handler(requisicao({ acao: 'cancelar_tudo' }))).status).toBe(400)
    expect((await handler(requisicao({ acao: 'emitir', origem: 'venda', origem_id: 'nao-uuid' }))).status).toBe(400)
  })
})

describe('emissor-fiscal — dryRun de homologação (fixture)', () => {
  it('sem credencial, cria/reusa projeto de fixture em homologação, guarda só no cofre de fixture e valida sem emitir', async () => {
    const { banco, chamadas } = bancoFalso({ credencial: null })
    const { notaas, chamadas: nc } = notaasFalso({
      projetos: [{ id: 'proj_fixture_001', name: PROJETO_FIXTURE_DRYRUN.name, cnpj: PROJETO_FIXTURE_DRYRUN.cnpj, ativo: true }],
      emitir: () => DRYRUN_200,
    })
    const r = await criarHandler({ notaas, banco })(requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }))
    expect(r.status).toBe(200)
    const body = await ler(r)
    expect(body).toMatchObject({
      status: 'dry_run',
      dry_run: true,
      empresa_id: EMPRESA_ID,
      loja_id: LOJA_ID,
      projeto_id: 'proj_fixture_001',
      invoice_id: null,
      ready_to_emit: true,
      certificate_configured: false,
      csc_configured: true,
      fixture: true,
    })
    expect(body.warnings).toHaveLength(1)
    expect(JSON.stringify(body)).not.toContain(PROJECT_KEY)
    expect(JSON.stringify(body)).not.toContain(ORG_KEY)

    expect(chamadas.contextoLoja).toEqual([{ lojaId: LOJA_ID, token: TOKEN }])
    expect(chamadas.registrarSnapshot).toHaveLength(0)
    expect(chamadas.iniciarEmissao).toHaveLength(0)
    expect(chamadas.guardarInvoice).toHaveLength(0)
    expect(chamadas.registrarResultado).toHaveLength(0)
    expect(chamadas.salvarCredencial).toHaveLength(1)
    expect(chamadas.salvarCredencial[0]).toMatchObject({
      empresaId: EMPRESA_ID,
      lojaId: LOJA_ID,
      ambiente: 'homologacao',
      finalidade: 'fixture_homologacao',
      projetoExternoId: 'proj_fixture_001',
    })
    expect(nc.criarProjeto).toHaveLength(0)
    expect(nc.obterProjeto).toEqual(['proj_fixture_001'])
    expect(nc.criarApiKeyProjeto).toHaveLength(1)
    expect(nc.emitirNFe).toHaveLength(1)
    expect(nc.emitirNFe[0]).toMatchObject({
      payload: PAYLOAD_FIXTURE_DRYRUN,
      apiKey: PROJECT_KEY,
      dryRun: true,
      idempotencyKey: null,
    })
  })

  it('sem projeto de fixture existente cria o projeto explicitamente marcado em homologação (ambiente 2)', async () => {
    const { banco, chamadas } = bancoFalso({ credencial: null })
    const { notaas, chamadas: nc } = notaasFalso({ projetos: [], emitir: () => DRYRUN_200 })
    const r = await criarHandler({ notaas, banco })(requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }))
    expect(r.status).toBe(200)
    expect(nc.criarProjeto).toEqual([PROJETO_FIXTURE_DRYRUN])
    expect(chamadas.salvarCredencial[0].finalidade).toBe('fixture_homologacao')
  })

  it('em modo chave de projeto direta usa a chave do ambiente sem provisionar projeto nem gravar cofre', async () => {
    const { banco, chamadas } = bancoFalso({ credencial: null })
    const { notaas, chamadas: nc } = notaasFalso({ modoOrg: false, emitir: () => DRYRUN_200 })
    const r = await criarHandler({ notaas, banco })(requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }))
    expect(r.status).toBe(200)
    expect(nc.criarProjeto).toHaveLength(0)
    expect(nc.criarApiKeyProjeto).toHaveLength(0)
    expect(nc.emitirNFe[0].apiKey).toBe(PROJECT_KEY)
    expect(chamadas.salvarCredencial).toHaveLength(0)
  })

  it('bloqueia projeto que não está em homologação e valida vínculo empresa/loja', async () => {
    const { banco } = bancoFalso({ credencial: null })
    const { notaas, chamadas: nc } = notaasFalso({
      ambienteProjeto: 1,
      projetos: [{ id: 'proj_fixture_001', name: PROJETO_FIXTURE_DRYRUN.name, cnpj: PROJETO_FIXTURE_DRYRUN.cnpj, ativo: true }],
      emitir: () => DRYRUN_200,
    })
    const r = await criarHandler({ notaas, banco })(requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }))
    expect(r.status).toBe(502)
    expect(nc.emitirNFe).toHaveLength(0)

    const b2 = bancoFalso({ contextoLoja: contextoLoja({ empresa_id: '99999999-9999-4999-8999-999999999999' }) })
    const r2 = await criarHandler({ notaas: notaasFalso().notaas, banco: b2.banco })(
      requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }),
    )
    expect(r2.status).toBe(403)

    const r3 = await criarHandler({ notaas: notaasFalso().notaas, banco: banco })(
      requisicao({ acao: 'dry_run_fixture', empresa_id: 'x', loja_id: LOJA_ID }),
    )
    expect(r3.status).toBe(400)
  })

  it('rejeição do dryRun devolve erro explícito sem gravar venda', async () => {
    const { banco, chamadas } = bancoFalso({ credencial: { projeto_externo_id: 'proj_fixture_001', api_key: PROJECT_KEY } })
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'rejeitada', httpStatus: 422, mensagem: 'Emitente sem inscrição estadual no projeto de teste.' }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao({ acao: 'dry_run_fixture', empresa_id: EMPRESA_ID, loja_id: LOJA_ID }))
    expect(r.status).toBe(422)
    expect(await ler(r)).toMatchObject({ status: 'rejeitada', erro: 'Emitente sem inscrição estadual no projeto de teste.' })
    expect(chamadas.registrarResultado).toHaveLength(0)
    expect(chamadas.marcarEmissao).toHaveLength(0)
  })
})

describe('emissor-fiscal — emissão NFC-e de venda', () => {
  it('bloqueia cadastro incompleto e snapshot com pendência antes de qualquer chamada à NotaaS', async () => {
    const pend = ['Informe o CNPJ da loja.', 'Informe a inscrição municipal da loja (ou ISENTO).']
    const { banco, chamadas } = bancoFalso({
      contexto: contexto({ cadastro: { ...SNAPSHOT.cadastro!, situacao: 'pendente', obrigacoes_ativas: false, pendencias: pend } }),
    })
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(422)
    expect(await ler(r)).toMatchObject({
      erro: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.',
      pendencias: pend,
    })
    expect(nc.emitirNFe).toHaveLength(0)
    expect(chamadas.iniciarEmissao).toHaveLength(0)

    const b2 = bancoFalso({ snapshot: { ...structuredClone(SNAPSHOT), obrigacoes_ativas: false, pendencias: ['Classificação fiscal vencida.'] } })
    const n2 = notaasFalso()
    const r2 = await criarHandler({ notaas: n2.notaas, banco: b2.banco })(requisicao(CORPO_EMITIR))
    expect(r2.status).toBe(422)
    expect(await ler(r2)).toMatchObject({ pendencias: ['Classificação fiscal vencida.'] })
    expect(n2.chamadas.emitirNFe).toHaveLength(0)
  })

  it('bloqueia produção, venda/OS cancelada ou já emitida e OS fora do escopo P4', async () => {
    const casos: Array<{ ctx: ContextoEmissao; status: number; trecho: string }> = [
      { ctx: contexto({ cadastro: { ...SNAPSHOT.cadastro!, ambiente: 'producao' } }), status: 422, trecho: 'produção não está habilitada' },
      { ctx: contexto({ cancelada: true }), status: 409, trecho: 'cancelada' },
      { ctx: contexto({ ja_emitida: true, nfce_status: 'emitida' }), status: 409, trecho: 'já tem nota emitida' },
    ]
    for (const caso of casos) {
      const { banco, chamadas } = bancoFalso({ contexto: caso.ctx })
      const { notaas, chamadas: nc } = notaasFalso()
      const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
      expect(r.status, caso.trecho).toBe(caso.status)
      expect(String((await ler(r)).erro)).toContain(caso.trecho)
      expect(chamadas.registrarSnapshot).toHaveLength(0)
      expect(nc.emitirNFe).toHaveLength(0)
    }

    const os = bancoFalso({ contexto: contexto({ origem: 'os', origem_id: '66666666-6666-4666-8666-666666666666' }) })
    const nOs = notaasFalso()
    const rOs = await criarHandler({ notaas: nOs.notaas, banco: os.banco })(
      requisicao({ acao: 'emitir', origem: 'os', origem_id: '66666666-6666-4666-8666-666666666666' }),
    )
    expect(rOs.status).toBe(422)
    expect(String((await ler(rOs)).erro)).toContain('P6')
    expect(nOs.chamadas.emitirNFe).toHaveLength(0)
  })

  it('caminho feliz: snapshot → snapshot registrar/ler → payload → 202 pendente com invoiceId guardado', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    const body = await ler(r)
    expect(body).toEqual(GOLDEN_ENFILEIRADA)
    expect(chamadas.contexto).toEqual([{ origem: 'venda', origemId: VENDA_ID, token: TOKEN }])
    expect(chamadas.registrarSnapshot).toEqual([{ empresaId: EMPRESA_ID, origem: 'venda', origemId: VENDA_ID }])
    expect(chamadas.obterCredencial[0]).toMatchObject({ empresaId: EMPRESA_ID, lojaId: LOJA_ID, finalidade: 'loja' })
    const payloadEsperado = montarPayloadNFCe(SNAPSHOT)
    expect(chamadas.iniciarEmissao).toHaveLength(1)
    expect(chamadas.iniciarEmissao[0]).toMatchObject({
      empresaId: EMPRESA_ID,
      lojaId: LOJA_ID,
      origem: 'venda',
      origemId: VENDA_ID,
      idempotencyKey: `erp:venda:${VENDA_ID}:1`,
      payloadHash: await hashPayload(payloadEsperado),
      payload: payloadEsperado,
      ambiente: 'homologacao',
    })
    expect(nc.emitirNFe).toHaveLength(1)
    expect(nc.emitirNFe[0]).toMatchObject({
      payload: payloadEsperado,
      idempotencyKey: `erp:venda:${VENDA_ID}:1`,
      apiKey: PROJECT_KEY,
      dryRun: false,
    })
    expect(chamadas.guardarInvoice).toEqual([
      { empresaId: EMPRESA_ID, lojaId: LOJA_ID, idempotencyKey: `erp:venda:${VENDA_ID}:1`, invoiceId: INVOICE_ID },
    ])
  })

  it('sem credencial no cofre provisiona o projeto da loja (ambiente 2) e cria API key', async () => {
    const { banco, chamadas } = bancoFalso({ credencial: null })
    const { notaas, chamadas: nc } = notaasFalso({ projetos: [] })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    expect(nc.criarProjeto).toHaveLength(1)
    expect(nc.criarProjeto[0]).toMatchObject({
      name: 'Loja Teste',
      cnpj: '19131243000197',
      razaoSocial: 'EMPRESA TESTE LTDA',
      ambiente: 2,
      regimeTributario: '3',
      codigoMunicipio: '2918357',
      endereco: { logradouro: 'Rua Teste', numero: '100', uf: 'BA' },
    })
    expect(nc.criarApiKeyProjeto).toHaveLength(1)
    expect(chamadas.salvarCredencial[0]).toMatchObject({
      empresaId: EMPRESA_ID,
      lojaId: LOJA_ID,
      finalidade: 'loja',
      ambiente: 'homologacao',
      projetoExternoId: 'proj_fixture_001',
    })
  })

  it('sem endereço/UF na loja, o provisionamento não envia o campo endereco', async () => {
    const { banco } = bancoFalso({
      credencial: null,
      contexto: contexto({ loja_endereco: null, loja_uf: null, loja_cod_municipio_ibge: null }),
    })
    const { notaas, chamadas: nc } = notaasFalso({ projetos: [] })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    expect(nc.criarProjeto).toHaveLength(1)
    expect('endereco' in (nc.criarProjeto[0] as Record<string, unknown>)).toBe(false)
    expect('codigoMunicipio' in (nc.criarProjeto[0] as Record<string, unknown>)).toBe(false)
  })

  it('CEP da coluna loja_cep chega ao provisionamento mesmo quando o texto do endereço não tem CEP (fatia 1b)', async () => {
    const { banco } = bancoFalso({
      credencial: null,
      contexto: contexto({
        loja_endereco: 'Rua Teste, 100',
        loja_uf: 'BA',
        loja_cep: '44750000',
      }),
    })
    const { notaas, chamadas: nc } = notaasFalso({ projetos: [] })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    expect(nc.criarProjeto).toHaveLength(1)
    expect((nc.criarProjeto[0] as Record<string, unknown>).endereco).toEqual({
      logradouro: 'Rua Teste',
      numero: '100',
      uf: 'BA',
      cep: '44750000',
    })
  })

  it('dry_run:true numa venda real valida snapshot/payload na NotaaS sem criar tentativa nem gravar resultado', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas, chamadas: nc } = notaasFalso({ emitir: () => DRYRUN_200 })
    const r = await criarHandler({ notaas, banco })(requisicao({ ...CORPO_EMITIR, dry_run: true }))
    expect(r.status).toBe(200)
    expect(await ler(r)).toMatchObject({
      status: 'dry_run',
      dry_run: true,
      empresa_id: EMPRESA_ID,
      loja_id: LOJA_ID,
      origem: 'venda',
      origem_id: VENDA_ID,
      ready_to_emit: true,
      certificate_configured: false,
      csc_configured: true,
      fixture: false,
    })
    expect(nc.emitirNFe).toHaveLength(1)
    expect(nc.emitirNFe[0]).toMatchObject({
      payload: montarPayloadNFCe(SNAPSHOT),
      apiKey: PROJECT_KEY,
      dryRun: true,
      idempotencyKey: null,
    })
    expect(chamadas.iniciarEmissao).toHaveLength(0)
    expect(chamadas.guardarInvoice).toHaveLength(0)
    expect(chamadas.marcarEmissao).toHaveLength(0)
    expect(chamadas.registrarResultado).toHaveLength(0)
  })

  it('dry_run recusado pela NotaaS devolve 422 sem gravar tentativa/resultado', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'rejeitada', httpStatus: 422, mensagem: 'Emitente sem inscrição estadual no projeto.' }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao({ ...CORPO_EMITIR, dry_run: true }))
    expect(r.status).toBe(422)
    expect(await ler(r)).toMatchObject({ status: 'rejeitada', erro: 'Emitente sem inscrição estadual no projeto.' })
    expect(chamadas.iniciarEmissao).toHaveLength(0)
    expect(chamadas.registrarResultado).toHaveLength(0)
  })

  it('rejeição 422 da NotaaS devolve 200 rejeitada e marca a venda como erro', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'rejeitada', httpStatus: 422, mensagem: 'Rejeição 539: Duplicidade de NF-e' }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(200)
    expect(await ler(r)).toEqual(GOLDEN_REJEITADA)
    expect(chamadas.marcarEmissao).toEqual([
      {
        empresaId: EMPRESA_ID,
        lojaId: LOJA_ID,
        idempotencyKey: `erp:venda:${VENDA_ID}:1`,
        situacao: 'erro',
        mensagem: 'Rejeição 539: Duplicidade de NF-e',
      },
    ])
    expect(chamadas.guardarInvoice).toHaveLength(0)
  })

  it('conflito 409 da NotaaS marca conflito e devolve 409', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'conflito', httpStatus: 409, mensagem: 'Idempotency-Key já utilizada com payload diferente.' }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(409)
    expect(await ler(r)).toMatchObject({ status: 'conflito', erro: 'Idempotency-Key já utilizada com payload diferente.' })
    expect(chamadas.marcarEmissao[0]).toMatchObject({ situacao: 'conflito' })
  })

  it('timeout na NotaaS devolve 504 sem confirmação e marca envio incerto', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'tempo_esgotado', httpStatus: 0, mensagem: 'Tempo esgotado ao falar com a NotaaS.' }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(504)
    expect(await ler(r)).toMatchObject({ status: 'sem_confirmacao' })
    expect(chamadas.marcarEmissao[0]).toMatchObject({ situacao: 'enviando' })
    expect(chamadas.guardarInvoice).toHaveLength(0)
  })

  it('idempotência local: existente emitida/rejeitada/cancelada responde sem reenviar', async () => {
    for (const [situacao, status, extra] of [
      ['emitida', 200, { status: 'emitida', chave: CHAVE }],
      ['erro', 200, { status: 'rejeitada', motivo: 'Rejeição 539' }],
      ['cancelada', 200, { status: 'cancelada' }],
    ] as const) {
      const { banco } = bancoFalso({
        inicio: {
          acao: 'existente',
          id: 'emissao-1',
          situacao,
          invoice_id: INVOICE_ID,
          chave_acesso: CHAVE,
          protocolo: PROTOCOLO,
          qrcode: QRCODE,
          mensagem: situacao === 'erro' ? 'Rejeição 539' : null,
        },
      })
      const { notaas, chamadas: nc } = notaasFalso()
      const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
      expect(r.status).toBe(status)
      expect(await ler(r)).toMatchObject(extra)
      expect(nc.emitirNFe).toHaveLength(0)
    }
  })

  it('existente sem invoiceId (envio incerto) não reenvia; aguarda conciliação', async () => {
    const { banco } = bancoFalso({
      inicio: { acao: 'existente', id: 'emissao-1', situacao: 'enviando', invoice_id: null, mensagem: 'timeout anterior' },
    })
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    expect(await ler(r)).toMatchObject({ status: 'pendente', situacao: 'aguardando_conciliacao' })
    expect(nc.emitirNFe).toHaveLength(0)
    expect(nc.consultarStatusNFe).toHaveLength(0)
  })

  it('existente com invoiceId consulta o status antes de decidir: emitida aplica chave/QR/protocolo', async () => {
    const { banco, chamadas } = bancoFalso({
      inicio: { acao: 'existente', id: 'emissao-1', situacao: 'pendente', invoice_id: INVOICE_ID },
    })
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(200)
    expect(await ler(r)).toMatchObject({
      status: 'emitida',
      invoice_id: INVOICE_ID,
      chave: CHAVE,
      protocolo: PROTOCOLO,
      qrcode: QRCODE,
    })
    expect(nc.emitirNFe).toHaveLength(0)
    expect(nc.consultarStatusNFe).toEqual([{ invoiceId: INVOICE_ID, apiKey: PROJECT_KEY }])
    expect(chamadas.registrarResultado).toEqual([
      {
        eventoId: null,
        invoiceId: INVOICE_ID,
        status: 'emitida',
        chave: CHAVE,
        protocolo: PROTOCOLO,
        qrcode: QRCODE,
      },
    ])
  })

  it('existente com status pendente devolve 202 sem reenviar; status erro aplica rejeição', async () => {
    const base = { acao: 'existente', id: 'emissao-1', situacao: 'pendente', invoice_id: INVOICE_ID }
    const b1 = bancoFalso({ inicio: base })
    const n1 = notaasFalso({
      status: () => ({ tipo: 'status', httpStatus: 200, invoiceId: INVOICE_ID, status: 'processing' }),
    })
    const r1 = await criarHandler({ notaas: n1.notaas, banco: b1.banco })(requisicao(CORPO_EMITIR))
    expect(r1.status).toBe(202)
    expect(await ler(r1)).toMatchObject({ status: 'pendente', situacao: 'processing' })
    expect(n1.chamadas.emitirNFe).toHaveLength(0)

    const b2 = bancoFalso({ inicio: base })
    const n2 = notaasFalso({
      status: () => ({ tipo: 'status', httpStatus: 200, invoiceId: INVOICE_ID, status: 'error', mensagem: 'Rejeição 539: Duplicidade de NF-e' }),
    })
    const r2 = await criarHandler({ notaas: n2.notaas, banco: b2.banco })(requisicao(CORPO_EMITIR))
    expect(r2.status).toBe(200)
    expect(await ler(r2)).toMatchObject({ status: 'rejeitada', motivo: 'Rejeição 539: Duplicidade de NF-e' })
    expect(b2.chamadas.registrarResultado[0]).toMatchObject({ status: 'erro', mensagem: 'Rejeição 539: Duplicidade de NF-e' })
    expect(n2.chamadas.emitirNFe).toHaveLength(0)
  })

  it('conflito local de Idempotency-Key devolve 409 sem tocar na NotaaS', async () => {
    const { banco } = bancoFalso({
      inicio: { acao: 'conflito', id: 'emissao-1', situacao: 'enviando', mensagem: 'Idempotency-Key já usada com outro conteúdo para esta loja.' },
    })
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao({ ...CORPO_EMITIR, idempotency_key: 'minha-chave-valida-1' }))
    expect(r.status).toBe(409)
    expect(await ler(r)).toMatchObject({ status: 'conflito' })
    expect(nc.emitirNFe).toHaveLength(0)
  })

  it('Idempotency-Key inválida é recusada antes de provisionar credencial', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas, chamadas: nc } = notaasFalso()
    const r = await criarHandler({ notaas, banco })(requisicao({ ...CORPO_EMITIR, idempotency_key: 'curta' }))
    expect(r.status).toBe(400)
    expect(nc.emitirNFe).toHaveLength(0)
    expect(chamadas.iniciarEmissao).toHaveLength(0)
    expect(chamadas.obterCredencial).toHaveLength(0)
  })

  it('replay da NotaaS com invoiceId guarda o vínculo e devolve pendente', async () => {
    const { banco, chamadas } = bancoFalso()
    const { notaas } = notaasFalso({
      emitir: () => ({ tipo: 'replay', httpStatus: 200, invoiceId: INVOICE_ID, status: 'queued', idempotentReplay: true }),
    })
    const r = await criarHandler({ notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(202)
    expect(await ler(r)).toMatchObject({ status: 'pendente', invoice_id: INVOICE_ID, idempotent_replay: true })
    expect(chamadas.guardarInvoice).toHaveLength(1)
  })

  it('erro de banco 403/400 e erro de credencial são propagados sem detalhes internos', async () => {
    const { banco } = bancoFalso({ contexto: new ErroBanco(403, 'Sem permissão para emitir a nota fiscal deste documento.') })
    const r = await criarHandler({ notaas: notaasFalso().notaas, banco })(requisicao(CORPO_EMITIR))
    expect(r.status).toBe(403)
    expect(await ler(r)).toEqual({ erro: 'Sem permissão para emitir a nota fiscal deste documento.' })

    const { banco: b2 } = bancoFalso({ contexto: new ErroBanco(502, 'Não foi possível consultar o documento para emissão.') })
    const r2 = await criarHandler({ notaas: notaasFalso().notaas, banco: b2 })(requisicao(CORPO_EMITIR))
    expect(r2.status).toBe(502)
    expect(await ler(r2)).toEqual({ erro: 'Não foi possível consultar os dados fiscais agora. Tente novamente.' })

    const b3 = bancoFalso()
    const n3 = notaasFalso({
      emitir: () => ({ tipo: 'erro_credencial', httpStatus: 401, mensagem: 'A NotaaS recusou a credencial do servidor.' }),
    })
    const r3 = await criarHandler({ notaas: n3.notaas, banco: b3.banco })(requisicao(CORPO_EMITIR))
    expect(r3.status).toBe(502)
    const body3 = await ler(r3)
    expect(body3).toEqual({ status: 'erro_credencial', erro: 'A NotaaS recusou a credencial do servidor.' })
    expect(JSON.stringify(body3)).not.toContain(PROJECT_KEY)
    expect(b3.chamadas.marcarEmissao[0]).toMatchObject({ situacao: 'erro' })
  })
})
