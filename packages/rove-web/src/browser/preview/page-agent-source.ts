import { bridgeFetch } from "../../relay/relay-transport.ts"
import agent from "./page-agent-entry.ts?worker&url"
import draw from "./page-draw-entry.ts?worker&url"

const sourceOf = async (url: string): Promise<string> => {
  const res = await bridgeFetch(new URL(url, location.href).pathname)
  if (!res.ok) throw new Error(`the page's script did not load: ${res.status}`)
  return res.text()
}

export const pageAgentSource = (): Promise<string> => sourceOf(agent)
export const pageDrawSource = (): Promise<string> => sourceOf(draw)
