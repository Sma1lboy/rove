import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { BridgeClient } from "../../bridge.ts"
import { t, useLocale } from "../../i18n/index.ts"
import { prefixHint, userKeys } from "../../keys/user-keys.ts"
import { pressing } from "../../lib/press/once.ts"
import { REFRESH_PRESS, daemonHealth, refreshRove } from "../../shell/daemon-health.tsx"
import { useSelector, useStore } from "../../store.ts"

export function RefreshRoveButton({ client, railBar }: { client: BridgeClient; railBar?: boolean }) {
  useLocale()
  useStore(userKeys)
  const { stale, bridgeVersion, daemonVersion } = useStore(daemonHealth)
  const busy = useSelector(pressing, (all) => REFRESH_PRESS in all)
  if (!stale) return null
  const label = t("layout.refreshRove")
  const versions = t("layout.refreshVersions", {
    bridge: bridgeVersion ? `v${bridgeVersion}` : t("layout.unknownVersion"),
    daemon: daemonVersion ? `v${daemonVersion}` : t("layout.unknownVersion"),
  })
  const hint = [versions, prefixHint("app.refresh")].filter(Boolean).join(" · ")
  const button = (
    <Button
      tone="clear"
      size="sm"
      hit="roomy"
      busy={busy}
      className="-mr-1 ml-auto min-w-6 whitespace-nowrap rounded-icon font-normal touch:-mr-3 touch:min-h-8!"
      aria-label={label}
      title={hint}
      data-refresh-rove=""
      data-pressing={REFRESH_PRESS}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation()
      }}
      onClick={() => refreshRove(client)}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
      <span className={railBar ? "@max-[6.25rem]/refresh:sr-only" : undefined}>{label}</span>
    </Button>
  )
  if (!railBar) return button
  return (
    <div className="@container/refresh absolute top-2 right-2.5 left-[calc(5.75rem+var(--shell-inset-left,0px))] flex h-6.5 items-center justify-end @max-[13rem]:right-1">
      {button}
    </div>
  )
}
