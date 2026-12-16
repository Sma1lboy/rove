import { macDesktopText } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"

export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)"

export function isTouch(): boolean {
  return (
    typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(TOUCH_QUERY).matches
  )
}

const KEY_LEAD =
  /^(?:enter|return|tab|esc|space|shift|ctrl\+\S+|cmd\+\S+|alt\+\S+|[↑↓←→]+(?:\/[↑↓←→]+)?|[b-hj-z](?:\/[b-hj-z])?)(?:\/\S+)?(?:\s|$)/i

export function touchHint(text: string): string {
  return text
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part && !KEY_LEAD.test(part))
    .join(" · ")
}

export function deviceHint(text: string): string {
  return isTouch() ? touchHint(text) : MAC_DESKTOP ? macDesktopText(text) : text
}
