/**
 * Tema da interface (claro/escuro): preferência do aparelho, nunca da empresa.
 * Fonte da verdade no DOM é `data-tema="claro|escuro"` no <html>; o CSS troca os
 * valores dos tokens em `:root[data-tema=...]`. O mesmo script inline do
 * index.html aplica o atributo antes do primeiro paint (anti-flash).
 */
export type PreferenciaTema = 'auto' | 'claro' | 'escuro'
export type TemaEfetivo = 'claro' | 'escuro'

export const CHAVE_TEMA = 'ponto-tema'
export const COR_TEMA: Record<TemaEfetivo, string> = { claro: '#FAFAF8', escuro: '#171512' }

// [PONTO-UI #42] Padrão "claro" (antes: "auto" herdava o Windows). Motivo: legibilidade em monitor de caixa ruim.
// REVERTER: trocar os dois retornos abaixo para 'auto' e, em resolverTema, voltar a consultar o sistema quando pref === 'auto'.
export function normalizarPreferencia(valor: unknown): PreferenciaTema {
  return valor === 'claro' || valor === 'escuro' || valor === 'auto' ? valor : 'claro'
}

export function lerPreferenciaTema(): PreferenciaTema {
  try {
    // [PONTO-UI #42] Sem preferência salva, o padrão é "claro" (antes: "auto", que herdava o Windows e
    // abria o sistema escuro sem o lojista saber que existia opção clara). "Automático" continua
    // disponível para quem escolher explicitamente em Mais → Aparência.
    // REVERTER: trocar o retorno do null/inválido para 'auto'.
    return normalizarPreferencia(JSON.parse(localStorage.getItem(CHAVE_TEMA) ?? 'null'))
  } catch {
    return 'claro'
  }
}

export function gravarPreferenciaTema(pref: PreferenciaTema) {
  try {
    localStorage.setItem(CHAVE_TEMA, JSON.stringify(normalizarPreferencia(pref)))
  } catch {
    /* armazenamento indisponível: o tema vale só enquanto a aba estiver aberta */
  }
}

export function temaDoSistema(): TemaEfetivo {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro'
  } catch {
    return 'claro'
  }
}

export function resolverTema(pref: PreferenciaTema, sistema: TemaEfetivo = temaDoSistema()): TemaEfetivo {
  if (pref === 'claro' || pref === 'escuro') return pref
  return sistema
}

export function aplicarTema(tema: TemaEfetivo, doc: Document = document) {
  const raiz = doc.documentElement
  raiz.dataset.tema = tema
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_TEMA[tema])
}

export function aplicarPreferenciaTema(pref: PreferenciaTema = lerPreferenciaTema()): TemaEfetivo {
  const tema = resolverTema(pref)
  aplicarTema(tema)
  return tema
}

export function definirPreferenciaTema(pref: PreferenciaTema): TemaEfetivo {
  const normalizada = normalizarPreferencia(pref)
  gravarPreferenciaTema(normalizada)
  return aplicarPreferenciaTema(normalizada)
}

/**
 * Liga o tema ao carregar o app: aplica a preferência salva, acompanha a
 * mudança do sistema quando a preferência é "auto" e sincroniza outras abas.
 * Devolve a função que desliga os ouvintes.
 */
export function iniciarTema(): () => void {
  aplicarPreferenciaTema()
  const midia = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
  const aoMudarSistema = () => {
    if (lerPreferenciaTema() === 'auto') aplicarPreferenciaTema('auto')
  }
  const aoMudarOutraAba = (e: StorageEvent) => {
    if (e.key === CHAVE_TEMA) aplicarPreferenciaTema()
  }
  midia?.addEventListener?.('change', aoMudarSistema)
  window.addEventListener('storage', aoMudarOutraAba)
  return () => {
    midia?.removeEventListener?.('change', aoMudarSistema)
    window.removeEventListener('storage', aoMudarOutraAba)
  }
}
