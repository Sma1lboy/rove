import { IconArrowRight, IconArrowsExchange, IconGitFork, IconPencil, IconPlayerPlay } from "@tabler/icons-react"
import { useEffect } from "react"
import { t } from "./i18n/index.ts"
import { tc } from "./tui-copy.ts"
import { type NewSessionStart, dialog, discardAction, menu, newSession, temporarySession } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FORM_HEIGHT } from "./ui/toolbar.ts"

export function actionTitle(seed: NewSessionStart) {
  if (seed.forkOf) return t("taskops.forkTitle")
  if (seed.runAgain) return tc("tasks", "runAgain.title")
  if (seed.retryOf || seed.loadingRetry) return t("taskops.retryTitle")
  if (seed.handoff) return tc("terminal", "engineExit.continueIn")
  return t("newSession.title")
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
      discardAction()
    }
    window.addEventListener("keydown", cancel)
    return () => window.removeEventListener("keydown", cancel)
  }, [seed])
}

export function CancelAction() {
  return (
    <Button className={`ml-auto ${FORM_HEIGHT}`} onClick={discardAction}>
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
  const Icon = seed.handoff
    ? IconArrowsExchange
    : seed.forkOf
      ? IconGitFork
      : seed.runAgain
        ? IconPlayerPlay
        : IconPencil
  const badge = seed.handoff
    ? t("taskops.sameFolder")
    : seed.retryOf
      ? t("taskops.editedBrief")
      : t("taskops.ownFolder")
  const from = t("taskops.fromSession", { name: source })
  return (
    <div className="order-first flex min-w-0 flex-col gap-1 font-sans text-meta">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-sm bg-accent-soft px-2 py-1 font-medium text-primary">
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{badge}</span>
        </span>
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-1.5 narrow:order-last narrow:basis-full">
          <span className="min-w-0 truncate text-muted-foreground" title={from}>
            {source}
          </span>
          <IconArrowRight className="size-3.5 shrink-0 text-subtle" aria-hidden="true" />
          <span className="max-w-1/2 shrink-0 truncate font-medium text-ink" title={target}>
            {target}
          </span>
        </div>
        {seed.retryOf && (
          <Button variant="link" className="ml-auto" onClick={discardAction}>
            {t("dialog.cancel")}
          </Button>
        )}
      </div>
      {hint && <span className="text-muted-foreground">{hint}</span>}
    </div>
  )
}
