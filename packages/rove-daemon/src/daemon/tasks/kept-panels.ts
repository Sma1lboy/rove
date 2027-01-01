import { readFileSync } from "node:fs"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import type { PanelShowPayload } from "../contracts/channels-events.ts"
import { panelTarget } from "../contracts/panel-target.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"
import { resolveDaemonHomeDir } from "../infra/paths.ts"

const pathOf = (homeDir?: string): string =>
  join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, "kept-panels.json")

interface KeptPanel extends PanelShowPayload {
  readonly onPhone?: true
}

function readKept(homeDir?: string): KeptPanel[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(pathOf(homeDir), "utf8"))
    return Array.isArray(raw)
      ? raw.flatMap((entry) => {
          const panel = panelTarget(entry)
          return panel ? [{ ...panel, ...(entry?.onPhone === true ? { onPhone: true as const } : {}) }] : []
        })
      : []
  } catch {
    return []
  }
}

const writeKept = (panels: readonly KeptPanel[], homeDir?: string): void =>
  writeTextAtomicSync(pathOf(homeDir), `${JSON.stringify(panels)}\n`, 0o600)

const asShown = ({ onPhone: _, ...panel }: KeptPanel): PanelShowPayload => panel

export function keepPanel(homeDir: string | undefined, panel: KeptPanel, known: (id: string) => boolean): void {
  const others = readKept(homeDir).filter(
    (kept) => known(kept.taskId) && !(kept.taskId === panel.taskId && kept.view === panel.view),
  )
  writeKept([...others, panel], homeDir)
}

export function takeKeptPanels(homeDir: string | undefined, taskId: string): PanelShowPayload[] {
  const all = readKept(homeDir)
  const mine = all.filter((kept) => kept.taskId === taskId)
  if (mine.length > 0)
    writeKept(
      all.filter((kept) => kept.taskId !== taskId),
      homeDir,
    )
  return mine.map(asShown)
}

export function keptForPhone(homeDir: string | undefined, taskId: string): PanelShowPayload[] {
  const all = readKept(homeDir)
  const fresh = all.filter((kept) => kept.taskId === taskId && !kept.onPhone)
  if (fresh.length > 0)
    writeKept(
      all.map((kept) => (fresh.includes(kept) ? { ...kept, onPhone: true } : kept)),
      homeDir,
    )
  return fresh.map(asShown)
}
