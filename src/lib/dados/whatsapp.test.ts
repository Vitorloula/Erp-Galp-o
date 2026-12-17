import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consultaFalsa, type Chamada, type Manipulador, type Resposta } from '../../../test/supabase-falso'

const ambiente = vi.hoisted(() => {
  const valores = new Map<string, string>()
  ;(globalThis as unknown as { window: unknown }).window = {
    location: { origin: 'https://erp.teste', hash: '', href: 'https://erp.teste/painel' },
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (chave: string) => valores.get(chave) ?? null,
    setItem: (chave: string, valor: string) => { valores.set(chave, valor) },
    removeItem: (chave: string) => { valores.delete(chave) },
  }
  return { valores }
})

import * as whatsapp from './whatsapp'
import { sb } from './cliente'

describe('whatsapp - canais, conversas, mensagens e pedidos', () => {
  let fromHandler: Manipulador
  let rpcHandler: (nome: string, params: Record<string, unknown>) => Resposta
  let chamadas: Chamada[]

  beforeEach(() => {
    chamadas = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: null, error: null }
    }
    rpcHandler = () => ({ data: null, error: null })
    vi.spyOn(sb, 'from').mockImplementation((tabela: string) => consultaFalsa(tabela, chamada => {
      chamadas.push(chamada)
      return fromHandler(chamada)
    }))
    vi.spyOn(sb, 'rpc').mockImplementation((nome: string, params: Record<string, unknown>) => Promise.resolve(rpcHandler(nome, params)))
    vi.spyOn(sb.auth, 'getUser').mockResolvedValue({ data: { user: { id: 'u1' } }, error: null } as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('cria canal com valores padrão e traduz erro', async () => {
    fromHandler = () => ({
      data: { id: 'c1', empresa_id: 'e1', loja_id: 'l1', phone_number_id: null, modo: null, status: null, politica: null },
      error: null,
    })
    await expect(whatsapp.criarCanal('e1', 'l1', '123', 'api', { horario: '8h' })).resolves.toEqual({
      id: 'c1', empresa_id: 'e1', loja_id: 'l1', phone_number_id: null, modo: 'api', status: 'conectado', politica: {},
    })
    expect(chamadas[0]).toMatchObject({
      tabela: 'canais_whatsapp',
      tipo: 'insert',
      valores: { empresa_id: 'e1', loja_id: 'l1', phone_number_id: '123', modo: 'api', status: 'conectado', politica: { horario: '8h' } },
    })

    fromHandler = () => ({ data: null, error: { message: 'Falhou' } })
    await expect(whatsapp.criarCanal('e1', 'l1', '123', 'api', {})).rejects.toThrow('Falhou')
  })

  it('atualiza e remove canal, com erros', async () => {
    await whatsapp.atualizarCanal('c1', { status: 'desconectado', politica: { x: 1 } })
    expect(chamadas[0]).toMatchObject({ tabela: 'canais_whatsapp', tipo: 'update', valores: { status: 'desconectado', politica: { x: 1 } } })

    await whatsapp.removerCanal('c1')
    expect(chamadas).toEqual(expect.arrayContaining([
      expect.objectContaining({ tabela: 'canais_whatsapp', tipo: 'delete' }),
    ]))

    fromHandler = () => ({ data: null, error: { message: 'Falha update' } })
    await expect(whatsapp.atualizarCanal('c1', {})).rejects.toThrow('Falha update')
    await expect(whatsapp.removerCanal('c1')).rejects.toThrow('Falha update')
  })

  it('lista canais aplicando padrões e filtro de empresa', async () => {
    fromHandler = () => ({
      data: [
        { id: 1, empresa_id: 'e1', loja_id: 'l1', phone_number_id: '123', modo: 'coexistence', status: 'erro', politica: { a: 1 } },
        { id: 'c2', empresa_id: 'e1', loja_id: 'l2', phone_number_id: null, modo: null, status: null, politica: null },
      ],
      error: null,
    })
    await expect(whatsapp.listarCanais('e1')).resolves.toEqual([
      { id: '1', empresa_id: 'e1', loja_id: 'l1', phone_number_id: '123', modo: 'coexistence', status: 'erro', politica: { a: 1 } },
      { id: 'c2', empresa_id: 'e1', loja_id: 'l2', phone_number_id: null, modo: 'api', status: 'pendente', politica: {} },
    ])
    expect(chamadas[0]).toMatchObject({ tabela: 'canais_whatsapp', filtros: [{ coluna: 'empresa_id', valor: 'e1' }], ordens: [{ coluna: 'criado_em' }] })

    fromHandler = () => ({ data: null, error: { message: 'Sem canais' } })
    await expect(whatsapp.listarCanais('e1')).rejects.toThrow('Sem canais')
  })

  it('resume uso sem canais', async () => {
    fromHandler = () => ({ data: [], error: null })
    await expect(whatsapp.resumoUso('e1')).resolves.toEqual({
      dias: [],
      totais: { in: 0, out: 0, tokens: 0, custo: 0, pedidos: 0, conversas: 0, bot: 0, humano: 0, encerrada: 0 },
      topSemResposta: [],
    })
  })

  it('resume uso por dia, totais, conversas e top sem resposta', async () => {
    const hoje = new Date()
    // Mesma base do resumoUso (meia-noite local convertida em UTC): sem isso,
    // depois das 21h (UTC-3) o "hoje" em UTC já virou e o teste falhava.
    const dia = (offset: number) => {
      const d = new Date(hoje)
      d.setDate(d.getDate() - offset)
      d.setHours(0, 0, 0, 0)
      return d.toISOString().slice(0, 10)
    }
    fromHandler = chamada => {
      if (chamada.tabela === 'canais_whatsapp') return {
        data: [
          { id: 'c1', empresa_id: 'e1', loja_id: 'l1', modo: 'api', status: 'conectado', politica: {} },
          { id: 'c2', empresa_id: 'e1', loja_id: 'l2', modo: 'api', status: 'conectado', politica: {} },
        ],
        error: null,
      }
      if (chamada.tabela === 'whatsapp_conversas') {
        const filtro = chamada.filtros.find(f => f.coluna === 'canal_id')?.valor as string[] | undefined
        return {
          data: [
            { id: 'conv1', estado: 'bot', canal_id: 'c1' },
            { id: 'conv2', estado: 'humano', canal_id: 'c1' },
            { id: 'conv3', estado: 'encerrada', canal_id: 'c2' },
          ].filter(c => !filtro || filtro.includes(c.canal_id)),
          error: null,
        }
      }
      if (chamada.tabela === 'whatsapp_mensagens') return {
        data: [
          { conversa_id: 'conv1', direcao: 'in', texto: 'Quanto custa?', tokens_entrada: '10', tokens_saida: 5, custo_usd: '0.01', criado_em: `${dia(0)}T10:00:00` },
          { conversa_id: 'conv1', direcao: 'out', texto: 'Fale com um atendente', tokens_entrada: 1, tokens_saida: 2, custo_usd: 0.02, criado_em: `${dia(0)}T10:01:00` },
          { conversa_id: 'conv2', direcao: 'in', texto: 'Bom dia', tokens_entrada: 0, tokens_saida: 0, custo_usd: null, criado_em: `${dia(1)}T09:00:00` },
          { conversa_id: 'conv3', direcao: 'out', texto: 'ok', tokens_entrada: null, tokens_saida: null, custo_usd: null, criado_em: `${dia(1)}T09:00:00` },
          { conversa_id: 'conv1', direcao: 'in', texto: 'Fora do período', criado_em: '2020-01-01T00:00:00' },
        ],
        error: null,
      }
      if (chamada.tabela === 'pedidos') return {
        data: [
          { id: 'p1', criado_em: `${dia(0)}T12:00:00` },
          { id: 'p2', criado_em: '2020-01-01T00:00:00' },
        ],
        error: null,
      }
      return { data: null, error: null }
    }

    const r = await whatsapp.resumoUso('e1', 'l1', 2)
    expect(r.dias).toHaveLength(2)
    expect(r.dias[1]).toMatchObject({ dia: dia(0), in: 1, out: 1, tokens: 18, custo: 0.03, pedidos: 1 })
    expect(r.dias[0]).toMatchObject({ dia: dia(1), in: 1, out: 1, tokens: 0, custo: 0, pedidos: 0 })
    expect(r.totais).toEqual({ in: 2, out: 2, tokens: 18, custo: 0.03, pedidos: 1, conversas: 2, bot: 1, humano: 1, encerrada: 0 })
    expect(r.topSemResposta).toEqual(['Quanto custa?'])
    expect(chamadas.some(c => c.tabela === 'whatsapp_conversas' && c.filtros.some(f => f.coluna === 'canal_id' && Array.isArray(f.valor) && f.valor.includes('c1')))).toBe(true)
    expect(chamadas.some(c => c.tabela === 'pedidos' && c.filtros.some(f => f.coluna === 'loja_id' && f.valor === 'l1'))).toBe(true)
  })

  it('lista conversas com contato, canal, filtro de loja e preview', async () => {
    fromHandler = chamada => {
      if (chamada.tabela === 'canais_whatsapp') return { data: [{ id: 'c1', empresa_id: 'e1', loja_id: 'l1', modo: 'api', status: 'conectado', politica: {} }], error: null }
      if (chamada.tabela === 'whatsapp_conversas') return {
        data: [
          {
            id: 'conv1', canal_id: 'c1', contato_id: 'ct1', estado: 'humano', atualizado_em: '2026-12-01T10:00:00',
            whatsapp_contatos: { telefone_e164: '1199', nome_perfil: 'Ana' }, canais_whatsapp: { loja_id: 'l1' },
          },
          {
            id: 'conv2', canal_id: 'c9', contato_id: 'ct2', estado: null, atualizado_em: '2026-12-01T11:00:00',
            whatsapp_contatos: null, canais_whatsapp: null,
          },
          {
            id: 'conv3', canal_id: 'c1', contato_id: 'ct3', estado: 'bot', atualizado_em: '2026-12-01T12:00:00',
            whatsapp_contatos: { telefone_e164: '1188' }, canais_whatsapp: { loja_id: 'l2' },
          },
        ],
        error: null,
      }
      if (chamada.tabela === 'whatsapp_mensagens') return {
        data: [
          { conversa_id: 'conv1', texto: 'Última', criado_em: '2026-12-01T12:00:00' },
          { conversa_id: 'conv1', texto: 'Anterior', criado_em: '2026-12-01T11:00:00' },
          { conversa_id: 'conv3', texto: null, criado_em: '2026-12-01T12:00:00' },
        ],
        error: null,
      }
      return { data: null, error: null }
    }

    await expect(whatsapp.listarConversas('e1', 'l1')).resolves.toEqual([
      {
        id: 'conv1', canal_id: 'c1', contato_id: 'ct1', telefone: '1199', nome_perfil: 'Ana',
        estado: 'humano', atualizado_em: '2026-12-01T10:00:00', preview: 'Última',
      },
    ])
    expect(chamadas.find(c => c.tabela === 'whatsapp_conversas')).toMatchObject({ ordens: [{ coluna: 'atualizado_em' }], limite: 100 })

    fromHandler = chamada => chamada.tabela === 'canais_whatsapp'
      ? { data: [{ id: 'c1', empresa_id: 'e1', loja_id: 'l1', modo: 'api', status: 'conectado', politica: {} }], error: null }
      : { data: null, error: chamada.tabela === 'whatsapp_conversas' ? { message: 'Falha conversas' } : null }
    await expect(whatsapp.listarConversas('e1')).rejects.toThrow('Falha conversas')
  })

  it('lista conversas sem ids e sem canais', async () => {
    fromHandler = chamada => chamada.tabela === 'canais_whatsapp'
      ? { data: [], error: null }
      : { data: [{ id: 'conv1', canal_id: 'x', contato_id: 'ct', estado: 'bot', atualizado_em: '2026-12-01', whatsapp_contatos: null, canais_whatsapp: null }], error: null }
    await expect(whatsapp.listarConversas('e1')).resolves.toEqual([])
  })

  it('lista e traduz mensagens com padrões', async () => {
    fromHandler = () => ({
      data: [
        { id: 1, direcao: null, tipo: null, texto: null, criado_em: '2026-12-01T10:00:00' },
        { id: 'm2', direcao: 'out', tipo: 'image', texto: 'foto', criado_em: '2026-12-01T10:01:00' },
      ],
      error: null,
    })
    await expect(whatsapp.listarMensagens('conv1')).resolves.toEqual([
      { id: '1', direcao: 'in', tipo: 'text', texto: null, criado_em: '2026-12-01T10:00:00' },
      { id: 'm2', direcao: 'out', tipo: 'image', texto: 'foto', criado_em: '2026-12-01T10:01:00' },
    ])
    expect(chamadas[0]).toMatchObject({ tabela: 'whatsapp_mensagens', filtros: [{ coluna: 'conversa_id', valor: 'conv1' }], ordens: [{ coluna: 'criado_em' }] })

    fromHandler = () => ({ data: null, error: { message: 'Falha mensagens' } })
    await expect(whatsapp.listarMensagens('conv1')).rejects.toThrow('Falha mensagens')
  })

  it('pausa, retoma e encerra conversas, com erro', async () => {
    await whatsapp.pausarConversa('conv1')
    await whatsapp.retomarConversa('conv1')
    await whatsapp.encerrarConversa('conv1')
    expect(chamadas.map(c => c.valores)).toEqual(expect.arrayContaining([
      { estado: 'humano', atualizado_em: expect.any(String) },
      { estado: 'bot', atualizado_em: expect.any(String) },
      { estado: 'encerrada', atualizado_em: expect.any(String) },
    ]))
    expect(chamadas.every(c => c.tabela === 'whatsapp_conversas' && c.filtros[0].valor === 'conv1')).toBe(true)

    fromHandler = () => ({ data: null, error: { message: 'Falha conversa' } })
    await expect(whatsapp.pausarConversa('conv1')).rejects.toThrow('Falha conversa')
    await expect(whatsapp.retomarConversa('conv1')).rejects.toThrow('Falha conversa')
    await expect(whatsapp.encerrarConversa('conv1')).rejects.toThrow('Falha conversa')
  })

  it('lista pedidos com contato, itens, filtros e padrões', async () => {
    fromHandler = () => ({
      data: [
        {
          id: 'p1', numero: '12', status: null, retirada_ou_entrega: null, total_centavos: '5000', criado_em: '2026-12-01T10:00:00',
          whatsapp_contatos: { telefone_e164: '1199' },
          pedidos_itens: [{ nome_snapshot: 'Glifosato', qtd: '2', subtotal_centavos: '5000' }],
        },
        { id: 'p2', numero: 13, status: 'confirmado', retirada_ou_entrega: 'entrega', total_centavos: null, criado_em: '2026-12-02', whatsapp_contatos: null, pedidos_itens: null },
      ],
      error: null,
    })
    await expect(whatsapp.listarPedidos('e1', 'l1', 'aguardando_confirmacao')).resolves.toEqual([
      {
        id: 'p1', numero: 12, status: 'aguardando_confirmacao', retirada_ou_entrega: 'retirada', total_centavos: 5000,
        criado_em: '2026-12-01T10:00:00', contato_telefone: '1199', itens: [{ nome: 'Glifosato', qtd: 2, subtotal_centavos: 5000 }],
      },
      {
        id: 'p2', numero: 13, status: 'confirmado', retirada_ou_entrega: 'entrega', total_centavos: 0,
        criado_em: '2026-12-02', contato_telefone: null, itens: [],
      },
    ])
    expect(chamadas[0]).toMatchObject({
      tabela: 'pedidos',
      filtros: [
        { coluna: 'empresa_id', valor: 'e1' },
        { coluna: 'loja_id', valor: 'l1' },
        { coluna: 'status', valor: 'aguardando_confirmacao' },
      ],
      limite: 100,
    })

    fromHandler = () => ({ data: null, error: { message: 'Falha pedidos' } })
    await expect(whatsapp.listarPedidos('e1')).rejects.toThrow('Falha pedidos')
  })

  it('confirma pedido via RPC com empresa e usuário', async () => {
    fromHandler = chamada => chamada.tabela === 'pedidos' ? { data: { empresa_id: 'e1' }, error: null } : { data: null, error: null }
    await whatsapp.confirmarPedido('p1')
    expect(chamadas[0]).toMatchObject({ tabela: 'pedidos', filtros: [{ coluna: 'id', valor: 'p1' }], unico: 'single' })
    expect(sb.rpc).toHaveBeenCalledWith('confirmar_pedido', { p_empresa: 'e1', p_pedido: 'p1', p_usuario: 'u1' })

    rpcHandler = () => ({ data: null, error: { message: 'Falha confirmar' } })
    await expect(whatsapp.confirmarPedido('p1')).rejects.toThrow('Falha confirmar')
  })

  it('cancela pedido e trata erro', async () => {
    await whatsapp.cancelarPedido('p1', 'Cliente desistiu')
    expect(chamadas[0]).toMatchObject({
      tabela: 'pedidos',
      tipo: 'update',
      valores: { status: 'cancelado', observacao: 'Cliente desistiu' },
      filtros: [{ coluna: 'id', valor: 'p1' }],
    })

    fromHandler = () => ({ data: null, error: { message: 'Falha cancelar' } })
    await expect(whatsapp.cancelarPedido('p1', 'x')).rejects.toThrow('Falha cancelar')
  })
})
