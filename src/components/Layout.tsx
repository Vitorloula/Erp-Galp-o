import {
  AlertOctagon,
  ArrowLeftRight,
  Banknote,
  Boxes,
  Building2,
  Check,
  ChevronsUpDown,
  ClipboardList,
  Ellipsis,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Receipt,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  Store,
  MessageCircle,
  Users,
  WifiOff,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAtualizacao } from '../lib/atualizacao'
import { vendas as dadosVendas } from '../lib/dados'
import { memoria } from '../lib/dados/cliente'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../contexto/Auth'
import { useDados } from '../contexto/Dados'
import { useAtiva } from '../contexto/Empresa'
import { formatarData } from '../lib/formato'
import { configurarMonitoramento } from '../lib/monitoramento'
import { adminSouAdmin } from '../lib/admin/cliente'
import { NOME_PAPEL } from '../lib/permissoes'
import { FISCAL_ATIVO, WHATSAPP_ATIVO } from '../lib/recursos'
import type { Vinculo } from '../lib/tipos'
import { Avatar } from './Avatar'
import { Aviso, Modal, cx } from './ui'

/** Nome do produto; o nome da empresa aparece separadamente no seletor. */
export const NOME_SISTEMA = (import.meta.env.VITE_NOME_SISTEMA as string | undefined) || 'ponto'

/** Preferência do aparelho: menu lateral aberto ou só com ícones. */
const CHAVE_MENU_ABERTO = 'galpao-menu-aberto'

interface ItemMenu {
  para: string
  rotulo: string
  icone: LucideIcon
  contador?: number
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export function Marca({ claro, titulo = NOME_SISTEMA, subtitulo = 'gestão de loja' }: { claro?: boolean; titulo?: string; subtitulo?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <img src="/icone.svg" alt="" className="size-8 shrink-0 rounded-botao" />
      <div className="min-w-0 leading-tight">
        <p
          className={cx(
            "truncate text-[17px] font-bold tracking-[-.5px] after:content-['.']",
            claro ? 'marca-clara after:text-sinal' : 'text-tinta after:text-sinal-escura',
          )}
        >
          {titulo}
        </p>
        <p className={cx('truncate text-[11px]', claro ? 'marca-clara' : 'text-texto-2')}>{subtitulo}</p>
      </div>
    </div>
  )
}

/** Aviso da assinatura: atraso, somente leitura, suspensa. */
function AvisoAssinatura({ empresa }: { empresa: Vinculo }) {
  const limite = empresa.pago_ate ?? empresa.trial_ate
  switch (empresa.estado) {
    case 'atrasada':
      return (
        <Aviso tom="alerta">
          <strong>Assinatura em atraso.</strong> Regularize para evitar o bloqueio dos lançamentos
          {limite ? ` (venceu em ${formatarData(limite)})` : ''}.
        </Aviso>
      )
    case 'somente_leitura':
    case 'suspensa':
    case 'cancelada':
      return (
        <Aviso tom="erro">
          <strong>{empresa.estado === 'cancelada' ? 'Assinatura cancelada.' : 'Assinatura vencida.'}</strong> O sistema está somente para consulta: nada
          foi apagado e os relatórios continuam disponíveis. {empresa.papel === 'dono' ? 'Regularize a assinatura para voltar a lançar.' : 'Fale com o responsável pela empresa.'}
        </Aviso>
      )
    default:
      return null
  }
}

export function Layout() {
  const { usuario, sair } = useAuth()
  const { empresa, loja, lojas, vinculos, pode, trocarLoja } = useAtiva()
  const [ehAdmin, setEhAdmin] = useState(false)
  useEffect(() => { adminSouAdmin().then(setEhAdmin).catch(() => {}) }, [])
  const { erro, recarregar, versao } = useDados()
  const [divergencias, setDivergencias] = useState(0)
  const atualizacao = useAtualizacao()
  const [tentando, setTentando] = useState(false)
  const [escolhendo, setEscolhendo] = useState(false)
  const [menuAberto, setMenuAberto] = useState(() => memoria.ler<boolean>(CHAVE_MENU_ABERTO) ?? true)

  function alternarMenu() {
    setMenuAberto(aberto => {
      memoria.gravar(CHAVE_MENU_ABERTO, !aberto)
      return !aberto
    })
  }

  useEffect(() => {
    configurarMonitoramento({
      empresaId: empresa.empresa_id,
      lojaId: loja.id,
      usuarioId: usuario?.id ?? null,
    })
  }, [empresa.empresa_id, loja.id, usuario?.id])
  const online = useOnline()
  const local = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [local.pathname])

  // Quantas divergências dos caixas esperam conferência (dono e gerente).
  useEffect(() => {
    if (!pode.verDivergencias) return
    dadosVendas.contarDivergenciasAbertas(empresa.empresa_id, loja.id).then(setDivergencias, () => {})
  }, [pode.verDivergencias, empresa.empresa_id, loja.id, versao, local.pathname])

  const menu: ItemMenu[] = [
    { para: '/painel', rotulo: 'Visão geral', icone: LayoutDashboard },
    { para: '/vendas', rotulo: 'Vendas e caixa', icone: Banknote },
    ...(FISCAL_ATIVO ? [{ para: '/fiscal', rotulo: 'Conferência fiscal', icone: Receipt }] : []),
    { para: '/os', rotulo: 'Serviços', icone: Wrench },
    { para: '/produtos', rotulo: 'Produtos', icone: Package },
    { para: '/estoque', rotulo: 'Estoque', icone: Boxes },
    ...(pode.movimentar ? [{ para: '/movimentar', rotulo: 'Movimentar', icone: ArrowLeftRight }] : []),
    { para: '/historico', rotulo: 'Histórico', icone: History },
    ...(pode.verDivergencias ? [{ para: '/divergencias', rotulo: 'Divergências', icone: AlertOctagon, contador: divergencias }] : []),
    { para: '/relatorios', rotulo: 'Relatórios', icone: FileSpreadsheet },
    ...(pode.movimentar ? [{ para: '/inventario', rotulo: 'Inventário', icone: ClipboardList }] : []),
    ...(pode.convidar || pode.gerenciarEquipe ? [{ para: '/equipe', rotulo: 'Equipe', icone: Users }] : []),
    { para: '/empresa', rotulo: 'Empresa', icone: Building2 },
    ...(WHATSAPP_ATIVO ? [{ para: '/whatsapp', rotulo: 'Atendimento WhatsApp', icone: MessageCircle }] : []),
    ...(ehAdmin ? [{ para: '/admin', rotulo: 'Painel da plataforma', icone: ShieldCheck }] : []),
  ]
  const variasLojas = (lojas?.length ?? 0) > 1

  return (
    <div className={cx('min-h-dvh bg-chao transition-[padding-left] duration-200 ease-out motion-reduce:transition-none', menuAberto ? 'lg:pl-[236px]' : 'lg:pl-[76px]')}>
      {/* Menu lateral (computador) */}
      <aside
        id="menu-lateral"
        className={cx(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-borda bg-papel transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex',
          menuAberto ? 'w-[236px]' : 'w-[76px]',
        )}
      >
        <div className={cx(menuAberto ? 'space-y-5 px-4 py-5' : 'flex flex-col items-center gap-3 px-2 py-4')}>
          <div className={cx('flex gap-2', menuAberto ? 'items-center justify-between' : 'flex-col items-center')}>
            {menuAberto ? (
              <Marca />
            ) : (
              <img src="/icone.svg" alt={NOME_SISTEMA} className="size-8 shrink-0 rounded-botao" />
            )}
            <button
              type="button"
              className="btn btn-fantasma min-h-11 min-w-11 shrink-0 p-2"
              onClick={alternarMenu}
              aria-expanded={menuAberto}
              aria-controls="menu-lateral"
              aria-label={menuAberto ? 'Recolher menu' : 'Expandir menu'}
              title={menuAberto ? 'Recolher menu' : 'Expandir menu'}
            >
              {menuAberto ? <PanelLeftClose className="size-4.5" /> : <PanelLeftOpen className="size-4.5" />}
            </button>
          </div>
          <button
            className={cx(
              'flex min-h-11 w-full items-center gap-2.5 rounded-botao border border-borda bg-papel py-2.5 text-left transition duration-150 hover:border-borda-forte',
              menuAberto ? 'px-3' : 'justify-center px-2',
            )}
            onClick={() => setEscolhendo(true)}
            title="Trocar de empresa"
            aria-label={`Trocar de empresa: ${empresa.nome}`}
          >
            <Store className="size-4 shrink-0 text-texto-2" />
            {menuAberto && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-tinta">{empresa.nome}</span>
                <span className="block truncate text-[11px] text-texto-2">Empresa ativa</span>
              </span>
            )}
            {menuAberto && <ChevronsUpDown className="size-4 shrink-0 text-texto-3" />}
          </button>
          {variasLojas && menuAberto && <SeletorLoja />}
        </div>
        <nav className={cx('flex-1 space-y-1 overflow-y-auto pt-1', menuAberto ? 'px-3' : 'px-2')}>
          {menuAberto && <p className="px-3 pb-2 text-[10px] font-semibold tracking-[1.1px] text-texto-3">MENU</p>}
          {pode.vender && (
            <Link
              to="/pdv"
              aria-label="Abrir o caixa (PDV)"
              title={menuAberto ? undefined : 'Abrir o caixa (PDV)'}
              className={cx(
                'mb-2 flex min-h-11 items-center rounded-botao bg-tinta text-sm font-semibold text-papel transition duration-150 hover:bg-tinta/86',
                menuAberto ? 'gap-3 px-3 py-2.5' : 'justify-center py-2.5',
              )}
            >
              <ShoppingCart className="size-5 shrink-0 icone-em-tinta" />
              {menuAberto && 'Abrir o caixa (PDV)'}
            </Link>
          )}
          {menu.map(item => (
            <NavLink
              key={item.para}
              to={item.para}
              aria-label={item.rotulo}
              title={menuAberto ? undefined : item.rotulo}
              className={({ isActive }) =>
                cx(
                  'relative flex min-h-11 items-center rounded-botao text-sm transition duration-150',
                  menuAberto ? 'gap-3 px-3 py-2.5' : 'justify-center py-2.5',
                  isActive ? 'bg-sinal font-semibold text-sobre-sinal' : 'font-medium text-texto-2 hover:bg-chao hover:text-tinta',
                )
              }
            >
              <item.icone className="size-5 shrink-0" />
              <span className={cx('flex-1', !menuAberto && 'sr-only')}>{item.rotulo}</span>
              {!!item.contador && (
                menuAberto
                  ? <span className="ml-auto rounded-full bg-erro px-1.5 text-xs font-bold text-papel tabular-nums">{item.contador}</span>
                  : <span className="absolute right-2 top-1.5 rounded-full bg-erro px-1 text-[10px] font-bold leading-4 text-papel tabular-nums">{item.contador}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className={cx('border-t border-borda', menuAberto ? 'p-3' : 'flex flex-col items-center gap-2 p-2')}>
          {menuAberto && !variasLojas && (
            <div className="mb-2 rounded-cartao border border-borda bg-papel p-3">
              <p className="text-[10px] font-medium tracking-[.8px] text-texto-3">LOJA ATIVA</p>
              <p className="mt-1 truncate text-xs font-semibold text-tinta">{loja.nome}</p>
              <p className="mt-0.5 truncate text-[11px] text-texto-2">Ponto de venda</p>
            </div>
          )}
          <div className={cx('flex items-center rounded-xl', menuAberto ? 'gap-3 px-2 py-2' : 'flex-col gap-1 py-1')}>
            <Avatar nome={usuario?.nome} tamanho="sm" className="bg-sinal text-sobre-sinal" />
            {menuAberto && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-tinta">{usuario?.nome}</p>
                <p className="text-xs text-texto-2">{NOME_PAPEL[empresa.papel]}</p>
              </div>
            )}
            <button onClick={sair} className="btn btn-fantasma min-h-11 min-w-11 p-2" aria-label="Sair" title="Sair">
              <LogOut className="size-4.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Barra superior (celular) */}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-borda bg-papel px-4 py-2.5 lg:hidden">
        <button className="flex min-h-11 min-w-0 flex-1 items-center text-left" onClick={() => setEscolhendo(true)} aria-label="Trocar de empresa ou loja">
          <Marca subtitulo={`${empresa.nome} · ${loja.nome}`} />
        </button>
        {(variasLojas || (vinculos?.length ?? 0) > 1) && <ChevronsUpDown className="size-4 shrink-0 text-texto-2" />}
      </header>

      <div className="space-y-2 px-4 pt-3 empty:hidden sm:px-6 lg:px-10">
        {/* [PONTO-UI banner-offline] O QUE MUDOU: texto do aviso offline da retaguarda.
            POR QUÊ: dizia "os lançamentos só serão salvos quando a conexão voltar", mas não há
            fila offline na retaguarda (registrarEntrada é RPC direta, src/lib/dados/movimentos.ts);
            a promessa era falsa e quebrava a confiança do lojista na primeira queda de rede.
            Agora o texto é verdadeiro e orienta o próximo passo.
            REVERTER: restaurar a linha abaixo para "Sem internet. Os lançamentos só serão salvos quando a conexão voltar." */}
        {!online && (
          <Aviso tom="erro">
            <span className="flex items-center gap-2">
              <WifiOff className="size-4.5" /> Sem internet. Novos lançamentos não são salvos — aguarde a conexão para registrar.
            </span>
          </Aviso>
        )}
        {erro && online && (
          <Aviso tom="erro">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>Não foi possível atualizar os dados: {erro}</span>
              <button
                className="btn btn-secundario px-3 py-1.5 text-xs"
                disabled={tentando}
                onClick={async () => {
                  setTentando(true)
                  await recarregar().finally(() => setTentando(false))
                }}
              >
                <RefreshCw className={cx('size-3.5', tentando && 'animate-spin')} /> {tentando ? 'Tentando...' : 'Tentar de novo'}
              </button>
            </span>
          </Aviso>
        )}
        {atualizacao.disponivel && (
          <Aviso tom="info">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>Há uma versão nova do sistema.</span>
              <button className="btn btn-secundario px-3 py-1.5 text-xs" onClick={atualizacao.atualizar}>
                <RefreshCw className="size-3.5" /> Atualizar agora
              </button>
            </span>
          </Aviso>
        )}
        <AvisoAssinatura empresa={empresa} />
        {empresa.config.exemplo && (
          <div className="flex flex-wrap items-center gap-2 rounded-cartao border border-info/25 bg-info-fundo px-4 py-2 text-xs text-info">
            <strong>Empresa de exemplo:</strong> os dados são fictícios, para você conhecer o sistema.{' '}
            <Link to="/empresas/nova" className="font-semibold underline underline-offset-2">Cadastrar minha empresa</Link>
          </div>
        )}
      </div>

      <main className="mx-auto w-full max-w-[1600px] px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-10 lg:pt-[30px]">
        <div key={local.pathname} className="animar-entrada">
          <Outlet />
        </div>
      </main>

      {/* Navegação inferior (celular) */}
      <nav className="pb-seguro fixed inset-x-0 bottom-0 z-30 border-t border-borda bg-papel/95 backdrop-blur lg:hidden">
        <div className={cx('mx-auto grid max-w-md items-end px-2', pode.movimentar ? 'grid-cols-5' : 'grid-cols-4')}>
          <ItemInferior para="/painel" rotulo="Painel" icone={LayoutDashboard} />
          <ItemInferior para="/estoque" rotulo="Estoque" icone={Boxes} />
          {pode.movimentar && (
            <NavLink to="/movimentar" className="-mt-5 flex min-h-11 flex-col items-center gap-1 pb-2">
              {({ isActive }) => (
                <>
                  <span className="fab-movimentar grid size-14 place-items-center rounded-2xl shadow-sm ring-4 ring-papel transition">
                    <ScanBarcode className="size-7" />
                  </span>
                  <span className={cx('text-[11px] font-semibold', isActive ? 'text-tinta' : 'text-texto-2')}>Movimentar</span>
                </>
              )}
            </NavLink>
          )}
          <ItemInferior para="/historico" rotulo="Histórico" icone={History} />
          <ItemInferior
            para="/mais"
            rotulo="Mais"
            icone={Ellipsis}
            contador={divergencias}
            ativoEm={['/mais', '/produtos', '/relatorios', '/inventario', '/equipe', '/empresa', '/vendas', '/divergencias', '/os']}
          />
        </div>
      </nav>

      <EscolherEmpresa aberto={escolhendo} aoFechar={() => setEscolhendo(false)} trocarLoja={trocarLoja} />
    </div>
  )
}

function SeletorLoja() {
  const { loja, lojas, trocarLoja } = useAtiva()
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-botao border border-borda bg-papel px-2.5 py-2">
      <Store className="size-4 shrink-0 text-texto-2" />
      <span className="sr-only">Loja</span>
      <select className="w-full bg-transparent text-xs font-semibold text-tinta outline-none" value={loja.id} onChange={e => trocarLoja(e.target.value)} aria-label="Loja">
        {lojas!.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
      </select>
    </label>
  )
}

/** Troca de empresa (para quem trabalha em mais de uma) e de loja (no celular). */
function EscolherEmpresa({ aberto, aoFechar, trocarLoja }: { aberto: boolean; aoFechar: () => void; trocarLoja: (id: string) => void }) {
  const { vinculos, empresa, loja, lojas, trocarEmpresa } = useAtiva()
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Empresa e loja">
      <div className="space-y-5">
        {(lojas?.length ?? 0) > 1 && (
          <section>
            <h3 className="rotulo">Loja</h3>
            <div className="cartao divide-y divide-borda overflow-hidden">
              {lojas!.map(l => (
                <button key={l.id} className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left hover:bg-chao" onClick={() => { trocarLoja(l.id); aoFechar() }}>
                  <Store className="size-4.5 text-texto-3" />
                  <span className="flex-1 font-medium text-texto">{l.nome}</span>
                  {l.id === loja.id && <Check className="size-4.5 text-marca" />}
                </button>
              ))}
            </div>
          </section>
        )}
        <section>
          <h3 className="rotulo">Empresa</h3>
          <div className="cartao divide-y divide-borda overflow-hidden">
            {(vinculos ?? []).map(v => (
              <button
                key={v.empresa_id}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left hover:bg-chao"
                onClick={() => { trocarEmpresa(v.empresa_id); aoFechar() }}
              >
                <Building2 className="size-4.5 text-texto-3" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-texto">{v.nome}</span>
                  <span className="block text-xs text-texto-2">{NOME_PAPEL[v.papel]}</span>
                </span>
                {v.empresa_id === empresa.empresa_id && <Check className="size-4.5 text-marca" />}
              </button>
            ))}
            <Link to="/empresas/nova" onClick={aoFechar} className="flex min-h-11 items-center gap-3 px-4 py-3 text-sm font-semibold text-marca-escura hover:bg-chao">
              <Plus className="size-4.5" /> Cadastrar outra empresa
            </Link>
          </div>
        </section>
      </div>
    </Modal>
  )
}

function ItemInferior({ para, rotulo, icone: Icone, ativoEm, contador }: { para: string; rotulo: string; icone: LucideIcon; ativoEm?: string[]; contador?: number }) {
  const { pathname } = useLocation()
  const ativo = (ativoEm ?? [para]).some(p => pathname.startsWith(p))
  return (
    <NavLink to={para} aria-label={rotulo} className={cx('relative flex min-h-11 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold', ativo ? 'text-tinta' : 'text-texto-2')}>
      <span className="relative">
        <Icone className="size-6" strokeWidth={ativo ? 2.25 : 1.75} />
        {!!contador && (
          <span aria-hidden="true" className="absolute -right-2 -top-1 rounded-full bg-erro px-1 text-[10px] font-bold leading-4 text-papel tabular-nums">
            {contador}
          </span>
        )}
      </span>
      {rotulo}
      <span aria-hidden="true" className={cx('h-[3px] w-[18px] rounded-full', ativo ? 'bg-sinal' : 'bg-transparent')} />
    </NavLink>
  )
}
