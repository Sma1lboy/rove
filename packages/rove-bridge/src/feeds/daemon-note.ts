import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"

export const daemonNote = createStateCell<string | null>(null)
