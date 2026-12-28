const observers = new Set<Mut>()

export const mutated = (type: string, target: any, more: any) => {
  if (observers.size) for (const o of observers) o.note(type, target, more)
}

export class Mut {
  on: { el: any; o: any }[] = []
  got: any[] = []
  constructor(public fn: any) {}
  observe(el: any, o: any) {
    this.on.push({ el, o })
    observers.add(this)
  }
  disconnect() {
    this.on = []
    this.got = []
    observers.delete(this)
  }
  takeRecords() {
    const g = this.got
    this.got = []
    return g
  }
  note(type: string, target: any, more: any) {
    if (
      !this.on.some(
        ({ el, o }) =>
          (type === "childList"
            ? o.childList
            : type === "characterData"
              ? o.characterData
              : (o.attributes || o.attributeFilter) &&
                (!o.attributeFilter || o.attributeFilter.includes(more.attributeName))) &&
          (el === target || (o.subtree && el.contains(target))),
      )
    )
      return
    if (!this.got.length)
      queueMicrotask(() => {
        const g = this.takeRecords()
        if (g.length) this.fn(g, this)
      })
    this.got.push({ type, target, addedNodes: [], removedNodes: [], attributeName: null, oldValue: null, ...more })
  }
}
