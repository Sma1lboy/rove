import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"

export default function KeycapDemo() {
  return (
    <div className="w-full max-w-xs divide-y divide-border/60 rounded-panel border border-border/60 bg-panel pr-3 pl-4">
      <div className="flex items-center justify-between gap-3 py-2.5">
        <span>New session</span>
        <Keycap label="Rebind new session" onPress={() => {}}>
          ⌘ N
        </Keycap>
      </div>
      <div className="flex items-center justify-between gap-3 py-2.5">
        <span>Search</span>
        <Keycap tone="changed" label="Rebind search" onPress={() => {}}>
          ⌘ K
        </Keycap>
      </div>
    </div>
  )
}
