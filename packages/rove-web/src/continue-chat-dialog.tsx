import { useEffect, useRef, useState } from "react"
import { AttachmentThumbs, useAttachments, withRefs } from "./attachments.tsx"
import { ChipRow } from "./chip-row.tsx"
import { primaryModifier } from "./desktop-browser.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { isTouch } from "./key-hints.ts"
import { openCompare } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { modelChoices, partialRoundId } from "./new-session.ts"
import { cycleStop } from "./tab-stops.ts"
import { EnginePicker, openTab, useEngineChoice } from "./task-dialogs.tsx"
import { tc } from "./tui-copy.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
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
  const [tabId] = useState(props.sourceTabId ?? openTabId ?? "tab-1")
  const source = tabs.find((row) => row.id === tabId)
  const [replaceTab] = useState(task?.tabStatus?.[tabId]?.reason === "dead")
  const choice = useEngineChoice(model)
  const [prompt, setPrompt] = useState("")
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(prompt, area)
  const [attempts, setAttempts] = useState("1")
  const [baseRef, setBaseRef] = useState(task?.branch ?? "main")
  const { busy, error, setError, submit } = useSubmit()
  const { attachments, attach, remove, ready } = useAttachments(model, setError, undefined, taskId)

  const fork = props.mode === "fork"
  const [target, setTarget] = useState("")
  const [modelId, setModelId] = useState("")
  const pick = fork ? choice.engine : target
  const engine = choice.engines.find((e) => e.id === pick && e.ready !== false)
  const models = modelChoices(engine, t("newChat.defaultModel"))
  const choose = (id: string) => {
    if (busy) return
    if (fork) return choice.setEngine(id)
    if (id !== target) setModelId("")
    setTarget(id)
  }
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading")
  useEffect(() => {
    if (fork || status !== "loading") return
    let active = true
    void model.client.request<{ kind: string; prompt?: string }>("tab.handoff", { taskId, tabId, review: true }).then(
      (res) => {
        if (!active) return
        if (res.kind === "handoff" && res.prompt) {
          setPrompt(res.prompt)
          setStatus("ready")
        } else setStatus("failed")
      },
      () => {
        if (active) setStatus("failed")
      },
    )
    return () => {
      active = false
    }
  }, [fork, model, taskId, tabId, status])
  const blocked = busy || (!fork && (!engine || status === "loading" || !prompt.trim()))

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
      const first = withRefs(prompt, await ready())
      try {
        await openTab(model, taskId, {
          kind: "handoff",
          engine: pick,
          prompt: first,
          ...(modelId ? { model: modelId } : {}),
          ...(replaceTab ? { replaceTab: tabId } : {}),
        })
      } catch {
        throw new Error(t("newChat.sendFailed"))
      }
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
            const next = pool[(pool.findIndex((engine) => engine.id === pick) + 1) % pool.length]
            if (next) choose(next.id)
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
          if (!blocked) void create()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void attach(Array.from(e.dataTransfer.files))
        }}
      >
        {!fork && source?.engineName && !replaceTab && (
          <p className={`m-0 ${HINT}`}>
            {t("newChat.continueFrom", {
              engine: source.engineName,
              tab: source.title ?? source.conversation ?? source.id,
            })}
          </p>
        )}
        <div className={FIELD}>
          <span className={`${FIELD_LABEL}`}>{tc("terminal", "tab.engineLabel")}</span>
          <EnginePicker engines={choice.engines} value={pick} onChange={choose} />
        </div>
        {!fork && engine && (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{t("newSession.model")}</span>
            {!replaceTab && models.length > 1 ? (
              <ChipRow
                label={t("newSession.model")}
                field="model"
                choices={models}
                value={modelId}
                onChange={(id) => {
                  if (!busy) setModelId(id)
                }}
              />
            ) : (
              <span>{t("newChat.defaultModel")}</span>
            )}
          </div>
        )}
        {!fork && replaceTab && <p className={HINT}>{t("newChat.replace")}</p>}
        {!fork && <p className={HINT}>{t("newChat.review")}</p>}
        {!fork && status === "failed" && (
          <div role="alert">
            {t("newChat.failed")}{" "}
            {!prompt && (
              <Button variant="link" onClick={() => setStatus("loading")}>
                {t("newSession.retry")}
              </Button>
            )}
          </div>
        )}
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
          <span className={`${FIELD_LABEL}`}>
            {fork ? t("newChat.prompt") : t("newChat.handoff", { count: prompt.length })}
          </span>
          <textarea
            ref={grow}
            className={`${INPUT} ${TEXTAREA}`}
            data-field="message"
            // biome-ignore lint/a11y/noAutofocus: the dialog's main field
            autoFocus={fork}
            readOnly={!fork && (busy || status === "loading")}
            spellCheck={fork ? undefined : false}
            rows={fork ? 4 : 8}
            placeholder={fork ? t("newChat.promptPlaceholder") : status === "loading" ? t("newChat.loading") : ""}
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
        {fork &&
          (isTouch() ? (
            <p className="text-muted">{t("pages.attachHintTouch")}</p>
          ) : (
            <p className={`keys-only mx-0 mt-2 mb-0 ${HINT}`}>{tc("quickTask", "legend")}</p>
          ))}
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        <DialogActions
          busy={blocked}
          submitLabel={
            fork ? t("newChat.start") : engine ? t("newChat.sendTo", { engine: engine.name }) : t("newChat.choose")
          }
        />
      </form>
    </DialogShell>
  )
}
