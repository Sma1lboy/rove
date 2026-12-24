import { DEFAULT_FEEDBACK_KIND, FEEDBACK_KINDS } from "@sma1lboy/rove-core/lib/node/feedback.ts"
import { feedback } from "../handlers/task/handlers-fanout.ts"
import type { VerbSpec } from "./types.ts"

export const FEEDBACK_VERBS: readonly VerbSpec[] = [
  {
    name: "feedback",
    group: "feedback",
    summary:
      "File a GitHub issue on the Rove repo through `gh`, with an environment block appended. Returns { filed, url, number? }; when `gh` is missing or signed out, `filed` is false and `url` is a prefilled new-issue link to open.",
    flags: [
      { name: "title", type: "string", required: true, placeholder: "T", description: "Issue title." },
      { name: "body", type: "string", required: true, placeholder: "TEXT", description: "Issue body." },
      {
        name: "kind",
        type: "string",
        default: DEFAULT_FEEDBACK_KIND,
        placeholder: FEEDBACK_KINDS.join("|"),
        description: "bug (label bug), idea (enhancement) or question.",
      },
    ],
    offline: true,
    handler: feedback,
  },
]
