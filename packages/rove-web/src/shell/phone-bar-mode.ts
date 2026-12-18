// ponytail: prototype switch for the phone bottom bar proposals; `?bar=page|plus|sheet|off`, remembered per browser.
// page = home input + four tabs, plus = five tabs with + in the middle, sheet = round 3's in-place composer.
export type BarMode = "page" | "plus" | "sheet" | "off"
const BAR_KEY = "rove.web.phoneBar"
const valid = (v: string | null): v is BarMode => v === "page" || v === "plus" || v === "sheet" || v === "off"
function readMode(): BarMode {
  if (typeof window === "undefined") return "off"
  const asked = new URLSearchParams(window.location.search).get("bar")
  try {
    if (valid(asked)) localStorage.setItem(BAR_KEY, asked)
    const kept = localStorage.getItem(BAR_KEY)
    return valid(kept) ? kept : "page"
  } catch {
    return valid(asked) ? asked : "page"
  }
}
export const phoneBarMode: BarMode = readMode()
export const phoneTabsOn = phoneBarMode !== "off"
/** The new session page keeps the tabs under it, so it is a tab page rather than a pushed screen. */
export const tabsUnderComposer = phoneBarMode === "page" || phoneBarMode === "plus"
