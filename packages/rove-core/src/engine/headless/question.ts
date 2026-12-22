import type { HeadlessAsk } from "./live.ts"

export const openQuestion = (ask: HeadlessAsk | null | undefined): string => (ask?.question ? ask.id : "")
