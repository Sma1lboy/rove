import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT_FRAME } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect, useRef, useState } from "react"
import { primaryModifier } from "../browser/desktop-browser.ts"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { panelRows } from "../engine-pick/engine-rows.ts"
import { setPins, useEngineSets } from "../engine-pick/engine-set.ts"
import { t, useLocale } from "../i18n/index.ts"
import { cycleStop } from "../keys/tab-stops.ts"
import { useRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { sentenceCase } from "../mods/pages-kit.ts"
import { type CodeOn, rerunPlace } from "../sessions/retry-seed.ts"
import { CancelAction, SessionAction } from "../sessions/session-action.tsx"
import { useEngineChoice } from "../sessions/task-dialogs.tsx"
import { openCompare } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { EngineFailure } from "../terminal/failure/engine-failure.tsx"
import { useAttachments, withRefs } from "../transcript/attachments.tsx"
import { type NewSessionStart, actionDraftKey, finishAction, newSession, toast } from "../ui.ts"
import * as C from "../ui/chat/composer.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { FIELD_LABEL } from "../ui/controls/form.ts"
import { useKeyboardScroll } from "../ui/controls/grow.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { FORK_CONTROLS } from "../ui/controls/toolbar.ts"
import { useSessionAttempt } from "./new-session-attempt.ts"
import { ActionCard, NewSessionFrame } from "./new-session-frame.tsx"
import { useEnginesOn } from "./new-session-machine.tsx"
import { partialRoundId } from "./new-session.ts"

const ATTEMPTS = ["1", "2", "3", "4", "5"] as const

const FORK_STOPS = ["message", "attempts", "engine", "fork-base"] as const

type SourceProps = { model: AppModel; taskId: string; seed: NewSessionStart }

export function ForkComposer({ model, taskId, seed }: SourceProps) {
  useLocale()
  const task = useRow(model, taskId)
  const choice = useEnginesOn(model, task?.machine?.id ?? "", useEngineChoice(model))
  const form = useFormDraft(actionDraftKey(seed), { prompt: "", attempts: "1", baseRef: task?.branch ?? "main" })
  const { prompt, attempts, baseRef } = form.now
  const setPrompt = (text: string) => form.patch({ prompt: text })
  const { busy, error, failure, setError, run } = useSessionAttempt(model.client)
  const sets = useEngineSets(choice.engines, choice.engine)
  const uploads = useAttachments(model, undefined, taskId)
  const { attachments, attach, ready } = uploads

  const scroller = useKeyboardScroll(`${prompt.length}:${attachments.length}`)
  const pick = choice.engine
  const create = () =>
    run(async () => {
      if (!task) throw new Error(tc("terminal", "tab.tabGone"))
      const first = withRefs(prompt.trim(), await ready())
      if (!first) throw new Error(t("taskops.forkNeedsMessage"))
      if (newSession.get() !== seed) return
      const base = baseRef.trim() || task.branch
      let res: { taskIds: string[]; groupId?: string; forkRefused?: string }
      try {
        /* act-ok: 3 fork dialog has busy */
        res = await model.client.request("tab.forkTask", {
          repo: task.repo,
          source: taskId,
          baseBranch: base,
          prompt: first,
          ...(pick ? { engine: pick, ...setPins(sets.set) } : {}),
          ...(Number(attempts) > 1 ? { count: Number(attempts) } : {}),
          ...(base === task.branch ? { forkFrom: taskId } : {}),
        })
      } catch (err) {
        const round = partialRoundId(err)
        if (!round) throw err
        if (!finishAction(seed)) return
        toast(err instanceof Error ? err.message : String(err), "error")
        openCompare(round)
        return
      }
      sets.keep()
      if (!finishAction(seed)) return
      if (res.forkRefused) toast(t("taskops.forkLeftBehind", { reason: res.forkRefused }))
      const created = res.taskIds[0]
      if (res.groupId) openCompare(res.groupId)
      else if (created) model.selectWhenListed(created)
    })

  return (
    <NewSessionFrame seed={seed} scroller={scroller}>
      <form
        className={C.COMPOSER}
        inert={busy}
        onKeyDown={(e) => {
          if (
            e.key === "Tab" &&
            !(e.target as HTMLElement).closest("[role=menu], [role=listbox], [data-engine-panel]") &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey
          ) {
            e.preventDefault()
            e.stopPropagation()
            cycleStop(e.currentTarget, FORK_STOPS, e.shiftKey ? -1 : 1)
          } else if (primaryModifier(e) && !e.altKey && e.key.toLowerCase() === "e") {
            e.preventDefault()
            e.stopPropagation()
            const pool = choice.engines.filter(
              (engine) => !choice.missing?.has(engine.id) && !("ready" in engine && engine.ready === false),
            )
            const next = pool[(pool.findIndex((engine) => engine.id === pick) + 1) % pool.length]
            if (next) choice.setEngine(next.id)
          } else if (
            e.key === "Enter" &&
            (e.target as HTMLElement).closest("[data-field=attempts], [data-field=engine]")
          ) {
            e.preventDefault()
            e.currentTarget.requestSubmit()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void create()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void attach(Array.from(e.dataTransfer.files))
        }}
      >
        <SessionAction
          seed={seed}
          source={task?.label || task?.title || taskId}
          target={baseRef || task?.branch || "main"}
          hint={t("taskops.forkHint")}
        />
        <ActionCard
          prompt={prompt}
          setPrompt={setPrompt}
          uploads={uploads}
          setError={setError}
          blocked={busy || !task || (!prompt.trim() && !attachments.length)}
          submitLabel={t("taskops.forkSend")}
        />
        <div data-align-controls className={FORK_CONTROLS}>
          <EngineSetChip
            look="form"
            engines={panelRows(choice.engines, choice.missing)}
            sets={sets}
            onEngine={choice.setEngine}
          />
          <label className="flex min-w-0 flex-1 basis-56 items-center gap-2">
            <span className={FIELD_LABEL}>{t("taskops.forkBranch")}</span>
            <input
              className={`${INPUT_FRAME} min-w-0 flex-1 px-4 py-1`}
              data-field="fork-base"
              spellCheck={false}
              value={baseRef}
              onChange={(e) => form.patch({ baseRef: e.target.value })}
            />
          </label>
          {!task?.workspaceOn && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={FIELD_LABEL}>{sentenceCase(tc("quickTask", "attemptsLabel"))}</span>
              <ChipRow
                label={sentenceCase(tc("quickTask", "attemptsLabel"))}
                field="attempts"
                value={attempts}
                onChange={(n) => form.patch({ attempts: n })}
                choices={ATTEMPTS.map((n) => ({ id: n, label: n }))}
              />
            </div>
          )}
        </div>
        {failure ? <EngineFailure model={model} failure={failure} busy={busy} /> : <ErrorLine>{error}</ErrorLine>}
      </form>
    </NewSessionFrame>
  )
}

interface BriefTask {
  readonly prompt?: string
  readonly repo: string
  readonly engine?: string
  readonly model?: string
  readonly effort?: string
  readonly baseRef?: string
  readonly codeOn?: CodeOn
}

export function RunAgainComposer({ model, taskId, seed }: SourceProps) {
  useLocale()
  const task = useRow(model, taskId)
  const [brief, setBrief] = useState<BriefTask | null>(null)
  const { busy, blocked, error, failure, setError, request, run } = useSessionAttempt(model.client, seed)
  const choice = useEnginesOn(model, task?.machine?.id ?? "", useEngineChoice(model, brief?.engine))
  const engine = choice.engine
  const sets = useEngineSets(choice.engines, engine, brief ?? undefined)
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(brief?.prompt ?? "", area)
  const scroller = useKeyboardScroll(brief?.prompt)
  useEffect(() => {
    let active = true
    void model.client.request<{ task: BriefTask }>("task.get", { taskId, rerun: true }).then(
      ({ task }) => {
        if (!active) return
        setBrief(task)
        if (!task.prompt) setError(t("menu.retryNoPrompt"))
      },
      (err) => {
        if (active) setError(errorText(err))
      },
    )
    return () => {
      active = false
    }
  }, [model, taskId, setError])
  const submit = () =>
    run(async () => {
      if (!brief?.prompt || !task) return
      /* act-ok: 3 new session form has busy */
      const res = await request<{ taskIds: string[] }>("task.spawn", {
        repo: brief.repo,
        prompt: brief.prompt,
        ...(engine ? { engine, ...setPins(sets.set) } : {}),
        ...(brief.baseRef ? { baseBranch: brief.baseRef } : {}),
        ...rerunPlace(task, brief.codeOn),
      })
      if (!finishAction(seed)) return
      if (res.taskIds[0]) model.selectWhenListed(res.taskIds[0])
    })
  return (
    <NewSessionFrame seed={seed} scroller={scroller}>
      <form
        className={C.COMPOSER}
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <SessionAction
          seed={seed}
          source={task?.label || task?.title || taskId}
          target={brief?.baseRef || t("taskops.ownFolder")}
          hint={tc("tasks", "runAgain.hint")}
        />
        <div className={C.CARD}>
          <textarea
            ref={grow}
            rows={1}
            data-field="message"
            className={C.PROMPT}
            aria-label={t("newChat.prompt")}
            readOnly
            value={brief?.prompt ?? ""}
            placeholder={error ? "" : tc("tasks", "fieldNotes.loading")}
          />
          <div data-align-controls className={C.HANDOFF_ACTIONS}>
            <CancelAction />
            {brief && (
              <EngineSetChip
                look="chat"
                engines={panelRows(choice.engines, choice.missing)}
                sets={sets}
                onEngine={choice.setEngine}
              />
            )}
            <Button
              type="submit"
              tone="primary"
              className={FORM_HEIGHT}
              busy={busy}
              disabled={!brief?.prompt || !task || blocked}
            >
              {tc("tasks", "runAgain.confirm")}
            </Button>
          </div>
        </div>
        {failure ? <EngineFailure model={model} failure={failure} busy={busy} /> : <ErrorLine>{error}</ErrorLine>}
      </form>
    </NewSessionFrame>
  )
}

export function RetryLoading({ seed }: { seed: NewSessionStart }) {
  return (
    <NewSessionFrame seed={seed} scroller={null}>
      <div className={C.COMPOSER}>
        <div className={C.CARD_ACTIONS}>
          <Pending rows={1} row="h-8" className="flex-1" />
          <CancelAction />
        </div>
      </div>
    </NewSessionFrame>
  )
}
