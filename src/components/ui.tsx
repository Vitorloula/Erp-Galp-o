import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  CircleCheck,
  Clock,
  Equal,
  Info,
  LoaderCircle,
  Minus,
  OctagonAlert,
  PackageX,
  RotateCcw,
  ShoppingCart,
  SlidersHorizontal,
  TrendingDown,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { descreverSituacao, type Situacao, type SituacaoReposicao } from '../lib/estoque'
import { NOME_TIPO, formatarNumero, hojeISO, somarMeses } from '../lib/formato'
import type { TipoMov, Unidade } from '../lib/tipos'

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export function Carregando({ texto = 'Carregando...' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-texto-2">
      <LoaderCircle className="size-5 animate-spin" />
      <span className="text-sm">{texto}</span>
    </div>
  )
}

export function Vazio({ icone: Icone, titulo, texto, children }: { icone: LucideIcon; titulo: string; texto?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 grid size-12 place-items-center rounded-cartao bg-chao text-texto-3">
        <Icone className="size-6" />
      </div>
      <p className="text-sm font-semibold text-tinta">{titulo}</p>
      {texto && <p className="mt-1 max-w-sm text-xs leading-5 text-texto-2">{texto}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  )
}

const ESTILO_SITUACAO: Record<Situacao, { classe: string; icone: LucideIcon }> = {
  vencido: { classe: 'bg-erro-fundo text-erro ring-erro/25', icone: OctagonAlert },
  zerado: { classe: 'bg-erro-fundo text-erro ring-erro/25', icone: PackageX },
  vencendo: { classe: 'bg-alerta-fundo text-alerta ring-alerta/25', icone: Clock },
  ok: { classe: 'bg-sucesso-fundo text-marca-escura ring-marca/25', icone: CircleCheck },
}

export function BadgeSituacao({ situacao, validade, curto }: { situacao: Situacao; validade: string | null; curto?: boolean }) {
  const { classe, icone: Icone } = ESTILO_SITUACAO[situacao]
  const texto = curto
    ? { vencido: 'Vencido', zerado: 'Zerado', vencendo: 'Vencendo', ok: 'Em dia' }[situacao]
    : descreverSituacao(situacao, validade)
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', classe)}>
      <Icone className="size-3.5" />
      {texto}
    </span>
  )
}

const ESTILO_REPOSICAO: Record<SituacaoReposicao, { classe: string; icone: LucideIcon; texto: string }> = {
  abaixo: { classe: 'bg-alerta-fundo text-alerta ring-alerta/25', icone: TrendingDown, texto: 'Repor' },
  no_minimo: { classe: 'bg-alerta-fundo text-alerta ring-alerta/25', icone: Equal, texto: 'No mínimo' },
  acima: { classe: 'bg-sucesso-fundo text-marca-escura ring-marca/25', icone: CircleCheck, texto: 'OK' },
  sem_minimo: { classe: 'bg-chao text-texto-2 ring-borda', icone: Minus, texto: 'Sem mínimo' },
}

export interface BadgeReposicaoProps {
  situacao: SituacaoReposicao
  minimo: number | null
  unidade: Unidade
}

/** Mesmo padrão visual de BadgeSituacao: ícone + texto, nunca só cor. */
export function BadgeReposicao({ situacao, minimo, unidade }: BadgeReposicaoProps) {
  const { classe, icone: Icone, texto } = ESTILO_REPOSICAO[situacao]
  const titulo = situacao === 'sem_minimo' ? 'Estoque mínimo não definido' : `Estoque mínimo: ${formatarNumero(minimo)} ${unidade}`
  return (
    <span
      title={titulo}
      className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', classe)}
    >
      <Icone className="size-3.5" />
      {texto}
    </span>
  )
}

export interface CoberturaProps {
  saldo: number
  minimo: number | null
  unidade: Unidade
}

/** "1,6×" = quantas vezes o saldo cobre o estoque mínimo. */
export function Cobertura({ saldo, minimo, unidade }: CoberturaProps) {
  if (minimo === null || minimo <= 0) return <span className="text-xs text-texto-3">—</span>
  const vezes = Math.round((saldo / minimo) * 100) / 100
  const texto = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(vezes)
  return (
    <span className="tabular-nums" title={`${formatarNumero(saldo)} ${unidade} de ${formatarNumero(minimo)} ${unidade} de mínimo`}>
      {texto}×
    </span>
  )
}

const ESTILO_TIPO: Record<TipoMov, { classe: string; icone: LucideIcon }> = {
  ENTRADA: { classe: 'bg-sucesso-fundo text-marca-escura', icone: ArrowDownToLine },
  SAIDA: { classe: 'bg-chao text-texto-2', icone: ArrowUpFromLine },
  AJUSTE: { classe: 'bg-info-fundo text-info', icone: SlidersHorizontal },
  CORRECAO: { classe: 'bg-info-fundo text-info', icone: RotateCcw },
  VENDA: { classe: 'bg-info-fundo text-info', icone: ShoppingCart },
  CANCELAMENTO_VENDA: { classe: 'bg-alerta-fundo text-alerta', icone: Undo2 },
  DEVOLUCAO: { classe: 'bg-sucesso-fundo text-marca-escura', icone: Undo2 },
  TRANSF_SAIDA: { classe: 'bg-info-fundo text-info', icone: ArrowRightLeft },
  TRANSF_ENTRADA: { classe: 'bg-sucesso-fundo text-marca-escura', icone: ArrowRightLeft },
}

export function BadgeTipo({ tipo }: { tipo: TipoMov }) {
  const { classe, icone: Icone } = ESTILO_TIPO[tipo]
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', classe)}>
      <Icone className="size-3.5" />
      {NOME_TIPO[tipo]}
    </span>
  )
}

export function IconeTipo({ tipo, className }: { tipo: TipoMov; className?: string }) {
  const { classe, icone: Icone } = ESTILO_TIPO[tipo]
  return (
    <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl', classe, className)}>
      <Icone className="size-4.5" />
    </span>
  )
}

export function Modal({
  aberto,
  aoFechar,
  titulo,
  children,
  rodape,
  subcabecalho,
  largura = 'max-w-lg',
}: {
  aberto: boolean
  aoFechar: () => void
  titulo: ReactNode
  children: ReactNode
  rodape?: ReactNode
  /** Faixa fixa logo abaixo do título (ex.: barra de abas) — não rola com o corpo. */
  subcabecalho?: ReactNode
  largura?: string
}) {
  const idTitulo = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const painelRef = useRef<HTMLDivElement>(null)
  // Guarda o callback em uma ref para o efeito não ser refeito a cada render
  // (as telas costumam passar `aoFechar` inline). Sem isso, o body era
  // desbloqueado/reloqueado a cada render, permitindo a página rolar atrás.
  const fechar = useRef(aoFechar)
  fechar.current = aoFechar
  useEffect(() => {
    if (!aberto) return
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const primeiroFrame = requestAnimationFrame(() => {
      const painel = painelRef.current
      if (!painel) return
      const inicial = painel.querySelector<HTMLElement>('[autofocus], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), a[href]')
      inicial?.focus()
    })
    const tecla = (e: KeyboardEvent) => {
      const modais = document.querySelectorAll<HTMLElement>('[data-modal]')
      if (modais[modais.length - 1] !== dialogRef.current) return
      if (e.key === 'Escape') {
        fechar.current()
        return
      }
      if (e.key === 'Tab' && painelRef.current) {
        const focaveis = Array.from(
          painelRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter(el => el.offsetParent !== null)
        if (focaveis.length === 0) return
        const primeiro = focaveis[0]
        const ultimo = focaveis[focaveis.length - 1]
        if (e.shiftKey && (document.activeElement === primeiro || !painelRef.current.contains(document.activeElement))) {
          e.preventDefault()
          ultimo.focus()
        } else if (!e.shiftKey && document.activeElement === ultimo) {
          e.preventDefault()
          primeiro.focus()
        }
      }
    }
    document.addEventListener('keydown', tecla)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      cancelAnimationFrame(primeiroFrame)
      document.removeEventListener('keydown', tecla)
      document.body.style.overflow = overflow
      if (anterior && document.contains(anterior)) anterior.focus()
    }
  }, [aberto])

  if (!aberto) return null
  /*
   * O modal é renderizado direto no <body> (portal). Isso é essencial: a entrada
   * das páginas usava `transform`, e um ancestral transformado passa a ser o
   * "containing block" de elementos `position: fixed` e cria um contexto de
   * empilhamento. Sem o portal, o modal era posicionado/centralizado em relação
   * ao conteúdo da página (que pode ser mais alto que a janela) e ficava cortado
   * no topo, além de ficar preso atrás da sidebar. O portal mantém o modal imune
   * a transform/overflow/stacking contexts de qualquer tela.
   *
   * No celular é uma folha inferior (raio só no topo, encostada na base com a
   * safe-area); no computador é uma janela centralizada com raio 20.
   * Estrutura: container externo (posicionamento e limite de altura) > painel
   * flexível > cabeçalho fixo + corpo com rolagem + rodapé fixo.
   */
  return createPortal(
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      data-modal
    >
      <div className="modal-scrim absolute inset-0 backdrop-blur-[2px]" onClick={aoFechar} aria-hidden="true" />
      <div
        ref={painelRef}
        className={cx(
          'animar-modal relative flex max-h-[calc(100dvh-0.75rem)] w-full flex-col overflow-hidden rounded-t-camada bg-papel shadow-camada sm:max-h-[calc(100dvh-2rem)] sm:rounded-camada',
          largura,
        )}
        data-modal-painel
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-borda px-5 py-3.5">
          <h2 id={idTitulo} className="min-w-0 truncate text-base font-semibold text-tinta">{titulo}</h2>
          <button type="button" className="btn btn-fantasma -mr-2 min-h-11 min-w-11 shrink-0 p-2" onClick={aoFechar} aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        {subcabecalho && (
          <div className="shrink-0 border-b border-borda px-5 py-2" data-modal-subcabecalho>
            {subcabecalho}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-6" data-modal-corpo>
          {children}
        </div>
        {rodape && (
          <div className="flex shrink-0 gap-2 border-t border-borda bg-papel px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-modal-rodape>
            {rodape}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function Kpi({
  titulo,
  valor,
  icone: Icone,
  tom = 'neutro',
  detalhe,
  onClick,
  className,
}: {
  titulo: string
  valor: ReactNode
  icone: LucideIcon
  tom?: 'neutro' | 'vermelho' | 'amarelo' | 'verde'
  detalhe?: string
  onClick?: () => void
  className?: string
}) {
  const tons = {
    neutro: 'bg-chao text-texto-2',
    vermelho: 'bg-erro-fundo text-erro',
    amarelo: 'bg-alerta-fundo text-alerta',
    verde: 'bg-sucesso-fundo text-marca-escura',
  }
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={cx(
        'cartao flex min-h-[118px] w-full flex-col gap-2.5 p-4 text-left shadow-none transition-shadow duration-150 hover:shadow-cartao',
        onClick && 'cursor-pointer',
        className,
      )}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-xs font-medium text-texto-2">{titulo}</span>
        <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', tons[tom])}>
          <Icone className="size-4" />
        </span>
      </span>
      <span className="block text-2xl font-bold leading-tight tabular-nums tracking-tight text-tinta max-[359px]:text-xl">{valor}</span>
      {detalhe && <span className="block text-[11px] leading-[14px] text-texto-2">{detalhe}</span>}
    </Tag>
  )
}

export function Segmentado<T extends string>({
  opcoes,
  valor,
  aoMudar,
  className,
  rolavel = false,
  ariaLabel,
}: {
  opcoes: { valor: T; rotulo: ReactNode }[]
  valor: T
  aoMudar: (v: T) => void
  className?: string
  rolavel?: boolean
  ariaLabel?: string
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cx(
        'gap-1 rounded-xl border border-borda bg-chao p-1',
        rolavel ? 'flex overflow-x-auto rolagem-x' : 'grid',
        className,
      )}
      style={rolavel ? undefined : { gridTemplateColumns: `repeat(${opcoes.length}, minmax(0, 1fr))` }}
    >
      {opcoes.map(o => (
        <button
          key={o.valor}
          type="button"
          onClick={() => aoMudar(o.valor)}
          aria-current={o.valor === valor ? 'true' : undefined}
          className={cx(
            'flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-botao px-3 py-2 text-sm font-semibold transition duration-150',
            rolavel && 'whitespace-nowrap',
            o.valor === valor ? 'seg-ativo bg-papel text-tinta shadow-cartao' : 'text-texto-2 hover:text-tinta',
          )}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  )
}

export function Cabecalho({ titulo, subtitulo, acoes }: { titulo: string; subtitulo?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold leading-[1.2] tracking-[-0.02em] text-tinta">{titulo}</h1>
        {subtitulo && <p className="mt-1 text-xs leading-5 text-texto-2">{subtitulo}</p>}
      </div>
      {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
    </div>
  )
}

/**
 * Cartão de seção padrão: cabeçalho com ícone tonal, título, descrição e ação,
 * corpo e rodapé opcionais. Substitui os cartões "soltos" com títulos avulsos.
 */
export function Secao({
  icone: Icone,
  titulo,
  descricao,
  acao,
  children,
  rodape,
  className,
}: {
  icone?: LucideIcon
  titulo: ReactNode
  descricao?: ReactNode
  acao?: ReactNode
  children: ReactNode
  rodape?: ReactNode
  className?: string
}) {
  return (
    <section className={cx('cartao overflow-hidden', className)}>
      <div className="flex items-start gap-3 border-b border-borda px-4 py-3">
        {Icone && (
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-chao text-texto-2">
            <Icone className="size-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold leading-5 text-tinta">{titulo}</h2>
          {descricao && <p className="text-[11px] leading-4 text-texto-2">{descricao}</p>}
        </div>
        {acao && <div className="shrink-0">{acao}</div>}
      </div>
      <div className="px-4 py-4">{children}</div>
      {rodape && <div className="border-t border-borda bg-chao px-4 py-3">{rodape}</div>}
    </section>
  )
}

export function Aviso({ tom = 'info', children }: { tom?: 'info' | 'erro' | 'alerta'; children: ReactNode }) {
  const tons = {
    info: 'border-info/25 bg-info-fundo text-info',
    erro: 'border-erro/25 bg-erro-fundo text-erro',
    alerta: 'border-alerta/25 bg-alerta-fundo text-alerta',
  }
  return <div className={cx('rounded-cartao border px-3.5 py-2.5 text-sm', tons[tom])}>{children}</div>
}

/** Nota discreta para explicação fixa (sem fundo/borda): ícone + texto secundário. */
export function Nota({ icone: Icone = Info, children, className }: { icone?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <p className={cx('flex items-start gap-2 text-xs leading-5 text-texto-2', className)}>
      <Icone className="mt-0.5 size-3.5 shrink-0 text-texto-3" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

const PRESETS_VALIDADE = [
  { rotulo: '+3 meses', meses: 3 },
  { rotulo: '+6 meses', meses: 6 },
  { rotulo: '+1 ano', meses: 12 },
] as const

/** Chips de atalho para preencher a validade (a partir de hoje), ou "Sem validade". */
export function PresetsValidade({ aoEscolher }: { aoEscolher: (iso: string) => void }) {
  const hoje = hojeISO()
  return (
    <div className="flex flex-wrap gap-2">
      {PRESETS_VALIDADE.map(p => (
        <button key={p.meses} type="button" className="chip chip-inativo" onClick={() => aoEscolher(somarMeses(hoje, p.meses))}>
          {p.rotulo}
        </button>
      ))}
      <button type="button" className="chip chip-inativo" onClick={() => aoEscolher('')}>
        Sem validade
      </button>
    </div>
  )
}
