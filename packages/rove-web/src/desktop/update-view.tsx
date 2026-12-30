import type { ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import type { ReleaseNotesRangeItem, UpdateInfo } from "@sma1lboy/rove-core/version.ts"
import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { locale, t, tuiCopy, useLocale } from "../i18n/index.ts"
import { usePrefs } from "../settings/prefs.ts"
import { openPage } from "../shell/layout.ts"
import { useNarrow } from "../shell/layout.ts"
import { createStore, useStore } from "../store.ts"
import { closeDialog, dialog, page } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import {
  RELEASE_NOTES,
  UPDATE_BODY,
  UPDATE_LOG_TOGGLE,
  UPDATE_OUTPUT,
  UPDATE_SCROLL,
  UPDATE_STEPS,
  UPDATE_VERSIONS,
  WHATS_NEW_BODY,
  WHATS_NEW_KEYS,
  WHATS_NEW_SHEET_BODY,
  WHATS_NEW_SHEET_FOOT,
  updateStepClass,
} from "../ui/pages/update.ts"
import { Page } from "../ui/shell/page-frame.tsx"
import { PG_ACTIONS } from "../ui/shell/page.ts"
import { HEAD_CHIP } from "../ui/shell/shell.ts"
import { ReleaseNotes } from "./release-notes.tsx"
import { SEEN_VERSION_KEY, newer } from "./seen-version.ts"

interface CheckReply {
  readonly current: string
  readonly info: UpdateInfo | null
  readonly notes: readonly ReleaseNotesRangeItem[]
}

export const updateState = createStore<CheckReply | null>(null)

export const updateAutoRun = createStore(false)

const fill = (text: string, p: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => p[k] ?? m)
export const notesVersion = (version: string) => version.replace(/-(?!next\.\d+$).*$/, "")
const releaseUrl = (version: string) => `https://github.com/Sma1lboy/rove/releases/tag/v${version}`

export function useCatalog() {
  useLocale()
  return tuiCopy("update")
}

export function versionLabel(version: string, info: UpdateInfo | null, u: { sourceBuild: string }): string {
  const source = info?.source
  return source ? [`v${version}`, "·", u.sourceBuild, source.commit].filter(Boolean).join(" ") : `v${version}`
}

export function checkForUpdate(client: BridgeClient, channel?: ReleaseChannel): Promise<boolean> {
  return client.request<CheckReply>("update.check", { force: true, locale: locale.get(), channel }).then(
    (reply) => {
      updateState.set(reply)
      return true
    },
    () => false,
  )
}

export function UpdateChip() {
  const u = useCatalog()
  const state = useStore(updateState)
  const { prefs } = usePrefs()
  if (!prefs.updateNotify || !state?.info?.hasUpdate) return null
  const hint = fill(u.available, { version: state.info.latest })
  return (
    <Button
      variant="row"
      className={`${HEAD_CHIP} flex min-w-0 shrink items-center whitespace-nowrap font-sans text-meta text-warning`}
      aria-label={`${t("rail.update")} · ${hint}`}
      title={hint}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation()
      }}
      onClick={() => openPage("update")}
    >
      <Mark is="up" />
      <span className="truncate rail-tight:hidden">&nbsp;{state.info.latest}</span>
    </Button>
  )
}

type ActionId = "update" | "restart" | "release" | "close"

export function NotesRange({ notes }: { notes: readonly ReleaseNotesRangeItem[] }) {
  return notes.map((n) => (
    <section key={n.version} className={RELEASE_NOTES}>
      <h2 className="mono">v{n.version}</h2>
      <ReleaseNotes body={n.body} />
    </section>
  ))
}

interface RunStatus {
  readonly running: boolean
  readonly command: string
  readonly code: number | null
  readonly output: string
}

const POLL_MS = 1000

export const installStep = (output: string): 0 | 1 | 2 =>
  output.includes("✓ ") ? 2 : output.includes("Updating ") ? 1 : 0

function useUpdateRun(client: BridgeClient) {
  const [run, setRun] = useState<RunStatus | null>(null)
  const [polling, setPolling] = useState(true)
  useEffect(() => {
    if (!polling) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () =>
      client.request<{ status: RunStatus | null }>("update.status", {}).then(
        (r) => {
          if (!alive) return
          setRun(r.status)
          if (r.status?.running) timer = setTimeout(tick, POLL_MS)
          else setPolling(false)
        },
        () => alive && setPolling(false),
      )
    void tick()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [client, polling])
  return { run, setRun, poll: () => setPolling(true) }
}

export function UpdateView({ client }: { client: BridgeClient }) {
  const u = useCatalog()
  const state = useStore(updateState)
  const [checked, setChecked] = useState(false)
  const autoRun = useStore(updateAutoRun)
  const [status, setStatus] = useState<string | null>(null)
  const { run, setRun, poll } = useUpdateRun(client)
  const host = useRef<HTMLDivElement>(null)
  const phone = useNarrow()
  const check = useCallback(() => {
    setChecked(false)
    void checkForUpdate(client).finally(() => setChecked(true))
  }, [client])
  useEffect(() => {
    host.current?.focus()
    check()
  }, [check])

  const info = state?.info ?? null
  const current = state?.current ?? ""
  const latest = info?.latest ?? current
  const hasUpdate = info?.hasUpdate === true
  const latestUnknown = checked && info === null
  const upToDate = checked && info !== null && !hasUpdate
  const notes = state?.notes ?? []
  const url = notes[0]?.url ?? (latest ? releaseUrl(latest) : null)
  const installed = run?.code === 0
  const step = installStep(run?.output ?? "")
  const [restarting, setRestarting] = useState(false)
  const [starting, setStarting] = useState(false)
  const canUpdate = hasUpdate && !run?.running && !installed
  const activate = (id: ActionId) => {
    if (id === "close") return page.set(null)
    if (id === "restart") {
      if (!installed || restarting) return
      setRestarting(true)
      return void client
        /* act-ok: 3 restart sets busy at once */
        .request("update.restart", {})
        .catch((err) => {
          if (!(err instanceof BridgeRequestError)) return
          setRestarting(false)
          setStatus(err.message)
        })
    }
    if (id === "update") {
      if (!canUpdate || starting) return
      setStarting(true)
      setStatus(null)
      return void client
        /* act-ok: 3 update button shows busy */
        .request<{ status: RunStatus | null }>("update.run", {})
        .then(
          (r) => {
            setRun(r.status)
            poll()
          },
          (err: unknown) => {
            if (err instanceof BridgeRequestError && err.code === "BUSY") return poll()
            setStatus(fill(u.webStartFailed, { error: err instanceof Error ? err.message : String(err) }))
          },
        )
        .finally(() => setStarting(false))
    }
    setStatus(url && window.open(url, "_blank", "noopener") !== null ? u.statusReleaseOpened : u.statusReleaseError)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: fires once, when the check has answered
  useEffect(() => {
    if (!checked || !autoRun) return
    updateAutoRun.set(false)
    if (hasUpdate) activate("update")
  }, [checked, hasUpdate, autoRun])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "c" && !window.getSelection()?.toString()) {
      e.preventDefault()
      return activate("close")
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === "Enter" && e.target === host.current)
      activate(installed ? "restart" : canUpdate ? "update" : "release")
    else if (e.key === "Enter") return
    else if (e.key === "u") activate("update")
    else if (e.key === "r") activate("release")
    else if (e.key === "q" || e.key === "Escape") activate("close")
    else return
    e.preventDefault()
  }

  const [own, setOwn] = useState<ReleaseNotesRangeItem | null>(null)
  useEffect(() => {
    if (!phone || !upToDate || !current) return
    let live = true
    client
      .request<{ notes: ReleaseNotesRangeItem | null }>("release.notes", {
        version: notesVersion(current),
        locale: locale.get(),
      })
      .then((r) => live && setOwn(r.notes))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [client, phone, upToDate, current])

  const notesBody = (
    <>
      <p className={`mono ${UPDATE_VERSIONS}`}>
        <span className="text-muted-foreground">{u.current}</span> <b>{versionLabel(current, info, u)}</b>{" "}
        <span className="text-muted-foreground">{u.latest}</span>{" "}
        {latestUnknown ? (
          <b className="text-muted-foreground">–</b>
        ) : checked ? (
          <b className={hasUpdate ? "text-warning" : "text-success"}>v{latest}</b>
        ) : (
          <span className="text-muted-foreground">…</span>
        )}
      </p>
      {latestUnknown && <SectionPending failed error={t("pages.phone.updateUnreachable")} onRetry={check} />}
      {upToDate && (
        <p className={info.source ? "text-muted-foreground" : "text-success"}>
          {info.source ? u.sourceNote : u.upToDate}
        </p>
      )}
      {status && <p className="mono text-primary">{status}</p>}
      {run && (
        <>
          {run.running && (
            <div className={UPDATE_STEPS} aria-hidden>
              {u.webSteps.map((label, i) => (
                <span key={label} className={updateStepClass(i < step ? "done" : i === step ? "now" : "todo")} />
              ))}
            </div>
          )}
          <p
            className={`mono ${run.running ? "text-muted-foreground" : run.code === 0 ? "text-success" : "text-error"}`}
          >
            {run.running
              ? fill(u.webStep, { n: String(step + 1), label: u.webSteps[step] ?? "" })
              : run.code === 0
                ? restarting
                  ? u.webRestarting
                  : fill(u.webInstalled, { latest })
                : fill(u.updateFailed, { code: String(run.code) })}
          </p>
          {run.output && (
            <details open={!run.running && run.code !== 0}>
              <summary className={UPDATE_LOG_TOGGLE}>{fill(u.webRunning, { command: run.command })}</summary>
              <pre className={UPDATE_OUTPUT}>{run.output}</pre>
            </details>
          )}
        </>
      )}
      {hasUpdate && (
        <p className="mono text-muted-foreground">{fill(u.changesSectionHeader, { from: current, to: latest })}</p>
      )}
      {!checked && notes.length === 0 && <Pending rows={4} />}
      {checked && hasUpdate && notes.length === 0 && <p className="text-muted-foreground">{u.notesUnavailable}</p>}
      {notes.length > 0 && (
        <Stale stale={!checked}>
          <NotesRange notes={notes} />
        </Stale>
      )}
    </>
  )
  const actions = (
    <div className={PG_ACTIONS}>
      {url ? (
        <a
          className={buttonClass({ size: "lg" })}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-keyshortcuts="r"
        >
          {u.actions.openRelease}
        </a>
      ) : (
        <span className="text-meta text-muted-foreground">{u.releaseUrlUnavailable}</span>
      )}
      {installed && (
        <Button tone="primary" size="lg" disabled={restarting} onClick={() => activate("restart")}>
          {u.webRestart}
        </Button>
      )}
      {canUpdate && (
        <Button tone="primary" size="lg" busy={starting} aria-keyshortcuts="u" onClick={() => activate("update")}>
          {u.actions.updateNow}
        </Button>
      )}
    </div>
  )
  return (
    <Page
      title={t("rail.update")}
      rootRef={host}
      onKeyDown={onKey}
      tools={phone ? undefined : actions}
      action={
        installed
          ? { label: u.webRestart, tone: "accent", disabled: restarting, onClick: () => activate("restart") }
          : canUpdate
            ? {
                label: t("pages.phone.updateTo", { version: latest }),
                tone: "accent",
                onClick: () => activate("update"),
              }
            : { label: t("pages.phone.viewNotes"), disabled: !url, onClick: () => activate("release") }
      }
      fill
    >
      <div className={phone ? UPDATE_BODY : UPDATE_SCROLL}>{notesBody}</div>
      {phone && own && <NotesRange notes={[own]} />}
    </Page>
  )
}

let loadedOn: string | null = null

export function maybeShowWhatsNew(client: BridgeClient, version: string): void {
  loadedOn ??= version
  if (version !== loadedOn) return
  const seen = localStorage.getItem(SEEN_VERSION_KEY)
  localStorage.setItem(SEEN_VERSION_KEY, version)
  if (!seen || !newer(version, seen)) return
  void client
    .request<{ notes: ReleaseNotesRangeItem | null }>("release.notes", {
      version: notesVersion(version),
      locale: locale.get(),
    })
    .then(
      (r) => dialog.set(<WhatsNewDialog from={seen} to={version} notes={r.notes} />),
      () => dialog.set(<WhatsNewDialog from={seen} to={version} notes={null} />),
    )
}

function WhatsNewDialog(props: { from: string; to: string; notes: ReleaseNotesRangeItem | null }) {
  const u = useCatalog()
  const phone = useNarrow()
  const title = t("whatsNew.title")
  const releaseHref = props.notes?.url ?? releaseUrl(props.to)
  const ok = useRef<HTMLButtonElement>(null)
  const dismiss = useRef<() => void>(closeDialog)
  useEffect(() => {
    if (!phone) ok.current?.focus()
  }, [phone])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "q") dismiss.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  const notesBody = props.notes ? (
    <ReleaseNotes body={props.notes.body} />
  ) : (
    <p className="text-muted-foreground">{u.whatsNew.notesUnavailable}</p>
  )
  if (phone)
    return (
      <Sheet label={title} title={title} onClose={closeDialog}>
        {(close) => {
          dismiss.current = close
          return (
            <>
              <div className={WHATS_NEW_SHEET_BODY}>
                <p className="text-muted-foreground">{fill(u.whatsNew.upgraded, { from: props.from, to: props.to })}</p>
                {notesBody}
              </div>
              <div className={WHATS_NEW_SHEET_FOOT}>
                <PhoneActions
                  actions={[
                    { label: t("whatsNew.releaseNotes"), href: releaseHref },
                    { label: t("whatsNew.continue"), tone: "accent", onClick: close },
                  ]}
                />
              </div>
            </>
          )
        }}
      </Sheet>
    )
  dismiss.current = closeDialog
  return (
    <DialogShell title={title} wide>
      <p className="m-0 text-muted-foreground">{fill(u.whatsNew.upgraded, { from: props.from, to: props.to })}</p>
      <div className={WHATS_NEW_BODY}>{notesBody}</div>
      <div className={ACTIONS}>
        <span className={`mono text-muted-foreground ${WHATS_NEW_KEYS} touch:hidden!`}>{t("whatsNew.keys")}</span>
        <a className={buttonClass()} href={releaseHref} target="_blank" rel="noopener noreferrer">
          {t("whatsNew.openRelease")}
        </a>
        <Button ref={ok} tone="primary" onClick={closeDialog}>
          {t("whatsNew.continue")}
        </Button>
      </div>
    </DialogShell>
  )
}
