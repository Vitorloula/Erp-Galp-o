import type { ReactNode } from 'react'
import { Marca } from './Layout'

/** Fundo suave e cartão central para login, boas-vindas e convite. */
export function TelaCheia({ children, largura = 'max-w-sm' }: { children: ReactNode; largura?: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-chao px-4">
      <div className={`m-auto w-full py-10 ${largura}`}>
        <div className="mb-8 flex justify-center">
          <Marca />
        </div>
        <div className="rounded-cartao border border-borda bg-papel p-6 shadow-cartao">{children}</div>
      </div>
    </div>
  )
}
