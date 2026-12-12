import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ambiente = vi.hoisted(() => {
  ;(globalThis as unknown as { window: unknown }).window = {
    location: { origin: 'https://erp.teste', hash: '', href: 'https://erp.teste/admin' },
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }
  return {}
})

import * as admin from './cliente'
import { sb } from '../dados/cliente'

describe('cliente administrativo', () => {
  let rpc: ReturnType<typeof vi.fn>

  beforeEach(() => {
    rpc = vi.fn()
    vi.spyOn(sb, 'rpc').mockImplementation(rpc)
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('corr-1')
      .mockReturnValueOnce('corr-2')
    admin.novaCorrelacao()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('mantém e renova a correlação das operações', () => {
    expect(admin.correlacaoAtual()).toBe('corr-1')
    expect(admin.novaCorrelacao()).toBe('corr-2')
    expect(admin.correlacaoAtual()).toBe('corr-2')
  })

  it('usa a correlação atual em todas as chamadas administrativas', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await admin.adminVisaoGeral()
    expect(rpc).toHaveBeenCalledWith('admin_visao_geral', { p_correlacao: 'corr-1' })
  })

  it('lê o estado de super-admin sem quebrar quando a consulta falha', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null })
    await expect(admin.adminSouAdmin()).resolves.toBe(true)
    rpc.mockResolvedValueOnce({ data: null, error: null })
    await expect(admin.adminSouAdmin()).resolves.toBe(false)
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Falha' } })
    await expect(admin.adminSouAdmin()).resolves.toBe(false)
  })

  it('devolve listas vazias quando o banco não retorna dados', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(admin.adminVisaoGeral()).resolves.toEqual([])
    await expect(admin.adminLogListar()).resolves.toEqual([])
    await expect(admin.adminLogGrupos()).resolves.toEqual([])
    await expect(admin.adminAuditoriaListar()).resolves.toEqual([])
    await expect(admin.adminIncidenteListar()).resolves.toEqual([])
  })

  it('consulta empresa e incidente por id', async () => {
    rpc.mockResolvedValueOnce({ data: { id: 'e1' }, error: null })
    await expect(admin.adminVerEmpresa('e1')).resolves.toEqual({ id: 'e1' })
    rpc.mockResolvedValueOnce({ data: { id: 'i1' }, error: null })
    await expect(admin.adminIncidenteVer('i1')).resolves.toEqual({ id: 'i1' })
  })

  it('repassa filtros de logs e aplica os padrões', async () => {
    rpc.mockResolvedValue({ data: [{ id: 1 }], error: null })
    await admin.adminLogListar({ empresa: 'e1', usuario: 'u1', modulo: 'estoque', fingerprint: 'fp', gravidade: 'alta', status: 'aberto', de: '2026-01-01', ate: '2026-12-31', limite: 10 })
    expect(rpc).toHaveBeenLastCalledWith('admin_log_listar', {
      p_empresa: 'e1',
      p_usuario: 'u1',
      p_modulo: 'estoque',
      p_fingerprint: 'fp',
      p_gravidade: 'alta',
      p_status: 'aberto',
      p_de: '2026-01-01',
      p_ate: '2026-12-31',
      p_limite: 10,
      p_correlacao: 'corr-1',
    })

    await admin.adminLogListar()
    expect(rpc).toHaveBeenLastCalledWith('admin_log_listar', {
      p_empresa: null,
      p_usuario: null,
      p_modulo: null,
      p_fingerprint: null,
      p_gravidade: null,
      p_status: null,
      p_de: null,
      p_ate: null,
      p_limite: 200,
      p_correlacao: 'corr-1',
    })
  })

  it('repassa filtros de grupos, auditoria e incidentes', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await admin.adminLogGrupos({ empresa: 'e1', de: '2026-01-01', ate: '2026-02-01' })
    await admin.adminAuditoriaListar({ adminId: 'a1', de: '2026-01-01', ate: '2026-02-01', limite: 5 })
    await admin.adminIncidenteListar({ prioridade: 'alta', situacao: 'aberto', empresa: 'e1', de: '2026-01-01', ate: '2026-02-01' })

    expect(rpc.mock.calls.map(([nome]) => nome)).toEqual(['admin_log_grupos', 'admin_auditoria_listar', 'admin_incidente_listar'])
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_admin_id: 'a1', p_limite: 5, p_correlacao: 'corr-1' })
    expect(rpc.mock.calls[2][1]).toMatchObject({ p_prioridade: 'alta', p_situacao: 'aberto', p_empresa: 'e1' })
  })

  it('atualiza status, cria, atualiza, executa ação e recontar incidente', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await admin.adminLogStatus(1, 'resolvido', 'causa', 'sugestão')
    await admin.adminIncidenteCriarDeGrupo({ fingerprint: 'fp', titulo: 'Título', prioridade: 'alta', empresa: 'e1', descricao: 'Descrição' })
    await admin.adminIncidenteAtualizar({ id: 'i1', prioridade: 'baixa', situacao: 'resolvido', diagnostico: 'd', solucao: 's', titulo: 't', descricao: 'x' })
    await admin.adminIncidenteAcao('i1', 'reabrir', 'detalhe')
    await admin.adminIncidenteRecontar('i1')

    expect(rpc.mock.calls.map(([nome]) => nome)).toEqual([
      'admin_log_status',
      'admin_incidente_criar_de_grupo',
      'admin_incidente_atualizar',
      'admin_incidente_acao',
      'admin_incidente_recontar',
    ])
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_fingerprint: 'fp', p_titulo: 'Título', p_prioridade: 'alta', p_empresa: 'e1', p_descricao: 'Descrição' })
    expect(rpc.mock.calls[2][1]).toMatchObject({ p_id: 'i1', p_prioridade: 'baixa', p_situacao: 'resolvido', p_diagnostico: 'd', p_solucao_recomendada: 's' })
  })

  it('traduz acesso negado e erros comuns', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(admin.adminVisaoGeral()).rejects.toThrow('Sem acesso')
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    await expect(admin.adminVisaoGeral()).rejects.toThrow('Sem conexão com o servidor.')
  })
})
