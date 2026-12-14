import { Keycap } from "@sma1lboy/rove-ui/keycap.tsx"
import { useState } from "react"

export default function KeycapRemovable() {
  const [keys, setKeys] = useState(["⌘ K", "⌘ P"])
  return (
    <>
      {keys.map((key) => (
        <Keycap
          key={key}
          tone="changed"
          label={`Rebind ${key}`}
          removeLabel={`Remove ${key}`}
          onPress={() => {}}
          onRemove={() => setKeys(keys.filter((each) => each !== key))}
        >
          {key}
        </Keycap>
      ))}
    </>
  )
}
