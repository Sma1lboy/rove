import { createHash } from "node:crypto"
import { join } from "node:path"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { MOD_MANIFEST_FILENAME } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modRegistryPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { WIDGET_HOME_SIZES, widgetFace } from "@sma1lboy/rove-mod-sdk/contract"
import { BridgeError } from "../transport/protocol.ts"
import type { WidgetGrants } from "./grants.ts"
import {
  type DeclaredWidget,
  LiveWidget,
  WIDGET_SETTLE_MS,
  type WidgetRunEnv,
  declaredWidgets,
  enabledModRoots,
} from "./live-widget.ts"
import type { WidgetRow } from "./row.ts"

export interface WidgetViewer {
  readonly device: string
  readonly app: boolean
  readonly preview: boolean
  readonly send: (rows: readonly WidgetRow[]) => void
}

interface Viewer extends WidgetViewer {
  last: string | null
}

function scopeOf({ widget }: DeclaredWidget): string {
  const open = widget.fields.filter((f) => f.visibility !== "ask").map((f) => [f.name, f.type, f.visibility])
  return createHash("sha256")
    .update(JSON.stringify([widget.command, widget.watch, open]))
    .digest("base64url")
}

export class WidgetHub {
  private readonly viewers = new Set<Viewer>()
  private readonly live = new Map<string, LiveWidget>()
  private declared: readonly DeclaredWidget[] = []
  private watched = ""
  private unwatch: readonly (() => void)[] = []

  constructor(
    private readonly grants: WidgetGrants,
    private readonly env: WidgetRunEnv,
  ) {}

  subscribe(viewer: WidgetViewer): { rows: readonly WidgetRow[]; stop: () => void } {
    const joined: Viewer = { ...viewer, last: null }
    this.viewers.add(joined)
    this.sync()
    const rows = this.rowsFor(joined)
    joined.last = JSON.stringify(rows)
    return {
      rows,
      stop: () => {
        this.viewers.delete(joined)
        this.sync()
      },
    }
  }

  allow(device: string, key: string, choice: { scope: string; ask: readonly string[]; lock: boolean }): void {
    const declared = this.find(key)
    if (scopeOf(declared) !== choice.scope)
      throw new BridgeError("WIDGET_CHANGED", `${key} changed what it runs or shows; look at it again`)
    const askable = declared.widget.fields.filter((f) => f.visibility === "ask").map((f) => f.name)
    const ask = askable.filter((name) => choice.ask.includes(name))
    if (!this.grants.allow(device, { widget: key, scope: choice.scope, ask, lock: choice.lock }))
      throw new BridgeError("NOT_PAIRED", "only a phone paired with this computer can keep a widget")
    this.sync()
  }

  stop(device: string, key: string): void {
    this.grants.stop(device, key)
    this.sync()
  }

  async refresh(key: string): Promise<void> {
    await this.live.get(this.find(key).key)?.refresh()
  }

  private find(key: string): DeclaredWidget {
    const declared = declaredWidgets(this.env.homeDir).find((d) => d.key === key)
    if (!declared) throw new BridgeError("NOT_FOUND", `no widget ${key} on this computer`)
    return declared
  }

  private sync(): void {
    const viewers = [...this.viewers].map((v) => ({ ...v, grants: v.app ? this.grants.of(v.device) : [] }))
    const active = viewers.some((v) => v.preview || v.grants.length > 0)
    this.declared = active ? declaredWidgets(this.env.homeDir) : []
    this.watch(active)
    const wanted = this.declared.filter((d) =>
      viewers.some((v) => v.preview || v.grants.some((g) => g.widget === d.key && g.scope === scopeOf(d))),
    )
    const same = new Set(wanted.map((d) => JSON.stringify(d)))
    for (const [key, live] of this.live) {
      if (same.has(JSON.stringify(live.declared))) continue
      live.stop()
      this.live.delete(key)
    }
    for (const d of wanted) {
      if (!this.live.has(d.key)) this.live.set(d.key, new LiveWidget(d, this.env, () => this.publish()))
    }
    this.publish()
  }

  private watch(active: boolean): void {
    const { homeDir } = this.env
    const paths = active
      ? [modRegistryPath(homeDir), ...enabledModRoots(homeDir).map((root) => join(root, MOD_MANIFEST_FILENAME))]
      : []
    if (paths.join("\n") === this.watched) return
    this.watched = paths.join("\n")
    for (const off of this.unwatch) off()
    this.unwatch = paths.map((filePath) =>
      startFileWatchTrigger({
        filePath,
        debounceMs: WIDGET_SETTLE_MS,
        onTrigger: () => this.sync(),
        onError: () => {},
      }),
    )
  }

  private publish(): void {
    for (const viewer of this.viewers) {
      if (viewer.last === null) continue
      const rows = this.rowsFor(viewer)
      const body = JSON.stringify(rows)
      if (body === viewer.last) continue
      viewer.last = body
      viewer.send(rows)
    }
  }

  private rowsFor(viewer: WidgetViewer): WidgetRow[] {
    const grants = new Map((viewer.app ? this.grants.of(viewer.device) : []).map((g) => [g.widget, g]))
    return this.declared.flatMap((d): WidgetRow[] => {
      const grant = grants.get(d.key)
      if (!grant && !viewer.preview) return []
      const { fields, title, maxAgeMinutes } = d.widget
      const scope = scopeOf(d)
      const state = !grant ? "off" : grant.scope === scope ? "on" : "paused"
      const asked = fields.filter((f) => f.visibility === "ask")
      const allowed = !viewer.app
        ? asked.map((f) => f.name)
        : state === "on"
          ? asked.map((f) => f.name).filter((name) => grant?.ask.includes(name))
          : []
      const named = (keep: (f: (typeof fields)[number]) => boolean) => new Set(fields.filter(keep).map((f) => f.name))
      const { file, values, at, error } = this.live.get(d.key)?.reading ?? {}
      const faces =
        file && values
          ? {
              home: widgetFace(
                file,
                values,
                WIDGET_HOME_SIZES,
                named((f) => f.visibility !== "ask" || allowed.includes(f.name)),
              ),
              ...(file.lock
                ? {
                    lock: widgetFace(
                      file,
                      values,
                      ["lock"],
                      named((f) => f.visibility === "lock"),
                    ),
                  }
                : {}),
            }
          : {}
      return [
        {
          widget: d.key,
          mod: d.modName,
          title,
          scope,
          state,
          ...(grant ? { id: grant.id } : {}),
          ask: asked.map((f) => ({ name: f.name, label: f.label ?? f.name })),
          allowed,
          lockOn: grant?.lock ?? false,
          ...(at === undefined ? {} : { at, expiresAt: at + maxAgeMinutes * 60_000 }),
          ...(error ? { error } : {}),
          ...faces,
        },
      ]
    })
  }
}
