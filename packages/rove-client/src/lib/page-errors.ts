import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"

export interface ModPageError {
  readonly modId: string
  readonly pageId: string
  readonly message: string
}

export const modPageErrorState = createStateCell<readonly ModPageError[]>([], "mod-page-errors")

export function modPageErrors(): readonly ModPageError[] {
  return modPageErrorState.get()
}
