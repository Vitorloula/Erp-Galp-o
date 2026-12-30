import { Download, Mail, MessageCircle, Package, Receipt, RefreshCw, Upload, UserPlus, WifiOff } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Aviso, Cabecalho } from '../components/ui'
import { SUPORTE } from '../lib/contato'

interface PerguntaAjuda {
  id: string
  pergunta: string
  icone: LucideIcon
  passos: ReactNode[]
}

const PERGUNTAS: PerguntaAjuda[] = [
  {
    id: 'sincronizacao',
    pergunta: 'Aparelhos mostrando coisas diferentes (sincronização)',
    icone: RefreshCw,
    passos: [
      <>Confirme que os dois estão na <strong>mesma empresa e loja</strong> (troca no topo/menu).</>,
      <>Puxe a tela para atualizar ou recarregue a página.</>,
      <>Confira a internet nos dois aparelhos. Venda feita sem internet no caixa entra na fila e <strong>sobe sozinha</strong> quando a conexão volta.</>,
    ],
  },
  {
    id: 'fila',
    pergunta: 'Uma venda ou nota ficou pendente com erro na fila',
    icone: Receipt,
    passos: [
      <>Abra <strong>Conferência fiscal</strong> (ou a fila de NFC-e) e <strong>leia o motivo</strong> escrito na linha.</>,
      <>Falta dado do produto/loja → corrija no cadastro (<Link className="font-medium text-marca-escura hover:underline" to="/produtos">Produtos</Link> ou <Link className="font-medium text-marca-escura hover:underline" to="/empresa#cadastro-fiscal">Cadastro fiscal da loja</Link>).</>,
      <>Use <strong>Reemitir</strong> quando o botão existir.</>,
      <>Continuando, chame o suporte abaixo — <strong>nenhuma venda se perde</strong>.</>,
    ],
  },
  {
    id: 'importacao',
    pergunta: 'Como cadastrar todos os produtos de uma vez (importação)',
    icone: Upload,
    passos: [
      <>Em <strong>Produtos → Importar</strong>, baixe o modelo.</>,
      <>Preencha nome, unidade e preço (as colunas aceitas estão na ajuda da própria tela).</>,
      <>Corrija as linhas que aparecerem com erro — o restante entra normalmente.</>,
    ],
  },
  {
    id: 'equipe',
    pergunta: 'Convidar a equipe e definir o que cada um pode fazer',
    icone: UserPlus,
    passos: [
      <>Em <strong>Equipe → Convidar pessoa</strong>.</>,
      <>Escolha o papel (caixa, gerente…) e gere o <strong>link do convite</strong> (dá para mandar direto pelo WhatsApp).</>,
      <>Quem abrir o link entra na empresa. Só o dono gerencia papéis.</>,
    ],
  },
  {
    id: 'lotes',
    pergunta: 'Controlar lote e validade',
    icone: Package,
    passos: [
      <>Marque <strong>Controlar lote e validade</strong> no cadastro do produto.</>,
      <>Registre a entrada com número de lote e validade em <strong>Movimentar → Entrada</strong>.</>,
      <>A baixa segue o lote que vence primeiro; os alertas aparecem no painel e em <strong>Repor</strong>.</>,
    ],
  },
  {
    id: 'internet',
    pergunta: 'A internet caiu no caixa',
    icone: WifiOff,
    passos: [
      <>O PDV <strong>continua vendendo sem internet</strong>.</>,
      <>As vendas ficam marcadas e sincronizam sozinhas quando a conexão voltar.</>,
      <>Confira em <strong>Divergências</strong> o que precisa de sua atenção antes do fechamento.</>,
    ],
  },
  {
    id: 'backup',
    pergunta: 'Backup dos dados e restauração',
    icone: Download,
    passos: [
      <>Cópia dos dados: <strong>Empresa → Baixar dados (JSON)</strong> (inclui catálogo, estoque e vendas).</>,
      <>Guarde o arquivo com cuidado — ele tem dados pessoais (LGPD).</>,
      <>A restauração completa é feita pelo fornecedor do sistema (procedimento do piloto) — chame o suporte.</>,
    ],
  },
]

function BlocoSuporte() {
  const whatsapp = SUPORTE.whatsapp.replace(/\D/g, '')
  const email = SUPORTE.email.trim()
  if (!whatsapp && !email) {
    return (
      <Aviso tom="info">
        O contato do suporte do piloto ainda não foi cadastrado pelo dono. Enquanto isso, use o canal de suporte descrito na Política de Privacidade.
      </Aviso>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      {whatsapp && (
        <a
          className="btn btn-primario"
          href={`https://wa.me/${whatsapp}?text=${encodeURIComponent('Preciso de ajuda com o ERP Galpão')}`}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle className="size-4.5" aria-hidden />
          <span className="flex flex-col items-start leading-tight">
            <span>Falar no WhatsApp</span>
            <span className="text-xs font-normal text-sobre-sinal">{SUPORTE.whatsapp}</span>
          </span>
        </a>
      )}
      {email && (
        <a className="btn btn-secundario" href={`mailto:${email}`}>
          <Mail className="size-4.5" aria-hidden />
          <span className="flex flex-col items-start leading-tight">
            <span>Enviar e-mail</span>
            <span className="text-xs font-normal text-texto-2">{email}</span>
          </span>
        </a>
      )}
    </div>
  )
}

export function Ajuda() {
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Cabecalho titulo="Ajuda" subtitulo="Primeiro o guia rápido; se não resolver, fale com o suporte." />

      <section className="cartao overflow-hidden" aria-labelledby="titulo-problemas-comuns">
        <h2 id="titulo-problemas-comuns" className="px-4 pt-4 pb-2 font-semibold text-tinta">Problemas comuns</h2>
        <div className="divide-y divide-borda">
          {PERGUNTAS.map(p => (
            <details key={p.id} className="px-4 py-1">
              <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-tinta">
                <p.icone className="size-4 shrink-0 text-marca" aria-hidden />
                {p.pergunta}
              </summary>
              <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm leading-6 text-texto-2">
                {p.passos.map((passo, indice) => <li key={indice}>{passo}</li>)}
              </ol>
            </details>
          ))}
        </div>
      </section>

      <section className="cartao space-y-3 p-4" aria-labelledby="titulo-suporte">
        <h2 id="titulo-suporte" className="flex items-center gap-2 font-semibold text-tinta">
          <MessageCircle className="size-5 text-marca" aria-hidden /> Falar com o suporte
        </h2>
        <BlocoSuporte />
      </section>

      <div className="cartao flex flex-wrap items-center justify-center gap-x-4 gap-y-2 p-4 text-sm">
        <a className="btn btn-fantasma text-sm" href="/ajuda.html" target="_blank" rel="noreferrer">
          Central de ajuda (para mandar para a equipe)
        </a>
      </div>
    </div>
  )
}
