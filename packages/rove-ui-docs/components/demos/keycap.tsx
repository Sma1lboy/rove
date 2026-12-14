import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"

export default function KeycapDemo() {
  return (
    <div className="flex w-full max-w-xs items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2">
      <span>New session</span>
      <Keycap label="Rebind new session" onPress={() => {}}>
        ⌘ N
      </Keycap>
    </div>
  )
}
