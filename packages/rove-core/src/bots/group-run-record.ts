import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { botsDir } from "./store.ts"

export interface GroupRunRecord {
  readonly pid: number
  readonly nonce: string
  readonly botId: string
  readonly botTaskId: string
  readonly groupId: string
  readonly seq: number
  readonly thread?: string
}

export const groupRunsDir = (): string => join(dirname(botsDir()), "group-runs")

export function liveGroupRuns(): GroupRunRecord[] {
  let names: string[]
  try {
    names = readdirSync(groupRunsDir())
  } catch {
    return []
  }
  return names.flatMap((name) => {
    try {
      const run = JSON.parse(readFileSync(join(groupRunsDir(), name), "utf8")) as GroupRunRecord
      return name === `${run.pid}.json` ? [run] : []
    } catch {
      return []
    }
  })
}
