const G = globalThis as any

export const host = G.__host as (op: string, arg: string) => void

G.window = G.self = G.top = G.parent = G
