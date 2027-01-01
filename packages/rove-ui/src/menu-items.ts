import type { ReactNode } from "react"

export interface MenuItem {
  readonly label: string
  readonly icon?: ReactNode
  readonly danger?: boolean
  readonly key?: string
  readonly note?: string
  readonly section?: string
  readonly children?: readonly MenuItem[]
  readonly checked?: boolean
  readonly run?: () => void
  readonly unavailable?: string
}

export interface MenuState {
  readonly x: number
  readonly y: number
  readonly items: readonly MenuItem[]
  readonly target?: Element
  readonly fromKeyboard?: boolean
  readonly keepFocus?: boolean
  readonly minWidth?: number
  readonly right?: number
  readonly start?: number
}

export type MenuKeyHit = { readonly run: MenuItem } | { readonly index: number }

export function menuKeyHit(items: readonly MenuItem[], typed: string, from: number): MenuKeyHit | null {
  const shortcut = typed.length === 1 ? items.find((item) => item.key === typed && item.run) : undefined
  if (shortcut) return { run: shortcut }
  const want = typed.toLowerCase()
  const start = typed.length === 1 ? from + 1 : Math.max(from, 0)
  for (let step = 0; step < items.length; step++) {
    const index = (start + step) % items.length
    if (items[index]?.label.toLowerCase().startsWith(want)) return { index }
  }
  return null
}
