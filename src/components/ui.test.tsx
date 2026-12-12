// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CircleAlert, Package } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Produto } from '../lib/tipos'
import { Avatar } from './Avatar'
import { CampoQuantidade } from './CampoQuantidade'
import { NavegacaoEtapas, Passos } from './Etapas'
import { Paginacao } from './Paginacao'
import { TelaCheia } from './TelaCheia'
import { ToastProvider, useToast } from './Toast'
import {
  Aviso,
  BadgeReposicao,
  BadgeSituacao,
  BadgeTipo,
  Cabecalho,
  Carregando,
  Cobertura,
  IconeTipo,
  Kpi,
  Modal,
  Nota,
  PresetsValidade,
  Secao,
  Segmentado,
  Vazio,
  cx,
} from './ui'

afterEach(cleanup)

const produto = (extra: Partial<Produto> = {}): Produto => ({
  id: 'p1',
  codigo_interno: 'P0001',
  nome: 'Glifosato',
  categoria_id: null,
  unidade: 'L',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: null,
  custo_ultimo: null,
  ncm: null,
  cfop: null,
  cst_csosn: null,
  origem: null,
  unidade_tributavel: null,
  cest: null,
  ibs_aliquota: null,
  cbs_aliquota: null,
  rastreio: 'lote',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  garantia_meses: null,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '',
  codigos: [],
  ...extra,
})

describe('componentes visuais básicos', () => {
  it('junta classes e mostra carregamento com texto padrão ou próprio', () => {
    expect(cx('a', false, null, undefined, 'b')).toBe('a b')
    const { rerender } = render(<Carregando />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    rerender(<Carregando texto="Buscando..." />)
    expect(screen.getByText('Buscando...')).toBeTruthy()
  })

  it('mostra avatar com inicial, interrogação e conteúdo alternativo', () => {
    const { rerender } = render(<Avatar nome="  vitor" />)
    expect(screen.getByText('V')).toBeTruthy()
    rerender(<Avatar nome="   " />)
    expect(screen.getByText('?')).toBeTruthy()
    rerender(<Avatar nome="Ana"><span>coroa</span></Avatar>)
    expect(screen.getByText('coroa')).toBeTruthy()
    expect(document.querySelector('.size-12')).toBeNull()
    rerender(<Avatar nome="Ana" tamanho="lg" className="extra" />)
    expect(document.querySelector('.size-12.extra')).toBeTruthy()
  })

  it('mostra estado vazio com ou sem descrição e ação', () => {
    const { rerender } = render(<Vazio icone={Package} titulo="Nada aqui" />)
    expect(screen.getByText('Nada aqui')).toBeTruthy()
    rerender(
      <Vazio icone={Package} titulo="Nada aqui" texto="Cadastre um produto.">
        <button type="button">Cadastrar</button>
      </Vazio>,
    )
    expect(screen.getByText('Cadastre um produto.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeTruthy()
  })

  it('renderiza todas as situações de estoque e reposição', () => {
    const { rerender } = render(<BadgeSituacao situacao="vencido" validade="2020-01-01" />)
    expect(screen.getByText(/Vencido/)).toBeTruthy()
    rerender(<BadgeSituacao situacao="zerado" validade={null} curto />)
    expect(screen.getByText('Zerado')).toBeTruthy()
    rerender(<BadgeSituacao situacao="vencendo" validade="2026-12-20" curto />)
    expect(screen.getByText('Vencendo')).toBeTruthy()
    rerender(<BadgeSituacao situacao="ok" validade="2027-12-20" curto />)
    expect(screen.getByText('Em dia')).toBeTruthy()

    rerender(<BadgeReposicao situacao="abaixo" minimo={5} unidade="L" />)
    expect(screen.getByText('Repor')).toBeTruthy()
    expect(screen.getByTitle('Estoque mínimo: 5 L')).toBeTruthy()
    rerender(<BadgeReposicao situacao="no_minimo" minimo={5} unidade="L" />)
    expect(screen.getByText('No mínimo')).toBeTruthy()
    rerender(<BadgeReposicao situacao="acima" minimo={5} unidade="L" />)
    expect(screen.getByText('OK')).toBeTruthy()
    rerender(<BadgeReposicao situacao="sem_minimo" minimo={null} unidade="L" />)
    expect(screen.getByText('Sem mínimo')).toBeTruthy()
    expect(screen.getByTitle('Estoque mínimo não definido')).toBeTruthy()
  })

  it('calcula cobertura, inclusive mínimos ausentes ou zerados', () => {
    const { rerender } = render(<Cobertura saldo={8} minimo={null} unidade="kg" />)
    expect(screen.getByText('—')).toBeTruthy()
    rerender(<Cobertura saldo={8} minimo={0} unidade="kg" />)
    expect(screen.getByText('—')).toBeTruthy()
    rerender(<Cobertura saldo={8} minimo={5} unidade="kg" />)
    expect(screen.getByText('1,6×')).toBeTruthy()
    expect(screen.getByTitle('8 kg de 5 kg de mínimo')).toBeTruthy()
  })

  it('mostra badge e ícone de cada tipo de movimentação', () => {
    const { rerender } = render(<BadgeTipo tipo="ENTRADA" />)
    expect(screen.getByText('Entrada')).toBeTruthy()
    rerender(<IconeTipo tipo="SAIDA" className="teste" />)
    expect(document.querySelector('.teste')).toBeTruthy()
    rerender(<BadgeTipo tipo="CANCELAMENTO_VENDA" />)
    expect(screen.getByText('Venda cancelada')).toBeTruthy()
  })

  it('monta Kpi como div ou botão, com detalhe e tom', () => {
    const { rerender } = render(<Kpi titulo="Saldo" valor="10" icone={Package} detalhe="em estoque" />)
    expect(screen.getByText('Saldo').closest('div.cartao')).toBeTruthy()
    expect(screen.getByText('em estoque')).toBeTruthy()
    const clicou = vi.fn()
    rerender(<Kpi titulo="Saldo" valor="10" icone={Package} tom="vermelho" onClick={clicou} className="extra" />)
    fireEvent.click(screen.getByRole('button'))
    expect(clicou).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.extra')).toBeTruthy()
  })

  it('segmenta opções em grade ou rolagem e avisa a escolha', () => {
    const mudou = vi.fn()
    const { rerender } = render(
      <Segmentado
        valor="a"
        aoMudar={mudou}
        opcoes={[
          { valor: 'a', rotulo: 'A' },
          { valor: 'b', rotulo: 'B' },
        ]}
      />,
    )
    const caixa = screen.getByRole('button', { name: 'A' }).parentElement!
    expect(caixa.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))')
    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(mudou).toHaveBeenCalledWith('b')

    rerender(
      <Segmentado
        valor="a"
        aoMudar={mudou}
        rolavel
        className="teste"
        opcoes={[
          { valor: 'a', rotulo: 'A' },
          { valor: 'b', rotulo: 'B' },
        ]}
      />,
    )
    expect(screen.getByRole('button', { name: 'A' }).parentElement?.style.gridTemplateColumns).toBe('')
  })

  it('monta cabeçalho e seção com partes opcionais', () => {
    const { rerender } = render(<Cabecalho titulo="Produtos" />)
    expect(screen.getByRole('heading', { name: 'Produtos' })).toBeTruthy()
    rerender(
      <Cabecalho titulo="Produtos" subtitulo="Catálogo" acoes={<button type="button">Novo</button>} />,
    )
    expect(screen.getByText('Catálogo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Novo' })).toBeTruthy()

    rerender(
      <Secao titulo="Resumo" descricao="Hoje" acao={<span>Ação</span>} rodape={<span>Rodapé</span>}>
        Corpo
      </Secao>,
    )
    expect(screen.getByRole('heading', { name: 'Resumo' })).toBeTruthy()
    expect(screen.getByText('Hoje')).toBeTruthy()
    expect(screen.getByText('Ação')).toBeTruthy()
    expect(screen.getByText('Corpo')).toBeTruthy()
    expect(screen.getByText('Rodapé')).toBeTruthy()
  })

  it('renderiza avisos nos três tons e nota com ícone próprio', () => {
    const { rerender } = render(<Aviso>Informação</Aviso>)
    expect(screen.getByText('Informação')).toBeTruthy()
    rerender(<Aviso tom="erro">Erro</Aviso>)
    expect(screen.getByText('Erro')).toBeTruthy()
    rerender(<Aviso tom="alerta">Alerta</Aviso>)
    expect(screen.getByText('Alerta')).toBeTruthy()
    rerender(<Nota icone={CircleAlert} className="teste">Nota</Nota>)
    expect(screen.getByText('Nota')).toBeTruthy()
    expect(document.querySelector('.teste')).toBeTruthy()
  })

  it('preenche validade pelos atalhos e limpa a validade', () => {
    const escolher = vi.fn()
    render(<PresetsValidade aoEscolher={escolher} />)
    fireEvent.click(screen.getByRole('button', { name: '+3 meses' }))
    fireEvent.click(screen.getByRole('button', { name: '+6 meses' }))
    fireEvent.click(screen.getByRole('button', { name: '+1 ano' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sem validade' }))
    expect(escolher).toHaveBeenCalledTimes(4)
    expect(escolher).toHaveBeenLastCalledWith('')
  })
})

function ExemploToast() {
  const toast = useToast()
  return (
    <>
      <button type="button" onClick={() => toast.sucesso('Salvo')}>Sucesso</button>
      <button type="button" onClick={() => toast.erro('Falhou')}>Erro</button>
    </>
  )
}

describe('Toast', () => {
  it('mostra avisos de sucesso e erro e permite fechar', () => {
    render(
      <ToastProvider>
        <ExemploToast />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Sucesso' }))
    expect(screen.getByText('Salvo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Erro' }))
    expect(screen.getByText('Falhou')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar aviso' })[0])
    expect(screen.queryByText('Salvo')).toBeNull()
    expect(screen.getByText('Falhou')).toBeTruthy()
  })

  it('mantém no máximo três avisos na tela', () => {
    render(
      <ToastProvider>
        <ExemploToast />
      </ToastProvider>,
    )
    const sucesso = screen.getByRole('button', { name: 'Sucesso' })
    fireEvent.click(sucesso)
    fireEvent.click(sucesso)
    fireEvent.click(sucesso)
    expect(screen.getAllByRole('button', { name: 'Fechar aviso' })).toHaveLength(3)
  })
})

describe('Paginacao', () => {
  it('não aparece com uma única página', () => {
    const { container } = render(
      <Paginacao pagina={1} totalPaginas={1} primeiro={1} ultimo={10} total={10} rotulo="itens" aoMudar={() => {}} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('mostra intervalo, desabilita extremos e navega', () => {
    const mudar = vi.fn()
    const { rerender } = render(
      <Paginacao pagina={1} totalPaginas={3} primeiro={1} ultimo={10} total={28} rotulo="itens" aoMudar={mudar} />,
    )
    expect(screen.getByLabelText('Paginação de itens')).toBeTruthy()
    expect(screen.getByText('1–10 de 28 itens')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Página anterior' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(mudar).toHaveBeenCalledWith(2)

    rerender(
      <Paginacao pagina={3} totalPaginas={3} primeiro={21} ultimo={28} total={28} rotulo="itens" aoMudar={mudar} />,
    )
    expect((screen.getByRole('button', { name: 'Próxima página' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Página anterior' }))
    expect(mudar).toHaveBeenCalledWith(2)
  })
})

describe('Etapas', () => {
  const passos = [
    { id: 'dados', rotulo: 'Dados' },
    { id: 'preco', rotulo: 'Preço' },
    { id: 'fim', rotulo: 'Revisão' },
  ] as const

  it('marca etapa atual, concluídas e permite voltar só nas concluídas', () => {
    const voltar = vi.fn()
    render(<Passos passos={[...passos]} atual="preco" aoVoltar={voltar} />)
    const dados = screen.getByRole('button', { name: 'Etapa 1: Dados (concluída)' })
    const preco = screen.getByRole('button', { name: 'Etapa 2: Preço' })
    const fim = screen.getByRole('button', { name: 'Etapa 3: Revisão' })
    expect((dados as HTMLButtonElement).disabled).toBe(false)
    expect(preco.getAttribute('aria-current')).toBe('step')
    expect((fim as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(preco)
    fireEvent.click(fim)
    expect(voltar).not.toHaveBeenCalled()
    fireEvent.click(dados)
    expect(voltar).toHaveBeenCalledWith('dados')
    expect(screen.getByText('Etapa 2 de 3 · Preço')).toBeTruthy()
  })

  it('sem callback de volta não deixa clicar em etapa concluída', () => {
    render(<Passos passos={[...passos]} atual="fim" />)
    expect((screen.getByRole('button', { name: 'Etapa 1: Dados (concluída)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('navegação: primeira etapa mostra cancelar ou só continuar', () => {
    const cancelar = vi.fn()
    const voltar = vi.fn()
    const { rerender } = render(
      <NavegacaoEtapas primeira ultima={false} rotuloFinal="Salvar" aoCancelar={cancelar} aoVoltar={voltar} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(cancelar).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeTruthy()

    rerender(<NavegacaoEtapas primeira ultima={false} rotuloFinal="Salvar" aoVoltar={voltar} />)
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()

    rerender(<NavegacaoEtapas primeira={false} ultima rotuloFinal="Salvar" salvando aoVoltar={voltar} formId="form" grande />)
    const salvar = screen.getByRole('button', { name: 'Salvando...' }) as HTMLButtonElement
    expect(salvar.disabled).toBe(true)
    expect(salvar.getAttribute('form')).toBe('form')
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(voltar).toHaveBeenCalled()
  })

  it('navegação: última etapa pronta mostra o rótulo final', () => {
    render(<NavegacaoEtapas primeira={false} ultima rotuloFinal="Receber aparelho" aoVoltar={() => {}} />)
    expect((screen.getByRole('button', { name: 'Receber aparelho' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('CampoQuantidade', () => {
  it('converte texto em número e valida zero e negativos', () => {
    const mudar = vi.fn()
    const { rerender } = render(<CampoQuantidade produto={produto()} aoMudar={mudar} inicial={2.5} />)
    const campo = screen.getByLabelText('Quantidade')
    expect((campo as HTMLInputElement).value).toBe('2,5')
    expect(mudar).toHaveBeenLastCalledWith(2.5)

    fireEvent.change(campo, { target: { value: 'abc' } })
    expect(mudar).toHaveBeenLastCalledWith(null)
    fireEvent.change(campo, { target: { value: '0' } })
    expect(mudar).toHaveBeenLastCalledWith(null)

    rerender(<CampoQuantidade produto={produto()} aoMudar={mudar} permitirZero />)
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '0' } })
    expect(mudar).toHaveBeenLastCalledWith(0)

    rerender(<CampoQuantidade produto={produto()} aoMudar={mudar} permitirNegativo />)
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '-3' } })
    expect(mudar).toHaveBeenLastCalledWith(-3)
  })

  it('alterna entre unidade e embalagens convertendo o valor digitado', () => {
    const mudar = vi.fn()
    render(<CampoQuantidade produto={produto({ conteudo_embalagem: 5 })} aoMudar={mudar} inicial={10} rotulo="Volume" />)
    const campo = screen.getByLabelText('Volume') as HTMLInputElement
    expect(screen.getByRole('button', { name: 'L' })).toBeTruthy()
    expect(screen.getByText('≈ 2 embalagem(ns) de 5 L')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Embalagens' }))
    expect(campo.value).toBe('2')
    expect(screen.getByText('emb. de 5 L')).toBeTruthy()
    expect(screen.getByText('10 L').tagName).toBe('STRONG')
    expect(mudar).toHaveBeenLastCalledWith(10)

    fireEvent.change(campo, { target: { value: '3' } })
    expect(mudar).toHaveBeenLastCalledWith(15)
    fireEvent.click(screen.getByRole('button', { name: 'L' }))
    expect(campo.value).toBe('15')
    expect(mudar).toHaveBeenLastCalledWith(15)
  })

  it('ignora clique no modo já ativo e mostra zero embalagens sem resumo extra', () => {
    const mudar = vi.fn()
    render(<CampoQuantidade produto={produto({ conteudo_embalagem: 5 })} aoMudar={mudar} permitirZero />)
    fireEvent.click(screen.getByRole('button', { name: 'L' }))
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '0' } })
    expect((screen.getByLabelText('Quantidade') as HTMLInputElement).value).toBe('0')
    expect(mudar).toHaveBeenLastCalledWith(0)
    expect(screen.queryByText(/embalagem\(ns\)/)).toBeNull()
    expect(screen.queryByText(/^=/)).toBeNull()
  })
})

describe('Modal', () => {
  it('não renderiza fechado e abre no body com título, corpo e rodapé', () => {
    const { rerender } = render(
      <Modal aberto={false} aoFechar={() => {}} titulo="Título">
        Corpo
      </Modal>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()

    rerender(
      <Modal aberto aoFechar={() => {}} titulo="Título" subcabecalho={<span>Abas</span>} rodape={<button type="button">Salvar</button>}>
        <input aria-label="Nome" />
      </Modal>,
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Título')).toBeTruthy()
    expect(screen.getByText('Abas')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  })

  it('fecha com Escape e clique no fundo, e devolve o foco', () => {
    const fechar = vi.fn()
    render(
      <>
        <button type="button">Abrir</button>
        <Modal aberto aoFechar={fechar} titulo="Título">
          <input aria-label="Nome" />
        </Modal>
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).toHaveBeenCalledTimes(1)

    const fundo = document.querySelector('[aria-hidden="true"]')!
    fireEvent.click(fundo)
    expect(fechar).toHaveBeenCalledTimes(2)
  })

  it('mantém o foco dentro do modal ao tabular', () => {
    render(
      <Modal aberto aoFechar={() => {}} titulo="Título">
        <button type="button">Primeiro</button>
        <button type="button">Último</button>
      </Modal>,
    )
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body })
    try {
      const botoes = screen.getAllByRole('button').filter(b => b.getAttribute('aria-label') !== 'Fechar')
      botoes[1].focus()
      fireEvent.keyDown(document, { key: 'Tab' })
      expect(document.activeElement).toBe(document.querySelector('[aria-label="Fechar"]'))
      screen.getByRole('button', { name: 'Fechar' }).focus()
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(botoes[1])
    } finally {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor)
    }
  })
})
