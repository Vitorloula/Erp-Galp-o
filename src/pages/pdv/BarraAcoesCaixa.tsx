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
  const sincErro = sync.invalidos > 0 || sync.situacao === 'erro'
  // [PONTO-UI #49] Cada ação com uma cor suave própria (paleta clara do sistema, nada agressivo):
  // Vendas azul (info), Sangria vermelho claro (saída de dinheiro), Suprimento verde claro (entrada),
  // Sincronizar âmbar (fica vermelho se houver erro de envio — o selo conta as pendências),
  // Fechar em cinza quente claro (chao) — neutro e calmo, sem competir com as ações de dinheiro.
  // REVERTER: remover as classes de cor de cada item abaixo (voltar ao neutro btn-secundario).
  const acoes: { tela: TelaMenuCaixa; icone: typeof History; titulo: string; curto: string; selo?: number; cor: string }[] = [
    { tela: 'vendas', icone: History, titulo: 'Últimas vendas', curto: 'Vendas', cor: 'bg-info-fundo text-info hover:opacity-80' },
    { tela: 'sangria', icone: ArrowUpFromLine, titulo: 'Sangria (retirar dinheiro)', curto: 'Sangria', cor: 'bg-erro-fundo text-erro hover:opacity-80' },
    { tela: 'suprimento', icone: ArrowDownToLine, titulo: 'Suprimento (colocar dinheiro)', curto: 'Suprimento', cor: 'bg-marca/15 text-marca-escura hover:opacity-80' },
    { tela: 'sincronizacao', icone: RefreshCw, titulo: 'Sincronização', curto: 'Sincronizar', selo: pend || undefined, cor: sincErro ? 'bg-erro-fundo text-erro hover:opacity-80' : 'bg-alerta-fundo text-alerta hover:opacity-80' },
    { tela: 'fechar', icone: Lock, titulo: 'Fechar caixa', curto: 'Fechar', cor: 'bg-chao text-tinta hover:opacity-80' },
  ]
  return (
    <nav
      aria-label="Ações do caixa"
      data-barra-acoes-caixa
      className="flex w-full items-stretch justify-between gap-1 border-t border-borda bg-papel p-1.5"
    >
      {acoes.map(({ tela, icone: Icone, titulo, curto, selo, cor }) => (
        <button
          key={tela}
          type="button"
          className={'relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-botao px-1 py-1.5 text-[11px] font-semibold leading-none transition duration-150 hover:opacity-80 active:scale-[.98] sm:text-xs ' + cor}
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


