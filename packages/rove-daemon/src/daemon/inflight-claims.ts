export const CLAIM_TTL_MS = 90_000
export const CLAIM_LANDED_GRACE_MS = 15_000

interface Claim {
  readonly taskId: string
  readonly tabId: string | null
  readonly covered: boolean
  expiresAt: number
}

export class InflightClaims {
  private readonly claims = new Map<string, Claim>()
  private nextId = 1

  constructor(private readonly now: () => number = Date.now) {}

  claim(taskId: string, tabId: string | null, covered = false): string {
    const id = `c-${this.nextId++}`
    this.claims.set(id, { taskId, tabId, covered, expiresAt: this.now() + CLAIM_TTL_MS })
    return id
  }

  release(id: string, landed: boolean): void {
    const claim = this.claims.get(id)
    if (!claim) return
    if (landed && !claim.covered) claim.expiresAt = this.now() + CLAIM_LANDED_GRACE_MS
    else this.claims.delete(id)
  }

  isClaimed(taskId: string, tabId: string | null): boolean {
    const now = this.now()
    for (const [id, claim] of this.claims) {
      if (claim.expiresAt <= now) {
        this.claims.delete(id)
        continue
      }
      if (claim.taskId === taskId && (tabId === null || claim.tabId === null || claim.tabId === tabId)) return true
    }
    return false
  }
}
