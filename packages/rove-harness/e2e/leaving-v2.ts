import type { Drafts } from "../text-drafts.ts"

export function keepOnLeaving(
  drafts: Drafts,
  claim: (left?: boolean) => void,
  page: Pick<EventTarget, "addEventListener">,
  isHidden: () => boolean,
): void {
  let asked = false
  page.addEventListener("pageshow", () => claim())
  page.addEventListener("pagehide", () => {
    if (!asked) drafts.flush(true)
    claim(true)
  })
  page.addEventListener("visibilitychange", () => !asked && drafts.flush(isHidden()))
  page.addEventListener("beforeunload", (e) => {
    if (drafts.fitsHere()) return
    if (!drafts.atRisk()) drafts.flush(true)
    if (!drafts.atRisk()) return
    e.preventDefault()
    asked = true
  })
}
