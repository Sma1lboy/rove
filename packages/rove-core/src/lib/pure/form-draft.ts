type Change = readonly [field: string, value?: unknown]

function changes(draft: string): readonly Change[] {
  try {
    const raw: unknown = JSON.parse(draft || "[]")
    return Array.isArray(raw) ? raw.filter((c): c is Change => Array.isArray(c) && typeof c[0] === "string") : []
  } catch {
    return []
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

export const readForm = <T extends object>(draft: string, from: T): T => ({
  ...from,
  ...Object.fromEntries(changes(draft)),
})

export function patchForm<T extends object>(draft: string, from: T, next: Partial<T>): string {
  const left = Object.entries({ ...Object.fromEntries(changes(draft)), ...next })
    .filter(([field, value]) => !same(value, Reflect.get(from, field)))
    .map(([field, value]) => (value === undefined ? [field] : [field, value]))
  return left.length > 0 ? JSON.stringify(left) : ""
}
