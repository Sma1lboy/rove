/** @jsxImportSource @opentui/react */
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { inspectRepo } from "@sma1lboy/rove-core/state/repos.ts"
import { useEffect, useState } from "react"
import { QuickTaskComposer, type QuickTaskResult } from "../component/quick-task-composer"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useDialog } from "../ui/dialog"
import { quickForkComposerOptions, quickForkDefaultVendor } from "./quick-fork"
import type { WelcomeEnv } from "./welcome-pane"

export async function firstTaskRepo(cwd: string): Promise<string | null> {
  try {
    // Fails outside a repo, in an unborn repo, and when git is missing — every case a task cannot branch from.
    await promisify(execFile)("git", ["rev-parse", "--verify", "HEAD"], { cwd, timeout: 2000 })
    const { root, usable } = await inspectRepo(cwd)
    return usable ? root : null
  } catch {
    return null
  }
}

export function FirstTaskStart(props: {
  env: WelcomeEnv
  newTaskKey: string
  onCreate: (repo: string, result: QuickTaskResult) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const dialog = useDialog()
  const [repo, setRepo] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void firstTaskRepo(process.cwd()).then((found) => {
      if (live) setRepo(found)
    })
    return () => {
      live = false
    }
  }, [])
  const [opening, setOpening] = useState(false)
  if (repo === null || !props.env.git || props.env.engines.length === 0) return null
  const start = async () => {
    if (opening) return
    setOpening(true)
    try {
      const engines = props.env.engines
      const result = await QuickTaskComposer.show(dialog, {
        ...quickForkComposerOptions(repo, engines, quickForkDefaultVendor(engines), process.cwd()),
        intent: t("onboarding.quickIntent", { key: props.newTaskKey }),
      })
      if (result) props.onCreate(repo, result)
    } finally {
      setOpening(false)
    }
  }
  return (
    <box paddingTop={1} flexDirection="column">
      <box onMouseUp={() => void start()}>
        <text fg={theme.primary}>{t("onboarding.quickStart")}</text>
      </box>
      <text fg={theme.textMuted} wrapMode="word">
        {t("onboarding.quickIntent", { key: props.newTaskKey })}
      </text>
    </box>
  )
}
