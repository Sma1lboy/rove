import { type Schema, Validator } from "@cfworker/json-schema"
import { messageOf } from "./host.ts"

export type JsonSchema = Readonly<Record<string, unknown>>

type Check = readonly [fits: (value: unknown, root: JsonSchema) => boolean, wanted: string]

const TYPES = ["object", "array", "string", "number", "integer", "boolean", "null"]
const SHAPE_WORDS = ["string", "number", "boolean"]
const NOTES = ["$schema", "$comment", "title", "description", "default", "examples", "deprecated"]
const MAPS = ["properties", "$defs", "definitions"]
const LISTS = ["anyOf", "oneOf", "allOf", "prefixItems"]
const NESTED = ["items", "additionalProperties", "contains", "propertyNames", "not", "if", "then", "else"]
const NUMBERS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"]
const COUNTS = ["Length", "Items", "Contains", "Properties"].flatMap((what) => [`min${what}`, `max${what}`])
const REF = /^#\/(\$defs|definitions)\/([\w.-]+)$/

const isNumber = (value: unknown): value is number => typeof value === "number"
const isCount = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0

const VALUES: Readonly<Record<string, Check>> = {
  type: [
    (value) => {
      const types: unknown[] = Array.isArray(value) ? value : [value]
      return types.length > 0 && types.every((type) => TYPES.includes(type as string))
    },
    `one of ${TYPES.join(", ")}`,
  ],
  enum: [(value) => Array.isArray(value) && value.length > 0, "a list of values"],
  const: [() => true, "a value"],
  required: [
    (value) => Array.isArray(value) && value.every((name) => typeof name === "string"),
    "a list of property names",
  ],
  uniqueItems: [(value) => typeof value === "boolean", "true or false"],
  format: [(value) => typeof value === "string", "a format name"],
  $ref: [
    (value, root) => {
      if (value === "#") return true
      const [, table = "", name = ""] = (typeof value === "string" && REF.exec(value)) || []
      const known = root[table]
      return isObject(known) && Object.hasOwn(known, name)
    },
    '"#", or "#/$defs/<name>" of a definition at the top of this schema',
  ],
  multipleOf: [(value) => isNumber(value) && value > 0, "a number above 0"],
  ...Object.fromEntries(NUMBERS.map((key) => [key, [isNumber, "a number"] satisfies Check])),
  ...Object.fromEntries(COUNTS.map((key) => [key, [isCount, "a whole number"] satisfies Check])),
}

const KEYWORDS = new Set([...NOTES, ...MAPS, ...LISTS, ...NESTED, ...Object.keys(VALUES)])
const SIGNS = ["properties", "enum", "const", "anyOf", "oneOf", "allOf", "$ref", "$schema"]
const WRAPPERS = new Set(["properties", "items", "prefixItems", "allOf", "$ref", "if", "false"])
const PROBLEMS_SHOWN = 5

export const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

export const hasJsonType = (value: unknown): boolean => isObject(value) && TYPES.includes(value.type as string)

export function looksLikeJsonSchema(value: unknown): value is JsonSchema {
  if (!isObject(value)) return false
  const { type } = value
  if (typeof type === "string" && SHAPE_WORDS.includes(type))
    return Object.keys(value).every((key) => KEYWORDS.has(key))
  if (typeof type === "string" ? TYPES.includes(type) : Array.isArray(type) && type.length > 1) return true
  return type === undefined && SIGNS.some((key) => key in value)
}

function checked(value: unknown, at: string, root: JsonSchema): Schema | boolean {
  if (typeof value === "boolean") return value
  if (!isObject(value)) throw new TypeError(`${at} must be a JSON Schema object such as { type: "string" }`)
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value)) {
    if (!KEYWORDS.has(key))
      throw new TypeError(
        `${at} uses ${JSON.stringify(key)}, which Rove does not check; it knows ${[...KEYWORDS].join(", ")}`,
      )
    if (NOTES.includes(key)) continue
    if (MAPS.includes(key)) {
      if (!isObject(inner)) throw new TypeError(`${at}.${key} must be an object of schemas`)
      out[key] = Object.fromEntries(
        Object.entries(inner).map(([name, schema]) => [name, checked(schema, `${at}.${key}.${name}`, root)]),
      )
    } else if (LISTS.includes(key)) {
      if (!Array.isArray(inner) || inner.length === 0) throw new TypeError(`${at}.${key} must be a list of schemas`)
      out[key] = inner.map((schema, i) => checked(schema, `${at}.${key}[${i}]`, root))
    } else if (NESTED.includes(key)) out[key] = checked(inner, `${at}.${key}`, root)
    else {
      const [fits, wanted] = VALUES[key] as Check
      if (!fits(inner, root)) throw new TypeError(`${at}.${key} must be ${wanted}`)
      out[key] = inner
    }
  }
  return out
}

export function checkJsonSchema(schema: unknown): JsonSchema {
  if (!isObject(schema)) throw new TypeError("schema must be a JSON Schema object")
  checked(schema, "schema", schema)
  return schema
}

export function jsonSchemaProblem(schema: JsonSchema, value: unknown): string | undefined {
  try {
    const { valid, errors } = new Validator(checked(schema, "schema", schema), "2020-12", false).validate(value)
    if (valid) return undefined
    const own = errors.filter((error) => !WRAPPERS.has(error.keyword))
    const lines = (own.length > 0 ? own : errors).map(
      ({ instanceLocation, error }) => `${instanceLocation.replace(/^#/, "result")}: ${error}`,
    )
    const more = lines.length - PROBLEMS_SHOWN
    return `${lines.slice(0, PROBLEMS_SHOWN).join(" ")}${more > 0 ? ` (and ${more} more)` : ""}`
  } catch (err) {
    return `the schema could not be checked: ${messageOf(err)}`
  }
}
