export type ContentBlock =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "tool_call"
      readonly callId: string
      readonly name: string
      readonly input: unknown
    }
  | {
      readonly type: "tool_result"
      readonly callId: string
      readonly output: unknown
      readonly isError: boolean
      readonly declined?: boolean
    }
  | { readonly type: "thinking"; readonly text: string }
  | { readonly type: "interrupted" }
  | { readonly type: "compaction"; readonly tokensBefore?: number }
  | { readonly type: "image"; readonly path: string; readonly callId?: string }
  | { readonly type: "image"; readonly mediaType: string; readonly data: string; readonly callId?: string }
