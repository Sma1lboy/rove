import { vi } from "vitest"

export function stubUserHome(home: string): void {
  vi.stubEnv("HOME", home)
  vi.stubEnv("USERPROFILE", home)
}
