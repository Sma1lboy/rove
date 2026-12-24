import type { Drafts } from "../text-drafts.ts"

export function keepOnLeaving(
  drafts: Drafts,
  claim: (left?: boolean) => void,
  page: Pick<EventTarget, "addEventListener">,
  isHidden: () => boolean,
): void {
  page.addEventListener("pageshow", () => claim())
  page.addEventListener("pagehide", () => {
    drafts.flush(true)
    claim(true)
  })
  page.addEventListener("visibilitychange", () => drafts.flush(isHidden()))
  page.addEventListener("beforeunload", (e) => {
    if (drafts.unstored.get().size === 0) drafts.flush(true)
    if (drafts.atRisk()) e.preventDefault()
  })
}
