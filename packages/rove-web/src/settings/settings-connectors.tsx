import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import {
  SETTINGS_GROUP_FOOT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_NOTE,
  SETTINGS_VALUE,
} from "@sma1lboy/rove-ui/settings-recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useState } from "react"
import {
  type GithubStatus,
  LOCAL,
  type LoginState,
  type Mark,
  type Probe,
  loginBusy,
  markOf,
  useGithubConnector,
} from "../connectors/connectors-github.ts"
import { t } from "../i18n/index.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import type { MachineRow } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { writeClipboard } from "../ui/controls/copy-button.tsx"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import {
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorLink,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "../ui/pages/connectors-phone.tsx"
import { CONNECTOR_ACTIONS } from "../ui/pages/connectors.ts"
import {
  MACHINE_DETAIL,
  MACHINE_HEAD,
  MACHINE_LIST,
  MACHINE_MARK,
  MACHINE_NAME,
  MACHINE_ROW,
  SETTINGS_PANEL,
  SETTINGS_PANEL_QUIT,
  bentoCardClass,
} from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

const MARK_KEY: Readonly<Record<Exclude<Mark, "loading">, string>> = {
  same: "markSame",
  different: "markDifferent",
  signedOut: "markSignedOut",
  noGh: "markNoGh",
  outdated: "markOutdated",
  offline: "markOffline",
  denied: "markDenied",
  failed: "markFailed",
}

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

const MARK_TONE: Readonly<Record<Mark, string>> = {
  same: "text-diff-added",
  signedOut: "text-diff-removed",
  failed: "text-diff-removed",
  denied: "text-diff-removed",
  different: "text-warning",
  outdated: "text-warning",
  offline: "text-muted-foreground",
  noGh: "text-muted-foreground",
  loading: "text-muted-foreground",
}

function markText(mark: Mark, status: GithubStatus | null): string {
  if (mark === "loading") return c("loading")
  return c(MARK_KEY[mark], { login: status?.account ?? "" })
}

function markNode(mark: Mark, status: GithubStatus | null): ReactNode {
  return mark === "loading" ? <Pending rows={1} row="h-4" className="w-16" /> : markText(mark, status)
}

function detailOf(status: GithubStatus | null): string {
  if (!status?.gh) return ""
  const ssh = status.ssh.ok ? `✓ ${status.ssh.user ?? ""}`.trim() : "✗"
  return c("detail", { protocol: status.protocol ?? "—", ssh })
}

export function GithubMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg className={`${className} flex-none`} viewBox="0 0 16 16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  )
}

function copyCode(code: string): void {
  void writeClipboard(code).then((ok) => (ok ? toast(c("codeCopied")) : toast(t("menu.copyFailed"), "error")))
}

function DeviceFlow({ login, onCancel }: { login: LoginState; onCancel: () => void }) {
  if (login.state === "failed") {
    return (
      <div className={SETTINGS_PANEL}>
        <span className="text-muted-foreground">{c("loginFailed", { error: login.error ?? "" })}</span>
        <Button variant="pill" className={SETTINGS_PANEL_QUIT} onClick={onCancel}>
          {c("dismiss")}
        </Button>
      </div>
    )
  }
  if (login.state === "syncing") {
    return (
      <div className={SETTINGS_PANEL}>
        <span className="text-muted-foreground">{c("syncing")}</span>
      </div>
    )
  }
  return (
    <div className={SETTINGS_PANEL}>
      {login.code ? (
        <>
          <button
            type="button"
            className="font-sans font-normal normal-nums rounded-control border-hairline border-dashed border-line px-3 py-0.5 text-display tracking-code"
            title={c("codeHint")}
            onClick={() => copyCode(login.code ?? "")}
          >
            {login.code}
          </button>
          <a href={login.url} target="_blank" rel="noreferrer">
            {c("openGithub")}
          </a>
        </>
      ) : (
        <span className="text-muted-foreground">{c("loading")}</span>
      )}
      <Button variant="pill" className={SETTINGS_PANEL_QUIT} onClick={onCancel}>
        {t("dialog.cancel")}
      </Button>
    </div>
  )
}

interface LineProps {
  readonly id: string
  readonly name: string
  readonly probe: Probe | undefined
  readonly machine: MachineRow["state"] | null
  readonly rove: string | null
  readonly busy: string | null
  readonly stale: boolean
  readonly onSync?: () => void
  readonly onLogin?: () => void
  readonly onCancel: () => void
}

function MachineLinePhone(p: LineProps) {
  const mark = markOf(p.probe, p.machine, p.rove)
  const status = p.probe?.status ?? null
  const flowing = loginBusy(status)
  const needsAccount = mark === "different" || mark === "signedOut"
  const login = status?.login
  const actions = needsAccount && !flowing
  const detail = detailOf(status)
  return (
    <div className={p.probe ? staleClass(p.stale) : ""} aria-busy={p.stale || undefined}>
      <PhoneConnectorStackRow
        label={<span className="font-sans text-body font-medium text-ink">{p.name}</span>}
        trailing={
          <span className={`flex-none font-sans text-meta ${MARK_TONE[mark]}`} title={p.probe?.message}>
            {markNode(mark, status)}
          </span>
        }
      >
        {detail && (
          <p
            className="m-0 font-sans text-meta text-muted-foreground"
            title={[status?.authDetail, status?.ssh.detail].filter(Boolean).join(", ") || undefined}
          >
            {detail}
          </p>
        )}
        {actions && (p.onSync || p.onLogin) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
            {p.onSync && p.rove && (
              <PhoneConnectorLink disabled={p.busy !== null} onClick={p.onSync}>
                {c("useRove")}
              </PhoneConnectorLink>
            )}
            {p.onLogin && (
              <PhoneConnectorLink disabled={p.busy !== null} onClick={p.onLogin}>
                {c("loginThere")}
              </PhoneConnectorLink>
            )}
          </div>
        )}
        {login && (
          <div className="pt-2">
            <DeviceFlow login={login} onCancel={p.onCancel} />
          </div>
        )}
      </PhoneConnectorStackRow>
    </div>
  )
}

function MachineLine(p: LineProps) {
  const mark = markOf(p.probe, p.machine, p.rove)
  const status = p.probe?.status ?? null
  const flowing = loginBusy(status)
  const needsAccount = mark === "different" || mark === "signedOut"
  const login = status?.login
  const actions = needsAccount && !flowing
  return (
    <li className={`${MACHINE_ROW} ${p.probe ? staleClass(p.stale) : ""}`} aria-busy={p.stale || undefined}>
      <span className={MACHINE_NAME}>{p.name}</span>
      <span className={`${MACHINE_MARK} ${MARK_TONE[mark]}`} title={p.probe?.message}>
        {markNode(mark, status)}
      </span>
      <span
        className={MACHINE_DETAIL}
        title={[status?.authDetail, status?.ssh.detail].filter(Boolean).join(", ") || undefined}
      >
        {detailOf(status)}
      </span>
      {actions && p.onSync && p.rove && (
        <Button variant="link" busy={p.busy === `sync:${p.id}`} onClick={p.onSync}>
          {c("useRove")}
        </Button>
      )}
      {actions && p.onLogin && (
        <Button variant="link" busy={p.busy === `login:${p.id}`} onClick={p.onLogin}>
          {c("loginThere")}
        </Button>
      )}
      {login && (
        <div className="basis-full">
          <DeviceFlow login={login} onCancel={p.onCancel} />
        </div>
      )}
    </li>
  )
}

function useGithubActions(model: AppModel, everywhere?: boolean) {
  const hub = useGithubConnector(model, everywhere)
  const [busy, setBusy] = useState<string | null>(null)
  const local = hub.probes[LOCAL]
  const rove = local?.status?.account ?? null
  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    try {
      await work()
    } finally {
      setBusy((now) => (now === key ? null : now))
    }
  }
  const login = (key: string) =>
    run(`login:${key}`, async () => {
      /* act-ok: 3 login action has busy */
      await hub.act("github.login", key === LOCAL ? {} : { machine: key })
      await hub.probe(key)
    })
  const cancel = (key: string) =>
    run(`cancel:${key}`, async () => {
      /* act-ok: 3 login action has busy */
      await hub.act("github.login", key === LOCAL ? { cancel: true } : { machine: key, cancel: true })
      await hub.probe(key)
    })
  return { ...hub, busy, local, rove, run, login, cancel }
}

export function GithubCard({ model, example }: { model: AppModel; example?: ReactNode }) {
  const narrow = useNarrow()
  const { act, refresh, busy, local, rove, run, login, cancel, unconfirmed } = useGithubActions(model, false)
  const [confirming, setConfirming] = useState(false)
  const stale = unconfirmed(LOCAL)
  const look = local ? staleClass(stale) : ""
  const flowing = loginBusy(local?.status)
  const disconnect = () =>
    run(`logout:${LOCAL}`, async () => {
      /* act-ok: 3 logout confirm has busy */
      const out = await act("github.logout", {})
      if (out?.ok) setConfirming(false)
      await refresh()
    })

  const badge = rove ? `@${rove}` : local?.status ? "" : local ? markText(markOf(local, null, null), null) : null

  if (narrow) {
    return (
      <div className={look} aria-busy={stale || undefined}>
        <PhoneGroup>
          <PhoneConnectorHeader
            icon={<GithubMark />}
            title="GitHub"
            badge={badge ?? <Pending rows={1} row="h-4" className="w-16" />}
            note={c("githubDescription")}
          />
          {example && (
            <CardFold open={!rove} row>
              {example}
            </CardFold>
          )}
          {!rove && local?.status?.login && (
            <div className="px-3 py-2">
              <DeviceFlow login={local.status.login} onCancel={() => void cancel(LOCAL)} />
            </div>
          )}
          {!local && <Pending rows={1} row="h-11" className="px-3" />}
          {rove ? (
            <PhoneConnectorActionRow
              tone="danger"
              disabled={busy === `logout:${LOCAL}` || busy === `login:${LOCAL}`}
              onClick={() => setConfirming(true)}
            >
              {c("disconnect")}
            </PhoneConnectorActionRow>
          ) : (
            local?.status &&
            !flowing && (
              <PhoneConnectorActionRow
                tone="accent"
                disabled={busy === `login:${LOCAL}` || busy === `logout:${LOCAL}`}
                onClick={() => void login(LOCAL)}
              >
                {c("githubConnect")}
              </PhoneConnectorActionRow>
            )
          )}
        </PhoneGroup>
        {confirming && (
          <ConfirmInline
            title="GitHub"
            body={c("disconnectBody")}
            action={c("disconnect")}
            busy={busy === `logout:${LOCAL}`}
            onConfirm={() => void disconnect()}
            onCancel={() => setConfirming(false)}
          />
        )}
      </div>
    )
  }

  return (
    <div className={`${bentoCardClass()} ${look}`} aria-busy={stale || undefined}>
      <CardHead
        mark={<GithubMark />}
        name="GitHub"
        badge={
          <span className={SETTINGS_VALUE} title={local?.message}>
            {badge ?? <Pending rows={1} row="h-4" className="w-16" />}
          </span>
        }
        note={c("githubDescription")}
      >
        {rove && (
          <MoreButton
            label={c("moreFor", { name: "GitHub" })}
            disabled={busy !== null}
            items={[{ label: c("disconnect"), danger: true, run: () => setConfirming(true) }]}
          />
        )}
      </CardHead>
      {example && <CardFold open={!rove}>{example}</CardFold>}
      {!local && <Pending rows={1} row="h-7" />}
      <CardFold open={!rove && !!local?.status && !flowing}>
        <div className={CONNECTOR_ACTIONS}>
          <Button tone="primary" busy={busy === `login:${LOCAL}`} onClick={() => void login(LOCAL)}>
            {c("githubConnect")}
          </Button>
          <span className={SETTINGS_NOTE}>{c("githubUses")}</span>
        </div>
      </CardFold>
      {confirming && (
        <ConfirmInline
          body={c("disconnectBody")}
          action={c("disconnect")}
          busy={busy === `logout:${LOCAL}`}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void disconnect()}
        />
      )}
      {!rove && local?.status?.login && <DeviceFlow login={local.status.login} onCancel={() => void cancel(LOCAL)} />}
    </div>
  )
}

export function MachinesConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
  const narrow = useNarrow()
  const { machines, probes, unconfirmed, refreshing, refresh, probe, act, busy, local, rove, run, login, cancel } =
    useGithubActions(model)
  const sync = (alias: string) =>
    run(`sync:${alias}`, async () => {
      /* act-ok: 3 sync action has busy */
      const out = await act("github.sync", { machine: alias })
      if (out?.ok) toast(c("synced", { machine: alias, login: rove ?? "" }))
      await probe(alias)
    })
  if (narrow) {
    return (
      <PhoneConnectorSection
        label={c("machines")}
        trailing={
          refreshing ? (
            <span className="font-sans text-meta text-muted-foreground">{c("refreshing")}</span>
          ) : (
            <PhoneConnectorLink onClick={() => void refresh()}>{c("refresh")}</PhoneConnectorLink>
          )
        }
        hint={c("machinesHint")}
      >
        <PhoneGroup>
          <MachineLinePhone
            id={LOCAL}
            name={c("thisMachine")}
            probe={local}
            stale={unconfirmed(LOCAL)}
            machine={null}
            rove={rove}
            busy={busy}
            onCancel={() => void cancel(LOCAL)}
          />
          {machines.map((m) => (
            <MachineLinePhone
              id={m.alias}
              key={m.alias}
              name={m.hostLabel || m.alias}
              probe={probes[m.alias]}
              stale={unconfirmed(m.alias)}
              machine={m.state}
              rove={rove}
              busy={busy}
              onSync={() => void sync(m.alias)}
              onLogin={() => void login(m.alias)}
              onCancel={() => void cancel(m.alias)}
            />
          ))}
          <PhoneConnectorActionRow tone="accent" onClick={() => openMachines(model)}>
            {t("machines.manage")}
          </PhoneConnectorActionRow>
        </PhoneGroup>
        {machines.length === 0 && example && (
          <div className="[--example-x:calc(--spacing(4)-var(--hairline))]">{example}</div>
        )}
      </PhoneConnectorSection>
    )
  }
  return (
    <section className="flex flex-col">
      <div className={MACHINE_HEAD}>
        <h2 className={SETTINGS_GROUP_LABEL}>{c("machines")}</h2>
        {refreshing ? (
          <span className="text-meta text-muted-foreground">{c("refreshing")}</span>
        ) : (
          <Button
            variant="icon"
            className="-my-1.5 -mr-1.75"
            title={c("refresh")}
            aria-label={c("refresh")}
            onClick={() => void refresh()}
          >
            <Icon name="refresh" />
          </Button>
        )}
      </div>
      <ul className={MACHINE_LIST}>
        <MachineLine
          id={LOCAL}
          name={c("thisMachine")}
          probe={local}
          stale={unconfirmed(LOCAL)}
          machine={null}
          rove={rove}
          busy={busy}
          onCancel={() => void cancel(LOCAL)}
        />
        {machines.map((m) => (
          <MachineLine
            id={m.alias}
            key={m.alias}
            name={m.hostLabel || m.alias}
            probe={probes[m.alias]}
            stale={unconfirmed(m.alias)}
            machine={m.state}
            rove={rove}
            busy={busy}
            onSync={() => void sync(m.alias)}
            onLogin={() => void login(m.alias)}
            onCancel={() => void cancel(m.alias)}
          />
        ))}
      </ul>
      <p className={SETTINGS_GROUP_FOOT}>{c("machinesHint")}</p>
      <div className="pt-2">
        <Button variant="link" onClick={() => openMachines(model)}>
          {t("machines.manage")}
        </Button>
      </div>
      {machines.length === 0 && example && (
        <div className="pt-2 [--example-x:calc(--spacing(4)-var(--hairline))]">{example}</div>
      )}
    </section>
  )
}
