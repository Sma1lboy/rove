const MAX_IMAGE_ID = 0xff_ff_ff

export class GraphicsImageIds {
  private readonly owned = new Map<string, Set<number>>()
  private next = 1

  static key(taskId: string, tabId: string): string {
    return `${taskId}::${tabId}`
  }

  allocate(taskId: string, tabId: string): number {
    if (this.next > MAX_IMAGE_ID) {
      this.next = 1
      this.owned.clear()
    }
    const id = this.next++
    const key = GraphicsImageIds.key(taskId, tabId)
    const ids = this.owned.get(key)
    if (ids) ids.add(id)
    else this.owned.set(key, new Set([id]))
    return id
  }

  owns(taskId: string, tabId: string, id: number): boolean {
    return this.owned.get(GraphicsImageIds.key(taskId, tabId))?.has(id) === true
  }

  clearTab(taskId: string, tabId: string): void {
    this.owned.delete(GraphicsImageIds.key(taskId, tabId))
  }
}
