import type { WorkflowShape } from "../contracts/workflow-contracts.ts"

const REVIEW: WorkflowShape = { verdict: "PASS|WARN|BLOCK", summary: "string", "findings?": ["string"] }
const PLAIN = ["string", "number", "boolean"]

const resolve = (shape: WorkflowShape): WorkflowShape => (shape === "review" ? REVIEW : shape)

function isList(shape: WorkflowShape): shape is readonly [WorkflowShape] {
  return Array.isArray(shape)
}

export function checkShape(shape: unknown, at = "schema"): void {
  if (typeof shape === "string") {
    if (shape === "review" || PLAIN.includes(shape) || /^[^|]+(\|[^|]+)+$/.test(shape)) return
    throw new TypeError(`${at}: ${JSON.stringify(shape)} must be string, number, boolean, "a|b" or review`)
  }
  if (Array.isArray(shape)) {
    if (shape.length !== 1) throw new TypeError(`${at}: a list has exactly one item shape, as in ["string"]`)
    checkShape(shape[0], `${at}[]`)
    return
  }
  if (!shape || typeof shape !== "object") throw new TypeError(`${at} must be a string, a list or an object`)
  for (const [key, inner] of Object.entries(shape)) checkShape(inner, `${at}.${key}`)
}

export function shapeText(shape: WorkflowShape): string {
  return JSON.stringify(resolve(shape))
}

function mismatch(given: WorkflowShape, value: unknown, at: string): string | null {
  const shape = resolve(given)
  if (typeof shape === "string") {
    const kind: string = typeof value
    if (PLAIN.includes(shape)) return kind === shape ? null : `${at} must be a ${shape}`
    return shape.split("|").includes(value as string) ? null : `${at} must be one of ${shape}`
  }
  if (isList(shape)) {
    if (!Array.isArray(value)) return `${at} must be a list`
    for (const [i, item] of value.entries()) {
      const problem = mismatch(shape[0], item, `${at}[${i}]`)
      if (problem) return problem
    }
    return null
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return `${at} must be an object`
  for (const [key, inner] of Object.entries(shape)) {
    const name = key.replace(/\?$/, "")
    const field = (value as Record<string, unknown>)[name]
    if (field === undefined && name !== key) continue
    const problem = mismatch(inner, field, `${at}.${name}`)
    if (problem) return problem
  }
  return null
}

function parseJson(text: string): unknown {
  const start = text.search(/[[{]/)
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"))
  for (const candidate of [text, start >= 0 && end > start ? text.slice(start, end + 1) : ""]) {
    try {
      return JSON.parse(candidate)
    } catch {}
  }
  return undefined
}

export function readResult(
  shape: WorkflowShape | undefined,
  summary: string,
): { readonly data: unknown; readonly problem?: string } {
  if (shape === undefined) return { data: summary }
  const data = parseJson(summary)
  if (data === undefined) return { data: null, problem: "the report summary is not JSON" }
  const problem = mismatch(shape, data, "result")
  return problem ? { data: null, problem } : { data }
}
