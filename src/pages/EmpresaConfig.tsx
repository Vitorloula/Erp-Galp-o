import { Building2, CircleCheck, CreditCard, Download, Monitor, OctagonAlert, Pencil, Plus, ShieldCheck, SlidersHorizontal, Store } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../components/Toast'
import { Aviso, Cabecalho, Carregando, Modal, Nota, Segmentado, cx } from '../components/ui'
import { useAtiva } from '../contexto/Empresa'
import { empresas, fiscal, lgpd, vendas as dadosVendas } from '../lib/dados'
import type { AmbienteFiscal, PoliticaEmissao } from '../lib/dados/fiscal'
import type { Caixa } from '../lib/dados/vendas'
import { chipsResumo, type ChipResumo } from '../lib/empresa-resumo'
import { REGIMES, VIGENCIA_PADRAO, nomeRegime, type Crt } from '../lib/fiscal'
import {
  OPCOES_CERTIFICADO,
  OPCOES_REGIME_IBS_CBS,
  errosCadastroLocal,
  formatarCnpj,
  type CertificadoOuProcuracao,
  type RegimeIbsCbs,
} from '../lib/fiscal-cadastro'
import { formatarData } from '../lib/formato'
import { NOME_PAPEL } from '../lib/permissoes'
import { FISCAL_ATIVO } from '../lib/recursos'
import { baixarArquivo } from '../lib/relatorio'
import type { CadastroFiscalLoja, ConfigEmpresa, DadosEmpresa, Loja, Vinculo } from '../lib/tipos'
import { SEGMENTOS } from './BoasVindas'

const ESTADO: Record<Vinculo['estado'], { texto: string; classe: string }> = {
  ativa: { texto: 'Em dia', classe: 'bg-emerald-50 text-marca-escura' },
  atrasada: { texto: 'Em atraso (carência)', classe: 'bg-amber-100 text-amber-900' },
  somente_leitura: { texto: 'Vencida: somente consulta', classe: 'bg-red-100 text-red-800' },
  suspensa: { texto: 'Suspensa', classe: 'bg-red-100 text-red-800' },
  cancelada: { texto: 'Cancelada', classe: 'bg-slate-200 text-slate-700' },
}

/** Grupos da tela (ordem = ordem visual e da navegação): âncoras de rolagem, nunca abas. */
const GRUPOS = [
  { id: 'grupo-empresa', rotulo: 'Empresa', titulo: 'Empresa e dados' },
  { id: 'grupo-lojas', rotulo: 'Lojas e fiscal', titulo: 'Lojas e fiscal' },
  { id: 'grupo-operacao', rotulo: 'Operação', titulo: 'Operação' },
  { id: 'grupo-conta', rotulo: 'Plano e conta', titulo: 'Plano e conta' },
] as const

type GrupoId = (typeof GRUPOS)[number]['id']

const OPCOES_GRUPOS = GRUPOS.map(g => ({ valor: g.id, rotulo: g.rotulo }))

const CLASSE_GRUPO =
  'scroll-mt-28 space-y-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-letreiro focus-visible:ring-offset-2'

const CLASSE_TOM_CHIP: Record<ChipResumo['tom'], string> = {
  neutro: '',
  verde: 'border-emerald-200 bg-emerald-50 text-marca-escura hover:bg-emerald-50',
  ambar: 'border-amber-200 bg-amber-100 text-amber-900 hover:bg-amber-100',
}

function IconeDoChip({ chip }: { chip: ChipResumo }) {
  const classe = 'size-4 shrink-0'
  if (chip.id === 'lojas') return <Store className={classe} aria-hidden />
  if (chip.id === 'caixas') return <Monitor className={classe} aria-hidden />
  if (chip.tom === 'verde') return <CircleCheck className={classe} aria-hidden />
  if (chip.tom === 'ambar') return <OctagonAlert className={classe} aria-hidden />
  return <ShieldCheck className={classe} aria-hidden />
}

export function EmpresaConfig() {
  const { empresa, pode, recarregar } = useAtiva()
  const toast = useToast()
  const [dados, setDados] = useState<DadosEmpresa | null>(null)
  const [todasLojas, setTodasLojas] = useState<Loja[] | null>(null)
  const [cadastros, setCadastros] = useState<CadastroFiscalLoja[] | null>(null)
  const [erroCarga, setErroCarga] = useState('')
  const [caixas, setCaixas] = useState<Caixa[] | null>(null)
  const [erroCaixas, setErroCaixas] = useState('')
  const [grupoAtivo, setGrupoAtivo] = useState<GrupoId>('grupo-empresa')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [baixandoDados, setBaixandoDados] = useState(false)
  const [lojaEditando, setLojaEditando] = useState<Partial<Loja> | null>(null)
  // Grupo escolhido num salto da navegação: realinhado se o layout mudar durante a rolagem.
  const destinoRef = useRef<GrupoId | null>(null)
  const limparDestinoRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    empresas.dadosEmpresa(empresa.empresa_id).then(setDados, e => setErro((e as Error).message))
    empresas.listarLojas(empresa.empresa_id).then(setTodasLojas, e => setErro((e as Error).message))
  }, [empresa.empresa_id])

  const carregarCadastros = useCallback(async () => {
    setErroCarga('')
    try {
      setCadastros(await fiscal.cadastroLoja(empresa.empresa_id))
    } catch {
      setErroCarga('Não foi possível carregar o cadastro fiscal. Tente novamente.')
    }
  }, [empresa.empresa_id])

  // A view do cadastro fiscal recarrega quando a empresa muda e quando a lista de
  // lojas é atualizada (loja recém-criada precisa aparecer com as pendências dela).
  useEffect(() => {
    if (todasLojas) carregarCadastros()
  }, [todasLojas, carregarCadastros])

  const carregarCaixas = useCallback(async () => {
    try {
      setCaixas(await dadosVendas.listarCaixas(empresa.empresa_id))
      setErroCaixas('')
    } catch (e) {
      setErroCaixas((e as Error).message)
    }
  }, [empresa.empresa_id])

  useEffect(() => {
    carregarCaixas()
  }, [carregarCaixas])

  // Indicador do grupo ativo conforme a rolagem. Sem IntersectionObserver (ex.:
  // jsdom dos testes unitários), o indicador fica no primeiro grupo e os botões
  // continuam navegando normalmente.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const elementos = GRUPOS.map(g => document.getElementById(g.id)).filter((el): el is HTMLElement => el !== null)
    if (elementos.length === 0) return
    const calcular = () => {
      const naBase = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      if (naBase) {
        setGrupoAtivo(GRUPOS[GRUPOS.length - 1].id)
        return
      }
      const linha = Math.min(260, Math.max(140, window.innerHeight * 0.35))
      let atual: GrupoId = GRUPOS[0].id
      for (const g of GRUPOS) {
        const el = document.getElementById(g.id)
        if (el && el.getBoundingClientRect().top <= linha) atual = g.id
      }
      setGrupoAtivo(atual)
    }
    const observador = new IntersectionObserver(calcular, { rootMargin: '-96px 0px -55% 0px', threshold: [0, 0.25, 0.5, 1] })
    elementos.forEach(el => observador.observe(el))
    window.addEventListener('scroll', calcular, { passive: true })
    window.addEventListener('resize', calcular)
    calcular()

    // T-061: o conteúdo acima dos grupos carrega depois do primeiro quadro (lojas,
    // cadastro e conferência fiscal). Se a altura mudar no meio de um salto da
    // navegação, o grupo escolhido sai do lugar e o indicador cairia no grupo
    // anterior; por isso o alvo é realinhado até o layout assentar.
    const linhaDeLeitura = () => Math.min(260, Math.max(140, window.innerHeight * 0.35))
    const naBase = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
    const aoInteragir = () => {
      destinoRef.current = null
      window.clearTimeout(limparDestinoRef.current)
    }
    const observadorTamanho =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            const alvo = destinoRef.current
            if (!alvo) return
            const el = document.getElementById(alvo)
            if (!el) return
            if (el.getBoundingClientRect().top <= linhaDeLeitura() + 2) return
            if (naBase()) return
            if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' })
          })
        : null
    const pai = elementos[0].parentElement
    if (observadorTamanho && pai) observadorTamanho.observe(pai)
    window.addEventListener('wheel', aoInteragir, { passive: true })
    window.addEventListener('touchstart', aoInteragir, { passive: true })
    window.addEventListener('keydown', aoInteragir)
    window.addEventListener('pointerdown', aoInteragir)
    return () => {
      observador.disconnect()
      observadorTamanho?.disconnect()
      window.removeEventListener('scroll', calcular)
      window.removeEventListener('resize', calcular)
      window.removeEventListener('wheel', aoInteragir)
      window.removeEventListener('touchstart', aoInteragir)
      window.removeEventListener('keydown', aoInteragir)
      window.removeEventListener('pointerdown', aoInteragir)
      window.clearTimeout(limparDestinoRef.current)
    }
  }, [])

  // Link direto com âncora (/empresa#cadastro-fiscal): depois que a tela monta
  // (e o Layout zera a rolagem do pathname), posiciona a âncora com o offset do scroll-mt.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (!id) return
    const quadro = requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(quadro)
  }, [])

  function irParaGrupo(id: GrupoId) {
    setGrupoAtivo(id)
    const el = document.getElementById(id)
    if (!el) return
    const reduzir = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'start' })
    if (typeof el.focus === 'function') el.focus({ preventScroll: true })
    // O destino fica armado por 2 s para o observador de tamanho realinhar o
    // salto se o conteúdo assíncrono mudar a altura; interação manual cancela.
    destinoRef.current = id
    window.clearTimeout(limparDestinoRef.current)
    limparDestinoRef.current = window.setTimeout(() => {
      destinoRef.current = null
    }, 2000)
  }

  async function salvarDados(e: React.FormEvent) {
    e.preventDefault()
    if (!dados) return
    setSalvando(true)
    try {
      await empresas.salvarEmpresa(empresa.empresa_id, dados)
      await recarregar()
      toast.sucesso('Dados da empresa salvos.')
    } catch (er) {
      toast.erro((er as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  async function baixarDados() {
    setBaixandoDados(true)
    try {
      const arquivo = await lgpd.exportarDadosEmpresa(empresa.empresa_id)
      baixarArquivo(
        new Blob([JSON.stringify(arquivo, null, 2)], { type: 'application/json;charset=utf-8' }),
        `dados-empresa-${new Date().toISOString().slice(0, 10)}.json`,
      )
      toast.sucesso('Exportação de dados gerada.')
    } catch (er) {
      toast.erro((er as Error).message)
    } finally {
      setBaixandoDados(false)
    }
  }

  const limite = empresa.status === 'trial' ? empresa.trial_ate : empresa.pago_ate
  const segmento = SEGMENTOS.find(s => s.valor === empresa.segmento)
  const chips = chipsResumo({ lojas: todasLojas, cadastros, caixas })
  const rotuloDoGrupo = (id: ChipResumo['alvo']) => GRUPOS.find(g => g.id === id)?.rotulo ?? ''

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Cabecalho titulo="Empresa" subtitulo={`${segmento?.nome ?? ''} · seu acesso: ${NOME_PAPEL[empresa.papel]}`} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <section className="cartao p-3" aria-label="Resumo da empresa">
        <div className="flex flex-wrap gap-2">
          {chips.map(c => (
            <button
              key={c.id}
              type="button"
              className={cx('chip chip-inativo min-h-[44px] sm:min-h-0', CLASSE_TOM_CHIP[c.tom])}
              aria-label={`Ir para ${rotuloDoGrupo(c.alvo)}`}
              onClick={() => irParaGrupo(c.alvo)}
            >
              <IconeDoChip chip={c} />
              {c.rotulo}
            </button>
          ))}
        </div>
      </section>

      <nav aria-label="Seções da empresa" className="z-30 rounded-2xl bg-white/95 p-1 backdrop-blur lg:sticky lg:top-4">
        <Segmentado opcoes={OPCOES_GRUPOS} valor={grupoAtivo} aoMudar={irParaGrupo} rolavel />
      </nav>

      <section id="grupo-empresa" aria-labelledby="grupo-empresa-titulo" tabIndex={-1} className={CLASSE_GRUPO}>
        <p id="grupo-empresa-titulo" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Empresa e dados</p>
        <div className="space-y-4">
          <section className="cartao p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><Building2 className="size-5 text-marca" /> Dados da empresa</h2>
            {!dados ? (
              <Carregando />
            ) : (
              <form onSubmit={salvarDados} className="space-y-3">
                <fieldset disabled={!pode.gerenciarEmpresa} className="space-y-3">
                  <div>
                    <label className="rotulo" htmlFor="e-nome">Nome *</label>
                    <input id="e-nome" className="campo" value={dados.nome} onChange={e => setDados({ ...dados, nome: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="rotulo" htmlFor="e-razao">Razão social</label>
                      <input id="e-razao" className="campo" value={dados.razao_social ?? ''} onChange={e => setDados({ ...dados, razao_social: e.target.value })} />
                    </div>
                    <div>
                      <label className="rotulo" htmlFor="e-doc">CNPJ ou CPF</label>
                      <input id="e-doc" className="campo" inputMode="numeric" value={dados.documento ?? ''} onChange={e => setDados({ ...dados, documento: e.target.value })} />
                    </div>
                  </div>
                </fieldset>
                {pode.gerenciarEmpresa ? (
                  <button className="btn btn-primario" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar dados'}</button>
                ) : (
                  <p className="text-xs text-slate-500">Somente o dono altera os dados da empresa.</p>
                )}
              </form>
            )}
          </section>
        </div>
      </section>

      <section id="grupo-lojas" aria-labelledby="grupo-lojas-titulo" tabIndex={-1} className={CLASSE_GRUPO}>
        <p id="grupo-lojas-titulo" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lojas e fiscal</p>
        <div className="space-y-4">
          <section className="cartao p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Store className="size-5 text-marca" /> Lojas</h2>
              {pode.gerenciarEmpresa && pode.gravavel && (
                <button className="btn btn-secundario px-3 py-1.5 text-sm" onClick={() => setLojaEditando({ nome: '', ativo: true })}>
                  <Plus className="size-4" /> Nova loja
                </button>
              )}
            </div>
            {!todasLojas ? (
              <Carregando />
            ) : (
              <ul className="divide-y divide-slate-100">
                {todasLojas.map(l => (
                  <li key={l.id} className={cx('flex items-center gap-3 py-2.5', !l.ativo && 'opacity-55')}>
                    <Store className="size-4.5 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-800">
                        {l.nome} {!l.ativo && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-600">inativa</span>}
                      </p>
                      {(l.endereco || l.uf || l.cnpj) && (
                        <p className="truncate text-xs text-slate-500">
                          {[l.cnpj ? `CNPJ ${l.cnpj}` : null, l.endereco, l.uf].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                    {pode.gerenciarEmpresa && (
                      <button className="btn btn-fantasma p-1.5" onClick={() => setLojaEditando(l)} aria-label={`Editar ${l.nome}`}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <CadastroFiscalLoja
            empresaId={empresa.empresa_id}
            lojas={todasLojas}
            cadastros={cadastros}
            erroCarga={erroCarga}
            recarregarCadastros={carregarCadastros}
            aoAtualizar={async () => {
              setTodasLojas(await empresas.listarLojas(empresa.empresa_id))
              await recarregar()
            }}
          />

          {FISCAL_ATIVO && (
            <FiscalLoja
              lojas={todasLojas}
              aoSalvar={async () => {
                setTodasLojas(await empresas.listarLojas(empresa.empresa_id))
                await recarregar()
              }}
            />
          )}
        </div>
      </section>

      <section id="grupo-operacao" aria-labelledby="grupo-operacao-titulo" tabIndex={-1} className={CLASSE_GRUPO}>
        <p id="grupo-operacao-titulo" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Operação</p>
        <div className="space-y-4">
          <section className="cartao p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><SlidersHorizontal className="size-5 text-marca" /> Regras de operação e balança</h2>
            {!dados ? (
              <Carregando />
            ) : (
              <RegrasOperacao
                config={dados.config ?? {}}
                podeEditar={pode.gerenciarEmpresa && pode.gravavel}
                aoSalvar={async novaConfig => {
                  const atualizado = { ...dados, config: { ...dados.config, ...novaConfig } }
                  await empresas.salvarEmpresa(empresa.empresa_id, atualizado)
                  setDados(atualizado)
                  await recarregar()
                  toast.sucesso('Configurações de operação salvas.')
                }}
              />
            )}
          </section>

          <Caixas lojas={todasLojas} caixas={caixas} erroCarga={erroCaixas} recarregarCaixas={carregarCaixas} />
        </div>
      </section>

      <section id="grupo-conta" aria-labelledby="grupo-conta-titulo" tabIndex={-1} className={CLASSE_GRUPO}>
        <p id="grupo-conta-titulo" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Plano e conta</p>
        <div className="space-y-4">
          <section className="cartao p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><CreditCard className="size-5 text-marca" /> Assinatura</h2>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold text-slate-900">{empresa.plano_nome ?? '—'}</span>
              <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', ESTADO[empresa.estado].classe)}>{ESTADO[empresa.estado].texto}</span>
              {empresa.status === 'cortesia' ? (
                <span className="text-slate-500">Conta cortesia, sem mensalidade.</span>
              ) : (
                limite && (
                  <span className="text-slate-500">
                    {empresa.status === 'trial' ? 'Teste grátis até' : 'Pago até'} <strong className="text-slate-700">{formatarData(limite)}</strong>
                  </span>
                )
              )}
            </div>
            {empresa.papel === 'dono' && empresa.status !== 'cortesia' && (
              <p className="mt-3 text-xs text-slate-500">Para assinar, mudar de plano ou pedir a segunda via, fale com o suporte. Seus dados nunca são apagados por atraso.</p>
            )}
          </section>

          {pode.gerenciarEmpresa && (
            <section className="cartao p-4">
              <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><ShieldCheck className="size-5 text-marca" /> Privacidade e seus dados</h2>
              <p className="text-sm text-slate-600">
                Baixe uma cópia dos dados da empresa (catálogo, estoque, movimentações, vendas, equipe e configurações) em JSON.
                O arquivo contém dados pessoais: guarde com segurança.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secundario" onClick={baixarDados} disabled={baixandoDados}>
                  {baixandoDados ? 'Gerando...' : <><Download className="size-4.5" /> Baixar dados (JSON)</>}
                </button>
                <a className="btn btn-fantasma text-sm" href="/privacidade.html" target="_blank" rel="noreferrer">Política de Privacidade</a>
                <a className="btn btn-fantasma text-sm" href="/termos.html" target="_blank" rel="noreferrer">Termos de Uso</a>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Para correção ou exclusão de dados pessoais, use o canal de suporte do piloto descrito na Política de Privacidade.
              </p>
            </section>
          )}
        </div>
      </section>

      <EditarLoja
        loja={lojaEditando}
        aoFechar={() => setLojaEditando(null)}
        aoSalvar={async () => {
          setTodasLojas(await empresas.listarLojas(empresa.empresa_id))
          await recarregar()
        }}
      />
    </div>
  )
}

function RegrasOperacao({
  config,
  podeEditar,
  aoSalvar,
}: {
  config: ConfigEmpresa
  podeEditar: boolean
  aoSalvar: (c: ConfigEmpresa) => Promise<void>
}) {
  const toast = useToast()
  const [vendaSemEstoque, setVendaSemEstoque] = useState<'permitir' | 'avisar' | 'bloquear'>(config.venda_sem_estoque ?? 'avisar')
  const [diasAlerta, setDiasAlerta] = useState(String(config.dias_alerta ?? 30))
  const [usarBalanca, setUsarBalanca] = useState(!!config.balanca)
  const [prefixo, setPrefixo] = useState(config.balanca?.prefixo ?? '2')
  const [digitosCodigo, setDigitosCodigo] = useState<4 | 5 | 6>((config.balanca?.digitos_codigo as 4 | 5 | 6) ?? 4)
  const [tipoBalanca, setTipoBalanca] = useState<'preco' | 'peso'>(config.balanca?.tipo ?? 'preco')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    setVendaSemEstoque(config.venda_sem_estoque ?? 'avisar')
    setDiasAlerta(String(config.dias_alerta ?? 30))
    setUsarBalanca(!!config.balanca)
    setPrefixo(config.balanca?.prefixo ?? '2')
    setDigitosCodigo((config.balanca?.digitos_codigo as 4 | 5 | 6) ?? 4)
    setTipoBalanca(config.balanca?.tipo ?? 'preco')
  }, [config])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    const dias = Math.max(1, Math.min(365, Number(diasAlerta) || 30))
    setSalvando(true)
    try {
      const nova: ConfigEmpresa = {
        ...config,
        venda_sem_estoque: vendaSemEstoque,
        dias_alerta: dias,
      }
      if (usarBalanca) {
        nova.balanca = {
          prefixo: prefixo.replace(/\D/g, '').slice(0, 1) || '2',
          digitos_codigo: digitosCodigo,
          tipo: tipoBalanca,
        }
      } else {
        delete nova.balanca
      }
      await aoSalvar(nova)
    } catch (er) {
      toast.erro((er as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-4">
      <fieldset disabled={!podeEditar} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="rotulo" htmlFor="cfg-sem-estoque">Venda sem saldo no caixa (PDV)</label>
            <select
              id="cfg-sem-estoque"
              className="campo"
              value={vendaSemEstoque}
              onChange={e => setVendaSemEstoque(e.target.value as 'permitir' | 'avisar' | 'bloquear')}
            >
              <option value="avisar">Avisar o operador e permitir vender</option>
              <option value="permitir">Permitir vender sem aviso</option>
              <option value="bloquear">Bloquear venda quando sem saldo</option>
            </select>
          </div>
          <div>
            <label className="rotulo" htmlFor="cfg-dias-alerta">Alerta de vencimento (dias)</label>
            <input
              id="cfg-dias-alerta"
              type="number"
              min={1}
              max={365}
              className="campo"
              value={diasAlerta}
              onChange={e => setDiasAlerta(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 p-3">
          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
            <input type="checkbox" className="size-4.5 accent-ponto" checked={usarBalanca} onChange={e => setUsarBalanca(e.target.checked)} />
            Etiqueta de balança no caixa (EAN-13)
          </label>
          {usarBalanca && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="rotulo" htmlFor="cfg-bal-prefixo">Dígito inicial</label>
                <input
                  id="cfg-bal-prefixo"
                  className="campo"
                  inputMode="numeric"
                  maxLength={1}
                  value={prefixo}
                  onChange={e => setPrefixo(e.target.value)}
                />
              </div>
              <div>
                <label className="rotulo" htmlFor="cfg-bal-digitos">Dígitos do PLU</label>
                <select
                  id="cfg-bal-digitos"
                  className="campo"
                  value={digitosCodigo}
                  onChange={e => setDigitosCodigo(Number(e.target.value) as 4 | 5 | 6)}
                >
                  <option value={4}>4 dígitos (padrão Filizola/Toledo)</option>
                  <option value={5}>5 dígitos</option>
                  <option value={6}>6 dígitos</option>
                </select>
              </div>
              <div>
                <label className="rotulo" htmlFor="cfg-bal-tipo">Valor na etiqueta</label>
                <select
                  id="cfg-bal-tipo"
                  className="campo"
                  value={tipoBalanca}
                  onChange={e => setTipoBalanca(e.target.value as 'preco' | 'peso')}
                >
                  <option value="preco">Preço total (R$)</option>
                  <option value="peso">Peso (kg)</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </fieldset>
      {podeEditar && (
        <button className="btn btn-primario" disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar regras'}
        </button>
      )}
    </form>
  )
}

function EditarLoja({ loja, aoFechar, aoSalvar }: { loja: Partial<Loja> | null; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const { empresa } = useAtiva()
  const toast = useToast()
  const [nome, setNome] = useState('')
  const [endereco, setEndereco] = useState('')
  const [uf, setUf] = useState('')
  const [ativo, setAtivo] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    setNome(loja?.nome ?? '')
    setEndereco(loja?.endereco ?? '')
    setUf(loja?.uf ?? '')
    setAtivo(loja?.ativo ?? true)
    setErro('')
  }, [loja])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    setSalvando(true)
    try {
      // CNPJ/IE e demais dados fiscais moram no "Cadastro fiscal da loja";
      // aqui fica só a identificação da loja (loja nova nasce com nome+ativo).
      const dados = loja?.id
        ? { nome, endereco, uf, ativo }
        : { nome, ativo: true }
      await empresas.salvarLoja(empresa.empresa_id, dados, loja?.id)
      await aoSalvar()
      toast.sucesso(loja?.id ? 'Loja atualizada.' : `Loja ${nome.trim()} criada.`)
      aoFechar()
    } catch (er) {
      setErro((er as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Modal
      aberto={!!loja}
      aoFechar={aoFechar}
      titulo={loja?.id ? 'Editar loja' : 'Nova loja'}
      rodape={
        <>
          <button className="btn btn-secundario flex-1" onClick={aoFechar}>Cancelar</button>
          <button form="form-loja" className="btn btn-primario flex-1" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar'}</button>
        </>
      }
    >
      <form id="form-loja" onSubmit={salvar} className="space-y-4">
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        <div>
          <label className="rotulo" htmlFor="loja-nome">Nome da loja *</label>
          <input id="loja-nome" className="campo" value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Filial Centro" autoFocus />
        </div>
        {loja?.id && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_5.5rem]">
              <div>
                <label className="rotulo" htmlFor="loja-endereco">Endereço</label>
                <input id="loja-endereco" className="campo" value={endereco} onChange={e => setEndereco(e.target.value)} placeholder="Rua, número, bairro, cidade" />
              </div>
              <div>
                <label className="rotulo" htmlFor="loja-uf">UF</label>
                <input id="loja-uf" className="campo uppercase" maxLength={2} value={uf} onChange={e => setUf(e.target.value)} placeholder="SP" />
              </div>
            </div>
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
              <input type="checkbox" className="size-4.5 accent-ponto" checked={ativo} onChange={e => setAtivo(e.target.checked)} />
              Loja ativa (desmarque para esconder sem apagar o histórico)
            </label>
          </>
        )}
      </form>
    </Modal>
  )
}

/**
 * Cadastro fiscal da loja (T-048 / P2-UI): aparece mesmo com FISCAL_ATIVO=false
 * porque cadastrar dado não emite documento. As pendências vêm prontas em pt-BR
 * da view `fiscal_cadastro_loja` (fonte única) e produção fica bloqueada enquanto
 * houver qualquer pendência (UI + gatilho no banco).
 */
function CadastroFiscalLoja({
  empresaId,
  lojas,
  cadastros,
  erroCarga,
  recarregarCadastros,
  aoAtualizar,
}: {
  empresaId: string
  lojas: Loja[] | null
  cadastros: CadastroFiscalLoja[] | null
  erroCarga: string
  recarregarCadastros: () => Promise<void>
  aoAtualizar: () => Promise<void>
}) {
  const { pode } = useAtiva()
  const toast = useToast()
  const [lojaId, setLojaId] = useState('')
  const [origem, setOrigem] = useState<CadastroFiscalLoja | null>(null)
  const [cnpj, setCnpj] = useState('')
  const [ie, setIe] = useState('')
  const [im, setIm] = useState('')
  const [serie, setSerie] = useState('')
  const [certificado, setCertificado] = useState<CertificadoOuProcuracao | ''>('')
  const [regimeIbs, setRegimeIbs] = useState<RegimeIbsCbs | ''>('')
  const [crt, setCrt] = useState<Crt | ''>('')
  const [ambiente, setAmbiente] = useState<AmbienteFiscal>('homologacao')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  const ativas = (lojas ?? []).filter(l => l.ativo)
  const loja = ativas.find(l => l.id === lojaId) ?? ativas[0] ?? null
  const cadastro = loja ? cadastros?.find(c => c.loja_id === loja.id) ?? null : null

  // Sincroniza o formulário com a linha da view durante o próprio render (sem
  // efeito assíncrono): ao trocar de loja ou recarregar após salvar, os campos
  // já nascem com os valores novos, sem janela para digitação ser sobrescrita.
  if (cadastro && cadastro !== origem) {
    setOrigem(cadastro)
    setCnpj(cadastro.cnpj ? formatarCnpj(cadastro.cnpj) : '')
    setIe(cadastro.inscricao_estadual ?? '')
    setIm(cadastro.inscricao_municipal ?? '')
    setSerie(cadastro.serie === null || cadastro.serie === undefined ? '' : String(cadastro.serie))
    setCertificado(cadastro.certificado_ou_procuracao ?? '')
    setRegimeIbs(cadastro.regime_ibs_cbs ?? '')
    setCrt(cadastro.crt ?? '')
    setAmbiente(cadastro.ambiente ?? 'homologacao')
    setErro('')
  }

  const pendencias = cadastro?.pendencias ?? []
  const digitosCnpj = cnpj.replace(/\D/g, '')
  const serieNumero = serie.trim() === '' ? NaN : Number(serie)
  const formularioCompleto =
    digitosCnpj.length === 14 &&
    ie.trim() !== '' &&
    im.trim() !== '' &&
    Number.isInteger(serieNumero) &&
    serieNumero >= 1 &&
    serieNumero <= 999 &&
    certificado !== '' &&
    regimeIbs !== '' &&
    crt !== ''
  // Bloqueia produção pelo que está no formulário (não deixa o usuário preso
  // numa view desatualizada) e o gatilho do banco repete a mesma regra.
  const producaoBloqueada = ambiente === 'producao' && !formularioCompleto
  const itensFaltando = pendencias.length > 0 ? pendencias.length : 1
  const regime = REGIMES.find(r => r.crt === crt)
  const editavel = pode.gerenciarEmpresa && pode.gravavel

  function focar(id: string) {
    const el = document.getElementById(id) as HTMLElement | null
    el?.focus()
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    if (!loja || !cadastro) return
    setErro('')
    const locais = errosCadastroLocal({ cnpj, serie })
    if (locais.cnpj) {
      setErro(locais.cnpj)
      focar('cf-cnpj')
      return
    }
    if (locais.serie) {
      setErro(locais.serie)
      focar('cf-serie')
      return
    }
    if (producaoBloqueada) return
    setSalvando(true)
    try {
      const crtNovo = crt === '' ? null : crt
      const regimeConfirmadoEm =
        crtNovo === null
          ? null
          : loja.crt === crtNovo && loja.regime_confirmado_em
            ? loja.regime_confirmado_em
            : new Date().toISOString()
      await empresas.salvarLoja(
        empresaId,
        {
          nome: loja.nome,
          cnpj,
          ie,
          im,
          serie_fiscal: serie.trim() === '' ? null : Number(serie),
          certificado_ou_procuracao: certificado || null,
          regime_ibs_cbs: regimeIbs || null,
          crt: crtNovo,
          ambiente_fiscal: ambiente,
          regime_confirmado_em: regimeConfirmadoEm,
          endereco: loja.endereco,
          cod_municipio_ibge: loja.cod_municipio_ibge,
          uf: loja.uf,
          ativo: loja.ativo,
        },
        loja.id,
      )
      toast.sucesso('Cadastro fiscal salvo.')
      await recarregarCadastros()
      await aoAtualizar()
    } catch (er) {
      const mensagem = (er as Error).message
      setErro(mensagem)
      toast.erro(mensagem)
      if (/CNPJ/i.test(mensagem)) focar('cf-cnpj')
      else if (/Série fiscal/i.test(mensagem)) focar('cf-serie')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <section className="cartao p-4 scroll-mt-28" id="cadastro-fiscal">
      <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
        <ShieldCheck className="size-5 text-marca" /> Cadastro fiscal da loja
      </h2>
      <Nota>Esses dados vêm do contador ou do cartão CNPJ. O sistema não adivinha nada: enquanto faltar um campo, as obrigações fiscais ficam desligadas.</Nota>

      {!lojas ? (
        <div className="mt-3"><Carregando /></div>
      ) : ativas.length === 0 ? (
        <div className="mt-3"><Aviso tom="alerta">Cadastre uma loja ativa para preencher o cadastro fiscal.</Aviso></div>
      ) : erroCarga ? (
        <div className="mt-3 space-y-2">
          <Aviso tom="erro">Não foi possível carregar o cadastro fiscal. Tente novamente.</Aviso>
          <button type="button" className="btn btn-secundario" onClick={recarregarCadastros}>Tentar de novo</button>
        </div>
      ) : !cadastro ? (
        <div className="mt-3"><Carregando texto="Carregando cadastro fiscal…" /></div>
      ) : (
        <div className="mt-3 space-y-4">
          {ativas.length > 1 && (
            <div>
              <label className="rotulo" htmlFor="cf-loja">Loja</label>
              <select id="cf-loja" className="campo" value={loja?.id ?? ''} onChange={e => setLojaId(e.target.value)}>
                {ativas.map(l => (
                  <option key={l.id} value={l.id}>{l.nome}</option>
                ))}
              </select>
            </div>
          )}

          <div aria-live="polite" className="space-y-2">
            {cadastro.situacao === 'completo' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-marca-escura ring-1 ring-emerald-200">
                <CircleCheck className="size-4" aria-hidden /> Cadastro completo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">
                <OctagonAlert className="size-4" aria-hidden /> Cadastro incompleto ({pendencias.length})
              </span>
            )}
            {pendencias.length > 0 && (
              <Aviso tom="alerta">
                <strong>Complete o cadastro fiscal.</strong> Sem todos os dados, a loja não tem obrigações fiscais ligadas e a produção fica bloqueada.
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {pendencias.map(p => <li key={p}>{p}</li>)}
                </ul>
              </Aviso>
            )}
          </div>

          <form id="form-cf" noValidate onSubmit={salvar} className="space-y-4">
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <fieldset disabled={!editavel} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="rotulo" htmlFor="cf-cnpj">CNPJ da loja</label>
                  <input id="cf-cnpj" className="campo" inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" value={cnpj} onChange={e => setCnpj(formatarCnpj(e.target.value))} />
                  <Nota className="mt-1.5">Os 14 dígitos do CNPJ desta loja. Filial tem CNPJ próprio.</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-ie">Inscrição Estadual (IE)</label>
                  <input id="cf-ie" className="campo" value={ie} onChange={e => setIe(e.target.value)} />
                  <Nota className="mt-1.5">Digite ISENTO se a loja não tem inscrição estadual.</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-im">Inscrição Municipal (IM)</label>
                  <input id="cf-im" className="campo" value={im} onChange={e => setIm(e.target.value)} />
                  <Nota className="mt-1.5">Digite ISENTO se o município não exige inscrição.</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-serie">Série fiscal</label>
                  <input id="cf-serie" type="number" min={1} max={999} inputMode="numeric" className="campo sm:max-w-[10rem]" value={serie} onChange={e => setSerie(e.target.value)} />
                  <Nota className="mt-1.5">Número de 1 a 999 usado na nota. Em dúvida, pergunte ao contador.</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-certificado">Certificado ou procuração</label>
                  <select id="cf-certificado" className="campo" value={certificado} onChange={e => setCertificado(e.target.value as CertificadoOuProcuracao | '')}>
                    <option value="">Ainda não definido</option>
                    {OPCOES_CERTIFICADO.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                  </select>
                  <Nota className="mt-1.5">{OPCOES_CERTIFICADO[0].ajuda}</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-regime-ibs">Regime de IBS/CBS</label>
                  <select id="cf-regime-ibs" className="campo" value={regimeIbs} onChange={e => setRegimeIbs(e.target.value as RegimeIbsCbs | '')}>
                    <option value="">Ainda não definido</option>
                    {OPCOES_REGIME_IBS_CBS.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                  </select>
                  <Nota className="mt-1.5">{OPCOES_REGIME_IBS_CBS[0].ajuda}</Nota>
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-crt">Regime tributário (como paga imposto)</label>
                  <select id="cf-crt" className="campo" value={crt} onChange={e => setCrt(e.target.value ? (Number(e.target.value) as Crt) : '')}>
                    <option value="">Escolha o regime...</option>
                    {REGIMES.map(r => (
                      <option key={r.crt} value={r.crt}>{r.nome}</option>
                    ))}
                  </select>
                  {regime ? (
                    <Nota className="mt-1.5">{regime.resumo} {regime.exemplo}</Nota>
                  ) : (
                    <Nota className="mt-1.5">Em dúvida, pergunte ao contador: é ele quem confirma o regime do CNPJ.</Nota>
                  )}
                </div>
                <div>
                  <label className="rotulo" htmlFor="cf-ambiente">Ambiente da nota</label>
                  <select id="cf-ambiente" className="campo" value={ambiente} onChange={e => setAmbiente(e.target.value as AmbienteFiscal)}>
                    <option value="homologacao">Testes (homologação) — sem valor fiscal</option>
                    <option value="producao">Produção — nota valendo</option>
                  </select>
                  <Nota className="mt-1.5">A produção fica bloqueada enquanto houver pendência no cadastro fiscal.</Nota>
                </div>
              </div>
            </fieldset>

            {producaoBloqueada && (
              <div id="cf-aviso-producao">
                <Aviso tom="erro">
                  <strong>A produção fica bloqueada até o cadastro ficar completo.</strong> Falta(m): {itensFaltando} item(ns) — veja a lista acima.
                </Aviso>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {pode.gerenciarEmpresa ? (
                <button
                  type="submit"
                  className="btn btn-primario"
                  disabled={salvando || producaoBloqueada || !pode.gravavel}
                  title={producaoBloqueada ? 'Complete o cadastro fiscal para usar o ambiente de produção.' : undefined}
                  aria-describedby={producaoBloqueada ? 'cf-aviso-producao' : undefined}
                >
                  {salvando ? 'Salvando...' : 'Salvar cadastro fiscal'}
                </button>
              ) : (
                <p className="text-xs text-slate-500">Somente o dono preenche o cadastro fiscal da loja.</p>
              )}
            </div>
          </form>
        </div>
      )}
    </section>
  )
}

/** Conferência fiscal da loja: política de emissão (assistida ou automática). CRT e ambiente moram no cadastro fiscal. */
function FiscalLoja({ lojas, aoSalvar }: { lojas: Loja[] | null; aoSalvar: () => Promise<void> }) {
  const { pode } = useAtiva()
  const toast = useToast()
  const [lojaId, setLojaId] = useState('')
  const [politica, setPolitica] = useState<PoliticaEmissao>('assistida')
  const [vigencia, setVigencia] = useState(VIGENCIA_PADRAO)
  const [modo, setModo] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  const ativas = (lojas ?? []).filter(l => l.ativo)
  const loja = ativas.find(l => l.id === lojaId) ?? ativas[0] ?? null

  useEffect(() => {
    if (!lojas) return
    const alvo = lojas.filter(l => l.ativo).find(l => l.id === lojaId) ?? lojas.filter(l => l.ativo)[0]
    if (!alvo) return
    setPolitica(alvo.politica_emissao ?? 'assistida')
    setVigencia(alvo.politica_vigencia ?? VIGENCIA_PADRAO)
    setModo(alvo.modo_conferencia ?? true)
    setErro('')
  }, [lojas, lojaId])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    if (!loja) return
    setErro('')
    setSalvando(true)
    try {
      // CRT e ambiente são preservados como estão no cadastro fiscal; aqui só
      // muda a política. regime_confirmado_em acompanha o CRT vigente.
      await fiscal.salvarConfigFiscal(loja.id, {
        crt: loja.crt ?? null,
        politica_emissao: politica,
        politica_vigencia: vigencia || VIGENCIA_PADRAO,
        modo_conferencia: modo,
        ambiente_fiscal: loja.ambiente_fiscal ?? 'homologacao',
        regime_confirmado_em: loja.regime_confirmado_em ?? null,
      })
      toast.sucesso('Configuração fiscal salva.')
      await aoSalvar()
    } catch (er) {
      setErro((er as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <section className="cartao p-4 scroll-mt-28" id="fiscal">
      <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
        <ShieldCheck className="size-5 text-marca" /> Conferência fiscal
      </h2>
      <p className="mb-3 text-sm text-slate-500">
        O sistema prepara e confere a nota de cada venda. A decisão de emitir é da loja — nada é enviado à SEFAZ nesta fase.
      </p>

      {!lojas ? (
        <Carregando />
      ) : !loja ? (
        <Aviso tom="alerta">Cadastre uma loja ativa para configurar a parte fiscal.</Aviso>
      ) : (
        <form onSubmit={salvar} className="space-y-4">
          {erro && <Aviso tom="erro">{erro}</Aviso>}

          {ativas.length > 1 && (
            <div>
              <label className="rotulo" htmlFor="fiscal-loja">Loja</label>
              <select id="fiscal-loja" className="campo" value={loja.id} onChange={e => setLojaId(e.target.value)}>
                {ativas.map(l => (
                  <option key={l.id} value={l.id}>{l.nome}</option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm font-medium text-slate-800">
            <input type="checkbox" className="mt-0.5 size-4.5 accent-ponto" checked={modo} onChange={e => setModo(e.target.checked)} />
            <span>
              Conferir a nota de cada venda (recomendado)
              <span className="mt-0.5 block text-xs font-normal text-slate-500">
                Não trava o caixa: se faltar um dado fiscal, a venda é registrada normalmente e aparece na conferência.
              </span>
            </span>
          </label>

          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <div>
              <label className="rotulo" htmlFor="fiscal-politica">Quem decide emitir</label>
              <select
                id="fiscal-politica"
                className="campo"
                value={politica}
                onChange={e => setPolitica(e.target.value as PoliticaEmissao)}
              >
                <option value="assistida">A loja decide venda por venda (recomendado hoje)</option>
                <option value="automatica">Emitir automaticamente todas as vendas</option>
              </select>
              <Nota className="mt-1.5">
                {politica === 'assistida'
                  ? 'Você confere e escolhe o que emitir até o fim do dia.'
                  : 'Toda venda entra na fila sem conferência manual. A obrigação para MEI e Simples começa em 01/01/2027 (LC 214/2025).'}
              </Nota>
            </div>
            <div>
              <label className="rotulo" htmlFor="fiscal-vigencia">A partir de quando</label>
              <input
                id="fiscal-vigencia"
                type="date"
                className="campo sm:max-w-[14rem]"
                value={vigencia}
                onChange={e => setVigencia(e.target.value)}
              />
              <Nota className="mt-1.5">
                A data é guardada desde já. Em {formatarData(vigencia || VIGENCIA_PADRAO)} o sistema passa a usar a política
                escolhida, sem perder o histórico.
              </Nota>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Hoje: <strong className="text-slate-700">{nomeRegime(loja.crt)}</strong> ·{' '}
              {loja.politica_emissao === 'automatica' ? 'emissão automática' : 'a loja decide'} ·{' '}
              {loja.ambiente_fiscal === 'producao' ? 'produção' : 'teste'}
            </p>
            {pode.gerenciarEmpresa ? (
              <button className="btn btn-primario" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar configuração fiscal'}</button>
            ) : (
              <span className="text-xs text-slate-500">Somente o dono altera a configuração fiscal.</span>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

/** Caixas (PDV) de cada loja: o número do caixa vira a série da NFC-e na fase fiscal. */
function Caixas({
  lojas,
  caixas,
  erroCarga,
  recarregarCaixas,
}: {
  lojas: Loja[] | null
  caixas: Caixa[] | null
  erroCarga: string
  recarregarCaixas: () => Promise<void>
}) {
  const { empresa, pode } = useAtiva()
  const toast = useToast()
  const [editando, setEditando] = useState<{ id?: string; loja_id: string; nome: string; ativo: boolean } | null>(null)
  const [erro, setErro] = useState('')

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    if (!editando) return
    try {
      await dadosVendas.salvarCaixa(empresa.empresa_id, editando.loja_id, { nome: editando.nome, ativo: editando.ativo }, editando.id)
      toast.sucesso(editando.id ? 'Caixa atualizado.' : `${editando.nome.trim()} criado.`)
      setEditando(null)
      await recarregarCaixas()
    } catch (er) {
      setErro((er as Error).message)
    }
  }

  const ativas = (lojas ?? []).filter(l => l.ativo)
  const mensagemErro = erro || erroCarga
  return (
    <section className="cartao p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><Monitor className="size-5 text-marca" /> Caixas (PDV)</h2>
      {mensagemErro && !editando && <Aviso tom="erro">{mensagemErro}</Aviso>}
      {!caixas ? (
        <Carregando />
      ) : (
        <div className="space-y-3">
          {ativas.map(l => (
            <div key={l.id}>
              {ativas.length > 1 && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{l.nome}</p>}
              <ul className="divide-y divide-slate-100">
                {caixas.filter(c => c.loja_id === l.id).map(c => (
                  <li key={c.id} className={cx('flex items-center gap-3 py-2', !c.ativo && 'opacity-55')} data-caixa={c.nome}>
                    <Monitor className="size-4.5 text-slate-400" />
                    <span className="flex-1 text-sm font-medium text-slate-800">
                      {c.nome} <span className="text-xs font-normal text-slate-500">nº {String(c.numero).padStart(2, '0')}</span>
                      {!c.ativo && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-600">inativo</span>}
                    </span>
                    {pode.gerenciarCaixas && (
                      <button className="btn btn-fantasma p-1.5" onClick={() => setEditando({ id: c.id, loja_id: c.loja_id, nome: c.nome, ativo: c.ativo })} aria-label={`Editar ${c.nome}`}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {pode.gerenciarCaixas && (
                <button
                  className="btn btn-fantasma mt-1 px-2 py-1 text-sm text-marca-escura"
                  onClick={() => setEditando({ loja_id: l.id, nome: `Caixa ${String(caixas.filter(c => c.loja_id === l.id).length + 1).padStart(2, '0')}`, ativo: true })}
                >
                  <Plus className="size-4" /> Novo caixa{ativas.length > 1 ? ` em ${l.nome}` : ''}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <Modal
        aberto={!!editando}
        aoFechar={() => setEditando(null)}
        titulo={editando?.id ? 'Editar caixa' : 'Novo caixa'}
        rodape={
          <button form="form-caixa" className="btn btn-primario flex-1">Salvar</button>
        }
      >
        <form id="form-caixa" onSubmit={salvar} className="space-y-3">
          {mensagemErro && <Aviso tom="erro">{mensagemErro}</Aviso>}
          <div>
            <label className="rotulo" htmlFor="caixa-nome">Nome do caixa *</label>
            <input id="caixa-nome" className="campo" value={editando?.nome ?? ''} onChange={e => setEditando(c => c && { ...c, nome: e.target.value })} autoFocus />
          </div>
          {editando?.id && (
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
              <input type="checkbox" className="size-4.5 accent-ponto" checked={editando.ativo} onChange={e => setEditando(c => c && { ...c, ativo: e.target.checked })} />
              Caixa ativo
            </label>
          )}
        </form>
      </Modal>
    </section>
  )
}
