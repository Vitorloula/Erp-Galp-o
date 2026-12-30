import { Banknote, Receipt, ShoppingCart, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { FilaNFCe, NFCE_STATUS } from '../components/FilaNFCe'
import { Paginacao } from '../components/Paginacao'
import { useToast } from '../components/Toast'
import { Aviso, Cabecalho, Carregando, Kpi, Modal, Segmentado, Vazio, cx } from '../components/ui'
import { useDados } from '../contexto/Dados'
import { useAtiva } from '../contexto/Empresa'
import { vendas as dados } from '../lib/dados'
import type { Caixa, ItemVenda, PagamentoVenda, Sessao, Venda } from '../lib/dados/vendas'
import { formatarData, formatarDataHora, formatarHora, formatarNumero, hojeISO } from '../lib/formato'
import { FISCAL_ATIVO } from '../lib/recursos'
import { paginar } from '../lib/paginacao'
import { PERIODOS, intervaloParaInstantes, intervaloRapido, type Intervalo, type PeriodoRapido } from '../lib/periodos'
import { NOME_FORMA, centavos, formatarReais, numeroVenda, type FormaPagamento } from '../pdv/venda'
import { cancelarNFCeDaVenda, emitirVendasPendentes } from '../lib/emissao'
import { criarEmissorNFCe } from '../lib/nfce'

const POR_PAGINA = 50

export function Vendas() {
  const { empresa, loja, pode } = useAtiva()
  const { versao, recarregar } = useDados()
  const [periodo, setPeriodo] = useState<PeriodoRapido>('hoje')
  const [personalizado, setPersonalizado] = useState<Intervalo>(() => intervaloRapido('7dias'))
  const [caixaId, setCaixaId] = useState('')
  const [aba, setAba] = useState<'vendas' | 'fila' | 'sessoes'>('vendas')
  const [caixas, setCaixas] = useState<Caixa[]>([])
  const [lista, setLista] = useState<Venda[] | null>(null)
  const [pagamentos, setPagamentos] = useState<(PagamentoVenda & { venda_id: string })[]>([])
  const [sessoes, setSessoes] = useState<Sessao[] | null>(null)
  const [erro, setErro] = useState('')
  const [aberta, setAberta] = useState<Venda | null>(null)
  const [emitindo, setEmitindo] = useState(false)
  const [msgEmitir, setMsgEmitir] = useState('')
  const [pagina, setPagina] = useState(1)
  const emissorConfigurado = useMemo(() => (FISCAL_ATIVO ? criarEmissorNFCe().configurado : false), [])
  // Gestão da fila (emitir pendentes, reemitir, resolver): só dono/gerente com assinatura gravável.
  const podeGerenciar = pode.cancelarVenda && pode.gravavel
  const intervalo = periodo === 'personalizado' ? personalizado : intervaloRapido(periodo)

  useEffect(() => {
    setPagina(1)
  }, [caixaId, intervalo.de, intervalo.ate])

  useEffect(() => {
    dados.listarCaixas(empresa.empresa_id, loja.id).then(setCaixas, () => {})
  }, [empresa.empresa_id, loja.id])

  useEffect(() => {
    let ativo = true
    const f = intervaloParaInstantes(intervalo)
    const filtro = { desde: f.desde!, ate: f.ate! }
    setErro('')
    Promise.all([dados.listarVendas(empresa.empresa_id, loja.id, filtro), dados.listarSessoes(empresa.empresa_id, loja.id, filtro)])
      .then(async ([v, s]) => {
        const p = await dados.pagamentosDasVendas(v.filter(x => x.status === 'concluida').map(x => x.id))
        if (!ativo) return
        setLista(v)
        setSessoes(s)
        setPagamentos(p)
      })
      .catch(e => ativo && setErro((e as Error).message))
    return () => {
      ativo = false
    }
  }, [empresa.empresa_id, loja.id, intervalo.de, intervalo.ate, versao])

  const numeroCaixa = useMemo(() => new Map(caixas.map(c => [c.id, c])), [caixas])
  const filtradas = useMemo(() => (lista ?? []).filter(v => !caixaId || v.caixa_id === caixaId), [lista, caixaId])
  const paginados = useMemo(() => paginar(filtradas, pagina, POR_PAGINA), [filtradas, pagina])
  const concluidas = filtradas.filter(v => v.status === 'concluida')
  const total = concluidas.reduce((s, v) => s + centavos(v.total), 0)
  const ids = new Set(concluidas.map(v => v.id))
  const trocos = concluidas.reduce((s, v) => s + centavos(v.troco), 0)
  const porForma = new Map<string, number>()
  for (const p of pagamentos) if (ids.has(p.venda_id)) porForma.set(p.forma, (porForma.get(p.forma) ?? 0) + centavos(p.valor))
  if (porForma.has('01')) porForma.set('01', porForma.get('01')! - trocos)

  const rotulo = (v: Venda) => numeroVenda(numeroCaixa.get(v.caixa_id)?.numero ?? 0, v.numero)

  async function emitirPendentes() {
    setEmitindo(true)
    setMsgEmitir('')
    try {
      const resultados = await emitirVendasPendentes(empresa.empresa_id, loja.id)
      const emitidas = resultados.filter(r => r.status === 'emitida').length
      const pendentes = resultados.filter(r => r.status === 'pendente').length
      const erros = resultados.filter(r => r.status === 'erro').length
      const naoConfigurado = resultados.find(r => r.status === 'nao_configurado')
      if (naoConfigurado) {
        setMsgEmitir(naoConfigurado.mensagem ?? 'Integração NFC-e não configurada no servidor.')
      } else if (!resultados.length) {
        setMsgEmitir('Nenhuma nota pendente para emitir.')
      } else {
        const partes = [`${emitidas} nota(s) emitida(s)`]
        if (pendentes) partes.push(`${pendentes} em processamento`)
        partes.push(`${erros} com erro`)
        setMsgEmitir(`${partes.join(', ')}.`)
      }
      // Quem grava o estado fiscal é o servidor; a tela relê a fila e as vendas.
      await recarregar()
    } catch (e) {
      setMsgEmitir((e as Error).message)
    } finally {
      setEmitindo(false)
    }
  }

  return (
    <div>
      <Cabecalho
        titulo="Vendas"
        subtitulo="Vendas dos caixas, já sincronizadas. As feitas sem internet aparecem quando o caixa se conecta."
        acoes={
          FISCAL_ATIVO && emissorConfigurado && podeGerenciar ? (
            <button type="button" className="btn btn-secundario" onClick={emitirPendentes} disabled={emitindo}>
              {emitindo ? 'Emitindo...' : 'Emitir notas pendentes'}
            </button>
          ) : undefined
        }
      />
      {FISCAL_ATIVO && msgEmitir && <Aviso tom="info">{msgEmitir}</Aviso>}
      <div className="mb-4 space-y-3">
        {aba !== 'fila' && (
          <>
            <div className="-mx-4 flex gap-2 rolagem-x overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
              {PERIODOS.filter(p => p.valor !== 'mesAnterior').map(p => (
                <button key={p.valor} onClick={() => setPeriodo(p.valor)} className={cx('chip', periodo === p.valor ? 'chip-ativo' : 'chip-inativo')}>
                  {p.nome}
                </button>
              ))}
            </div>
            {periodo === 'personalizado' && (
              <div className="grid grid-cols-2 gap-2 sm:max-w-md">
                <input type="date" className="campo" aria-label="De" value={personalizado.de} max={personalizado.ate} onChange={e => e.target.value && setPersonalizado(p => ({ ...p, de: e.target.value }))} />
                <input type="date" className="campo" aria-label="Até" value={personalizado.ate} min={personalizado.de} max={hojeISO()} onChange={e => e.target.value && setPersonalizado(p => ({ ...p, ate: e.target.value }))} />
              </div>
            )}
            {caixas.length > 1 && (
              <select className="campo sm:w-56" value={caixaId} onChange={e => setCaixaId(e.target.value)} aria-label="Caixa">
                <option value="">Todos os caixas</option>
                {caixas.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            )}
          </>
        )}
      </div>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!lista && !erro ? (
        <Carregando />
      ) : (
        <div className="space-y-5">
          {aba !== 'fila' && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi titulo="Vendido" valor={formatarReais(total)} icone={Banknote} tom="verde" />
              <Kpi titulo="Vendas" valor={concluidas.length} icone={ShoppingCart} />
              <Kpi titulo="Ticket médio" valor={formatarReais(concluidas.length ? Math.round(total / concluidas.length) : 0)} icone={Receipt} />
              <Kpi titulo="Canceladas" valor={filtradas.length - concluidas.length} icone={XCircle} tom={filtradas.length > concluidas.length ? 'amarelo' : 'neutro'} />
            </div>
          )}
          {aba !== 'fila' && porForma.size > 0 && (
            <div className="cartao flex flex-wrap gap-x-6 gap-y-2 p-4 text-sm" data-por-forma>
              {[...porForma].map(([f, v]) => (
                <span key={f}>
                  <span className="text-texto-2">{NOME_FORMA[f as FormaPagamento] ?? f}:</span> <strong className="tabular-nums">{formatarReais(v)}</strong>
                </span>
              ))}
            </div>
          )}
          <Segmentado
            valor={aba}
            aoMudar={setAba}
            className="sm:max-w-xs"
            opcoes={[
              { valor: 'vendas', rotulo: 'Vendas' },
              ...(FISCAL_ATIVO ? [{ valor: 'fila' as const, rotulo: 'Fila NFC-e' }] : []),
              { valor: 'sessoes', rotulo: 'Caixas' },
            ]}
          />
          {aba === 'vendas' ? (
            filtradas.length === 0 ? (
              <div className="cartao">
                <Vazio icone={ShoppingCart} titulo="Nenhuma venda no período">
                {pode.vender ? <Link to="/pdv" className="btn btn-primario">Abrir o caixa</Link> : <button type="button" className="btn btn-secundario" onClick={() => { setPeriodo('30dias'); setCaixaId('') }}>Ver últimos 30 dias</button>}
              </Vazio>
              </div>
            ) : (
              <>
                <div className="cartao divide-y divide-borda overflow-hidden">
                  {paginados.itens.map(v => (
                    <button key={v.id} data-venda={rotulo(v)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-chao" onClick={() => setAberta(v)}>
                      <div className="min-w-0 flex-1">
                        <p className={cx('font-semibold', v.status === 'cancelada' ? 'text-texto-3 line-through' : 'text-tinta')}>
                          {rotulo(v)} <span className="font-normal text-texto-2">· {numeroCaixa.get(v.caixa_id)?.nome}</span>
                        </p>
                        <p className="text-xs text-texto-2">
                          {periodo === 'hoje' ? formatarHora(v.ocorrido_em) : formatarDataHora(v.ocorrido_em)} · {v.operador_nome}
                          {v.status === 'cancelada' && ` · cancelada por ${v.cancelada_por_nome}`}
                          {v.relogio_suspeito && ' · horário corrigido'}
                        </p>
                      </div>
                      <span className="font-bold tabular-nums">{formatarReais(centavos(v.total))}</span>
                      {FISCAL_ATIVO && v.nfce_status !== 'pendente' && (
                        <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', NFCE_STATUS[v.nfce_status].classe)}>
                          {NFCE_STATUS[v.nfce_status].rotulo}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <Paginacao
                  pagina={paginados.pagina}
                  totalPaginas={paginados.totalPaginas}
                  primeiro={paginados.primeiro}
                  ultimo={paginados.ultimo}
                  total={paginados.total}
                  rotulo="vendas"
                  aoMudar={setPagina}
                />
              </>
            )
          ) : aba === 'fila' && FISCAL_ATIVO ? (
            <FilaNFCe
              empresaId={empresa.empresa_id}
              lojaId={loja.id}
              caixas={numeroCaixa}
              podeGerenciar={podeGerenciar}
              emissorConfigurado={emissorConfigurado}
            />
          ) : (
            <Sessoes sessoes={sessoes ?? []} caixas={numeroCaixa} podeVender={pode.vender} />
          )}
        </div>
      )}
      <DetalheVenda venda={aberta} rotulo={aberta ? rotulo(aberta) : ''} podeCancelar={pode.cancelarVenda && pode.gravavel} aoFechar={() => setAberta(null)} />
    </div>
  )
}

function Sessoes({ sessoes, caixas, podeVender }: { sessoes: Sessao[]; caixas: Map<string, Caixa>; podeVender: boolean }) {
  if (!sessoes.length)
    return (
      <div className="cartao">
        <Vazio icone={Banknote} titulo="Nenhuma sessão de caixa no período">
          {podeVender && <Link to="/pdv" className="btn btn-secundario">Abrir o caixa</Link>}
        </Vazio>
      </div>
    )
  return (
    <div className="cartao divide-y divide-borda overflow-hidden">
      {sessoes.map(s => {
        const dif = s.fechamento?.diferenca_dinheiro ?? 0
        return (
          <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-sessao={caixas.get(s.caixa_id)?.nome}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-tinta">
                {caixas.get(s.caixa_id)?.nome} · {s.operador_nome}
              </p>
              <p className="text-xs text-texto-2">
                Aberto {formatarDataHora(s.aberta_em)} com {formatarReais(centavos(s.valor_abertura))}
                {s.fechada_em ? ` · fechado ${formatarDataHora(s.fechada_em)}` : ' · aberto'}
              </p>
            </div>
            {s.fechamento && (
              <div className="text-right">
                <p className="text-xs text-texto-2">
                  Dinheiro: esperado {formatarReais(centavos(Number(s.fechamento.esperado['01'] ?? 0)))} · contado {formatarReais(centavos(Number(s.fechamento.contado['01'] ?? 0)))}
                </p>
                <p className={cx('font-semibold', dif < 0 ? 'text-erro' : dif > 0 ? 'text-alerta' : 'text-marca')}>
                  {dif === 0 ? 'Caixa conferido' : dif < 0 ? `Faltou ${formatarReais(centavos(-dif))}` : `Sobrou ${formatarReais(centavos(dif))}`}
                </p>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function DetalheVenda({ venda, rotulo, podeCancelar, aoFechar }: { venda: Venda | null; rotulo: string; podeCancelar: boolean; aoFechar: () => void }) {
  const toast = useToast()
  const { recarregar } = useDados()
  const [detalhe, setDetalhe] = useState<{ itens: ItemVenda[]; pagamentos: PagamentoVenda[] } | null>(null)
  const [cancelando, setCancelando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')

  useEffect(() => {
    setDetalhe(null)
    setCancelando(false)
    setMotivo('')
    setErro('')
    if (venda) dados.detalheDaVenda(venda.id).then(setDetalhe, e => setErro((e as Error).message))
  }, [venda])

  async function cancelar() {
    try {
      await dados.cancelarVenda(venda!.id, motivo)
      if (FISCAL_ATIVO) {
        try {
          await cancelarNFCeDaVenda(venda!.id, motivo)
        } catch (e) {
          console.warn('Falha ao cancelar a NFC-e:', e)
        }
      }
      toast.sucesso(`Venda ${rotulo} cancelada.`)
      await recarregar()
      aoFechar()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  return (
    <Modal aberto={!!venda} aoFechar={aoFechar} titulo={`Venda ${rotulo}`}>
      {venda && (
        <div className="space-y-4 text-sm">
          <p className="text-texto-2">
            {formatarDataHora(venda.ocorrido_em)} · {venda.operador_nome}
            {venda.status === 'cancelada' && (
              <span className="mt-1 block font-semibold text-erro">
                Cancelada em {formatarData(venda.cancelada_em)} por {venda.cancelada_por_nome}: {venda.motivo_cancelamento}
              </span>
            )}
          </p>
          {FISCAL_ATIVO && venda.nfce_status !== 'pendente' && (
            <div className="rounded-xl border border-borda bg-chao p-3 text-xs">
              <p className={cx('font-semibold', NFCE_STATUS[venda.nfce_status].classe.split(' ').find(c => c.startsWith('text-')))}>
                {NFCE_STATUS[venda.nfce_status].rotulo}
              </p>
              {venda.nfce_chave && <p className="mt-1 break-all font-mono text-texto-2">Chave: {venda.nfce_chave}</p>}
              {venda.nfce_qrcode && (
                <a className="mt-1 inline-block text-marca underline" href={venda.nfce_qrcode} target="_blank" rel="noreferrer">
                  Consultar nota (QR Code)
                </a>
              )}
              {venda.nfce_erro && (
                <div className="mt-2">
                  <p className="font-semibold text-erro">Motivo do erro</p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-texto-2">{venda.nfce_erro}</p>
                </div>
              )}
              {venda.nfce_resolucao && <p className="mt-1 text-texto-2">Resolvida: {venda.nfce_resolucao}</p>}
            </div>
          )}
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {!detalhe ? (
            <Carregando />
          ) : (
            <>
              <ul className="divide-y divide-borda">
                {detalhe.itens.map(i => (
                  <li key={i.id} className="flex justify-between gap-3 py-1.5">
                    <span>
                      {i.descricao}
                      <span className="block text-xs text-texto-2">
                        {formatarNumero(i.quantidade)} {i.unidade} × {formatarReais(centavos(i.preco_unitario))}
                        {i.desconto > 0 && ` · desconto ${formatarReais(centavos(i.desconto))}`}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatarReais(centavos(i.total))}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-0.5 border-t border-borda pt-2">
                <p className="flex justify-between text-base font-bold"><span>Total</span><span>{formatarReais(centavos(venda.total))}</span></p>
                {detalhe.pagamentos.map((p, k) => (
                  <p key={k} className="flex justify-between text-texto-2"><span>{NOME_FORMA[p.forma as FormaPagamento] ?? p.forma}</span><span>{formatarReais(centavos(p.valor))}</span></p>
                ))}
                {venda.troco > 0 && <p className="flex justify-between text-texto-2"><span>Troco</span><span>{formatarReais(centavos(venda.troco))}</span></p>}
              </div>
            </>
          )}
          {podeCancelar && venda.status === 'concluida' && (
            cancelando ? (
              <div className="space-y-2 rounded-xl bg-erro-fundo p-3">
                <label className="rotulo" htmlFor="motivo-cancelar">Motivo do cancelamento *</label>
                <input id="motivo-cancelar" className="campo" value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus />
                <button className="btn btn-perigo w-full" disabled={motivo.trim().length < 3} onClick={cancelar}>
                  Confirmar cancelamento (os itens voltam ao estoque)
                </button>
              </div>
            ) : (
              <button className="btn btn-secundario w-full text-erro" onClick={() => setCancelando(true)}>
                <XCircle className="size-4.5" /> Cancelar venda
              </button>
            )
          )}
        </div>
      )}
    </Modal>
  )
}
