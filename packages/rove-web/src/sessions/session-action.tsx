import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { chipTint } from "@sma1lboy/rove-ui/chip.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect } from "react"
import { t } from "../i18n/index.ts"
import { tc } from "../shell/tui-copy.ts"
import { dropDraft } from "../terminal/composer/form-draft.ts"
import {
  type NewSessionStart,
  actionDraftKey,
  dialog,
  discardAction,
  leaveAction,
  menu,
  newSession,
  openNewSessionFrom,
  temporarySession,
} from "../ui.ts"

export function actionTitle(seed: NewSessionStart) {
  if (seed.forkOf) return t("taskops.forkTitle")
  if (seed.runAgain) return tc("tasks", "runAgain.title")
  if (seed.retryOf || seed.loadingRetry) return t("taskops.retryTitle")
  if (seed.handoff) return tc("terminal", "engineExit.continueIn")
  return t("newSession.title")
}

function cancelAction() {
  const seed = newSession.get()
  if (!seed) return
  dropDraft(actionDraftKey(seed), () => openNewSessionFrom(seed))
  discardAction()
}

export function useCancelAction(seed: NewSessionStart) {
  useEffect(() => {
    if (!temporarySession(seed)) return
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
        return
      if (dialog.get() || menu.get() || document.querySelector('[role="menu"],[role="listbox"],dialog[open]')) return
      if (newSession.get() !== seed) return
      e.preventDefault()
      leaveAction()
    }
    window.addEventListener("keydown", cancel)
    return () => window.removeEventListener("keydown", cancel)
  }, [seed])
}

export function CancelAction() {
  return (
    <Button className={`ml-auto ${FORM_HEIGHT}`} onClick={cancelAction}>
      {t("dialog.cancel")}
    </Button>
  )
}

export function SessionAction({
  seed,
  source,
  target,
  hint,
}: {
  seed: NewSessionStart
  source: string
  target: string
  hint?: string
}) {
  const lead = seed.handoff ? "arrows-exchange" : seed.forkOf ? "git-fork" : seed.runAgain ? "play" : "edit"
  const badge = seed.handoff
    ? t("taskops.sameFolder")
    : seed.retryOf
      ? t("taskops.editedBrief")
      : t("taskops.ownFolder")
  const from = t("taskops.fromSession", { name: source })
  return (
    <div className="order-first flex min-w-0 flex-col gap-1 font-sans text-meta">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex max-w-full items-center gap-1.5 rounded-control px-2.5 py-1 font-medium ${chipTint("primary")}`}
        >
          <Icon name={lead} />
          <span className="truncate">{badge}</span>
        </span>
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-1.5 narrow:order-last narrow:basis-full">
          <span className="min-w-0 truncate text-muted-foreground" title={from}>
            {source}
          </span>
          <Icon name="arrow-right" className="text-subtle" />
          <span className="max-w-1/2 shrink-0 truncate font-medium text-ink" title={target}>
            {target}
          </span>
        </div>
        {seed.retryOf && (
          <Button variant="link" className="ml-auto" onClick={cancelAction}>
            {t("dialog.cancel")}
          </Button>
        )}
      </div>
      {hint && <span className="text-muted-foreground">{hint}</span>}
    </div>
  )
}
