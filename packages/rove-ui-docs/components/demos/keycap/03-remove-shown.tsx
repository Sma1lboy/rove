import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"

export default function KeycapRemoveShown() {
  return (
    <Keycap tone="changed" label="Rebind search" removeLabel="Reset" removeShown onPress={() => {}} onRemove={() => {}}>
      ⌘ K
    </Keycap>
  )
}
