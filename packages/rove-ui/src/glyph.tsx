import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowUp,
  IconAt,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconDots,
  IconExclamationMark,
  IconFile,
  IconGitMerge,
  IconGitPullRequest,
  IconGitPullRequestClosed,
  IconLink,
  IconMinus,
  IconPinFilled,
  IconPlus,
  IconPointFilled,
  IconQuestionMark,
  IconRefresh,
  IconSkull,
  IconStarFilled,
  IconX,
} from "@tabler/icons-react"

const MARKS = {
  x: IconX,
  close: IconX,
  check: IconCheck,
  back: IconChevronLeft,
  down: IconChevronDown,
  fold: IconChevronRight,
  more: IconDots,
  left: IconArrowLeft,
  up: IconArrowUp,
  pin: IconPinFilled,
  dot: IconPointFilled,
  star: IconStarFilled,
  minus: IconMinus,
  plus: IconPlus,
  question: IconQuestionMark,
  alert: IconExclamationMark,
  clock: IconClock,
  dead: IconSkull,
  retry: IconRefresh,
  jump: IconArrowBackUp,
  file: IconFile,
  at: IconAt,
  link: IconLink,
  "pr-open": IconGitPullRequest,
  "pr-merged": IconGitMerge,
  "pr-closed": IconGitPullRequestClosed,
} as const

export type MarkName = keyof typeof MARKS

const FIT: Partial<Record<MarkName, string>> = {
  close: "size-[0.7em]",
  more: "size-[1em] -mx-[0.2em]",
  "pr-open": "size-[1.1em]",
  "pr-merged": "size-[1.1em]",
  "pr-closed": "size-[1.1em]",
}

export function Mark(props: { readonly is: MarkName; readonly className?: string }) {
  const Icon = MARKS[props.is]
  return (
    <Icon
      className={`inline-block flex-none align-[-0.125em] ${FIT[props.is] ?? "size-[1em]"} ${props.className ?? ""}`}
      stroke={2.5}
      aria-hidden="true"
    />
  )
}
