import { ArrowDownToLine, ArrowUpFromLine, History, Lock, RefreshCw } from 'lucide-react'
import { usePdv } from '../../pdv/contexto'
import type { Tela as TelaMenuCaixa } from './MenuCaixa'

/**
 * [PONTO-UI #49] Barra de ações do caixa: faixa fixa no rodapé da lista de produtos (coluna esquerda).
 * Antes: ações escondidas no menu F10 (duas etapas). Posição definida pelo lojista no screenshot
 * da issue #49: rodapé da área de venda, larga e horizontal — um toque, sem menu.
 * Os atalhos de teclado (F10) e o menu original continuam funcionando; nada foi removido.
 *
 * REVERTER: remover o <BarraAcoesCaixa .../> dentro da section de itens em Venda.tsx e deletar
 * este arquivo. Nenhum outro arquivo é afetado.
 */
export function BarraAcoesCaixa({ abrirMenu }: { abrirMenu: (tela?: TelaMenuCaixa) => void }) {
  const { sync } = usePdv()
  const pend = sync.pendentes + sync.invalidos
  // [PONTO-UI #49] O botão Sincronizar absorveu o papel do IndicadorSync do topo (removido por
  // redundância): cor avisa o estado — vermelho = erro, laranja = offline, selo = pendências.
  // REVERTER: remover as classes de cor condicional e recolocar <IndicadorSync /> no BarraTopo (Pdv.tsx).
  const sincEstado =
    sync.invalidos > 0 || sync.situacao === 'erro' ? 'text-erro' : sync.situacao === 'offline' ? 'text-alerta' : undefined
  const acoes: { tela: TelaMenuCaixa; icone: typeof History; titulo: string; curto: string; perigo?: boolean; selo?: number; estado?: string }[] = [
    { tela: 'vendas', icone: History, titulo: 'Últimas vendas', curto: 'Vendas' },
    { tela: 'sangria', icone: ArrowUpFromLine, titulo: 'Sangria (retirar dinheiro)', curto: 'Sangria' },
    { tela: 'suprimento', icone: ArrowDownToLine, titulo: 'Suprimento (colocar dinheiro)', curto: 'Suprimento' },
    { tela: 'sincronizacao', icone: RefreshCw, titulo: 'Sincronização', curto: 'Sincronizar', selo: pend || undefined, estado: sincEstado },
    { tela: 'fechar', icone: Lock, titulo: 'Fechar caixa', curto: 'Fechar', perigo: true },
  ]
  return (
    <nav
      aria-label="Ações do caixa"
      data-barra-acoes-caixa
      className="flex w-full items-stretch justify-between gap-1 border-t border-borda bg-papel p-1.5"
    >
      {acoes.map(({ tela, icone: Icone, titulo, curto, perigo, selo, estado }) => (
        <button
          key={tela}
          type="button"
          className={
            'relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-botao px-1 py-1.5 text-[11px] font-semibold leading-none transition duration-150 hover:bg-chao active:scale-[.98] sm:text-xs ' +
            (perigo ? 'text-erro hover:bg-erro-fundo' : 'text-texto-2 hover:text-texto') +
            (estado ? ' ' + estado : '')
          }
          onClick={() => abrirMenu(tela)}
          title={titulo}
          aria-label={titulo}
        >
          <span className="relative grid h-5 place-items-center">
            <Icone className="size-5" />
            {selo ? (
              <span className="absolute -right-3 -top-1.5 grid min-w-4 place-items-center rounded-full bg-erro px-1 text-[10px] font-bold leading-none text-papel">
                {selo}
              </span>
            ) : null}
          </span>
          <span className="block truncate">{curto}</span>
        </button>
      ))}
    </nav>
  )
}


