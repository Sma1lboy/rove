import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { ModWidget } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import type { ModRegistryEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { WidgetError, readWidgetLayout, runWidget } from "@sma1lboy/rove-daemon/mods/widget-run.ts"
import { resolveModBinPath } from "./mod-bin-path.ts"
import { ModCliError } from "./mod-install.ts"

export async function checkWidget(entry: ModRegistryEntry, widget: ModWidget): Promise<void> {
  const name = `${entry.id}.${widget.id}`
  try {
    const { empty, ...layouts } = readWidgetLayout(entry.root, widget)
    const values = await runWidget({
      modId: entry.id,
      modRoot: entry.root,
      widget,
      socketPath: defaultDaemonSocketPath(),
      binPath: resolveModBinPath(),
    })
    const ask = widget.fields.filter((f) => f.visibility === "ask").map((f) => f.name)
    const report = { ok: true, widget: name, title: widget.title, sizes: Object.keys(layouts), ask, values }
    console.log(JSON.stringify(empty ? { ...report, emptyWhen: empty.when } : report, null, 2))
  } catch (err) {
    if (err instanceof WidgetError) throw new ModCliError(`widget \`${name}\`: ${err.message}`)
    throw err
  }
}
