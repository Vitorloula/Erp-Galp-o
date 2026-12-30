import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MENSAGEM_SEM_SESSAO,
  criarEmissorNFCe,
  emitirVenda,
  mapearErroEmissor,
  mapearRespostaCancelamento,
  mapearRespostaEmissao,
  montarDadosNFCe,
  serieNFCe,
  temSessaoSalva,
  type DadosNFCe,
  type EmissorNFCe,
} from './nfce'
import type { Produto } from './tipos'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  getSession: vi.fn(),
  configurado: true,
}))

vi.mock('./dados/cliente', () => ({
  get configurado() {
    return mocks.configurado
  },
  CHAVE_SESSAO: 'galpao-sessao',
  sb: {
    functions: { invoke: mocks.invoke },
    auth: { getSession: mocks.getSession },
  },
}))

const produto = (extra: Partial<Produto> = {}): Produto => ({
  id: 'p1', codigo_interno: 'P1', nome: 'Glifosato', categoria_id: null, unidade: 'L',
  conteudo_embalagem: null, estoque_minimo: null, preco_venda: null, custo_ultimo: null,
  ncm: null, cfop: null, cst_csosn: null, origem: null, unidade_tributavel: null, cest: null,
  classificacao_fiscal_id: null,
  rastreio: 'lote', pesavel: false, codigo_balanca: null, controla_estoque: true,
  fabricante: null, observacao: null, ativo: true, criado_em: '', codigos: [], ...extra,
})

const dadosBase: DadosNFCe = {
  vendaId: 'v1',
  numero: '01-000001',
  serie: '001',
  total: 10,
  emitidaEm: '2026-10-21',
  cpf: null,
  itens: [],
}

const sessaoSalva = () => ({ access_token: 'jwt-da-sessao', refresh_token: 'refresh', user: { id: 'u1' } })

let armazenamento: Map<string, string>

beforeEach(() => {
  mocks.invoke.mockReset()
  mocks.getSession.mockReset()
  mocks.configurado = true
  armazenamento = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => armazenamento.get(chave) ?? null,
    setItem: (chave: string, valor: string) => {
      armazenamento.set(chave, String(valor))
    },
    removeItem: (chave: string) => {
      armazenamento.delete(chave)
    },
    clear: () => armazenamento.clear(),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NFC-e', () => {
  it('serieNFCe: número do caixa vira a série com 3 dígitos', () => {
    expect(serieNFCe(1)).toBe('001')
    expect(serieNFCe(42)).toBe('042')
    expect(serieNFCe(999)).toBe('999')
  })

  it('montarDadosNFCe: monta a nota com série, total, CPF e itens fiscais', () => {
    const dados = montarDadosNFCe({
      vendaId: 'v1',
      numero: '02-000123',
      caixaNumero: 2,
      total: 25.9,
      emitidaEm: '2026-10-21',
      cpf: '529.982.247-25',
      itens: [{ produto: produto({ nome: 'Glifosato 480 SL', ncm: '38089199', cfop: '5102', cst_csosn: '102', origem: 0 }), quantidade: 1, valor: 25.9 }],
    })
    expect(dados.serie).toBe('002')
    expect(dados.total).toBe(25.9)
    expect(dados.cpf).toBe('529.982.247-25')
    expect(dados.itens[0]).toEqual({
      codigo: 'P1', nome: 'Glifosato 480 SL', ncm: '38089199', cfop: '5102', cst: '102', origem: 0,
      unidade: 'L', quantidade: 1, valor: 25.9,
    })
  })

  it('montarDadosNFCe: produto sem campos fiscais sai com null', () => {
    const dados = montarDadosNFCe({
      vendaId: 'v2', numero: '01-000001', caixaNumero: 1, total: 10, emitidaEm: '2026-10-21',
      itens: [{ produto: produto(), quantidade: 1, valor: 10 }],
    })
    expect(dados.itens[0].ncm).toBeNull()
    expect(dados.itens[0].cfop).toBeNull()
    expect(dados.itens[0].cst).toBeNull()
    expect(dados.itens[0].origem).toBeNull()
  })

  it('emitirVenda: repassa o resultado do emissor com o id da venda', async () => {
    const emissor: EmissorNFCe = {
      configurado: true,
      async emitir() { return { status: 'emitida', chave: '3526...', qrcode: 'https://consulta?p=3526' } },
      async cancelar() { return { status: 'cancelada' } },
    }
    const dados: DadosNFCe = montarDadosNFCe({ vendaId: 'v1', numero: '01-000001', caixaNumero: 1, total: 10, emitidaEm: '2026-10-21', itens: [] })
    const r = await emitirVenda(emissor, dados)
    expect(r.vendaId).toBe('v1')
    expect(r.status).toBe('emitida')
    expect(r.chave).toBe('3526...')
    expect(r.qrcode).toBe('https://consulta?p=3526')
  })

  it('emitirVenda: repassa pendente do emissor (202) e desligado (nao_configurado)', async () => {
    const pendente: EmissorNFCe = {
      configurado: true,
      async emitir() { return { status: 'pendente', mensagem: 'Aguardando a SEFAZ.' } },
      async cancelar() { return { status: 'cancelada' } },
    }
    await expect(emitirVenda(pendente, dadosBase)).resolves.toEqual({
      vendaId: 'v1', status: 'pendente', chave: undefined, qrcode: undefined, mensagem: 'Aguardando a SEFAZ.',
    })

    const desligado: EmissorNFCe = {
      configurado: false,
      async emitir() { return { status: 'nao_configurado', mensagem: 'NFC-e não configurada' } },
      async cancelar() { return { status: 'nao_configurado' } },
    }
    await expect(emitirVenda(desligado, dadosBase)).resolves.toMatchObject({ status: 'nao_configurado' })
  })
})

describe('mapeamento das respostas da Edge Function emissor-fiscal', () => {
  it('emitida devolve chave e QR Code', () => {
    expect(mapearRespostaEmissao({
      status: 'emitida',
      invoice_id: 'inv-1',
      chave: '35261212345678000199650010000001231000001234',
      protocolo: '135260000000001',
      qrcode: 'https://sefaz.example/consulta?p=3526',
    })).toEqual({
      status: 'emitida',
      chave: '35261212345678000199650010000001231000001234',
      qrcode: 'https://sefaz.example/consulta?p=3526',
    })
  })

  it('pendente (202) mantém a nota na fila com mensagem clara', () => {
    expect(mapearRespostaEmissao({ status: 'pendente', invoice_id: 'inv-1', situacao: 'queued' })).toEqual({
      status: 'pendente',
      mensagem: 'Nota enviada ao emissor. Aguardando confirmação da SEFAZ.',
    })
    expect(mapearRespostaEmissao({ status: 'pendente', mensagem: 'A tentativa anterior está sem confirmação da NotaaS.' })).toEqual({
      status: 'pendente',
      mensagem: 'A tentativa anterior está sem confirmação da NotaaS.',
    })
  })

  it('rejeitada vira erro com o motivo do servidor', () => {
    expect(mapearRespostaEmissao({ status: 'rejeitada', motivo: 'Rejeição 539: duplicidade de NF-e' })).toEqual({
      status: 'erro',
      mensagem: 'Rejeição 539: duplicidade de NF-e',
    })
  })

  it('nao_configurado e cancelada são reconhecidos', () => {
    expect(mapearRespostaEmissao({ status: 'nao_configurado', mensagem: 'Emissão fiscal não configurada no servidor.' })).toEqual({
      status: 'nao_configurado',
      mensagem: 'Emissão fiscal não configurada no servidor.',
    })
    expect(mapearRespostaEmissao({ status: 'cancelada', invoice_id: 'inv-1' })).toEqual({
      status: 'erro',
      mensagem: 'Esta venda já tem nota cancelada.',
    })
  })

  it('erro com pendências junta o motivo com cada pendência', () => {
    expect(mapearRespostaEmissao({
      erro: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.',
      pendencias: ['Informe o CNPJ da loja.', 'Informe a inscrição estadual (ou ISENTO).'],
    })).toEqual({
      status: 'erro',
      mensagem: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.\n• Informe o CNPJ da loja.\n• Informe a inscrição estadual (ou ISENTO).',
    })
  })

  it('resposta fora do contrato vira erro genérico', () => {
    expect(mapearRespostaEmissao(null)).toEqual({ status: 'erro', mensagem: 'O serviço de emissão respondeu em um formato inesperado.' })
    expect(mapearRespostaEmissao({ algo: 'estranho' })).toEqual({
      status: 'erro',
      mensagem: 'Não foi possível concluir a emissão fiscal agora. Tente novamente.',
    })
  })
})

describe('mapeamento dos erros do invoke', () => {
  it('corpo de erro HTTP usa a mensagem do servidor (com pendências)', () => {
    const corpo = { erro: 'Sem permissão para emitir a nota fiscal deste documento.', pendencias: ['Fale com o dono.'] }
    expect(mapearErroEmissor(new Error('http'), corpo, 403)).toEqual({
      status: 'erro',
      mensagem: 'Sem permissão para emitir a nota fiscal deste documento.\n• Fale com o dono.',
    })
  })

  it('401 sem corpo pede para entrar de novo e 403 sem corpo explica a permissão', () => {
    expect(mapearErroEmissor(new Error('x'), null, 401)).toEqual({ status: 'erro', mensagem: MENSAGEM_SEM_SESSAO })
    expect(mapearErroEmissor(new Error('x'), null, 403)).toEqual({
      status: 'erro',
      mensagem: 'Sem permissão para emitir a nota fiscal desta venda.',
    })
  })

  it('falha de rede, timeout e relay têm mensagens próprias e claras', () => {
    expect(mapearErroEmissor(new FunctionsFetchError(new TypeError('Failed to fetch')))).toEqual({
      status: 'erro',
      mensagem: 'Sem conexão com o servidor. Verifique a internet e tente novamente.',
    })
    const abort = new Error('Aborted')
    abort.name = 'AbortError'
    expect(mapearErroEmissor(new FunctionsFetchError(abort))).toEqual({
      status: 'erro',
      mensagem: 'Tempo esgotado ao falar com o serviço de emissão. Tente novamente.',
    })
    expect(mapearErroEmissor(new FunctionsRelayError({}))).toEqual({
      status: 'erro',
      mensagem: 'O serviço de emissão está indisponível agora. Tente novamente.',
    })
  })

  it('cancelamento reconhece a resposta e o erro do servidor', () => {
    expect(mapearRespostaCancelamento({ status: 'cancelada' })).toEqual({ status: 'cancelada' })
    expect(mapearRespostaCancelamento({ status: 'pendente' })).toEqual({ status: 'cancelada' })
    expect(mapearRespostaCancelamento({ status: 'nao_configurado', mensagem: 'Sem emissor' })).toEqual({
      status: 'nao_configurado',
      mensagem: 'Sem emissor',
    })
    expect(mapearRespostaCancelamento({ status: 'rejeitada', motivo: 'Fora do prazo' })).toEqual({
      status: 'erro',
      mensagem: 'Fora do prazo',
    })
  })
})

describe('criarEmissorNFCe (cliente real da Edge Function)', () => {
  it('sem sessão salva não fica configurado e não chama a rede', async () => {
    const emissor = criarEmissorNFCe()
    expect(emissor.configurado).toBe(false)
    expect(temSessaoSalva()).toBe(false)

    await expect(emissor.emitir(dadosBase)).resolves.toEqual({
      status: 'nao_configurado',
      mensagem: 'Integração NFC-e não configurada no servidor.',
    })
    await expect(emissor.cancelar('chave', 'motivo')).resolves.toEqual({
      status: 'nao_configurado',
      mensagem: 'Integração NFC-e não configurada no servidor.',
    })
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('sem Supabase configurado fica desligado mesmo com sessão no armazenamento', () => {
    mocks.configurado = false
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    expect(temSessaoSalva()).toBe(false)
    expect(criarEmissorNFCe().configurado).toBe(false)
  })

  it('com sessão salva fica configurado e emite chamando emissor-fiscal só com a origem da venda', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: sessaoSalva() }, error: null })
    mocks.invoke.mockResolvedValue({
      data: { status: 'emitida', invoice_id: 'inv-1', chave: '35261212345678000199650010000001231000001234', qrcode: 'https://sefaz.example/qr' },
      error: null,
      response: new Response('{}', { status: 200 }),
    })

    const emissor = criarEmissorNFCe()
    expect(emissor.configurado).toBe(true)
    await expect(emissor.emitir(dadosBase)).resolves.toEqual({
      status: 'emitida',
      chave: '35261212345678000199650010000001231000001234',
      qrcode: 'https://sefaz.example/qr',
    })

    expect(mocks.invoke).toHaveBeenCalledTimes(1)
    expect(mocks.invoke).toHaveBeenCalledWith('emissor-fiscal', {
      body: { acao: 'emitir', origem: 'venda', origem_id: 'v1' },
      timeout: 30_000,
    })
    // Nenhum segredo/valor fiscal na chamada do cliente: o servidor lê o snapshot.
    const enviado = JSON.stringify(mocks.invoke.mock.calls[0])
    expect(enviado).not.toMatch(/ntaas|api_key|chave|senha|token/i)
  })

  it('sessão salva mas expirada (getSession sem sessão) devolve erro claro sem chamar a função', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null })

    const emissor = criarEmissorNFCe()
    expect(emissor.configurado).toBe(true)
    await expect(emissor.emitir(dadosBase)).resolves.toEqual({ status: 'erro', mensagem: MENSAGEM_SEM_SESSAO })
    await expect(emissor.cancelar('chave', 'motivo')).resolves.toEqual({ status: 'erro', mensagem: MENSAGEM_SEM_SESSAO })
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('erro HTTP da Edge Function vira erro com motivo e pendências', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: sessaoSalva() }, error: null })
    const corpo = {
      status: 'rejeitada',
      erro: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.',
      pendencias: ['Informe o CNPJ da loja.'],
    }
    const resposta = new Response(JSON.stringify(corpo), { status: 422, headers: { 'Content-Type': 'application/json' } })
    mocks.invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(resposta), response: resposta })

    await expect(criarEmissorNFCe().emitir(dadosBase)).resolves.toEqual({
      status: 'erro',
      mensagem: 'Cadastro fiscal da loja incompleto: complete o cadastro antes de emitir.\n• Informe o CNPJ da loja.',
    })
  })

  it('cancelar envia acao cancelar com chave e motivo e explica quando o servidor ainda não tem a ação', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: sessaoSalva() }, error: null })
    const resposta = new Response(JSON.stringify({ erro: 'Ação não disponível nesta etapa.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
    mocks.invoke.mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(resposta), response: resposta })
    mocks.invoke.mockResolvedValueOnce({
      data: { status: 'cancelada' },
      error: null,
      response: new Response('{}', { status: 200 }),
    })

    const emissor = criarEmissorNFCe()
    await expect(emissor.cancelar('35261212345678000199650010000001231000001234', 'Cancelamento de teste')).resolves.toEqual({
      status: 'erro',
      mensagem: 'O cancelamento de NFC-e ainda não está disponível no servidor.',
    })
    expect(mocks.invoke).toHaveBeenLastCalledWith('emissor-fiscal', {
      body: {
        acao: 'cancelar',
        chave: '35261212345678000199650010000001231000001234',
        motivo: 'Cancelamento de teste',
      },
      timeout: 30_000,
    })

    await expect(emissor.cancelar('35261212345678000199650010000001231000001234', 'Cancelamento de teste')).resolves.toEqual({ status: 'cancelada' })
    expect(mocks.invoke).toHaveBeenCalledTimes(2)
  })

  it('cancelar exige chave e motivo antes de chamar a rede', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: sessaoSalva() }, error: null })
    const emissor = criarEmissorNFCe()
    await expect(emissor.cancelar('  ', 'motivo')).resolves.toEqual({ status: 'erro', mensagem: 'Informe a chave da nota para cancelar.' })
    await expect(emissor.cancelar('chave', '   ')).resolves.toEqual({ status: 'erro', mensagem: 'Informe o motivo do cancelamento.' })
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('nao_configurado vindo do servidor é repassado com a mensagem dele', async () => {
    armazenamento.set('galpao-sessao', JSON.stringify(sessaoSalva()))
    mocks.getSession.mockResolvedValue({ data: { session: sessaoSalva() }, error: null })
    mocks.invoke.mockResolvedValue({
      data: { status: 'nao_configurado', mensagem: 'Emissão fiscal não configurada no servidor.' },
      error: null,
      response: new Response('{}', { status: 200 }),
    })
    await expect(criarEmissorNFCe().emitir(dadosBase)).resolves.toEqual({
      status: 'nao_configurado',
      mensagem: 'Emissão fiscal não configurada no servidor.',
    })
  })
})
