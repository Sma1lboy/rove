/** @jsxImportSource @opentui/react */

import type { ColorInput } from "@opentui/core"
import { type SelfRefreshInputs, planSelfRefresh } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { UPDATE_NOTIFY_KEY, updateNotifyEnabled } from "@sma1lboy/rove-core/state/prefs/update-channel.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { type ReactNode, useState } from "react"
import {
  SkillBanner,
  StaleInstallBanner,
  UnresponsiveDaemonBanner,
  VersionSkewBanner,
} from "../../component/version-skew-banner"
import { useKV } from "../../context/kv"
import { useAccessor } from "../../lib/use-accessor"
import { installSkillNow, skillMissing } from "../skill-status"

export interface HostBanner {
  readonly element: ReactNode
  readonly refresh: {
    readonly available: boolean
    readonly inputs: SelfRefreshInputs
  }
  readonly update: { readonly hasUpdate: boolean; readonly latest: string } | null
}

export function useHostBanner(orch: RemoteOrchestrator): HostBanner {
  const daemonStale = useAccessor(orch.daemonStaleSignal())
  const daemonVersion = useAccessor(orch.daemonVersionSignal())
  const update = useAccessor(orch.updateSignal())
  const notify = updateNotifyEnabled(useKV().get(UPDATE_NOTIFY_KEY))
  const staleInstall = useAccessor(orch.staleInstallSignal())
  const daemonRestarting = useAccessor(orch.daemonRestartingSignal())
  const unresponsive = useAccessor(orch.unresponsiveDaemonSignal())
  const missingSkill = useAccessor(skillMissing)
  const [skillError, setSkillError] = useState<string | null>(null)
  const inputs: SelfRefreshInputs = {
    daemonVersion,
    clientVersion: CURRENT_VERSION,
    staleInstall,
    daemonRestarting,
  }
  const available = planSelfRefresh(inputs).kind === "refresh"
  const element = staleInstall ? (
    <StaleInstallBanner message={staleInstall} />
  ) : unresponsive ? (
    <UnresponsiveDaemonBanner message={unresponsive} />
  ) : (
    <>
      <VersionSkewBanner stale={daemonStale} daemonVersion={daemonVersion} clientVersion={CURRENT_VERSION} />
      <SkillBanner engines={missingSkill} error={skillError} onInstall={() => setSkillError(installSkillNow())} />
    </>
  )
  return { element, update: notify ? update : null, refresh: { available, inputs } }
}

export function FullWindowPage(props: {
  banner: ReactNode
  background: ColorInput
  children: ReactNode
}): ReactNode {
  return (
    <box flexDirection="column" flexGrow={1} backgroundColor={props.background}>
      {props.banner}
      {props.children}
    </box>
  )
}
