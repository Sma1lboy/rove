import { IconBrandGithub, IconCloud, IconDeviceMobile, IconMessageCircle } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { CelestialPlate } from "./celestial/plate.tsx"
import { markInstallDay } from "./connect-nudge.tsx"
import { CONNECTORS, useConnectors } from "./connectors-status.ts"
import { t, useLocale } from "./i18n/index.ts"
import { isTouch } from "./key-hints.ts"
import { openConnectors } from "./layout.ts"
import { openSettings } from "./lazy-views.tsx"
import type { AppModel } from "./model.ts"
import { startShell } from "./new-session-shell.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { SectionPending } from "./settings-rows.tsx"
import { useStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { dialog, page, startNewTask, toast } from "./ui.ts"
import { Button, buttonClass } from "./ui/button.tsx"
import { CK_GLYPH } from "./ui/checks.ts"
import { ICON } from "./ui/composer.ts"
import { FIRST_RUN, FIRST_RUN_COLUMN } from "./ui/first-run.ts"
import { Mark } from "./ui/glyph.tsx"
import { MACHINE_LIST } from "./ui/settings.ts"
import { staleClass } from "./ui/stale.tsx"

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
}

interface Check {
  readonly id: "engine" | "login"
  readonly ok: boolean
  readonly label: string
  readonly fix: string
  readonly run: () => void
  readonly instead?: string
}

const CONNECTOR_ICON = { github: IconBrandGithub, phone: IconDeviceMobile, chat: IconMessageCircle, e2b: IconCloud }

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
      run: () => openSettings(model, "engines"),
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
  return checks
}

export function WelcomePane({ model }: { model: AppModel }) {
  useLocale()
  const [env, setEnv] = useState<WelcomeEnv | null>(() => lastReply<WelcomeEnv>(model, "welcome.env") ?? null)
  const [stale, setStale] = useState(env !== null)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const dialogOpen = useStore(dialog) !== null
  const onPage = useStore(page) !== null
  const connectors = useConnectors(model, `${dialogOpen} ${onPage}`)
  useEffect(markInstallDay, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a retry trigger the body does not read
  useEffect(() => {
    if (dialogOpen) return
    let live = true
    const read = () =>
      requestRemembered<WelcomeEnv>(model, "welcome.env")
        .then((res) => {
          if (!live) return
          setEnv(res)
          setStale(false)
        })
        .catch((err: unknown) => {
          if (!live) return
          setStale(false)
          setFailed(err instanceof Error ? err.message : String(err))
        })
    read()
    window.addEventListener("focus", read)
    return () => {
      live = false
      window.removeEventListener("focus", read)
    }
  }, [model, dialogOpen, attempt])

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
        </div>
        {env === null && (
          <SectionPending
            failed={failed !== null}
            error={failed ?? ""}
            row="h-9"
            className="w-full"
            onRetry={() => {
              setFailed(null)
              setAttempt((n) => n + 1)
            }}
          />
        )}
        {env !== null && (
          <div
            className={`flex w-full flex-col gap-4 font-sans text-meta ${staleClass(stale)}`}
            aria-busy={stale || undefined}
            data-field="first-run-checks"
          >
            <ul className={`${MACHINE_LIST} text-left`}>
              {checks.map((check) => (
                <li
                  key={check.id}
                  className="flex min-h-9 items-center gap-2 py-1"
                  data-check={check.id}
                  data-ok={check.ok}
                >
                  <span className={`mono ${CK_GLYPH} ${check.ok ? "text-success" : "text-warning"}`} aria-hidden>
                    <Mark is={check.ok ? "check" : "x"} />
                  </span>
                  <span
                    className={`min-w-0 flex-1 ${check.ok ? "truncate text-subtle" : "text-ink"}`}
                    title={check.label}
                  >
                    {check.label}
                    {check === next && check.instead && <span className="block text-muted">{check.instead}</span>}
                  </span>
                  {check === next && !check.instead && (
                    <Button hit="tight" className="flex-none" onClick={check.run}>
                      {check.fix}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {connectors && (
              <div className="flex flex-col gap-1.5 text-left" data-field="first-run-connectors">
                <p className="m-0 text-subtle">{t("firstRun.optional")}</p>
                <div className="grid grid-cols-2 gap-1.5 narrow:grid-cols-1">
                  {CONNECTORS.filter((id) => connectors[id] !== null).map((id) => {
                    const Icon = CONNECTOR_ICON[id]
                    return (
                      <Button
                        key={id}
                        className="gap-2"
                        data-connector={id}
                        data-ok={connectors[id]}
                        onClick={() => openConnectors(id)}
                      >
                        <Icon className={ICON} aria-hidden="true" />
                        <span className={connectors[id] ? "text-subtle" : ""}>{t(`firstRun.${id}`)}</span>
                        {connectors[id] && <Mark is="check" className="text-success" />}
                      </Button>
                    )
                  })}
                </div>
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
