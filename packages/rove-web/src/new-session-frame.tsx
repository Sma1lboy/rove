import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { AttachPicker, AttachmentThumbs, useAttachments, withRefs } from "./attachments.tsx"
import { isBot } from "./bots.ts"
import { CelestialPlate } from "./celestial/plate.tsx"
import { primaryModifier } from "./desktop-browser.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { EngineChip, ModelChip, useEnginePicks } from "./new-session-engines.tsx"
import { modelChoices } from "./new-session.ts"
import { CancelAction, SessionAction, actionTitle, useCancelAction } from "./session-action.tsx"
import { useStore } from "./store.ts"
import { openTab, useEngineChoice } from "./task-dialogs.tsx"
import { type HandoffSource, type NewSessionStart, finishAction, newSession, temporarySession } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import * as C from "./ui/composer.ts"
import { useGrow, useKeyboardScroll } from "./ui/grow.ts"
import { ClipGlyph } from "./ui/term-composer.tsx"
import { useTightBar } from "./ui/tight-bar.ts"
import { TOOLBAR_HEIGHT } from "./ui/toolbar.ts"

export function useFallbackRepo(model: AppModel) {
  const selected = useStore(model.selection).taskId
  return model.tasks.get()?.tasks.find((task) => task.id === selected && !isBot(task))?.repo
}

export function NewSessionFrame({
  seed,
  scroller,
  children,
}: {
  seed: NewSessionStart
  scroller: Ref<HTMLDivElement>
  children: ReactNode
}) {
  useCancelAction(seed)
  return (
    <div ref={scroller} className={C.NEW_SESSION}>
      <div className={C.HERO}>
        <CelestialPlate scene={seed.sky ?? "orbit"} />
        <h1 className="m-0 font-sans text-title font-semibold text-accent">{actionTitle(seed)}</h1>
        {!temporarySession(seed) && <p className="m-0 text-muted narrow:hidden">{t("newSession.tagline")}</p>}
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
  const { engines } = useEngineChoice(model)
  const [target, setTarget] = useState("")
  const [modelId, setModelId] = useState("")
  const [prompt, setPrompt] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "missing">("loading")
  const bar = useTightBar()
  const uploads = useAttachments(model, setError, undefined, taskId)
  const { attachments, attach, ready } = uploads
  const scroller = useKeyboardScroll(`${prompt.length}:${attachments.length}`)
  const engine = engines.find((e) => e.id === target && e.ready !== false)
  const models = modelChoices(engine, t("newChat.defaultModel"))
  const pick = (id: string) => {
    if (busy) return
    if (target !== id) setModelId("")
    setTarget(id)
  }
  const choice = { engines, engine: target, setEngine: pick }
  const picks = useEnginePicks(choice, false)
  const loading = status === "loading"
  useEffect(() => {
    if (!loading) return
    let active = true
    void model.client.request<{ kind: string; prompt?: string }>("tab.handoff", { taskId, tabId, review: true }).then(
      (res) => {
        if (!active) return
        if (res.kind === "handoff" && res.prompt) {
          setPrompt(res.prompt)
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
    if (blocked) return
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
        ...(!replace && modelId ? { model: modelId } : {}),
        ...(replace ? { replaceTab: tabId } : {}),
      })
      finishAction(seed)
    } catch {
      setError(t("newChat.sendFailed"))
    } finally {
      setBusy(false)
    }
  }
  const count = t("newChat.handoff", { count: prompt.length })
  return (
    <NewSessionFrame seed={seed} scroller={scroller}>
      <form
        className={C.COMPOSER}
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault()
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
        <div className="order-first flex flex-col gap-1 font-sans text-meta text-muted">
          <SessionAction
            seed={seed}
            source={[tab?.engineName ?? task?.engine?.name, task?.label || task?.title || tab?.title || tabId]
              .filter(Boolean)
              .join(" · ")}
            target={engine?.name ?? t("newChat.choose")}
            hint={replace ? t("newChat.replace") : t("newChat.review")}
          />
          {(status === "failed" || status === "missing") && (
            <div role="alert">
              {status === "missing" ? t("newChat.transcriptMissing") : t("newChat.failed")}{" "}
              {!prompt && (
                <Button variant="link" onClick={() => setStatus("loading")}>
                  {t("newSession.retry")}
                </Button>
              )}
            </div>
          )}
          {error && (
            <div role="alert" className="text-error">
              {error}
            </div>
          )}
        </div>
        <ActionCard
          prompt={prompt}
          setPrompt={setPrompt}
          uploads={uploads}
          setError={setError}
          count={count}
          loading={loading}
          blocked={blocked}
          submitLabel={engine ? t("newChat.sendTo", { engine: engine.name }) : t("chatbar.send")}
        />
        <div data-align-controls ref={bar} className={C.BAR}>
          <div className={C.BAR_GROUP}>
            <EngineChip choice={choice} picks={picks} available={false} missing={undefined} required />
            {engine && !replace && models.length > 1 && (
              <ModelChip models={models} model={modelId} onModel={setModelId} />
            )}
          </div>
        </div>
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
}: {
  prompt: string
  setPrompt: (value: string) => void
  uploads: ReturnType<typeof useAttachments>
  setError: (message: string) => void
  count?: string
  loading?: boolean
  blocked: boolean
  submitLabel: string
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(prompt, area)
  const { attachments, attach, remove } = uploads
  useEffect(() => {
    if (!count && window.matchMedia("(pointer: fine)").matches) area.current?.focus()
  }, [count])
  return (
    <div className={C.CARD}>
      <AttachmentThumbs attachments={attachments} onRemove={remove} returnFocus={area} />
      <div className={C.PROMPT_BOX}>
        <textarea
          ref={grow}
          className={C.PROMPT}
          data-field="message"
          aria-label={count ?? t("newChat.prompt")}
          readOnly={loading}
          spellCheck={false}
          rows={1}
          placeholder={loading ? t("newChat.loading") : t("newSession.placeholder")}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files)
            if (files.length) {
              e.preventDefault()
              void attach(files)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
      </div>
      <div data-align-controls className={C.CARD_ACTIONS}>
        <AttachPicker
          className={`${C.cardIcon(attachments.length > 0)} ${TOOLBAR_HEIGHT}`}
          title={t("newSession.attachHint")}
          onFiles={attach}
          onError={setError}
        >
          <span className="sr-only">{t("newSession.attach")}</span>
          <ClipGlyph />
        </AttachPicker>
        {count && <span className="min-w-0 flex-1 truncate text-muted narrow:sr-only">{count}</span>}
        <CancelAction />
        <Button variant="filled" className={TOOLBAR_HEIGHT} type="submit" disabled={blocked}>
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}
