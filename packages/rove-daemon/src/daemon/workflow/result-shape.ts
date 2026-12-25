import type { WorkflowAgent, WorkflowShape } from "../contracts/workflow-contracts.ts"
import { type JsonSchema, jsonSchemaProblem } from "./json-schema.ts"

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

function schemaOfShape(given: WorkflowShape): JsonSchema {
  const shape = resolve(given)
  if (typeof shape === "string") return PLAIN.includes(shape) ? { type: shape } : { enum: shape.split("|") }
  if (isList(shape)) return { type: "array", items: schemaOfShape(shape[0]) }
  const fields = Object.entries(shape).map(([key, inner]) => ({ key, name: key.replace(/\?$/, ""), inner }))
  return {
    type: "object",
    required: fields.flatMap(({ key, name }) => (key === name ? [name] : [])),
    properties: Object.fromEntries(fields.map(({ name, inner }) => [name, schemaOfShape(inner)])),
  }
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
  { schema, jsonSchema }: Pick<WorkflowAgent, "schema" | "jsonSchema">,
  summary: string,
): { readonly data: unknown; readonly problem?: string } {
  const wanted = jsonSchema ?? (schema === undefined ? undefined : schemaOfShape(schema))
  if (!wanted) return { data: summary }
  const data = parseJson(summary)
  if (data === undefined) return { data: null, problem: "the report summary is not JSON" }
  const problem = jsonSchemaProblem(wanted, data)
  return problem ? { data: null, problem } : { data }
}
