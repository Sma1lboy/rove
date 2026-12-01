import { existsSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

export function residentMarkerPath(pidPath: string): string {
  return join(dirname(pidPath), "daemon.resident")
}

export function resolveResident(requested: boolean, markerPath: string): boolean {
  return requested || existsSync(markerPath)
}

export function writeResidentMarker(markerPath: string): void {
  writeFileSync(markerPath, "")
}

export function clearResidentMarker(markerPath: string): void {
  rmSync(markerPath, { force: true })
}
