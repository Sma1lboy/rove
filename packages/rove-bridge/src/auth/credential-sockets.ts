import { sendOrEnd } from "../transport/outgoing.ts"

interface CredentialSocket {
  readonly data: { readonly credential: string; readonly peer?: { readonly local: boolean } }
  close(code?: number, reason?: string): void
  send(frame: string | Uint8Array, compress?: boolean): unknown
  terminate?(): void
}

const SIGNED_OUT_CLOSE_CODE = 4401

export class CredentialSockets {
  private readonly byCredential = new Map<string, Set<CredentialSocket>>()

  add(ws: CredentialSocket): void {
    const set = this.byCredential.get(ws.data.credential) ?? new Set<CredentialSocket>()
    set.add(ws)
    this.byCredential.set(ws.data.credential, set)
  }

  remove(ws: CredentialSocket): void {
    const set = this.byCredential.get(ws.data.credential)
    if (!set) return
    set.delete(ws)
    if (set.size === 0) this.byCredential.delete(ws.data.credential)
  }

  broadcast(frame: string, except?: CredentialSocket): void {
    for (const set of this.byCredential.values())
      for (const ws of set) if (ws !== except) sendOrEnd(ws, frame, !ws.data.peer?.local)
  }

  holds(credential: string): boolean {
    return this.byCredential.has(credential)
  }

  closeCredential(credential: string, reason = "signed out"): number {
    const set = this.byCredential.get(credential)
    if (!set) return 0
    this.byCredential.delete(credential)
    for (const ws of set) ws.close(SIGNED_OUT_CLOSE_CODE, reason)
    return set.size
  }
}
