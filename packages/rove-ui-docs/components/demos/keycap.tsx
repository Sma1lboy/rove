import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"

export default function KeycapDemo() {
  return (
    <>
      <Keycap label="Rebind new session" onPress={() => {}}>
        ⌘ N
      </Keycap>
      <Keycap tone="changed" label="Rebind search" onPress={() => {}} onRemove={() => {}} removeLabel="Reset">
        ⌘ K
      </Keycap>
      <Keycap tone="active" label="Press a key" onPress={() => {}}>
        Press a key
      </Keycap>
      <Keycap tone="empty" label="Add a key" onPress={() => {}}>
        Add
      </Keycap>
    </>
  )
}
