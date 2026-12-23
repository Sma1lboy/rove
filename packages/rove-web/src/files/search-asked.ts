import { createStore } from "../store.ts"

export const searchAsked = createStore<string | null>(null)
