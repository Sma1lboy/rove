export function fakeIndexedDB() {
  let cleared = 0
  const factory = {
    open() {
      let tx: { oncomplete?: (() => void) | null } | null = null
      const store = {
        clear() {
          cleared++
          queueMicrotask(() => tx?.oncomplete?.())
        },
      }
      const db = {
        objectStoreNames: { contains: () => true },
        transaction() {
          const made = {
            objectStore: () => store,
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
          }
          tx = made
          return made
        },
        close() {},
      }
      const request = {
        result: db,
        onsuccess: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      }
      queueMicrotask(() => request.onsuccess?.())
      return request
    },
  }
  return { factory: factory as unknown as IDBFactory, cleared: () => cleared }
}
