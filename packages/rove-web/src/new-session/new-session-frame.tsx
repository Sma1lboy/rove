import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { chatsAsBot } from "../bots/bots.ts"
import { primaryModifier } from "../browser/desktop-browser.ts"
import { CelestialPlate } from "../celestial/plate.tsx"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { panelRows } from "../engine-pick/engine-rows.ts"
import { useEngineSets } from "../engine-pick/engine-set.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useReturnField } from "../lib/soft-return.ts"
import type { AppModel } from "../model.ts"
import { CancelAction, SessionAction, actionTitle, useCancelAction } from "../sessions/session-action.tsx"
import { openTab, useEngineChoice } from "../sessions/task-dialogs.tsx"
import { useStore } from "../store.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { AttachPicker, AttachmentThumbs, useAttachments, withRefs } from "../transcript/attachments.tsx"
import { usePromptField } from "../transcript/prompt-field.ts"
import { splitRefs } from "../transcript/uploads/refs.ts"
import {
  type HandoffSource,
  type NewSessionStart,
  actionDraftKey,
  finishAction,
  newSession,
  temporarySession,
} from "../ui.ts"
import * as C from "../ui/chat/composer.ts"
import { ClipGlyph } from "../ui/chat/term-composer.tsx"
import { useKeyboardScroll } from "../ui/controls/grow.ts"

export function useFallbackRepo(model: AppModel) {
  const selected = useStore(model.selection).taskId
  return model.tasks.get()?.tasks.find((task) => task.id === selected && !chatsAsBot(task))?.repo
}

export function NewSessionFrame({
  seed,
  scroller,
  placed = false,
  children,
}: {
  seed: NewSessionStart
  placed?: boolean
  scroller: Ref<HTMLDivElement>
  children: ReactNode
}) {
  useCancelAction(seed)
  return (
    <div ref={scroller} className={C.NEW_SESSION}>
      <div className={C.HERO}>
        <CelestialPlate scene={seed.sky ?? "orbit"} />
        <h1 className="m-0 font-sans text-title font-semibold text-primary">{actionTitle(seed)}</h1>
        {!temporarySession(seed) && (
          <p className="m-0 text-muted-foreground narrow:hidden">
            {t(placed ? "newSession.taglinePlaced" : "newSession.tagline")}
          </p>
        )}
      </div>
      {children}
    </div>
  )
}

export function HandoffComposer({
  model,
  seed,
  source,
}: { model: AppModel; seed: NewSessionStart; source: HandoffSource }) {
  useLocale()
  const { taskId, tabId } = source
  const task = useStore(model.tasks)?.tasks.find((row) => row.id === taskId)
  const tab = useStore(model.tabs)[taskId]?.find((row) => row.id === tabId)
  const replace = task?.tabStatus?.[tabId]?.reason === "dead" || tab?.status?.reason === "dead"
  const sourceProtocol = tab?.engineProtocol ?? task?.engine?.protocol ?? task?.engine?.id ?? undefined
  const { engines, engine: target, setEngine } = useEngineChoice(model, seed.engine, sourceProtocol)
  const sets = useEngineSets(engines, target, seed.pins && { engine: seed.engine, ...seed.pins })
  const [brief, setBrief] = useState("")
  const form = useFormDraft(actionDraftKey(seed), { prompt: brief })
  const { prompt } = form.now
  const setPrompt = (text: string) => form.patch({ prompt: text })
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "first" | "failed" | "missing">("loading")
  const uploads = useAttachments(model, undefined, taskId)
  const { attachments, attach, ready } = uploads
  const restore = useRef(uploads.restore)
  restore.current = uploads.restore
  const scroller = useKeyboardScroll(`${prompt.length}:${attachments.length}`)
  const engine = engines.find((e) => e.id === target && e.ready !== false)
  const pick = (id: string) => {
    if (!busy) setEngine(id)
  }
  const loading = status === "loading"
  useEffect(() => {
    if (!loading) return
    let active = true
    void model.client.request<{ kind: string; prompt?: string }>("tab.handoff", { taskId, tabId, review: true }).then(
      (res) => {
        if (!active) return
        if (res.kind === "first-message" && res.prompt) {
          const said = splitRefs({ text: res.prompt })
          setBrief(said.text)
          restore.current(said.files)
          setStatus("first")
        } else if (res.kind === "handoff" && res.prompt) {
          setBrief(res.prompt)
          setStatus("ready")
        } else setStatus(res.kind === "no-transcript" ? "missing" : "failed")
      },
      () => {
        if (active) setStatus("failed")
      },
    )
    return () => {
      active = false
    }
  }, [model, taskId, tabId, loading])
  const blocked = busy || !engine || loading || (!prompt.trim() && !attachments.length) || !task
  const send = async () => {
    if (submitting.current || blocked) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const first = withRefs(prompt, await ready())
      if (!first.trim() || newSession.get() !== seed) return
      await openTab(model, taskId, {
        active: () => newSession.get() === seed,
        kind: "handoff",
        engine: target,
        prompt: first,
        model: sets.set.model,
        effort: sets.set.effort,
        ...(replace ? { replaceTab: tabId } : {}),
      })
      sets.keep()
      finishAction(seed)
    } catch {
      setError(t("newChat.sendFailed"))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  const count = status === "first" || status === "missing" ? undefined : t("newChat.handoff", { count: prompt.length })
  return (
    <NewSessionFrame seed={seed} scroller={scroller}>
      <form
        className={C.COMPOSER}
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault()
          if (!engine) {
            const picker = e.currentTarget.querySelector<HTMLButtonElement>('[data-field="engine"]')
            picker?.focus()
            picker?.click()
            return
          }
          void send()
        }}
        onKeyDown={(e) => {
          if (primaryModifier(e) && !e.altKey && e.key.toLowerCase() === "e") {
            e.preventDefault()
            e.stopPropagation()
            const pool = engines.filter((e) => e.ready !== false)
            const next = pool[(pool.findIndex((e) => e.id === target) + 1) % pool.length]
            if (next) pick(next.id)
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void attach(Array.from(e.dataTransfer.files))
        }}
      >
        <div className="order-first flex flex-col gap-1 font-sans text-meta text-muted-foreground">
          <SessionAction
            seed={seed}
            source={[tab?.engineName ?? task?.engine?.name, task?.label || task?.title || tab?.title || tabId]
              .filter(Boolean)
              .join(" · ")}
            target={engine?.name ?? t("newChat.choose")}
            hint={
              status === "first"
                ? t("newChat.firstMessage")
                : status === "missing"
                  ? t("newChat.nothingSaid")
                  : replace
                    ? t("newChat.replace")
                    : t("newChat.review")
            }
          />
          {status === "failed" && (
            <ErrorLine>
              {t("newChat.failed")}{" "}
              {!prompt && (
                <Button variant="link" onClick={() => setStatus("loading")}>
                  {t("newSession.retry")}
                </Button>
              )}
            </ErrorLine>
          )}
          <ErrorLine>{error}</ErrorLine>
        </div>
        <ActionCard
          prompt={prompt}
          setPrompt={setPrompt}
          uploads={uploads}
          setError={setError}
          count={count}
          loading={loading}
          blocked={blocked}
          submitLabel={t("chatbar.send")}
          picker={<EngineSetChip look="chat" engines={panelRows(engines)} sets={sets} onEngine={pick} />}
        />
      </form>
    </NewSessionFrame>
  )
}

export function ActionCard({
  prompt,
  setPrompt,
  uploads,
  setError,
  count,
  loading = false,
  blocked,
  submitLabel,
  picker,
}: {
  prompt: string
  setPrompt: (value: string) => void
  uploads: ReturnType<typeof useAttachments>
  setError: (message: string) => void
  count?: string
  loading?: boolean
  blocked: boolean
  submitLabel: string
  picker?: ReactNode
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(prompt, area)
  const returnField = useReturnField(grow)
  const field = usePromptField({ onChange: setPrompt, onEnter: () => area.current?.form?.requestSubmit() })
  const { attachments, attach, remove, retry } = uploads
  useEffect(() => {
    if (!count && window.matchMedia("(pointer: fine)").matches) area.current?.focus()
  }, [count])
  return (
    <div className={C.CARD}>
      <AttachmentThumbs attachments={attachments} onRemove={remove} onRetry={retry} returnFocus={area} />
      <div className={C.PROMPT_BOX}>
        <textarea
          ref={picker ? returnField : grow}
          className={C.PROMPT}
          data-field="message"
          aria-label={count ?? t("newChat.prompt")}
          readOnly={loading}
          spellCheck={false}
          rows={1}
          placeholder={loading ? t("newChat.loading") : t("newSession.placeholder")}
          value={prompt}
          onChange={field.onChange}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files)
            if (files.length) {
              e.preventDefault()
              void attach(files)
            }
          }}
          onKeyDown={(e) => {
            if (picker || e.metaKey || e.ctrlKey) field.onKeyDown(e)
          }}
        />
      </div>
      <div data-align-controls className={picker ? C.HANDOFF_ACTIONS : C.CARD_ACTIONS}>
        <AttachPicker
          className={`${C.cardIcon(attachments.length > 0)} ${FORM_HEIGHT}`}
          title={t("newSession.attachHint")}
          onFiles={attach}
          onError={setError}
        >
          <span className="sr-only">{t("newSession.attach")}</span>
          <ClipGlyph />
        </AttachPicker>
        {count && <span className="min-w-0 flex-1 truncate text-muted-foreground narrow:sr-only">{count}</span>}
        <CancelAction />
        {picker}
        <Button tone="primary" className={FORM_HEIGHT} type="submit" disabled={blocked}>
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}
