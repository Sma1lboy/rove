import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { SPACE_CHECK } from "../ui/pages/spaces.ts"
import { SpaceFrame } from "./space-frame.tsx"
import { type LiveSpace, holdSpace } from "./space-live.ts"

const GIVE_UP_MS = 20_000

interface Asked {
  readonly space: string
  readonly version: number
}

export function SpaceChecks({ client }: { client: BridgeClient }) {
  const [asked, setAsked] = useState<readonly (Asked & { readonly at: number })[]>([])
  useEffect(() => {
    let count = 0
    return client.on("space.check", (data) => {
      const { space, version } = data as Asked
      setAsked((all) => [...all.filter((one) => one.space !== space), { space, version, at: ++count }])
    })
  }, [client])
  return asked.map((one) => (
    <Check
      key={`${one.space}#${one.at}`}
      client={client}
      {...one}
      onDone={() => setAsked((all) => all.filter(({ space, at }) => space !== one.space || at !== one.at))}
    />
  ))
}

function Check({ client, space, version, onDone }: Asked & { client: BridgeClient; onDone: () => void }) {
  const [live, setLive] = useState<LiveSpace | null>(null)
  useEffect(() => {
    const held = holdSpace(client, space)
    setLive(held.live)
    return held.release
  }, [client, space])
  // biome-ignore lint/correctness/useExhaustiveDependencies: one limit for the life of a check
  useEffect(() => {
    const timer = setTimeout(onDone, GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className={SPACE_CHECK} aria-hidden inert data-space-check={space}>
      {live && (
        <SpaceFrame
          client={client}
          live={live}
          title={t("spaces.name")}
          version={version}
          seen={false}
          leaving={false}
          onLoaded={({ ok, errors }) => {
            client.request("space.report", { space, version, ok, errors }).catch(() => {})
            onDone()
          }}
          onUnsupported={onDone}
          onOpen={() => {}}
          onRun={async () => undefined}
        />
      )}
    </div>
  )
}
