type Action = (target: any, event: any) => boolean | undefined

const actions = new Map<string, Action[]>()

export function addDefaultAction(type: string, action: Action) {
  const all = actions.get(type)
  if (all) all.push(action)
  else actions.set(type, [action])
}

export function dispatchWithDefault(target: any, event: any): boolean {
  const allowed = target.dispatchEvent(event)
  if (allowed) for (const action of actions.get(event.type) ?? []) if (action(target, event)) break
  return allowed
}
