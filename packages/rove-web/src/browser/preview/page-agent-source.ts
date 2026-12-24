import url from "./page-agent-entry.ts?worker&url"

export const pageAgentSource = async (): Promise<string> => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`the page agent did not load: ${res.status}`)
  return res.text()
}
