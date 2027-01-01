import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import type { ReactNode } from "react"
import { startInstall, useEngineInstall } from "../../engine-pick/engine-install.tsx"
import { t } from "../../i18n/index.ts"
import { isTouch } from "../../keys/key-hints.ts"
import type { AppModel } from "../../model.ts"
import { createStore, useStore } from "../../store.ts"
import { toast } from "../../ui.ts"
import {
  FR_LACK_COMMAND,
  FR_LACK_TEXT,
  FR_WINDOW,
  FR_WINDOW_BAR,
  FR_WINDOW_PRESS,
  frLackClass,
} from "../../ui/pages/first-run.ts"
import { LACK_NAME, type Lack } from "./stages.ts"

const LOOK_MS = 2_000
const GIVE_UP_MS = 30 * 60_000
const OP = "welcome.install" // act-ok: 3 the line under the button changes at once

export const asked = createStore<Readonly<Record<string, true>>>({})
const opening = createStore<Lack["id"] | null>(null)

async function closeOnceThere(model: AppModel, id: Lack["id"], taskId: string): Promise<void> {
  const until = Date.now() + GIVE_UP_MS
  let listed = false
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
    const here = model.tasks.get()?.tasks.some((task) => task.id === taskId) === true
    if (listed && !here) return
    listed ||= here
    const reply = await model.client
      .request<{ missing: readonly Lack[] }>("welcome.missing")
      .catch(() => ({ missing: [{ id }] }))
    if (reply.missing.some((lack) => lack.id === id)) continue
    await model.act("task.delete", { taskId })
    return
  }
}

export function solveLack(model: AppModel, lack: Lack, legacy: boolean, again: () => void): void {
  if (lack.how === "self" || (lack.how === "window" && isTouch())) return
  if (opening.get() === lack.id) return
  asked.set({ ...asked.get(), [lack.id]: true })
  if (lack.how === "install") {
    startInstall(model, lack.id, OP, again)
    return
  }
  opening.set(lack.id)
  void model.client
    /* act-ok: 3 the line under the button changes at once */
    .request<{ taskId?: string }>(legacy ? "welcome.installAppleTools" : OP, legacy ? undefined : { id: lack.id })
    .then((reply) => {
      if (!reply?.taskId) return
      model.selectWhenListed(reply.taskId)
      void closeOnceThere(model, lack.id, reply.taskId).catch(() => {})
    })
    .catch((err: unknown) => toast(err instanceof Error ? err.message : String(err), "error"))
    .finally(() => {
      opening.set(null)
      again()
    })
}

export const lackPressLabel = (lack: Lack): string | undefined => {
  const what = LACK_NAME[lack.id]
  if (lack.how === "install") return t("firstRun.lackInstall", { what })
  if (lack.how === "terminal") return t("firstRun.lackTerminal", { what })
  return lack.how === "window" ? t("firstRun.gitFix") : undefined
}

export function LackLine(props: {
  readonly model: AppModel
  readonly lack: Lack
  readonly legacy: boolean
  readonly again: () => void
  readonly press?: boolean
  readonly children?: ReactNode
}) {
  const { model, lack } = props
  const what = LACK_NAME[lack.id]
  const install = useEngineInstall(model, lack.id, props.again, OP)
  const wasAsked = useStore(asked)[lack.id] === true
  const opens = useStore(opening) === lack.id
  const solve = () => solveLack(model, lack, props.legacy, props.again)
  const why = t(lack.id === "git" ? "firstRun.gitWhy" : "firstRun.nodeWhy")
  const label = lackPressLabel(lack)
  const link = (text: string) => (
    <Button variant="link" data-lack-press={lack.id} onClick={solve}>
      {text}
    </Button>
  )
  let words: ReactNode
  if (lack.how === "window" && isTouch()) words = t("firstRun.lackTouch", { what })
  else if (lack.how === "self")
    words = (
      <>
        {t("firstRun.lackSelf", { what })}
        {lack.command && <code className={FR_LACK_COMMAND}>{lack.command}</code>}
      </>
    )
  else if (lack.how === "install" && (install.state?.busy || lack.running))
    words = (
      <>
        {t("firstRun.lackRunning", { what })} {install.state?.said?.at(-1)}
      </>
    )
  else if (lack.how === "install" && install.state?.error)
    words = (
      <>
        <ErrorLine as="span">{install.state.error}</ErrorLine> {link(t("firstRun.retry"))}
        {install.state.command && <code className={FR_LACK_COMMAND}>{install.state.command}</code>}
      </>
    )
  else if (lack.how === "terminal" && opens) words = <output>{t("firstRun.lackOpening")}</output>
  else if (lack.how === "window" && wasAsked)
    words = (
      <>
        {t("firstRun.windowAsked", { why })} {link(t("firstRun.windowAgain"))}
      </>
    )
  else
    words = (
      <>
        {t("firstRun.lackNone", { what, why })}{" "}
        {lack.how === "terminal" && !props.press && `${t("firstRun.lackTerminalHow")} `}
        {label && !props.press && link(label)}
      </>
    )
  return (
    <div className={frLackClass(lack.how === "window" && wasAsked)} data-lack={lack.id} data-how={lack.how}>
      {lack.how === "window" && wasAsked && !isTouch() && (
        <div className={FR_WINDOW} aria-hidden="true">
          <i className={`${FR_WINDOW_BAR} top-2.5 w-14`} />
          <i className={`${FR_WINDOW_BAR} top-4.5 w-9`} />
          <b className={FR_WINDOW_PRESS}>{t("firstRun.windowButton")}</b>
        </div>
      )}
      <p className={FR_LACK_TEXT}>
        {words}
        {props.children}
      </p>
    </div>
  )
}
