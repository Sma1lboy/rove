interface Wish {
  readonly match: (tab: string) => boolean
  readonly leaf: string
  readonly until: number
}

const KEPT_MS = 8000

let wishes: readonly Wish[] = []

const live = (): readonly Wish[] => wishes.filter((one) => one.until > Date.now())

export function wishFor(match: (tab: string) => boolean, leaf: string): void {
  wishes = [...live(), { match, leaf, until: Date.now() + KEPT_MS }]
}

export const wishOf = (tab: string): string | undefined => live().find((one) => one.match(tab))?.leaf

export function grantWishes(tabs: readonly string[]): void {
  if (tabs.length > 0) wishes = live().filter((one) => !tabs.some(one.match))
}
