import { useEffect, useState } from "react"
import { CelestialPlate } from "./celestial/plate.tsx"
import { markInstallDay } from "./connect-nudge.tsx"
import { CONNECTORS, useConnectors } from "./connectors-status.ts"
import { t, useLocale } from "./i18n/index.ts"
import { isTouch } from "./key-hints.ts"
import { openConnectors } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { startShell } from "./new-session-shell.ts"
import { startNewTask } from "./new-session-view.tsx"
import { lastReply, requestRemembered } from "./remembered.ts"
import { SettingsDialog } from "./settings-view.tsx"
import { useStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { dialog, openNewSessionFrom, page, toast } from "./ui.ts"
import { Button, buttonClass } from "./ui/button.tsx"
import { CK_GLYPH } from "./ui/checks.ts"
import { FIRST_RUN, FIRST_RUN_COLUMN } from "./ui/first-run.ts"
import { Mark } from "./ui/glyph.tsx"
import { prefixHint, userKeys } from "./user-keys.ts"

interface EngineChip {
  readonly id: string
  readonly name: string
  readonly login?: "unknown"
}

interface WelcomeEnv {
  readonly engines: readonly EngineChip[]
  readonly signedOut: readonly (EngineChip & { readonly signIn?: string })[]
  readonly git: boolean
  readonly start: { readonly repo: string } | null
  readonly project?: string | null
}

interface Check {
  readonly id: "engine" | "login" | "project"
  readonly ok: boolean
  readonly label: string
  readonly fix: string
  readonly run: () => void
  readonly instead?: string
}

const programName = (line: string): string => line.replace(/^'|'$/g, "").split("/").pop() || line

function checksFor(env: WelcomeEnv, model: AppModel): Check[] {
  const names = (list: readonly EngineChip[]) => list.map((e) => e.name).join(", ")
  const installed = env.engines.length + env.signedOut.length > 0
  const login = env.signedOut[0]
  const signedIn = env.engines.filter((e) => e.login !== "unknown")
  const checks: Check[] = [
    {
      id: "engine",
      ok: installed,
      label: installed
        ? t("firstRun.engineFound", { list: names([...env.engines, ...env.signedOut]) })
        : t("firstRun.engineMissing"),
      fix: t("firstRun.engineFix"),
      run: () => dialog.set(<SettingsDialog model={model} section="engines" />),
    },
    {
      id: "login",
      ok: env.engines.length > 0,
      label:
        signedIn.length > 0
          ? t("firstRun.loginFound", { list: names(signedIn) })
          : env.engines.length > 0
            ? t("firstRun.loginUnknown", { list: names(env.engines) })
            : t(login ? "firstRun.loginMissing" : "firstRun.loginWaiting", { list: names(env.signedOut) }),
      fix: t("firstRun.loginFix", { name: login?.name ?? "" }),
      ...(isTouch() && login
        ? { instead: t("firstRun.loginFixTouch", { command: programName(login.signIn ?? login.id) }) }
        : {}),
      run: () =>
        void startShell((op, args) => model.client.request(op, args), null, login?.signIn ?? login?.id ?? "")
          .then((id) => id && model.selectWhenListed(id))
          .catch((err: unknown) => toast(err instanceof Error ? err.message : String(err), "error")),
    },
  ]
  if (env.project !== undefined) {
    checks.push({
      id: "project",
      ok: env.project !== null,
      label: env.project
        ? t("firstRun.projectFound", { name: env.project.split(/[\\/]/).pop() ?? env.project })
        : t("firstRun.projectMissing"),
      fix: t("firstRun.projectFix"),
      run: () => openNewSessionFrom({ pickProject: true }),
    })
  }
  return checks
}

export function WelcomePane({ model }: { model: AppModel }) {
  useLocale()
  useStore(userKeys)
  const [env, setEnv] = useState<WelcomeEnv | null>(() => lastReply<WelcomeEnv>(model, "welcome.env") ?? null)
  const dialogOpen = useStore(dialog) !== null
  const onPage = useStore(page) !== null
  const connectors = useConnectors(model, `${dialogOpen} ${onPage}`)
  useEffect(markInstallDay, [])
  useEffect(() => {
    if (dialogOpen) return
    let live = true
    const read = () =>
      requestRemembered<WelcomeEnv>(model, "welcome.env")
        .then((res) => live && setEnv(res))
        .catch(() => {})
    read()
    window.addEventListener("focus", read)
    return () => {
      live = false
      window.removeEventListener("focus", read)
    }
  }, [model, dialogOpen])

  const checks = env === null ? [] : checksFor(env, model)
  const next = checks.find((c) => !c.ok)

  return (
    <div className={FIRST_RUN} data-field="welcome">
      <div className={FIRST_RUN_COLUMN}>
        <CelestialPlate scene="rings" />
        <div className="flex flex-col gap-1">
          <h1 className="m-0 font-sans text-title font-semibold text-ink">{t("firstRun.title")}</h1>
          <p className="m-0 font-sans text-body text-muted">{t("firstRun.body")}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className={buttonClass()}
            data-field="start-first-task"
            onClick={() => startNewTask(env?.start?.repo)}
          >
            {t("firstRun.start")}
          </button>
          <span className="keys-only mono text-meta text-subtle">{prefixHint("task.new.global")}</span>
        </div>
        {env !== null && (
          <div className="flex w-full flex-col gap-2 font-sans text-meta" data-field="first-run-checks">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-left">
              {checks.map((check) => (
                <li key={check.id} className="flex min-h-7 items-center gap-2" data-check={check.id} data-ok={check.ok}>
                  <span className={`mono ${CK_GLYPH} ${check.ok ? "text-success" : "text-warning"}`} aria-hidden>
                    <Mark is={check.ok ? "check" : "x"} />
                  </span>
                  <span className={`min-w-0 flex-1 ${check.ok ? "text-subtle" : "text-ink"}`}>
                    {check.label}
                    {check === next && check.instead && <span className="block text-muted">{check.instead}</span>}
                  </span>
                  {check === next && !check.instead && (
                    <Button variant="action" onClick={check.run}>
                      {check.fix}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {connectors && (
              <div className="mt-2 flex flex-col gap-1.5" data-field="first-run-connectors">
                <p className="m-0 text-subtle">{t("firstRun.optional")}</p>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-left">
                  {CONNECTORS.filter((id) => connectors[id] !== null).map((id) => (
                    <li
                      key={id}
                      className="flex min-h-7 items-center gap-2"
                      data-connector={id}
                      data-ok={connectors[id]}
                    >
                      <span
                        className={`mono ${CK_GLYPH} ${connectors[id] ? "text-success" : "text-subtle"}`}
                        aria-hidden
                      >
                        {connectors[id] ? <Mark is="check" /> : "·"}
                      </span>
                      <span className={`min-w-0 flex-1 ${connectors[id] ? "text-subtle" : "text-ink"}`}>
                        {t(`firstRun.${id}`)}
                      </span>
                      {!connectors[id] && (
                        <Button variant="action" onClick={() => openConnectors(id)}>
                          {t("firstRun.connect")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!env.git && (
              <div className="flex flex-col gap-0.5">
                <p className="m-0 text-warning">{tc("workspace", "welcome.gitMissing")}</p>
                <p className="mono m-0 text-accent">{tc("doctor", "fix.gitAction")}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
