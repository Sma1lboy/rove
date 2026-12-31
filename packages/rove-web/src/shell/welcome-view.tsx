import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { cutTip } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect, useState } from "react"
import { CelestialPlate } from "../celestial/plate.tsx"
import { CONNECTORS, useConnectors } from "../connectors/connectors-status.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { installSkill } from "../mods/skill-status.ts"
import { useStore } from "../store.ts"
import { dialog, page, startNewTask, toast } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { FIRST_RUN, FIRST_RUN_COLUMN } from "../ui/pages/first-run.ts"
import { MACHINE_LIST } from "../ui/pages/settings.ts"
import { CK_GLYPH } from "../ui/review/checks.ts"
import { setUpAgent } from "./first-run/set-up-path.ts"
import { signInTo } from "./first-run/sign-in.ts"
import { openConnectors } from "./layout.ts"
import { tc } from "./tui-copy.ts"

interface EngineChip {
  readonly id: string
  readonly name: string
  readonly login?: "unknown"
}

interface WelcomeEnv {
  readonly engines: readonly EngineChip[]
  readonly signedOut: readonly (EngineChip & { readonly signIn?: string })[]
  readonly git: boolean
  readonly appleGit?: boolean
  readonly connected?: boolean
  readonly start: { readonly repo: string } | null
}

interface Check {
  readonly id: "engine" | "login" | "connect" | "git"
  readonly ok: boolean
  readonly label: string
  readonly fix: string
  readonly run: () => void
  readonly why?: string
  readonly instead?: string
}

const lackedGit = new WeakSet<AppModel>()

const CONNECTOR_ICON = {
  github: "brand-github",
  phone: "device-mobile",
  chat: "message-circle",
  e2b: "cloud",
  daytona: "cloud",
} as const

const programName = (line: string): string => line.replaceAll("'", "").split("/").pop() || line

type Fixing = (id: Check["id"], fix: () => Promise<unknown>) => void

async function connectAgents(model: AppModel): Promise<void> {
  /* act-ok: 3 the button is busy */
  await model.client.request("engines.hooks.install")
  await installSkill(model.client)
}

function checksFor(env: WelcomeEnv, model: AppModel, fixing: Fixing): Check[] {
  const names = (list: readonly EngineChip[]) => list.map((e) => e.name).join(", ")
  const installed = env.engines.length + env.signedOut.length > 0
  const login = env.signedOut[0]
  if (env.appleGit) lackedGit.add(model)
  const signedIn = env.engines.filter((e) => e.login !== "unknown")
  const checks: Check[] = [
    {
      id: "engine",
      ok: installed,
      label: installed
        ? t("firstRun.engineFound", { list: names([...env.engines, ...env.signedOut]) })
        : t("firstRun.engineMissing"),
      fix: t("firstRun.engineFix"),
      run: () => setUpAgent(model),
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
      run: () => login && fixing("login", () => signInTo(model, login)),
    },
    ...(installed && env.connected === undefined
      ? []
      : [
          {
            id: "connect" as const,
            ok: env.connected === true,
            label: t(
              env.connected ? "firstRun.connected" : installed ? "firstRun.connectMissing" : "firstRun.connectWaiting",
            ),
            why: t("firstRun.connectWhy"),
            fix: t("firstRun.connect"),
            run: () => fixing("connect", () => connectAgents(model)),
          },
        ]),
    ...(env.appleGit || (env.git && lackedGit.has(model))
      ? [
          {
            id: "git" as const,
            ok: env.git,
            label: t(env.git ? "firstRun.gitFound" : "firstRun.gitMissing"),
            why: t("firstRun.gitWhy"),
            fix: t("firstRun.gitFix"),
            ...(isTouch() ? { instead: t("firstRun.gitFixTouch") } : {}),
            run: () => fixing("git", () => model.client.request("welcome.installAppleTools")), // act-ok: 3 the button is busy
          },
        ]
      : []),
  ]
  return checks
}

export function WelcomePane({ model }: { model: AppModel }) {
  useLocale()
  const [env, setEnv] = useState<WelcomeEnv | null>(() => lastReply<WelcomeEnv>(model, "welcome.env") ?? null)
  const [stale, setStale] = useState(env !== null)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [fixing, setFixing] = useState<Check["id"] | null>(null)
  const dialogOpen = useStore(dialog) !== null
  const onPage = useStore(page) !== null
  const connectors = useConnectors(model, `${dialogOpen} ${onPage}`)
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

  const fix: Fixing = (id, run) => {
    setFixing(id)
    void run()
      .catch((err: unknown) => toast(err instanceof Error ? err.message : String(err), "error"))
      .finally(() => {
        setFixing(null)
        setAttempt((n) => n + 1)
      })
  }
  const checks = env === null ? [] : checksFor(env, model, fix)
  const next = checks.find((c) => !c.ok)
  const shows = (check: Check) =>
    !check.ok && (check === next || check.id === "git" || (check.id === "connect" && env?.connected === false))

  return (
    <div className={FIRST_RUN} data-field="welcome">
      <div className={FIRST_RUN_COLUMN}>
        <CelestialPlate scene="rings" />
        <div className="flex flex-col gap-1">
          <h1 className="m-0 font-sans text-title font-semibold text-ink">{t("firstRun.title")}</h1>
          <p className="m-0 font-sans text-body text-muted-foreground">{t("firstRun.body")}</p>
        </div>
        <div className="flex items-center gap-3">
          <Button tone="primary" data-field="start-first-task" onClick={() => startNewTask(env?.start?.repo)}>
            {t("firstRun.start")}
          </Button>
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
                    {...cutTip(check.label)}
                  >
                    {check.label}
                    {check.why && (
                      <span className={`block whitespace-normal ${check.ok ? "" : "text-muted-foreground"}`}>
                        {check.why}
                      </span>
                    )}
                    {shows(check) && check.instead && (
                      <span className="block text-muted-foreground">{check.instead}</span>
                    )}
                  </span>
                  {shows(check) && !check.instead && (
                    <Button hit="tight" className="flex-none" busy={fixing === check.id} onClick={check.run}>
                      {check.fix}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {connectors && (
              <div className="flex flex-col gap-2 text-left" data-field="first-run-connectors">
                <p className="m-0 text-subtle">{t("firstRun.optional")}</p>
                <div className="grid grid-cols-2 gap-2 narrow:grid-cols-1">
                  {CONNECTORS.filter((id) => connectors[id] !== null).map((id) => {
                    return (
                      <Button
                        key={id}
                        className="gap-2"
                        data-connector={id}
                        data-ok={connectors[id]}
                        onClick={() => openConnectors(id)}
                      >
                        <Icon name={CONNECTOR_ICON[id]} />
                        <span className={connectors[id] ? "text-subtle" : ""}>{t(`firstRun.${id}`)}</span>
                        {connectors[id] && <Mark is="check" className="text-success" />}
                      </Button>
                    )
                  })}
                </div>
              </div>
            )}
            {!env.git && !env.appleGit && (
              <div className="flex flex-col gap-0.5">
                <p className="m-0 text-warning">{tc("workspace", "welcome.gitMissing")}</p>
                <p className="mono m-0 text-primary">{tc("doctor", "fix.gitAction")}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
