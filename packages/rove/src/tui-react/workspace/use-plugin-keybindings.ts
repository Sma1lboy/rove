import type { PluginKeyBinding } from "@sma1lboy/rove-client/keys/keymap-plugin-bindings.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { spawnDetached } from "@sma1lboy/rove-core/lib/spawn-detached.ts"
import { pluginKeybindings } from "../../tui/context/keybindings-user"
import { useBindings } from "../lib/keymap"

function firePluginBinding(binding: PluginKeyBinding): void {
  const verb =
    binding.kind === "pane"
      ? ["plugin", "pane", "open", binding.target]
      : ["plugin", "action", "invoke", binding.target]
  const [cmd, ...rest] = [...roveCliInvocation(), ...verb]
  spawnDetached(cmd as string, rest, {
    onError: (err) => console.warn(`[rove/plugins] ${binding.target}: ${String(err)}`),
  })
}

export function usePluginKeybindings(enabled: boolean): void {
  useBindings(() => ({
    enabled,
    bindings: pluginKeybindings().map((binding) => ({
      key: binding.chord,
      cmd: () => firePluginBinding(binding),
    })),
  }))
}
