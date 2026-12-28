import { useState } from "react"
import type { AppModel } from "../model.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { NEW_SESSION_DRAFT, appendQuote, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { ATTACH, boxAt, restoreInto } from "../transcript/uploads/boxes.ts"
import { splitRefs } from "../transcript/uploads/refs.ts"
import { type NewSessionStart, actionDraftKey } from "../ui.ts"

export const ATTACHMENTS_KEY = "rove.web.newSession.attachments"

export const promptDraft = (): string => getDraft(NEW_SESSION_DRAFT)

export const keepDraft = (text: string): void => setDraft(NEW_SESSION_DRAFT, text)

export const WORKTREE_KEY = "rove.web.newSession.worktree"

const PLACE_KEY = "rove.web.newSession.place"

export interface DraftPlace {
  readonly repos: readonly string[]
  readonly clones: readonly string[]
  readonly bases: Readonly<Record<string, string>>
}

export function keepPlace(place: DraftPlace | null): void {
  try {
    if (place && place.repos.length + place.clones.length > 0) sessionStorage.setItem(PLACE_KEY, JSON.stringify(place))
    else sessionStorage.removeItem(PLACE_KEY)
  } catch {}
}

const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((s) => typeof s === "string") : [])

export function draftPlace(seed: Pick<NewSessionStart, "repo" | "machine" | "retryOf">): DraftPlace | null {
  if (seed.repo || seed.machine || seed.retryOf) return null
  try {
    const files: unknown = JSON.parse(sessionStorage.getItem(ATTACHMENTS_KEY) ?? "[]")
    if (promptDraft().trim() === "" && !(Array.isArray(files) && files.length > 0)) return null
    const raw = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? "null") ?? {}
    const place = {
      repos: strings(raw.repos),
      clones: strings(raw.clones),
      bases: Object.fromEntries(Object.entries(raw.bases ?? {}).filter(([, ref]) => typeof ref === "string")),
    } as DraftPlace
    return place.repos.length + place.clones.length > 0 ? place : null
  } catch {
    return null
  }
}

const given = new WeakSet<NewSessionStart>()

export function seedFiles(model: AppModel, seed: NewSessionStart): string {
  if (!seed.retryOf) return ATTACHMENTS_KEY
  const key = actionDraftKey(seed)
  const kept = `${ATTACH}${key}`
  if (!given.has(seed)) {
    given.add(seed)
    const { files } = splitRefs({ text: seed.prompt ?? "" })
    if (getDraft(key) === "") {
      boxAt(kept).update(() => [])
      restoreInto(model, boxAt(kept), files, seed.retryOf.id)
    }
  }
  return kept
}

export function usePromptDraft(seed: NewSessionStart) {
  const retry = useFormDraft(actionDraftKey(seed), { prompt: splitRefs({ text: seed.prompt ?? "" }).text })
  const [prompt, setPromptState] = useState(() => {
    if (seed.prompt && !seed.retryOf && !given.has(seed)) {
      given.add(seed)
      if (!promptDraft().includes(seed.prompt)) appendQuote(NEW_SESSION_DRAFT, seed.prompt)
    }
    return promptDraft()
  })
  if (seed.retryOf) return [retry.now.prompt, (text: string) => retry.patch({ prompt: text })] as const
  const setPrompt = (text: string): void => {
    keepDraft(text)
    setPromptState(text)
  }
  return [prompt, setPrompt] as const
}
