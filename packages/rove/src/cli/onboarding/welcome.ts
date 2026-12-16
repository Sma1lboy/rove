import { type StateSnapshot, loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { ShellKind } from "../completion-scripts.ts"
import { LAST_RUN_VERSION_KEY } from "../reset-gate.ts"
import { detectShell } from "./onboarding.ts"

const WELCOMED_KEY = "welcomed"

export interface WelcomeRequest {
  readonly shell: ShellKind | null
}

export function shouldWelcome(state: StateSnapshot): boolean {
  if (state[WELCOMED_KEY] === true) return false
  return typeof state[LAST_RUN_VERSION_KEY] !== "string"
}

export function takeWelcome(): WelcomeRequest | null {
  if (!shouldWelcome(loadStateFile())) return null
  try {
    patchStateFile({ [WELCOMED_KEY]: true })
  } catch {}
  return { shell: detectShell() }
}
