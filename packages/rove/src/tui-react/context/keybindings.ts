import { keymapVersion, subscribeKeymapVersion } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { useSyncExternalStore } from "react"

export {
  RoveKeymap,
  bindByIds,
  bumpKeymapVersion,
  subscribeKeymapVersion,
} from "@sma1lboy/rove-client/keys/keybindings.ts"

export function useKeymapVersion(): number {
  return useSyncExternalStore(subscribeKeymapVersion, keymapVersion, keymapVersion)
}
