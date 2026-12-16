import {
  API_SCHEMA_VERSION,
  formatApiUsage,
  formatFullSchema,
  formatGroupSchema,
  formatSchemaIndex,
  verbHelp,
  verbSchema,
} from "./schema-format.ts"
import { VERBS, VERB_GROUPS } from "./verbs.ts"

export { API_SCHEMA_VERSION, verbHelp, verbSchema }

export function schemaIndex(): unknown {
  return formatSchemaIndex(VERBS, VERB_GROUPS)
}

export function groupSchema(group: string): unknown {
  return formatGroupSchema(group, VERBS, VERB_GROUPS)
}

export function fullSchema(): unknown {
  return formatFullSchema(VERBS, VERB_GROUPS)
}

export function apiUsage(): string {
  return formatApiUsage(VERBS)
}
