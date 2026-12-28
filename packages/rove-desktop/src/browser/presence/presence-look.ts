export interface PresenceLabels {
  readonly nav: string
  readonly click: string
  readonly clickOn: string
  readonly type: string
  readonly typeIn: string
  readonly press: string
  readonly scroll: string
  readonly read: string
  readonly upload: string
  readonly choose: string
  readonly chooseIn: string
  readonly working: string
  readonly control: string
  readonly toggle: string
  readonly toggleIn: string
  readonly failed: string
  readonly missing: string
  readonly missingIt: string
  readonly disabled: string
  readonly slow: string
  readonly stuck: string
  readonly ask: string
  readonly take: string
  readonly back: string
  readonly dismiss: string
  readonly all: string
}

export interface PresenceLook {
  readonly vars: Readonly<Record<string, string>>
  readonly labels: PresenceLabels
}

export const DEFAULT_LABELS: PresenceLabels = {
  nav: "Opening {target}",
  click: "Clicking",
  clickOn: "Clicking “{target}”",
  type: "Typing",
  typeIn: "Typing in “{target}”",
  press: "Pressing {target}",
  scroll: "Scrolling",
  read: "Reading the page",
  upload: "Uploading {target}",
  choose: "Choosing",
  chooseIn: "Choosing “{target}”",
  working: "Working",
  control: "Agent has control",
  toggle: "Toggling",
  toggleIn: "Toggling “{target}”",
  failed: "Agent stopped",
  missing: "Couldn’t find {target}",
  missingIt: "Couldn’t find it on the page",
  disabled: "That control is disabled",
  slow: "The page took too long",
  stuck: "A step didn’t work",
  ask: "Your turn",
  take: "Take control",
  back: "Done, hand back",
  dismiss: "Dismiss",
  all: "Show all",
}

export const DEFAULT_LOOK: PresenceLook = { vars: {}, labels: DEFAULT_LABELS }

const VAR_NAME = /^--[a-z-]{1,24}$/
const VAR_VALUE = /^[^;{}<>]{1,200}$/

export function cleanLook(raw: unknown): PresenceLook {
  const from = (raw ?? {}) as { vars?: unknown; labels?: unknown }
  const vars: Record<string, string> = {}
  for (const [name, value] of Object.entries((from.vars ?? {}) as Record<string, unknown>)) {
    if (typeof value === "string" && VAR_NAME.test(name) && VAR_VALUE.test(value)) vars[name] = value
  }
  const labels: Record<string, string> = { ...DEFAULT_LABELS }
  for (const [name, value] of Object.entries((from.labels ?? {}) as Record<string, unknown>)) {
    if (name in DEFAULT_LABELS && typeof value === "string" && value.length <= 80) labels[name] = value
  }
  return { vars, labels: labels as unknown as PresenceLabels }
}

export function fill(template: string, target: string): string {
  return template.replace("{target}", target)
}
