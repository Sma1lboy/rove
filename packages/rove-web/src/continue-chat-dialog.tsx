import { useRef, useState } from "react"
import { AttachmentThumbs, useAttachments, withRefs } from "./attachments.tsx"
import { ChipRow } from "./chip-row.tsx"
import { primaryModifier } from "./desktop-browser.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { isTouch } from "./key-hints.ts"
import { openCompare } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { partialRoundId } from "./new-session.ts"
import { cycleStop } from "./tab-stops.ts"
import { EnginePicker, openTab, useEngineChoice } from "./task-dialogs.tsx"
import { tc } from "./tui-copy.ts"
import { toast } from "./ui.ts"
import { FIELD, FIELD_LABEL, TEXTAREA } from "./ui/form.ts"
import { useGrow } from "./ui/grow.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { HINT, INPUT } from "./ui/text.ts"

const ATTEMPTS = ["1", "2", "3", "4", "5"] as const

const FORK_STOPS = ["message", "attempts", "engine", "fork-base"] as const

export function ContinueChatDialog(props: {
  model: AppModel
  taskId: string
  mode: "continue" | "fork"
  sourceTabId?: string
}) {
  useLocale()
  const { model, taskId } = props
  const task = model.tasks.get()?.tasks.find((row) => row.id === taskId)
  const tabs = model.tabs.get()[taskId] ?? []
  const openTabId = model.selection.get().taskId === taskId ? model.selection.get().tabId : null
  const source = tabs.find((row) => row.id === (props.sourceTabId ?? openTabId ?? "tab-1"))
  const choice = useEngineChoice(
    model,
    undefined,
    props.mode === "continue" ? (source?.engineProtocol ?? undefined) : undefined,
  )
  const [prompt, setPrompt] = useState("")
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(prompt, area)
  const [attempts, setAttempts] = useState("1")
  const [baseRef, setBaseRef] = useState(task?.branch ?? "main")
  const { busy, error, setError, submit } = useSubmit()
  const { attachments, attach, remove, ready } = useAttachments(model, setError, undefined, taskId)

  const pick = choice.engine
  const fork = props.mode === "fork"

  const sourceTab = (): string => {
    const open = model.selection.get()
    return props.sourceTabId ?? (open.taskId === taskId ? open.tabId : null) ?? "tab-1"
  }
  const sourceDead = (): boolean =>
    model.tasks.get()?.tasks.find((row) => row.id === taskId)?.tabStatus?.[sourceTab()]?.reason === "dead"

  const handoff = async (): Promise<string> => {
    const res = await model.client.request<{ kind: string; prompt?: string; engine?: string }>("tab.handoff", {
      taskId,
      tabId: sourceTab(),
    })
    if (res.kind === "handoff" && res.prompt) return res.prompt
    throw new Error(
      res.kind === "no-transcript"
        ? tc("terminal", "tab.noTranscriptToHandOff", { engine: res.engine ?? "" })
        : tc("terminal", "tab.nothingToFork"),
    )
  }

  const create = () =>
    submit(async () => {
      if (fork) {
        if (!task) throw new Error(tc("terminal", "tab.tabGone"))
        if (!prompt.trim()) throw new Error(t("taskops.forkNeedsMessage"))
        const first = withRefs(prompt.trim(), await ready())
        const base = baseRef.trim() || task.branch
        let res: { taskIds: string[]; groupId?: string; forkRefused?: string }
        try {
          res = await model.client.request("tab.forkTask", {
            repo: task.repo,
            baseBranch: base,
            prompt: first,
            ...(pick ? { engine: pick } : {}),
            ...(Number(attempts) > 1 ? { count: Number(attempts) } : {}),
            ...(base === task.branch ? { forkFrom: taskId } : {}),
          })
        } catch (err) {
          const round = partialRoundId(err)
          if (!round) throw err
          toast(err instanceof Error ? err.message : String(err), "error")
          openCompare(round)
          return
        }
        if (res.forkRefused) toast(t("taskops.forkLeftBehind", { reason: res.forkRefused }))
        const created = res.taskIds[0]
        if (res.groupId) openCompare(res.groupId)
        else if (created) model.selectWhenListed(created)
        return
      }
      const replaceTab = sourceDead()
      const lead = replaceTab ? "" : await handoff()
      const first = [lead, withRefs(prompt.trim(), await ready())].filter(Boolean).join("\n\n")
      await openTab(model, taskId, {
        kind: "engine",
        engine: pick,
        prompt: first,
        ...(replaceTab ? { replaceTab: sourceTab() } : {}),
      })
    })

  return (
    <DialogShell title={fork ? tc("terminal", "tab.forkTitle") : tc("terminal", "engineExit.continueIn")} wide>
      <form
        className={DIALOG_BODY}
        onKeyDown={(e) => {
          if (e.key === "Tab" && fork && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault()
            e.stopPropagation()
            cycleStop(e.currentTarget, FORK_STOPS, e.shiftKey ? -1 : 1)
          } else if (primaryModifier(e) && !e.altKey && e.key.toLowerCase() === "e") {
            e.preventDefault()
            e.stopPropagation()
            const pool = choice.engines.filter((engine) => engine.ready !== false)
            const next = pool[(pool.findIndex((engine) => engine.id === choice.engine) + 1) % pool.length]
            if (next) choice.setEngine(next.id)
          } else if (
            e.key === "Enter" &&
            fork &&
            (e.target as HTMLElement).closest("[data-field=attempts], [data-field=engine]")
          ) {
            e.preventDefault()
            e.currentTarget.requestSubmit()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void attach(Array.from(e.dataTransfer.files))
        }}
      >
        {!fork && source?.engineName && !sourceDead() && (
          <p className={`m-0 ${HINT}`}>
            {t("newChat.continueFrom", {
              engine: source.engineName,
              tab: source.title ?? source.conversation ?? source.id,
            })}
          </p>
        )}
        <div className={FIELD}>
          <span className={`${FIELD_LABEL}`}>{tc("terminal", "tab.engineLabel")}</span>
          <EnginePicker engines={choice.engines} value={pick} onChange={choice.setEngine} />
        </div>
        {fork && (
          <>
            <div className={FIELD}>
              <span className={`${FIELD_LABEL}`}>{tc("quickTask", "attemptsLabel")}</span>
              <ChipRow
                label={tc("quickTask", "attemptsLabel")}
                field="attempts"
                value={attempts}
                onChange={setAttempts}
                choices={ATTEMPTS.map((n) => ({ id: n, label: n }))}
              />
            </div>
            <label className={FIELD}>
              <span className={`${FIELD_LABEL}`}>{t("taskops.forkBranch")}</span>
              <input
                className={INPUT}
                data-field="fork-base"
                spellCheck={false}
                value={baseRef}
                onChange={(e) => setBaseRef(e.target.value)}
              />
            </label>
          </>
        )}
        <label className={FIELD}>
          <span className={`${FIELD_LABEL}`}>{t("newChat.prompt")}</span>
          <textarea
            ref={grow}
            className={`${INPUT} ${TEXTAREA}`}
            data-field="message"
            // biome-ignore lint/a11y/noAutofocus: the dialog's main field
            autoFocus
            rows={4}
            placeholder={t("newChat.promptPlaceholder")}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files)
              if (files.length === 0) return
              e.preventDefault()
              void attach(files)
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
            }}
          />
        </label>
        <AttachmentThumbs attachments={attachments} onRemove={remove} returnFocus={area} />
        {isTouch() ? (
          <p className="text-muted">{t("pages.attachHintTouch")}</p>
        ) : (
          <p className={`keys-only mx-0 mt-2 mb-0 ${HINT}`}>{tc("quickTask", "legend")}</p>
        )}
        {error && <p className="text-error">{error}</p>}
        <DialogActions busy={busy} submitLabel={t("newChat.start")} />
      </form>
    </DialogShell>
  )
}
