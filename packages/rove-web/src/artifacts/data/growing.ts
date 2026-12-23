export class Growing {
  length = 0
  private held = new Uint32Array(1024)

  push(value: number): void {
    if (this.length === this.held.length) {
      const next = new Uint32Array(this.held.length * 2)
      next.set(this.held)
      this.held = next
    }
    this.held[this.length++] = value
  }

  get(at: number): number {
    return this.held[at] as number
  }

  set(at: number, value: number): void {
    this.held[at] = value
  }

  done(): Uint32Array<ArrayBuffer> {
    return this.held.slice(0, this.length)
  }
}
