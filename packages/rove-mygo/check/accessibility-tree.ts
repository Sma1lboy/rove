import { readFileSync, rmSync } from "node:fs"
import { type App, sleep, until } from "./app.ts"

export interface SystemNode {
  Role: string
  Subrole?: string
  Title?: string
  Description?: string
  Value?: string | number
  Help?: string
  Enabled?: number
  Focused?: number
  Expanded?: number
  Selected?: number
  PopupValue?: string
  frame: number[]
  actions: string[]
  children: SystemNode[]
}

let asked = 0

async function ask(app: App, what: Record<string, string>): Promise<any> {
  const to = `${app.root}/access-${++asked}`
  await app.ev(`__host("access-check", ${JSON.stringify(JSON.stringify({ ...what, to }))})`)
  const answer = await until("the accessibility tree", () => {
    try {
      return readFileSync(to, "utf8")
    } catch {
      return ""
    }
  })
  rmSync(to, { force: true })
  return JSON.parse(answer)
}

export const systemTree = (app: App): Promise<SystemNode[]> => ask(app, { do: "tree" })

export const outline = (app: App): Promise<[of: string, name: string, asked: number][]> => ask(app, { do: "outline" })

export const held = (app: App): Promise<number> => ask(app, { do: "held" })

export const act = (app: App, action: string, role: string, name: string, text = ""): Promise<boolean> =>
  ask(app, { do: action, role, name, text })

export function* everyNode(nodes: SystemNode[]): Generator<SystemNode> {
  for (const node of nodes) {
    yield node
    yield* everyNode(node.children)
  }
}

export const nameOf = (node: SystemNode) => node.Title || node.Description || ""

export async function settledTree(app: App): Promise<SystemNode[]> {
  let last = ""
  for (let calm = 0, tries = 0; calm < 3 && tries < 60; tries++) {
    const now = JSON.stringify(await systemTree(app))
    calm = now === last && now.length > 1000 ? calm + 1 : 0
    last = now
    await sleep(120)
  }
  return JSON.parse(last)
}
