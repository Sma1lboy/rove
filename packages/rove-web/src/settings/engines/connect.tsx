import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { installSkill } from "../../mods/skill-status.ts"
import { ENG_UPTODATE, SETTINGS_ACTIONS } from "../../ui/pages/settings.ts"
import { ts } from "../settings-copy.ts"
import type { EngineSetting, Run } from "../settings-engine-detail.tsx"

export function Integrations({ engines, run }: { engines: readonly EngineSetting[]; run: Run }) {
  const [busy, setBusy] = useState<string | null>(null)
  const hooked = engines.filter((e) => e.hooks !== "unsupported")
  const hookable = hooked.filter((e) => e.binaryFound !== false)
  const current = hookable.filter((e) => e.hooks === "installed").length
  const needInstall = hookable.length - current
  const onDisk = hooked.filter((e) => e.hooks !== "not-installed").length
  const press = (op: string) => {
    if (busy) return
    setBusy(op)
    void run(op)
      .catch(() => {})
      .finally(() => setBusy((now) => (now === op ? null : now)))
  }
  if (hooked.length === 0) return null
  return (
    <Group
      settingId="engines.integrations"
      title={ts("engines.integrations.title")}
      hint={ts("engines.integrations.hint")}
    >
      <Row
        label={
          hookable.length > 0
            ? ts("engines.integrations.summary", { installed: current, total: hookable.length })
            : ts("engines.integrations.noEngines")
        }
      >
        <div className={SETTINGS_ACTIONS}>
          {needInstall > 0 ? (
            <Button
              tone="primary"
              busy={busy === "engines.hooks.install"}
              /* act-ok: 3 install waits on the hooks reply */
              onClick={() => press("engines.hooks.install")}
            >
              {ts("engines.integrations.install", { count: needInstall })}
            </Button>
          ) : hookable.length > 0 ? (
            <span className={ENG_UPTODATE}>{ts("engines.integrations.upToDate")}</span>
          ) : null}
          {onDisk > 0 ? (
            /* act-ok: 3 remove waits on the hooks reply */
            <Button busy={busy === "engines.hooks.uninstall"} onClick={() => press("engines.hooks.uninstall")}>
              {ts("engines.integrations.remove", { count: onDisk })}
            </Button>
          ) : null}
        </div>
      </Row>
    </Group>
  )
}

export function SkillSection(props: {
  engines: readonly EngineSetting[]
  client: BridgeClient
  reload: () => unknown
}) {
  const [busy, setBusy] = useState(false)
  const skillable = props.engines.filter((e) => e.skill !== "unsupported")
  const current = skillable.filter((e) => e.skill === "installed").length
  const needInstall = skillable.length - current
  const install = () => {
    if (busy) return
    setBusy(true)
    void installSkill(props.client)
      .then(props.reload)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <Group settingId="engines.skill" title={ts("engines.skill.title")} hint={ts("engines.skill.hint")}>
      <Row
        label={
          skillable.length > 0
            ? ts("engines.integrations.summary", { installed: current, total: skillable.length })
            : ts("engines.skill.noEngines")
        }
      >
        {needInstall > 0 ? (
          <Button tone="primary" busy={busy} onClick={install}>
            {ts("engines.skill.install", { count: needInstall })}
          </Button>
        ) : skillable.length > 0 ? (
          <span className={ENG_UPTODATE}>{ts("engines.integrations.upToDate")}</span>
        ) : null}
      </Row>
    </Group>
  )
}
