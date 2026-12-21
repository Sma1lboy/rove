import type { ModKeyBinding } from "@sma1lboy/rove-client/keys/keymap-mod-bindings.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { spawnDetached } from "@sma1lboy/rove-core/lib/node/process/spawn-detached.ts"
import { modKeybindings } from "../../../tui/context/keybindings-user"
import { useBindings } from "../../lib/keymap"

function fireModBinding(binding: ModKeyBinding): void {
  const verb =
    binding.kind === "pane" ? ["mod", "pane", "open", binding.target] : ["mod", "action", "invoke", binding.target]
  const [cmd, ...rest] = [...roveCliInvocation(), ...verb]
  spawnDetached(cmd as string, rest, {
    onError: (err) => console.warn(`[rove/mods] ${binding.target}: ${String(err)}`),
  })
}

export function useModKeybindings(enabled: boolean): void {
  useBindings(() => ({
    enabled,
    bindings: modKeybindings().map((binding) => ({
      key: binding.chord,
      cmd: () => fireModBinding(binding),
    })),
  }))
}
