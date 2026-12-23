import { parsePsSnapshot, psSnapshot } from "./foreground.ts"

export async function treeOf(root: number): Promise<number[]> {
  const rows = parsePsSnapshot(await psSnapshot())
  const out = [root]
  for (let i = 0; i < out.length; i++) for (const r of rows) if (r.ppid === out[i]) out.push(r.pid)
  return out
}

export const signal = (pids: readonly number[], sig: NodeJS.Signals) => {
  for (const pid of pids)
    try {
      process.kill(pid, sig)
    } catch {}
}
