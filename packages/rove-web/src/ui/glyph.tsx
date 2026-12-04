import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconDots,
  IconExclamationMark,
  IconMinus,
  IconPinFilled,
  IconPointFilled,
  IconQuestionMark,
  IconRefresh,
  IconSkull,
  IconStarFilled,
  IconX,
} from "@tabler/icons-react"

const MARKS = {
  x: IconX,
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
  question: IconQuestionMark,
  alert: IconExclamationMark,
  clock: IconClock,
  dead: IconSkull,
  retry: IconRefresh,
  jump: IconArrowBackUp,
} as const

export type MarkName = keyof typeof MARKS

export function Mark(props: { readonly is: MarkName; readonly className?: string }) {
  const Icon = MARKS[props.is]
  return (
    <Icon
      className={`inline-block size-[1em] flex-none align-[-0.125em] ${props.className ?? ""}`}
      stroke={2.5}
      aria-hidden="true"
    />
  )
}
